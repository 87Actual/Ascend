# The client record and who sees what

## One record, with people and aircraft linked to it

```mermaid
flowchart TD
    C["Client record"] --> P["People<br/>each with their own access"]
    C --> A["Aircraft<br/>one or more"]
    C --> G["Agreement<br/>rate and card limit"]
    A --> X["Everything that happens:<br/>hours, invoices, card charges,<br/>savings, reports, messages"]
```

**Why not one contact?** One client can own two jets, one jet can have two owners, and an accountant is a different person from the owner. If everything hung on a single contact, giving the accountant access would give them everything.

- **Serial number is the anchor for an aircraft**, because tail numbers can change.
- **Every item carries both a client and an aircraft.** The database refuses an item whose aircraft does not belong to that client.
- **Two owners of one aircraft** can be two people under one client, or two clients linked to the same aircraft. Use two clients when they are billed separately.

## Access has two parts

A person needs both: the **aircraft**, and the **permission**.

| Permission | Owner | Co-owner | Accounting | Assistant | What it opens |
|---|---|---|---|---|---|
| See invoices | Yes | Yes | Yes | No | Invoices, card charges, receipts, billing messages |
| Pay | Yes | No | Yes | No | The pay button. Needs "see invoices" |
| Approve charges | Yes | No | No | No | Say yes or no above the limit |
| See savings | Yes | Yes | No | No | Savings and proof |
| See reports | Yes | Yes | No | Yes | Maintenance reports |
| Messages | Yes | Yes | No | Yes | Scheduling and aircraft conversations |

These are starting settings. The manager can change them for any person.

**Two limits on the manager, on purpose:** the manager cannot approve a charge or pay an invoice for a client. That keeps the client's "yes" meaningful.

## Onboarding

1. The manager completes five steps. Everything is saved together or not at all.
2. Each person gets an invite that works once and expires after 72 hours.
3. The owner signs in, sets up a passkey, and accepts the rate and card limit.
4. Only then can an invoice be sent, and only then does the card limit apply.

Switching a person off removes all their access at their next request.

## Tables

`database/1-schema.sql` is the source of truth. In short:

| Group | Tables |
|---|---|
| Who | `org`, `person`, `staff`, `client`, `client_person`, `person_aircraft`, `person_permission`, `invite` |
| Aircraft and terms | `aircraft`, `client_aircraft`, `agreement` |
| Money | `time_entry`, `invoice`, `payment`, `card_charge`, `saving` |
| Information | `document`, `report`, `thread`, `message` |
| Safety | `audit_event` (permanent history), `request_key` (stops double actions) |

There is no table or field for a card number. Text fields for messages and time notes also refuse anything that looks like one. A long serial number of 13 or more digits would be refused there too.
