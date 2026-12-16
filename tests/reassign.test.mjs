import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newProject, el, reassignPart, mergeWithPrevious, displayText } from '../app/js/model.js';

const setup = () => {
  const p = newProject({ characters: ['Marius', 'Dylan'] });
  const [M, D] = p.characters.map(c => c.id);
  p.elements = [el('character', '', { charId: D }), el('dialogue', 'Bon, t\'es mort ?'),
    el('character', '', { charId: M }), el('dialogue', 'À cause de moi ?! Mec, j\'ai fini en 4 contre 1.')];
  return { p, M, D };
};
const view = (p) => p.elements.map(e => e.type === 'character' ? displayText(p, e) : `${e.type}:${e.text}`);

test('donner la fin d\'une réplique à un autre personnage', () => {
  const { p, D } = setup();
  const t = p.elements[3].text, s = t.indexOf('Mec');
  reassignPart(p, p.elements[3].id, s, t.length, D);
  assert.deepEqual(view(p), ['DYLAN', "dialogue:Bon, t'es mort ?", 'MARIUS', 'dialogue:À cause de moi ?!', 'DYLAN', "dialogue:Mec, j'ai fini en 4 contre 1."]);
});

test('donner le début au personnage d\'avant : ajouté à sa réplique', () => {
  const { p, D } = setup();
  const t = p.elements[3].text;
  reassignPart(p, p.elements[3].id, 0, t.indexOf('Mec'), D);
  assert.deepEqual(view(p), ['DYLAN', "dialogue:Bon, t'es mort ? À cause de moi ?!", 'MARIUS', "dialogue:Mec, j'ai fini en 4 contre 1."]);
});

test('un morceau au milieu, ou en action', () => {
  const { p } = setup();
  const t = p.elements[3].text, a = t.indexOf('Mec'), b = t.indexOf('j\'ai');
  reassignPart(p, p.elements[3].id, a, b, 'action');
  assert.deepEqual(view(p).slice(2), ['MARIUS', 'dialogue:À cause de moi ?!', 'action:Mec,', 'MARIUS', "dialogue:j'ai fini en 4 contre 1."]);
});

test('recoller une réplique coupée par erreur', () => {
  const { p } = setup();
  mergeWithPrevious(p, p.elements[2].id);
  assert.deepEqual(view(p), ['DYLAN', "dialogue:Bon, t'es mort ? À cause de moi ?! Mec, j'ai fini en 4 contre 1."]);
  assert.equal(mergeWithPrevious(p, p.elements[1].id), null);   // rien avant
});

test('couper une réplique au curseur : la suite revient au même personnage, à réattribuer', async () => {
  const { splitAt } = await import('../app/js/model.js');
  const { p, M } = setup();
  const t = p.elements[3].text;
  const id = splitAt(p, p.elements[3].id, t.indexOf('Mec'));
  assert.deepEqual(view(p).slice(2), ['MARIUS', 'dialogue:À cause de moi ?!', 'MARIUS', "dialogue:Mec, j'ai fini en 4 contre 1."]);
  assert.equal(p.elements.find(e => e.id === id).charId, M);
  assert.equal(splitAt(p, p.elements[3].id, 0), null);   // rien avant le curseur
});

test('déplacer le début vers la réplique d\'au-dessus, la fin vers celle d\'en dessous, effacer', async () => {
  const { moveHeadUp, moveTailDown, deleteBlock, neighbours } = await import('../app/js/model.js');
  let { p, M, D } = setup();
  p.elements.push(el('character', '', { charId: D }), el('dialogue', 'Bon.'));
  const mid = p.elements[3];
  assert.equal(neighbours(p, mid.id).upWho, D);
  assert.equal(neighbours(p, mid.id).downWho, D);
  moveHeadUp(p, mid.id, mid.text.indexOf('Mec'));
  assert.equal(p.elements[1].text, "Bon, t'es mort ? À cause de moi ?!");
  moveTailDown(p, mid.id, mid.text.indexOf('4'));
  assert.equal(p.elements[5].text, '4 contre 1. Bon.');
  assert.equal(mid.text, "Mec, j'ai fini en");
  moveTailDown(p, mid.id, 0);                       // tout descend : la réplique vide disparaît
  assert.deepEqual(view(p), ['DYLAN', "dialogue:Bon, t'es mort ? À cause de moi ?!", 'DYLAN', "dialogue:Mec, j'ai fini en 4 contre 1. Bon."]);
  deleteBlock(p, p.elements[3].id);
  assert.deepEqual(view(p), ['DYLAN', "dialogue:Bon, t'es mort ? À cause de moi ?!"]);
});

