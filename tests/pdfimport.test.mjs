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

test('REACT : ton « (sèche) » sous le prénom, réaction muette comme une action, prénom en tête de ligne', async () => {
  const { paginate } = await import('../app/js/paginate.js');
  const { el, addCharacter, newProject, reactRoles } = await import('../app/js/model.js');
  const fonts = { regular: font('CourierPrime-Regular.ttf'), bold: font('CourierPrime-Bold.ttf'), italic: font('CourierPrime-Italic.ttf') };
  const p = newProject({ title: 'Test' });
  const A = addCharacter(p, 'Amandine'), F = addCharacter(p, 'Flore');
  p.elements.push(el('scene', 'INT. SALON — NUIT'),
    el('character', '', { charId: F.id }), el('dialogue', 'Encore ?'),
    el('character', '', { charId: A.id }), el('dialogue', 'sèche', { cat: 'reaction' }), el('dialogue', 'Mon amour, non.'),
    el('action', 'Amandine jette son téléphone dans les coussins.', { cat: 'action' }),
    el('character', '', { charId: F.id }), el('dialogue', 'Flore se fige.', { cat: 'reaction' }),
    el('character', '', { charId: A.id, ext: 'OFF' }), el('dialogue', 'Tu dis rien ?'));
  const roles = reactRoles(p.elements);
  assert.deepEqual([...roles.values()], ['tone', 'mute']);
  const lines = paginate(p, {}).pages.flatMap(pg => pg.lines).filter(l => l.type !== 'blank');
  assert.deepEqual(lines.map(l => `${l.type}:${l.text}`), [
    'scene:INT. SALON — NUIT', 'character:FLORE', 'dialogue:Encore ?', 'character:AMANDINE', 'paren:(sèche)', 'dialogue:Mon amour, non.',
    'action:Amandine jette son téléphone dans les coussins.', 'action:FLORE Flore se fige.', 'character:AMANDINE (OFF)', 'dialogue:Tu dis rien ?']);
  // relu depuis le PDF (sans la copie cachée) : tout revient, ton et réaction muette compris
  for (const tags of [true, false]) {
    const back = layoutToProject(await readPdf(buildPDF(jsPDF, fonts, p, { titlePage: false, tags }).output('arraybuffer')));
    const got = sig(back);
    assert.equal(got[4], 'dialogue/reaction:sèche', 'tags=' + tags);
    assert.equal(got[5], 'dialogue:Mon amour, non.');
    if (tags) assert.deepEqual(got, sig(p));
  }
});

test('coller un script : ACT, REACT, *action*, ton après la réplique, (OFF) gardé', async () => {
  const { parseScript } = await import('../app/js/scriptparse.js');
  const txt = `INT. SALON — NUIT

FLORE
Encore ?

AMANDINE
Mon amour, non.
(sèche)

*Amandine jette son téléphone dans les coussins.*

REACT : Flore se fige.

ACT : Le téléphone sonne.

AMANDINE (OFF)
Tu dis rien ?`;
  const out = parseScript(txt).elements.map(e => `${e.type}${e.cat ? '/' + e.cat : ''}:${e.type === 'character' ? e.name + (e.ext ? ' ' + e.ext : '') : e.text}`);
  assert.deepEqual(out, ['scene:INT. SALON — NUIT', 'character:FLORE', 'dialogue:Encore ?', 'character:AMANDINE', 'paren:sèche', 'dialogue:Mon amour, non.',
    'action/action:Amandine jette son téléphone dans les coussins.', 'character:FLORE', 'dialogue/reaction:Flore se fige.', 'action/action:Le téléphone sonne.',
    'character:AMANDINE OFF', 'dialogue:Tu dis rien ?']);
});

function camProject() {
  return import('../app/js/model.js').then(({ el, addCharacter, newProject }) => {
    const p = newProject({ title: 'Pub' });
    const A = addCharacter(p, 'Amandine');
    p.elements.push(el('scene', 'INT. CUISINE — JOUR'),
      el('cam', 'Probe sur le verre, le vin qui tangue. Puis slider avant lent.', { shot: '7' }),
      el('action', 'Amandine pose le verre.', { cat: 'action' }),
      el('character', '', { charId: A.id, shot: '8' }), el('dialogue', 'sèche', { cat: 'reaction' }), el('dialogue', 'Pas ce soir.'),
      el('cam', 'Packshot. Carton de fin.', { shot: '14 bis' }));
    return p;
  });
}

test('Cam : version technique et version comédiens du même texte, n° de plan jamais perdus', async () => {
  const { paginate } = await import('../app/js/paginate.js');
  const { forVersion, shotIssues, nextShot } = await import('../app/js/model.js');
  const p = await camProject();
  const tech = paginate(p, {}).pages.flatMap(pg => pg.lines).filter(l => l.type !== 'blank');
  assert.equal(tech.filter(l => l.type === 'cam').length >= 2, true);
  assert.equal(tech.find(l => l.type === 'cam').shot, '7');
  const act = paginate(p, { version: 'actors' }).pages.flatMap(pg => pg.lines).filter(l => l.type !== 'blank');
  assert.equal(act.some(l => l.type === 'cam'), false);
  assert.deepEqual(act.filter(l => l.shot).map(l => `${l.shot}:${l.text}`), ['7:Amandine pose le verre.', '8:AMANDINE']);   // [14 bis] : plus rien après
  assert.equal(forVersion(p.elements, 'actors').length, p.elements.length - 2);
  assert.equal(nextShot(p.elements), '15');
  p.elements.push({ id: 'z', type: 'action', text: 'x', shot: '7' });
  assert.match(shotIssues(p.elements).get('z'), /existe déjà/);
});

