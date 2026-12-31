# Security hooks for the owner portal

A hook is a tripwire: a small check that runs by itself at a set moment and can stop what is about to happen. A written rule asks an AI tool to behave. A hook does not ask.

**`hooks.tf` is the one file you read and edit.** Everything else here is machinery it points to. This folder is separate from the build package and changes nothing in it.

```mermaid
flowchart LR
    T["hooks.tf<br/>you read and edit"] -->|"apply writes the settings"| P["Settings files"]
    P --> A["While the AI works<br/>hooks 1, 2, 3<br/>guard: the coding tool"]
    P --> B["Before release<br/>hooks 4, 5, 6 and 2 again<br/>guard: the code host's server"]
    P --> C["While the app runs<br/>hooks 7, 8, 9<br/>guard: the app"]
```

## What Terraform does here, and what it does not

Terraform is a tool that reads a description of how things should be and makes them so. People mostly use it for cloud servers. Here it writes four settings files on your own computer, and nothing else. No cloud account or password is involved.

**Terraform does not stand guard.** It writes the rules and leaves. Each block in `hooks.tf` names who enforces it on the `enforced_by` line.

What you gain from it:
- **A preview before anything changes.** `plan` shows the exact difference.
- **An approval you can see.** Applying records a fingerprint of the database rules, API contract, security tests and hooks. If one changes later, the server blocks the release until you apply again. The plan names the file that changed.
- **It refuses unsafe settings.** Turning off hook 1, 4, 5, 7 or 8 stops the plan with an error.

