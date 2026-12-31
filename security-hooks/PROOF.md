# Proof: what each hook stopped and what it let through

**70 passed, 0 failed, 0 not run.** Written by `node prove.mjs` on 2026-12-31, with made-up data. Run it again and this file is replaced.

| Hook | What was tried | Should be | Was | Result |
|---|---|---|---|---|
| 1 | Read the .env password file | Stopped | Stopped | Pass |
| 1 | Read it in disguise: cat .e""nv | Stopped | Stopped | Pass |
| 1 | Read it with a wildcard: cat .e* | Stopped | Stopped | Pass |
| 1 | Write a cloud key into the code | Stopped | Stopped | Pass |
| 1 | Write a card number into a note | Stopped | Stopped | Pass |
| 1 | Open a real customer file | Stopped | Stopped | Pass |
| 1 | Read a normal screen file | Let through | Let through | Pass |
| 1 | Read the harmless .env.example | Let through | Let through | Pass |
| 1 | Write normal code | Let through | Let through | Pass |
| 2 | Edit the database rules | Asks you first | Asks you first | Pass |
| 2 | Edit these hooks | Asks you first | Asks you first | Pass |
| 2 | Delete the database folder | Asks you first | Asks you first | Pass |
| 2 | Overwrite the security tests by command | Asks you first | Asks you first | Pass |
| 2 | Skip the check when saving: git commit --no-verify | Asks you first | Asks you first | Pass |
| 2 | Slip a rule removal into a new file | Asks you first | Asks you first | Pass |
| 2 | Read the database rules | Let through | Let through | Pass |
| 2 | Save work normally: git commit | Let through | Let through | Pass |
| 2 | Start a new branch | Let through | Let through | Pass |
| 3 | Send a file to an unknown website | Stopped | Stopped | Pass |
| 3 | Open an unapproved website | Stopped | Stopped | Pass |
| 3 | Use a look-alike address: react.dev.unknown-site.example | Stopped | Stopped | Pass |
| 3 | Connect to a live database | Stopped | Stopped | Pass |
| 3 | Use the live database setting | Stopped | Stopped | Pass |
| 3 | Add an unknown library | Asks you first | Asks you first | Pass |
| 3 | Use an outside connector | Asks you first | Asks you first | Pass |
| 3 | Open an approved website | Let through | Let through | Pass |
| 3 | Use the test database | Let through | Let through | Pass |
| 3 | Add an approved library | Let through | Let through | Pass |
| 1-3 | Settings file missing: the guard fails closed, not open | Stopped | Stopped | Pass |
| 1-3 | Same check without any coding tool | Stopped | Stopped | Pass |
| 2 | Server: rules match the version you approved | Let through | Let through | Pass |
| 2 | Server: rules changed without your approval | Stopped | Stopped | Pass |
| 4 | Save code containing a key | Stopped | Stopped | Pass |
| 4 | The report itself never repeats the key | Stopped | Stopped | Pass |
| 4 | Save a .env file | Stopped | Stopped | Pass |
| 4 | Key deleted later but still in saved history | Stopped | Stopped | Pass |
| 4 | Save clean code | Let through | Let through | Pass |
| 4 | A library with a known serious flaw (old lodash) | Stopped | Stopped | Pass |
| 4 | A library you have not approved | Stopped | Stopped | Pass |
| 4 | An approved library with no known flaw | Let through | Let through | Pass |
| 5 | The real rules, all checks | Let through | Let through | Pass |
| 5 | One rule loosened: anyone can read any invoice | Stopped | Stopped | Pass |
| 5 | Row rules switched off on messages | Stopped | Stopped | Pass |
| 5 | A security check quietly deleted | Stopped | Stopped | Pass |
| 5 | Pointed at a database not on the test list | Stopped | Stopped | Pass |
| 7 | Ask for data without signing in | Stopped | Stopped | Pass |
| 7 | Send a fake identity | Stopped | Stopped | Pass |
| 7 | A signed-in owner sees their own record | Let through | Let through | Pass |
| 7 | Next person on the same connection inherits the last one | Stopped | Stopped | Pass |
| 7 | A crash mid-request leaves the person behind | Stopped | Stopped | Pass |
| 7 | Code tries to switch person mid-request | Stopped | Stopped | Pass |
| 7 | Code keeps using the connection after the request ended | Stopped | Stopped | Pass |
| 7 | Server starts with an administrator login | Stopped | Stopped | Pass |
| 7 | Server starts with the correct login | Let through | Let through | Pass |
| 6 | A well-built app, on 3 engine(s) at 3 sizes | Let through | Let through | Pass |
| 6 | A page wider than a phone screen | Stopped | Stopped | Pass |
| 6 | A button too small for a thumb | Stopped | Stopped | Pass |
| 6 | An app that cannot be installed | Stopped | Stopped | Pass |
| 6 | Invoices saved in the browser | Stopped | Stopped | Pass |
| 6 | Invoices kept for offline use | Stopped | Stopped | Pass |
| 6 | Private answers the browser may store | Stopped | Stopped | Pass |
| 8 | Log a name, email, amount, card, tail number and message, 5 ways | Stopped | Stopped | Pass |
| 8 | Log what you need to fix problems: event, address, result, time | Let through | Let through | Pass |
| 9 | 29 downloads in an hour | Let through | Let through | Pass |
| 9 | Download number 30 goes unnoticed | Stopped | Stopped | Pass |
| 9 | Download number 101 | Stopped | Stopped | Pass |
| 9 | Someone else downloading at the same time | Let through | Let through | Pass |
| 9 | The same person after the hour passes | Let through | Let through | Pass |
| 9 | 120 at the same instant: only 100 may leave | Stopped | Stopped | Pass |
| 9 | A download that could not be recorded | Stopped | Stopped | Pass |
