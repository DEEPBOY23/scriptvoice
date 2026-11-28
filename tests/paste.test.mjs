import test from 'node:test';
import assert from 'node:assert/strict';
import { newProject, displayText, addCharacter } from '../app/js/model.js';
import { splitPasted, applyNames, suggest, buildElements } from '../app/js/paste.js';

const show = (p, els) => els.map(e => e.type === 'character' ? displayText(p, e) : e.type === 'dialogue' ? '  ' + e.text : `[${e.type}] ${displayText(p, e)}`).join('\n');

test('texte sans noms : découpe en phrases, suggestion en alternance, réplique fusionnée', () => {
  const p = newProject({ characters: ['Lucas', 'Emma'] });
  const [L, E] = p.characters.map(c => c.id);
  const items = splitPasted("T'étais où hier soir ?\nPourquoi tu me demandes ça ? C'est bizarre.\nRéponds à la question.", p);
  assert.deepEqual(items.map(i => i.text), ["T'étais où hier soir ?", 'Pourquoi tu me demandes ça ?', "C'est bizarre.", 'Réponds à la question.']);
  items[0].who = L;
  assert.equal(suggest(items, 1, p), E);          // nouvelle ligne : l'autre personnage
  items[1].who = E;
  assert.equal(suggest(items, 2, p), E);          // même ligne : même personne
  items[2].who = E;
  assert.equal(suggest(items, 3, p), L);          // alternance
  items[3].who = L;
  assert.equal(show(p, buildElements(items)), "LUCAS\n  T'étais où hier soir ?\nEMMA\n  Pourquoi tu me demandes ça ? C'est bizarre.\nLUCAS\n  Réponds à la question.");
});

test('interpellation : on ne suggère pas la personne à qui l’on parle', () => {
  const p = newProject({ characters: ['Lucas', 'Emma', 'Nadia'] });
  const [L, E] = p.characters.map(c => c.id);
  const items = splitPasted('Salut.\nSalut toi.\nEmma, regarde-moi.', p);
  items[0].who = L; items[1].who = E;
  assert.equal(suggest(items, 2, p), E === items[1].who ? L : E);   // Lucas -> Emma -> « Emma, regarde-moi » : Lucas
  const items2 = splitPasted('Salut.\nSalut toi.\nCa va ?\nEmma, regarde-moi.', p);
  items2[0].who = L; items2[1].who = E; items2[2].who = L;
  assert.equal(suggest(items2, 3, p), L);         // on parle à Emma : Lucas continue, pas Nadia
});

test('noms déjà présents, en-têtes, indications et actions', () => {
  const p = newProject({ characters: ['Lucas'] });
  const items = applyNames(splitPasted('INT. CUISINE - NUIT\nLUCAS : Tu es là ? Réponds.\n(un temps)\nNADIA : Oui.\nElle sort.', p), p, (n) => addCharacter(p, n));
  assert.equal(p.characters.length, 2);           // NADIA créée
  const sortie = items.find(i => i.text === 'Elle sort.'); sortie.who = 'action';
  assert.equal(show(p, buildElements(items)), '[scene] INT. CUISINE — NUIT\nLUCAS\n  Tu es là ? Réponds.\nNADIA\n[paren] (un temps)\n  Oui.\n[action] Elle sort.');
});

test('format scénario : nom seul sur une ligne', () => {
  const p = newProject({});
  const items = applyNames(splitPasted('EMMA\nJe pars.\nKARIM\nAttends !', p), p, (n) => addCharacter(p, n));
  assert.equal(show(p, buildElements(items)), 'EMMA\n  Je pars.\nKARIM\n  Attends !');
});

test('« Emma, regarde-moi » n’est pas attribué à Emma ; « Emma. Je pars » l’est', () => {
  const p = newProject({ characters: ['Lucas', 'Emma'] });
  const items = applyNames(splitPasted('Emma, regarde-moi.\nEmma. Je pars.', p), p, (n) => addCharacter(p, n));
  assert.equal(items[0].who, null);
  assert.equal(items[0].text, 'Emma, regarde-moi.');
  assert.equal(items[1].who, p.characters[1].id);
});

test('« Il dit : viens » ne crée pas de personnage', () => {
  const p = newProject({ characters: ['Lucas'] });
  const items = applyNames(splitPasted('Il dit : viens.\nLucas : Non.\nKARIM : Si.', p), p, (n) => addCharacter(p, n));
  assert.deepEqual(p.characters.map(c => c.name), ['LUCAS', 'KARIM']);
  assert.equal(items[0].who, null);
});

test('jeu « Qui parle ? » : un script avec des noms part de l\'analyse (pas de mélange)', async () => {
  const { parseScript } = await import('../app/js/scriptparse.js');
  const { itemsFromParsed } = await import('../app/js/paste.js');
  const p = newProject({ characters: [] });
  const parsed = parseScript(`MARIUS\nTU ME PASSES LA SAUCE ?\nDYLAN\nNON.\nMARIUS\nPOURQUOI ? T'ES SÉRIEUX ?\nMARIUS SORT SON ARME.`, p);
  const items = itemsFromParsed(parsed, p, (n) => addCharacter(p, n));
  const name = (id) => id === 'action' ? 'action' : p.characters.find(c => c.id === id)?.name;
  assert.deepEqual(items.filter(i => i.kind === 'line').map(i => name(i.who)), ['MARIUS', 'DYLAN', 'MARIUS', 'MARIUS', 'action']);
});
