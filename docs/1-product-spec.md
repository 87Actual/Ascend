# Release 1 product specification

**Goal:** an aircraft owner can answer four questions in under a minute on a phone: Is my aircraft fine? What do I owe? What did my manager save me? Does anyone need me?

"Manager" is the company looking after the aircraft. "Owner" is the client.

## People

| Person | Device | Comes to |
|---|---|---|
| Owner | Phone | Check, approve, pay, ask |
| Co-owner | Phone | See their own aircraft only |
| Accounting team | Desk | Pay, code and file |
| Manager | Phone and desk | Log time, bill, record charges, onboard, set access |

## Screens

| Screen | Who | Must show | Actions |
|---|---|---|---|
| Home | Owner, co-owner | Aircraft status, anything awaiting approval, amount due, proven savings, latest report, messages | Switch aircraft, approve, open each area |
| Money: invoices | "See invoices" | Number, aircraft, dates, status, amount | View, pay |
| Invoice | "See invoices" | Each line's date, work, hours, rate and amount | Pay, question a line |
| Money: already on your card | "See invoices" | Vendor, item, amount, how it was approved, receipt | Open receipt, approve |
| Money: month-end package | "See invoices" | Every invoice and charge for the month, with category and document | Export a spreadsheet file, copy rows |
| Savings | "See savings" | Proven total, fees, difference, each line's comparison and proof, estimates apart | Open proof |
| Reports | "See reports" | Plain-English summary, completed work, coming up, source file | Ask about it |
| Messages | Everyone, by topic | Conversations with what each is about | Reply, request a date |
| Today | Manager | Unpaid total, timer, open hours, open charges | Start timer, send invoice, record charge, add receipt |
| Clients and client record | Manager | People and access, all activity, aircraft, agreement | Change access, view as a person |
| Add a client | Manager | Five steps: client, aircraft, people, agreement, review | Create record and send invites |
| Brand | Manager | Name, color, logo | Apply |

"View as" in the prototype is a demo switch. In the real product, only the manager has it, it is read-only, and each use is recorded.

## Rules

### Hours and invoices
1. The manager's hours are the only thing on an invoice. They include time spent ordering parts and arranging service.
2. Hours lock when invoiced. A correction is a new credit entry, never an edit. *Credits are not in the release 1 contract; credits and voiding must both be added before the pilot. See "Known gaps" in `5-open-questions.md`.*
3. No invoice can be sent until the client has accepted the rate.
4. "Question this line" starts a conversation attached to the invoice.

### Payment
5. The pay button opens the payment processor's own page.
6. An invoice becomes "paid" only when the processor confirms it, never because the browser says so.
7. A bank transfer shows "processing" until it clears.
8. Money goes to the manager's account. The platform never holds it.

### Card charges
9. Inside the agreed limit, a charge is approved by the agreement. Above it, someone with approval rights must say yes first.
10. The manager can never approve on the client's behalf.
11. A charge is "paid by card" only once a receipt is attached.
12. Card charges never appear on an invoice or in the amount due.

### Savings
13. A proven saving needs a comparison price, its source, the amount paid and a document.
14. Estimates are shown separately and never added to the total.
15. Fees are always shown beside savings, even when the difference is negative.

### Reports
16. Reports are copies for the client. The official maintenance records stay where they are kept today.
17. The portal never says an aircraft is airworthy or safe to fly. It says what the manager reported, and when.

### Messages
18. Every conversation is about an invoice, charge, report, date or aircraft.
19. Email or text alerts say only that something is waiting. Details stay behind sign-in.

## Where today's tools fit

| Data | Lives today in | Release 1 | Later |
|---|---|---|---|
| Flight hours, trips | Jet Insight | Typed in by the manager | Through the OS, if access is available |
| Maintenance due items | CMP | Report uploaded by the manager | Through the OS, if access is available |

Neither has been connected or tested. The `source` field on each aircraft records where its status came from.

## Not in release 1

Mechanic sign-off, due-list tracking, parts stock, FBO tools, flight scheduling, native phone apps, and a direct link to accounting software.

## Release 1 is finished when

- [ ] A new client can be onboarded, invited and signed in, in under 10 minutes
- [ ] An owner can approve a charge and pay an invoice on a phone without help
- [ ] An accountant can export a month and match every line to a document
- [ ] One full billing month matches today's process to the cent
- [ ] Each person sees only what their access allows, checked by the tests in step 6
- [ ] Every screen works at 360px wide, by keyboard, and in light and dark
