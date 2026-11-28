import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { newProject, el, addCharacter, displayText } from '../app/js/model.js';
import { paginate, wrap, PAPER } from '../app/js/paginate.js';
import { buildPDF } from '../app/js/pdf.js';
import { toFountain, fromFountain } from '../app/js/fountain.js';

const require = createRequire(import.meta.url);
const { jsPDF } = require('jspdf');
const font = f => readFileSync(new URL(`../app/fonts/${f}`, import.meta.url)).toString('base64');
const fonts = { regular: font('CourierPrime-Regular.ttf'), bold: font('CourierPrime-Bold.ttf') };

export function demoProject() {
  const p = newProject({ title: 'La Clé', author: 'Auteur Test', characters: ['Lucas', 'Emma'] });
  const [L, E] = p.characters;
  const say = (c, t, paren) => { p.elements.push(el('character', '', { charId: c.id })); if (paren) p.elements.push(el('paren', paren)); p.elements.push(el('dialogue', t)); };
  for (let s = 1; s <= 4; s++) {
    p.elements.push(el('scene', s % 2 ? 'INT. APPARTEMENT — NUIT' : 'EXT. RUE — JOUR'));
    p.elements.push(el('action', 'Lucas entre, referme la porte derrière lui. La pièce est plongée dans le noir. Il cherche l\'interrupteur à tâtons, renverse une lampe.'));
    for (let k = 0; k < 6; k++) {
      say(L, "T'étais où hier soir ? Je t'ai attendue jusqu'à deux heures du matin, sans nouvelles, sans rien.");
      say(E, 'Pourquoi tu me demandes ça ?', k === 2 ? 'un temps' : null);
    }
    say(E, 'Écoute-moi bien. '.repeat(1) + "J'étais avec ton frère. On a parlé de toi toute la nuit. Il m'a tout raconté, depuis le début. Les dettes, les mensonges, l'appartement. Je ne savais pas quoi faire. Je suis restée là, à l'écouter. Et maintenant tu rentres et tu me demandes où j'étais ? Tu te moques de moi ? Franchement ? Après tout ça ?".repeat(2));
    p.elements.push(el('transition', 'COUPE FRANCHE :'));
  }
  return p;
}

test('wrap : largeur respectée et « ? » jamais en début de ligne', () => {
  const lines = wrap("Tu te moques de moi ? Franchement ? Après tout ça ? Vraiment, tu crois que je vais avaler ça ?", 35);
  assert.ok(lines.every(l => l.length <= 35));
  assert.ok(lines.every(l => !/^[?!:;]/.test(l)));
});

test('pagination : règles de scénario (A4 et Letter)', () => {
  const p = demoProject();
  for (const paper of ['A4', 'Letter']) {
    const { pages } = paginate(p, { paper });
    assert.ok(pages.length >= 4, `${paper}: plusieurs pages (${pages.length})`);
    for (const pg of pages) {
      assert.ok(pg.lines.length <= PAPER[paper].lines, 'pas de débordement');
      const last = pg.lines[pg.lines.length - 1];
      assert.notEqual(last.type, 'scene', 'en-tête jamais seul en bas de page');
      assert.notEqual(last.type, 'character', 'nom de personnage jamais seul en bas de page');
      assert.notEqual(last.type, 'paren', 'indication jamais en bas de page');
      if (last.type === 'more') assert.match(pages[pages.indexOf(pg) + 1].lines[0].text, /\(SUITE\)$/);
    }
    // longueur des lignes par type
    for (const l of pages.flatMap(p => p.lines)) {
      const max = { dialogue: 35, paren: 25, action: 60, scene: 60 }[l.type];
      if (max) assert.ok(l.text.length <= max, `${l.type} trop long: ${l.text}`);
    }
  }
  // longue réplique qui arrive en bas de page => coupée à une fin de phrase avec (SUITE)
  const q = newProject({ characters: ['Emma'] });
  q.elements.push(el('scene', 'INT. CUISINE — JOUR'));
  for (let i = 0; i < 12; i++) q.elements.push(el('action', 'Emma range la vaisselle, lentement.'));
  q.elements.push(el('character', '', { charId: q.characters[0].id }));
  q.elements.push(el('dialogue', 'Je ne dirai rien. Tu le sais très bien. '.repeat(40)));
  const pg = paginate(q, { paper: 'A4' }).pages;
  const i = pg.findIndex(x => x.lines.at(-1).type === 'more');
  assert.ok(i >= 0, 'réplique coupée avec (SUITE)');
  assert.match(pg[i].lines.at(-2).text, /[.]$/, 'coupure à une fin de phrase');
  assert.equal(pg[i + 1].lines[0].text, 'EMMA (SUITE)');
});

