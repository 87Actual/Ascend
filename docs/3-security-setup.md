# Security setup: the parts you configure

You own these five areas. Each has what to do, what to check, and why it matters. **Do not hand the passwords or keys to the coding tool.** Put them in your host's secret store yourself.

```mermaid
flowchart LR
    B["Browser"] -->|"signed-in session"| S["Server"]
    S -->|"portal_api<br/>one person at a time"| D[("Database<br/>row rules")]
    L["Login provider"] --> S
    P["Payment processor"] -->|"signed notice"| S
    S --> F["Private file storage"]
```

The database checks permission again even if the server has a bug. That is two locks, not one.

## 1. Database

**Do**
1. Create two PostgreSQL databases, version 16 or newer: one for testing, one for real use. Turn on encryption at rest, encrypted connections and daily backups. Allow connections from your server only.
2. As administrator, run `1-schema.sql` on both. Run `2-sample-data.sql` and `3-security-tests.sql` on the **test** one only.
3. Create three logins, each with a long random password you store as a secret:

```sql
create role portal_api     login password '...' in role portal_app;
create role portal_login   login password '...' in role portal_auth;
create role portal_webhook login password '...' in role portal_system;
```

4. Add the first company and manager on the real database, using the login provider's id for that person:

```sql
with o as (insert into app.org (name, brand_name) values ('Company', 'Company') returning id),
     p as (insert into app.person (name, email, login_subject) values ('Name', 'email', 'login-id') returning id)
insert into app.staff select o.id, p.id from o, p;
```

**Check:** the test file ends with `46 of 46 checks passed`, with no FAIL line.

**Why:** PostgreSQL's row rules [do not apply to administrators, and normally not to table owners](https://www.postgresql.org/docs/current/ddl-rowsecurity.html). If the app connects as either one, every rule is silently skipped. That is the most important mistake to avoid here.

*Some hosts limit what their administrator can do, so the setup file may stop with a permission error. If so, ask the coding tool to adapt the role commands only. Then run the security tests again.*

## 2. Sign-in

**Do:** choose an established login provider that supports passkeys. Do not let the coding tool write its own password system. Require a passkey for the manager and for anyone who can pay or approve. Ask for it again right before those actions and before access changes.

**Check:** sign in as the sample accountant and try the savings page's address directly. You should get "not found". Sign out and press Back. Nothing private should show.

**Why:** NIST requires services at its middle assurance level to [offer a sign-in option that resists phishing](https://pages.nist.gov/800-63-4/sp800-63b.html). A passkey only works on the real site, so a fake login page gets nothing.

## 3. Payments

**Do:** open the processor account in the manager's company name. Use its hosted checkout page. Keep the test keys and live keys apart. Give the server the signing secret for payment notices.

**Check in test mode:** pay an invoice and see it turn "paid". Send the same notice twice and see one payment. Change the amount in the notice and see it refused.

**Why:** sending the client to the processor's page keeps card numbers out of your system and [reduces the card-security checks on yours](https://pcisecuritystandards.org/faqs/1588). Your processor confirms which card-security form you need.

## 4. Files

**Do:** use private storage with no public access. Files open through links that expire within five minutes. Accept PDF, JPG and PNG only, up to 20 MB, and scan them for malware.

**Check:** copy a receipt link, wait six minutes, open it in a private window. It should fail.

## 5. Watching and recovering

**Do:** send alerts to yourself for repeated failed sign-ins, a changed payout account, a burst of "not found" responses from one person, and any access change. Once a day, run:

```sql
select * from app.check_history();
```

It should return nothing. A row means the permanent history was altered at that point.

**Limit:** this detects a changed entry. Someone with full administrator control could rewrite the whole chain, or remove the newest entries. To catch that, copy the latest `seq` and `hash` to a separate system each day.

**Check:** restore last night's backup into an empty database and open an invoice. A backup you have never restored is only a hope.

## Threats this design plans for

| Threat | First lock | Second lock |
|---|---|---|
| Fake invoice or changed bank details | Clients pay only inside the portal | Payout changes need the processor's own second check |
| One client reads another's data | Server checks access | Database row rules |
| Stolen sign-in | Passkeys | Fresh check before paying or approving |
| Manager approves for the client | No button | Database refuses |
| Edited hours or savings | Locked after invoicing | Permanent history |
| Malicious document aimed at AI | AI reads text as data only | AI has no power to approve, pay, send or publish |
| Bad code in an update | Reviewed changes and automatic tests | Signed releases, list of components, [NIST SP 800-218](https://csrc.nist.gov/projects/ssdf) practices |

For the review in step 10, use [OWASP ASVS 5.0](https://asvs.owasp.org/) as the checklist. It is a public standard for testing web application security. Level 2 is my recommended target.

## Data ownership

Put these in the customer contract: the client owns its records, can export all of them at any time in open formats, and its data does not train AI models without written permission.
