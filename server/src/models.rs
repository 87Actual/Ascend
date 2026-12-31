//! Data models matching `api/openapi.yaml` 1:1.
//! Money is whole cents (`i64`), time is whole minutes (`i32`), dates are YYYY-MM-DD, IDs are UUIDs.

use jiff::civil::Date;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Permission {
    Invoices,
    Pay,
    Approve,
    Savings,
    Reports,
    Messages,
}

impl Permission {
    pub const ALL: [Permission; 6] = [
        Permission::Invoices,
        Permission::Pay,
        Permission::Approve,
        Permission::Savings,
        Permission::Reports,
        Permission::Messages,
    ];
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Role {
    Owner,
    CoOwner,
    Accounting,
    Assistant,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ErrorBody {
    pub code: String,
    pub message: String,
    pub request_id: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Brand {
    pub name: String,
    pub color: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Access {
    pub client_id: Uuid,
    pub role: Role,
    pub active: bool,
    pub aircraft_ids: Vec<Uuid>,
    pub permissions: Vec<Permission>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Me {
    pub person_id: Uuid,
    pub name: String,
    pub is_manager: bool,
    pub access: Vec<Access>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Agreement {
    pub id: Uuid,
    pub rate_cents: i64,
    pub card_limit_cents: i64,
    pub vendors: String,
    pub effective_from: String,
    pub accepted_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Person {
    pub person_id: Uuid,
    pub name: String,
    pub email: String,
    pub role: Role,
    pub active: bool,
    pub aircraft_ids: Vec<Uuid>,
    pub permissions: Vec<Permission>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Client {
    pub id: Uuid,
    pub name: String,
    pub billing_email: String,
    pub created_at: String,
    pub agreement: Agreement,
    pub people: Vec<Person>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AircraftStatus {
    InService,
    InShop,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AircraftSource {
    Manual,
    JetInsight,
    Cmp,
    Os,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Aircraft {
    pub id: Uuid,
    pub make_model: String,
    pub serial: String,
    pub tail: String,
    pub status: AircraftStatus,
    pub status_note: String,
    pub next_due: String,
    pub source: AircraftSource,
    pub updated_at: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AircraftUpdate {
    pub tail: Option<String>,
    pub status: AircraftStatus,
    pub status_note: String,
    pub next_due: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TimeEntry {
    pub id: Uuid,
    pub client_id: Uuid,
    pub aircraft_id: Uuid,
    pub worked_on: String,
    pub minutes: i32,
    pub description: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewTimeEntry {
    pub client_id: Uuid,
    pub aircraft_id: Uuid,
    pub worked_on: String,
    pub minutes: i32,
    pub description: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum InvoiceStatus {
    Due,
    Processing,
    Paid,
    Void,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InvoiceLine {
    pub id: Uuid,
    pub worked_on: String,
    pub description: String,
    pub minutes: i32,
    pub rate_cents: i64,
    pub amount_cents: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Invoice {
    pub id: Uuid,
    pub client_id: Uuid,
    pub aircraft_id: Uuid,
    pub number: i32,
    pub issued_on: String,
    pub due_on: String,
    pub status: InvoiceStatus,
    pub paid_on: Option<String>,
    pub total_cents: i64,
    pub lines: Vec<InvoiceLine>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewInvoice {
    pub client_id: Uuid,
    pub aircraft_id: Uuid,
    pub due_on: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartPaymentResponse {
    pub payment_id: Uuid,
    pub checkout_url: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CardChargeCategory {
    Parts,
    Service,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CardChargeStatus {
    NeedsApproval,
    Approved,
    Declined,
    Paid,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CardChargeApproval {
    WithinLimit,
    Person,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CardCharge {
    pub id: Uuid,
    pub client_id: Uuid,
    pub aircraft_id: Uuid,
    pub requested_on: String,
    pub vendor: String,
    pub description: String,
    pub category: CardChargeCategory,
    pub reason: String,
    pub amount_cents: i64,
    pub status: CardChargeStatus,
    pub approval: Option<CardChargeApproval>,
    pub approved_by: Option<Uuid>,
    pub approved_at: Option<String>,
    pub receipt_id: Option<Uuid>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewCardCharge {
    pub client_id: Uuid,
    pub aircraft_id: Uuid,
    pub vendor: String,
    pub description: String,
    pub category: CardChargeCategory,
    pub amount_cents: i64,
    pub reason: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CardChargeDecision {
    pub approve: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileReceiptBody {
    pub document_id: Uuid,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SavingKind {
    Warranty,
    Parts,
    Service,
    Estimate,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Saving {
    pub id: Uuid,
    pub client_id: Uuid,
    pub aircraft_id: Uuid,
    pub saved_on: String,
    pub kind: SavingKind,
    pub description: String,
    pub baseline_cents: i64,
    pub baseline_source: String,
    pub paid_cents: i64,
    pub saved_cents: i64,
    pub proof_id: Option<Uuid>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewSaving {
    pub client_id: Uuid,
    pub aircraft_id: Uuid,
    pub saved_on: String,
    pub kind: SavingKind,
    pub description: String,
    pub baseline_cents: i64,
    pub baseline_source: String,
    pub paid_cents: i64,
    pub proof_id: Option<Uuid>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavingsSummary {
    pub year: i32,
    pub proven_cents: i64,
    pub fees_cents: i64,
    pub after_fees_cents: i64,
    pub estimated_cents: i64,
    pub items: Vec<Saving>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Report {
    pub id: Uuid,
    pub client_id: Uuid,
    pub aircraft_id: Uuid,
    pub title: String,
    pub summary: String,
    pub completed: Vec<String>,
    pub coming_up: Vec<String>,
    pub published_on: String,
    pub document_id: Option<Uuid>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewReport {
    pub client_id: Uuid,
    pub aircraft_id: Uuid,
    pub title: String,
    pub summary: String,
    pub completed: Vec<String>,
    pub coming_up: Vec<String>,
    pub document_id: Option<Uuid>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ThreadAboutType {
    Invoice,
    CardCharge,
    Report,
    Scheduling,
    Aircraft,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThreadAbout {
    #[serde(rename = "type")]
    pub kind: ThreadAboutType,
    pub id: Option<Uuid>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DateStatus {
    Requested,
    Confirmed,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Message {
    pub id: Uuid,
    pub author_id: Uuid,
    pub sent_at: String,
    pub body: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Thread {
    pub id: Uuid,
    pub client_id: Uuid,
    pub aircraft_id: Uuid,
    pub title: String,
    pub about: ThreadAbout,
    pub requested_date: Option<String>,
    pub date_status: Option<DateStatus>,
    pub messages: Vec<Message>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewThread {
    pub client_id: Uuid,
    pub aircraft_id: Uuid,
    pub title: String,
    pub about: ThreadAbout,
    pub body: String,
    pub requested_date: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewMessage {
    pub body: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ActivityType {
    Invoice,
    CardCharge,
    Report,
    Message,
    Setup,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Activity {
    pub at: String,
    #[serde(rename = "type")]
    pub kind: ActivityType,
    pub title: String,
    pub aircraft_id: Option<Uuid>,
    pub ref_id: Option<Uuid>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MonthEndCategory {
    ManagementFees,
    Parts,
    Service,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MonthEndRow {
    pub date: String,
    pub item: String,
    pub tail: String,
    pub category: MonthEndCategory,
    pub status: String,
    pub amount_cents: i64,
    pub document_id: Option<Uuid>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MonthEnd {
    pub month: String,
    pub invoiced_cents: i64,
    pub paid_by_card_cents: i64,
    pub rows: Vec<MonthEndRow>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewClientAircraft {
    pub make_model: String,
    pub serial: String,
    pub tail: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewClientPerson {
    pub name: String,
    pub email: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewClient {
    pub name: String,
    pub billing_email: String,
    pub aircraft: NewClientAircraft,
    pub owner: NewClientPerson,
    pub accounting: Option<NewClientPerson>,
    pub rate_cents: i64,
    pub card_limit_cents: i64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewPerson {
    pub name: String,
    pub email: String,
    pub role: Role,
    pub aircraft_ids: Vec<Uuid>,
    pub permissions: Vec<Permission>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetAccess {
    pub active: bool,
    pub aircraft_ids: Vec<Uuid>,
    pub permissions: Vec<Permission>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DocumentKind {
    Receipt,
    SavingsProof,
    Report,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentIdResponse {
    pub id: Uuid,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentLinkResponse {
    pub url: String,
    pub expires_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DevPersonSummary {
    pub person_id: Uuid,
    pub name: String,
    pub label: String,
    pub is_manager: bool,
}

/// Validates `#rrggbb` lowercase hex color matching `api/openapi.yaml` and `database/1-schema.sql`.
pub fn is_valid_hex_color(s: &str) -> bool {
    let bytes = s.as_bytes();
    bytes.len() == 7
        && bytes[0] == b'#'
        && bytes[1..]
            .iter()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(b))
}

/// Validates YYYY-MM-DD using `jiff::civil::Date`.
pub fn parse_iso_date(s: &str) -> Option<Date> {
    if s.len() != 10 {
        return None;
    }
    s.parse::<Date>().ok()
}

/// Validates YYYY-MM month filter.
pub fn is_valid_year_month(s: &str) -> bool {
    let bytes = s.as_bytes();
    if bytes.len() != 7 || bytes[4] != b'-' {
        return false;
    }
    let Ok(year) = s[0..4].parse::<i16>() else {
        return false;
    };
    let Ok(month) = s[5..7].parse::<i8>() else {
        return false;
    };
    (1900..=2999).contains(&year) && (1..=12).contains(&month)
}

/// Basic email syntax check (contains one `@` with non-empty local and domain containing `.`).
pub fn is_valid_email(s: &str) -> bool {
    let trimmed = s.trim();
    if trimmed.contains(char::is_whitespace) || trimmed.len() > 254 {
        return false;
    }
    let Some((local, domain)) = trimmed.split_once('@') else {
        return false;
    };
    !local.is_empty()
        && !domain.is_empty()
        && !domain.contains('@')
        && domain.contains('.')
        && !domain.starts_with('.')
        && !domain.ends_with('.')
}

/// Mirrors `database/1-schema.sql`: `([0-9][ -]?){13,19}` blocks card numbers and 13+ digit sequences.
pub fn contains_card_like_number(text: &str) -> bool {
    let bytes = text.as_bytes();
    let mut digits = 0usize;
    let mut i = 0usize;
    while i < bytes.len() {
        if bytes[i].is_ascii_digit() {
            digits += 1;
            if digits >= 13 {
                return true;
            }
            i += 1;
            if i < bytes.len() && (bytes[i] == b' ' || bytes[i] == b'-') {
                // Only bridge across a single separator if another digit follows
                if i + 1 < bytes.len() && bytes[i + 1].is_ascii_digit() {
                    i += 1;
                } else {
                    digits = 0;
                    i += 1;
                }
            }
        } else {
            digits = 0;
            i += 1;
        }
    }
    false
}
