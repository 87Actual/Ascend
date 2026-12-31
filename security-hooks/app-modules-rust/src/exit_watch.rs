//! Hook 9. Every download, export, and not-found burst is recorded before any file leaves.
//! Unusual volume triggers an alert, and exceeding `stop_at` blocks the action (HTTP 429).

use serde::Deserialize;
use std::collections::HashMap;
use std::future::Future;
use std::sync::Mutex;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ExitKind {
    Download,
    Export,
    NotFound,
}

impl ExitKind {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Download => "download",
            Self::Export => "export",
            Self::NotFound => "not_found",
        }
    }
}

#[derive(Debug, Clone, Copy, Deserialize)]
pub struct Limit {
    pub per_minutes: u64,
    pub alert_at: usize,
    pub stop_at: usize,
}

#[derive(Debug, Clone, Deserialize)]
pub struct ExitWatchSettings {
    pub limits: HashMap<ExitKind, Limit>,
}

/// IDs, kind, and timestamp only — never file names, amounts, or client names.
#[derive(Debug, Clone)]
pub struct ExitEvent {
    pub at_ms: i64,
    pub person_id: String,
    pub kind: ExitKind,
    pub item_id: Option<String>,
}

#[derive(Debug, Clone)]
pub struct ExitAlert {
    pub person_id: String,
    pub kind: ExitKind,
    pub count: usize,
    pub per_minutes: u64,
    pub stopped: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ExitWatchError {
    TooMany(&'static str),
    StoreFailed(String),
    AlertFailed(String),
}

impl ExitWatchError {
    pub fn status_code(&self) -> u16 {
        match self {
            Self::TooMany(_) => 429,
            Self::StoreFailed(_) | Self::AlertFailed(_) => 500,
        }
    }
}

impl std::fmt::Display for ExitWatchError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::TooMany(m) => f.write_str(m),
            Self::StoreFailed(m) => f.write_str(m),
            Self::AlertFailed(m) => f.write_str(m),
        }
    }
}

impl std::error::Error for ExitWatchError {}

pub trait ExitStore: Send + Sync {
    /// Atomically records the event and returns the count within `(since_ms, at_ms]`.
    fn record_and_count(
        &self,
        event: ExitEvent,
        since_ms: i64,
    ) -> impl Future<Output = Result<usize, ExitWatchError>> + Send;
}

/// Thread-safe in-memory store for tests and sample-data mode.
#[derive(Default)]
pub struct MemoryStore {
    events: Mutex<Vec<ExitEvent>>,
}

impl ExitStore for MemoryStore {
    async fn record_and_count(
        &self,
        event: ExitEvent,
        since_ms: i64,
    ) -> Result<usize, ExitWatchError> {
        let mut guard = self
            .events
            .lock()
            .map_err(|_| ExitWatchError::StoreFailed("exit store lock poisoned".into()))?;
        let person_id = event.person_id.clone();
        let kind = event.kind;
        guard.push(event);
        let count = guard
            .iter()
            .filter(|e| e.person_id == person_id && e.kind == kind && e.at_ms > since_ms)
            .count();
        Ok(count)
    }
}

pub struct ExitWatch<S: ExitStore> {
    settings: ExitWatchSettings,
    store: S,
}

impl<S: ExitStore> ExitWatch<S> {
    pub fn new(settings: ExitWatchSettings, store: S) -> Self {
        Self { settings, store }
    }

