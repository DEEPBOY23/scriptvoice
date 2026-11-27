// Captures : vérification guidée, lexique, idées (Chrome headless via CDP).
// Récupère les projets depuis le serveur PC (API de transfert), puis photographie chaque écran.
// Usage : SV_SERVER=http://localhost:8765 SV_TOKEN=xxx node tests/screens.mjs
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const server = process.env.SV_SERVER || 'http://localhost:8765';
const token = process.env.SV_TOKEN;
const outDir = fileURLToPath(new URL('../maquettes/', import.meta.url));
mkdirSync(outDir, { recursive: true });
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const port = 9333;
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'svshot-'))}`, '--no-first-run', '--hide-scrollbars', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-audio-capture=${process.env.FAKE_WAV || fileURLToPath(new URL('./fixtures/skit4.wav', import.meta.url))}`, '--autoplay-policy=no-user-gesture-required', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let ws;
for (let i = 0; i < 50; i++) {
  try { const t = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); const pg = t.find(x => x.type === 'page'); if (pg) { ws = new WebSocket(pg.webSocketDebuggerUrl); break; } } catch { /* */ }
  await sleep(200);
}
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map();
ws.addEventListener('message', (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } });
const send = (method, params = {}) => new Promise(r => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const js = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails)); return r.result?.result?.value; };
const go = async (hash, wait = 900) => { await js(`location.hash = ${JSON.stringify(hash)}`); await sleep(wait); };
const shot = async (name) => { const r = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(outDir, name), Buffer.from(r.result.data, 'base64')); console.log('→ maquettes/' + name); };
const view = (w, h, mobile, dark) => Promise.all([
  send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile }),
  send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }] }),
]);

await send('Page.enable'); await send('Runtime.enable');
await send('Page.navigate', { url: `${server}/#pair=${token}` });
await sleep(1500);
// Import des projets depuis le PC
const ids = await js(`(async () => {
  const { store } = await import('/js/store.js');
  const H = { 'X-Token': ${JSON.stringify(token)} };
  const { projects } = await (await fetch('/api/projects', { headers: H })).json();
  for (const rp of projects) {
    const p = await (await fetch('/api/projects/' + rp.id, { headers: H })).json();
    for (const r of p.recordings || []) { const b = await (await fetch('/api/audio/' + r.id, { headers: H })).blob(); await store.putAudio(r.id, b); }
    await store.putProject(p);
  }
  return projects.sort((a, b) => b.updatedAt - a.updatedAt).map(p => p.id);
})()`);
const P = ids[0];
const reviewOpen = `document.querySelector('.write-head .btn.warn')?.click(); new Promise(r => setTimeout(r, 400)).then(() => { document.querySelector('.review .rv-nav button:nth-child(2)')?.click(); return new Promise(r => setTimeout(r, 500)); }).then(() => scrollTo(0, 0))`;

for (const [dev, w, h, mobile, dark] of [['telephone', 390, 844, true, true], ['ordinateur', 1440, 900, false, false]]) {
  await view(w, h, mobile, dark);
  await send('Page.reload'); await sleep(1500);
  await go(`#/p/${P}/write`, 1200);
  await js(`document.querySelector('.write-head .btn.warn')?.click()`); await sleep(700);
  await shot(`${dev}-15-verification-silence.png`);
  await js(`document.querySelector('.rv-foot .btn.ghost')?.click()`); await sleep(600);
  await shot(`${dev}-16-verification-qui-parle.png`);
  await js(`document.querySelector('.review .icon-btn')?.click()`);
  await go(`#/p/${P}/record`); await js(`document.querySelector('.rec-side details.cheat:nth-of-type(2)')?.setAttribute('open',''); [...document.querySelectorAll('summary')].find(s=>s.textContent.includes('Mots'))?.parentElement.setAttribute('open',''); [...document.querySelectorAll('summary')].find(s=>s.textContent.includes('Mots'))?.scrollIntoView({block:'start'})`); await sleep(500);
  await shot(`${dev}-17-lexique.png`);
  await js(`document.querySelector('[aria-label="Suggérer une amélioration"]').click()`); await sleep(600);
  await shot(`${dev}-18-suggerer-amelioration.png`);
  await js(`document.querySelector('dialog .btn:not(.primary)')?.click()`);
}
ws.close(); chrome.kill();
