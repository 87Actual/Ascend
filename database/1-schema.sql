-- Aircraft owner portal, release 1. PostgreSQL 16 or newer.
-- Run as an administrator on an EMPTY database. Money is whole cents. Time is whole minutes.
-- Three roles: portal_owner owns the tables and never logs in,
-- portal_app serves signed-in people, portal_auth turns a login into a person,
-- portal_system records payment results only.
\set ON_ERROR_STOP on
begin;
do $$ begin
  if not exists (select from pg_roles where rolname='portal_owner')  then create role portal_owner nologin; end if;
  if not exists (select from pg_roles where rolname='portal_app')    then create role portal_app nologin; end if;
  if not exists (select from pg_roles where rolname='portal_system') then create role portal_system nologin; end if;
  if not exists (select from pg_roles where rolname='portal_auth')   then create role portal_auth nologin; end if;
end $$;
create schema app authorization portal_owner;
revoke all on schema public from public;
set local role portal_owner;
set local search_path = app;

create type permission as enum ('invoices','pay','approve','savings','reports','messages');

-- WHO -----------------------------------------------------------------
create table org (              -- the aircraft management company using the portal
  id uuid primary key default gen_random_uuid(), name text not null,
  brand_name text not null, brand_color text not null default '#1746d1' check (brand_color ~ '^#[0-9a-f]{6}$'));
create table person (
  id uuid primary key default gen_random_uuid(), name text not null, email text not null unique,
  login_subject text unique);   -- the id your login provider gives this person
create table staff (org_id uuid not null references org, person_id uuid not null references person,
  primary key (org_id, person_id));
create table client (           -- THE one record everything attaches to
  id uuid primary key default gen_random_uuid(), org_id uuid not null references org,
  name text not null, billing_email text not null, created_at timestamptz not null default now());
create table aircraft (         -- serial number is the anchor; tail numbers can change
  id uuid primary key default gen_random_uuid(), org_id uuid not null references org,
  make_model text not null, serial text not null, tail text not null,
  status text not null default 'in_service' check (status in ('in_service','in_shop')),
  status_note text not null default '', next_due text not null default '',
  source text not null default 'manual' check (source in ('manual','jet_insight','cmp','os')),
  updated_at timestamptz not null default now(), unique (org_id, make_model, serial));
create table client_aircraft (  -- one client can own several aircraft; one aircraft can have several clients
  client_id uuid not null references client, aircraft_id uuid not null references aircraft,
  primary key (client_id, aircraft_id));
create table client_person (
  client_id uuid not null references client, person_id uuid not null references person,
  role text not null check (role in ('owner','co_owner','accounting','assistant')),
  active boolean not null default true, primary key (client_id, person_id));
create table person_aircraft (  -- which aircraft this person may see
  client_id uuid not null, person_id uuid not null, aircraft_id uuid not null,
  primary key (client_id, person_id, aircraft_id),
  foreign key (client_id, person_id) references client_person,
  foreign key (client_id, aircraft_id) references client_aircraft);
create table person_permission (-- what this person may do
  client_id uuid not null, person_id uuid not null, permission permission not null,
  primary key (client_id, person_id, permission),
  foreign key (client_id, person_id) references client_person);
create table agreement (
  id uuid primary key default gen_random_uuid(), client_id uuid not null references client,
  rate_cents int not null check (rate_cents > 0), card_limit_cents int not null check (card_limit_cents >= 0),
  vendors text not null default 'Any vendor inside the limit', effective_from date not null,
  accepted_by uuid references person, accepted_at timestamptz, unique (client_id, effective_from));

create table invite (           -- only a fingerprint of the invite code is kept
  token_hash text primary key check (token_hash ~ '^[0-9a-f]{64}$'), person_id uuid not null references person,
  expires_at timestamptz not null default now() + interval '72 hours', used_at timestamptz);
create table request_key (      -- remembers finished requests so a retry never acts twice
  person_id uuid not null references person, key uuid not null, call text not null, response jsonb not null,
  created_at timestamptz not null default now(), primary key (person_id, key));