    /// Call before sending a file or export. If recording fails, returns an error so nothing leaves.
    pub async fn before_exit<F, Fut>(
        &self,
        person_id: &str,
        kind: ExitKind,
        item_id: Option<String>,
        now_ms: i64,
        on_alert: F,
    ) -> Result<(), ExitWatchError>
    where
        F: FnOnce(ExitAlert) -> Fut,
        Fut: Future<Output = Result<(), String>>,
    {
        let limit = self.settings.limits.get(&kind).copied().ok_or_else(|| {
            ExitWatchError::StoreFailed(format!("missing exit-watch limit for {}", kind.as_str()))
        })?;
        let window_ms = (limit.per_minutes as i64).saturating_mul(60_000);
        let since_ms = now_ms.saturating_sub(window_ms);

        let count = self
            .store
            .record_and_count(
                ExitEvent {
                    at_ms: now_ms,
                    person_id: person_id.to_string(),
                    kind,
                    item_id,
                },
                since_ms,
            )
            .await?;

        let stopped = limit.stop_at > 0 && count > limit.stop_at;
        if count >= limit.alert_at {
            let alert_res = on_alert(ExitAlert {
                person_id: person_id.to_string(),
                kind,
                count,
                per_minutes: limit.per_minutes,
                stopped,
            })
            .await;
            if let Err(e) = alert_res
                && !stopped
            {
                return Err(ExitWatchError::AlertFailed(e));
            }
        }
        if stopped {
            return Err(ExitWatchError::TooMany(
                "Too many downloads. Try again later.",
            ));
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;

    fn default_settings() -> ExitWatchSettings {
        let mut limits = HashMap::new();
        limits.insert(
            ExitKind::Download,
            Limit {
                per_minutes: 60,
                alert_at: 30,
                stop_at: 100,
            },
        );
        limits.insert(
            ExitKind::Export,
            Limit {
                per_minutes: 1440,
                alert_at: 3,
                stop_at: 10,
            },
        );
        limits.insert(
            ExitKind::NotFound,
            Limit {
                per_minutes: 10,
                alert_at: 15,
                stop_at: 0,
            },
        );
        ExitWatchSettings { limits }
    }

    struct FailingStore;
    impl ExitStore for FailingStore {
        async fn record_and_count(
            &self,
            _event: ExitEvent,
            _since_ms: i64,
        ) -> Result<usize, ExitWatchError> {
            Err(ExitWatchError::StoreFailed("down".into()))
        }
    }

    #[tokio::test]
    async fn hook9_alerts_blocks_and_handles_concurrency() {
        let watch = ExitWatch::new(default_settings(), MemoryStore::default());
        let alerts = Arc::new(Mutex::new(Vec::<ExitAlert>::new()));
        let mut now_ms: i64 = 1_000_000_000_000;

        // 29 downloads: no alert
        for _ in 1..30 {
            let a = Arc::clone(&alerts);
            watch
                .before_exit(
                    "p1",
                    ExitKind::Download,
                    None,
                    now_ms,
                    move |al| async move {
                        a.lock().unwrap().push(al);
                        Ok(())
                    },
                )
                .await
                .unwrap();
        }
        assert_eq!(alerts.lock().unwrap().len(), 0);

        // 30th download alerts
        {
            let a = Arc::clone(&alerts);
            watch
                .before_exit(
                    "p1",
                    ExitKind::Download,
                    None,
                    now_ms,
                    move |al| async move {
                        a.lock().unwrap().push(al);
                        Ok(())
                    },
                )
                .await
                .unwrap();
        }
        assert_eq!(alerts.lock().unwrap().len(), 1);

        // Downloads 31..=100 succeed; 101st is blocked
        for _ in 30..100 {
            watch
                .before_exit("p1", ExitKind::Download, None, now_ms, |_| async { Ok(()) })
                .await
                .unwrap();
        }
        assert_eq!(
            watch
                .before_exit("p1", ExitKind::Download, None, now_ms, |_| async { Ok(()) })
                .await,
            Err(ExitWatchError::TooMany(
                "Too many downloads. Try again later."
            ))
        );

        // Another person can still download
        assert!(
            watch
                .before_exit("p2", ExitKind::Download, None, now_ms, |_| async { Ok(()) })
                .await
                .is_ok()
        );

        // Same person after window passes can download again
        now_ms += 61 * 60_000;
        assert!(
            watch
                .before_exit("p1", ExitKind::Download, None, now_ms, |_| async { Ok(()) })
                .await
                .is_ok()
        );

        // 120 concurrent requests at the exact same instant: at most 100 succeed
        let concurrent = Arc::new(ExitWatch::new(default_settings(), MemoryStore::default()));
        let mut handles = Vec::new();
        for _ in 0..120 {
            let w = Arc::clone(&concurrent);
            handles.push(tokio::spawn(async move {
                w.before_exit(
                    "p1",
                    ExitKind::Download,
                    None,
                    2_000_000_000_000,
                    |_| async { Ok(()) },
                )
                .await
                .is_ok()
            }));
        }
        let mut passed = 0usize;
        for h in handles {
            if h.await.unwrap() {
                passed += 1;
            }
        }
        assert_eq!(passed, 100);

        // Store failure refuses download
        let broken = ExitWatch::new(default_settings(), FailingStore);
        assert!(matches!(
            broken
                .before_exit("p1", ExitKind::Download, None, now_ms, |_| async { Ok(()) })
                .await,
            Err(ExitWatchError::StoreFailed(_))
        ));
    }
}
