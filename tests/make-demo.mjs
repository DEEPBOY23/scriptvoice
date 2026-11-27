// Crée un projet de démonstration « La Clé » à partir de vraies transcriptions et l'envoie au serveur.
// Usage : SV_SERVER=http://localhost:8766 SV_TOKEN=xxx node tests/make-demo.mjs
import { readFileSync } from 'node:fs';
import { newProject, el, insertTake } from '../app/js/model.js';
import { transcriptToScript } from '../app/js/parse.js';
import { analyzePCM } from '../app/js/analysis.js';
import { whisperPrompt } from '../app/js/prompt.js';
const S = process.env.SV_SERVER, T = process.env.SV_TOKEN, H = { 'X-Token': T };
const wav = (f) => { const b = readFileSync(f); let o = 12, d; while (o < b.length) { const id = b.toString('ascii', o, o + 4), n = b.readUInt32LE(o + 4); if (id === 'data') d = b.subarray(o + 8, o + 8 + n); o += 8 + n + (n % 2); } const pcm = new Float32Array(d.length / 2); for (let i = 0; i < pcm.length; i++) pcm[i] = d.readInt16LE(i * 2) / 32768; return { pcm, bytes: b }; };
const p = newProject({ title: 'La Clé', nameKind: 'définitif', characters: ['Lucas', 'Emma', 'Nadia', 'Karim'] });
p.settings.lexicon = ['nails', 'meuf', 'relou'];
const sc = el('scene', 'INT. APPARTEMENT — NUIT');
p.elements.push(sc, el('action', "Une cuisine étroite. La lumière du frigo ouvert découpe la silhouette d'EMMA, 30 ans, encore en manteau. LUCAS entre sans allumer."));
p.characters[0].color = '#ffffff'; p.characters[1].color = '#f28c28';
for (const [i, f] of ['skit2', 'skit4'].entries()) {
  const { pcm, bytes } = wav(`tests/fixtures/${f}.wav`);
  let j = await (await fetch(`${S}/api/jobs?${new URLSearchParams({ lang: 'fr', prompt: whisperPrompt(p) })}`, { method: 'POST', body: bytes, headers: { ...H, 'X-Filename': 'a.wav' } })).json();
  while (!['done', 'error'].includes(j.status)) { await new Promise(r => setTimeout(r, 700)); j = await (await fetch(`${S}/api/jobs/${j.id}`, { headers: H })).json(); }
  const recId = 'r_demo' + i;
  const { elements } = transcriptToScript(p, j.result, analyzePCM(pcm, 16000), { recId });
  insertTake(p, elements, i === 0 ? { where: sc.id } : { where: 'end' });
  p.recordings.push({ id: recId, createdAt: Date.now() - (2 - i) * 60000, status: 'inserted', name: `impro-${f}.wav`, duration: pcm.length / 16000, mime: 'audio/wav', transcript: j.result });
  await fetch(`${S}/api/audio/${recId}`, { method: 'PUT', body: bytes, headers: { ...H, 'X-Filename': 'a.wav' } });
}
const r = await fetch(`${S}/api/projects/${p.id}?force=1`, { method: 'PUT', body: JSON.stringify(p), headers: { ...H, 'Content-Type': 'application/json' } });
console.log('démo', r.status, p.id, p.elements.filter(e => e.pending || (e.flags || []).length).length, 'passages à vérifier');