-- WHAT ----------------------------------------------------------------
create table document (         -- the file itself lives in private file storage
  id uuid primary key default gen_random_uuid(), client_id uuid not null, aircraft_id uuid not null,
  kind text not null check (kind in ('receipt','savings_proof','report')), file_name text not null,
  storage_key text not null unique, sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(), unique (id, client_id, aircraft_id),
  foreign key (client_id, aircraft_id) references client_aircraft);
create table invoice (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references org,
  client_id uuid not null, aircraft_id uuid not null, number int not null,
  issued_on date not null, due_on date not null check (due_on >= issued_on),
  status text not null default 'due' check (status in ('due','processing','paid','void')), paid_on date,
  unique (org_id, number), unique (id, client_id, aircraft_id),
  foreign key (client_id, aircraft_id) references client_aircraft);
create table time_entry (
  id uuid primary key default gen_random_uuid(), client_id uuid not null, aircraft_id uuid not null,
  worked_on date not null, minutes int not null check (minutes between 1 and 1440),
  description text not null check (description <> '' and description !~ '([0-9][ -]?){13,19}'),
  invoice_id uuid, rate_cents int check (rate_cents > 0),
  amount_cents int generated always as (round(minutes * rate_cents / 60.0)::int) stored,
  check ((invoice_id is null) = (rate_cents is null)),
  foreign key (client_id, aircraft_id) references client_aircraft,
  foreign key (invoice_id, client_id, aircraft_id) references invoice (id, client_id, aircraft_id));
create table payment (
  id uuid primary key default gen_random_uuid(), invoice_id uuid not null references invoice,
  amount_cents int not null check (amount_cents > 0), started_by uuid not null references person,
  status text not null default 'started' check (status in ('started','processing','succeeded','failed')),
  processor_ref text unique, created_at timestamptz not null default now());
create unique index one_open_payment on payment (invoice_id) where status <> 'failed';
create table card_charge (      -- paid by the client's card at the vendor. NEVER store a card number.
  id uuid primary key default gen_random_uuid(), client_id uuid not null, aircraft_id uuid not null,
  requested_on date not null default current_date, vendor text not null, description text not null,
  category text not null check (category in ('parts','service')), reason text not null default '',
  amount_cents int not null check (amount_cents > 0),
  status text not null default 'needs_approval' check (status in ('needs_approval','approved','declined','paid')),
  approval text check (approval in ('within_limit','person')), approved_by uuid references person, approved_at timestamptz,
  receipt_id uuid,
  check (status <> 'paid' or receipt_id is not null),
  check (status not in ('approved','paid') or approval is not null),
  check (approval is distinct from 'person' or (approved_by is not null and approved_at is not null)),
  foreign key (client_id, aircraft_id) references client_aircraft,
  foreign key (receipt_id, client_id, aircraft_id) references document (id, client_id, aircraft_id));
create table saving (
  id uuid primary key default gen_random_uuid(), client_id uuid not null, aircraft_id uuid not null,
  saved_on date not null, kind text not null check (kind in ('warranty','parts','service','estimate')),
  description text not null, baseline_cents int not null check (baseline_cents > 0),
  baseline_source text not null check (baseline_source <> ''), paid_cents int not null check (paid_cents >= 0),
  proof_id uuid, check (kind = 'estimate' or proof_id is not null),  -- no proof, no proven saving
  foreign key (client_id, aircraft_id) references client_aircraft,
  foreign key (proof_id, client_id, aircraft_id) references document (id, client_id, aircraft_id));
create table report (
  id uuid primary key default gen_random_uuid(), client_id uuid not null, aircraft_id uuid not null,
  title text not null, summary text not null, completed text[] not null default '{}', coming_up text[] not null default '{}',
  document_id uuid, published_on date not null,
  foreign key (client_id, aircraft_id) references client_aircraft,
  foreign key (document_id, client_id, aircraft_id) references document (id, client_id, aircraft_id));
