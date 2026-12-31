//! HTTP routes for `/api/v1/*`, `/design/tokens.json`, and sample document previews.

use crate::models::{
    AircraftUpdate, Brand, CardChargeDecision, CardChargeStatus, DocumentKind, ErrorBody,
    FileReceiptBody, InvoiceStatus, NewCardCharge, NewClient, NewInvoice, NewMessage, NewPerson,
    NewReport, NewSaving, NewThread, NewTimeEntry, SetAccess,
};
use crate::sample_store::{SampleStore, StoreError};
use ascend_security_hooks::log_scrubber::{ScrubberSettings, format_log_line};
use axum::Json;
use axum::extract::{Multipart, Path, Query, State};
use axum::http::header::{CACHE_CONTROL, CONTENT_DISPOSITION, CONTENT_TYPE};
use axum::http::{HeaderMap, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use serde::Deserialize;
use serde_json::{Value, json};
use std::sync::{Arc, RwLock};
use uuid::Uuid;

#[derive(Clone)]
pub struct AppState {
    pub store: Arc<RwLock<SampleStore>>,
    pub scrubber: Arc<ScrubberSettings>,
}

pub struct ApiError {
    pub status: StatusCode,
    pub code: &'static str,
    pub message: String,
    pub request_id: String,
}

impl ApiError {
    pub fn new(status: StatusCode, code: &'static str, message: impl Into<String>) -> Self {
        Self {
            status,
            code,
            message: message.into(),
            request_id: Uuid::new_v4().to_string(),
        }
    }

    pub fn from_store(err: StoreError) -> Self {
        let status =
            StatusCode::from_u16(err.status_code()).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR);
        Self::new(status, err.code(), err.message())
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let body = ErrorBody {
            code: self.code.to_string(),
            message: self.message,
            request_id: self.request_id,
        };
        (
            self.status,
            [(CACHE_CONTROL, HeaderValue::from_static("no-store"))],
            Json(body),
        )
            .into_response()
    }
}

/// Extracts caller UUID. In Steps 1–6 (feature `dev-person-switch`), accepts `X-Dev-Person-Id`.
/// In production builds (`--no-default-features` at Step 7), dev headers are compiled out.
#[cfg(feature = "dev-person-switch")]
fn caller_from_headers(headers: &HeaderMap) -> Result<Option<Uuid>, ApiError> {
    let Some(val) = headers.get("x-dev-person-id") else {
        return Ok(None);
    };
    let Ok(s) = val.to_str() else {
        return Err(ApiError::new(
            StatusCode::UNAUTHORIZED,
            "not_signed_in",
            "Sign in to continue.",
        ));
    };
    let trimmed = s.trim();
    if trimmed.is_empty() || trimmed.eq_ignore_ascii_case("none") {
        return Ok(None);
    }
    let id = Uuid::parse_str(trimmed).map_err(|_| {
        ApiError::new(
            StatusCode::UNAUTHORIZED,
            "not_signed_in",
            "Sign in to continue.",
        )
    })?;
    Ok(Some(id))
}

#[cfg(not(feature = "dev-person-switch"))]
fn caller_from_headers(_headers: &HeaderMap) -> Result<Option<Uuid>, ApiError> {
    // Wired to verified `__Host-session` cookie in Step 7.
    Ok(None)
}

fn require_idempotency_key(headers: &HeaderMap) -> Result<Uuid, ApiError> {
    let raw = headers
        .get("idempotency-key")
        .and_then(|v| v.to_str().ok())
        .ok_or_else(|| {
            ApiError::new(
                StatusCode::UNPROCESSABLE_ENTITY,
                "invalid",
                "Idempotency-Key header is required and must be a UUID.",
            )
        })?;
    Uuid::parse_str(raw.trim()).map_err(|_| {
        ApiError::new(
            StatusCode::UNPROCESSABLE_ENTITY,
            "invalid",
            "Idempotency-Key header must be a valid UUID.",
        )
    })
}

