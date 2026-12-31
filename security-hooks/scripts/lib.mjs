// Shared by every hook: loads the settings from policy.json and holds the patterns for secrets.
import { readFileSync, realpathSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const HOOKS_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const PROJECT_DIR = resolve(HOOKS_DIR, '..');

export function loadPolicy(file = join(HOOKS_DIR, 'policy.json')) {
  const p = JSON.parse(readFileSync(file, 'utf8'));
  if (!p.hooks) throw new Error('policy.json has no hooks. Apply hooks.tf again.');
  return p;
}

// True when a script is run directly. Compares real paths, so a shortcut to the file still runs the check.
export const isMain = (metaUrl) => Boolean(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(metaUrl));

export const sha256 = (x) => createHash('sha256').update(x).digest('hex');
const slash = (p) => p.replaceAll('\\', '/');

// "*" matches within one folder, "**" matches any depth. A pattern without "/" matches the file name anywhere.
export function globToRegex(glob) {
  const body = slash(glob).replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*/g, '\0').replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]').replace(/\0/g, '.*');
  return new RegExp(`(^|/)${body}$`, 'i');
}
export const matches = (path, globs) => globs.some((g) => globToRegex(g).test(slash(path)));

export function isSecretFile(path, s) {
  const p = slash(path).replace(/\/+$/, '');
  if (matches(p, s.allowed_files)) return false;
  return matches(p, s.secret_files) || s.secret_files.some((g) => g.endsWith('/**') && globToRegex(g.slice(0, -3)).test(p));
}

const SECRETS = [
  ['a private key', /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----/g],
  ['an AWS key', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g],
  ['a GitHub token', /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})/g],
  ['a payment processor key', /\b(?:[sr]k_(?:live|test)_[A-Za-z0-9]{16,}|whsec_[A-Za-z0-9]{16,})/g],
  ['an AI service key', /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{24,}/g],
  ['a Google key', /\bAIza[0-9A-Za-z_-]{35}/g],
  ['a Slack token', /\bxox[abeoprs]-[A-Za-z0-9-]{10,}/g],
  ['an npm token', /\bnpm_[A-Za-z0-9]{36}/g],
  ['a signed-in session token', /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g],
  ['a database address with its password', /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/[^\s:/@'"]*:[^\s@'"]{3,}@/g],
  ['a password or key written in plain text', /(?:password|passwd|secret|api[_-]?key|access[_-]?token|private[_-]?key)["']?\s*[:=]\s*(?:"[^"\s]{10,}"|'[^'\s]{10,}'|`[^`\s]{10,}`)/gi],
  ['a password or key written in plain text', /^\s*(?:export\s+)?[A-Z0-9_]*(?:PASSWORD|SECRET|API_KEY|TOKEN)[A-Z0-9_]*=(?!["'$<{])[^\s#]{10,}/gm],
];
const PLACEHOLDER = /\.\.\.|\$\{|<[^>]+>|example|placeholder|change[_-]?me|your[_-]|process\.env|xxxx|\*\*\*\*/i;

// Published test numbers that card processors hand out. They charge nothing.
const TEST_CARDS = new Set(['4111111111111111', '4242424242424242', '5555555555554444', '378282246310005', '4000000000000002']);
function luhn(d) {
  let sum = 0;
  for (let i = 0; i < d.length; i++) {
    let n = Number(d[d.length - 1 - i]);
    if (i % 2) { n *= 2; if (n > 9) n -= 9; }
    sum += n;
  }
  return sum % 10 === 0;
}

// Returns what was found and where, never the secret itself.
export function findSecrets(text) {
  const found = [];
  const add = (what, index, match) =>
    found.push({ what, line: text.slice(0, index).split('\n').length, code: sha256(match).slice(0, 8) });
  for (const [what, re] of SECRETS) {
    for (const m of text.matchAll(re)) if (!PLACEHOLDER.test(m[0])) add(what, m.index, m[0]);
  }
  for (const m of text.matchAll(/(?<![\w.-])(?:\d[ -]?){12,18}\d(?![\w-])/g)) {
    const d = m[0].replace(/\D/g, '');
    if (/^(4|5[1-5]|2[2-7]|3[47]|6)/.test(d) && luhn(d) && !TEST_CARDS.has(d)) add('a card number', m.index, m[0]);
  }
  return found;
}

// Splits a command into plain words, after removing the quotes and backslashes used to disguise names.
export function words(command) {
  return command.replace(/\\\r?\n/g, ' ').replace(/["'\\`]/g, '').split(/[\s;|&<>()={},]+/).filter(Boolean);
}

export const allow = () => ({ decision: 'allow' });
export function violation(hook, policy, reason, force) {
  const h = policy.hooks[hook];
  return { decision: force ?? h.on_violation, hook, number: h.number, reason };
}

// For the layer 2 checks: print a plain result and stop the release if anything failed.
export function finish(hook, policy, problems, okMessage) {
  const h = policy.hooks[hook];
  if (!problems.length) { console.log(`PASS  ${okMessage}`); process.exit(0); }
  const alertOnly = h.on_violation === 'alert';
  for (const p of problems) console.log(`${alertOnly ? 'ALERT' : 'BLOCKED'}  ${p}`);
  process.exit(alertOnly ? 0 : 1);
}