create table thread (
  id uuid primary key default gen_random_uuid(), client_id uuid not null, aircraft_id uuid not null,
  title text not null, about_type text not null check (about_type in ('invoice','card_charge','report','scheduling','aircraft')),
  about_id uuid, requested_date date, date_status text check (date_status in ('requested','confirmed')),
  created_at timestamptz not null default now(), check ((requested_date is null) = (date_status is null)),
  foreign key (client_id, aircraft_id) references client_aircraft);
create table message (
  id uuid primary key default gen_random_uuid(), thread_id uuid not null references thread,
  author_id uuid not null references person, sent_at timestamptz not null default now(),
  body text not null check (body <> '' and length(body) <= 5000 and body !~ '([0-9][ -]?){13,19}'));  -- blocks card numbers
create table audit_event (      -- add-only; each row carries a fingerprint of the row before it
  seq bigint generated always as identity primary key, at timestamptz not null default clock_timestamp(),
  person_id uuid, action text not null, table_name text not null, row_id text not null, client_id uuid,
  detail jsonb not null, prev_hash text not null, hash text not null);

-- WHO MAY DO WHAT -----------------------------------------------------
create function me() returns uuid language sql stable as
  $$ select nullif(current_setting('app.person_id', true), '')::uuid $$;
create function staff_of_org(o uuid) returns boolean language sql stable security definer set search_path = app, pg_temp as
  $$ select exists (select from staff where org_id = o and person_id = me()) $$;
create function staff_of(c uuid) returns boolean language sql stable security definer set search_path = app, pg_temp as
  $$ select exists (select from staff s join client k using (org_id) where k.id = c and s.person_id = me()) $$;
create function member_of(c uuid) returns boolean language sql stable security definer set search_path = app, pg_temp as
  $$ select exists (select from client_person where client_id = c and person_id = me() and active) $$;
create function sees(c uuid, a uuid) returns boolean language sql stable security definer set search_path = app, pg_temp as
  $$ select staff_of(c) or exists (select from person_aircraft x join client_person p using (client_id, person_id)
     where x.client_id = c and x.aircraft_id = a and x.person_id = me() and p.active) $$;
create function can(c uuid, a uuid, p permission) returns boolean language sql stable security definer set search_path = app, pg_temp as
  $$ select staff_of(c) or (sees(c, a) and exists (select from person_permission
     where client_id = c and person_id = me() and permission = p)) $$;
create function sees_thread(t uuid) returns boolean language sql stable security definer set search_path = app, pg_temp as
  $$ select exists (select from thread where id = t and can(client_id, aircraft_id,
     case when about_type in ('invoice','card_charge') then 'invoices' else 'messages' end::permission)) $$;
create function shares_client(p uuid) returns boolean language sql stable security definer set search_path = app, pg_temp as
  $$ select exists (select from client_person x where x.person_id = p and (staff_of(x.client_id) or member_of(x.client_id)))
     or exists (select from staff s join client k using (org_id) where s.person_id = p and (member_of(k.id) or staff_of(k.id))) $$;

do $$ declare t text; begin
  foreach t in array array['org','person','staff','client','aircraft','client_aircraft','client_person','person_aircraft',
    'person_permission','agreement','document','invoice','time_entry','payment','card_charge','saving','report','thread','message','audit_event','invite','request_key']
  loop execute format('alter table app.%I enable row level security', t); end loop; end $$;

