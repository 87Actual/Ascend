// Hook 6. Opens the app in each browser engine at each screen size and walks every flow.
// It also proves the app can be installed and leaves nothing private on the device.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { PROJECT_DIR, finish, isMain, loadPolicy } from './lib.mjs';

const NAME = 'portability_test';
const ALL = ['flows', 'layout', 'install', 'device'];

// Runs in the page: everything the browser is keeping on this device.
async function kept() {
  const out = [];
  for (const [n, s] of [['local storage', localStorage], ['session storage', sessionStorage]]) for (const k of Object.keys(s)) out.push({ place: n, key: k, text: `${k} ${s.getItem(k)}` });
  if ('caches' in window) for (const n of await caches.keys()) for (const r of await (await caches.open(n)).keys()) out.push({ place: 'offline cache', key: new URL(r.url).pathname, text: r.url });
  for (const d of (await indexedDB.databases?.()) ?? []) out.push({ place: 'offline database', key: d.name, text: d.name });
  return out;
}

export async function run(policy, address, only = ALL) {
  const s = policy.hooks[NAME].settings;
  const { default: pw } = await import('playwright');
  const problems = new Set();
  let visits = 0;
  for (const engine of s.engines) {
    let browser;
    try { browser = await pw[engine].launch(); } catch { problems.add(`${engine}: this browser engine is not installed, so it was not checked.`); continue; }
    for (const screen of s.screens) {
      const context = await browser.newContext({ viewport: { width: screen.width, height: screen.height }, storageState: process.env.HOOK_SIGNED_IN_STATE || undefined });
      const at = `${engine}, ${screen.name}`;
      for (const flow of s.flows) {
        const page = await context.newPage();
        page.setDefaultTimeout(8000);
        page.on('pageerror', (e) => problems.add(`${at}, ${flow.name}: the page reported an error (${e.name}).`));
        page.on('response', (r) => {
          const path = new URL(r.url()).pathname;
          if (only.includes('device') && s.private_addresses.some((a) => path.startsWith(a)) && !/no-store/.test(r.headers()['cache-control'] ?? '')) problems.add(`${path}: sent without "no-store", so the browser may keep a private copy.`);
        });
        try {
          const first = await page.goto(new URL(flow.open, address).href, { waitUntil: 'load' });
          if (!first?.ok()) throw new Error('did not open');
          await page.waitForTimeout(150);
          for (const label of flow.press) await page.getByRole('button', { name: label }).or(page.getByRole('link', { name: label })).filter({ visible: true }).first().click();
          await page.waitForTimeout(150);
          visits++;
          if (only.includes('layout')) {
            const bad = await page.evaluate((min) => ({
              wide: document.documentElement.scrollWidth > innerWidth + 1,
              small: [...document.querySelectorAll('button, [role=button], select, input:not([type=hidden]):not([type=checkbox]):not([type=radio])')]
                .filter((e) => e.checkVisibility()).filter((e) => Math.round(e.getBoundingClientRect().height) < min).map((e) => (e.innerText || e.getAttribute('aria-label') || e.id || e.tagName).trim().slice(0, 30)),
            }), s.smallest_button_px);
            if (bad.wide) problems.add(`${at}, ${flow.name}: the page is wider than the screen.`);
            for (const b of new Set(bad.small)) problems.add(`${at}, ${flow.name}: "${b}" is shorter than ${s.smallest_button_px}px.`);
          }
        } catch (e) { problems.add(`${at}, ${flow.name}: could not be completed (${String(e.message).split('\n')[0].slice(0, 90)}).`); }
        if (only.includes('device')) {
          const items = await page.evaluate(kept).catch(() => { problems.add(`${at}: could not check what the device keeps.`); return []; });
          for (const i of items) {
            if (i.place !== 'offline cache') problems.add(`${i.place} holds "${i.key}". The app should keep nothing there.`);
            else if (s.private_addresses.some((a) => i.key.startsWith(a))) problems.add(`The offline cache holds ${i.key}. A lost phone would leak it.`);
          }
        }
        await page.close();
      }
      if (only.includes('install')) {
        const page = await context.newPage();
        await page.goto(address).catch(() => {});
        const m = await page.evaluate(async () => { const l = document.querySelector('link[rel=manifest]'); return l ? (await fetch(l.href)).json() : null; }).catch(() => null);
        const sizes = (m?.icons ?? []).flatMap((i) => (i.sizes ?? '').split(' '));
        if (!m) problems.add('The app has no install file (web app manifest), so it cannot be added to a home screen.');
        else if (!(m.name || m.short_name) || !m.start_url || !['standalone', 'fullscreen', 'minimal-ui'].includes(m.display) || !sizes.includes('192x192') || !sizes.includes('512x512')) problems.add('The install file is incomplete. It needs a name, start page, standalone display, and 192 and 512 pixel icons.');
        await page.close();
      }
      await context.close();
    }
    await browser.close();
  }
  if (!visits && !problems.size) problems.add('No flow was checked, so nothing was proven.');
  run.visits = visits;
  return [...problems];
}

if (isMain(import.meta.url)) {
  const policy = loadPolicy();
  const s = policy.hooks[NAME].settings;
  if (!existsSync(join(PROJECT_DIR, 'package.json'))) { console.log('NOT CHECKED  There is no app yet. This check starts working at build step 1.'); process.exit(0); }
  let app;
  if (process.argv.includes('--start-app')) app = spawn(s.start_command, { cwd: PROJECT_DIR, shell: true, stdio: 'inherit', detached: process.platform !== 'win32' });
  const stop = () => { if (app) try { process.platform === 'win32' ? app.kill() : process.kill(-app.pid); } catch { /* already stopped */ } };
  process.on('exit', stop);
  let up = false;
  for (let i = 0; i < 60 && !up; i++) { up = await fetch(s.address).then(() => true, () => false); if (!up) await new Promise((r) => setTimeout(r, 1000)); }
  const problems = up ? await run(policy, s.address) : [`The app did not start at ${s.address}, so nothing was proven.`];
  finish(NAME, policy, problems, `${run.visits} visits across ${s.engines.length} browser engines and ${s.screens.length} screen sizes. Nothing private was left on the device.`);
}
