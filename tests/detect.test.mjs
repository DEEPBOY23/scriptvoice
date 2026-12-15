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
