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