test('Cam : PDF technique relu avec ses lignes Cam et ses n° de plan ; texte copié recollé à l\'identique', async () => {
  const { toScriptText } = await import('../app/js/fountain.js');
  const { parseScript } = await import('../app/js/scriptparse.js');
  const fonts = { regular: font('CourierPrime-Regular.ttf'), bold: font('CourierPrime-Bold.ttf'), italic: font('CourierPrime-Italic.ttf') };
  const p = await camProject();
  const back = layoutToProject(await readPdf(buildPDF(jsPDF, fonts, p, { titlePage: false, tags: true }).output('arraybuffer')));
  const shots = (q) => q.elements.map(e => `${e.type}${e.shot ? '[' + e.shot + ']' : ''}`);
  assert.deepEqual(shots(back), shots(p));
  assert.deepEqual(sig(back), sig(p));
  const txt = toScriptText(p, 'tech');
  assert.match(txt, /^\[7\] CAM — Probe/m);
  const re = parseScript(txt).elements;
  assert.deepEqual(re.map(e => `${e.type}${e.cat ? '/' + e.cat : ''}${e.shot ? '[' + e.shot + ']' : ''}`),
    ['scene', 'cam[7]', 'action/action', 'character[8]', 'paren', 'dialogue', 'cam[14 bis]']);
  assert.doesNotMatch(toScriptText(p, 'actors'), /CAM —/);
});

test('ACT d\'un personnage : prénom dans le PDF et dans le texte, relu à l\'ouverture', async () => {
  const { toScriptText } = await import('../app/js/fountain.js');
  const { parseScript } = await import('../app/js/scriptparse.js');
  const src = sample();
  const emma = src.characters.find(c => c.name.toUpperCase() === 'EMMA');
  src.elements.find(e => e.id === 'x2').who = emma.id;
  for (const opts of [{}, { colorNames: true }]) {
    const pdf = await readPdf(buildPDF(jsPDF, fonts, src, { titlePage: true, ...opts }).output('arraybuffer'));
    assert.ok(pdf.pages.some(pg => pg.items.some(i => i.s.trim() === 'EMMA' && i.size >= 9)), 'prénom en tête de la ligne ACT');
    const p = layoutToProject(pdf);
    assert.deepEqual(sig(p), sig(src), JSON.stringify(opts));          // rien d'autre n'a bougé
    assert.equal(p.elements.find(e => e.cat === 'action' && /téléphone/.test(e.text)).whoName, 'EMMA');
  }
  const txt = toScriptText(src);
  assert.match(txt, /ACT \(EMMA\) : Le téléphone sonne\./);
  const back = parseScript(txt, { characters: [] });
  assert.equal(back.elements.find(e => e.cat === 'action' && /téléphone/.test(e.text)).whoName, 'EMMA');
});

test('Mes couleurs : le PDF suit les couleurs choisies et revient toujours à l\'identique', async () => {
  const src = sample();
  const pdf = buildPDF(jsPDF, fonts, src, { titlePage: false, myColors: { act: '#ff3b30', react: '#f5f5f5', scene: '#0044cc', shot: '#00aa00', tone: '#aa00aa' } });
  const rd = await readPdf(pdf.output('arraybuffer'));
  const colorOf = (txt) => rd.pages.flatMap(pg => pg.items).find(i => i.s.includes(txt))?.color;
  const act = src.elements.find(e => e.cat === 'action'), scene = src.elements.find(e => e.type === 'scene');
  assert.notEqual(colorOf(act.text.split(' ')[0]), '#000000', 'ACT en couleur');
  assert.notEqual(colorOf(scene.text.split(' ')[0].toUpperCase()), '#000000', 'en-tête en couleur');
  const p = layoutToProject(rd);
  assert.deepEqual(sig(p), sig(src));
});

test('surlignage : répliques / ACT / REACT au choix, intensité réglable, sans toucher au texte', async () => {
  const src = sample();
  const base = { titlePage: false, colorNames: true };
  assert.notEqual(buildPDF(jsPDF, fonts, src, base).output(), buildPDF(jsPDF, fonts, src, { ...base, tintAct: true }).output());   // ACT surlignées
  const mk = (a) => buildPDF(jsPDF, fonts, src, { ...base, tintLines: true, tintAct: true, tintReact: true, tintAlpha: a });
  const [light, strong] = [mk(0.1), mk(0.5)];
  assert.notEqual(light.output(), strong.output());                       // le fond change
  const [a, b] = await Promise.all([light, strong].map(d => readPdf(d.output('arraybuffer'))));
  assert.deepEqual(sig(layoutToProject(a)), sig(layoutToProject(b)));     // le texte, lui, ne bouge pas
});
