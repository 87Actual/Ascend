// Hook 1. Stops the AI tool reading or writing key files, passwords, card numbers or real customer files.
import { realpathSync } from 'node:fs';
import { allow, findSecrets, globToRegex, isSecretFile, violation, words } from './lib.mjs';

const NAME = 'block_secrets';
const real = (p) => { try { return realpathSync(p); } catch { return p; } };

// "cat .e*" never says ".env", so test the wildcard against the names we protect.
function wildcardHits(word, s) {
  if (!/[*?[]/.test(word)) return false;
  const name = word.split('/').pop().replace(/\[[^\]]*\]/g, '?');
  if (/^\*+$/.test(name) || /^\*\.\w+$/.test(name)) return isSecretFile(word, s);
  const samples = s.secret_files.map((g) => g.replaceAll('/**', '').replaceAll('*', 'x'));
  return samples.some((x) => globToRegex(name).test(x));
}

export function check(event, policy) {
  const s = policy.hooks[NAME].settings;
  const no = (reason) => violation(NAME, policy, reason);

  for (const p of event.paths ?? []) {
    if (isSecretFile(p, s) || isSecretFile(real(p), s) || wildcardHits(p, s)) return no(`${p} is on the protected list of secret or customer files.`);
  }
  if (event.command) {
    const hit = words(event.command).flatMap((w) => [w, ...w.split(':')]).find((w) => isSecretFile(w, s) || wildcardHits(w, s));
    if (hit) return no(`The command touches ${hit}, which is on the protected list.`);
    if (/(^|[;&|(]\s*)(printenv|env|set|export\s+-p|declare\s+-x)\s*($|[;&|>)])/.test(event.command)) return no('The command prints every environment setting, which can include keys.');
    if (/\/proc\/[^/\s]+\/environ/.test(event.command)) return no('The command reads environment settings, which can include keys.');
  }
  const found = findSecrets([event.content, event.command].filter(Boolean).join('\n'));
  if (found.length) return no(`This contains ${found[0].what}. Keep it in your host's secret store instead.`);
  return allow();
}
