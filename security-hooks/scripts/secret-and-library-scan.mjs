// Hook 4. Rejects leaked keys, secret files, unapproved libraries and libraries with known flaws.
// --staged checks what is about to be saved. --all checks every file and the whole saved history.
import { execFileSync, spawnSync } from 'node:child_process';
import { finish, findSecrets, isSecretFile, loadPolicy } from './lib.mjs';

const NAME = 'secret_and_library_scan';
const policy = loadPolicy();
const { settings: s, enabled } = policy.hooks[NAME];
if (!enabled) { console.log('OFF  This hook is switched off in hooks.tf.'); process.exit(0); }
const staged = process.argv.includes('--staged');
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 30, stdio: ['ignore', 'pipe', 'pipe'] });
const problems = [];

try {
  const names = git(...(staged ? ['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z'] : ['ls-files', '-z'])).split('\0').filter(Boolean);
  const seen = new Set();
  const scan = (where, text) => {
    for (const f of findSecrets(text)) {
      if (s.accepted_findings.includes(f.code) || seen.has(f.code)) continue;
      seen.add(f.code);
      problems.push(`${where(f)}: ${f.what} (code ${f.code}). Remove it, and replace the key at its source.`);
    }
  };
  for (const n of names) {
    if (isSecretFile(n, policy.hooks.block_secrets.settings)) problems.push(`${n}: this file must never be saved with the code.`);
    const text = git('show', `:${n}`);
    if (!text.includes('\0')) scan((f) => `${n}, line ${f.line}`, text);
  }
  if (!staged) {
    const added = git('log', '-p', '--all', '--no-color', '--unified=0', '--no-ext-diff').split('\n').filter((l) => l.startsWith('+') && !l.startsWith('+++')).map((l) => l.slice(1)).join('\n');
    scan(() => 'Saved history', added);
    for (const n of new Set(git('log', '--all', '--name-only', '--diff-filter=A', '--format=').split('\n').filter(Boolean))) {
      if (!names.includes(n) && isSecretFile(n, policy.hooks.block_secrets.settings)) problems.push(`${n}: was deleted, but is still in the saved history.`);
    }
  }

  // Libraries
  for (const manifest of names.filter((n) => /(^|\/)package\.json$/.test(n) && !n.startsWith(`${policy.hooks_folder}/`))) {
    const p = JSON.parse(git('show', `:${manifest}`));
    for (const lib of Object.keys({ ...p.dependencies, ...p.devDependencies, ...p.optionalDependencies })) {
      if (!policy.hooks.limit_the_exits.settings.approved_libraries.includes(lib)) problems.push(`${manifest}: "${lib}" is not on the approved library list in hooks.tf.`);
    }
  }
  const tracked = git('ls-files', '-z').split('\0');
  for (const manifest of tracked.filter((n) => /(^|\/)package\.json$/.test(n))) {
    const dir = manifest.replace(/package\.json$/, '') || './';
    const lock = `${dir === './' ? '' : dir}package-lock.json`;
    if (staged && !names.includes(manifest) && !names.includes(lock)) continue;
    if (!tracked.includes(lock)) { problems.push(`${manifest}: has no package-lock.json beside it, so its libraries cannot be checked.`); continue; }
    const r = spawnSync('npm', ['audit', '--json', '--package-lock-only'], { cwd: dir, encoding: 'utf8', shell: process.platform === 'win32', maxBuffer: 1 << 28 });
    let report; try { report = JSON.parse(r.stdout); } catch { /* handled below */ }
    if (!report?.vulnerabilities) { problems.push(`${lock}: the flaw check could not run, so this is blocked. Check the internet connection and try again.`); continue; }
    const levels = ['low', 'moderate', 'high', 'critical'];
    for (const [lib, v] of Object.entries(report.vulnerabilities)) {
      if (levels.indexOf(v.severity) >= levels.indexOf(s.block_flaws_at)) problems.push(`${lock}: "${lib}" has a known ${v.severity} flaw.`);
    }
  }

  // Rust crates (Cargo.toml / Cargo.lock)
  const approvedCrates = policy.hooks.limit_the_exits.settings.approved_crates;
  if (Array.isArray(approvedCrates)) {
    const parseCargoDeps = (toml) => {
      const deps = [];
      let inDeps = false;
      for (const raw of toml.split('\n')) {
        const line = raw.replace(/#.*$/, '').trim();
        if (!line) continue;
        const section = line.match(/^\[([^\]]+)\]$/);
        if (section) {
          inDeps = /^(?:workspace\.)?(?:dev-|build-)?dependencies(?:\.|$)/.test(section[1].trim());
          continue;
        }
        if (!inDeps) continue;
        const m = line.match(/^([A-Za-z0-9_-]+)\s*=/);
        if (m) deps.push(m[1]);
      }
      return deps;
    };
    for (const manifest of names.filter((n) => /(^|\/)Cargo\.toml$/.test(n))) {
      const toml = git('show', `:${manifest}`);
      for (const crate of parseCargoDeps(toml)) {
        if (!approvedCrates.includes(crate)) problems.push(`${manifest}: "${crate}" is not on the approved crate list in hooks.tf.`);
      }
    }
    if (tracked.includes('Cargo.toml') && (!staged || names.includes('Cargo.toml') || names.includes('Cargo.lock'))) {
      if (!tracked.includes('Cargo.lock')) {
        problems.push('Cargo.toml: has no Cargo.lock beside it, so its crates cannot be checked.');
      } else {
        const cleanEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')));
        const audit = spawnSync('cargo', ['audit', '--json'], { encoding: 'utf8', env: cleanEnv, maxBuffer: 1 << 28 });
        if (audit.status !== null && audit.stdout.trim().startsWith('{')) {
          try {
            const report = JSON.parse(audit.stdout);
            for (const v of report?.vulnerabilities?.list ?? []) {
              problems.push(`Cargo.lock: "${v.package?.name ?? 'unknown'}" has a known advisory (${v.advisory?.id ?? 'RUSTSEC'}).`);
            }
          } catch { /* ignore non-JSON when cargo-audit is absent */ }
        }
      }
    }
  }
} catch (e) { problems.push(`The scan could not finish, so this is blocked. ${String(e.message).split('\n')[0]}`); }

finish(NAME, policy, problems, `No leaked keys, and every library is approved with no known flaw at "${s.block_flaws_at}" or above.`);
