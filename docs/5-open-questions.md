# Assumptions and open questions

None of these stops steps 1 to 6.

| Assumption | If it is wrong | Settle before |
|---|---|---|
| Vendors charge the client's card, and the manager never keeps the number | Card charges move to the processor too. Never solve this by storing numbers | Step 8 |
| The comparison price is a written quote or list price from the same period | The savings page wording and required proof change | Pilot |
| The manager's hours are the only item invoiced | The invoice needs new line types | Step 6 |
| Invoices are in US dollars with no sales tax | The contract and database need tax or currency fields. Ask an accountant | Step 8 |
| Brand is neutral until a logo and color are supplied | Change `design/tokens.json` only | Pilot |
| Jet Insight and CMP data is typed in or uploaded at first | A connection depends on what access each vendor allows | After release 1 |
| Payment terms are set per invoice | Add default terms to the agreement | Step 4 |

## Questions for the manager

1. How are hours recorded and invoiced today, and in what software?
2. Who enters a client's card at a vendor, and where is the number kept?
3. Is there one past saving, with paperwork, to use as a real test?
4. What do clients' accounting teams ask for most often?
5. Which name appears on the CMP login screen?

## Decisions for you

1. Which login provider, payment processor and host?
2. Who does the outside security review in step 10?
3. Who owns the software and the process knowledge in it? Get this in writing before the pilot.
4. How long are records kept after a client leaves? Ask a lawyer or accountant, then set it.

## Known gaps in this version

Add credits and voiding before the pilot, so a billing mistake can be corrected.

- **Credits:** there is no credit or partial-refund record yet.
- **Voiding an invoice:** the status exists, but no action does it. Add one with the client's agreement recorded.
- **Unread messages:** the contract does not track who has read what.
- **Paging:** lists return up to 200 items. Add paging before a client passes that.
- **AI drafting:** described in the rules, but no call for it is defined.
