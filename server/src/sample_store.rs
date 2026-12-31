//! In-memory sample-data store seeded from `api/sample-data.json`.
//! Enforces the same access rules, org isolation, validation, and idempotency as `database/1-schema.sql`.

use crate::models::{
    Access, Activity, ActivityType, Agreement, Aircraft, AircraftSource, AircraftStatus,
    AircraftUpdate, Brand, CardCharge, CardChargeApproval, CardChargeStatus, Client, DateStatus,
    DevPersonSummary, DocumentIdResponse, DocumentKind, DocumentLinkResponse, Invoice, InvoiceLine,
    InvoiceStatus, Me, Message, MonthEnd, MonthEndCategory, MonthEndRow, NewCardCharge, NewClient,
    NewInvoice, NewMessage, NewPerson, NewReport, NewSaving, NewThread, NewTimeEntry, Permission,
    Person, Report, Role, Saving, SavingKind, SavingsSummary, SetAccess, StartPaymentResponse,
    Thread, ThreadAboutType, TimeEntry, contains_card_like_number, is_valid_email,
    is_valid_hex_color, is_valid_year_month, parse_iso_date,
};
use jiff::Timestamp;
use serde::Deserialize;
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use uuid::Uuid;

const ORG_1_ID: Uuid = Uuid::from_u128(0x00000001_0000_4000_8000_000000000001);
const ORG_2_ID: Uuid = Uuid::from_u128(0x00000001_0000_4000_8000_000000000002);
const MANAGER_1_ID: Uuid = Uuid::from_u128(0x00000002_0000_4000_8000_000000000001);
const MANAGER_2_ID: Uuid = Uuid::from_u128(0x00000002_0000_4000_8000_000000000005);
const OWNER_2_ID: Uuid = Uuid::from_u128(0x00000002_0000_4000_8000_000000000006);
const CLIENT_2_ID: Uuid = Uuid::from_u128(0x00000003_0000_4000_8000_000000000002);
const AIRCRAFT_3_ID: Uuid = Uuid::from_u128(0x00000004_0000_4000_8000_000000000003);
const AGREEMENT_2_ID: Uuid = Uuid::from_u128(0x00000005_0000_4000_8000_000000000002);

const MAX_LIST_ITEMS: usize = 200;