fn parse_uuid_param(raw: &str, name: &str) -> Result<Uuid, ApiError> {
    Uuid::parse_str(raw).map_err(|_| {
        ApiError::new(
            StatusCode::UNPROCESSABLE_ENTITY,
            "invalid",
            format!("{name} must be a valid UUID."),
        )
    })
}

fn json_no_store(status: StatusCode, value: Value) -> Response {
    (
        status,
        [(CACHE_CONTROL, HeaderValue::from_static("no-store"))],
        Json(value),
    )
        .into_response()
}

fn log_event(state: &AppState, event: &str, method: &str, route: &str, status: u16) {
    let rec = json!({
        "event": event,
        "request_id": Uuid::new_v4().to_string(),
        "method": method,
        "route": route,
        "status": status,
    });
    let _ = format_log_line(rec.as_object().expect("json object"), &state.scrubber);
}

// ---- Design tokens (live disk read so Step 1 reload check updates immediately) ----

pub async fn get_tokens(State(state): State<AppState>) -> Result<Response, ApiError> {
    let raw = state
        .store
        .read()
        .expect("store read lock")
        .read_tokens_raw()
        .map_err(|_| {
            ApiError::new(
                StatusCode::INTERNAL_SERVER_ERROR,
                "server_error",
                "Could not load design tokens.",
            )
        })?;
    Ok((
        StatusCode::OK,
        [
            (CONTENT_TYPE, HeaderValue::from_static("application/json")),
            (CACHE_CONTROL, HeaderValue::from_static("no-store")),
        ],
        raw,
    )
        .into_response())
}

// ---- Dev-only sample helpers (compiled out in production release builds) ----

#[cfg(feature = "dev-person-switch")]
pub async fn dev_list_people(State(state): State<AppState>) -> Response {
    let people = state
        .store
        .read()
        .expect("store read lock")
        .list_dev_people();
    json_no_store(StatusCode::OK, json!(people))
}

#[cfg(feature = "dev-person-switch")]
pub async fn dev_reset(State(state): State<AppState>) -> Result<Response, ApiError> {
    state
        .store
        .write()
        .expect("store write lock")
        .reset()
        .map_err(|_| {
            ApiError::new(
                StatusCode::INTERNAL_SERVER_ERROR,
                "server_error",
                "Could not reset sample data.",
            )
        })?;
    Ok(json_no_store(StatusCode::OK, json!({ "reset": true })))
}

// ---- Setup ----