create policy r on org for select to portal_app using (staff_of_org(id) or exists (select from client k where k.org_id = org.id));
create policy u on org for update to portal_app using (staff_of_org(id)) with check (staff_of_org(id));
create policy r on person for select to portal_app using (id = me() or shares_client(id));
create policy r on staff for select to portal_app using (staff_of_org(org_id));
create policy r on client for select to portal_app using (staff_of_org(org_id) or member_of(id));
create policy r on aircraft for select to portal_app using (staff_of_org(org_id) or exists (select from client_aircraft x where x.aircraft_id = aircraft.id));
create policy u on aircraft for update to portal_app using (staff_of_org(org_id)) with check (staff_of_org(org_id));
create policy r on client_aircraft for select to portal_app using (sees(client_id, aircraft_id));
create policy r on client_person for select to portal_app using (staff_of(client_id) or person_id = me());
create policy r on person_aircraft for select to portal_app using (staff_of(client_id) or person_id = me());
create policy r on person_permission for select to portal_app using (staff_of(client_id) or person_id = me());
create policy r on agreement for select to portal_app using (member_of(client_id) or staff_of(client_id));
create policy w on agreement for insert to portal_app with check (staff_of(client_id) and accepted_by is null and accepted_at is null);
create policy r on invoice for select to portal_app using (can(client_id, aircraft_id, 'invoices'));
create policy r on time_entry for select to portal_app using (staff_of(client_id) or (invoice_id is not null and can(client_id, aircraft_id, 'invoices')));
create policy w on time_entry for insert to portal_app with check (staff_of(client_id) and invoice_id is null);
create policy u on time_entry for update to portal_app using (staff_of(client_id) and invoice_id is null) with check (staff_of(client_id) and invoice_id is null);
create policy d on time_entry for delete to portal_app using (staff_of(client_id) and invoice_id is null);
create policy r on payment for select to portal_app using (exists (select from invoice i where i.id = invoice_id));
create policy r on card_charge for select to portal_app using (can(client_id, aircraft_id, 'invoices') or can(client_id, aircraft_id, 'approve'));
create policy r on saving for select to portal_app using (can(client_id, aircraft_id, 'savings'));
create policy w on saving for insert to portal_app with check (staff_of(client_id));
create policy r on report for select to portal_app using (can(client_id, aircraft_id, 'reports'));
create policy w on report for insert to portal_app with check (staff_of(client_id));
create policy r on document for select to portal_app using (can(client_id, aircraft_id,
  case kind when 'receipt' then 'invoices' when 'savings_proof' then 'savings' else 'reports' end::permission));
create policy w on document for insert to portal_app with check (staff_of(client_id));
create policy r on thread for select to portal_app using (can(client_id, aircraft_id,
  case when about_type in ('invoice','card_charge') then 'invoices' else 'messages' end::permission));
create policy w on thread for insert to portal_app with check (date_status is distinct from 'confirmed' and can(client_id, aircraft_id,
  case when about_type in ('invoice','card_charge') then 'invoices' else 'messages' end::permission));
create policy r on message for select to portal_app using (sees_thread(thread_id));
create policy w on message for insert to portal_app with check (author_id = me() and sees_thread(thread_id));
create policy r on request_key for select to portal_app using (person_id = me());
create policy w on request_key for insert to portal_app with check (person_id = me());
create policy r on audit_event for select to portal_app using (staff_of(client_id));

-- ACTIONS WITH RULES (the only way to do these things) -----------------
create function create_client(o uuid, c_name text, c_email text, mk text, sn text, tl text, rate int, card_limit int,
  owner_name text, owner_email text, acct_name text default null, acct_email text default null)
returns uuid language plpgsql security definer set search_path = app, pg_temp as $$
declare c uuid; a uuid; begin
  if not staff_of_org(o) then raise insufficient_privilege using message = 'not allowed'; end if;
  insert into client (org_id, name, billing_email) values (o, c_name, c_email) returning id into c;
  insert into aircraft (org_id, make_model, serial, tail) values (o, mk, sn, tl)
    on conflict (org_id, make_model, serial) do nothing;
  select id into a from aircraft where org_id = o and make_model = mk and serial = sn;
  insert into client_aircraft values (c, a);
  insert into agreement (client_id, rate_cents, card_limit_cents, effective_from) values (c, rate, card_limit, current_date);
  perform add_person(c, owner_name, owner_email, 'owner', array[a], enum_range(null::permission));
  if acct_name is not null then perform add_person(c, acct_name, acct_email, 'accounting', array[a], array['invoices','pay']::permission[]); end if;
  return c; end $$;
