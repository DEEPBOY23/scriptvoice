import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { buildPDF } from '../app/js/pdf.js';
import { readPdf, layoutToProject } from '../app/js/pdfimport.js';
import { displayText, scenesOf, duplicateBlock, duplicateScene, deleteScene } from '../app/js/model.js';
import { demoProject } from './pdf.test.mjs';

const { jsPDF } = createRequire(import.meta.url)('jspdf');
const font = f => readFileSync(new URL(`../app/fonts/${f}`, import.meta.url)).toString('base64');
const fonts = { regular: font('CourierPrime-Regular.ttf'), bold: font('CourierPrime-Bold.ttf'), italic: font('CourierPrime-Italic.ttf') };
const sig = (p) => p.elements.map(e => `${e.type}${e.cat ? '/' + e.cat : ''}:${displayText(p, e).replace(/\s+/g, ' ').trim()}`);

function sample() {
  const p = demoProject();
  p.elements.splice(4, 0, { id: 'x1', type: 'dialogue', text: 'Il recule.', cat: 'reaction' });
  p.elements.splice(9, 0, { id: 'x2', type: 'action', text: 'Le téléphone sonne.', cat: 'action' });
  return p;
}

test('ouvrir un PDF SCRIPTVOICE : le scénario revient à l\'identique (classique, couleur, théâtre)', async () => {
  const src = sample();
  for (const opts of [{}, { colorNames: true, tintLines: true, sceneNumbers: true }, { layout: { style: 'stage', size: 13, spacing: 1.5, margins: 'wide', footer: 'Confidentiel', pageNum: 'bc' } }, { paper: 'Letter', titlePage: false }]) {
    const pdf = await readPdf(buildPDF(jsPDF, fonts, src, { titlePage: true, ...opts }).output('arraybuffer'));
    const p = layoutToProject(pdf);
    assert.ok(p, JSON.stringify(opts));
    assert.deepEqual(sig(p), sig(src), JSON.stringify(opts));
    assert.deepEqual(p.characters.map(c => c.name).sort(), ['EMMA', 'LUCAS']);
  }
});

test('PDF sans réplique : pas pris pour un scénario', async () => {
  const doc = new jsPDF(); doc.text('Facture n° 12', 20, 20); doc.text('Total : 40 euros', 20, 30);
  assert.equal(layoutToProject(await readPdf(doc.output('arraybuffer'))), null);
});

test('dupliquer / supprimer une réplique ou une scène', () => {
  const p = sample();
  const n = p.elements.length;
  const id = p.elements.find(e => e.type === 'dialogue').id;
  const nid = duplicateBlock(p, id);
  assert.equal(p.elements.length, n + 2);                // nom + réplique
  assert.notEqual(nid, id);
  assert.equal(p.elements.find(e => e.id === nid).text, p.elements.find(e => e.id === id).text);
  const s1 = scenesOf(p)[0];
  p.sceneNotes = { [s1.id]: 'lumière froide' };
  const sid = duplicateScene(p, s1.id);
  assert.equal(scenesOf(p)[1].id, sid);
  assert.equal(scenesOf(p)[1].end - scenesOf(p)[1].start, s1.end - s1.start);
  assert.equal(p.sceneNotes[sid], 'lumière froide');
  const k = scenesOf(p).length;
  assert.ok(deleteScene(p, sid));
  assert.equal(scenesOf(p).length, k - 1);
  assert.ok(!p.sceneNotes[sid]);
});

test('page de titre avec concept et épisode, signature en fin de script : relus sans abîmer le scénario', async () => {
  const src = sample();
  const layout = { title: { concept: 'Les colocs', epNum: '3', text: 'La sauce' }, signature: { name: 'Dylan Martin', date: 'Le 30 novembre 2026' } };
  const texts = [];
  class Spy { addFileToVFS() {} addFont() {} setFont() {} setFontSize() {} setProperties() {} setTextColor() {} setFillColor() {} addPage() {} rect() {} addImage() {} text(t) { texts.push(t); } }
  buildPDF(Spy, { regular: 1, bold: 1 }, src, { layout });
  for (const t of ['LES COLOCS', 'ÉPISODE 3 : « LA SAUCE »', 'Dylan Martin', 'Le 30 novembre 2026']) assert.ok(texts.includes(t), t);
  const p = layoutToProject(await readPdf(buildPDF(jsPDF, fonts, src, { layout }).output('arraybuffer')));
  assert.deepEqual(sig(p), sig(src));
  assert.equal(p.title, 'La sauce');
  assert.equal(p.settings.layout.title.concept, 'Les colocs');
  assert.equal(p.settings.layout.title.epNum, '3');
});

test('un PDF sorti de SCRIPTVOICE se rouvre à l\'identique (copie glissée dans le PDF)', async () => {
  const { packProject, unpackProject } = await import('../app/js/pdfimport.js');
  const fonts = { regular: font('CourierPrime-Regular.ttf'), bold: font('CourierPrime-Bold.ttf'), italic: font('CourierPrime-Italic.ttf') };
  const src = demoProject();
  src.elements.find(e => e.type === 'dialogue').cat = 'reaction';
  const embed = await packProject(src);
  const pdf = await readPdf(buildPDF(jsPDF, fonts, src, { titlePage: true, embed }).output('arraybuffer'));
  const back = await unpackProject(pdf.keywords);
  assert.deepEqual(back.elements, src.elements);
  assert.deepEqual(back.characters, src.characters);
  assert.equal(await unpackProject('autre chose'), null);
});

test('PDF sans copie, tout en majuscules, noms en couleur : actions ACT gardées, couleurs relues', async () => {
  const fonts = { regular: font('CourierPrime-Regular.ttf'), bold: font('CourierPrime-Bold.ttf'), italic: font('CourierPrime-Italic.ttf') };
  const src = sample();
  src.elements.forEach(e => { e.text = (e.text || '').toUpperCase(); });
  src.elements.filter(e => e.type === 'action').forEach(e => { e.cat = 'action'; });
  src.characters[0].color = '#a27640'; src.characters[1].color = '#5c819a';
  const pdf = await readPdf(buildPDF(jsPDF, fonts, src, { titlePage: true, colorNames: true }).output('arraybuffer'));
  const p = layoutToProject(pdf);
  assert.deepEqual(sig(p), sig(src));
  const col = Object.fromEntries(p.characters.map(c => [c.name, c.color]));
  const want = Object.fromEntries(src.characters.map(c => [c.name, c.color]));
  assert.deepEqual(col, want);
});
