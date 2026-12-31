# Aircraft owner portal: build package

Everything needed to build release 1 of a portal where an aircraft owner sees what they owe, how the aircraft is doing, and what their manager saved them.

**Start here:**

1. Open `prototype/index.html` in a browser. Use "View as" at the top to switch people. This is what you are building.
2. Read `docs/4-build-steps.md`. It has 11 steps. Each has a prompt to paste into your coding tool and a check you can see pass.
3. Put this whole folder in the root of a new project, so the coding tool can read `AGENTS.md`.

## What is in the folder

| File | What it is | Think of it as |
|---|---|---|
| `AGENTS.md` | Standing rules for the coding tool | The team's playbook |
| `prototype/` | Clickable prototype, made-up data | The model home |
| `docs/1-product-spec.md` | Screens, flows and rules | The floor plan |
| `docs/2-data-and-permissions.md` | The client record and who sees what | The keys and locks |
| `docs/3-security-setup.md` | The parts you configure yourself | The alarm system |
| `docs/4-build-steps.md` | Prompts and checks, in order | The construction schedule |
| `docs/5-open-questions.md` | Assumptions, and what changes if they are wrong | The punch list |
| `api/openapi.yaml` | The contract between screens and back end | The wall outlet |
| `api/sample-data.json` | Sample answers that fit the contract | A test battery |
| `database/` | Database setup, sample data and security tests | The foundation, with an inspection |
| `design/tokens.json` | Colors, type and spacing, with a swappable brand | The paint card |
| `screenshots/` | Key screens | Photos of the model home |

## How it fits together

```mermaid
flowchart TD
    U["Owner, accounting team, manager"] --> S["Portal screens"]
    S --> A["Portal API<br/>api/openapi.yaml"]
    A --> D["Release 1:<br/>portal database"]
    A -.-> O["Later:<br/>your back-end OS"]
    A --> P["Payment processor's own page"]
```

The screens only ever talk to the API. When your OS exists, it answers the same calls, and the screens do not change.

## What was tested, and what was not

| Item | Result |
|---|---|
| Prototype | Every main flow clicked through by script at phone and desktop sizes, with no errors |
| Database | Set up from empty on PostgreSQL 16. All 46 security checks passed. Backup and restore worked |
| API contract | Valid OpenAPI 3.1. All sample records match it |
| **Not tested** | The finished app, because it does not exist yet. Also real sign-in, payments, email and file storage |

The security checks prove the database rules. They do not replace the outside security review in step 10.