create function add_person(c uuid, p_name text, p_email text, p_role text, acs uuid[], perms permission[])
returns uuid language plpgsql security definer set search_path = app, pg_temp as $$
declare p uuid; begin
  if not staff_of(c) then raise insufficient_privilege using message = 'not allowed'; end if;
  insert into person (name, email) values (p_name, lower(p_email)) on conflict (email) do nothing;
  select id into p from person where email = lower(p_email);
  insert into client_person (client_id, person_id, role) values (c, p, p_role);
  perform set_access(c, p, acs, perms, true); return p; end $$;
create function set_access(c uuid, p uuid, acs uuid[], perms permission[], is_active boolean)
returns void language plpgsql security definer set search_path = app, pg_temp as $$ begin
  if not staff_of(c) then raise insufficient_privilege using message = 'not allowed'; end if;
  if 'pay' = any(perms) and not 'invoices' = any(perms) then raise check_violation using message = 'paying needs invoice access'; end if;
  update client_person set active = is_active where client_id = c and person_id = p;
  if not found then raise no_data_found; end if;
  delete from person_aircraft where client_id = c and person_id = p;
  insert into person_aircraft select c, p, x from unnest(acs) x;
  delete from person_permission where client_id = c and person_id = p;
  insert into person_permission select c, p, x from unnest(perms) x; end $$;
create function accept_agreement(g uuid) returns void language plpgsql security definer set search_path = app, pg_temp as $$ begin
  update agreement set accepted_by = me(), accepted_at = now() where id = g and accepted_at is null
    and exists (select from client_person where client_id = agreement.client_id and person_id = me() and active and role = 'owner');
  if not found then raise insufficient_privilege using message = 'not allowed'; end if; end $$;
create function send_invoice(c uuid, a uuid, due date) returns uuid language plpgsql security definer set search_path = app, pg_temp as $$
declare i uuid; o uuid; r int; begin
  if not staff_of(c) then raise insufficient_privilege using message = 'not allowed'; end if;
  select org_id into o from client where id = c;
  select rate_cents into r from agreement where client_id = c and accepted_at is not null and effective_from <= current_date
    order by effective_from desc limit 1;
  if r is null then raise check_violation using message = 'the client has not accepted an agreement'; end if;
  perform pg_advisory_xact_lock(hashtext(o::text));          -- one invoice number at a time
  perform 1 from time_entry where client_id = c and aircraft_id = a and invoice_id is null for update;
  if not found then raise no_data_found using message = 'no hours to invoice'; end if;
  insert into invoice (org_id, client_id, aircraft_id, number, issued_on, due_on)
    values (o, c, a, (select coalesce(max(number), 1000) + 1 from invoice where org_id = o), current_date, due) returning id into i;
  update time_entry set invoice_id = i, rate_cents = r where client_id = c and aircraft_id = a and invoice_id is null;
  return i; end $$;
create function request_charge(c uuid, a uuid, v text, d text, cat text, cents int, why text default '')
returns uuid language plpgsql security definer set search_path = app, pg_temp as $$
declare n uuid; lim int; begin
  if not staff_of(c) then raise insufficient_privilege using message = 'not allowed'; end if;
  select card_limit_cents into lim from agreement where client_id = c and accepted_at is not null and effective_from <= current_date
    order by effective_from desc limit 1;
  insert into card_charge (client_id, aircraft_id, vendor, description, category, amount_cents, reason, status, approval, approved_at)
    select c, a, v, d, cat, cents, why, case when ok then 'approved' else 'needs_approval' end,
      case when ok then 'within_limit' end, case when ok then now() end
    from (select coalesce(cents <= lim, false) ok) z returning id into n;
  return n; end $$;
