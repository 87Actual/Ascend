//! Aircraft owner portal release 1 server.
//! Step 1 serves the in-memory sample-data API (`api/sample-data.json`), live `design/tokens.json`,
//! and the statically bundled React UI (`dist/`).

pub mod models;
pub mod routes;
pub mod sample_store;

use ascend_security_hooks::load_policy;
use ascend_security_hooks::log_scrubber::ScrubberSettings;
use axum::Router;
use axum::http::HeaderValue;
use axum::http::header::{REFERRER_POLICY, X_CONTENT_TYPE_OPTIONS, X_FRAME_OPTIONS};
use axum::routing::{get, patch, post, put};
use routes::AppState;
use sample_store::SampleStore;
use std::path::{Path, PathBuf};
use std::sync::{Arc, RwLock};
use tower_http::services::{ServeDir, ServeFile};
use tower_http::set_header::SetResponseHeaderLayer;

#[derive(Debug, Clone)]
pub struct ServerConfig {
    pub sample_data_path: PathBuf,
    pub tokens_path: PathBuf,
    pub policy_path: PathBuf,
    pub dist_dir: PathBuf,
}

impl ServerConfig {
    pub fn from_root(root: impl AsRef<Path>) -> Self {
        let root = root.as_ref();
        Self {
            sample_data_path: root.join("api/sample-data.json"),
            tokens_path: root.join("design/tokens.json"),
            policy_path: root.join("security-hooks/policy.json"),
            dist_dir: root.join("dist"),
        }
    }
}

