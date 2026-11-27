import test from 'node:test';
import assert from 'node:assert/strict';
import { newProject, displayText, renameCharacter, addCharacter } from '../app/js/model.js';
import { transcriptToScript } from '../app/js/parse.js';
import { synth } from './helpers.mjs';

const show = (p, els) => els.map(e => (e.pending ? '?' : '') + (e.type === 'character' ? displayText(p, e) : e.type === 'paren' ? displayText(p, e) : e.type === 'dialogue' ? '  ' + e.text : `[${e.type}] ${displayText(p, e)}`)).join('\n');

test('exemple du cahier des charges : 2 personnages joués par une seule personne', () => {
  const p = newProject({ characters: ['Lucas', 'Emma'] });
  const { transcript, analysis } = synth(`{f=118} Lucas. T'étais où hier soir ? [0.6] {f=205} Emma. Pourquoi tu me demandes ça ? [0.5] {f=120} Lucas. Réponds à la question. [0.5] {f=200} Emma. Un temps. J'étais avec ton frère.`);
  const { elements } = transcriptToScript(p, transcript, analysis);
  assert.equal(show(p, elements), [
    'LUCAS', "  T'étais où hier soir ?",
    'EMMA', '  Pourquoi tu me demandes ça ?',
    'LUCAS', '  Réponds à la question.',
    'EMMA', '(un temps)', "  J'étais avec ton frère.",
  ].join('\n'));
  assert.ok(elements.filter(e => e.type === 'character').every(e => !(e.flags || []).length), 'aucune attribution incertaine');
});

test('quatre personnages avec changements de ton (indications dictées)', () => {
  const p = newProject({ characters: ['Lucas', 'Emma', 'Nadia', 'Karim'] });
  const { transcript, analysis } = synth(`{f=115} Lucas. Qui a pris la voiture ? {f=210} Emma. Jeu. Ironique. Devine. {f=240} Nadia. En colère. C'était moi, et alors ? {f=95} Karim. À voix basse. Calme-toi. {f=115} Lucas. Hésitant. Je... d'accord.`);
  const { elements } = transcriptToScript(p, transcript, analysis);
  assert.equal(show(p, elements), [
    'LUCAS', '  Qui a pris la voiture ?',
    'EMMA', '(ironique)', '  Devine.',
    'NADIA', '(en colère)', "  C'était moi, et alors ?",
    'KARIM', '(à voix basse)', '  Calme-toi.',
    'LUCAS', '(hésitant)', '  Je... d\'accord.',
  ].join('\n'));
});

test('prénom oublié avant une réplique : coupe par la voix + signalement', () => {
  const p = newProject({ characters: ['Lucas', 'Emma'] });
  const { transcript, analysis } = synth(`{f=118} Lucas. T'étais où hier soir ? [0.5] {f=205} Emma. Pourquoi tu me demandes ça ? [0.5] {f=120} Lucas. Réponds. [0.5] {f=205} Emma. Non. [1.2] {f=119} Tu mens. Je le sais.`);
  const { elements } = transcriptToScript(p, transcript, analysis);
  const chars = elements.filter(e => e.type === 'character');
  const last = chars[chars.length - 1];
  assert.equal(displayText(p, last), 'LUCAS');
  assert.equal(last.flags[0].kind, 'voice');
  assert.equal(elements[elements.length - 1].text, 'Tu mens. Je le sais.');
});

test('réplique sans aucun prénom au début : proposition par alternance, signalée', () => {
  const p = newProject({ characters: ['Lucas', 'Emma'] });
  const { transcript } = synth(`Lucas. Salut. [0.5] Emma. Salut toi. [0.5] Lucas. Ça va ? [0.5] Emma. Oui. [0.5] Lucas. Bien. Tu viens ce soir ? Emma. Peut-être.`);
  const { elements } = transcriptToScript(p, transcript, null);
  assert.equal(elements.filter(e => e.type === 'character').length, 6);
  const { transcript: t2 } = synth(`Bonjour à tous.`);
  const r2 = transcriptToScript(p, t2, null);
  assert.equal(r2.elements[0].type, 'character');
  assert.equal(r2.elements[0].charId, null);
  assert.equal(r2.elements[0].flags[0].kind, 'speaker');
});