test('PDF : export intégral et d\'une scène, A4 et Letter', () => {
  const p = demoProject();
  p.sceneNotes[p.elements[0].id] = 'Lumière froide, contre-jour fenêtre.';
  mkdirSync(new URL('./out/', import.meta.url), { recursive: true });
  for (const paper of ['A4', 'Letter']) {
    const doc = buildPDF(jsPDF, fonts, p, { paper, titlePage: true });
    const buf = Buffer.from(doc.output('arraybuffer'));
    writeFileSync(new URL(`./out/la-cle-${paper}.pdf`, import.meta.url), buf);
    assert.ok(buf.length > 10000);
    const { pages } = paginate(p, { paper });
    assert.equal(doc.getNumberOfPages(), pages.length + 1, 'page de titre + pages');
    const w = doc.internal.pageSize.getWidth();
    assert.ok(paper === 'A4' ? Math.abs(w - 8.27) < 0.01 : Math.abs(w - 8.5) < 0.01);
  }
  const one = buildPDF(jsPDF, fonts, p, { sceneId: p.elements[0].id, titlePage: false });
  writeFileSync(new URL('./out/la-cle-scene1.pdf', import.meta.url), Buffer.from(one.output('arraybuffer')));
  assert.ok(one.getNumberOfPages() >= 1 && one.getNumberOfPages() < 4);
  const withNotes = buildPDF(jsPDF, fonts, p, { includeNotes: true, titlePage: false });
  const without = buildPDF(jsPDF, fonts, p, { includeNotes: false, titlePage: false });
  assert.equal(withNotes.getNumberOfPages(), without.getNumberOfPages() + 1, 'notes de réalisation = section séparée, optionnelle');
});

test('Fountain : aller-retour', () => {
  const p = demoProject();
  p.elements.splice(3, 0, el('paren', 'à voix basse'));
  const f = toFountain(p);
  assert.match(f, /^Title: La Clé/);
  assert.match(f, /\nLUCAS\n\(à voix basse\)\nT'étais où/);
  assert.match(f, /\n> COUPE FRANCHE :/);
  const q = fromFountain(f);
  assert.equal(q.title, 'La Clé');
  assert.deepEqual(q.characters.map(c => c.name), ['LUCAS', 'EMMA']);
  assert.deepEqual(q.elements.map(e => e.type), p.elements.map(e => e.type));
  assert.deepEqual(q.elements.map(e => displayText(q, e)), p.elements.map(e => displayText(p, e)));
});

test('PDF couleur et PDF classique : seuls les noms changent de couleur', async () => {
  const p = demoProject();
  p.characters[0].color = '#ffffff';   // blanc : doit rester lisible sur papier
  p.characters[1].color = '#f28c28';   // orange
  const classic = buildPDF(jsPDF, fonts, p, { titlePage: false });
  const color = buildPDF(jsPDF, fonts, p, { titlePage: false, colorNames: true });
  writeFileSync(new URL('./out/la-cle-couleur.pdf', import.meta.url), Buffer.from(color.output('arraybuffer')));
  writeFileSync(new URL('./out/la-cle-classique.pdf', import.meta.url), Buffer.from(classic.output('arraybuffer')));
  // on espionne les changements de couleur du texte
  const spy = (calls) => function (o) { const d = new jsPDF(o); const f = d.setTextColor.bind(d); d.setTextColor = (...a) => { calls.push(a.join(',')); return f(...a); }; return d; };
  const c1 = [], c2 = [];
  buildPDF(spy(c1), fonts, p, { titlePage: false });
  buildPDF(spy(c2), fonts, p, { titlePage: false, colorNames: true });
  assert.equal(c1.length, 0, 'classique : aucune couleur');
  const used = new Set(c2.filter(x => x !== '0,0,0'));
  assert.equal(used.size, 2, 'une couleur par personnage');
  assert.ok(c2.length > 20, 'chaque nom coloré puis retour au noir');
  assert.equal(classic.getNumberOfPages(), color.getNumberOfPages(), 'même mise en page');
  const { readableOn, contrast } = await import('../app/js/model.js');
  assert.ok(contrast(readableOn('#ffffff', '#ffffff'), '#ffffff') >= 3.2, 'le blanc est assombri sur papier');
});

test('PDF couleur : nom en dégradé (lettre par lettre) et répliques surlignées', () => {
  const p = demoProject();
  p.characters[0].color = '#ec6cb9'; p.characters[0].color2 = '#3e63dd';
  const spy = (calls, rects) => function (o) { const d = new jsPDF(o); const f = d.setTextColor.bind(d), r = d.rect.bind(d); d.setTextColor = (...a) => { calls.push(a.join(',')); return f(...a); }; d.rect = (...a) => { rects.push(a); return r(...a); }; return d; };
  const c = [], rects = [];
  const doc = buildPDF(spy(c, rects), fonts, p, { titlePage: false, colorNames: true, tintLines: true });
  writeFileSync(new URL('./out/la-cle-degrade.pdf', import.meta.url), Buffer.from(doc.output('arraybuffer')));
  assert.ok(new Set(c.filter(x => x !== '0,0,0')).size > 4, 'plusieurs teintes pour le nom en dégradé');
  assert.ok(rects.length > 0, 'répliques surlignées');
  const c2 = [], r2 = [];
  buildPDF(spy(c2, r2), fonts, p, { titlePage: false, colorNames: false, tintLines: true });
  assert.equal(c2.length + r2.length, 0, 'noir et blanc : ni couleur ni surlignage');
});
