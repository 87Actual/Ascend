// Hook 5. Builds a throwaway database, runs every security check, and fails on any miss or missing check.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PROJECT_DIR, finish, isMain, loadPolicy } from './lib.mjs';

const NAME = 'client_isolation_test';

export function run(policy, databaseDir, admin = process.env.HOOK_TEST_DATABASE) {
  const s = policy.hooks[NAME].settings;
  if (!admin) return ['No test database was given, so nothing was proven. Set HOOK_TEST_DATABASE.'];
  let url; try { url = new URL(admin); } catch { return ['HOOK_TEST_DATABASE is not a valid address.']; }
  if (!policy.hooks.limit_the_exits.settings.test_database_hosts.includes(url.hostname.replace(/^\[|\]$/g, ''))) return ['HOOK_TEST_DATABASE is not on the test list. Refusing to touch it.'];

  const files = ['1-schema.sql', '2-sample-data.sql', '3-security-tests.sql'].map((f) => join(databaseDir, f));
  const missing = files.find((f) => !existsSync(f));
  if (missing) return [`${missing} is missing, so nothing was proven.`];

  const name = `hook_check_${randomBytes(6).toString('hex')}`;
  const psql = (db, ...a) => { const u = new URL(url); u.pathname = `/${db}`; return spawnSync('psql', ['-X', '-v', 'ON_ERROR_STOP=1', '-d', u.href, ...a], { encoding: 'utf8' }); };
  const firstError = (r) => (r.error?.message ?? r.stderr ?? '').split('\n').find(Boolean) ?? 'unknown error';
  const made = psql(url.pathname.slice(1) || 'postgres', '-c', `create database ${name}`);
  if (made.status !== 0) return [`The throwaway database could not be made. ${firstError(made)}`];
  try {
    let out = '';
    for (const f of files) {
      const r = psql(name, '-f', f);
      if (r.status !== 0) return [`${f.split(/[\\/]/).pop()} stopped with an error. ${firstError(r)}`];
      out = r.stdout;
    }
    const lines = out.split(/\r?\n/);
    const passed = lines.filter((l) => /^PASS\s/.test(l)).length;
    const problems = lines.filter((l) => /^FAIL\s/.test(l)).map((l) => `Client isolation: ${l.replace(/^FAIL\s+/, '')}. This protection is broken.`);
    if (passed + problems.length < s.minimum_checks) problems.push(`Only ${passed + problems.length} of at least ${s.minimum_checks} checks ran. Some were removed.`);
    run.passed = passed;
    return problems;
  } finally { psql(url.pathname.slice(1) || 'postgres', '-c', `drop database if exists ${name} with (force)`); }
}

if (isMain(import.meta.url)) {
  const policy = loadPolicy();
  const problems = run(policy, join(PROJECT_DIR, 'database'));
  // From build step 6 on, the app's own access tests run here too, if the project names them "test:access".
  const manifest = join(PROJECT_DIR, 'package.json');
  if (existsSync(manifest) && JSON.parse(readFileSync(manifest, 'utf8')).scripts?.['test:access']) {
    const r = spawnSync('npm', ['run', 'test:access'], { cwd: PROJECT_DIR, stdio: 'inherit', shell: process.platform === 'win32' });
    if (r.status !== 0) problems.push("The app's own access tests failed.");
  } else console.log('NOTE  The app has no "test:access" tests yet. Only the database rules were checked.');
  finish(NAME, policy, problems, `${run.passed} of ${run.passed} client isolation checks passed on a throwaway database.`);
}
