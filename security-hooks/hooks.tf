# =============================================================================
#  SECURITY HOOKS: the one file you read and edit
# =============================================================================
#
#  A hook is a tripwire: a small check that runs by itself at a set moment and
#  can stop what is about to happen.
#
#     While the AI works  ->  Before code is released  ->  While the app runs
#       hooks 1, 2, 3            hooks 4, 5, 6               hooks 7, 8, 9
#
#  WHAT APPLYING THIS FILE DOES
#    It writes four settings files on this computer. That is all. It has no
#    cloud account, no password and no network service to change.
#
#  WHAT APPLYING THIS FILE DOES NOT DO
#    It does not stand guard. Terraform writes the rules and leaves. The guards
#    are the coding tool, git, your code host's server and the app itself.
#    Each block below names its own guard on the "enforced_by" line.
#
#  HOW TO READ A BLOCK
#    guards        what it protects
#    runs_when     the moment it fires
#    enforced_by   who actually stops the action
#    on_violation  "block" = refuse    "ask" = wait for your yes    "alert" = let it through and tell you
#    settings      the parts you can change
#
#  NEVER PUT A PASSWORD, KEY OR CLIENT DETAIL IN THIS FILE.
#    Terraform keeps a plain-text copy of everything here in its state file.
# =============================================================================

