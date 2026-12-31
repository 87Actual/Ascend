//! Hook 7. No data loads until the app knows who is asking.
//! Every signed-in request goes through `IdentityGate::with_person`. It opens one transaction,
//! sets `app.person_id` and `statement_timeout` transaction-locally (`true`), blocks tampering
//! queries, verifies `app.person_id` is empty after commit, and discards any uncertain connection.

use serde::Deserialize;
use std::future::Future;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use uuid::Uuid;

#[derive(Debug, Clone, Deserialize)]
pub struct IdentitySettings {
    pub max_seconds: u32,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum IdentityError {
    NotSignedIn(&'static str),
    UnsafeSetup(String),
    QueryFailed(String),
}

impl IdentityError {
    pub fn status_code(&self) -> u16 {
        match self {
            Self::NotSignedIn(_) => 401,
            Self::UnsafeSetup(_) | Self::QueryFailed(_) => 500,
        }
    }
}

impl std::fmt::Display for IdentityError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::NotSignedIn(m) => f.write_str(m),
            Self::UnsafeSetup(m) => f.write_str(m),
            Self::QueryFailed(m) => f.write_str(m),
        }
    }
}

impl std::error::Error for IdentityError {}

/// Exact startup check from `security-hooks/app-modules/identity.ts`.
pub const SAFE_LOGIN_SQL: &str = "select \
  (select bool_or(rolsuper or rolbypassrls) from pg_roles r where pg_has_role(current_user, r.oid, 'member')) as skips_rules, \
  exists (select from pg_tables where schemaname = 'app' and pg_has_role(current_user, tableowner, 'member')) as owns_tables, \
  (select count(*) from pg_class where relnamespace = 'app'::regnamespace and relkind = 'r' and not relrowsecurity) as unprotected";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SafeLoginCheck {
    pub skips_rules: bool,
    pub owns_tables: bool,
    pub unprotected: i64,
}

pub fn verify_safe_login(check: SafeLoginCheck) -> Result<(), IdentityError> {
    if check.skips_rules || check.owns_tables || check.unprotected != 0 {
        return Err(IdentityError::UnsafeSetup(
            "This database login can skip the row rules. Connect as portal_api.".to_string(),
        ));
    }
    Ok(())
}

/// Validates a person UUID from a verified server session. Never accepts SQL fragments or blanks.
pub fn validate_person_id(person_id: Option<&str>) -> Result<Uuid, IdentityError> {
    let Some(raw) = person_id else {
        return Err(IdentityError::NotSignedIn("Not signed in"));
    };
    if raw.len() != 36 {
        return Err(IdentityError::NotSignedIn("Not signed in"));
    }
    Uuid::parse_str(raw).map_err(|_| IdentityError::NotSignedIn("Not signed in"))
}

/// Mirrors the TAMPER check in `identity.ts`: blocks queries that try to change `app.person_id`,
/// switch roles, end/start transactions, or stack multiple statements.
pub fn check_query_tamper(sql: &str) -> Result<(), IdentityError> {
    let lower = sql.to_ascii_lowercase();
    let trimmed = lower.trim_start();

    if lower.contains("app.person_id") {
        return Err(IdentityError::UnsafeSetup(
            "A query tried to change who is asking.".to_string(),
        ));
    }

    for word in ["set_config", "reset"] {
        if contains_word(&lower, word) {
            return Err(IdentityError::UnsafeSetup(
                "A query tried to change who is asking.".to_string(),
            ));
        }
    }

    // Block `set [local|session] (role|session)`
    let tokens: Vec<&str> = lower.split_whitespace().collect();
    for window in tokens.windows(2) {
        if window[0] == "set" && (window[1] == "role" || window[1] == "session") {
            return Err(IdentityError::UnsafeSetup(
                "A query tried to change who is asking.".to_string(),
            ));
        }
    }
    for window in tokens.windows(3) {
        if window[0] == "set"
            && (window[1] == "local" || window[1] == "session")
            && (window[2] == "role" || window[2] == "session")
        {
            return Err(IdentityError::UnsafeSetup(
                "A query tried to change who is asking.".to_string(),
            ));
        }
    }

    // Block transaction boundary statements at the start of a query
    let first_word = trimmed
        .split(|c: char| !c.is_ascii_alphanumeric() && c != '_')
        .next()
        .unwrap_or("");
    if matches!(
        first_word,
        "begin" | "start" | "commit" | "end" | "rollback" | "abort" | "savepoint" | "release"
    ) {
        return Err(IdentityError::UnsafeSetup(
            "A query tried to change who is asking.".to_string(),
        ));
    }

    // Block stacked queries (`; <non-whitespace>`)
    if let Some(semi) = lower.find(';')
        && lower[semi + 1..].chars().any(|c| !c.is_whitespace())
    {
        return Err(IdentityError::UnsafeSetup(
            "A query tried to change who is asking.".to_string(),
        ));
    }

    Ok(())
}