fn load_scrubber_settings(policy_path: &Path) -> ScrubberSettings {
    if let Ok(policy) = load_policy(policy_path) {
        return policy.hooks.log_scrubber.settings;
    }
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

pub fn build_app(config: &ServerConfig) -> Result<Router, String> {
    let store = SampleStore::from_files(&config.sample_data_path, &config.tokens_path)?;
    let scrubber = load_scrubber_settings(&config.policy_path);
    let state = AppState {
        store: Arc::new(RwLock::new(store)),
        scrubber: Arc::new(scrubber),
    };

    let api = Router::new()
        .route("/brand", get(routes::get_brand).put(routes::set_brand))
        .route("/me", get(routes::get_me))
        .route(
            "/clients",
            get(routes::list_clients).post(routes::create_client),
        )
        .route("/clients/{clientId}", get(routes::get_client))
        .route("/clients/{clientId}/activity", get(routes::get_activity))
        .route("/clients/{clientId}/people", post(routes::add_person))
        .route(
            "/clients/{clientId}/people/{personId}/access",
            put(routes::set_access),
        )
        .route("/clients/{clientId}/export", get(routes::export_client))
        .route(
            "/agreements/{agreementId}/accept",
            post(routes::accept_agreement),
        )
        .route("/aircraft", get(routes::list_aircraft))
        .route("/aircraft/{aircraftId}", patch(routes::update_aircraft))
        .route(
            "/time-entries",
            get(routes::list_time_entries).post(routes::add_time_entry),
        )
        .route(
            "/invoices",
            get(routes::list_invoices).post(routes::send_invoice),
        )
        .route("/invoices/{invoiceId}", get(routes::get_invoice))
        .route(
            "/invoices/{invoiceId}/payments",
            post(routes::start_payment),
        )
        .route("/webhooks/payments", post(routes::payment_webhook))
        .route(
            "/card-charges",
            get(routes::list_card_charges).post(routes::request_card_charge),
        )
        .route(
            "/card-charges/{chargeId}/decision",
            post(routes::decide_card_charge),
        )
        .route(
            "/card-charges/{chargeId}/receipt",
            post(routes::file_receipt),
        )
        .route(
            "/savings",
            get(routes::get_savings).post(routes::add_saving),
        )
        .route(
            "/reports",
            get(routes::list_reports).post(routes::publish_report),
        )
        .route("/reports/{reportId}", get(routes::get_report))
        .route("/month-end", get(routes::get_month_end))
        .route(
            "/threads",
            get(routes::list_threads).post(routes::start_thread),
        )
        .route("/threads/{threadId}/messages", post(routes::send_message))
        .route(
            "/threads/{threadId}/confirm-date",
            post(routes::confirm_date),
        )
        .route("/documents", post(routes::upload_document))
        .route(
            "/documents/{documentId}/link",
            get(routes::get_document_link),
        );

    #[cfg(feature = "dev-person-switch")]
    let api = api
        .route("/dev/people", get(routes::dev_list_people))
        .route("/dev/reset", post(routes::dev_reset));

    let index_html = config.dist_dir.join("index.html");
    let static_files =
        ServeDir::new(&config.dist_dir).not_found_service(ServeFile::new(index_html));

    Ok(Router::new()
        .route("/healthz", get(|| async { "ok" }))
        .route("/design/tokens.json", get(routes::get_tokens))
        .route(
            "/documents/sample/{documentId}/{fileName}",
            get(routes::sample_document_download),
        )
        .nest("/api/v1", api)
        .fallback_service(static_files)
        .with_state(state)
        .layer(SetResponseHeaderLayer::overriding(
            X_CONTENT_TYPE_OPTIONS,
            HeaderValue::from_static("nosniff"),
        ))
        .layer(SetResponseHeaderLayer::overriding(
            X_FRAME_OPTIONS,
            HeaderValue::from_static("DENY"),
        ))
        .layer(SetResponseHeaderLayer::overriding(
            REFERRER_POLICY,
            HeaderValue::from_static("no-referrer"),
        )))
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::Body;
    use axum::http::header::CACHE_CONTROL;
    use axum::http::{Method, Request, StatusCode};
    use http_body_util::BodyExt;
    use serde_json::{Value, json};
    use std::fs;
    use tower::ServiceExt;
    use uuid::Uuid;

    const MGR_1: &str = "00000002-0000-4000-8000-000000000001";
    const DANA: &str = "00000002-0000-4000-8000-000000000002";
    const MARCUS: &str = "00000002-0000-4000-8000-000000000003";
    const PRIYA: &str = "00000002-0000-4000-8000-000000000004";
    const MGR_2: &str = "00000002-0000-4000-8000-000000000005";
    const OWNER_2: &str = "00000002-0000-4000-8000-000000000006";
    const CLIENT_1: &str = "00000003-0000-4000-8000-000000000001";
    const AC_1: &str = "00000004-0000-4000-8000-000000000001";
    const INV_1042: &str = "00000006-0000-4000-8000-000000001042";
    const INV_1043: &str = "00000006-0000-4000-8000-000000001043";
    const CHG_TIRES: &str = "00000009-0000-4000-8000-000000000001";
    const REP_1: &str = "00000011-0000-4000-8000-000000000001";
    const THREAD_1: &str = "00000012-0000-4000-8000-000000000001";

    fn repo_root() -> PathBuf {
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .expect("workspace root")
            .to_path_buf()
    }

    fn test_app() -> Router {
        build_app(&ServerConfig::from_root(repo_root())).expect("build sample app")
    }

    async fn send(
        app: &Router,
        method: Method,
        uri: &str,
        person: Option<&str>,
        idem: Option<&str>,
        body: Option<Value>,
    ) -> (StatusCode, axum::http::HeaderMap, Value) {
        let mut builder = Request::builder().method(method).uri(uri);
        if let Some(p) = person {
            builder = builder.header("x-dev-person-id", p);
        }
        if let Some(k) = idem {
            builder = builder.header("idempotency-key", k);
        }
        let req = match body {
            Some(v) => builder
                .header("content-type", "application/json")
                .body(Body::from(v.to_string()))
                .unwrap(),
            None => builder.body(Body::empty()).unwrap(),
        };
        let resp = app.clone().oneshot(req).await.unwrap();
        let status = resp.status();
        let headers = resp.headers().clone();
        let bytes = resp.into_body().collect().await.unwrap().to_bytes();
        let parsed = if bytes.is_empty() {
            Value::Null
        } else {
            serde_json::from_slice(&bytes)
                .unwrap_or(Value::String(String::from_utf8_lossy(&bytes).into_owned()))
        };
        (status, headers, parsed)
    }

    #[tokio::test]
    async fn signed_out_can_read_brand_and_tokens_but_not_private_data() {
        let app = test_app();
        let (st, hdrs, brand) = send(&app, Method::GET, "/api/v1/brand", None, None, None).await;
        assert_eq!(st, StatusCode::OK);
        assert_eq!(hdrs.get(CACHE_CONTROL).unwrap(), "no-store");
        assert_eq!(brand["name"], "Your Company");
        assert_eq!(brand["color"], "#1746d1");

        for path in [
            "/api/v1/me",
            "/api/v1/clients",
            "/api/v1/invoices",
            "/api/v1/aircraft",
        ] {
            let (st, _, err) = send(&app, Method::GET, path, None, None, None).await;
            assert_eq!(st, StatusCode::UNAUTHORIZED, "{path} must require sign-in");
            assert_eq!(err["code"], "not_signed_in");
        }
    }

    #[tokio::test]
    async fn live_tokens_json_changes_are_served_immediately_on_reload() {
        let tmp = std::env::temp_dir().join(format!("ascend-tokens-{}", Uuid::new_v4()));
        fs::create_dir_all(&tmp).unwrap();
        let tokens_path = tmp.join("tokens.json");
        fs::copy(repo_root().join("design/tokens.json"), &tokens_path).unwrap();

        let mut cfg = ServerConfig::from_root(repo_root());
        cfg.tokens_path = tokens_path.clone();
        let app = build_app(&cfg).unwrap();

        let (st1, _, b1) = send(&app, Method::GET, "/api/v1/brand", None, None, None).await;
        assert_eq!(st1, StatusCode::OK);
        assert_eq!(b1["color"], "#1746d1");

        // Simulate editing brand.color in design/tokens.json and reloading
        let updated = fs::read_to_string(&tokens_path)
            .unwrap()
            .replace("#1746d1", "#0a6b4a");
        fs::write(&tokens_path, updated).unwrap();

        let (st2, _, b2) = send(&app, Method::GET, "/api/v1/brand", None, None, None).await;
        assert_eq!(st2, StatusCode::OK);
        assert_eq!(b2["color"], "#0a6b4a");

        let (st3, hdrs3, t3) =
            send(&app, Method::GET, "/design/tokens.json", None, None, None).await;
        assert_eq!(st3, StatusCode::OK);
        assert_eq!(hdrs3.get(CACHE_CONTROL).unwrap(), "no-store");
        assert_eq!(t3["brand"]["color"], "#0a6b4a");

        let _ = fs::remove_dir_all(&tmp);
    }

    #[tokio::test]
    async fn dana_figures_match_spec_and_card_approval_never_changes_amount_due() {
        let app = test_app();

        // Check due invoices = $11,862.50 (1,186,250 cents)
        let (st, _, invs) = send(
            &app,
            Method::GET,
            "/api/v1/invoices?status=due",
            Some(DANA),
            None,
            None,
        )
        .await;
        assert_eq!(st, StatusCode::OK);
        let due_cents: i64 = invs
            .as_array()
            .unwrap()
            .iter()
            .map(|i| i["totalCents"].as_i64().unwrap())
            .sum();
        assert_eq!(due_cents, 1_186_250);

        // Check 2026 savings: $116,900 proven, $69,062.50 fees, $47,837.50 after fees, $22,000 estimate separate
        let (st, _, sav) = send(
            &app,
            Method::GET,
            "/api/v1/savings?year=2026",
            Some(DANA),
            None,
            None,
        )
        .await;
        assert_eq!(st, StatusCode::OK);
        assert_eq!(sav["provenCents"], 11_690_000);
        assert_eq!(sav["feesCents"], 6_906_250);
        assert_eq!(sav["afterFeesCents"], 4_783_750);
        assert_eq!(sav["estimatedCents"], 2_200_000);

        // Approve the $24,850 Dunlop tire & brake kit charge
        let (st, _, decided) = send(
            &app,
            Method::POST,
            &format!("/api/v1/card-charges/{CHG_TIRES}/decision"),
            Some(DANA),
            None,
            Some(json!({ "approve": true })),
        )
        .await;
        assert_eq!(st, StatusCode::OK);
        assert_eq!(decided["status"], "approved");
        assert_eq!(decided["approval"], "person");
        assert_eq!(decided["approvedBy"], DANA);

        // Amount due must remain $11,862.50
        let (_, _, invs_after) = send(
            &app,
            Method::GET,
            "/api/v1/invoices?status=due",
            Some(DANA),
            None,
            None,
        )
        .await;
        let due_after: i64 = invs_after
            .as_array()
            .unwrap()
            .iter()
            .map(|i| i["totalCents"].as_i64().unwrap())
            .sum();
        assert_eq!(due_after, 1_186_250);
    }

    #[tokio::test]
    async fn access_matrix_enforces_roles_isolation_and_manager_limits() {
        let app = test_app();

        // Marcus (co-owner): sees only N045HH; N012HH invoice returns 404 (not 403); cannot pay
        let (_, _, acs) = send(
            &app,
            Method::GET,
            "/api/v1/aircraft",
            Some(MARCUS),
            None,
            None,
        )
        .await;
        assert_eq!(acs.as_array().unwrap().len(), 1);
        assert_eq!(acs[0]["tail"], "N045HH");

        let (st, _, _) = send(
            &app,
            Method::GET,
            &format!("/api/v1/invoices/{INV_1042}"),
            Some(MARCUS),
            None,
            None,
        )
        .await;
        assert_eq!(st, StatusCode::NOT_FOUND);

        let (st, _, _) = send(
            &app,
            Method::POST,
            &format!("/api/v1/invoices/{INV_1043}/payments"),
            Some(MARCUS),
            Some(&Uuid::new_v4().to_string()),
            None,
        )
        .await;
        assert_eq!(st, StatusCode::FORBIDDEN);

        // Priya (accounting): Dec month-end = $11,862.50 invoiced + $34,950 card; no savings/reports; can pay once
        let (st, _, pack) = send(
            &app,
            Method::GET,
            "/api/v1/month-end?month=2026-12",
            Some(PRIYA),
            None,
            None,
        )
        .await;
        assert_eq!(st, StatusCode::OK);
        assert_eq!(pack["invoicedCents"], 1_186_250);
        assert_eq!(pack["paidByCardCents"], 3_495_000);

        let (_, _, rep_list) = send(
            &app,
            Method::GET,
            "/api/v1/reports",
            Some(PRIYA),
            None,
            None,
        )
        .await;
        assert_eq!(rep_list.as_array().unwrap().len(), 0);
        let (st, _, _) = send(
            &app,
            Method::GET,
            &format!("/api/v1/reports/{REP_1}"),
            Some(PRIYA),
            None,
            None,
        )
        .await;
        assert_eq!(st, StatusCode::NOT_FOUND);

        let (_, _, threads) = send(
            &app,
            Method::GET,
            "/api/v1/threads",
            Some(PRIYA),
            None,
            None,
        )
        .await;
        assert_eq!(threads.as_array().unwrap().len(), 1);

        let (st1, _, pay1) = send(
            &app,
            Method::POST,
            &format!("/api/v1/invoices/{INV_1042}/payments"),
            Some(PRIYA),
            Some(&Uuid::new_v4().to_string()),
            None,
        )
        .await;
        let (st2, _, pay2) = send(
            &app,
            Method::POST,
            &format!("/api/v1/invoices/{INV_1042}/payments"),
            Some(PRIYA),
            Some(&Uuid::new_v4().to_string()),
            None,
        )
        .await;
        assert_eq!(st1, StatusCode::CREATED);
        assert_eq!(st2, StatusCode::CREATED);
        assert_eq!(pay1["paymentId"], pay2["paymentId"]);

        // Manager cannot approve or pay on client's behalf
        let (st, _, _) = send(
            &app,
            Method::POST,
            &format!("/api/v1/card-charges/{CHG_TIRES}/decision"),
            Some(MGR_1),
            None,
            Some(json!({ "approve": true })),
        )
        .await;
        assert_eq!(st, StatusCode::FORBIDDEN);

        let (st, _, _) = send(
            &app,
            Method::POST,
            &format!("/api/v1/invoices/{INV_1043}/payments"),
            Some(MGR_1),
            Some(&Uuid::new_v4().to_string()),
            None,
        )
        .await;
        assert_eq!(st, StatusCode::FORBIDDEN);

        // Card numbers refused in messages
        let (st, _, err) = send(
            &app,
            Method::POST,
            &format!("/api/v1/threads/{THREAD_1}/messages"),
            Some(DANA),
            Some(&Uuid::new_v4().to_string()),
            Some(json!({ "body": "use 4111 1111 1111 1111" })),
        )
        .await;
        assert_eq!(st, StatusCode::UNPROCESSABLE_ENTITY);
        assert_eq!(err["code"], "invalid");

        // Second company's owner & manager get 404 on every first-company record
        for outsider in [OWNER_2, MGR_2] {
            for url in [
                format!("/api/v1/clients/{CLIENT_1}"),
                format!("/api/v1/invoices/{INV_1042}"),
                format!("/api/v1/reports/{REP_1}"),
            ] {
                let (st, _, _) = send(&app, Method::GET, &url, Some(outsider), None, None).await;
                assert_eq!(st, StatusCode::NOT_FOUND, "{outsider} on {url} must be 404");
            }
        }

        // Manager cannot grant pay without invoices, and turning off Marcus revokes access immediately
        let (st, _, _) = send(
            &app,
            Method::PUT,
            &format!("/api/v1/clients/{CLIENT_1}/people/{PRIYA}/access"),
            Some(MGR_1),
            None,
            Some(json!({ "active": true, "aircraftIds": [AC_1], "permissions": ["pay"] })),
        )
        .await;
        assert_eq!(st, StatusCode::UNPROCESSABLE_ENTITY);

        let (st, _, _) = send(
            &app,
            Method::PUT,
            &format!("/api/v1/clients/{CLIENT_1}/people/{MARCUS}/access"),
            Some(MGR_1),
            None,
            Some(json!({ "active": false, "aircraftIds": [], "permissions": ["invoices"] })),
        )
        .await;
        assert_eq!(st, StatusCode::OK);

        let (_, _, acs_after) = send(
            &app,
            Method::GET,
            "/api/v1/aircraft",
            Some(MARCUS),
            None,
            None,
        )
        .await;
        assert_eq!(acs_after.as_array().unwrap().len(), 0);
    }
}
