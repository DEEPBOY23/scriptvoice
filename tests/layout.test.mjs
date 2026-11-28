import test from 'node:test';
import assert from 'node:assert/strict';
import { paginate, geometry, PAPER, lineX } from '../app/js/paginate.js';
import { buildPDF, arrangeElements } from '../app/js/pdf.js';
import { scenesOf } from '../app/js/model.js';
import { demoProject } from './pdf.test.mjs';

test('mise en page par défaut = format standard', () => {
  for (const paper of ['A4', 'Letter']) {
    const G = geometry(paper, {});
    assert.equal(G.lines, PAPER[paper].lines);
    assert.equal(G.W.action, 60); assert.equal(G.W.dialogue, 35);
    assert.ok(Math.abs(G.X.character - 3.7) < 1e-9 && Math.abs(G.X.dialogue - 2.5) < 1e-9);
  }
});

test('taille, interligne et marges changent le nombre de lignes', () => {
  const p = demoProject();
  const n = (layout) => paginate(p, { paper: 'A4', layout }).pages.length;
  assert.ok(n({ spacing: 2 }) > n({}));
  assert.ok(n({ size: 10 }) < n({}));
  assert.ok(paginate(p, { layout: { margins: 'narrow' } }).maxLines > paginate(p, {}).maxLines);
  const pg = paginate(p, { paper: 'A4', layout: { spacing: 1.5 } });
  assert.ok(pg.pages.every(x => x.lines.length <= pg.maxLines));
});

test('style théâtre : noms à gauche', () => {
  const p = demoProject();
  const ln = paginate(p, { layout: { style: 'stage' } }).pages[0].lines.find(l => l.type === 'character');
  assert.equal(lineX(ln), 1.5);
});

test('scènes : choisir, ranger, numéros d\'origine', () => {
  const p = demoProject();
  const ids = scenesOf(p).map(s => s.id);
  const a = arrangeElements(p, { order: [ids[2], ids[0]], skip: [ids[1]] });
  const heads = a.elements.filter(e => e.type === 'scene').map(e => e.id);
  assert.deepEqual(heads, [ids[2], ids[0], ids[3]]);
  const lines = paginate(p, { elements: a.elements, sceneNumbers: true, sceneNoOf: a.sceneNoOf }).pages.flatMap(x => x.lines).filter(l => l.sceneNo);
  assert.deepEqual(lines.map(l => l.sceneNo), [3, 1, 4]);
});

test('sauts de page : par scène, et répliques jamais coupées', () => {
  const p = demoProject();
  const ids = scenesOf(p).map(s => s.id);
  const firstLine = (layout) => paginate(p, { layout }).pages.map(pg => pg.lines[0]);
  assert.equal(firstLine({ sceneNewPage: true }).filter(l => l.type === 'scene').length, 4);
  assert.equal(firstLine({ breaks: [ids[2]] }).filter(l => l.type === 'scene' && l.text).length >= 2, true);
  const all = paginate(p, { layout: { keepSpeech: true } }).pages.flatMap(x => x.lines);
  assert.ok(!all.some(l => l.type === 'more'));
});

test('PDF : page de titre, en-têtes et bas de page', () => {
  const p = demoProject();
  const texts = [];
  class Spy { constructor() {} addFileToVFS() {} addFont() {} setFont() {} setFontSize() {} setProperties() {} setTextColor() {} setFillColor() {} addPage() {} rect() {} addImage() {} text(t) { texts.push(t); } }
  buildPDF(Spy, { regular: 1, bold: 1 }, p, { layout: { title: { subtitle: 'Épisode 1', date: 'Version 2' }, header: 'LA CLÉ', footer: 'Confidentiel', pageNum: 'bc' } });
  for (const t of ['Épisode 1', 'Version 2', 'LA CLÉ', 'Confidentiel', '2']) assert.ok(texts.includes(t), t);
});
