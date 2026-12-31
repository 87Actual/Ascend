//! Hook 8. Allowlist-only log scrubber.
//! Keeps a short list of validated operational fields and drops everything else so names,
//! emails, dollar amounts, card numbers, tail numbers, and message text never reach logs.

use jiff::Timestamp;
use serde::Deserialize;
use serde_json::{Map, Value};
use uuid::Uuid;

#[derive(Debug, Clone, Deserialize)]
pub struct ScrubberSettings {
    pub fields_to_keep: Vec<String>,
}

fn is_valid_event(s: &str) -> bool {
    let bytes = s.as_bytes();
    if bytes.is_empty() || bytes.len() > 60 {
        return false;
    }
    bytes[0].is_ascii_alphabetic()
        && bytes[1..]
            .iter()
            .all(|b| b.is_ascii_alphanumeric() || *b == b'_' || *b == b'.')
}

fn is_valid_error_code(s: &str) -> bool {
    !s.is_empty() && s.len() <= 40 && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')
}

fn is_valid_method(s: &str) -> bool {
    matches!(
        s,
        "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD" | "OPTIONS"
    )
}

fn sanitize_route(s: &str) -> String {
    let base = s.split(['?', '#']).next().unwrap_or("");
    base.split('/')
        .map(|seg| {
            if seg.is_empty() || seg == "v1" {
                seg.to_string()
            } else if seg.len() == 36 && Uuid::parse_str(seg).is_ok() {
                "{id}".to_string()
            } else if is_template_param(seg) || is_safe_segment(seg) {
                seg.to_string()
            } else {
                "{removed}".to_string()
            }
        })
        .collect::<Vec<_>>()
        .join("/")
}

fn is_template_param(seg: &str) -> bool {
    seg.len() >= 3
        && seg.starts_with('{')
        && seg.ends_with('}')
        && seg[1..seg.len() - 1]
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_')
}

fn is_safe_segment(seg: &str) -> bool {
    let bytes = seg.as_bytes();
    !bytes.is_empty()
        && bytes.len() <= 30
        && bytes[0].is_ascii_lowercase()
        && bytes[1..]
            .iter()
            .all(|b| b.is_ascii_lowercase() || *b == b'-')
}

fn validate_field(key: &str, value: &Value) -> Option<Value> {
    match key {
        "event" => value
            .as_str()
            .filter(|s| is_valid_event(s))
            .map(|s| Value::String(s.to_string())),
        "error_code" => value
            .as_str()
            .filter(|s| is_valid_error_code(s))
            .map(|s| Value::String(s.to_string())),
        "request_id" => value
            .as_str()
            .filter(|s| s.len() == 36 && Uuid::parse_str(s).is_ok())
            .map(|s| Value::String(s.to_string())),
        "method" => value
            .as_str()
            .filter(|s| is_valid_method(s))
            .map(|s| Value::String(s.to_string())),
        "status" => value
            .as_i64()
            .filter(|n| (100..=599).contains(n))
            .map(|n| Value::Number(n.into())),
        "duration_ms" => value
            .as_f64()
            .filter(|n| n.is_finite())
            .map(|n| Value::Number((n.round() as i64).into())),
        "route" => value.as_str().map(|s| Value::String(sanitize_route(s))),
        _ => None,
    }
}

pub fn scrub(record: &Map<String, Value>, settings: &ScrubberSettings) -> Map<String, Value> {
    let mut out = Map::new();
    let mut dropped: u64 = 0;

    for (k, v) in record {
        let kept = if settings.fields_to_keep.iter().any(|allowed| allowed == k) {
            validate_field(k, v)
        } else {
            None
        };
        match kept {
            Some(safe) => {
                out.insert(k.clone(), safe);
            }
            None => {
                dropped += 1;
            }
        }
    }

    if dropped > 0 {
        out.insert("fields_removed".to_string(), Value::Number(dropped.into()));
    }
    out
}

/// Formats one scrubbed JSON log line with an ISO-8601 UTC timestamp.
pub fn format_log_line(record: &Map<String, Value>, settings: &ScrubberSettings) -> String {
    let mut line = Map::new();
    line.insert(
        "at".to_string(),
        Value::String(Timestamp::now().to_string()),
    );
    for (k, v) in scrub(record, settings) {
        line.insert(k, v);
    }
    serde_json::to_string(&line).unwrap_or_else(|_| "{\"event\":\"log_serialize_error\"}".into())
}

/// Keeps only an error's code/type — never its message, which could quote customer data.
pub fn describe_error(code: Option<&str>, fallback_kind: &str) -> Map<String, Value> {
    let mut m = Map::new();
    m.insert("event".to_string(), Value::String("error".to_string()));
    let error_code = code.unwrap_or(fallback_kind);
    m.insert(
        "error_code".to_string(),
        Value::String(error_code.to_string()),
    );
    m
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn default_settings() -> ScrubberSettings {
        ScrubberSettings {
            fields_to_keep: vec![
                "event",
                "request_id",
                "method",
                "route",
                "status",
                "duration_ms",
                "error_code",
            ]
            .into_iter()
            .map(String::from)
            .collect(),
        }
    }

    #[test]
    fn hook8_drops_all_private_data_and_keeps_operational_fields() {
        let s = default_settings();
        let fake_card = ["4539", "1488", "0343", "6467"].join(" ");
        let private = [
            "Dana Whitlock",
            "dana@example.com",
            "2,100.00",
            fake_card.as_str(),
            "N012HH",
            "Is the jet ready?",
        ];

        let r1 = json!({
            "event": "invoice_viewed",
            "status": 200,
            "name": private[0],
            "email": private[1],
            "amount": private[2],
            "message": private[5]
        });
        let r2 = json!({
            "event": format!("paid by {}", private[0]),
            "route": format!("/clients/{}?card={}&tail=N012HH", private[0], fake_card),
            "error_code": private[1]
        });
        let r3 = Value::Object(describe_error(Some("23505"), "DbError"));

        let out = [r1, r2, r3]
            .iter()
            .map(|v| format_log_line(v.as_object().unwrap(), &s))
            .collect::<Vec<_>>()
            .join("\n");

        for secret in &private {
            assert!(!out.contains(secret), "leaked secret {secret} in {out}");
        }
        assert!(!out.contains("Dana"));

        let ok_rec = json!({
            "event": "invoice_viewed",
            "method": "GET",
            "route": "/api/v1/invoices/{invoiceId}",
            "status": 200,
            "duration_ms": 12
        });
        let line = format_log_line(ok_rec.as_object().unwrap(), &s);
        let parsed: Value = serde_json::from_str(&line).unwrap();
        assert_eq!(parsed["event"], "invoice_viewed");
        assert_eq!(parsed["route"], "/api/v1/invoices/{invoiceId}");
        assert_eq!(parsed["status"], 200);
        assert_eq!(parsed["duration_ms"], 12);
        assert!(parsed.get("fields_removed").is_none());
    }
}