fn contains_word(haystack: &str, needle: &str) -> bool {
    haystack
        .split(|c: char| !c.is_ascii_alphanumeric() && c != '_')
        .any(|token| token == needle)
}

/// Abstract connection contract so both `sqlx::PgPool` (Step 6) and in-memory proof mocks work identically.
pub trait IdentityConnection: Send {
    fn begin(&mut self) -> impl Future<Output = Result<(), IdentityError>> + Send;
    fn set_tx_person(
        &mut self,
        person_id: Uuid,
        timeout_ms: u32,
    ) -> impl Future<Output = Result<(), IdentityError>> + Send;
    fn query_text(
        &mut self,
        sql: &str,
        params: &[String],
    ) -> impl Future<Output = Result<Vec<String>, IdentityError>> + Send;
    fn commit(&mut self) -> impl Future<Output = Result<(), IdentityError>> + Send;
    fn rollback(&mut self) -> impl Future<Output = Result<(), IdentityError>> + Send;
    fn current_person_setting(
        &mut self,
    ) -> impl Future<Output = Result<String, IdentityError>> + Send;
    fn check_safe_login(
        &mut self,
    ) -> impl Future<Output = Result<SafeLoginCheck, IdentityError>> + Send;
    fn release(self, destroy: bool);
}

pub trait IdentityPool: Send + Sync {
    type Conn: IdentityConnection;
    fn connect(&self) -> impl Future<Output = Result<Self::Conn, IdentityError>> + Send;
}

/// Guarded query handle active only while the request transaction is open.
pub struct ScopedQuery<'a, C: IdentityConnection> {
    conn: &'a mut C,
    open: Arc<AtomicBool>,
}

impl<'a, C: IdentityConnection> ScopedQuery<'a, C> {
    pub async fn query(
        &mut self,
        sql: &str,
        params: &[String],
    ) -> Result<Vec<String>, IdentityError> {
        if !self.open.load(Ordering::SeqCst) {
            return Err(IdentityError::UnsafeSetup(
                "This request has already ended.".to_string(),
            ));
        }
        check_query_tamper(sql)?;
        self.conn.query_text(sql, params).await
    }

    pub fn token(&self) -> ScopeToken {
        ScopeToken {
            open: Arc::clone(&self.open),
        }
    }
}

/// Allows verifying post-request handle rejection even after the borrow ends.
#[derive(Clone)]
pub struct ScopeToken {
    open: Arc<AtomicBool>,
}

impl ScopeToken {
    pub fn ensure_open(&self) -> Result<(), IdentityError> {
        if !self.open.load(Ordering::SeqCst) {
            return Err(IdentityError::UnsafeSetup(
                "This request has already ended.".to_string(),
            ));
        }
        Ok(())
    }
}

pub struct IdentityGate<P: IdentityPool> {
    pool: P,
    settings: IdentitySettings,
}

impl<P: IdentityPool> IdentityGate<P> {
    pub fn new(pool: P, settings: IdentitySettings) -> Self {
        Self { pool, settings }
    }