pub async fn get_brand(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Response, ApiError> {
    let caller = caller_from_headers(&headers).unwrap_or(None);
    let brand = state
        .store
        .read()
        .expect("store read lock")
        .get_brand(caller);
    log_event(&state, "brand_read", "GET", "/api/v1/brand", 200);
    Ok(json_no_store(StatusCode::OK, json!(brand)))
}

pub async fn set_brand(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<Brand>,
) -> Result<Response, ApiError> {
    let caller = caller_from_headers(&headers)?;
    let brand = state
        .store
        .write()
        .expect("store write lock")
        .set_brand(caller, input)
        .map_err(ApiError::from_store)?;
    log_event(&state, "brand_updated", "PUT", "/api/v1/brand", 200);
    Ok(json_no_store(StatusCode::OK, json!(brand)))
}

pub async fn get_me(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Response, ApiError> {
    let caller = caller_from_headers(&headers)?;
    let me = state
        .store
        .read()
        .expect("store read lock")
        .get_me(caller)
        .map_err(ApiError::from_store)?;
    Ok(json_no_store(StatusCode::OK, json!(me)))
}

// ---- Clients ----

pub async fn list_clients(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Response, ApiError> {
    let caller = caller_from_headers(&headers)?;
    let list = state
        .store
        .read()
        .expect("store read lock")
        .list_clients(caller)
        .map_err(ApiError::from_store)?;
    Ok(json_no_store(StatusCode::OK, json!(list)))
}

pub async fn create_client(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<NewClient>,
) -> Result<Response, ApiError> {
    let caller = caller_from_headers(&headers)?;
    let key = require_idempotency_key(&headers)?;
    let (status, body) = state
        .store
        .write()
        .expect("store write lock")
        .create_client(caller, key, input)
        .map_err(ApiError::from_store)?;
    Ok(json_no_store(
        StatusCode::from_u16(status).unwrap_or(StatusCode::CREATED),
        body,
    ))
}

pub async fn get_client(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(client_id): Path<String>,
) -> Result<Response, ApiError> {
    let caller = caller_from_headers(&headers)?;
    let cid = parse_uuid_param(&client_id, "clientId")?;
    let client = state
        .store
        .read()
        .expect("store read lock")
        .get_client(caller, cid)
        .map_err(ApiError::from_store)?;
    Ok(json_no_store(StatusCode::OK, json!(client)))
}

pub async fn get_activity(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(client_id): Path<String>,
) -> Result<Response, ApiError> {
    let caller = caller_from_headers(&headers)?;
    let cid = parse_uuid_param(&client_id, "clientId")?;
    let items = state
        .store
        .read()
        .expect("store read lock")
        .get_activity(caller, cid)
        .map_err(ApiError::from_store)?;
    Ok(json_no_store(StatusCode::OK, json!(items)))
}

pub async fn add_person(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(client_id): Path<String>,
    Json(input): Json<NewPerson>,
) -> Result<Response, ApiError> {
    let caller = caller_from_headers(&headers)?;
    let key = require_idempotency_key(&headers)?;
    let cid = parse_uuid_param(&client_id, "clientId")?;
    let (status, body) = state
        .store
        .write()
        .expect("store write lock")
        .add_person(caller, key, cid, input)
        .map_err(ApiError::from_store)?;
    Ok(json_no_store(
        StatusCode::from_u16(status).unwrap_or(StatusCode::CREATED),
        body,
    ))
}

pub async fn set_access(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((client_id, person_id)): Path<(String, String)>,
    Json(input): Json<SetAccess>,
) -> Result<Response, ApiError> {
    let caller = caller_from_headers(&headers)?;
    let cid = parse_uuid_param(&client_id, "clientId")?;
    let pid = parse_uuid_param(&person_id, "personId")?;
    let updated = state
        .store
        .write()
        .expect("store write lock")
        .set_access(caller, cid, pid, input)
        .map_err(ApiError::from_store)?;
    Ok(json_no_store(StatusCode::OK, json!(updated)))
}

pub async fn accept_agreement(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(agreement_id): Path<String>,
) -> Result<Response, ApiError> {
    let caller = caller_from_headers(&headers)?;
    let gid = parse_uuid_param(&agreement_id, "agreementId")?;
    state
        .store
        .write()
        .expect("store write lock")
        .accept_agreement(caller, gid)
        .map_err(ApiError::from_store)?;
    Ok((
        StatusCode::NO_CONTENT,
        [(CACHE_CONTROL, HeaderValue::from_static("no-store"))],
    )
        .into_response())
}

pub async fn export_client(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(client_id): Path<String>,
) -> Result<Response, ApiError> {
    let caller = caller_from_headers(&headers)?;
    let cid = parse_uuid_param(&client_id, "clientId")?;
    let bytes = state
        .store
        .read()
        .expect("store read lock")
        .export_client(caller, cid)
        .map_err(ApiError::from_store)?;
    Ok((
        StatusCode::OK,
        [
            (CONTENT_TYPE, HeaderValue::from_static("application/zip")),
            (
                CONTENT_DISPOSITION,
                HeaderValue::from_static("attachment; filename=\"client-export.zip\""),
            ),
            (CACHE_CONTROL, HeaderValue::from_static("no-store")),
        ],
        bytes,
    )
        .into_response())
}

// ---- Aircraft ----

pub async fn list_aircraft(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Response, ApiError> {
    let caller = caller_from_headers(&headers)?;
    let items = state
        .store
        .read()
        .expect("store read lock")
        .list_aircraft(caller)
        .map_err(ApiError::from_store)?;
    Ok(json_no_store(StatusCode::OK, json!(items)))
}

pub async fn update_aircraft(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(aircraft_id): Path<String>,
    Json(input): Json<AircraftUpdate>,
) -> Result<Response, ApiError> {
    let caller = caller_from_headers(&headers)?;
    let aid = parse_uuid_param(&aircraft_id, "aircraftId")?;
    let updated = state
        .store
        .write()
        .expect("store write lock")
        .update_aircraft(caller, aid, input)
        .map_err(ApiError::from_store)?;
    Ok(json_no_store(StatusCode::OK, json!(updated)))
}

// ---- Billing ----

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AircraftFilterQuery {
    pub aircraft_id: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InvoiceFilterQuery {
    pub aircraft_id: Option<String>,
    pub status: Option<InvoiceStatus>,
}

pub async fn list_time_entries(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(q): Query<AircraftFilterQuery>,
) -> Result<Response, ApiError> {
    let caller = caller_from_headers(&headers)?;
    let ac = q
        .aircraft_id
        .as_deref()
        .map(|s| parse_uuid_param(s, "aircraftId"))
        .transpose()?;
    let items = state
        .store
        .read()
        .expect("store read lock")
        .list_time_entries(caller, ac)
        .map_err(ApiError::from_store)?;
    Ok(json_no_store(StatusCode::OK, json!(items)))
}

pub async fn add_time_entry(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<NewTimeEntry>,
) -> Result<Response, ApiError> {
    let caller = caller_from_headers(&headers)?;
    let key = require_idempotency_key(&headers)?;
    let (status, body) = state
        .store
        .write()
        .expect("store write lock")
        .add_time_entry(caller, key, input)
        .map_err(ApiError::from_store)?;
    Ok(json_no_store(
        StatusCode::from_u16(status).unwrap_or(StatusCode::CREATED),
        body,
    ))
}

pub async fn list_invoices(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(q): Query<InvoiceFilterQuery>,
) -> Result<Response, ApiError> {
    let caller = caller_from_headers(&headers)?;
    let ac = q
        .aircraft_id
        .as_deref()
        .map(|s| parse_uuid_param(s, "aircraftId"))
        .transpose()?;
    let items = state
        .store
        .read()
        .expect("store read lock")
        .list_invoices(caller, ac, q.status)
        .map_err(ApiError::from_store)?;
    Ok(json_no_store(StatusCode::OK, json!(items)))
}

pub async fn send_invoice(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<NewInvoice>,
) -> Result<Response, ApiError> {
    let caller = caller_from_headers(&headers)?;
    let key = require_idempotency_key(&headers)?;
    let (status, body) = state
        .store
        .write()
        .expect("store write lock")
        .send_invoice(caller, key, input)
        .map_err(ApiError::from_store)?;
    Ok(json_no_store(
        StatusCode::from_u16(status).unwrap_or(StatusCode::CREATED),
        body,
    ))
}

pub async fn get_invoice(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(invoice_id): Path<String>,
) -> Result<Response, ApiError> {
    let caller = caller_from_headers(&headers)?;
    let iid = parse_uuid_param(&invoice_id, "invoiceId")?;
    let inv = state
        .store
        .read()
        .expect("store read lock")
        .get_invoice(caller, iid)
        .map_err(ApiError::from_store)?;
    Ok(json_no_store(StatusCode::OK, json!(inv)))
}

pub async fn start_payment(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(invoice_id): Path<String>,
) -> Result<Response, ApiError> {
    let caller = caller_from_headers(&headers)?;
    let key = require_idempotency_key(&headers)?;
    let iid = parse_uuid_param(&invoice_id, "invoiceId")?;
    let (status, body) = state
        .store
        .write()
        .expect("store write lock")
        .start_payment(caller, key, iid)
        .map_err(ApiError::from_store)?;
    Ok(json_no_store(
        StatusCode::from_u16(status).unwrap_or(StatusCode::CREATED),
        body,
    ))
}

pub async fn payment_webhook() -> ApiError {
    // Live signed processor verification is wired in Step 8; refuse unsigned requests by default.
    ApiError::new(
        StatusCode::UNAUTHORIZED,
        "not_signed_in",
        "Payment processor webhook signature verification is not enabled in sample-data mode.",
    )
}

// ---- Card charges ----

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CardChargeFilterQuery {
    pub aircraft_id: Option<String>,
    pub status: Option<CardChargeStatus>,
}

pub async fn list_card_charges(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(q): Query<CardChargeFilterQuery>,
) -> Result<Response, ApiError> {
    let caller = caller_from_headers(&headers)?;
    let ac = q
        .aircraft_id
        .as_deref()
        .map(|s| parse_uuid_param(s, "aircraftId"))
        .transpose()?;
    let items = state
        .store
        .read()
        .expect("store read lock")
        .list_card_charges(caller, ac, q.status)
        .map_err(ApiError::from_store)?;
    Ok(json_no_store(StatusCode::OK, json!(items)))
}

pub async fn request_card_charge(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<NewCardCharge>,
) -> Result<Response, ApiError> {
    let caller = caller_from_headers(&headers)?;
    let key = require_idempotency_key(&headers)?;
    let (status, body) = state
        .store
        .write()
        .expect("store write lock")
        .request_card_charge(caller, key, input)
        .map_err(ApiError::from_store)?;
    Ok(json_no_store(
        StatusCode::from_u16(status).unwrap_or(StatusCode::CREATED),
        body,
    ))
}

pub async fn decide_card_charge(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(charge_id): Path<String>,
    Json(input): Json<CardChargeDecision>,
) -> Result<Response, ApiError> {
    let caller = caller_from_headers(&headers)?;
    let cid = parse_uuid_param(&charge_id, "chargeId")?;
    let updated = state
        .store
        .write()
        .expect("store write lock")
        .decide_card_charge(caller, cid, input.approve)
        .map_err(ApiError::from_store)?;
    Ok(json_no_store(StatusCode::OK, json!(updated)))
}

pub async fn file_receipt(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(charge_id): Path<String>,
    Json(input): Json<FileReceiptBody>,
) -> Result<Response, ApiError> {
    let caller = caller_from_headers(&headers)?;
    let cid = parse_uuid_param(&charge_id, "chargeId")?;
    let updated = state
        .store
        .write()
        .expect("store write lock")
        .file_receipt(caller, cid, input.document_id)
        .map_err(ApiError::from_store)?;
    Ok(json_no_store(StatusCode::OK, json!(updated)))
}

// ---- Savings & Reports ----

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavingsQuery {
    pub year: i32,
    pub aircraft_id: Option<String>,
}

pub async fn get_savings(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(q): Query<SavingsQuery>,
) -> Result<Response, ApiError> {
    let caller = caller_from_headers(&headers)?;
    let ac = q
        .aircraft_id
        .as_deref()
        .map(|s| parse_uuid_param(s, "aircraftId"))
        .transpose()?;
    let summary = state
        .store
        .read()
        .expect("store read lock")
        .get_savings(caller, q.year, ac)
        .map_err(ApiError::from_store)?;
    Ok(json_no_store(StatusCode::OK, json!(summary)))
}

pub async fn add_saving(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<NewSaving>,
) -> Result<Response, ApiError> {
    let caller = caller_from_headers(&headers)?;
    let key = require_idempotency_key(&headers)?;
    let (status, body) = state
        .store
        .write()
        .expect("store write lock")
        .add_saving(caller, key, input)
        .map_err(ApiError::from_store)?;
    Ok(json_no_store(
        StatusCode::from_u16(status).unwrap_or(StatusCode::CREATED),
        body,
    ))
}

pub async fn list_reports(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(q): Query<AircraftFilterQuery>,
) -> Result<Response, ApiError> {
    let caller = caller_from_headers(&headers)?;
    let ac = q
        .aircraft_id
        .as_deref()
        .map(|s| parse_uuid_param(s, "aircraftId"))
        .transpose()?;
    let items = state
        .store
        .read()
        .expect("store read lock")
        .list_reports(caller, ac)
        .map_err(ApiError::from_store)?;
    Ok(json_no_store(StatusCode::OK, json!(items)))
}

pub async fn publish_report(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<NewReport>,
) -> Result<Response, ApiError> {
    let caller = caller_from_headers(&headers)?;
    let key = require_idempotency_key(&headers)?;
    let (status, body) = state
        .store
        .write()
        .expect("store write lock")
        .publish_report(caller, key, input)
        .map_err(ApiError::from_store)?;
    Ok(json_no_store(
        StatusCode::from_u16(status).unwrap_or(StatusCode::CREATED),
        body,
    ))
}

pub async fn get_report(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(report_id): Path<String>,
) -> Result<Response, ApiError> {
    let caller = caller_from_headers(&headers)?;
    let rid = parse_uuid_param(&report_id, "reportId")?;
    let item = state
        .store
        .read()
        .expect("store read lock")
        .get_report(caller, rid)
        .map_err(ApiError::from_store)?;
    Ok(json_no_store(StatusCode::OK, json!(item)))
}

// ---- Month-End ----

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MonthEndQuery {
    pub month: String,
    pub aircraft_id: Option<String>,
}

pub async fn get_month_end(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(q): Query<MonthEndQuery>,
) -> Result<Response, ApiError> {
    let caller = caller_from_headers(&headers)?;
    let ac = q
        .aircraft_id
        .as_deref()
        .map(|s| parse_uuid_param(s, "aircraftId"))
        .transpose()?;
    let pack = state
        .store
        .read()
        .expect("store read lock")
        .get_month_end(caller, &q.month, ac)
        .map_err(ApiError::from_store)?;
    Ok(json_no_store(StatusCode::OK, json!(pack)))
}

// ---- Messages ----

pub async fn list_threads(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(q): Query<AircraftFilterQuery>,
) -> Result<Response, ApiError> {
    let caller = caller_from_headers(&headers)?;
    let ac = q
        .aircraft_id
        .as_deref()
        .map(|s| parse_uuid_param(s, "aircraftId"))
        .transpose()?;
    let items = state
        .store
        .read()
        .expect("store read lock")
        .list_threads(caller, ac)
        .map_err(ApiError::from_store)?;
    Ok(json_no_store(StatusCode::OK, json!(items)))
}

pub async fn start_thread(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<NewThread>,
) -> Result<Response, ApiError> {
    let caller = caller_from_headers(&headers)?;
    let key = require_idempotency_key(&headers)?;
    let (status, body) = state
        .store
        .write()
        .expect("store write lock")
        .start_thread(caller, key, input)
        .map_err(ApiError::from_store)?;
    Ok(json_no_store(
        StatusCode::from_u16(status).unwrap_or(StatusCode::CREATED),
        body,
    ))
}

pub async fn send_message(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(thread_id): Path<String>,
    Json(input): Json<NewMessage>,
) -> Result<Response, ApiError> {
    let caller = caller_from_headers(&headers)?;
    let key = require_idempotency_key(&headers)?;
    let tid = parse_uuid_param(&thread_id, "threadId")?;
    let (status, body) = state
        .store
        .write()
        .expect("store write lock")
        .send_message(caller, key, tid, input)
        .map_err(ApiError::from_store)?;
    Ok(json_no_store(
        StatusCode::from_u16(status).unwrap_or(StatusCode::CREATED),
        body,
    ))
}

pub async fn confirm_date(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(thread_id): Path<String>,
) -> Result<Response, ApiError> {
    let caller = caller_from_headers(&headers)?;
    let tid = parse_uuid_param(&thread_id, "threadId")?;
    let updated = state
        .store
        .write()
        .expect("store write lock")
        .confirm_date(caller, tid)
        .map_err(ApiError::from_store)?;
    Ok(json_no_store(StatusCode::OK, json!(updated)))
}

// ---- Documents ----

pub async fn upload_document(
    State(state): State<AppState>,
    headers: HeaderMap,
    mut multipart: Multipart,
) -> Result<Response, ApiError> {
    let caller = caller_from_headers(&headers)?;
    let key = require_idempotency_key(&headers)?;

    let mut client_id: Option<Uuid> = None;
    let mut aircraft_id: Option<Uuid> = None;
    let mut kind: Option<DocumentKind> = None;
    let mut file_name = String::new();
    let mut has_file = false;

    while let Some(field) = multipart.next_field().await.map_err(|_| {
        ApiError::new(
            StatusCode::UNPROCESSABLE_ENTITY,
            "invalid",
            "Could not read uploaded form data.",
        )
    })? {
        let name = field.name().unwrap_or("").to_string();
        match name.as_str() {
            "clientId" => {
                let text = field.text().await.unwrap_or_default();
                client_id = Some(parse_uuid_param(text.trim(), "clientId")?);
            }
            "aircraftId" => {
                let text = field.text().await.unwrap_or_default();
                aircraft_id = Some(parse_uuid_param(text.trim(), "aircraftId")?);
            }
            "kind" => {
                let text = field.text().await.unwrap_or_default();
                kind = match text.trim() {
                    "receipt" => Some(DocumentKind::Receipt),
                    "savings_proof" => Some(DocumentKind::SavingsProof),
                    "report" => Some(DocumentKind::Report),
                    _ => {
                        return Err(ApiError::new(
                            StatusCode::UNPROCESSABLE_ENTITY,
                            "invalid",
                            "kind must be receipt, savings_proof, or report.",
                        ));
                    }
                };
            }
            "file" => {
                file_name = field.file_name().unwrap_or("document.pdf").to_string();
                let bytes = field.bytes().await.map_err(|_| {
                    ApiError::new(
                        StatusCode::UNPROCESSABLE_ENTITY,
                        "invalid",
                        "Could not read uploaded file bytes.",
                    )
                })?;
                if bytes.is_empty() || bytes.len() > 20 * 1024 * 1024 {
                    return Err(ApiError::new(
                        StatusCode::UNPROCESSABLE_ENTITY,
                        "invalid",
                        "File must be non-empty and at most 20 MB.",
                    ));
                }
                has_file = true;
            }
            _ => {}
        }
    }

    let (Some(cid), Some(aid), Some(doc_kind)) = (client_id, aircraft_id, kind) else {
        return Err(ApiError::new(
            StatusCode::UNPROCESSABLE_ENTITY,
            "invalid",
            "clientId, aircraftId, kind, and file are all required.",
        ));
    };
    if !has_file {
        return Err(ApiError::new(
            StatusCode::UNPROCESSABLE_ENTITY,
            "invalid",
            "A file upload is required.",
        ));
    }

    let (status, body) = state
        .store
        .write()
        .expect("store write lock")
        .upload_document(caller, key, cid, aid, doc_kind, file_name)
        .map_err(ApiError::from_store)?;
    Ok(json_no_store(
        StatusCode::from_u16(status).unwrap_or(StatusCode::CREATED),
        body,
    ))
}

pub async fn get_document_link(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(document_id): Path<String>,
) -> Result<Response, ApiError> {
    let caller = caller_from_headers(&headers)?;
    let did = parse_uuid_param(&document_id, "documentId")?;
    let link = state
        .store
        .read()
        .expect("store read lock")
        .get_document_link(caller, did)
        .map_err(ApiError::from_store)?;
    Ok(json_no_store(StatusCode::OK, json!(link)))
}

pub async fn sample_document_download(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((document_id, _name)): Path<(String, String)>,
) -> Result<Response, ApiError> {
    let caller = caller_from_headers(&headers)?;
    let did = parse_uuid_param(&document_id, "documentId")?;
    let (file_name, kind) = state
        .store
        .read()
        .expect("store read lock")
        .sample_document_meta(caller, did)
        .map_err(ApiError::from_store)?;
    let summary = format!(
        "Sample document placeholder ({file_name}, kind={kind:?}). Real private storage is wired in Step 9."
    );
    Ok((
        StatusCode::OK,
        [
            (
                CONTENT_TYPE,
                HeaderValue::from_static("text/plain; charset=utf-8"),
            ),
            (CACHE_CONTROL, HeaderValue::from_static("no-store")),
        ],
        summary,
    )
        .into_response())
}
