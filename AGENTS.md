# Instructions for the coding tool

You are building release 1 of an aircraft owner portal. The person directing you is an AI engineer who designs systems and does not read code line by line. Explain what you did in plain English, and prove it with something they can see.

## Sources of truth, in order

1. `api/openapi.yaml` for every call and field name
2. `database/1-schema.sql` for data and permission rules
3. `docs/1-product-spec.md` for behavior
4. `prototype/index.html` for look and wording

If two disagree, stop and ask. Do not choose silently.

## Defaults

- TypeScript in strict mode for screens and server, React for screens, PostgreSQL 16 or newer.
- One application, one repository. No microservices.
- Prefer few, well-maintained libraries. Name each new one and say why.
- The prototype is a reference for look and flow. Do not copy its code structure.

## Rules that are never broken

1. Never store, log, accept or display a card or bank number. Payment happens on the processor's own page.
2. Never compute permission in the browser alone. The server and database decide. Screens only hide what is already refused.
3. Every request runs in one database transaction that first sets `app.person_id` with `set_config('app.person_id', <id>, true)`. The `true` keeps it inside that transaction. Never set it for a whole connection.
4. The app connects as `portal_api`, never as an administrator or table owner.
5. Take amounts from the database, never from the browser.
6. Money is whole cents and time is whole minutes. No decimals for money anywhere.
7. Never weaken, skip or delete a security test or database rule to make something work. Stop and explain.
8. Never put secrets, keys or real customer data in code, prompts, logs or test files.
9. AI features may draft. They may not approve, pay, send, publish or change access.
10. Do not change `api/openapi.yaml` or `database/1-schema.sql` without asking. Say what would change and why.

## Working style

- Do one step from `docs/4-build-steps.md` at a time. Do not start the next.
- Write tests with the code. Run them. Show the real output, including failures.
- Finish each step with: what works now, how to see it, what is unfinished, and any assumption you made.
- Another person's record returns "not found", not "not allowed", so the app never confirms that it exists.
- All text on screen is plain English in sentence case. Every control works by keyboard and is at least 44px tall.
