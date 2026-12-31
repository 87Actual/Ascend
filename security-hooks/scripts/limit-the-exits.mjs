// Hook 3. Blocks unapproved websites and the live database, and asks before new libraries.
import { allow, violation } from './lib.mjs';

const NAME = 'limit_the_exits';
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^\[|\]$/g, '').toLowerCase(); } catch { return null; } };
const LOCAL = ['localhost', '127.0.0.1', '::1'];
const COMMAND_OF = { tsc: 'typescript' }; // the command's name differs from its library's
const libraryName = (x) => { const n = x.replace(/(?<=.)@.*$/, ''); return COMMAND_OF[n] ?? n; };

export function check(event, policy) {
  const s = policy.hooks[NAME].settings;
  const no = (reason) => violation(NAME, policy, reason);
  const ask = (reason) => violation(NAME, policy, reason, policy.hooks[NAME].on_violation === 'alert' ? 'alert' : 'ask');
  const siteOk = (h) => LOCAL.includes(h) || s.approved_websites.includes(h);

  if (event.url !== undefined) {
    const h = hostOf(event.url);
    if (!h || !siteOk(h)) return no(`${h ?? 'That address'} is not on the approved website list.`);
  }
  if (event.connector && !s.approved_connectors.includes(event.connector)) return ask(`The outside connector "${event.connector}" can send data out.`);
  if (!event.command) return allow();

  const c = event.command.replace(/\\\r?\n/g, ' ').replace(/["'\\]/g, '');
  const parts = c.split(/&&|\|\||[;|\n]/).map((p) => p.trim()).filter(Boolean);

  // The live database first, because that is the worst exit.
  if (/\b[A-Z0-9_]*(PROD|PRODUCTION|LIVE)[A-Z0-9_]*(URL|HOST|DATABASE|DB|DSN)\b|\b[A-Z0-9_]*(DATABASE|DB|PG)[A-Z0-9_]*_(PROD|PRODUCTION|LIVE)\b/.test(c)) return no('This names the live database. Only the test database may be touched.');
  for (const m of c.matchAll(/\bpostgres(?:ql)?:\/\/\S*/g)) {
    const h = hostOf(m[0].replace(/^postgres(ql)?:/, 'http:'));
    if (!h || !s.test_database_hosts.includes(h)) return no('This connects to a database that is not on the test list.');
  }
  for (const p of parts) {
    if (!/\b(psql|pg_dump|pg_dumpall|pg_restore|createdb|dropdb|pgbench)\b|\bPGHOST=/.test(p)) continue;
    const m = p.match(/(?:\s-h\s*|--host[= ]|\bhost=|\bPGHOST=)(\S+)/);
    if (m && !s.test_database_hosts.includes(m[1].toLowerCase()) && !m[1].startsWith('/')) return no('This connects to a database that is not on the test list.');
    if (/\$/.test(p) && !/\$\{?HOOK_TEST_DATABASE\b/.test(p)) return ask('The database address is hidden in a variable, so I cannot tell test from live.');
  }

  for (const m of c.matchAll(/\b(?:https?|wss?|ftp|sftp|ssh|git):\/\/[^\s<>)]+/gi)) {
    const h = hostOf(m[0].replace(/^[a-z]+:/i, 'http:'));
    if (!h || !siteOk(h)) return no(`${h ?? 'That address'} is not on the approved website list.`);
  }
  for (const p of parts) {
    const w = p.replace(/^(?:\w+=\S*\s+)*(?:sudo\s+|env\s+|time\s+|command\s+)*/, '').split(/\s+/);
    const tool = w[0].split('/').pop();
    if (['nc', 'ncat', 'netcat', 'telnet', 'ssh', 'scp', 'sftp', 'ftp', 'socat', 'dig', 'nslookup', 'host'].includes(tool)) return no(`"${tool}" can carry data out of this computer.`);
    if (tool === 'rsync' && /\S:\S*/.test(p)) return no('This copies files to another computer.');
    if (['curl', 'wget', 'http', 'https'].includes(tool)) {
      const target = w.slice(1).filter((x) => !x.startsWith('-')).map((x) => hostOf(/^\w+:\/\//.test(x) ? x : `http://${x}`)).filter((h) => h && (h.includes('.') || h === 'localhost'));
      if (!target.length || !target.every(siteOk)) return no('This sends or fetches data at an address that is not on the approved list.');
    }
    if (tool === 'git' && ((w[1] === 'remote' && ['add', 'set-url'].includes(w[2])) || (w[1] === 'push' && /@|:\/\//.test(p)))) return ask('This points the project at a different code host.');
    if (tool === 'gh') return ask('This acts on your code host account.');
    const installs = { npm: ['install', 'i', 'add', 'exec', 'x'], pnpm: ['add', 'install', 'i', 'dlx'], yarn: ['add', 'dlx'], bun: ['add', 'install', 'x'], pip: ['install'], pip3: ['install'], uv: ['add', 'pip'], cargo: ['add', 'install'], go: ['get', 'install'], gem: ['install'], brew: ['install'], apt: ['install'], 'apt-get': ['install'] };
    const runner = ['npx', 'bunx', 'pnpx', 'uvx'].includes(tool);
    if (runner || installs[tool]?.includes(w[1])) {
      const names = w.slice(runner ? 1 : 2).filter((x) => !x.startsWith('-') && x !== '.').map(libraryName);
      const added = runner || ['exec', 'x', 'dlx'].includes(w[1]) ? names.slice(0, 1) : names;
      const fresh = added.filter((x) => !s.approved_libraries.includes(x));
      if (fresh.length) return ask(`New library: ${fresh.join(', ')}. Ask what it does and who maintains it before you say yes.`);
    }
  }
  if (/\/dev\/(tcp|udp)\//.test(c)) return no('This opens a hidden network connection.');
  if (/\|\s*(sudo\s+)?(ba|z|da)?sh\b|\beval\b|\$\(\s*(curl|wget)\b|base64\s+(-d|-D|--decode)/.test(c)) return ask('This runs hidden or downloaded instructions, so I cannot see what it does.');
  return allow();
}