locals {
  hooks = {

    # ------------------------------------------------------------------------
    #  LAYER 1: WHILE THE AI CODING TOOL WORKS
    #  Fast, but these run on your laptop and can be switched off there.
    # ------------------------------------------------------------------------

    block_secrets = {
      number       = 1
      guards       = "Passwords, keys, card numbers and real customer files"
      runs_when    = "Before the AI tool reads, writes, searches or runs a command"
      enforced_by  = "The AI coding tool"
      enabled      = true
      on_violation = "block"
      settings = {
        # Files the AI tool may never open or write. * matches anything.
        secret_files = [
          ".env", ".env.*", "*.pem", "*.key", "*.p12", "*.pfx", "id_rsa*", "id_ed25519*",
          ".pgpass", ".netrc", "credentials.json", "*.tfstate", "*.tfstate.*", "*.tfvars",
          "*.dump", "customer-data/**", "customer-exports/**",
        ]
        # Harmless look-alikes that stay open.
        allowed_files = [".env.example"]
      }
    }

    guard_the_vault = {
      number       = 2
      guards       = "The database rules, the API contract, the security tests and these hooks"
      runs_when    = "Before the AI tool changes them, and again on the server"
      enforced_by  = "The AI coding tool, then the code host's server"
      enabled      = true
      on_violation = "ask"
      settings = {
        # Changing any of these needs your yes. The server also compares the
        # fingerprinted files with the version you last approved by applying this file.
        vault_files   = ["api/openapi.yaml", "database/1-schema.sql", "database/3-security-tests.sql", "AGENTS.md"]
        vault_folders = [local.hooks_folder, ".agents", ".claude", ".githooks", ".github"]
        # Database commands that loosen protection, wherever they appear.
        weakening_commands = ["disable row level security", "no force row level security", "drop policy", "alter policy", "bypassrls", "superuser", "disable trigger", "to public", "using (true)"]
      }
    }

    limit_the_exits = {
      number       = 3
      guards       = "Unapproved websites, new libraries and the live database"
      runs_when    = "Before the AI tool opens a website or runs a command"
      enforced_by  = "The AI coding tool"
      enabled      = true
      on_violation = "block"
      settings = {
        approved_websites = [
          "registry.npmjs.org", "crates.io", "index.crates.io", "static.crates.io", "docs.rs",
          "www.postgresql.org", "developer.mozilla.org", "react.dev", "d3js.org",
          "www.typescriptlang.org", "nodejs.org", "playwright.dev", "owasp.org", "cheatsheetseries.owasp.org",
        ]
        # Hook 4 also checks these lists on the server. Add a library or crate here to approve it.
        approved_libraries = [
          "react", "react-dom", "pg", "typescript", "playwright", "@playwright/test",
          "esbuild", "openapi-typescript",
          "d3-selection", "d3-transition", "d3-ease",
          "@types/node", "@types/react", "@types/react-dom", "@types/pg",
          "@types/d3-selection", "@types/d3-transition", "@types/d3-ease",
        ]
        approved_crates = [
          "ascend-security-hooks", "axum", "http-body-util", "jiff", "jiff-sqlx",
          "serde", "serde_json", "sqlx", "tokio", "tower", "tower-http", "uuid",
        ]
        # Outside connectors the AI tool may use. Empty means it asks every time.
        approved_connectors = []
        # Database addresses that are safe to touch. Every other address counts as live.
        test_database_hosts = ["localhost", "127.0.0.1", "::1"]
      }
    }

    # ------------------------------------------------------------------------
    #  LAYER 2: BEFORE CODE IS SAVED OR RELEASED
    #  The server run is the one that counts. Nobody can skip it from a laptop.
    # ------------------------------------------------------------------------

    secret_and_library_scan = {
      number       = 4
      guards       = "Leaked keys, known-flawed libraries and unapproved libraries"
      runs_when    = "At every commit on the laptop, and at every push on the server"
      enforced_by  = "Git, then the code host's server"
      enabled      = true
      on_violation = "block"
      settings = {
        # Lowest severity that stops a release: "low", "moderate", "high" or "critical".
        block_flaws_at = "high"
        # A false alarm prints an 8-character code. Put the code here to accept it.
        accepted_findings = []
      }
    }

    client_isolation_test = {
      number       = 5
      guards       = "One client ever seeing another client's records"
      runs_when    = "At every push on the server, against a throwaway database"
      enforced_by  = "The code host's server"
      enabled      = true
      on_violation = "block"
      settings = {
        # Fewer checks than this means some were removed. Raise it as tests are added.
        minimum_checks = 46
      }
    }

    portability_test = {
      number       = 6
      guards       = "The app working on phones and desktops, with nothing private left on the device"
      runs_when    = "At every push on the server, once the app exists"
      enforced_by  = "The code host's server"
      enabled      = true
      on_violation = "block"
      settings = {
        engines = ["chromium", "firefox", "webkit"] # Chrome and Edge, Firefox, Safari
        screens = [
          { name = "small phone", width = 360, height = 740 },
          { name = "phone", width = 390, height = 844 },
          { name = "desktop", width = 1200, height = 800 },
        ]
        smallest_button_px = 44
        # How the server starts the app with made-up data, and where it answers.
        start_command = "npm run start:test"
        address       = "http://127.0.0.1:3000"
        # Each flow opens a page, then presses these buttons or links by their label.
        # Match these to the real screens as they are built.
        flows = [
          { name = "Home", open = "/", press = [] },
          { name = "See invoices", open = "/", press = ["Money"] },
          { name = "See savings", open = "/", press = ["Savings"] },
          { name = "See reports", open = "/", press = ["Reports"] },
          { name = "See messages", open = "/", press = ["Messages"] },
        ]
        # Addresses that carry private data. The device may never keep a copy.
        private_addresses = ["/api/", "/documents/"]
      }
    }

    # ------------------------------------------------------------------------
    #  LAYER 3: WHILE THE APP RUNS
    #  Modules the coding tool plugs in during the build.
    # ------------------------------------------------------------------------

    identity_on_every_request = {
      number       = 7
      guards       = "Data loading before the app knows who is asking"
      runs_when    = "At the start of every request that needs sign-in"
      enforced_by  = "The app, with the database behind it"
      enabled      = true
      on_violation = "block"
      settings = {
        # Longest a single request may hold the database.
        max_seconds = 10
      }
    }

    log_scrubber = {
      number       = 8
      guards       = "Names, amounts, tokens and messages ending up in logs"
      runs_when    = "Before any log line is written"
      enforced_by  = "The app"
      enabled      = true
      on_violation = "block"
      settings = {
        # Only these fields are ever logged. Everything else is dropped.
        fields_to_keep = ["event", "request_id", "method", "route", "status", "duration_ms", "error_code"]
      }
    }

    exit_watch = {
      number       = 9
      guards       = "Large or unusual downloads and exports"
      runs_when    = "Before any file or export leaves the app"
      enforced_by  = "The app"
      enabled      = true
      on_violation = "alert"
      settings = {
        # Per person. "alert_at" tells you. "stop_at" also refuses. 0 means no hard stop.
        limits = {
          download  = { per_minutes = 60, alert_at = 30, stop_at = 100 }
          export    = { per_minutes = 1440, alert_at = 3, stop_at = 10 }
          not_found = { per_minutes = 10, alert_at = 15, stop_at = 0 }
        }
      }
    }
  }
}