test('prénom prononcé au milieu d\'un dialogue : reste du dialogue', () => {
  const p = newProject({ characters: ['Lucas', 'Emma'] });
  const { transcript, analysis } = synth(`{f=205} Emma. J'étais avec Lucas hier. Lucas ! Tu m'écoutes ? [0.5] {f=118} Lucas. Oui, Emma, je t'écoute.`);
  const { elements } = transcriptToScript(p, transcript, analysis);
  assert.equal(show(p, elements), [
    'EMMA', "  J'étais avec Lucas hier. Lucas ! Tu m'écoutes ?",
    'LUCAS', "  Oui, Emma, je t'écoute.",
  ].join('\n'));
});

test('« Lucas, … » en début de phrase sans pause = vocatif, pas une annonce', () => {
  const p = newProject({ characters: ['Lucas', 'Emma'] });
  const { transcript } = synth(`Emma. Arrête. Lucas, regarde-moi.`);
  const { elements } = transcriptToScript(p, transcript, null);
  assert.equal(show(p, elements), ['EMMA', '  Arrête. Lucas, regarde-moi.'].join('\n'));
});

test('noms provisoires renommés globalement (et ancien prénom toujours reconnu à l\'oral)', () => {
  const p = newProject({ characters: ['Perso A', 'Emma'], nameKind: 'provisoire' });
  const { transcript } = synth(`Perso A. Salut. Emma. Salut.`);
  const { elements } = transcriptToScript(p, transcript, null);
  p.elements.push(...elements);
  const a = p.characters[0];
  renameCharacter(p, a.id, 'Bastien');
  assert.equal(displayText(p, p.elements[0]), 'BASTIEN');
  const r2 = transcriptToScript(p, synth(`Perso A. Encore moi.`).transcript, null);
  assert.equal(r2.elements[0].charId, a.id);
  const r3 = transcriptToScript(p, synth(`Bastien. Toujours moi.`).transcript, null);
  assert.equal(r3.elements[0].charId, a.id);
});

test('silence de plusieurs secondes : suggestion non imposée', () => {
  const p = newProject({ characters: ['Lucas', 'Emma'] });
  const { transcript, analysis } = synth(`{f=118} Lucas. Je dois te dire quelque chose. [5.2] C'est fini. [2.0] Voilà.`);
  const { elements } = transcriptToScript(p, transcript, analysis);
  const parens = elements.filter(e => e.type === 'paren');
  assert.deepEqual(parens.map(e => [e.text, !!e.pending]), [['long silence', true], ['un temps', true]]);
  assert.match(parens[0].flags[0].msg, /5\.\d s/);
  // seuils configurables
  p.settings.pauseShort = 3; p.settings.pauseLong = 6;
  const r2 = transcriptToScript(p, transcript, analysis);
  assert.deepEqual(r2.elements.filter(e => e.type === 'paren').map(e => e.text), ['un temps']);
});

test('dictée d\'une action puis retour au dialogue', () => {
  const p = newProject({ characters: ['Lucas', 'Emma'] });
  const { transcript } = synth(`Scène. Intérieur appartement, nuit. Lucas. Bon. Action. Lucas s'avance vers la porte. Il hésite. Fin action. Emma. Tu pars déjà ? Action : Emma se lève fin action. Lucas. Oui.`);
  const { elements } = transcriptToScript(p, transcript, null);
  assert.equal(show(p, elements), [
    '[scene] INT. APPARTEMENT — NUIT',
    'LUCAS', '  Bon.',
    "[action] Lucas s'avance vers la porte. Il hésite.",
    'EMMA', '  Tu pars déjà ?',
    '[action] Emma se lève',
    'LUCAS', '  Oui.',
  ].join('\n'));
});

test('jamais de reformulation : le texte transcrit est conservé tel quel + original gardé', () => {
  const p = newProject({ characters: ['Lucas'] });
  const { transcript } = synth(`Lucas. euh ben j'sais pas trop tu vois ~genre.`);
  const { elements } = transcriptToScript(p, transcript, null);
  assert.equal(elements[1].text, "Euh ben j'sais pas trop tu vois genre.");
  assert.equal(elements[1].src.original, "euh ben j'sais pas trop tu vois genre.");
  assert.equal(elements[1].flags[0].kind, 'lowconf');
});

test('prénom inconnu isolé : signalé comme nouveau personnage possible', () => {
  const p = newProject({ characters: ['Lucas'] });
  const { transcript, analysis } = synth(`{f=118} Lucas. Salut. [0.5] {f=175} Paul. [0.4] Salut Lucas.`);
  const { elements } = transcriptToScript(p, transcript, analysis);
  assert.ok(elements.some(e => (e.flags || []).some(f => f.kind === 'unknownName' && f.name === 'Paul')));
});

