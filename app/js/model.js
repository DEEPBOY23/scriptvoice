// Modèle de données SCRIPTVOICE — pur JS, sans DOM (testable sous Node).

export const TYPES = ['scene', 'action', 'cam', 'character', 'paren', 'dialogue', 'transition'];
export const TYPE_LABELS = {
  scene: 'En-tête de scène',
  action: 'Action',
  cam: 'Caméra (valeur de plan, mouvement, optique…)',
  character: 'Personnage',
  paren: 'Indication de jeu',
  dialogue: 'Dialogue',
  transition: 'Transition',
};
export const TYPE_SHORT = { scene: 'Scène', action: 'Action', cam: 'Cam', character: 'Perso', paren: 'Jeu', dialogue: 'Dialogue', transition: 'Trans.' };

export const DEFAULT_PARENS = ['en colère', 'hésitant', 'à voix basse', 'ironique', 'un temps', 'long silence'];

export const CHAR_COLORS = ['#e0a458', '#7fb3d5', '#c39bd3', '#82c99a', '#e59866', '#f1948a', '#76d7c4', '#d4ac0d'];

export function uid(prefix = '') {
  const r = (globalThis.crypto && crypto.randomUUID) ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
    : Math.random().toString(36).slice(2, 14);
  return prefix + r;
}

export function defaultSettings() {
  return {
    pauseShort: 1.5,      // s — silence proposé comme « (un temps) »
    pauseLong: 4.0,       // s — silence proposé comme « (long silence) »
    silenceDb: -42,       // dBFS — en dessous : silence
    splitGap: 0.9,        // s — pause entre deux phrases qui peut signaler un changement de rôle
    paperSize: 'A4',
    commands: {
      action: ['action', 'didascalie'],
      actionEnd: ['fin action', 'fin de l\'action', 'fin didascalie'],
      scene: ['nouvelle scène', 'scène', 'seine', 'cène'],   // « seine » : erreur fréquente de Whisper
      paren: ['jeu', 'indication'],
      transition: ['transition'],
    },
    parens: [...DEFAULT_PARENS],
    lexicon: [],          // mots à bien reconnaître (argot, anglais, noms propres) — donnés à Whisper
    replacements: [],     // corrections définies par l'auteur : [{ from: 'DNA', to: 'nails' }]
  };
}

export function newProject({ title = 'Sans titre', author = '', nameKind = 'provisoire', characters = [] } = {}) {
  const now = Date.now();
  const p = {
    id: uid('p_'),
    version: 1,
    title, author, contact: '',
    nameKind,                      // 'provisoire' | 'définitif' (demandé à la création)
    createdAt: now, updatedAt: now,
    characters: [],
    elements: [],
    sceneNotes: {},                // { sceneElementId: texte } — notes de réalisation
    notes: '',                     // notes générales de réalisation
    recordings: [],
    settings: defaultSettings(),
  };
  for (const c of characters) addCharacter(p, c.name || c, { provisional: c.provisional ?? nameKind === 'provisoire' });
  return p;
}

export function addCharacter(p, name, { provisional = false, aliases = [] } = {}) {
  const clean = String(name).trim();
  if (!clean) return null;
  const ex = findCharacterByName(p, clean);
  if (ex) return ex;
  const c = { id: uid('c_'), name: clean.toUpperCase(), aliases, provisional, color: CHAR_COLORS[p.characters.length % CHAR_COLORS.length], voice: null };
  p.characters.push(c);
  return c;
}

export function norm(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9' -]/g, '').trim();
}

export function findCharacterByName(p, name) {
  const n = norm(name);
  return p.characters.find(c => norm(c.name) === n || (c.aliases || []).some(a => norm(a) === n)) || null;
}

export function charName(p, charId) {
  const c = p.characters.find(c => c.id === charId);
  return c ? c.name : '???';
}

export function el(type, text = '', extra = {}) {
  return { id: uid('e_'), type, text, ...extra };
}

// Texte affiché d'un élément (les personnages sont résolus par identifiant => renommage global).
export function displayText(p, e) {
  if (e.type === 'character') {
    const base = e.charId ? charName(p, e.charId) : (e.text || '').toUpperCase();
    return e.ext ? `${base} (${e.ext})` : base;
  }
  if (e.type === 'scene' || e.type === 'transition') return (e.text || '').toUpperCase();
  if (e.type === 'paren') {
    const t = (e.text || '').trim().replace(/^\(+|\)+$/g, '');
    return t ? `(${t})` : '';
  }
  return e.text || '';
}

