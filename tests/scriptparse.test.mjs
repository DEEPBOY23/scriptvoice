import test from 'node:test';
import assert from 'node:assert/strict';
import { parseScript, materialize } from '../app/js/scriptparse.js';
import { newProject, addCharacter } from '../app/js/model.js';

const types = (r) => r.elements.map(e => e.type + (e.name ? ':' + e.name : '')).join(' ');

test('script façon IA en Markdown : scènes, noms en gras, indication, transition', () => {
  const r = parseScript(`# Titre\n\n**SCÈNE 1 — INT. CAFÉ — JOUR**\n\n*Lucas attend.*\n\n**LUCAS** : T'es en retard.\n**EMMA** (souriante) : Comme d'hab.\n\nFONDU AU NOIR.`);
  assert.deepEqual(r.names, ['LUCAS', 'EMMA']);
  assert.equal(types(r), 'scene action character:LUCAS dialogue character:EMMA paren dialogue transition');
  assert.equal(r.elements[0].text, 'INT. CAFÉ — JOUR');
});

test('format scénario classique : nom seul sur sa ligne, (OFF), réplique sur deux lignes', () => {
  const r = parseScript(`INT. APPARTEMENT - NUIT\n\nNadia range.\n\nNADIA\n(sans se retourner)\nTu restes là ?\n\nKARIM (OFF)\nJ'arrive.\nDeux secondes.`);
  assert.deepEqual(r.names, ['NADIA', 'KARIM']);
  assert.equal(r.elements.find(e => e.name === 'KARIM').ext, 'OFF');
  assert.equal(r.elements.at(-1).text, "J'arrive. Deux secondes.");
});

test('prénoms en minuscules retenus s\'ils reviennent ; « Note : » et « Il dit : » ignorés', () => {
  const r = parseScript(`Lucas : salut\nEmma : ouais\nLucas : Il dit : viens.\nNote : à revoir`);
  assert.deepEqual(r.names, ['Lucas', 'Emma']);
  assert.equal(r.elements.at(-1).type, 'action');
});

test('texte sans noms : rien d\'inventé (on propose « Qui parle ? »)', () => {
  const r = parseScript(`— Salut.\n— T'es qui toi ?`);
  assert.equal(r.names.length, 0);
  assert.equal(r.dashLines, 1);
});

test('materialize relie aux personnages existants et crée les autres avec une couleur', () => {
  const p = newProject({ characters: [] });
  const lucas = addCharacter(p, 'Lucas');
  const r = parseScript(`LUCAS : Salut.\nEMMA : Salut.`, p);
  const { elements, created } = materialize(r, p, (n) => addCharacter(p, n));
  assert.equal(elements[0].charId, lucas.id);
  assert.equal(created.length, 1);
  assert.ok(created[0].color);
});

test('formats courants reconnus (minuscules, puces, numéros, tabulation, indications)', () => {
  const cases = [
    "Lucas : salut toi\nEmma : quoi ?",
    "Lucas\nSalut.\n\nEmma\nQuoi ?",
    "- Lucas : salut\n- Emma : quoi",
    "Lucas (en riant) : salut\nEmma (froide) : quoi",
    "1. LUCAS : salut\n2. EMMA : quoi",
    "**Lucas** : salut\n**Emma** : quoi",
    "LUCAS\tSalut\nEMMA\tQuoi",
    "Lucas. Salut.\nEmma. Quoi ?\nLucas. Viens.\nEmma. Non.",
  ];
  for (const c of cases) assert.deepEqual(parseScript(c).names.map(n => n.toLowerCase()), ['lucas', 'emma'], c);
  assert.deepEqual(parseScript("L’inconnu : salut\nLa mère : quoi").names, ['L’inconnu', 'La mère']);
});

test('pas de faux personnages dans un texte en prose', () => {
  const r = parseScript("Il dit : viens.\nElle hésite. Puis : non.\nAlors il part.\nNote : à revoir.");
  assert.equal(r.names.length, 0);
});

test('noms donnés à la main et noms refusés', () => {
  assert.deepEqual(parseScript("Lucas. Salut.\nEmma. Quoi ?", undefined, { extra: ['Lucas', 'Emma'] }).names, ['Lucas', 'Emma']);
  assert.deepEqual(parseScript("Lucas : salut\nParis : grande ville", undefined, { ignore: ['Paris'] }).names, ['Lucas']);
});

test('script en MAJUSCULES, nom seul sur sa ligne, sans lignes vides : didascalies séparées des répliques', () => {
  const r = parseScript(`MARIUS\nCOMMENT ÇA NON ? FAIS PAS LE CON.\nMARIUS SORT SON ARME ET LE BRAQUE.\nDYLAN\nMAIS C'EST PAS LA… OUAIS, T'AS RAISON.\nIL TE FAUT DES MÉDOCS.\nMARIUS\nJE VEUX MA SAUCE !\nIL COMMENCE À CRIER.\nDYLAN\nMARQUE UNE PAUSE.\nT'ES VRAIMENT UNE MAUVAISE PERSONNE.\nLE TÉLÉPHONE SONNE.\nCUT.`);
  assert.deepEqual(r.elements.map(e => e.type + (e.name ? ':' + e.name : '')), [
    'character:MARIUS', 'dialogue', 'action',
    'character:DYLAN', 'dialogue',
    'character:MARIUS', 'dialogue', 'action',
    'character:DYLAN', 'paren', 'dialogue', 'action', 'transition']);
  assert.match(r.elements[4].text, /IL TE FAUT DES MÉDOCS/);   // « te » : c'est encore Dylan qui parle
});
