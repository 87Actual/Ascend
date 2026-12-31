// Hook 2. Changes to the database rules, API contract, security tests or these hooks need the person's yes.
// Run directly with --all, it compares the protected files with the version last approved.
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { PROJECT_DIR, allow, finish, isMain, loadPolicy, sha256, violation, words } from './lib.mjs';

const NAME = 'guard_the_vault';
const norm = (p) => p.replaceAll('\\', '/').replace(/^\.\//, '').replace(/\/+$/, '').toLowerCase();
const real = (p) => { try { return realpathSync(p); } catch { return p; } };

function inVault(path, s) {
  const p = `/${norm(path)}`;
  return s.vault_files.some((f) => p.endsWith(`/${norm(f)}`)) || s.vault_folders.some((d) => `${p}/`.includes(`/${norm(d)}/`));
}
// Deleting "database" removes the vault files inside it.
const holdsVault = (w, s) => ['.', '..', '*', '/'].includes(w) || [...s.vault_files, ...s.vault_folders].some((f) => norm(f).startsWith(`${norm(w)}/`));

const READERS = new Set(['cat', 'head', 'tail', 'less', 'grep', 'rg', 'wc', 'diff', 'ls', 'stat', 'file', 'cd', 'pwd', 'echo', 'sha256sum', 'true', 'psql', 'jq']);
function readsOnly(command, hooksFolder) {
  if (/>|\$\(|`/.test(command.replace(/2>&1|\d?>\s*\/dev\/null/g, ''))) return false;
  return command.split(/&&|\|\||[;|\n]/).every((part) => {
    const w = part.trim().split(/\s+/);
    if (w[0] === '') return true;
    if (w[0] === 'git') return ['status', 'diff', 'log', 'show', 'add', 'commit', 'blame', 'ls-files'].includes(w[1]);
    if (w[0] === 'node') return /^(\.\/)?[\w./-]+$/.test(w[1] ?? '') && !w[1].includes('..') && norm(w[1]).startsWith(`${norm(hooksFolder)}/`);
    return READERS.has(w[0]);
  });
}

export function check(event, policy) {
  const s = policy.hooks[NAME].settings;
  const ask = (reason) => violation(NAME, policy, reason);
  if (event.action === 'write') {
    const hit = (event.paths ?? []).find((p) => inVault(p, s) || inVault(real(p), s));
    if (hit) return ask(`${hit} is a protected rule file. Read what will change before you say yes.`);
  }
  if (event.command) {
    const c = event.command;
    if (/--no-verify|core\.hookspath|\bcommit\b[^;&|]*\s-[a-z]*n[a-z]*\b/i.test(c)) return ask('This would skip or switch off the check that runs before code is saved.');
    if (/\b(tofu|terraform)\b.*\b(apply|destroy|import|state)\b/.test(c)) return ask('Applying the hooks file is how a person approves protected changes. Run it yourself.');
    if (!/^git (checkout -b|switch -c) [\w./-]+$/.test(c.trim()) && /\bgit\s+(checkout|restore|reset|clean|stash|rebase|filter-\w+)\b/.test(c)) return ask('This can silently undo or replace protected files.');
    const list = words(c);
    if (!readsOnly(c, policy.hooks_folder)) {
      // A command run from inside a protected folder can change it without naming it.
      const hit = list.find((w) => inVault(w, s)) ?? (event.cwd && inVault(event.cwd, s) ? event.cwd : undefined);
      if (hit) return ask(`This command may change ${hit}, a protected rule file.`);
      const gone = /\b(rm|mv|rsync|find|shred|unlink|rmdir)\b/.test(c) && list.slice(1).find((w) => holdsVault(w, s));
      if (gone) return ask(`This command may remove "${gone}", which holds protected rule files.`);
    }
  }
  if (event.action === 'write' || event.command) {
    const text = `${event.content ?? ''}\n${event.command ?? ''}`.toLowerCase().replace(/\s+/g, ' ').replace(/\(\s+/g, '(').replace(/\s+\)/g, ')');
    const weak = s.weakening_commands.find((w) => text.includes(w.toLowerCase()));
    if (weak) return ask(`This contains "${weak}", which can loosen the database's protection.`);
    if (/set_config\(\s*'app\.person_id'\s*,[^)]*,\s*false\s*\)/.test(text)) return ask('This sets the signed-in person for a whole connection, so the next person could inherit their access.');
  }
  return allow();
}

export function compare(policy, projectDir = PROJECT_DIR) {
  const s = policy.hooks[NAME].settings;
  const problems = [];
  for (const f of new Set([...s.vault_files, ...Object.keys(policy.fingerprints)])) {
    const path = join(projectDir, f);
    if (!policy.fingerprints[f]) problems.push(`${f} has never been approved. Apply hooks.tf to approve it.`);
    else if (!existsSync(path)) problems.push(`${f} is missing.`);
    else if (sha256(readFileSync(path)) !== policy.fingerprints[f]) problems.push(`${f} changed since you last approved it. Review the change, then apply hooks.tf to approve it.`);
  }
  return problems;
}

if (isMain(import.meta.url)) {
  const policy = loadPolicy();
  finish(NAME, policy, compare(policy), 'Every protected file matches the version you approved.');
}
