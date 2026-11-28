// « Coller un texte » : transformer un bloc de texte (transcription, script sans noms…) en scénario,
// en attribuant chaque phrase à un personnage façon jeu « Qui parle ? ».
// Partie logique (sans interface) : testable avec Node.
import { el, norm, findCharacterByName, formatSceneHeading } from './model.js';

const SCENE_RE = /^(int|ext|int\.?\s*\/\s*ext|ext\.?\s*\/\s*int|i\/e|intérieur|interieur|extérieur|exterieur)\b[.\s]/i;
const PAREN_RE = /^\(([^()]{1,80})\)$/;
// « LUCAS : texte », « Lucas — texte », « Lucas. texte » (seulement si Lucas est un personnage connu)
const NAMED_RE = /^([A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ'’ -]{0,24}?)\s*(?::|：|—|–)\s*(.+)$/;
const NAMED_DOT_RE = /^([A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ'’-]{0,24})\.\s+(.+)$/;   // « Emma, regarde-moi » : on lui parle, ce n'est pas elle
const DASH_RE = /^[—–-]\s*/;          // tiret de dialogue (roman) : nouvelle réplique

// Découpe une ligne en phrases (sans rien reformuler).
export function sentencesOf(line) {
  const out = line.split(/(?<=[.!?…»])\s+(?=[«"“—–-]?\s*[A-ZÀ-ÖØ-Þ0-9])/u).map(s => s.trim()).filter(Boolean);
  return out.length ? out : [line.trim()];
}

// Texte collé -> éléments à attribuer.
// item = { id, text, kind: 'line' | 'scene' | 'paren', who: charId | 'action' | null, auto: bool, para: n }
export function splitPasted(text, project, { bySentence = true } = {}) {
  const items = [];
  let seq = 0, para = 0, pendingName = null;
  const push = (o) => items.push({ id: 'i' + (seq++), who: null, auto: false, para, ...o });
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
  // un prénom écrit en minuscules (« Lucas : … ») est retenu s'il revient au moins deux fois
  const seen = {};
  for (const l of lines) { const m = l.trim().replace(/\*\*/g, '').match(NAMED_RE); if (m) { const k = norm(m[1]); seen[k] = (seen[k] || 0) + 1; } }
  for (let raw of lines) {
    const line = raw.replace(/\*\*|__/g, '').replace(/\s+/g, ' ').trim();
    if (!line) { para++; pendingName = null; continue; }
    if (SCENE_RE.test(line)) { push({ kind: 'scene', text: formatSceneHeading(line) || line.toUpperCase() }); para++; continue; }
    const pm = line.match(PAREN_RE);
    if (pm) { push({ kind: 'paren', text: pm[1].trim() }); continue; }
    // Format scénario : « LUCAS » seul sur sa ligne, réplique à la ligne suivante
    if (/^[A-ZÀ-ÖØ-Þ][A-ZÀ-ÖØ-Þ'’ -]{0,24}$/.test(line) && line.split(' ').length <= 3 && !/[.!?]$/.test(line)) { pendingName = line; continue; }
    let who = null, body = line;
    const m = line.match(NAMED_RE) || (line.match(NAMED_DOT_RE)?.[1] && findCharacterByName(project, line.match(NAMED_DOT_RE)[1]) ? line.match(NAMED_DOT_RE) : null);
    // un nom n'est retenu que s'il est en MAJUSCULES (« LUCAS : ») ou déjà connu : « Il dit : viens » reste du texte
    const isName = (n) => n.split(/\s+/).length <= 3 && (/^[A-ZÀ-ÖØ-Þ'’ -]+$/.test(n) || !!findCharacterByName(project, n) || (/^[A-ZÀ-ÖØ-Þ]/.test(n) && seen[norm(n)] >= 2));
    if (m && isName(m[1].trim())) { who = m[1].trim(); body = m[2].trim(); }
    else if (pendingName) who = pendingName;
    pendingName = null;
    const dash = DASH_RE.test(body);
    body = body.replace(DASH_RE, '');
    const parts = bySentence ? sentencesOf(body) : [body];
    parts.forEach((s, k) => push({ kind: 'line', text: s, name: who || null, newTurn: k === 0 && (dash || !!who) }));
    if (!bySentence || parts.length) para++;
  }
  return items;
}

// Applique les prénoms trouvés dans le texte (« LUCAS : … ») : crée les personnages au besoin.
export function applyNames(items, project, addChar) {
  for (const it of items) {
    if (it.kind !== 'line' || !it.name) continue;
    const c = findCharacterByName(project, it.name) || addChar(it.name);
    if (c) { it.who = c.id; it.auto = true; }
  }
  // une phrase sans prénom qui suit, dans le même paragraphe, une phrase attribuée : même personne
  for (let i = 1; i < items.length; i++) {
    const a = items[i - 1], b = items[i];
    if (b.kind === 'line' && !b.who && !b.newTurn && a.kind === 'line' && a.auto && a.para === b.para) { b.who = a.who; b.auto = true; }
  }
  return items;
}

// Personnages nommés dans une phrase (« Emma, regarde-moi » : ce n'est probablement pas Emma qui parle).
function addressed(project, text) {
  const t = ' ' + norm(text) + ' ';
  return project.characters.filter(c => [c.name, ...(c.aliases || [])].some(n => { const k = norm(n); return k && t.includes(' ' + k + ' '); })).map(c => c.id);
}

// Suggestion pour l'élément i : alternance des deux derniers personnages, en évitant celui qu'on interpelle.
export function suggest(items, i, project) {
  const chars = project.characters.map(c => c.id);
  if (!chars.length) return null;
  const it = items[i];
  const prev = [];
  for (let k = i - 1; k >= 0 && prev.length < 4; k--) {
    const o = items[k];
    if (o.kind === 'scene') break;
    if (o.kind === 'line' && o.who && o.who !== 'action' && prev[prev.length - 1] !== o.who) prev.push(o.who);
  }
  const avoid = new Set(addressed(project, it.text));
  const before = items[i - 1];
  // même paragraphe que la phrase précédente, sans tiret : probablement la même personne
  if (before?.kind === 'line' && before.who && before.para === it.para && !it.newTurn && !avoid.has(before.who)) return before.who;
  // alternance A-B-A ; si l'on interpelle A, c'est sans doute B qui continue (plutôt qu'un personnage absent de la scène)
  if (prev[1] && avoid.has(prev[1]) && prev[0] && !avoid.has(prev[0])) return prev[0];
  const order = [prev[1], ...prev.slice(2), ...chars.filter(c => !prev.includes(c)), prev[0]].filter(Boolean);
  return order.find(c => !avoid.has(c)) || order[0] || chars[0];
}

// Éléments attribués -> éléments du scénario. Les phrases consécutives d'un même personnage forment une réplique.
export function buildElements(items) {
  const out = [];
  let speaker = null, dlg = null, act = null, paren = null;
  // une indication « (un temps) » va devant la réplique qui suit ; sans réplique derrière, elle devient une action
  const flushParen = () => { if (paren != null) { out.push(el('action', `(${paren})`)); paren = null; } };
  for (const it of items) {
    if (it.kind === 'scene') { flushParen(); out.push(el('scene', it.text)); speaker = dlg = act = null; continue; }
    if (it.kind === 'paren') { flushParen(); paren = it.text; continue; }
    if (!it.who || it.who === 'action') {
      flushParen();
      if (act) act.text += ' ' + it.text; else { act = el('action', it.text); out.push(act); }
      speaker = dlg = null; continue;
    }
    act = null;
    if (it.who !== speaker) { out.push(el('character', '', { charId: it.who })); speaker = it.who; dlg = null; }
    if (paren != null) { out.push(el('paren', paren)); paren = null; dlg = null; }
    if (dlg) dlg.text += ' ' + it.text; else { dlg = el('dialogue', it.text); out.push(dlg); }
  }
  flushParen();
  return out;
}

// Petites statistiques pour l'écran de fin.
export function stats(items, elements) {
  const per = {};
  for (const it of items) if (it.kind === 'line' && it.who && it.who !== 'action') per[it.who] = (per[it.who] || 0) + it.text.split(/\s+/).length;
  return { phrases: items.filter(i => i.kind === 'line').length, repliques: elements.filter(e => e.type === 'character').length, words: per };
}

// Script déjà analysé (noms reconnus) -> éléments du jeu, déjà attribués : le jeu sert alors à corriger.
export function itemsFromParsed(parsed, project, addChar, { bySentence = true } = {}) {
  const items = [];
  let seq = 0, para = 0, who = null;
  const push = (o) => items.push({ id: 'i' + (seq++), who: null, auto: false, para, ...o });
  for (const e of parsed.elements) {
    if (e.type === 'scene') { push({ kind: 'scene', text: e.text }); para++; who = null; continue; }
    if (e.type === 'character') { const c = findCharacterByName(project, e.name) || addChar(e.name); who = c?.id || null; para++; continue; }
    if (e.type === 'paren') { push({ kind: 'paren', text: e.text }); continue; }
    if (e.type === 'dialogue') { (bySentence ? sentencesOf(e.text) : [e.text]).forEach((s, k) => push({ kind: 'line', text: s, who, auto: !!who, newTurn: k === 0 })); continue; }
    para++; who = null;
    for (const t of String(e.text).split('\n')) if (t.trim()) push({ kind: 'line', text: t.trim(), who: 'action', auto: true, newTurn: true });
    para++;
  }
  return items;
}