export function renameCharacter(p, charId, newName) {
  const c = p.characters.find(c => c.id === charId);
  if (!c) return;
  const old = c.name;
  c.name = String(newName).trim().toUpperCase();
  if (old && norm(old) !== norm(c.name) && !(c.aliases || []).some(a => norm(a) === norm(old))) {
    // l'ancien prénom reste reconnu à l'oral (utile si on renomme un prénom provisoire)
    c.aliases = [...(c.aliases || []), old];
  }
  c.provisional = false;
}

export function scenesOf(p) {
  const out = [];
  let cur = null;
  p.elements.forEach((e, i) => {
    if (e.type === 'scene') { cur = { id: e.id, heading: displayText(p, e), start: i, end: i }; out.push(cur); }
    else if (cur) cur.end = i;
    else { cur = { id: null, heading: '(Avant la première scène)', start: i, end: i }; out.push(cur); }
  });
  return out;
}

// Réordonne : déplace le bloc de la scène `from` à l'index `to` dans la liste des scènes.
export function moveScene(p, fromIdx, toIdx) {
  const sc = scenesOf(p);
  if (fromIdx < 0 || toIdx < 0 || fromIdx >= sc.length || toIdx >= sc.length || fromIdx === toIdx) return;
  const blocks = sc.map(s => p.elements.slice(s.start, s.end + 1));
  const [b] = blocks.splice(fromIdx, 1);
  blocks.splice(toIdx, 0, b);
  p.elements = blocks.flat();
}

export function sceneElements(p, sceneId) {
  const s = scenesOf(p).find(s => s.id === sceneId);
  return s ? p.elements.slice(s.start, s.end + 1) : [];
}

// En-tête : « intérieur appartement nuit » -> « INT. APPARTEMENT — NUIT »
const TIMES = ['jour', 'nuit', 'matin', 'soir', 'aube', 'crépuscule', 'midi', 'continu', 'plus tard', 'même moment', 'après-midi', 'fin de journée'];
export function formatSceneHeading(raw) {
  let s = String(raw || '').trim().replace(/[.,;:!?]+$/g, '').replace(/\s+/g, ' ');
  if (!s) return '';
  let prefix = '';
  const m = s.match(/^(int(?:érieur|erieur)?\.?\s*\/?\s*ext(?:érieur|erieur)?\.?|ext(?:érieur|erieur)?\.?\s*\/?\s*int(?:érieur|erieur)?\.?|int(?:érieur|erieur)?\.?|ext(?:érieur|erieur)?\.?|i\/e\.?)(?=\s|$|,|-|—)/i);
  if (m) {
    const t = norm(m[1]);
    prefix = /int.*ext|ext.*int|i\/e/.test(t) ? 'INT./EXT.' : t.startsWith('int') ? 'INT.' : 'EXT.';
    s = s.slice(m[0].length).replace(/^[\s,.\-—]+/, '');
  }
  let time = '';
  for (const t of TIMES.sort((a, b) => b.length - a.length)) {
    const re = new RegExp(`(?:^|[\\s,—-])${t.replace(/ /g, '\\s')}$`, 'i');
    if (re.test(s)) { time = t; s = s.replace(re, '').replace(/[\s,\-—]+$/, ''); break; }
  }
  const parts = [prefix, s.toUpperCase()].filter(Boolean).join(' ');
  return time ? `${parts} — ${time.toUpperCase()}` : parts;
}

// Durée indicative (secondes) : dialogue ~ 2,6 mots/s, action ~ 1 s par ligne de 60 car., pauses notées.
export function estimateDuration(p, elements = p.elements) {
  let s = 0;
  for (const e of elements) {
    if (e.pending) continue;
    const words = (e.text || '').trim().split(/\s+/).filter(Boolean).length;
    if (e.cat === 'action' || e.cat === 'reaction') continue;     // ACT et REACT : jeu des comédiens, pas compté dans la durée
    if (e.type === 'dialogue') s += words / 2.6 + 0.4;
    else if (e.type === 'action') s += Math.max(1, (e.text || '').length / 60) * 1.2;
    else if (e.type === 'paren') {
      const t = norm(e.text);
      if (t.includes('long silence')) s += 4; else if (t.includes('un temps') || t.includes('silence')) s += 1.5;
    }
  }
  return Math.round(s);
}