# =============================================================================
#  WHERE THE SETTINGS FILES GO
# =============================================================================

variable "project_dir" {
  description = "The app's folder. The default writes to a preview folder, so trying this file changes nothing real. Use \"..\" to install."
  type        = string
  default     = "./preview"
}

# =============================================================================
#  THE MACHINERY: you should not need to edit below this line
# =============================================================================

terraform {
  required_version = ">= 1.6.0"
  required_providers {
    local = {
      source  = "hashicorp/local"
      version = "~> 2.5"
    }
  }
}

locals {
  hooks_folder = basename(abspath(path.module))
  project      = var.project_dir

  # Hooks that must stay on and must block. Turning one off stops the plan.
  must_block = ["block_secrets", "secret_and_library_scan", "client_isolation_test", "identity_on_every_request", "log_scrubber"]
  loosened   = [for name in local.must_block : name if !local.hooks[name].enabled || local.hooks[name].on_violation != "block"]
  bad_action = [for name, h in local.hooks : name if !contains(["block", "ask", "alert"], h.on_violation)]

  # A fingerprint of each protected file. Applying is how you approve a change.
  fingerprinted = concat(local.hooks.guard_the_vault.settings.vault_files, [
    for f in sort(concat(["package-lock.json", "prove.mjs"], [for x in fileset(path.module, "{scripts,app-modules,app-modules-rust}/**") : x if !startswith(x, "app-modules-rust/target/")])) : "${local.hooks_folder}/${f}"
  ])
  fingerprints = merge(
    { "${local.hooks_folder}/hooks.tf" = filesha256("${path.module}/hooks.tf") },
    { for path, content in local.files : path => sha256(content) },
    { for f in local.fingerprinted : f => filesha256(startswith(f, "${local.hooks_folder}/") ? "${path.module}/${trimprefix(f, "${local.hooks_folder}/")}" : "${local.project}/${f}")
    if startswith(f, "${local.hooks_folder}/") || fileexists("${local.project}/${f}") }
  )

  on_server = [for name in ["guard_the_vault", "secret_and_library_scan", "client_isolation_test", "portability_test"] : name if local.hooks[name].enabled]
  run       = "node ${local.hooks_folder}/scripts"

  claude_code_settings = {
    hooks = {
      PreToolUse = [{
        matcher = "*"
        hooks = [{
          type      = "command"
          command   = "node"
          args      = ["$${CLAUDE_PROJECT_DIR}/${local.hooks_folder}/scripts/adapters/claude-code.mjs"]
          timeout   = 15
          onFailure = "block"
        }]
      }]
    }
  }

  antigravity_hooks = {
    security-hooks = {
      PreToolUse = [{
        matcher = "*"
        hooks = [{
          type    = "command"
          command = "node ../${local.hooks_folder}/scripts/adapters/antigravity.mjs"
          timeout = 15
        }]
      }]
    }
  }

  pre_commit = <<-EOT
    #!/bin/sh
    # Written by ${local.hooks_folder}/hooks.tf. Edit that file, not this one.
    cd "$(git rev-parse --show-toplevel)" || exit 1
    exec ${local.run}/secret-and-library-scan.mjs --staged
  EOT

  server_checks = {
    name        = "security-hooks"
    on          = { push = {}, pull_request = {} }
    permissions = { contents = "read" }
    jobs = {
      security-hooks = {
        runs-on         = "ubuntu-24.04"
        timeout-minutes = 30
        # A throwaway database with made-up data. It is deleted after each run.
        services = {
          postgres = {
            image   = "postgres:16"
            env     = { POSTGRES_HOST_AUTH_METHOD = "trust" }
            ports   = ["5432:5432"]
            options = "--health-cmd pg_isready --health-interval 5s --health-retries 10"
          }
        }
        env = { HOOK_TEST_DATABASE = "postgres://postgres@127.0.0.1:5432/postgres" }
        steps = concat([
          # Pinned to exact published versions, so a hijacked tag cannot swap them: checkout v7.0.1, setup-node v7.2.0.
          { uses = "actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1", with = { fetch-depth = 0, persist-credentials = false } },
          { uses = "actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce", with = { node-version = 22 } },
          { run = "npm ci --ignore-scripts --prefix ${local.hooks_folder}" },
          { name = "rust security hook tests", run = "cargo test --manifest-path ${local.hooks_folder}/app-modules-rust/Cargo.toml" },
          ], [for name in local.on_server : {
            name = replace(name, "_", " ")
            if   = "always()"
            run = name != "portability_test" ? "${local.run}/${replace(name, "_", "-")}.mjs --all" : join("\n", [
              "if [ ! -f package.json ]; then echo 'NOT CHECKED: there is no app yet.'; exit 0; fi",
              "npm ci",
              "node ${local.hooks_folder}/node_modules/playwright/cli.js install --with-deps ${join(" ", local.hooks.portability_test.settings.engines)}",
              "${local.run}/portability-test.mjs --start-app",
            ])
        }])
      }
    }
  }

  files = {
    ".agents/hooks.json"                   = "${jsonencode(local.antigravity_hooks)}\n"
    ".claude/settings.json"                = "${jsonencode(local.claude_code_settings)}\n"
    ".githooks/pre-commit"                 = local.pre_commit
    ".github/workflows/security-hooks.yml" = "# Written by ${local.hooks_folder}/hooks.tf. Edit that file, not this one.\n${yamlencode(local.server_checks)}"
  }
}

