// Runs hooks 1 to 3 on one action. No coding tool knowledge in here, so any tool can use it.
// An action looks like: {"action":"read","paths":[".env"]}  {"action":"command","command":"ls"}  {"action":"web","url":"https://..."}
import { isMain, loadPolicy } from './lib.mjs';
import * as secrets from './block-secrets.mjs';
import * as vault from './guard-the-vault.mjs';
import * as exits from './limit-the-exits.mjs';

const RANK = { allow: 0, alert: 1, ask: 2, block: 3 };
export function checkAction(event, policy) {
  const on = [['block_secrets', secrets], ['guard_the_vault', vault], ['limit_the_exits', exits]].filter(([n]) => policy.hooks[n].enabled);
  return on.map(([, h]) => h.check(event, policy)).reduce((a, b) => (RANK[b.decision] > RANK[a.decision] ? b : a), { decision: 'allow' });
}

if (isMain(import.meta.url)) {
  try {
    const r = checkAction(JSON.parse(process.argv[2]), loadPolicy());
    console.log(r.decision === 'allow' ? 'ALLOWED' : `${{ block: 'BLOCKED', ask: 'ASKS YOU FIRST', alert: 'ALERT' }[r.decision]}: hook ${r.number}. ${r.reason}`);
    process.exit(r.decision === 'block' || r.decision === 'ask' ? 2 : 0);
  } catch (e) { console.log(`BLOCKED: the check could not run. ${e.message}`); process.exit(2); }
}