export function fmtDuration(sec) {
  const m = Math.floor(sec / 60), s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

// Ce qui va dans le PDF / la lecture acteurs : jamais les suggestions non validées.
// Numéros de plan (« 7 », « 14 bis ») : tapés par l'auteur, jamais recalculés.
export const shotKey = (s) => { const m = String(s || '').trim().match(/^(\d+)\s*(.*)$/); return m ? +m[1] + (m[2] ? 0.5 : 0) : NaN; };
export function nextShot(elements) {
  const n = elements.map(e => parseInt(e.shot, 10)).filter(Number.isFinite);
  return String(n.length ? Math.max(...n) + 1 : 1);
}
// Doublons et désordre : signalés, jamais corrigés. Map id -> message.
export function shotIssues(elements) {
  const out = new Map(), seen = new Map();
  let last = -Infinity;
  for (const e of elements) {
    if (!e.shot) continue;
    const k = String(e.shot).trim().toLowerCase(), v = shotKey(e.shot);
    if (seen.has(k)) out.set(e.id, `Le plan [${e.shot}] existe déjà plus haut.`);
    else if (Number.isFinite(v) && v < last) out.set(e.id, `Le plan [${e.shot}] arrive après un numéro plus grand.`);
    seen.set(k, e.id); if (Number.isFinite(v)) last = Math.max(last, v);
  }
  return out;
}
// Les deux versions du même texte : 'tech' (tout) ou 'actors' (sans les lignes Cam ; leur n° de plan passe
// sur la ligne visible suivante, pour ne jamais disparaître).
export function forVersion(elements, version = 'tech') {
  if (version !== 'actors') return elements;
  const out = []; let carry = null;
  for (const e of elements) {
    if (e.type === 'cam') { if (e.shot && !carry) carry = e.shot; continue; }
    if (carry && !e.shot && e.type !== 'scene') { out.push({ ...e, shot: carry }); carry = null; }
    else { out.push(e); if (e.shot) carry = null; }
  }
  return out;
}

export function printableElements(elements) {
  return elements.filter(e => !e.pending && displayTextNonEmpty(e));
}
function displayTextNonEmpty(e) {
  return e.type === 'character' ? true : (e.text || '').trim().length > 0;
}

// --- Prises successives -------------------------------------------------------
// Où insérer une prise : fin du scénario, ou fin d'une scène donnée (les prises s'enchaînent dans l'ordre).
export function insertionPoint(p, target = { where: 'end' }) {
  if (!target || target.where === 'end') return p.elements.length;
  const s = scenesOf(p).find(s => s.id === target.where);
  return s ? s.end + 1 : p.elements.length;
}
// Personnage de la réplique qui se termine juste avant `at` (null si action/scène entre les deux).
export function speakerBefore(p, at) {
  let i = at - 1;
  while (i >= 0 && (p.elements[i].type === 'dialogue' || p.elements[i].type === 'paren')) i--;
  return i >= 0 && i < at - 1 && p.elements[i].type === 'character' ? p.elements[i].charId : null;
}
// Les derniers personnages ayant parlé dans la scène avant `at` (contexte pour l'alternance).
export function lastSpeakers(p, at, n = 2) {
  const out = [];
  for (let i = at - 1; i >= 0 && out.length < n; i--) {
    const e = p.elements[i];
    if (e.type === 'scene') break;
    if (e.type === 'character' && e.charId) out.unshift(e.charId);
  }
  return out;
}
// Insère les éléments d'une prise. Si la prise commence par le même personnage qui finissait
// la prise précédente, sa réplique continue (pas de « LUCAS » répété).
export function insertTake(p, elements, target) {
  const at = insertionPoint(p, target);
  let els = elements;
  if (els[0]?.type === 'character' && els[0].charId && els[0].charId === speakerBefore(p, at) && !(els[0].flags || []).length) els = els.slice(1);
  p.elements.splice(at, 0, ...els);
  return { at, elements: els };
}

// Corrections de l'auteur (« DNA → nails ») : mot entier, sans tenir compte des majuscules.
export function applyReplacements(text, list = []) {
  let t = text;
  for (const r of list) {
    if (!r?.from?.trim() || r.to == null) continue;
    const esc = r.from.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    t = t.replace(new RegExp(`(^|[^\\p{L}\\p{N}])${esc}(?=$|[^\\p{L}\\p{N}])`, 'giu'), (m, pre) => pre + r.to);
  }
  return t;
}
export function parseReplacements(txt) {
  return String(txt || '').split('\n').map(l => l.split(/\s*(?:→|->|=>|=)\s*/)).filter(x => x.length === 2 && x[0].trim() && x[1].trim()).map(([from, to]) => ({ from: from.trim(), to: to.trim() }));
}

// --- Couleurs des personnages -------------------------------------------------
// Nuancier : 3 rangées (vif, doux, sombre) + neutres
export const COLOR_PRESETS = [
  '#e5484d', '#f28c28', '#f5c542', '#a3d139', '#4cc38a', '#2bb8b0', '#4ea8de', '#3e63dd', '#7c5cff', '#a78bfa', '#ec6cb9', '#d6409f',
  '#f4a6a6', '#f8c79a', '#f9e29c', '#cfe8a3', '#a8e0c0', '#9fe0dc', '#a9d2f2', '#aab8f5', '#c9b8ff', '#e2c8f6', '#f6b8dc', '#e8c4b0',
  '#9b1c1f', '#a44c00', '#8a6d00', '#4f6b12', '#1d6b48', '#0d6460', '#1d5f8c', '#2333a0', '#4b2ea6', '#6b3fa0', '#9c2a6e', '#6d4c3d',
  '#ffffff', '#c9cdd2', '#9aa0a6', '#5f6368', '#1b1b1d'];
// Dégradés prêts à l'emploi [début, fin]
export const GRADIENTS = [['#f28c28', '#e5484d'], ['#f5c542', '#f28c28'], ['#ec6cb9', '#7c5cff'], ['#4ea8de', '#7c5cff'], ['#2bb8b0', '#4ea8de'],
  ['#4cc38a', '#2bb8b0'], ['#a3d139', '#4cc38a'], ['#e5484d', '#7c5cff'], ['#f5c542', '#ec6cb9'], ['#3e63dd', '#1b1b1d'], ['#9aa0a6', '#1b1b1d'], ['#f9e29c', '#a9d2f2']];
const hexToRgb = (h) => { const m = String(h).replace('#', '').match(/^([0-9a-f]{6}|[0-9a-f]{3})$/i); if (!m) return [128, 128, 128]; let x = m[1]; if (x.length === 3) x = x.split('').map(c => c + c).join(''); return [0, 2, 4].map(i => parseInt(x.slice(i, i + 2), 16)); };
const rgbToHex = (r) => '#' + r.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
const lum = (r) => { const c = r.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
export const contrast = (a, b) => { const x = lum(hexToRgb(a)), y = lum(hexToRgb(b)); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
// Couleur lisible sur un fond donné : on garde la teinte choisie, on l'assombrit (fond clair)
// ou l'éclaircit (fond sombre) juste assez. Ex. : un nom blanc devient gris foncé sur papier blanc.
export function readableOn(hex, bg = '#ffffff', min = 3.2) {
  let rgb = hexToRgb(hex);
  const target = lum(hexToRgb(bg)) > 0.5 ? [0, 0, 0] : [255, 255, 255];
  for (let i = 0; i < 20 && contrast(rgbToHex(rgb), bg) < min; i++) rgb = rgb.map((v, k) => v + (target[k] - v) * 0.15);
  return rgbToHex(rgb);
}
export { hexToRgb };

// Donner un morceau d'une réplique (ou d'une action) à un autre personnage — ou en faire une action.
// Le texte avant reste à sa place, le morceau devient une réplique de `target` ('action' = action),
// le texte après reste au personnage d'origine. Renvoie l'id de l'élément créé pour le morceau.
export function reassignPart(p, elId, start, end, target) {
  const els = p.elements;
  const idx = els.findIndex(e => e.id === elId);
  const e = els[idx];
  if (!e || !['dialogue', 'action'].includes(e.type)) return null;
  const text = e.text || '';
  const before = text.slice(0, start).trim(), mid = text.slice(start, end).trim(), after = text.slice(end).trim();
  if (!mid) return null;
  // personnage qui dit cette réplique (on remonte les indications)
  let ci = idx - 1;
  while (e.type === 'dialogue' && els[ci]?.type === 'paren') ci--;
  const charEl = e.type === 'dialogue' && els[ci]?.type === 'character' ? els[ci] : null;
  const orig = charEl ? charEl.charId : 'action';
  if (target === orig) return null;
  const speech = (who, t) => who === 'action' ? [el('action', t)] : [el('character', '', { charId: who }), el('dialogue', t)];
  // bloc remplacé : [personnage + indications + réplique] si rien ne reste devant, sinon la réplique seule
  let from = idx, keep = [];
  if (before) { e.text = before; from = idx + 1; }
  else if (charEl) from = ci;
  const parens = !before && charEl ? els.slice(ci + 1, idx) : [];
  const midEls = speech(target, mid);
  if (parens.length && target !== 'action') midEls.splice(1, 0, ...parens);
  const afterEls = after ? (orig === 'action' ? [el('action', after)] : speech(orig, after)) : [];
  // le morceau va au personnage qui parlait juste avant : on l'ajoute à sa réplique
  const prev = els[from - 1];
  let prevSpeaker = null;
  if (prev?.type === 'dialogue') { let k = from - 2; while (els[k]?.type === 'paren') k--; if (els[k]?.type === 'character') prevSpeaker = els[k].charId; }
  if (!before && prev && ((target === 'action' && prev.type === 'action') || (target !== 'action' && prevSpeaker === target && !parens.length))) {
    prev.text += (target === 'action' ? '\n' : ' ') + mid;
    keep = [];
    els.splice(from, idx + 1 - from, ...afterEls);
    return prev.id;
  }
  els.splice(from, before ? 0 : idx + 1 - from, ...midEls, ...afterEls);
  return midEls[midEls.length - 1].id;
}

// Recoller une réplique (ou une action) à celle d'avant, quand elle a été coupée par erreur.
// La réplique d'avant garde son personnage ; les indications « (…) » sont gardées dans le texte.
export function mergeWithPrevious(p, elId) {
  const els = p.elements;
  let idx = els.findIndex(e => e.id === elId);
  if (idx < 0) return null;
  // on travaille sur le bloc entier : [personnage, indications…, réplique]
  if (els[idx].type === 'character') { let j = idx + 1; while (els[j]?.type === 'paren') j++; if (els[j]?.type !== 'dialogue') return null; idx = j; }
  if (els[idx].type === 'paren') { let j = idx; while (els[j]?.type === 'paren') j++; if (els[j]?.type !== 'dialogue') return null; idx = j; }
  const e = els[idx];
  if (!['dialogue', 'action'].includes(e.type)) return null;
  let start = idx;
  if (e.type === 'dialogue') { while (els[start - 1]?.type === 'paren') start--; if (els[start - 1]?.type === 'character') start--; }
  const prev = els[start - 1];
  if (!prev || !['dialogue', 'action'].includes(prev.type)) return null;
  const parens = els.slice(start, idx).filter(x => x.type === 'paren').map(x => `(${x.text})`);
  prev.text = [prev.text, ...parens, e.text].filter(Boolean).join(prev.type === 'action' && e.type === 'action' ? '\n' : ' ');
  els.splice(start, idx + 1 - start);
  return prev.id;
}

// Couper une réplique (ou une action) à la position du curseur : la suite devient une nouvelle réplique
// du même personnage (qu'on peut ensuite donner à quelqu'un d'autre). Renvoie l'id du nouvel élément « personnage ».
export function splitAt(p, elId, pos) {
  const els = p.elements;
  const idx = els.findIndex(e => e.id === elId);
  const e = els[idx];
  if (!e || !['dialogue', 'action'].includes(e.type)) return null;
  const before = (e.text || '').slice(0, pos).trim(), after = (e.text || '').slice(pos).trim();
  if (!before || !after) return null;
  e.text = before;
  if (e.type === 'action') { const a = el('action', after, e.cat ? { cat: e.cat } : {}); els.splice(idx + 1, 0, a); return a.id; }
  let ci = idx - 1;
  while (els[ci]?.type === 'paren') ci--;
  const c = el('character', '', { charId: els[ci]?.type === 'character' ? els[ci].charId : null });
  els.splice(idx + 1, 0, c, el('dialogue', after, e.cat ? { cat: e.cat } : {}));
  return c.id;
}

// --- Manipuler une réplique entière (fenêtre « Réplique » de l'onglet Écrire)
// bloc d'une réplique : [personnage, indications…, réplique] ; pour une action : l'action seule
// Affichage des « REACT » (réactions) : juste avant une réplique du même personnage et courte (≤ 6 mots)
// = le ton, affiché « (sèche) » sous le prénom ; sinon = réaction muette, affichée comme une action.
// Ne change rien aux données. Renvoie Map id -> 'tone' | 'mute'.
export const TONE_MAX_WORDS = 6;
export function reactRoles(elements) {
  const roles = new Map();
  elements.forEach((e, i) => {
    if (e.type !== 'dialogue' || e.cat !== 'reaction') return;
    const nx = elements[i + 1];
    const words = (e.text || '').trim().split(/\s+/).filter(Boolean).length;
    roles.set(e.id, nx && nx.type === 'dialogue' && nx.cat !== 'reaction' && words <= TONE_MAX_WORDS ? 'tone' : 'mute');
  });
  return roles;
}

export function blockOf(p, elId) {
  const els = p.elements, idx = els.findIndex(e => e.id === elId);
  if (idx < 0) return null;
  let start = idx;
  if (els[idx].type === 'dialogue') { while (els[start - 1]?.type === 'paren') start--; if (els[start - 1]?.type === 'character') start--; }
  return { start, end: idx, el: els[idx], speaker: els[start].type === 'character' ? els[start].charId : null };
}
// texte voisin (réplique ou action) au-dessus / en dessous d'un bloc
function textAbove(p, b) { const x = p.elements[b.start - 1]; return x && ['dialogue', 'action'].includes(x.type) ? x : null; }
function textBelow(p, b) {
  const els = p.elements; let k = b.end + 1;
  if (els[k]?.type === 'character') { k++; while (els[k]?.type === 'paren') k++; }
  return els[k] && ['dialogue', 'action'].includes(els[k].type) ? els[k] : null;
}
export function neighbours(p, elId) {
  const b = blockOf(p, elId); if (!b) return {};
  const who = (x) => { if (!x) return null; if (x.type === 'action') return 'action'; return blockOf(p, x.id)?.speaker || null; };
  const up = textAbove(p, b), down = textBelow(p, b);
  return { up, down, upWho: who(up), downWho: who(down) };
}
function dropIfEmpty(p, b) { if (!(b.el.text || '').trim()) p.elements.splice(b.start, b.end + 1 - b.start); }
// le début (jusqu'à pos) part à la fin de la réplique d'au-dessus
export function moveHeadUp(p, elId, pos) {
  const b = blockOf(p, elId); if (!b) return false;
  const up = textAbove(p, b); const head = (b.el.text || '').slice(0, pos).trim();
  if (!up || !head) return false;
  up.text = [up.text, head].filter(Boolean).join(up.type === 'action' && b.el.type === 'action' ? '\n' : ' ');
  b.el.text = (b.el.text || '').slice(pos).trim();
  dropIfEmpty(p, b); return true;
}
// la fin (à partir de pos) part au début de la réplique d'en dessous
export function moveTailDown(p, elId, pos) {
  const b = blockOf(p, elId); if (!b) return false;
  const down = textBelow(p, b); const tail = (b.el.text || '').slice(pos).trim();
  if (!down || !tail) return false;
  down.text = [tail, down.text].filter(Boolean).join(down.type === 'action' && b.el.type === 'action' ? '\n' : ' ');
  b.el.text = (b.el.text || '').slice(0, pos).trim();
  dropIfEmpty(p, b); return true;
}
// effacer la réplique entière (avec son nom et ses indications)
export function deleteBlock(p, elId) { const b = blockOf(p, elId); if (!b) return false; p.elements.splice(b.start, b.end + 1 - b.start); return true; }

// --- Catégoriser une réplique : « action » (devient une indication de mise en scène) ou « réaction »
// (reste sous le personnage). Les deux s'affichent en italique. null = redevient une réplique normale.
// L'identifiant de l'élément texte est conservé (la sélection reste valable). Renvoie true si quelque chose a changé.
export function categorize(p, elId, cat) {
  const els = p.elements;
  let idx = els.findIndex(e => e.id === elId);
  if (idx < 0) return false;
  if (els[idx].type === 'character' || els[idx].type === 'paren') { let j = idx; while (['character', 'paren'].includes(els[j]?.type)) j++; if (els[j]?.type !== 'dialogue') return false; idx = j; }
  const e = els[idx];
  if (!['dialogue', 'action'].includes(e.type)) return false;
  const before = JSON.stringify(e);
  if (cat === 'action') {
    if (e.type === 'dialogue') {
      const b = blockOf(p, e.id);
      if (b.speaker) e.was = e.who = b.speaker;          // l'action reste celle de ce personnage
      const parens = els.slice(b.start, b.end).filter(x => x.type === 'paren').map(x => `(${x.text})`);
      if (parens.length) e.text = [...parens, e.text].join(' ');
      els.splice(b.start, b.end - b.start);
      e.type = 'action';
    }
    e.cat = 'action';
  } else if (cat === 'reaction' || cat == null) {
    if (e.type === 'action' && (cat === 'reaction' || e.cat === 'action')) {
      const i = els.indexOf(e);
      const who = e.who || e.was || speakerAbove(p, i);
      if (!who && cat === 'reaction') return false;           // personne à qui la donner
      if (who) { els.splice(i, 0, el('character', '', { charId: who })); e.type = 'dialogue'; }
      delete e.was;
    }
    delete e.who;
    if (cat === 'reaction') e.cat = 'reaction'; else delete e.cat;
  }
  return JSON.stringify(e) !== before;
}
// REACT : donner une réaction à un autre personnage (son prénom au-dessus change ; les autres lignes restent à l'ancien)
export function setReactor(p, elId, charId) {
  const els = p.elements, i = els.findIndex(e => e.id === elId), e = els[i];
  if (!e || e.type !== 'dialogue' || !charId) return false;
  let c = i - 1; while (['paren', 'dialogue'].includes(els[c]?.type)) c--;
  const cue = els[c]?.type === 'character' ? els[c] : null;
  if (cue && cue.charId === charId) return false;
  let j = c + 1, others = 0; while (['paren', 'dialogue'].includes(els[j]?.type)) { if (j !== i) others++; j++; }
  if (cue && !others) { cue.charId = charId; cue.ext = ''; delete cue.text; cue.text = ''; return true; }
  const tail = j - 1 - i;                                  // lignes du même personnage après la réaction
  els.splice(i, 1);
  const mine = [el('character', '', { charId }), e];
  if (cue && i === c + 1) els.splice(c, 0, ...mine);      // en tête du bloc : la réaction passe avant
  else els.splice(i, 0, ...mine, ...(tail > 0 && cue ? [el('character', '', { charId: cue.charId, ext: cue.ext || '' })] : []));
  return true;
}
// dernier personnage qui a parlé au-dessus (dans la même scène)
function speakerAbove(p, i) {
  for (let k = i - 1; k >= 0; k--) { const x = p.elements[k]; if (x.type === 'scene') return null; if (x.type === 'character' && x.charId) return x.charId; }
  return null;
}

// Un morceau sélectionné d'une réplique devient une action (sortie du dialogue) ou une réaction
// (même personnage, en italique). Le reste de la réplique est gardé avant / après. Renvoie l'id du morceau.
export function pieceAs(p, elId, start, end, cat) {
  const e = p.elements.find(x => x.id === elId);
  if (!e || !['dialogue', 'action'].includes(e.type)) return null;
  const text = e.text || '';
  if (!text.slice(start, end).trim()) return null;
  [start, end] = snapWords(text, start, end);
  if (cat === 'action' && e.type === 'dialogue') {
    const id = reassignPart(p, elId, start, end, 'action');
    const a = p.elements.find(x => x.id === id);
    if (a?.type === 'action' && a.text === text.slice(start, end).trim()) a.cat = 'action';
    return id;
  }
  // même élément, découpé en [avant] [morceau] [après]
  let midId = elId;
  if (text.slice(end).trim()) splitAt(p, elId, end);
  if (text.slice(0, start).trim()) {
    const nid = splitAt(p, elId, start);
    const i = p.elements.findIndex(x => x.id === nid);
    midId = p.elements[i].type === 'character' ? p.elements[i + 1].id : nid;
  }
  categorize(p, midId, cat);
  return midId;
}

// sélection au doigt souvent approximative : on la cale sur des mots entiers, ponctuation comprise
function snapWords(text, start, end) {
  const S = (c) => c != null && /\S/.test(c);
  while (start > 0 && S(text[start - 1]) && S(text[start])) start--;
  while (end < text.length && S(text[end - 1]) && S(text[end])) end++;
  const punct = text.slice(end).match(/^\s*[.,;:!?…»)]+/); if (punct) end += punct[0].length;
  return [start, end];
}

// « C'est une réplique » : une ligne (ou un morceau) non identifiée devient une réplique.
// Renvoie { charElId, ask } : l'élément « personnage » de la réplique, et ask = il faut choisir qui parle.
export function toReply(p, elId, start = 0, end = Infinity) {
  const els = p.elements;
  const e = els.find(x => x.id === elId);
  if (!e || !['dialogue', 'action'].includes(e.type)) return null;
  const text = e.text || '';
  end = Math.min(end, text.length);
  if (end <= start) { start = 0; end = text.length; }
  [start, end] = snapWords(text, start, end);
  const before = text.slice(0, start).trim(), mid = text.slice(start, end).trim(), after = text.slice(end).trim();
  if (!mid) return null;
  if (e.type === 'dialogue') {
    if (!before && !after) {                       // toute la réplique : on enlève ACT/REACT et on propose de vérifier qui parle
      delete e.cat; delete e.was;
      const b = blockOf(p, e.id), c = els[b.start];
      return c.type === 'character' ? { charElId: c.id, ask: !c.charId } : null;
    }
    if (after) splitAt(p, elId, end);
    if (!before) { delete e.cat; const b = blockOf(p, e.id), c = els[b.start]; return c.type === 'character' ? { charElId: c.id, ask: true } : null; }
    const cid = splitAt(p, elId, start);
    const ci = els.findIndex(x => x.id === cid);
    els[ci].charId = null; delete els[ci + 1].cat;
    return { charElId: cid, ask: true };
  }
  // action -> réplique (le personnage d'origine revient s'il est connu)
  const i = els.indexOf(e);
  const c = el('character', '', { charId: (!before && !after && e.was) || null });
  const d = el('dialogue', mid);
  const out = [];
  if (before) out.push(el('action', before, e.cat ? { cat: e.cat } : {}));
  out.push(c, d);
  if (after) out.push(el('action', after, e.cat ? { cat: e.cat } : {}));
  els.splice(i, 1, ...out);
  return { charElId: c.id, ask: !c.charId };
}

// --- Dupliquer / supprimer (menu de l'appui long) ---------------------------
const cloneEl = (e) => ({ ...JSON.parse(JSON.stringify(e)), id: uid('e_') });
// Réplique (nom + indications + texte) ou action : la copie est placée juste après. Renvoie l'id du texte copié.
export function duplicateBlock(p, elId) {
  const b = blockOf(p, elId); if (!b) return null;
  const copy = p.elements.slice(b.start, b.end + 1).map(cloneEl);
  p.elements.splice(b.end + 1, 0, ...copy);
  return copy[copy.length - 1].id;
}
// Scène entière (en-tête + tout son contenu + notes), copiée juste après elle. Renvoie l'id du nouvel en-tête.
export function duplicateScene(p, sceneId) {
  const s = scenesOf(p).find(x => x.id === sceneId); if (!s) return null;
  const copy = p.elements.slice(s.start, s.end + 1).map(cloneEl);
  p.elements.splice(s.end + 1, 0, ...copy);
  if (p.sceneNotes?.[sceneId]) p.sceneNotes[copy[0].id] = p.sceneNotes[sceneId];
  return copy[0].id;
}
export function deleteScene(p, sceneId) {
  const s = scenesOf(p).find(x => x.id === sceneId); if (!s) return false;
  p.elements.splice(s.start, s.end - s.start + 1);
  if (p.sceneNotes) delete p.sceneNotes[sceneId];
  return true;
}