resource "local_file" "policy" {
  filename             = "${path.module}/policy.json"
  file_permission      = "0644"
  directory_permission = "0755"
  content              = "${jsonencode({ hooks_folder = local.hooks_folder, hooks = local.hooks, fingerprints = local.fingerprints })}\n"

  lifecycle {
    precondition {
      condition     = length(local.loosened) == 0
      error_message = "These hooks must stay enabled and set to \"block\": ${join(", ", local.loosened)}."
    }
    precondition {
      condition     = length(local.bad_action) == 0
      error_message = "on_violation must be \"block\", \"ask\" or \"alert\". Check: ${join(", ", local.bad_action)}."
    }
  }
}

resource "local_file" "installed" {
  for_each             = local.files
  filename             = "${local.project}/${each.key}"
  file_permission      = endswith(each.key, "pre-commit") ? "0755" : "0644"
  directory_permission = "0755"
  content              = each.value

  lifecycle {
    precondition {
      condition     = !fileexists("${local.project}/${each.key}") || strcontains(try(file("${local.project}/${each.key}"), ""), "${local.hooks_folder}/")
      error_message = "${each.key} already exists and was not written by this file. Nothing was overwritten. Ask your coding tool to merge the two, then try again."
    }
  }
}

output "hooks" {
  description = "Every hook at a glance."
  value = { for name, h in local.hooks : "${h.number}. ${name}" =>
    "${h.enabled ? "ON " : "OFF"} | ${h.on_violation} | ${h.runs_when}"
  }
}
