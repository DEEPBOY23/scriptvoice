import test from 'node:test';
import assert from 'node:assert/strict';
import { parseScript, classifyLine } from '../app/js/scriptparse.js';

const T = `INT. VOITURE — JOUR
Plan large, la voiture roule sur l'autoroute. Drone.
MARIUS
Tu peux me passer la sauce ?
DYLAN
Non.
Marius soupire et regarde par la fenêtre.
MARIUS
T'es sérieux là ?
Dylan hausse les épaules.
Gros plan sur la bouteille de sauce barbecue.
Dylan ouvre la boîte à gants et sort la sauce.
La voiture s'arrête au feu rouge.`;

test('collage sans marqueurs : CAM, REACT, ACT et description détectés sur l\'appareil', () => {
  const p = parseScript(T, { characters: [] });
  const sig = p.elements.map(e => e.type + (e.cat ? ':' + e.cat : '') + (e.type === 'character' ? ':' + e.name : ''));
  assert.deepEqual(sig, ['scene', 'cam', 'character:MARIUS', 'dialogue', 'character:DYLAN', 'dialogue',
    'character:MARIUS', 'dialogue:reaction', 'character:MARIUS', 'dialogue', 'character:DYLAN', 'dialogue:reaction',
    'cam', 'action:action', 'action']);
  // « Marius soupire… » n'est plus collé dans la réplique de Dylan
  assert.equal(p.elements[5].text, 'Non.');
});

test('les marqueurs écrits à la main gagnent toujours sur la détection', () => {
  const p = parseScript('MARIUS\nSalut.\nACT : Marius sourit.\nCAM — Plan serré sur Marius.', { characters: [] });
  assert.deepEqual(p.elements.map(e => e.type + (e.cat ? ':' + e.cat : '')), ['character', 'dialogue', 'action:action', 'cam']);
});

test('classifyLine : questions et paroles ne sont jamais prises pour des actions', () => {
  assert.equal(classifyLine('Marius, tu viens ?', ['Marius']).kind, '');
  assert.equal(classifyLine('Travelling avant sur la porte.', []).kind, 'cam');
  assert.equal(classifyLine('Elle se fige.', ['Flore'], 'Flore').name, 'Flore');
});

test('paragraphes recollés (PDF) : phrases de genres différents séparées', () => {
  const r = parseScript('INT. CUISINE — NUIT\n\nLa pièce est sombre. Travelling lent vers Marius, assis seul.\n\nMARIUS\nTu restes là ?\n\nMarius détourne le regard et soupire. Gros plan sur la boîte de pizza.', { characters: [] });
  const sig = r.elements.map(e => e.type + (e.cat ? ':' + e.cat : '')).join(' ');
  assert.equal(sig, 'scene action cam character dialogue character dialogue:reaction cam');
});

test('« plongée dans la pénombre » reste une description', () => {
  assert.equal(classifyLine('La pièce est plongée dans la pénombre.', [], null).kind, '');
  assert.equal(classifyLine('Plongée sur la ville.', [], null).kind, 'cam');
});

test('ACT : le personnage qui fait l\'action est retenu', async () => {
  const { materialize } = await import('../app/js/scriptparse.js');
  const { newProject, categorize, el } = await import('../app/js/model.js');
  const p = newProject({ characters: [] });
  const r = parseScript('INT. SALON — JOUR\n\nAMANDINE\nTu viens ?\n\nFLORE\nNon.\n\nAmandine prend son sac et sort.', p);
  const act = r.elements.find(e => e.cat === 'action');
  assert.equal(act.whoName.toUpperCase(), 'AMANDINE');
  let n = 0; const { elements } = materialize(r, p, (name) => { const c = { id: 'c' + (++n), name }; p.characters.push(c); return c; });
  const a2 = elements.find(e => e.cat === 'action');
  assert.equal(p.characters.find(c => c.id === a2.who).name.toUpperCase(), 'AMANDINE');
  assert.ok(!('whoName' in a2));
  // une réplique passée en ACT garde son personnage ; repassée en réplique, on n'a plus de who
  const q = newProject({ characters: [] }); q.characters.push({ id: 'k1', name: 'Flore' });
  const d = el('dialogue', 'Elle hausse les épaules.');
  q.elements.push(el('character', '', { charId: 'k1' }), d);
  categorize(q, d.id, 'action');
  assert.equal(d.who, 'k1');
  categorize(q, d.id, null);
  assert.equal(d.type, 'dialogue'); assert.ok(!('who' in d));
});

test('durée : seulement le temps de parole', async () => {
  const { estimateDuration, el } = await import('../app/js/model.js');
  const base = [el('character', '', { charId: 'a' }), el('dialogue', 'Tu comptes rester planté là toute la nuit ?')];
  const p = { characters: [], elements: base };
  const d0 = estimateDuration(p);
  p.elements = [...base, el('action', 'Dylan pose la boîte et s\'assoit en face de lui, sans un mot, très lentement.', { cat: 'action' }), el('character', '', { charId: 'a' }), el('dialogue', 'Il soupire longuement en regardant par la fenêtre.', { cat: 'reaction' })];
  assert.equal(estimateDuration(p), d0);
  p.elements = [el('scene', 'INT. SALON — NUIT'), el('action', 'La pièce est plongée dans la pénombre, longtemps, très longtemps, vraiment.'), el('cam', 'Travelling lent'), ...base, el('paren', 'un long silence')];
  assert.equal(estimateDuration(p), d0);
});

test('REACT : changer qui réagit', async () => {
  const { setReactor, el } = await import('../app/js/model.js');
  const mk = (...e) => ({ characters: [{ id: 'a', name: 'A' }, { id: 'f', name: 'F' }], elements: e });
  const sig = (p) => p.elements.map(e => e.type === 'character' ? '@' + e.charId : e.type + (e.cat ? '/' + e.cat : '')).join(' ');
  // réaction seule sous son prénom : le prénom change
  let r = el('dialogue', 'Elle soupire.', { cat: 'reaction' }); let p = mk(el('character', '', { charId: 'a' }), r);
  assert.ok(setReactor(p, r.id, 'f')); assert.equal(sig(p), '@f dialogue/reaction');
  // réaction (ton) avant une réplique : elle part sous le nouveau prénom, la réplique reste
  r = el('dialogue', 'sèche', { cat: 'reaction' }); p = mk(el('character', '', { charId: 'a' }), r, el('dialogue', 'Non.'));
  setReactor(p, r.id, 'f'); assert.equal(sig(p), '@f dialogue/reaction @a dialogue');
  // réaction au milieu : prénom remis pour la suite
  r = el('dialogue', 'Il rit.', { cat: 'reaction' }); p = mk(el('character', '', { charId: 'a' }), el('dialogue', 'Oui.'), r, el('dialogue', 'Bon.'));
  setReactor(p, r.id, 'f'); assert.equal(sig(p), '@a dialogue @f dialogue/reaction @a dialogue');
});