#[derive(Debug, Clone)]
pub enum StoreError {
    NotSignedIn(&'static str),
    NotFound(&'static str),
    NotAllowed(&'static str),
    Invalid(String),
    Conflict(String),
}

impl StoreError {
    pub fn status_code(&self) -> u16 {
        match self {
            Self::NotSignedIn(_) => 401,
            Self::NotAllowed(_) => 403,
            Self::NotFound(_) => 404,
            Self::Conflict(_) => 409,
            Self::Invalid(_) => 422,
        }
    }

    pub fn code(&self) -> &'static str {
        match self {
            Self::NotSignedIn(_) => "not_signed_in",
            Self::NotAllowed(_) => "not_allowed",
            Self::NotFound(_) => "not_found",
            Self::Conflict(_) => "conflict",
            Self::Invalid(_) => "invalid",
        }
    }

    pub fn message(&self) -> String {
        match self {
            Self::NotSignedIn(m) | Self::NotAllowed(m) | Self::NotFound(m) => (*m).to_string(),
            Self::Invalid(m) | Self::Conflict(m) => m.clone(),
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SampleDataFile {
    brand: Brand,
    clients: Vec<Client>,
    aircraft: Vec<Aircraft>,
    invoices: Vec<Invoice>,
    time_entries: Vec<TimeEntry>,
    card_charges: Vec<CardCharge>,
    savings: Vec<Saving>,
    reports: Vec<Report>,
    threads: Vec<Thread>,
}

#[derive(Debug, Deserialize)]
struct TokensFile {
    brand: TokensBrand,
}

#[derive(Debug, Deserialize)]
struct TokensBrand {
    name: String,
    color: String,
}

#[derive(Debug, Clone)]
struct OrgRecord {
    id: Uuid,
    brand: Brand,
    brand_overridden: bool,
}

#[derive(Debug, Clone)]
struct PersonIdentity {
    id: Uuid,
    name: String,
    email: String,
    staff_org_id: Option<Uuid>,
}

#[derive(Debug, Clone)]
struct ClientRecord {
    org_id: Uuid,
    client: Client,
    aircraft_ids: Vec<Uuid>,
    accepted_by: Option<Uuid>,
}

#[derive(Debug, Clone)]
struct AircraftRecord {
    org_id: Uuid,
    aircraft: Aircraft,
}

#[derive(Debug, Clone)]
struct DocumentRecord {
    id: Uuid,
    client_id: Uuid,
    aircraft_id: Uuid,
    kind: DocumentKind,
    file_name: String,
}

#[derive(Debug, Clone)]
struct PaymentRecord {
    id: Uuid,
    invoice_id: Uuid,
    #[expect(
        dead_code,
        reason = "server-computed amount verified on payment webhook in Step 8"
    )]
    amount_cents: i64,
    status: String,
}

#[derive(Debug, Clone)]
struct CachedResponse {
    call: String,
    status: u16,
    body: Value,
}

pub struct SampleStore {
    sample_data_path: PathBuf,
    tokens_path: PathBuf,
    orgs: HashMap<Uuid, OrgRecord>,
    people: HashMap<Uuid, PersonIdentity>,
    clients: HashMap<Uuid, ClientRecord>,
    aircraft: HashMap<Uuid, AircraftRecord>,
    invoices: Vec<Invoice>,
    time_entries: Vec<TimeEntry>,
    card_charges: Vec<CardCharge>,
    savings: Vec<Saving>,
    reports: Vec<Report>,
    threads: Vec<Thread>,
    documents: HashMap<Uuid, DocumentRecord>,
    payments: Vec<PaymentRecord>,
    idempotency: HashMap<(Uuid, Uuid), CachedResponse>,
}

impl SampleStore {
    pub fn from_files(
        sample_data_path: impl AsRef<Path>,
        tokens_path: impl AsRef<Path>,
    ) -> Result<Self, String> {
        let sample_data_path = sample_data_path.as_ref().to_path_buf();
        let tokens_path = tokens_path.as_ref().to_path_buf();
        let raw = fs::read_to_string(&sample_data_path)
            .map_err(|e| format!("failed to read {}: {e}", sample_data_path.display()))?;
        let parsed: SampleDataFile = serde_json::from_str(&raw)
            .map_err(|e| format!("failed to parse {}: {e}", sample_data_path.display()))?;

        let mut orgs = HashMap::new();
        orgs.insert(
            ORG_1_ID,
            OrgRecord {
                id: ORG_1_ID,
                brand: parsed.brand.clone(),
                brand_overridden: false,
            },
        );
        orgs.insert(
            ORG_2_ID,
            OrgRecord {
                id: ORG_2_ID,
                brand: Brand {
                    name: "Second Company".to_string(),
                    color: "#0a6b4a".to_string(),
                },
                brand_overridden: true,
            },
        );

        let mut people = HashMap::new();
        people.insert(
            MANAGER_1_ID,
            PersonIdentity {
                id: MANAGER_1_ID,
                name: "Aircraft manager".to_string(),
                email: "manager@example.com".to_string(),
                staff_org_id: Some(ORG_1_ID),
            },
        );
        people.insert(
            MANAGER_2_ID,
            PersonIdentity {
                id: MANAGER_2_ID,
                name: "Second manager".to_string(),
                email: "manager2@example.com".to_string(),
                staff_org_id: Some(ORG_2_ID),
            },
        );
        people.insert(
            OWNER_2_ID,
            PersonIdentity {
                id: OWNER_2_ID,
                name: "Second owner".to_string(),
                email: "owner2@example.com".to_string(),
                staff_org_id: None,
            },
        );

        let mut aircraft = HashMap::new();
        let mut org1_aircraft_ids = Vec::new();
        for ac in parsed.aircraft {
            org1_aircraft_ids.push(ac.id);
            aircraft.insert(
                ac.id,
                AircraftRecord {
                    org_id: ORG_1_ID,
                    aircraft: ac,
                },
            );
        }
        aircraft.insert(
            AIRCRAFT_3_ID,
            AircraftRecord {
                org_id: ORG_2_ID,
                aircraft: Aircraft {
                    id: AIRCRAFT_3_ID,
                    make_model: "Sample Jet".to_string(),
                    serial: "Sample 1".to_string(),
                    tail: "N099ZZ".to_string(),
                    status: AircraftStatus::InService,
                    status_note: String::new(),
                    next_due: String::new(),
                    source: AircraftSource::Manual,
                    updated_at: "2026-12-29T18:00:00Z".to_string(),
                },
            },
        );

        let mut clients = HashMap::new();
        for cl in parsed.clients {
            for p in &cl.people {
                people.insert(
                    p.person_id,
                    PersonIdentity {
                        id: p.person_id,
                        name: p.name.clone(),
                        email: p.email.to_ascii_lowercase(),
                        staff_org_id: None,
                    },
                );
            }
            let accepted_by = cl.agreement.accepted_at.as_ref().and_then(|_| {
                cl.people
                    .iter()
                    .find(|p| p.role == Role::Owner)
                    .map(|p| p.person_id)
            });
            clients.insert(
                cl.id,
                ClientRecord {
                    org_id: ORG_1_ID,
                    client: cl,
                    aircraft_ids: org1_aircraft_ids.clone(),
                    accepted_by,
                },
            );
        }

        // Second company fixture (mirrors database/2-sample-data.sql for cross-org 404 isolation tests)
        clients.insert(
            CLIENT_2_ID,
            ClientRecord {
                org_id: ORG_2_ID,
                client: Client {
                    id: CLIENT_2_ID,
                    name: "Second Client LLC".to_string(),
                    billing_email: "billing@second.example".to_string(),
                    created_at: "2026-01-05T00:00:00Z".to_string(),
                    agreement: Agreement {
                        id: AGREEMENT_2_ID,
                        rate_cents: 15000,
                        card_limit_cents: 50000,
                        vendors: "Any vendor inside the limit".to_string(),
                        effective_from: "2026-01-05".to_string(),
                        accepted_at: Some("2026-01-05T00:00:00Z".to_string()),
                    },
                    people: vec![Person {
                        person_id: OWNER_2_ID,
                        name: "Second owner".to_string(),
                        email: "owner2@example.com".to_string(),
                        role: Role::Owner,
                        active: true,
                        aircraft_ids: vec![AIRCRAFT_3_ID],
                        permissions: Permission::ALL.to_vec(),
                    }],
                },
                aircraft_ids: vec![AIRCRAFT_3_ID],
                accepted_by: Some(OWNER_2_ID),
            },
        );

        let mut documents = HashMap::new();
        for ch in &parsed.card_charges {
            if let Some(doc_id) = ch.receipt_id {
                documents.insert(
                    doc_id,
                    DocumentRecord {
                        id: doc_id,
                        client_id: ch.client_id,
                        aircraft_id: ch.aircraft_id,
                        kind: DocumentKind::Receipt,
                        file_name: format!("receipt-{}.pdf", doc_id),
                    },
                );
            }
        }
        for sv in &parsed.savings {
            if let Some(doc_id) = sv.proof_id {
                documents.insert(
                    doc_id,
                    DocumentRecord {
                        id: doc_id,
                        client_id: sv.client_id,
                        aircraft_id: sv.aircraft_id,
                        kind: DocumentKind::SavingsProof,
                        file_name: format!("proof-{}.pdf", doc_id),
                    },
                );
            }
        }
        for rp in &parsed.reports {
            if let Some(doc_id) = rp.document_id {
                documents.insert(
                    doc_id,
                    DocumentRecord {
                        id: doc_id,
                        client_id: rp.client_id,
                        aircraft_id: rp.aircraft_id,
                        kind: DocumentKind::Report,
                        file_name: format!("report-{}.pdf", doc_id),
                    },
                );
            }
        }

        Ok(Self {
            sample_data_path,
            tokens_path,
            orgs,
            people,
            clients,
            aircraft,
            invoices: parsed.invoices,
            time_entries: parsed.time_entries,
            card_charges: parsed.card_charges,
            savings: parsed.savings,
            reports: parsed.reports,
            threads: parsed.threads,
            documents,
            payments: Vec::new(),
            idempotency: HashMap::new(),
        })
    }

    pub fn reset(&mut self) -> Result<(), String> {
        *self = Self::from_files(&self.sample_data_path, &self.tokens_path)?;
        Ok(())
    }

    pub fn read_tokens_raw(&self) -> Result<String, String> {
        fs::read_to_string(&self.tokens_path)
            .map_err(|e| format!("failed to read {}: {e}", self.tokens_path.display()))
    }

    fn read_tokens_brand(&self) -> Option<Brand> {
        let raw = fs::read_to_string(&self.tokens_path).ok()?;
        let parsed: TokensFile = serde_json::from_str(&raw).ok()?;
        Some(Brand {
            name: parsed.brand.name,
            color: parsed.brand.color,
        })
    }

    // ---- Identity & RLS-equivalent permission helpers ----

    fn require_person(&self, caller: Option<Uuid>) -> Result<&PersonIdentity, StoreError> {
        let Some(id) = caller else {
            return Err(StoreError::NotSignedIn("Sign in to continue."));
        };
        self.people
            .get(&id)
            .ok_or(StoreError::NotSignedIn("Sign in to continue."))
    }

    fn staff_org_of(&self, caller: Uuid) -> Option<Uuid> {
        self.people.get(&caller).and_then(|p| p.staff_org_id)
    }

    fn staff_of(&self, caller: Uuid, client_id: Uuid) -> bool {
        let Some(org_id) = self.staff_org_of(caller) else {
            return false;
        };
        self.clients
            .get(&client_id)
            .is_some_and(|c| c.org_id == org_id)
    }

    fn active_member(&self, caller: Uuid, client_id: Uuid) -> Option<&Person> {
        self.clients
            .get(&client_id)?
            .client
            .people
            .iter()
            .find(|p| p.person_id == caller && p.active)
    }

    fn member_of(&self, caller: Uuid, client_id: Uuid) -> bool {
        self.active_member(caller, client_id).is_some()
    }

    fn can(&self, caller: Uuid, client_id: Uuid, aircraft_id: Uuid, perm: Permission) -> bool {
        if self.staff_of(caller, client_id) {
            return self
                .clients
                .get(&client_id)
                .is_some_and(|c| c.aircraft_ids.contains(&aircraft_id));
        }
        self.active_member(caller, client_id)
            .is_some_and(|p| p.aircraft_ids.contains(&aircraft_id) && p.permissions.contains(&perm))
    }

    fn thread_perm(about_type: ThreadAboutType) -> Permission {
        match about_type {
            ThreadAboutType::Invoice | ThreadAboutType::CardCharge => Permission::Invoices,
            ThreadAboutType::Report | ThreadAboutType::Scheduling | ThreadAboutType::Aircraft => {
                Permission::Messages
            }
        }
    }

    fn document_perm(kind: DocumentKind) -> Permission {
        match kind {
            DocumentKind::Receipt => Permission::Invoices,
            DocumentKind::SavingsProof => Permission::Savings,
            DocumentKind::Report => Permission::Reports,
        }
    }

    fn client_owns_aircraft(&self, client_id: Uuid, aircraft_id: Uuid) -> bool {
        self.clients
            .get(&client_id)
            .is_some_and(|c| c.aircraft_ids.contains(&aircraft_id))
    }

    fn check_idempotency(
        &self,
        caller: Uuid,
        key: Uuid,
        call: &str,
    ) -> Result<Option<(u16, Value)>, StoreError> {
        if let Some(entry) = self.idempotency.get(&(caller, key)) {
            if entry.call != call {
                return Err(StoreError::Conflict(
                    "That Idempotency-Key was already used for a different request.".to_string(),
                ));
            }
            return Ok(Some((entry.status, entry.body.clone())));
        }
        Ok(None)
    }

    fn save_idempotency(&mut self, caller: Uuid, key: Uuid, call: &str, status: u16, body: Value) {
        self.idempotency.insert(
            (caller, key),
            CachedResponse {
                call: call.to_string(),
                status,
                body,
            },
        );
    }

    // ---- Dev helper (compiled only when `dev-person-switch` feature is enabled) ----

    pub fn list_dev_people(&self) -> Vec<DevPersonSummary> {
        let mut out = Vec::new();
        if let Some(client) = self.clients.values().find(|c| c.org_id == ORG_1_ID) {
            for p in &client.client.people {
                let role_label = match p.role {
                    Role::Owner => "owner",
                    Role::CoOwner => "co-owner",
                    Role::Accounting => "accounting",
                    Role::Assistant => "assistant",
                };
                out.push(DevPersonSummary {
                    person_id: p.person_id,
                    name: p.name.clone(),
                    label: format!("{}, {}", p.name, role_label),
                    is_manager: false,
                });
            }
        }
        if let Some(mgr) = self.people.get(&MANAGER_1_ID) {
            out.push(DevPersonSummary {
                person_id: mgr.id,
                name: mgr.name.clone(),
                label: mgr.name.clone(),
                is_manager: true,
            });
        }
        out
    }

    // ---- Setup ----

    pub fn get_brand(&self, caller: Option<Uuid>) -> Brand {
        let org_id = caller
            .and_then(|id| {
                self.staff_org_of(id).or_else(|| {
                    self.clients
                        .values()
                        .find(|c| {
                            c.client
                                .people
                                .iter()
                                .any(|p| p.person_id == id && p.active)
                        })
                        .map(|c| c.org_id)
                })
            })
            .unwrap_or(ORG_1_ID);

        if let Some(org) = self.orgs.get(&org_id) {
            if org.id == ORG_1_ID
                && !org.brand_overridden
                && let Some(live) = self.read_tokens_brand()
            {
                return live;
            }
            return org.brand.clone();
        }
        self.read_tokens_brand().unwrap_or(Brand {
            name: "Your Company".to_string(),
            color: "#1746d1".to_string(),
        })
    }

    pub fn set_brand(&mut self, caller: Option<Uuid>, brand: Brand) -> Result<Brand, StoreError> {
        let person = self.require_person(caller)?.clone();
        let Some(org_id) = person.staff_org_id else {
            return Err(StoreError::NotAllowed(
                "Only the aircraft manager can change the brand.",
            ));
        };
        let name = brand.name.trim().to_string();
        if name.is_empty() || name.len() > 80 {
            return Err(StoreError::Invalid(
                "Brand name must be between 1 and 80 characters.".into(),
            ));
        }
        if !is_valid_hex_color(&brand.color) {
            return Err(StoreError::Invalid(
                "Brand color must be a 6-digit lowercase hex value like #1746d1.".into(),
            ));
        }
        let updated = Brand {
            name,
            color: brand.color,
        };
        if let Some(org) = self.orgs.get_mut(&org_id) {
            org.brand = updated.clone();
            org.brand_overridden = true;
        }
        Ok(updated)
    }

    pub fn get_me(&self, caller: Option<Uuid>) -> Result<Me, StoreError> {
        let person = self.require_person(caller)?;
        let mut access = Vec::new();
        for rec in self.clients.values() {
            if let Some(p) = rec
                .client
                .people
                .iter()
                .find(|p| p.person_id == person.id && p.active)
            {
                access.push(Access {
                    client_id: rec.client.id,
                    role: p.role,
                    active: p.active,
                    aircraft_ids: p.aircraft_ids.clone(),
                    permissions: p.permissions.clone(),
                });
            }
        }
        access.sort_by_key(|a| a.client_id);
        Ok(Me {
            person_id: person.id,
            name: person.name.clone(),
            is_manager: person.staff_org_id.is_some(),
            access,
        })
    }

    // ---- Clients ----

    pub fn list_clients(&self, caller: Option<Uuid>) -> Result<Vec<Client>, StoreError> {
        let person = self.require_person(caller)?;
        let mut out = Vec::new();
        for rec in self.clients.values() {
            if self.staff_of(person.id, rec.client.id) {
                out.push(rec.client.clone());
            } else if self.member_of(person.id, rec.client.id) {
                let mut sanitized = rec.client.clone();
                sanitized.people.clear(); // openapi.yaml: people is empty unless caller is manager
                out.push(sanitized);
            }
        }
        out.sort_by(|a, b| b.created_at.cmp(&a.created_at).then(a.id.cmp(&b.id)));
        out.truncate(MAX_LIST_ITEMS);
        Ok(out)
    }

    pub fn get_client(&self, caller: Option<Uuid>, client_id: Uuid) -> Result<Client, StoreError> {
        let person = self.require_person(caller)?;
        let Some(rec) = self.clients.get(&client_id) else {
            return Err(StoreError::NotFound("Client not found."));
        };
        if self.staff_of(person.id, client_id) {
            return Ok(rec.client.clone());
        }
        if self.member_of(person.id, client_id) {
            let mut sanitized = rec.client.clone();
            sanitized.people.clear();
            return Ok(sanitized);
        }
        Err(StoreError::NotFound("Client not found."))
    }

    pub fn create_client(
        &mut self,
        caller: Option<Uuid>,
        idempotency_key: Uuid,
        input: NewClient,
    ) -> Result<(u16, Value), StoreError> {
        let person = self.require_person(caller)?.clone();
        let Some(org_id) = person.staff_org_id else {
            return Err(StoreError::NotAllowed(
                "Only the aircraft manager can add a client.",
            ));
        };
        if let Some(cached) = self.check_idempotency(person.id, idempotency_key, "createClient")? {
            return Ok(cached);
        }

        if input.name.trim().is_empty()
            || !is_valid_email(&input.billing_email)
            || input.aircraft.make_model.trim().is_empty()
            || input.aircraft.serial.trim().is_empty()
            || input.aircraft.tail.trim().is_empty()
            || input.owner.name.trim().is_empty()
            || !is_valid_email(&input.owner.email)
            || input.rate_cents <= 0
            || input.card_limit_cents < 0
        {
            return Err(StoreError::Invalid(
                "Please check all required client, aircraft, owner, and agreement fields.".into(),
            ));
        }
        if let Some(acct) = &input.accounting
            && (acct.name.trim().is_empty() || !is_valid_email(&acct.email))
        {
            return Err(StoreError::Invalid(
                "Accounting contact needs a valid name and email.".into(),
            ));
        }

        let now_ts = Timestamp::now().to_string();
        let today = now_ts[0..10].to_string();

        // Reuse existing org aircraft if (org_id, make_model, serial) matches (mirrors SQL on conflict)
        let aircraft_id = if let Some(existing) = self.aircraft.values().find(|a| {
            a.org_id == org_id
                && a.aircraft.make_model == input.aircraft.make_model.trim()
                && a.aircraft.serial == input.aircraft.serial.trim()
        }) {
            existing.aircraft.id
        } else {
            let ac_id = Uuid::new_v4();
            self.aircraft.insert(
                ac_id,
                AircraftRecord {
                    org_id,
                    aircraft: Aircraft {
                        id: ac_id,
                        make_model: input.aircraft.make_model.trim().to_string(),
                        serial: input.aircraft.serial.trim().to_string(),
                        tail: input.aircraft.tail.trim().to_ascii_uppercase(),
                        status: AircraftStatus::InService,
                        status_note: "Status entered at setup".to_string(),
                        next_due: "First maintenance report on its way".to_string(),
                        source: AircraftSource::Manual,
                        updated_at: now_ts.clone(),
                    },
                },
            );
            ac_id
        };

        let owner_id = self.upsert_person(input.owner.name.trim(), input.owner.email.trim());
        let mut client_people = vec![Person {
            person_id: owner_id,
            name: input.owner.name.trim().to_string(),
            email: input.owner.email.trim().to_ascii_lowercase(),
            role: Role::Owner,
            active: true,
            aircraft_ids: vec![aircraft_id],
            permissions: Permission::ALL.to_vec(),
        }];

        if let Some(acct) = input.accounting {
            let acct_id = self.upsert_person(acct.name.trim(), acct.email.trim());
            if acct_id == owner_id {
                return Err(StoreError::Conflict(
                    "Owner and accounting contact must use different email addresses.".into(),
                ));
            }
            client_people.push(Person {
                person_id: acct_id,
                name: acct.name.trim().to_string(),
                email: acct.email.trim().to_ascii_lowercase(),
                role: Role::Accounting,
                active: true,
                aircraft_ids: vec![aircraft_id],
                permissions: vec![Permission::Invoices, Permission::Pay],
            });
        }

        let client_id = Uuid::new_v4();
        let client = Client {
            id: client_id,
            name: input.name.trim().to_string(),
            billing_email: input.billing_email.trim().to_ascii_lowercase(),
            created_at: now_ts,
            agreement: Agreement {
                id: Uuid::new_v4(),
                rate_cents: input.rate_cents,
                card_limit_cents: input.card_limit_cents,
                vendors: "Any vendor inside the limit".to_string(),
                effective_from: today,
                accepted_at: None,
            },
            people: client_people,
        };

        self.clients.insert(
            client_id,
            ClientRecord {
                org_id,
                client: client.clone(),
                aircraft_ids: vec![aircraft_id],
                accepted_by: None,
            },
        );

        let body = serde_json::to_value(&client).expect("serialize client");
        self.save_idempotency(
            person.id,
            idempotency_key,
            "createClient",
            201,
            body.clone(),
        );
        Ok((201, body))
    }

    fn upsert_person(&mut self, name: &str, email: &str) -> Uuid {
        let lower = email.to_ascii_lowercase();
        if let Some(existing) = self.people.values().find(|p| p.email == lower) {
            return existing.id;
        }
        let id = Uuid::new_v4();
        self.people.insert(
            id,
            PersonIdentity {
                id,
                name: name.to_string(),
                email: lower,
                staff_org_id: None,
            },
        );
        id
    }

    pub fn get_activity(
        &self,
        caller: Option<Uuid>,
        client_id: Uuid,
    ) -> Result<Vec<Activity>, StoreError> {
        let person = self.require_person(caller)?;
        let Some(rec) = self.clients.get(&client_id) else {
            return Err(StoreError::NotFound("Client not found."));
        };
        if !self.staff_of(person.id, client_id) {
            return Err(StoreError::NotFound("Client not found."));
        }

        let mut events = Vec::new();
        events.push(Activity {
            at: rec.client.created_at.clone(),
            kind: ActivityType::Setup,
            title: "Client record created".to_string(),
            aircraft_id: None,
            ref_id: Some(client_id),
        });
        for inv in self.invoices.iter().filter(|i| i.client_id == client_id) {
            let status_label = match inv.status {
                InvoiceStatus::Due => "due",
                InvoiceStatus::Processing => "processing",
                InvoiceStatus::Paid => "paid",
                InvoiceStatus::Void => "void",
            };
            events.push(Activity {
                at: format!("{}T12:00:00Z", inv.issued_on),
                kind: ActivityType::Invoice,
                title: format!(
                    "Invoice {}, ${}, {}",
                    inv.number,
                    format_cents_plain(inv.total_cents),
                    status_label
                ),
                aircraft_id: Some(inv.aircraft_id),
                ref_id: Some(inv.id),
            });
        }
        for ch in self
            .card_charges
            .iter()
            .filter(|c| c.client_id == client_id)
        {
            let status_label = match ch.status {
                CardChargeStatus::NeedsApproval => "needs approval",
                CardChargeStatus::Approved => "approved",
                CardChargeStatus::Declined => "declined",
                CardChargeStatus::Paid => "paid by card",
            };
            events.push(Activity {
                at: format!("{}T12:00:00Z", ch.requested_on),
                kind: ActivityType::CardCharge,
                title: format!(
                    "{}, ${}, {}",
                    ch.description,
                    format_cents_plain(ch.amount_cents),
                    status_label
                ),
                aircraft_id: Some(ch.aircraft_id),
                ref_id: Some(ch.id),
            });
        }
        for rp in self.reports.iter().filter(|r| r.client_id == client_id) {
            events.push(Activity {
                at: format!("{}T12:00:00Z", rp.published_on),
                kind: ActivityType::Report,
                title: rp.title.clone(),
                aircraft_id: Some(rp.aircraft_id),
                ref_id: Some(rp.id),
            });
        }
        for th in self.threads.iter().filter(|t| t.client_id == client_id) {
            let at = th
                .messages
                .last()
                .map(|m| m.sent_at.clone())
                .unwrap_or_else(|| rec.client.created_at.clone());
            events.push(Activity {
                at,
                kind: ActivityType::Message,
                title: th.title.clone(),
                aircraft_id: Some(th.aircraft_id),
                ref_id: Some(th.id),
            });
        }

        events.sort_by(|a, b| b.at.cmp(&a.at));
        events.truncate(MAX_LIST_ITEMS);
        Ok(events)
    }

    pub fn add_person(
        &mut self,
        caller: Option<Uuid>,
        idempotency_key: Uuid,
        client_id: Uuid,
        input: NewPerson,
    ) -> Result<(u16, Value), StoreError> {
        let person = self.require_person(caller)?.clone();
        if !self.staff_of(person.id, client_id) {
            return Err(StoreError::NotFound("Client not found."));
        }
        if let Some(cached) = self.check_idempotency(person.id, idempotency_key, "addPerson")? {
            return Ok(cached);
        }

        if input.name.trim().is_empty() || !is_valid_email(&input.email) {
            return Err(StoreError::Invalid(
                "Name and a valid email are required.".into(),
            ));
        }
        if input.permissions.contains(&Permission::Pay)
            && !input.permissions.contains(&Permission::Invoices)
        {
            return Err(StoreError::Invalid("Paying needs invoice access.".into()));
        }
        for ac_id in &input.aircraft_ids {
            if !self.client_owns_aircraft(client_id, *ac_id) {
                return Err(StoreError::Invalid(
                    "Aircraft does not belong to this client.".into(),
                ));
            }
        }

        let new_id = self.upsert_person(input.name.trim(), input.email.trim());
        let rec = self
            .clients
            .get_mut(&client_id)
            .ok_or(StoreError::NotFound("Client not found."))?;
        if rec.client.people.iter().any(|p| p.person_id == new_id) {
            return Err(StoreError::Conflict(
                "This person is already on the client record.".into(),
            ));
        }

        let added = Person {
            person_id: new_id,
            name: input.name.trim().to_string(),
            email: input.email.trim().to_ascii_lowercase(),
            role: input.role,
            active: true,
            aircraft_ids: dedup_uuids(input.aircraft_ids),
            permissions: dedup_perms(input.permissions),
        };
        rec.client.people.push(added.clone());

        let body = serde_json::to_value(&added).expect("serialize person");
        self.save_idempotency(person.id, idempotency_key, "addPerson", 201, body.clone());
        Ok((201, body))
    }

    pub fn set_access(
        &mut self,
        caller: Option<Uuid>,
        client_id: Uuid,
        person_id: Uuid,
        input: SetAccess,
    ) -> Result<Person, StoreError> {
        let caller_person = self.require_person(caller)?.clone();
        if !self.staff_of(caller_person.id, client_id) {
            return Err(StoreError::NotFound("Client not found."));
        }
        if input.permissions.contains(&Permission::Pay)
            && !input.permissions.contains(&Permission::Invoices)
        {
            return Err(StoreError::Invalid("Paying needs invoice access.".into()));
        }
        for ac_id in &input.aircraft_ids {
            if !self.client_owns_aircraft(client_id, *ac_id) {
                return Err(StoreError::Invalid(
                    "Aircraft does not belong to this client.".into(),
                ));
            }
        }

        let rec = self
            .clients
            .get_mut(&client_id)
            .ok_or(StoreError::NotFound("Client not found."))?;
        let Some(target) = rec
            .client
            .people
            .iter_mut()
            .find(|p| p.person_id == person_id)
        else {
            return Err(StoreError::NotFound("Person not found."));
        };

        target.active = input.active;
        target.aircraft_ids = dedup_uuids(input.aircraft_ids);
        target.permissions = dedup_perms(input.permissions);
        Ok(target.clone())
    }

    pub fn accept_agreement(
        &mut self,
        caller: Option<Uuid>,
        agreement_id: Uuid,
    ) -> Result<(), StoreError> {
        let person = self.require_person(caller)?.clone();
        let Some(rec) = self
            .clients
            .values_mut()
            .find(|c| c.client.agreement.id == agreement_id)
        else {
            return Err(StoreError::NotFound("Agreement not found."));
        };
        let is_active_owner = rec
            .client
            .people
            .iter()
            .any(|p| p.person_id == person.id && p.active && p.role == Role::Owner);
        if !is_active_owner {
            if rec
                .client
                .people
                .iter()
                .any(|p| p.person_id == person.id && p.active)
                || person.staff_org_id == Some(rec.org_id)
            {
                return Err(StoreError::NotAllowed(
                    "Only the client's owner can accept the agreement.",
                ));
            }
            return Err(StoreError::NotFound("Agreement not found."));
        }
        if rec.client.agreement.accepted_at.is_some() {
            return Err(StoreError::Conflict(
                "This agreement has already been accepted.".into(),
            ));
        }
        rec.client.agreement.accepted_at = Some(Timestamp::now().to_string());
        rec.accepted_by = Some(person.id);
        Ok(())
    }

    pub fn export_client(
        &self,
        caller: Option<Uuid>,
        client_id: Uuid,
    ) -> Result<Vec<u8>, StoreError> {
        let person = self.require_person(caller)?;
        let Some(rec) = self.clients.get(&client_id) else {
            return Err(StoreError::NotFound("Client not found."));
        };
        let is_owner = rec
            .client
            .people
            .iter()
            .any(|p| p.person_id == person.id && p.active && p.role == Role::Owner);
        if !self.staff_of(person.id, client_id) && !is_owner {
            return Err(StoreError::NotFound("Client not found."));
        }
        // Minimal valid empty ZIP archive (EOCD record) for sample API; full client ZIP built in Step 9.
        Ok(vec![
            0x50, 0x4b, 0x05, 0x06, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
        ])
    }

    // ---- Aircraft ----

    pub fn list_aircraft(&self, caller: Option<Uuid>) -> Result<Vec<Aircraft>, StoreError> {
        let person = self.require_person(caller)?;
        let mut visible = HashSet::new();
        if let Some(org_id) = person.staff_org_id {
            for rec in self.aircraft.values().filter(|a| a.org_id == org_id) {
                visible.insert(rec.aircraft.id);
            }
        } else {
            for rec in self.clients.values() {
                if let Some(p) = rec
                    .client
                    .people
                    .iter()
                    .find(|p| p.person_id == person.id && p.active)
                {
                    for ac_id in &p.aircraft_ids {
                        visible.insert(*ac_id);
                    }
                }
            }
        }
        let mut out: Vec<Aircraft> = self
            .aircraft
            .values()
            .filter(|a| visible.contains(&a.aircraft.id))
            .map(|a| a.aircraft.clone())
            .collect();
        out.sort_by(|a, b| a.tail.cmp(&b.tail));
        out.truncate(MAX_LIST_ITEMS);
        Ok(out)
    }

    pub fn update_aircraft(
        &mut self,
        caller: Option<Uuid>,
        aircraft_id: Uuid,
        input: AircraftUpdate,
    ) -> Result<Aircraft, StoreError> {
        let person = self.require_person(caller)?.clone();
        let Some(org_id) = person.staff_org_id else {
            return Err(StoreError::NotFound("Aircraft not found."));
        };
        let Some(rec) = self.aircraft.get_mut(&aircraft_id) else {
            return Err(StoreError::NotFound("Aircraft not found."));
        };
        if rec.org_id != org_id {
            return Err(StoreError::NotFound("Aircraft not found."));
        }
        if let Some(tail) = input.tail {
            let trimmed = tail.trim();
            if trimmed.is_empty() {
                return Err(StoreError::Invalid("Tail number cannot be empty.".into()));
            }
            rec.aircraft.tail = trimmed.to_ascii_uppercase();
        }
        rec.aircraft.status = input.status;
        rec.aircraft.status_note = input.status_note;
        rec.aircraft.next_due = input.next_due;
        rec.aircraft.updated_at = Timestamp::now().to_string();
        Ok(rec.aircraft.clone())
    }

    // ---- Billing: Time Entries & Invoices ----

    pub fn list_time_entries(
        &self,
        caller: Option<Uuid>,
        aircraft_id: Option<Uuid>,
    ) -> Result<Vec<TimeEntry>, StoreError> {
        let person = self.require_person(caller)?;
        let Some(_org_id) = person.staff_org_id else {
            // Clients never see unbilled time entries (matches SQL RLS on time_entry)
            return Ok(Vec::new());
        };
        let mut out: Vec<TimeEntry> = self
            .time_entries
            .iter()
            .filter(|t| {
                self.staff_of(person.id, t.client_id)
                    && aircraft_id.is_none_or(|ac| ac == t.aircraft_id)
            })
            .cloned()
            .collect();
        out.sort_by(|a, b| b.worked_on.cmp(&a.worked_on).then(b.id.cmp(&a.id)));
        out.truncate(MAX_LIST_ITEMS);
        Ok(out)
    }

    pub fn add_time_entry(
        &mut self,
        caller: Option<Uuid>,
        idempotency_key: Uuid,
        input: NewTimeEntry,
    ) -> Result<(u16, Value), StoreError> {
        let person = self.require_person(caller)?.clone();
        if !self.staff_of(person.id, input.client_id) {
            return Err(StoreError::NotFound("Client not found."));
        }
        if let Some(cached) = self.check_idempotency(person.id, idempotency_key, "addTimeEntry")? {
            return Ok(cached);
        }
        if !self.client_owns_aircraft(input.client_id, input.aircraft_id) {
            return Err(StoreError::Invalid(
                "Aircraft does not belong to this client.".into(),
            ));
        }
        if parse_iso_date(&input.worked_on).is_none() {
            return Err(StoreError::Invalid(
                "workedOn must be a valid YYYY-MM-DD date.".into(),
            ));
        }
        if !(1..=1440).contains(&input.minutes) {
            return Err(StoreError::Invalid(
                "Minutes must be between 1 and 1440.".into(),
            ));
        }
        let desc = input.description.trim();
        if desc.is_empty() {
            return Err(StoreError::Invalid("Description cannot be empty.".into()));
        }
        if contains_card_like_number(desc) {
            return Err(StoreError::Invalid(
                "Card numbers or 13+ digit numbers are not allowed in time notes.".into(),
            ));
        }

        let entry = TimeEntry {
            id: Uuid::new_v4(),
            client_id: input.client_id,
            aircraft_id: input.aircraft_id,
            worked_on: input.worked_on,
            minutes: input.minutes,
            description: desc.to_string(),
        };
        self.time_entries.push(entry.clone());

        let body = serde_json::to_value(&entry).expect("serialize time entry");
        self.save_idempotency(
            person.id,
            idempotency_key,
            "addTimeEntry",
            201,
            body.clone(),
        );
        Ok((201, body))
    }

    pub fn list_invoices(
        &self,
        caller: Option<Uuid>,
        aircraft_id: Option<Uuid>,
        status: Option<InvoiceStatus>,
    ) -> Result<Vec<Invoice>, StoreError> {
        let person = self.require_person(caller)?;
        let mut out: Vec<Invoice> = self
            .invoices
            .iter()
            .filter(|i| {
                self.can(person.id, i.client_id, i.aircraft_id, Permission::Invoices)
                    && aircraft_id.is_none_or(|ac| ac == i.aircraft_id)
                    && status.is_none_or(|st| st == i.status)
            })
            .cloned()
            .collect();
        out.sort_by(|a, b| b.issued_on.cmp(&a.issued_on).then(b.number.cmp(&a.number)));
        out.truncate(MAX_LIST_ITEMS);
        Ok(out)
    }

    pub fn get_invoice(
        &self,
        caller: Option<Uuid>,
        invoice_id: Uuid,
    ) -> Result<Invoice, StoreError> {
        let person = self.require_person(caller)?;
        let Some(inv) = self.invoices.iter().find(|i| i.id == invoice_id) else {
            return Err(StoreError::NotFound("Invoice not found."));
        };
        if !self.can(
            person.id,
            inv.client_id,
            inv.aircraft_id,
            Permission::Invoices,
        ) {
            return Err(StoreError::NotFound("Invoice not found."));
        }
        Ok(inv.clone())
    }

    pub fn send_invoice(
        &mut self,
        caller: Option<Uuid>,
        idempotency_key: Uuid,
        input: NewInvoice,
    ) -> Result<(u16, Value), StoreError> {
        let person = self.require_person(caller)?.clone();
        if !self.staff_of(person.id, input.client_id) {
            return Err(StoreError::NotFound("Client not found."));
        }
        if let Some(cached) = self.check_idempotency(person.id, idempotency_key, "sendInvoice")? {
            return Ok(cached);
        }
        if !self.client_owns_aircraft(input.client_id, input.aircraft_id) {
            return Err(StoreError::Invalid(
                "Aircraft does not belong to this client.".into(),
            ));
        }
        let Some(due_date) = parse_iso_date(&input.due_on) else {
            return Err(StoreError::Invalid(
                "dueOn must be a valid YYYY-MM-DD date.".into(),
            ));
        };
        let issued_str = Timestamp::now().to_string()[0..10].to_string();
        let issued_date = parse_iso_date(&issued_str).expect("valid today date");
        if due_date < issued_date {
            return Err(StoreError::Invalid(
                "Due date cannot be earlier than the issue date.".into(),
            ));
        }

        let rec = self
            .clients
            .get(&input.client_id)
            .ok_or(StoreError::NotFound("Client not found."))?;
        if rec.client.agreement.accepted_at.is_none() {
            return Err(StoreError::Conflict(
                "The client has not accepted an agreement yet.".into(),
            ));
        }
        let rate_cents = rec.client.agreement.rate_cents;
        let org_id = rec.org_id;

        let matching: Vec<TimeEntry> = self
            .time_entries
            .iter()
            .filter(|t| t.client_id == input.client_id && t.aircraft_id == input.aircraft_id)
            .cloned()
            .collect();
        if matching.is_empty() {
            return Err(StoreError::Conflict(
                "There are no open hours to invoice for this aircraft.".into(),
            ));
        }

        let next_number = self
            .invoices
            .iter()
            .filter(|i| {
                self.clients
                    .get(&i.client_id)
                    .is_some_and(|c| c.org_id == org_id)
            })
            .map(|i| i.number)
            .max()
            .unwrap_or(1000)
            + 1;

        let mut lines = Vec::with_capacity(matching.len());
        let mut total_cents: i64 = 0;
        for t in &matching {
            let amount_cents = ((t.minutes as f64) * (rate_cents as f64) / 60.0).round() as i64;
            total_cents += amount_cents;
            lines.push(InvoiceLine {
                id: t.id,
                worked_on: t.worked_on.clone(),
                description: t.description.clone(),
                minutes: t.minutes,
                rate_cents,
                amount_cents,
            });
        }

        // Lock billed hours by removing them from unbilled time_entries
        self.time_entries
            .retain(|t| !(t.client_id == input.client_id && t.aircraft_id == input.aircraft_id));

        let invoice = Invoice {
            id: Uuid::new_v4(),
            client_id: input.client_id,
            aircraft_id: input.aircraft_id,
            number: next_number,
            issued_on: issued_str,
            due_on: input.due_on,
            status: InvoiceStatus::Due,
            paid_on: None,
            total_cents,
            lines,
        };
        self.invoices.push(invoice.clone());

        let body = serde_json::to_value(&invoice).expect("serialize invoice");
        self.save_idempotency(person.id, idempotency_key, "sendInvoice", 201, body.clone());
        Ok((201, body))
    }

    pub fn start_payment(
        &mut self,
        caller: Option<Uuid>,
        idempotency_key: Uuid,
        invoice_id: Uuid,
    ) -> Result<(u16, Value), StoreError> {
        let person = self.require_person(caller)?.clone();
        if let Some(cached) = self.check_idempotency(person.id, idempotency_key, "startPayment")? {
            return Ok(cached);
        }

        let Some(inv) = self.invoices.iter().find(|i| i.id == invoice_id) else {
            return Err(StoreError::NotFound("Invoice not found."));
        };

        // Manager can see the invoice, but can NEVER pay on a client's behalf
        if self.staff_of(person.id, inv.client_id) {
            return Err(StoreError::NotAllowed(
                "The aircraft manager cannot pay an invoice for a client.",
            ));
        }
        if !self.can(
            person.id,
            inv.client_id,
            inv.aircraft_id,
            Permission::Invoices,
        ) {
            return Err(StoreError::NotFound("Invoice not found."));
        }
        if !self.can(person.id, inv.client_id, inv.aircraft_id, Permission::Pay) {
            return Err(StoreError::NotAllowed(
                "You do not have permission to pay invoices.",
            ));
        }
        if inv.status != InvoiceStatus::Due {
            return Err(StoreError::Conflict(
                "This invoice is not due for payment.".into(),
            ));
        }

        // Pressing Pay twice returns the same open payment (mirrors SQL unique index)
        let payment_id = if let Some(open) = self
            .payments
            .iter()
            .find(|p| p.invoice_id == invoice_id && p.status == "started")
        {
            open.id
        } else {
            let pid = Uuid::new_v4();
            let amount_cents: i64 = inv.lines.iter().map(|l| l.amount_cents).sum();
            self.payments.push(PaymentRecord {
                id: pid,
                invoice_id,
                amount_cents,
                status: "started".to_string(),
            });
            pid
        };

        let resp = StartPaymentResponse {
            payment_id,
            checkout_url: format!("https://checkout.example/sample-payment/{payment_id}"),
        };
        let body = serde_json::to_value(&resp).expect("serialize payment start");
        self.save_idempotency(
            person.id,
            idempotency_key,
            "startPayment",
            201,
            body.clone(),
        );
        Ok((201, body))
    }

    // ---- Card Charges ----

    pub fn list_card_charges(
        &self,
        caller: Option<Uuid>,
        aircraft_id: Option<Uuid>,
        status: Option<CardChargeStatus>,
    ) -> Result<Vec<CardCharge>, StoreError> {
        let person = self.require_person(caller)?;
        let mut out: Vec<CardCharge> = self
            .card_charges
            .iter()
            .filter(|c| {
                (self.can(person.id, c.client_id, c.aircraft_id, Permission::Invoices)
                    || self.can(person.id, c.client_id, c.aircraft_id, Permission::Approve))
                    && aircraft_id.is_none_or(|ac| ac == c.aircraft_id)
                    && status.is_none_or(|st| st == c.status)
            })
            .cloned()
            .collect();
        out.sort_by(|a, b| b.requested_on.cmp(&a.requested_on).then(b.id.cmp(&a.id)));
        out.truncate(MAX_LIST_ITEMS);
        Ok(out)
    }

    pub fn request_card_charge(
        &mut self,
        caller: Option<Uuid>,
        idempotency_key: Uuid,
        input: NewCardCharge,
    ) -> Result<(u16, Value), StoreError> {
        let person = self.require_person(caller)?.clone();
        if !self.staff_of(person.id, input.client_id) {
            return Err(StoreError::NotFound("Client not found."));
        }
        if let Some(cached) =
            self.check_idempotency(person.id, idempotency_key, "requestCardCharge")?
        {
            return Ok(cached);
        }
        if !self.client_owns_aircraft(input.client_id, input.aircraft_id) {
            return Err(StoreError::Invalid(
                "Aircraft does not belong to this client.".into(),
            ));
        }
        if input.vendor.trim().is_empty()
            || input.description.trim().is_empty()
            || input.amount_cents < 1
        {
            return Err(StoreError::Invalid(
                "Vendor, description, and a positive amount are required.".into(),
            ));
        }
        if contains_card_like_number(&input.description)
            || contains_card_like_number(&input.reason)
            || contains_card_like_number(&input.vendor)
        {
            return Err(StoreError::Invalid(
                "Card numbers are never allowed in charge fields.".into(),
            ));
        }

        let rec = self
            .clients
            .get(&input.client_id)
            .ok_or(StoreError::NotFound("Client not found."))?;
        let within_limit = rec.client.agreement.accepted_at.is_some()
            && input.amount_cents <= rec.client.agreement.card_limit_cents;
        let now_ts = Timestamp::now().to_string();
        let today = now_ts[0..10].to_string();

        let charge = CardCharge {
            id: Uuid::new_v4(),
            client_id: input.client_id,
            aircraft_id: input.aircraft_id,
            requested_on: today,
            vendor: input.vendor.trim().to_string(),
            description: input.description.trim().to_string(),
            category: input.category,
            reason: input.reason.trim().to_string(),
            amount_cents: input.amount_cents,
            status: if within_limit {
                CardChargeStatus::Approved
            } else {
                CardChargeStatus::NeedsApproval
            },
            approval: if within_limit {
                Some(CardChargeApproval::WithinLimit)
            } else {
                None
            },
            approved_by: None,
            approved_at: if within_limit { Some(now_ts) } else { None },
            receipt_id: None,
        };
        self.card_charges.push(charge.clone());

        let body = serde_json::to_value(&charge).expect("serialize charge");
        self.save_idempotency(
            person.id,
            idempotency_key,
            "requestCardCharge",
            201,
            body.clone(),
        );
        Ok((201, body))
    }

    pub fn decide_card_charge(
        &mut self,
        caller: Option<Uuid>,
        charge_id: Uuid,
        approve: bool,
    ) -> Result<CardCharge, StoreError> {
        let person = self.require_person(caller)?.clone();
        let Some(idx) = self.card_charges.iter().position(|c| c.id == charge_id) else {
            return Err(StoreError::NotFound("Card charge not found."));
        };
        let (client_id, aircraft_id, current_status) = {
            let c = &self.card_charges[idx];
            (c.client_id, c.aircraft_id, c.status)
        };

        // Manager can NEVER approve or decline on the client's behalf
        if self.staff_of(person.id, client_id) {
            return Err(StoreError::NotAllowed(
                "The aircraft manager cannot approve charges on a client's behalf.",
            ));
        }
        let visible = self.can(person.id, client_id, aircraft_id, Permission::Invoices)
            || self.can(person.id, client_id, aircraft_id, Permission::Approve);
        if !visible {
            return Err(StoreError::NotFound("Card charge not found."));
        }
        if !self.can(person.id, client_id, aircraft_id, Permission::Approve) {
            return Err(StoreError::NotAllowed(
                "You do not have permission to approve card charges.",
            ));
        }
        if current_status != CardChargeStatus::NeedsApproval {
            return Err(StoreError::Conflict(
                "This card charge is no longer waiting for approval.".into(),
            ));
        }

        let charge = &mut self.card_charges[idx];
        charge.status = if approve {
            CardChargeStatus::Approved
        } else {
            CardChargeStatus::Declined
        };
        charge.approval = if approve {
            Some(CardChargeApproval::Person)
        } else {
            None
        };
        charge.approved_by = Some(person.id);
        charge.approved_at = Some(Timestamp::now().to_string());
        Ok(charge.clone())
    }

    pub fn file_receipt(
        &mut self,
        caller: Option<Uuid>,
        charge_id: Uuid,
        document_id: Uuid,
    ) -> Result<CardCharge, StoreError> {
        let person = self.require_person(caller)?.clone();
        let Some(idx) = self.card_charges.iter().position(|c| c.id == charge_id) else {
            return Err(StoreError::NotFound("Card charge not found."));
        };
        let (client_id, aircraft_id, status) = {
            let c = &self.card_charges[idx];
            (c.client_id, c.aircraft_id, c.status)
        };
        if !self.staff_of(person.id, client_id) {
            return Err(StoreError::NotFound("Card charge not found."));
        }
        if status != CardChargeStatus::Approved {
            return Err(StoreError::Conflict(
                "Only an approved charge can receive a receipt.".into(),
            ));
        }
        let Some(doc) = self.documents.get(&document_id) else {
            return Err(StoreError::Invalid("Receipt document not found.".into()));
        };
        if doc.kind != DocumentKind::Receipt
            || doc.client_id != client_id
            || doc.aircraft_id != aircraft_id
        {
            return Err(StoreError::Invalid(
                "Document must be a receipt for the same client and aircraft.".into(),
            ));
        }

        let charge = &mut self.card_charges[idx];
        charge.status = CardChargeStatus::Paid;
        charge.receipt_id = Some(document_id);
        Ok(charge.clone())
    }

    // ---- Savings & Reports ----

    pub fn get_savings(
        &self,
        caller: Option<Uuid>,
        year: i32,
        aircraft_id: Option<Uuid>,
    ) -> Result<SavingsSummary, StoreError> {
        let person = self.require_person(caller)?;
        let prefix = format!("{year:04}-");

        let mut items: Vec<Saving> = self
            .savings
            .iter()
            .filter(|s| {
                s.saved_on.starts_with(&prefix)
                    && self.can(person.id, s.client_id, s.aircraft_id, Permission::Savings)
                    && aircraft_id.is_none_or(|ac| ac == s.aircraft_id)
            })
            .cloned()
            .collect();
        items.sort_by(|a, b| b.saved_on.cmp(&a.saved_on).then(b.id.cmp(&a.id)));
        items.truncate(MAX_LIST_ITEMS);

        let proven_cents: i64 = items
            .iter()
            .filter(|s| s.kind != SavingKind::Estimate)
            .map(|s| s.saved_cents)
            .sum();
        let estimated_cents: i64 = items
            .iter()
            .filter(|s| s.kind == SavingKind::Estimate)
            .map(|s| s.saved_cents)
            .sum();
        let fees_cents: i64 = self
            .invoices
            .iter()
            .filter(|i| {
                i.status != InvoiceStatus::Void
                    && i.issued_on.starts_with(&prefix)
                    && self.can(person.id, i.client_id, i.aircraft_id, Permission::Savings)
                    && aircraft_id.is_none_or(|ac| ac == i.aircraft_id)
            })
            .map(|i| i.total_cents)
            .sum();

        Ok(SavingsSummary {
            year,
            proven_cents,
            fees_cents,
            after_fees_cents: proven_cents - fees_cents,
            estimated_cents,
            items,
        })
    }

    pub fn add_saving(
        &mut self,
        caller: Option<Uuid>,
        idempotency_key: Uuid,
        input: NewSaving,
    ) -> Result<(u16, Value), StoreError> {
        let person = self.require_person(caller)?.clone();
        if !self.staff_of(person.id, input.client_id) {
            return Err(StoreError::NotFound("Client not found."));
        }
        if let Some(cached) = self.check_idempotency(person.id, idempotency_key, "addSaving")? {
            return Ok(cached);
        }
        if !self.client_owns_aircraft(input.client_id, input.aircraft_id) {
            return Err(StoreError::Invalid(
                "Aircraft does not belong to this client.".into(),
            ));
        }
        if parse_iso_date(&input.saved_on).is_none()
            || input.description.trim().is_empty()
            || input.baseline_source.trim().is_empty()
            || input.baseline_cents < 1
            || input.paid_cents < 0
        {
            return Err(StoreError::Invalid(
                "Please check the saving date, description, baseline, and paid amount.".into(),
            ));
        }
        // SQL rule: check (kind = 'estimate' or proof_id is not null)
        if input.kind != SavingKind::Estimate {
            let Some(doc_id) = input.proof_id else {
                return Err(StoreError::Invalid(
                    "A proven saving requires a proof document.".into(),
                ));
            };
            let Some(doc) = self.documents.get(&doc_id) else {
                return Err(StoreError::Invalid("Proof document not found.".into()));
            };
            if doc.client_id != input.client_id || doc.aircraft_id != input.aircraft_id {
                return Err(StoreError::Invalid(
                    "Proof document must belong to the same client and aircraft.".into(),
                ));
            }
        }

        let saving = Saving {
            id: Uuid::new_v4(),
            client_id: input.client_id,
            aircraft_id: input.aircraft_id,
            saved_on: input.saved_on,
            kind: input.kind,
            description: input.description.trim().to_string(),
            baseline_cents: input.baseline_cents,
            baseline_source: input.baseline_source.trim().to_string(),
            paid_cents: input.paid_cents,
            saved_cents: input.baseline_cents - input.paid_cents,
            proof_id: input.proof_id,
        };
        self.savings.push(saving.clone());

        let body = serde_json::to_value(&saving).expect("serialize saving");
        self.save_idempotency(person.id, idempotency_key, "addSaving", 201, body.clone());
        Ok((201, body))
    }

    pub fn list_reports(
        &self,
        caller: Option<Uuid>,
        aircraft_id: Option<Uuid>,
    ) -> Result<Vec<Report>, StoreError> {
        let person = self.require_person(caller)?;
        let mut out: Vec<Report> = self
            .reports
            .iter()
            .filter(|r| {
                self.can(person.id, r.client_id, r.aircraft_id, Permission::Reports)
                    && aircraft_id.is_none_or(|ac| ac == r.aircraft_id)
            })
            .cloned()
            .collect();
        out.sort_by(|a, b| b.published_on.cmp(&a.published_on).then(b.id.cmp(&a.id)));
        out.truncate(MAX_LIST_ITEMS);
        Ok(out)
    }

    pub fn get_report(&self, caller: Option<Uuid>, report_id: Uuid) -> Result<Report, StoreError> {
        let person = self.require_person(caller)?;
        let Some(rp) = self.reports.iter().find(|r| r.id == report_id) else {
            return Err(StoreError::NotFound("Report not found."));
        };
        if !self.can(person.id, rp.client_id, rp.aircraft_id, Permission::Reports) {
            return Err(StoreError::NotFound("Report not found."));
        }
        Ok(rp.clone())
    }

    pub fn publish_report(
        &mut self,
        caller: Option<Uuid>,
        idempotency_key: Uuid,
        input: NewReport,
    ) -> Result<(u16, Value), StoreError> {
        let person = self.require_person(caller)?.clone();
        if !self.staff_of(person.id, input.client_id) {
            return Err(StoreError::NotFound("Client not found."));
        }
        if let Some(cached) = self.check_idempotency(person.id, idempotency_key, "publishReport")? {
            return Ok(cached);
        }
        if !self.client_owns_aircraft(input.client_id, input.aircraft_id) {
            return Err(StoreError::Invalid(
                "Aircraft does not belong to this client.".into(),
            ));
        }
        if input.title.trim().is_empty() || input.summary.trim().is_empty() {
            return Err(StoreError::Invalid(
                "Report title and summary are required.".into(),
            ));
        }
        if let Some(doc_id) = input.document_id {
            let Some(doc) = self.documents.get(&doc_id) else {
                return Err(StoreError::Invalid("Report document not found.".into()));
            };
            if doc.client_id != input.client_id || doc.aircraft_id != input.aircraft_id {
                return Err(StoreError::Invalid(
                    "Document must belong to the same client and aircraft.".into(),
                ));
            }
        }

        let today = Timestamp::now().to_string()[0..10].to_string();
        let report = Report {
            id: Uuid::new_v4(),
            client_id: input.client_id,
            aircraft_id: input.aircraft_id,
            title: input.title.trim().to_string(),
            summary: input.summary.trim().to_string(),
            completed: input.completed,
            coming_up: input.coming_up,
            published_on: today,
            document_id: input.document_id,
        };
        self.reports.push(report.clone());

        let body = serde_json::to_value(&report).expect("serialize report");
        self.save_idempotency(
            person.id,
            idempotency_key,
            "publishReport",
            201,
            body.clone(),
        );
        Ok((201, body))
    }

    // ---- Month-End Package ----

    pub fn get_month_end(
        &self,
        caller: Option<Uuid>,
        month: &str,
        aircraft_id: Option<Uuid>,
    ) -> Result<MonthEnd, StoreError> {
        let person = self.require_person(caller)?;
        if !is_valid_year_month(month) {
            return Err(StoreError::Invalid(
                "month must be formatted as YYYY-MM.".into(),
            ));
        }
        let prefix = format!("{month}-");

        let mut rows = Vec::new();
        let mut invoiced_cents: i64 = 0;
        let mut paid_by_card_cents: i64 = 0;

        for inv in &self.invoices {
            if inv.status == InvoiceStatus::Void || !inv.issued_on.starts_with(&prefix) {
                continue;
            }
            if !self.can(
                person.id,
                inv.client_id,
                inv.aircraft_id,
                Permission::Invoices,
            ) {
                continue;
            }
            if aircraft_id.is_some_and(|ac| ac != inv.aircraft_id) {
                continue;
            }
            let tail = self
                .aircraft
                .get(&inv.aircraft_id)
                .map(|a| a.aircraft.tail.clone())
                .unwrap_or_default();
            invoiced_cents += inv.total_cents;
            rows.push(MonthEndRow {
                date: inv.issued_on.clone(),
                item: format!("Invoice {}", inv.number),
                tail,
                category: MonthEndCategory::ManagementFees,
                status: match inv.status {
                    InvoiceStatus::Due => "To pay".to_string(),
                    InvoiceStatus::Processing => "Processing".to_string(),
                    InvoiceStatus::Paid => "Paid".to_string(),
                    InvoiceStatus::Void => "Void".to_string(),
                },
                amount_cents: inv.total_cents,
                document_id: None,
            });
        }

        for ch in &self.card_charges {
            if ch.status != CardChargeStatus::Paid || !ch.requested_on.starts_with(&prefix) {
                continue;
            }
            if !self.can(
                person.id,
                ch.client_id,
                ch.aircraft_id,
                Permission::Invoices,
            ) {
                continue;
            }
            if aircraft_id.is_some_and(|ac| ac != ch.aircraft_id) {
                continue;
            }
            let tail = self
                .aircraft
                .get(&ch.aircraft_id)
                .map(|a| a.aircraft.tail.clone())
                .unwrap_or_default();
            paid_by_card_cents += ch.amount_cents;
            rows.push(MonthEndRow {
                date: ch.requested_on.clone(),
                item: ch.vendor.clone(),
                tail,
                category: match ch.category {
                    crate::models::CardChargeCategory::Parts => MonthEndCategory::Parts,
                    crate::models::CardChargeCategory::Service => MonthEndCategory::Service,
                },
                status: "Paid by card".to_string(),
                amount_cents: ch.amount_cents,
                document_id: ch.receipt_id,
            });
        }

        rows.sort_by(|a, b| a.date.cmp(&b.date).then(a.item.cmp(&b.item)));
        Ok(MonthEnd {
            month: month.to_string(),
            invoiced_cents,
            paid_by_card_cents,
            rows,
        })
    }

    // ---- Messages ----

    pub fn list_threads(
        &self,
        caller: Option<Uuid>,
        aircraft_id: Option<Uuid>,
    ) -> Result<Vec<Thread>, StoreError> {
        let person = self.require_person(caller)?;
        let mut out: Vec<Thread> = self
            .threads
            .iter()
            .filter(|t| {
                let needed = Self::thread_perm(t.about.kind);
                self.can(person.id, t.client_id, t.aircraft_id, needed)
                    && aircraft_id.is_none_or(|ac| ac == t.aircraft_id)
            })
            .cloned()
            .collect();
        out.sort_by(|a, b| {
            let a_at = a.messages.last().map(|m| m.sent_at.as_str()).unwrap_or("");
            let b_at = b.messages.last().map(|m| m.sent_at.as_str()).unwrap_or("");
            b_at.cmp(a_at)
        });
        out.truncate(MAX_LIST_ITEMS);
        Ok(out)
    }

    pub fn start_thread(
        &mut self,
        caller: Option<Uuid>,
        idempotency_key: Uuid,
        input: NewThread,
    ) -> Result<(u16, Value), StoreError> {
        let person = self.require_person(caller)?.clone();
        let needed = Self::thread_perm(input.about.kind);
        if !self.can(person.id, input.client_id, input.aircraft_id, needed) {
            return Err(StoreError::NotFound("Aircraft not found."));
        }
        if let Some(cached) = self.check_idempotency(person.id, idempotency_key, "startThread")? {
            return Ok(cached);
        }

        let title = input.title.trim();
        let body_text = input.body.trim();
        if title.is_empty() || body_text.is_empty() || body_text.len() > 5000 {
            return Err(StoreError::Invalid(
                "Title and a message body (1–5000 chars) are required.".into(),
            ));
        }
        if contains_card_like_number(body_text) || contains_card_like_number(title) {
            return Err(StoreError::Invalid(
                "Card numbers or 13+ digit numbers are not allowed in messages.".into(),
            ));
        }
        if let Some(req_date) = &input.requested_date
            && parse_iso_date(req_date).is_none()
        {
            return Err(StoreError::Invalid(
                "requestedDate must be a valid YYYY-MM-DD date.".into(),
            ));
        }

        let date_status = input.requested_date.as_ref().map(|_| DateStatus::Requested);
        let thread = Thread {
            id: Uuid::new_v4(),
            client_id: input.client_id,
            aircraft_id: input.aircraft_id,
            title: title.to_string(),
            about: input.about,
            requested_date: input.requested_date,
            date_status,
            messages: vec![Message {
                id: Uuid::new_v4(),
                author_id: person.id,
                sent_at: Timestamp::now().to_string(),
                body: body_text.to_string(),
            }],
        };
        self.threads.push(thread.clone());

        let body = serde_json::to_value(&thread).expect("serialize thread");
        self.save_idempotency(person.id, idempotency_key, "startThread", 201, body.clone());
        Ok((201, body))
    }

    pub fn send_message(
        &mut self,
        caller: Option<Uuid>,
        idempotency_key: Uuid,
        thread_id: Uuid,
        input: NewMessage,
    ) -> Result<(u16, Value), StoreError> {
        let person = self.require_person(caller)?.clone();
        let Some(idx) = self.threads.iter().position(|t| t.id == thread_id) else {
            return Err(StoreError::NotFound("Conversation not found."));
        };
        let (client_id, aircraft_id, about_kind) = {
            let t = &self.threads[idx];
            (t.client_id, t.aircraft_id, t.about.kind)
        };
        if !self.can(
            person.id,
            client_id,
            aircraft_id,
            Self::thread_perm(about_kind),
        ) {
            return Err(StoreError::NotFound("Conversation not found."));
        }
        if let Some(cached) = self.check_idempotency(person.id, idempotency_key, "sendMessage")? {
            return Ok(cached);
        }

        let body_text = input.body.trim();
        if body_text.is_empty() || body_text.len() > 5000 {
            return Err(StoreError::Invalid(
                "Message body must be 1 to 5000 characters.".into(),
            ));
        }
        if contains_card_like_number(body_text) {
            return Err(StoreError::Invalid(
                "Card numbers or 13+ digit numbers are not allowed in messages.".into(),
            ));
        }

        let msg = Message {
            id: Uuid::new_v4(),
            author_id: person.id,
            sent_at: Timestamp::now().to_string(),
            body: body_text.to_string(),
        };
        self.threads[idx].messages.push(msg.clone());

        let body = serde_json::to_value(&msg).expect("serialize message");
        self.save_idempotency(person.id, idempotency_key, "sendMessage", 201, body.clone());
        Ok((201, body))
    }

    pub fn confirm_date(
        &mut self,
        caller: Option<Uuid>,
        thread_id: Uuid,
    ) -> Result<Thread, StoreError> {
        let person = self.require_person(caller)?.clone();
        let Some(idx) = self.threads.iter().position(|t| t.id == thread_id) else {
            return Err(StoreError::NotFound("Conversation not found."));
        };
        let client_id = self.threads[idx].client_id;
        if !self.staff_of(person.id, client_id) {
            return Err(StoreError::NotFound("Conversation not found."));
        }
        if self.threads[idx].date_status != Some(DateStatus::Requested) {
            return Err(StoreError::Conflict(
                "This conversation has no requested date waiting for confirmation.".into(),
            ));
        }
        self.threads[idx].date_status = Some(DateStatus::Confirmed);
        Ok(self.threads[idx].clone())
    }

    // ---- Documents ----

    pub fn upload_document(
        &mut self,
        caller: Option<Uuid>,
        idempotency_key: Uuid,
        client_id: Uuid,
        aircraft_id: Uuid,
        kind: DocumentKind,
        file_name: String,
    ) -> Result<(u16, Value), StoreError> {
        let person = self.require_person(caller)?.clone();
        if !self.staff_of(person.id, client_id) {
            return Err(StoreError::NotFound("Client not found."));
        }
        if let Some(cached) =
            self.check_idempotency(person.id, idempotency_key, "uploadDocument")?
        {
            return Ok(cached);
        }
        if !self.client_owns_aircraft(client_id, aircraft_id) {
            return Err(StoreError::Invalid(
                "Aircraft does not belong to this client.".into(),
            ));
        }

        let id = Uuid::new_v4();
        self.documents.insert(
            id,
            DocumentRecord {
                id,
                client_id,
                aircraft_id,
                kind,
                file_name: if file_name.trim().is_empty() {
                    format!("document-{id}.pdf")
                } else {
                    file_name
                },
            },
        );
        let resp = DocumentIdResponse { id };
        let body = serde_json::to_value(&resp).expect("serialize doc id");
        self.save_idempotency(
            person.id,
            idempotency_key,
            "uploadDocument",
            201,
            body.clone(),
        );
        Ok((201, body))
    }

    pub fn get_document_link(
        &self,
        caller: Option<Uuid>,
        document_id: Uuid,
    ) -> Result<DocumentLinkResponse, StoreError> {
        let person = self.require_person(caller)?;
        let Some(doc) = self.documents.get(&document_id) else {
            return Err(StoreError::NotFound("Document not found."));
        };
        let needed = Self::document_perm(doc.kind);
        if !self.can(person.id, doc.client_id, doc.aircraft_id, needed) {
            return Err(StoreError::NotFound("Document not found."));
        }
        let expires_at = Timestamp::now()
            .checked_add(jiff::Span::new().minutes(5))
            .unwrap_or_else(|_| Timestamp::now())
            .to_string();
        Ok(DocumentLinkResponse {
            url: format!("/documents/sample/{}/{}", doc.id, doc.file_name),
            expires_at,
        })
    }

    pub fn sample_document_meta(
        &self,
        caller: Option<Uuid>,
        document_id: Uuid,
    ) -> Result<(String, DocumentKind), StoreError> {
        let person = self.require_person(caller)?;
        let Some(doc) = self.documents.get(&document_id) else {
            return Err(StoreError::NotFound("Document not found."));
        };
        if !self.can(
            person.id,
            doc.client_id,
            doc.aircraft_id,
            Self::document_perm(doc.kind),
        ) {
            return Err(StoreError::NotFound("Document not found."));
        }
        Ok((doc.file_name.clone(), doc.kind))
    }
}

fn dedup_uuids(items: Vec<Uuid>) -> Vec<Uuid> {
    let mut seen = HashSet::new();
    items.into_iter().filter(|id| seen.insert(*id)).collect()
}

fn dedup_perms(items: Vec<Permission>) -> Vec<Permission> {
    let mut seen = HashSet::new();
    items.into_iter().filter(|p| seen.insert(*p)).collect()
}

fn format_cents_plain(cents: i64) -> String {
    let abs = cents.unsigned_abs();
    let dollars = abs / 100;
    let rem = abs % 100;
    let sign = if cents < 0 { "-" } else { "" };
    if rem == 0 {
        format!("{sign}{dollars}")
    } else {
        format!("{sign}{dollars}.{rem:02}")
    }
}