test('categorize : action / réaction / réplique, en italique', async () => {
  const m = await import('../app/js/model.js');
  const { paginate } = await import('../app/js/paginate.js');
  const p = m.newProject({ characters: ['Marius', 'Dylan'] });
  const [M, D] = p.characters.map(c => c.id);
  p.elements = [m.el('character', '', { charId: M }), m.el('dialogue', 'Passe la sauce.'), m.el('character', '', { charId: D }), m.el('dialogue', 'Il sort son arme.'), m.el('character', '', { charId: D }), m.el('dialogue', 'Non.')];
  const arme = p.elements[3].id, non = p.elements[5].id;
  assert.ok(m.categorize(p, arme, 'action'));
  assert.deepEqual(p.elements.map(e => e.type), ['character', 'dialogue', 'action', 'character', 'dialogue']);
  assert.equal(p.elements[2].cat, 'action');
  assert.ok(m.categorize(p, non, 'reaction'));
  assert.equal(p.elements[4].cat, 'reaction');
  const lines = paginate(p, {}).pages.flatMap(pg => pg.lines);
  assert.ok(lines.find(l => l.text === 'DYLAN Il sort son arme.')?.lead === 5);     // prénom en tête de ligne
  assert.ok(lines.find(l => l.text === 'DYLAN Il sort son arme.').italic);
  assert.ok(lines.find(l => l.text.endsWith('Non.')).italic);
  assert.ok(!lines.find(l => l.text === 'Passe la sauce.').italic);
  // redevenir une réplique : le personnage d'origine revient
  assert.ok(m.categorize(p, arme, null));
  assert.deepEqual(p.elements.map(e => e.type), ['character', 'dialogue', 'character', 'dialogue', 'character', 'dialogue']);
  assert.equal(p.elements[2].charId, D);
  assert.equal(p.elements[3].cat, undefined);
});

test('sigles ACT / REACT sur la 1re ligne des passages classés', async () => {
  const m = await import('../app/js/model.js');
  const { paginate } = await import('../app/js/paginate.js');
  const p = m.newProject({ characters: ['A'] }); const [A] = p.characters.map(c => c.id);
  p.elements = [m.el('action', 'Il entre.'), m.el('character', '', { charId: A }), m.el('dialogue', 'Il soupire longuement, très longuement, encore et encore, sans jamais s\'arrêter de soupirer.')];
  m.categorize(p, p.elements[0].id, 'action'); m.categorize(p, p.elements[2].id, 'reaction');
  const lines = paginate(p, {}).pages.flatMap(pg => pg.lines).filter(l => l.tag);
  assert.deepEqual(lines.map(l => l.tag), ['action', 'reaction']);
});

test('pieceAs : un morceau sélectionné devient action (hors dialogue) ou réaction', async () => {
  const m = await import('../app/js/model.js');
  const mk = () => { const p = m.newProject({ characters: ['A'] }); const [A] = p.characters.map(c => c.id); p.elements = [m.el('character', '', { charId: A }), m.el('dialogue', 'Bonjour. Il sourit. Ça va ?')]; return { p, A }; };
  let { p, A } = mk();
  m.pieceAs(p, p.elements[1].id, 9, 19, 'action');
  assert.deepEqual(p.elements.map(e => [e.type, e.text || e.charId, e.cat]), [['character', A, undefined], ['dialogue', 'Bonjour.', undefined], ['action', 'Il sourit.', 'action'], ['character', A, undefined], ['dialogue', 'Ça va ?', undefined]]);
  ({ p, A } = mk());
  m.pieceAs(p, p.elements[1].id, 9, 19, 'reaction');
  assert.deepEqual(p.elements.map(e => [e.type, e.text || e.charId, e.cat]), [['character', A, undefined], ['dialogue', 'Bonjour.', undefined], ['character', A, undefined], ['dialogue', 'Il sourit.', 'reaction'], ['character', A, undefined], ['dialogue', 'Ça va ?', undefined]]);
});

test('toReply : une action ou un morceau devient une réplique (qui parle ? à choisir)', async () => {
  const m = await import('../app/js/model.js');
  const p = m.newProject({ characters: ['A'] });
  p.elements = [m.el('action', 'Il entre. Salut toi. Il sort.')];
  const r = m.toReply(p, p.elements[0].id, 10, 19);
  assert.equal(r.ask, true);
  assert.deepEqual(p.elements.map(e => [e.type, e.text || e.charId]), [['action', 'Il entre.'], ['character', null], ['dialogue', 'Salut toi.'], ['action', 'Il sort.']]);
  assert.equal(p.elements[1].id, r.charElId);
});
