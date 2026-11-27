// Test de bout en bout avec le vrai moteur : audio -> serveur faster-whisper -> analyse -> scénario.
// Usage : SV_SERVER=http://localhost:8765 SV_TOKEN=xxx node tests/e2e.mjs [fixture.wav] [Prénoms,…] [modèle]
import { readFileSync } from 'node:fs';
import { newProject, displayText } from '../app/js/model.js';
import { transcriptToScript } from '../app/js/parse.js';
import { analyzePCM } from '../app/js/analysis.js';
import { whisperPrompt } from '../app/js/prompt.js';

const [file = 'tests/fixtures/skit2.wav', names = 'Lucas,Emma', model = ''] = process.argv.slice(2);
const server = process.env.SV_SERVER || 'http://localhost:8765';
const token = process.env.SV_TOKEN;

function readWav(path) {
  const b = readFileSync(path);
  let o = 12, sr = 16000, data = null, ch = 1;
  while (o < b.length) {
    const id = b.toString('ascii', o, o + 4), size = b.readUInt32LE(o + 4);
    if (id === 'fmt ') { ch = b.readUInt16LE(o + 10); sr = b.readUInt32LE(o + 12); }
    if (id === 'data') data = b.subarray(o + 8, o + 8 + size);
    o += 8 + size + (size % 2);
  }
  const n = data.length / 2 / ch, pcm = new Float32Array(n);
  for (let i = 0; i < n; i++) pcm[i] = data.readInt16LE(i * 2 * ch) / 32768;
  return { pcm, sr, bytes: b };
}

const p = newProject({ characters: names.split(','), nameKind: 'définitif' });
const { pcm, sr, bytes } = readWav(file);
const q = new URLSearchParams({ lang: 'fr', prompt: whisperPrompt(p) });
if (model) q.set('model', model);
const t0 = Date.now();
let r = await fetch(`${server}/api/jobs?${q}`, { method: 'POST', body: bytes, headers: { 'X-Token': token, 'X-Filename': 'a.wav' } });
let job = await r.json();
while (!['done', 'error'].includes(job.status)) {
  await new Promise(r => setTimeout(r, 500));
  job = await (await fetch(`${server}/api/jobs/${job.id}`, { headers: { 'X-Token': token } })).json();
}
if (job.status === 'error') { console.error(job.error); process.exit(1); }
const res = job.result;
console.log(`# ${file} — ${res.model} — ${res.duration.toFixed(1)} s d'audio, transcrit en ${((Date.now() - t0) / 1000).toFixed(1)} s`);
console.log('# brut :', res.words.map(w => w.w).join(''));
const analysis = analyzePCM(pcm, sr, { silenceDb: p.settings.silenceDb });
const { elements, profiles } = transcriptToScript(p, res, analysis);
console.log('# profils de voix (Hz) :', Object.fromEntries(Object.entries(profiles).map(([k, v]) => [p.characters.find(c => c.id === k).name, v])));
for (const e of elements) {
  const t = displayText(p, e);
  const pad = { scene: '', action: '', character: '                      ', paren: '                ', dialogue: '          ', transition: '                                        ' }[e.type];
  const flag = (e.flags || []).length ? `   ⚑ ${e.flags.map(f => f.msg).join(' | ')}` : '';
  console.log((e.pending ? '?' : ' ') + pad + (e.type === 'character' && !e.charId ? '???' : t) + flag);
}