    pub async fn assert_safe_login(&self) -> Result<(), IdentityError> {
        let mut conn = self.pool.connect().await?;
        let res = conn.check_safe_login().await;
        conn.release(false);
        verify_safe_login(res?)
    }

    pub async fn with_person<T, F>(
        &self,
        person_id: Option<&str>,
        work: F,
    ) -> Result<T, IdentityError>
    where
        F: AsyncFnOnce(&mut ScopedQuery<'_, P::Conn>) -> Result<T, IdentityError>,
    {
        let uuid = validate_person_id(person_id)?;
        let mut conn = self.pool.connect().await?;
        let open = Arc::new(AtomicBool::new(true));
        let mut committed = false;
        let mut clean = false;

        let outcome: Result<T, IdentityError> = async {
            conn.begin().await?;
            let timeout_ms = self.settings.max_seconds.saturating_mul(1000);
            conn.set_tx_person(uuid, timeout_ms).await?;

            let mut scoped = ScopedQuery {
                conn: &mut conn,
                open: Arc::clone(&open),
            };
            let result = work(&mut scoped).await?;
            open.store(false, Ordering::SeqCst);

            conn.commit().await?;
            committed = true;
            let left_over = conn.current_person_setting().await?;
            clean = left_over.is_empty();
            if !clean {
                return Err(IdentityError::UnsafeSetup(
                    "The last person was still set on this connection.".to_string(),
                ));
            }
            Ok(result)
        }
        .await;

        if outcome.is_err() && !committed {
            open.store(false, Ordering::SeqCst);
            clean = conn.rollback().await.is_ok();
        }
        conn.release(!clean);
        outcome
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex;

    #[derive(Clone)]
    struct MockPool {
        state: Arc<Mutex<MockState>>,
    }

    struct MockState {
        in_tx: bool,
        tx_person: Option<String>,
        session_person: Option<String>,
        destroyed_count: usize,
        safe_login: SafeLoginCheck,
        leak_after_commit: bool,
    }

    struct MockConn {
        state: Arc<Mutex<MockState>>,
    }

    impl IdentityConnection for MockConn {
        async fn begin(&mut self) -> Result<(), IdentityError> {
            self.state.lock().unwrap().in_tx = true;
            Ok(())
        }
        async fn set_tx_person(
            &mut self,
            person_id: Uuid,
            _timeout_ms: u32,
        ) -> Result<(), IdentityError> {
            self.state.lock().unwrap().tx_person = Some(person_id.to_string());
            Ok(())
        }
        async fn query_text(
            &mut self,
            sql: &str,
            _params: &[String],
        ) -> Result<Vec<String>, IdentityError> {
            if sql.contains("no_such_column") {
                return Err(IdentityError::QueryFailed("column does not exist".into()));
            }
            let st = self.state.lock().unwrap();
            let who = st.tx_person.as_deref().unwrap_or("");
            let row = match who {
                "00000002-0000-4000-8000-000000000002" => vec!["Halyard Holdings LLC".to_string()],
                "00000002-0000-4000-8000-000000000006" => vec!["Second Client LLC".to_string()],
                _ => vec![],
            };
            Ok(row)
        }
        async fn commit(&mut self) -> Result<(), IdentityError> {
            let mut st = self.state.lock().unwrap();
            st.in_tx = false;
            if st.leak_after_commit {
                st.session_person = st.tx_person.clone();
            }
            st.tx_person = None;
            Ok(())
        }
        async fn rollback(&mut self) -> Result<(), IdentityError> {
            let mut st = self.state.lock().unwrap();
            st.in_tx = false;
            st.tx_person = None;
            Ok(())
        }
        async fn current_person_setting(&mut self) -> Result<String, IdentityError> {
            let st = self.state.lock().unwrap();
            Ok(st.session_person.clone().unwrap_or_default())
        }
        async fn check_safe_login(&mut self) -> Result<SafeLoginCheck, IdentityError> {
            Ok(self.state.lock().unwrap().safe_login)
        }
        fn release(self, destroy: bool) {
            if destroy {
                self.state.lock().unwrap().destroyed_count += 1;
            }
        }
    }

    impl IdentityPool for MockPool {
        type Conn = MockConn;
        async fn connect(&self) -> Result<Self::Conn, IdentityError> {
            Ok(MockConn {
                state: Arc::clone(&self.state),
            })
        }
    }

    fn make_pool(safe: SafeLoginCheck) -> MockPool {
        MockPool {
            state: Arc::new(Mutex::new(MockState {
                in_tx: false,
                tx_person: None,
                session_person: None,
                destroyed_count: 0,
                safe_login: safe,
                leak_after_commit: false,
            })),
        }
    }

    #[tokio::test]
    async fn hook7_enforces_identity_isolation_and_tamper_guards() {
        let dana = "00000002-0000-4000-8000-000000000002";
        let other = "00000002-0000-4000-8000-000000000006";

        let pool = make_pool(SafeLoginCheck {
            skips_rules: false,
            owns_tables: false,
            unprotected: 0,
        });
        let gate = IdentityGate::new(pool.clone(), IdentitySettings { max_seconds: 10 });

        // Safe login passes
        assert!(gate.assert_safe_login().await.is_ok());

        // Unsigned / forged identity rejected before touching DB
        assert_eq!(
            gate.with_person(None, async |_| Ok(())).await,
            Err(IdentityError::NotSignedIn("Not signed in"))
        );
        assert_eq!(
            gate.with_person(Some("x' or '1'='1"), async |_| Ok(()))
                .await,
            Err(IdentityError::NotSignedIn("Not signed in"))
        );

        // Signed-in owner sees own record; next person on same pool sees only theirs
        let a = gate
            .with_person(Some(dana), async |q| {
                q.query("select name from app.client", &[]).await
            })
            .await
            .unwrap();
        let b = gate
            .with_person(Some(other), async |q| {
                q.query("select name from app.client", &[]).await
            })
            .await
            .unwrap();
        assert_eq!(a, vec!["Halyard Holdings LLC"]);
        assert_eq!(b, vec!["Second Client LLC"]);

        // Crash mid-request rolls back and clears person
        let err = gate
            .with_person(Some(dana), async |q| {
                q.query("select no_such_column from app.client", &[]).await
            })
            .await;
        assert!(matches!(err, Err(IdentityError::QueryFailed(_))));
        assert!(pool.state.lock().unwrap().tx_person.is_none());

        // Attempting to switch person mid-request is blocked
        let tamper = gate
            .with_person(Some(dana), async |q| {
                q.query(
                    "select set_config('app.person_id', $1, true)",
                    &[other.into()],
                )
                .await
            })
            .await;
        assert!(matches!(tamper, Err(IdentityError::UnsafeSetup(_))));

        // Token after request ends reports closed
        let tok = gate
            .with_person(Some(dana), async |q| Ok(q.token()))
            .await
            .unwrap();
        assert!(matches!(
            tok.ensure_open(),
            Err(IdentityError::UnsafeSetup(_))
        ));

        // Leaked person after commit destroys the connection
        pool.state.lock().unwrap().leak_after_commit = true;
        let leaked = gate.with_person(Some(dana), async |_| Ok(())).await;
        assert!(matches!(leaked, Err(IdentityError::UnsafeSetup(_))));
        assert_eq!(pool.state.lock().unwrap().destroyed_count, 1);

        // Admin login refused at startup
        let boss = IdentityGate::new(
            make_pool(SafeLoginCheck {
                skips_rules: true,
                owns_tables: false,
                unprotected: 0,
            }),
            IdentitySettings { max_seconds: 10 },
        );
        assert!(matches!(
            boss.assert_safe_login().await,
            Err(IdentityError::UnsafeSetup(_))
        ));
    }
}