create function decide_charge(x uuid, yes boolean) returns void language plpgsql security definer set search_path = app, pg_temp as $$ begin
  -- the aircraft manager cannot approve on the client's behalf
  update card_charge q set status = case when yes then 'approved' else 'declined' end, approval = case when yes then 'person' end,
    approved_by = me(), approved_at = now()
  where id = x and status = 'needs_approval' and not staff_of(client_id) and can(client_id, aircraft_id, 'approve');
  if not found then raise insufficient_privilege using message = 'not allowed'; end if; end $$;
create function file_receipt(x uuid, doc uuid) returns void language plpgsql security definer set search_path = app, pg_temp as $$ begin
  update card_charge set status = 'paid', receipt_id = doc where id = x and status = 'approved' and staff_of(client_id)
    and exists (select from document where id = doc and kind = 'receipt');
  if not found then raise insufficient_privilege using message = 'not allowed'; end if; end $$;
create function start_payment(i uuid) returns payment language plpgsql security definer set search_path = app, pg_temp as $$
declare p payment; begin   -- the amount comes from here, never from the browser
  perform 1 from invoice where id = i and status = 'due' and not staff_of(client_id) and can(client_id, aircraft_id, 'pay')
    and can(client_id, aircraft_id, 'invoices') for update;
  if not found then raise insufficient_privilege using message = 'not allowed'; end if;
  select * into p from payment where invoice_id = i and status = 'started';
  if found then return p; end if;   -- pressing Pay twice returns the same payment
  insert into payment (invoice_id, amount_cents, started_by)
    select i, sum(amount_cents), me() from time_entry where invoice_id = i returning * into p;
  return p; end $$;
create function payment_result(pay uuid, ref text, result text, cents int) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
declare p payment; begin   -- called only after the processor's signature is verified
  select * into p from payment where id = pay for update;
  if p.id is null or p.amount_cents <> cents then raise check_violation using message = 'payment does not match'; end if;
  if p.processor_ref is not null and p.processor_ref <> ref then raise check_violation using message = 'reference does not match'; end if;
  if p.status in ('succeeded','failed') then return; end if;   -- repeats are harmless
  update payment set status = result, processor_ref = ref where id = pay;
  update invoice set status = case result when 'succeeded' then 'paid' when 'processing' then 'processing' else 'due' end,
    paid_on = case when result = 'succeeded' then current_date end where id = p.invoice_id; end $$;
create function confirm_date(t uuid) returns void language plpgsql security definer set search_path = app, pg_temp as $$ begin
  update thread set date_status = 'confirmed' where id = t and date_status = 'requested' and staff_of(client_id);
  if not found then raise insufficient_privilege using message = 'not allowed'; end if; end $$;

create function create_invite(p uuid, code_hash text) returns void language plpgsql security definer set search_path = app, pg_temp as $$ begin
  insert into invite (token_hash, person_id) select code_hash, p where exists (select from person where id = p and login_subject is null)
    and exists (select from client_person where person_id = p and staff_of(client_id));
  if not found then raise insufficient_privilege using message = 'not allowed'; end if; end $$;
create function redeem_invite(code_hash text, subject text) returns uuid language plpgsql security definer set search_path = app, pg_temp as $$
declare p uuid; begin   -- works once, before it expires
  update invite set used_at = now() where token_hash = code_hash and used_at is null and expires_at > now() returning person_id into p;
  if p is null then raise insufficient_privilege using message = 'invite not valid'; end if;
  update person set login_subject = subject where id = p and login_subject is null;
  if not found then raise insufficient_privilege using message = 'invite not valid'; end if;
  return p; end $$;
create function person_for_login(subject text) returns uuid language sql stable security definer set search_path = app, pg_temp as
  $$ select id from person where login_subject = subject $$;

-- LOCKS AND HISTORY ----------------------------------------------------
create function lock_billed() returns trigger language plpgsql as $$ begin
  if old.invoice_id is not null then raise check_violation using message = 'invoiced time is locked'; end if;
  return case when tg_op = 'DELETE' then old else new end; end $$;