test('annonces avec virgule (style Whisper) : « Lucas, t\'étais où ? »', () => {
  const p = newProject({ characters: ['Lucas', 'Emma'] });
  const { transcript, analysis } = synth(`{f=118} Lucas, t'étais où hier soir ? [0.7] {f=205} Emma, pourquoi tu me demandes ça ? [0.7] {f=118} Lucas, réponds à la question. [0.7] {f=205} Emma, un temps, j'étais avec ton frère.`);
  const { elements } = transcriptToScript(p, transcript, analysis);
  assert.equal(show(p, elements), [
    'LUCAS', "  T'étais où hier soir ?",
    'EMMA', '  Pourquoi tu me demandes ça ?',
    'LUCAS', '  Réponds à la question.',
    'EMMA', '(un temps)', "  J'étais avec ton frère.",
  ].join('\n'));
});

test('« Seine, intérieur cuisine, nuit » (erreur Whisper) devient un en-tête', () => {
  const p = newProject({ characters: ['Lucas'] });
  const { transcript } = synth(`Seine, intérieur cuisine, nuit. [0.6] Lucas, salut.`);
  const { elements } = transcriptToScript(p, transcript, null);
  assert.equal(show(p, elements), ['[scene] INT. CUISINE — NUIT', 'LUCAS', '  Salut.'].join('\n'));
});

test('dictée du navigateur sans ponctuation (moteur Apple/Google)', async () => {
  const { toTranscript } = await import('../app/js/livespeech.js');
  const p = newProject({ characters: ['Lucas', 'Emma'] });
  const segs = [
    { text: 'scène intérieur appartement nuit', s: 0, e: 2 },
    { text: "Lucas t'étais où hier soir", s: 3, e: 5 },
    { text: 'Emma pourquoi tu me demandes ça', s: 6, e: 8 },
    { text: 'Lucas réponds à la question', s: 9, e: 11 },
    { text: "Emma un temps j'étais avec ton frère Lucas", s: 12, e: 15 },
    { text: 'action Lucas s\'avance vers la porte fin action Lucas tu mens', s: 16, e: 20 },
  ];
  const { elements } = transcriptToScript(p, toTranscript(segs, 21), null);
  assert.equal(show(p, elements), [
    '[scene] INT. APPARTEMENT — NUIT',
    'LUCAS', "  T'étais où hier soir.",
    'EMMA', '  Pourquoi tu me demandes ça.',
    'LUCAS', '  Réponds à la question.',
    'EMMA', '(un temps)', "  J'étais avec ton frère Lucas.",
    "[action] Lucas s'avance vers la porte.",
    'LUCAS', '  Tu mens.',
  ].join('\n'));
});

test('plusieurs prises à la suite : ordre, même scène, réplique continuée, contexte', async () => {
  const { insertTake, lastSpeakers, insertionPoint, el: mk } = await import('../app/js/model.js');
  const p = newProject({ characters: ['Lucas', 'Emma'] });
  const sc1 = mk('scene', 'INT. CUISINE — NUIT'), sc2 = mk('scene', 'EXT. RUE — JOUR');
  p.elements.push(sc1, sc2, mk('action', 'Une voiture passe.'));
  const take = (txt) => transcriptToScript(p, synth(txt).transcript, null, { prevSpeakers: lastSpeakers(p, insertionPoint(p, { where: sc1.id })) }).elements;
  // prise 1 puis prise 2 dans la scène 1 : elles s'enchaînent dans l'ordre, avant la scène 2
  insertTake(p, take('Lucas. Salut. Emma. Salut toi.'), { where: sc1.id });
  insertTake(p, take('Emma. Tu restes ? Lucas. Non.'), { where: sc1.id });
  // prise 2 commence par EMMA qui finissait la prise 1, prise 3 par le personnage qui finissait la prise 2 : sa réplique continue
  insertTake(p, take('Lucas. Je dois y aller.'), { where: sc1.id });
  // prise 4 sans prénom : proposition par alternance grâce aux prises précédentes
  const t4 = take('Tu reviendras ?');
  assert.equal(t4[0].charId, p.characters[1].id, 'EMMA déduite du contexte');
  assert.equal(t4[0].flags[0].kind, 'speaker');
  insertTake(p, t4, { where: sc1.id });
  assert.equal(show(p, p.elements), [
    '[scene] INT. CUISINE — NUIT',
    'LUCAS', '  Salut.', 'EMMA', '  Salut toi.', '  Tu restes ?',
    'LUCAS', '  Non.', '  Je dois y aller.',
    'EMMA', '  Tu reviendras ?',
    '[scene] EXT. RUE — JOUR', '[action] Une voiture passe.',
  ].join('\n'));
});
