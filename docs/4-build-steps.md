# Build steps

Do them in order. Paste the prompt, wait, then run the check yourself. **If a check fails, do not continue.** Paste what you saw and say: "This check failed. Find the cause before changing anything, and explain it in plain English."

Save a version of the project after every step that passes.

| Step | You get | Who leads |
|---|---|---|
| 1 | A running empty app | Coding tool |
| 2 | Owner screens with sample data | Coding tool |
| 3 | Accounting screens | Coding tool |
| 4 | Manager screens and onboarding | Coding tool |
| 5 | The database | **You** |
| 6 | Real data behind the screens | Coding tool |
| 7 | Sign-in and invites | **You**, then coding tool |
| 8 | Payments | **You**, then coding tool |
| 9 | Files, alerts and export | **You**, then coding tool |
| 10 | Security review and restore drill | **You**, with an outside reviewer |
| 11 | One-month pilot | **You** |

Steps 1 to 4 need no database, so you can shape the experience first.

## Step 1. Set up

> Read AGENTS.md, README.md and every file in docs/. Then summarize the product, the rules you must never break, and anything unclear or contradictory. Do not write code until I answer. After that, create the app with the defaults in AGENTS.md. Generate the API types from api/openapi.yaml. Build a sample-data version of the API that answers from api/sample-data.json, applies the same access rules, and keeps changes in memory. Add a banner that says "Sample data". Show me one page with the brand name and color from design/tokens.json, and set up automatic tests.

**Check:** the page opens. Change the color in `design/tokens.json`, reload, and the page changes.

## Step 2. Owner screens

> Build the owner's screens from docs/1-product-spec.md: Home, Money, Invoice, Savings, Reports and Messages. Match the look, wording and flow of prototype/index.html. Build for a 390px phone first, then desktop. Read everything through the API, never directly from the file. Include loading, empty and error states for every screen. Add a development-only switch between the sample people. Test each flow at 360px and 1200px, and with the keyboard only. Show me screenshots.

**Check, as Dana on your phone:** amount due is $2,100. Savings are $26,550, fees $14,630, difference $11,920. Approve the tire charge, and it leaves Home but does not change the amount due.

**Why this check:** if approving a charge changes the amount due, the two money streams have mixed.

## Step 3. Accounting screens

> Build the accounting view and month-end package. Accounting works at a desk, so optimize for 1200px and keep it usable on a phone. Add a CSV download with date, item, aircraft, category, status and amount. Protect the CSV against spreadsheet formula injection: text starting with =, +, - or @ must not run as a formula. Show me that test.

**Check, as Priya:** December shows $2,100 in invoices and $2,790 already paid by card. There is no Savings or Reports tab. The CSV opens and adds up to $4,890.

## Step 4. Manager screens and onboarding

> Build the manager's screens: Today, Clients, client record, Add a client, Messages and Brand. The timer must survive closing the page. Onboarding saves everything together or nothing. Show who can see and do what on the People and access tab, and apply changes at once.

**Check:** add a client with an accountant. Turn off "Pay invoices" for Priya, switch to Priya, and the pay button is gone. As the manager, there is no way to approve a client's charge.

## Step 5. The database (you)

Follow section 1 of `docs/3-security-setup.md`. To understand it first:

> Explain database/1-schema.sql to me in plain English, one section at a time. For each rule, tell me what an attacker could do if it were missing. Do not change the file.

**Check:** `46 of 46 checks passed` on the test database.

## Step 6. Real data behind the screens

> Build the server for every call in api/openapi.yaml, using the test database. Follow rules 2 to 6 in AGENTS.md exactly. Connect as portal_api. Use the database functions for actions that have one. Check every input against the contract. Honor Idempotency-Key using app.request_key. Then switch the screens from the sample-data API to this server without changing the screens. Write an automatic test for every call as each of: signed out, Dana, Marcus, Priya, the manager, and the second company's owner and manager. Show me the results as a table of calls by person.

**Check:** repeat the checks for steps 2 to 4. In the results table, the second company's column must show "not found" for every item belonging to the first.

**Then ask:** "Show me the exact place where app.person_id is set, and prove it cannot carry over from one person's request to the next."

**Why:** servers reuse database connections. If one person's identity stays on a connection, the next person sees their data.

## Step 7. Sign-in and invites (you, then the tool)

Do section 2 of the security guide first, then:

> Connect sign-in using the provider I set up. Use the portal_login database role only to turn a verified login into a person and to redeem invites. Store the session in a cookie that scripts cannot read, sent only over HTTPS. End it after 30 minutes idle and 12 hours at most. Protect every change against cross-site requests. Create invite codes with at least 128 bits of randomness, store only the SHA-256 fingerprint, and send the code by email. Require a fresh passkey check before paying, approving or changing access. Remove the development-only person switch from real builds, and prove it is gone.

**Check:** use an invite twice. The second time fails. Turn a person off while they are signed in, and their next click fails.

## Step 8. Payments (you, then the tool)

Do section 3 of the security guide first, in **test mode**, then:

> Connect the payment processor using its hosted checkout page. The amount comes from app.start_payment. Verify the signature on every notice before reading it, then call app.payment_result as portal_webhook. Never mark an invoice paid from the browser's return page. Test: success, failure, a slow bank transfer, a repeated notice, a wrong amount and a forged signature.

**Check:** the three payment checks in the security guide.

**Then close the billing-correction gap:**

> Credits and voiding an invoice are not in the contract or database yet. Propose the smallest change to api/openapi.yaml and database/1-schema.sql that adds both, with the client's agreement recorded and nothing ever edited or deleted. Include new security tests. Wait for my approval before changing either file.

**Check:** credit part of an unpaid sample invoice. The amount due drops, and the original invoice is still visible and unchanged.

## Step 9. Files, alerts and export (you, then the tool)

Do section 4 of the security guide first, then:

> Add document upload and expiring links, checking file type by content and not only by name. Add email alerts that say something is waiting, without amounts, tail numbers or message text. Build the full client export as a ZIP with JSON, CSV and all documents, and a file listing the contents.

**Check:** export the sample client. Every invoice, message and document is there. The alert email gives away nothing private.

## Step 10. Security review (you, with an outside reviewer)

> Act as a hostile tester against the test system only. Try to read or change another client's data, pay the wrong amount, approve without permission, reuse an invite, and slip instructions into an uploaded document. List what you tried, what happened, and the evidence. Then list every library, its version, and any known vulnerability. Fix nothing yet.

An AI tool checking its own work is useful, but it is not independent. Before real client data goes in, have a qualified person test it.

**Check:** no open high-risk findings, and section 5 of the security guide is done, including the restore drill.

## Step 11. Pilot

One client, one full billing month, alongside today's process.

**Check:** every box in "Release 1 is finished when" in the product specification.

## Later: connect the OS

> Read api/openapi.yaml. The OS now answers some of these calls. Move one group at a time, starting with aircraft status, behind a switch that can be turned back. Compare old and new answers side by side for a week before relying on the new one. The OS must pass the same access tests as step 6.

The OS needs its own way to prove who it is and which person it is acting for. Design that when the OS's shape is known.