create trigger lock_billed before update or delete on time_entry for each row execute function lock_billed();
create function no_change() returns trigger language plpgsql as $$ begin
  raise check_violation using message = 'history cannot be changed'; end $$;
create trigger no_change before update or delete on audit_event for each row execute function no_change();
create trigger no_change before update or delete on message for each row execute function no_change();
create function audit_hash(prev text, at timestamptz, who uuid, act text, tbl text, rid text, d jsonb) returns text language sql stable as
  $$ select encode(sha256(convert_to(concat_ws('|', prev, extract(epoch from at)::text, coalesce(who::text,'-'), act, tbl, rid, d::text), 'UTF8')), 'hex') $$;
create function write_audit() returns trigger language plpgsql security definer set search_path = app, pg_temp as $$
declare r jsonb := to_jsonb(case when tg_op = 'DELETE' then old else new end); p text; t timestamptz; c uuid; rid text; begin
  perform pg_advisory_xact_lock(42);
  t := clock_timestamp();
  select hash into p from audit_event order by seq desc limit 1; p := coalesce(p, 'start');
  c := case when tg_table_name = 'client' then (r->>'id')::uuid else (r->>'client_id')::uuid end;
  if c is null and r ? 'invoice_id' then select client_id into c from invoice where id = (r->>'invoice_id')::uuid; end if;
  rid := coalesce(r->>'id', concat_ws('/', r->>'client_id', r->>'person_id', r->>'aircraft_id', r->>'permission'));
  insert into audit_event (at, person_id, action, table_name, row_id, client_id, detail, prev_hash, hash)
    values (t, me(), lower(tg_op), tg_table_name, rid, c, r, p, audit_hash(p, t, me(), lower(tg_op), tg_table_name, rid, r));
  return null; end $$;
do $$ declare t text; begin foreach t in array array['client','aircraft','client_person','person_aircraft','person_permission','agreement',
  'document','invoice','time_entry','payment','card_charge','saving','report','thread']
  loop execute format('create trigger audit after insert or update or delete on app.%I for each row execute function app.write_audit()', t); end loop; end $$;
create function check_history() returns table (broken_at bigint) language sql stable security definer set search_path = app, pg_temp as
  $$ select seq from (select *, coalesce(lag(hash) over (order by seq), 'start') want from audit_event) e
     where prev_hash <> want or hash <> audit_hash(prev_hash, at, person_id, action, table_name, row_id, detail) $$;

-- WHAT EACH ROLE MAY TOUCH ---------------------------------------------
revoke execute on all functions in schema app from public;
grant usage on schema app to portal_app, portal_system, portal_auth;
grant select on all tables in schema app to portal_app;
revoke select on invite from portal_app;
grant insert on request_key to portal_app;
grant insert on time_entry, saving, report, document, thread, message, agreement to portal_app;
grant update (worked_on, minutes, description), delete on time_entry to portal_app;
grant update (tail, status, status_note, next_due, source, updated_at) on aircraft to portal_app;
grant update (brand_name, brand_color) on org to portal_app;
grant execute on function me(), staff_of_org(uuid), staff_of(uuid), member_of(uuid), sees(uuid,uuid), can(uuid,uuid,permission),
  sees_thread(uuid), shares_client(uuid), create_client(uuid,text,text,text,text,text,int,int,text,text,text,text),
  add_person(uuid,text,text,text,uuid[],permission[]), set_access(uuid,uuid,uuid[],permission[],boolean), accept_agreement(uuid),
  send_invoice(uuid,uuid,date), request_charge(uuid,uuid,text,text,text,int,text), decide_charge(uuid,boolean),
  file_receipt(uuid,uuid), start_payment(uuid), confirm_date(uuid), create_invite(uuid,text) to portal_app;
grant execute on function redeem_invite(text,text), person_for_login(text) to portal_auth;
grant execute on function payment_result(uuid,text,text,int) to portal_system;
commit;