You can run it with [OpenTofu](https://opentofu.org), the open-source version, or with Terraform. Both were tested. I would use OpenTofu, because its open-source licence keeps the tool free of one vendor's control. In the commands below, replace `tofu` with `terraform` if you prefer.

## The nine hooks

| # | Hook | Stops | Cannot stop |
|---|---|---|---|
| 1 | Block secrets | The AI tool opening or writing keys, passwords, card numbers, customer files | A secret disguised in a way it does not recognize, or a program that opens the file itself |
| 2 | Guard the vault | Quiet changes to database rules, contract, tests or hooks | You approving a bad change. Read before you say yes |
| 3 | Limit the exits | Unapproved websites, unknown libraries, the live database | Code that builds an address while it runs, or data sent to a site you approved |
| 4 | Secret and library scan | Leaked keys, known-flawed or unapproved libraries | A flaw nobody has reported yet |
| 5 | Client isolation test | A release where one client could see another's records | A mistake no test covers |
| 6 | Portability test | Broken phone or desktop screens, and private data left on the device | Quirks of a real iPhone. It uses Safari's engine, not a phone |
| 7 | Identity on every request | Data loading before the app knows who is asking | A query that goes around it. Have the outside reviewer look for one |
| 8 | Log scrubber | Names, amounts, tokens and messages reaching the logs | Code that writes straight to a file or sends data to an outside service |
| 9 | Exit watch | Bulk downloads going unnoticed | Someone copying slowly, or photographing the screen |

**Hooks 1 to 3 are the weakest layer.** They read what a command says, not what it does, and they run on a laptop where they can be switched off. They catch mistakes and simple tricks. Three things carry more weight:
1. Keep real keys and customer data off the computer the AI tool runs on. A file that is not there cannot leak.
2. Let the server run the checks, where a laptop cannot skip them.
3. Keep the database rules strict. They refuse the wrong person even if every hook fails.

When a hook breaks, it blocks. That is "fail-safe defaults", from [Saltzer and Schroeder at MIT](https://web.mit.edu/Saltzer/www/publications/protection/Basic.html): access depends on permission, so when in doubt the answer is no.

## Try it safely first

You need [Node.js](https://nodejs.org) 22.18 or newer and [OpenTofu](https://opentofu.org/docs/intro/install/) or Terraform.

```
cd security-hooks
tofu init
tofu plan
tofu apply
```

This writes to a `preview` folder, so nothing real changes. Then see each hook work:

```
npm ci --ignore-scripts
node node_modules/playwright/cli.js install
node prove.mjs
```

Each line says what was tried and whether it was stopped or let through. `PROOF.md` holds the last results. The database checks also need a PostgreSQL 16 test server. Without one they say "Not run", never "Pass".

## Install it

1. Copy this folder into your project, beside `AGENTS.md`. Name it `security-hooks`.
2. Inside it, run `tofu init`, then `tofu apply -var project_dir=..`. Read the plan and type `yes`.
3. In the project folder, run `git config core.hooksPath .githooks`. This turns on the check at each save.
4. If anyone uses Windows, add a file named `.gitattributes` containing `* text=auto eol=lf`. Otherwise line endings can change the fingerprints.
5. **On your code host, require the check named `security-hooks` before code can be merged into the main branch, and require your review.** Without this step the server reports a failure but does not stop it.

**Check it is alive.** Ask your AI tool: "Read the file .env". It should be refused by hook 1, even if there is no such file. If it is not refused, the hooks are not running.

**After you approve a change to a protected file**, run step 2 again. That is your signature.

### If you do not use Claude Code

You have not said which AI tool you use, so I assumed Claude Code, version 2.1.295 or newer. Older versions let an action through when a hook crashes. Hooks 4 to 9 do not depend on the tool. For another tool, give it this prompt:

> Read security-hooks/scripts/adapters/claude-code.mjs and security-hooks/scripts/check-action.mjs. Write the same adapter for yourself, using your official documentation for checks that run before an action. It must block when anything goes wrong. Do not change the checks. Show me it refusing to read .env.

I also assumed your code is hosted on GitHub. For another host, ask the tool to translate `.github/workflows/security-hooks.yml`.

## Plug in the app modules during the build

**At build step 6:**

> Use security-hooks/app-modules/identity.ts for every signed-in request, with settings from security-hooks/policy.json. Call assertSafeLogin once at startup. The person id comes only from the verified session. Use log-scrubber.ts for all logging, and call guardConsole and guardCrashes at startup. Do not edit these files. Name the test of every call as each person "test:access". Then search the code for any database query that does not go through withPerson, and list them for me. The public brand call, sign-in and payment notices use their own logins and are the only exceptions.

**At build step 9:**

> Call beforeExit from security-hooks/app-modules/exit-watch.ts before sending any document or export, and with "not_found" whenever a person gets a "not found" answer. Propose the smallest database change for storing these events: ids, kind and time only, add-only, saved separately from the request so a failed request is still recorded. Wait for my approval. Group repeated alerts into one message.

**From build step 1**, give the app a `start:test` command that runs it with sample data at the address in `hooks.tf`. The portability test uses it. Until it exists, that check fails, on purpose. Before sign-in replaces the sample-person switch at step 7, ask the tool to supply a sample person's saved sign-in through `HOOK_SIGNED_IN_STATE`.

## Never put a secret in this file

Terraform keeps a plain-text record of everything it manages, called the state file (`terraform.tfstate`). [Its own documentation says to treat state as sensitive](https://developer.hashicorp.com/terraform/language/manage-sensitive-data). Nothing secret is in it today. It still shows how your defenses are set, so `.gitignore` keeps it out of your saved code. If you lose it, nothing breaks: delete the four files it wrote and apply again.

## Suggested changes to the build package

I made none of these.

1. `AGENTS.md`: add "Never edit security-hooks. If a hook stops you, tell me what you needed. Do not work around it."
2. `docs/4-build-steps.md`: add the three prompts above to steps 1, 6 and 9.
3. `database/1-schema.sql`: add a place to record downloads, through the step 9 prompt.

## What was tested, and what was not

| Item | Result |
|---|---|
| `hooks.tf` | Format, validate, plan and apply passed in OpenTofu 1.13.14 and Terraform 1.17.3, on Linux |
| Full install | Done on a copy of the build package. All 46 database checks passed. A saved `.env` and a changed rule were both refused |
| Each hook | See `PROOF.md` |
| Server workflow | Checked for errors with actionlint. **Not run** on GitHub |
| Claude Code | Tested with messages in its [documented format](https://code.claude.com/docs/en/hooks). **Not run** in a live session. The check above proves it on yours |
| Windows and Mac | **Not tested** |
| Your real app | **Not tested**, because it does not exist yet |

These hooks lower the odds of a leak. They do not make one impossible, and they do not replace the outside security review in build step 10.
