// « Coller un script » : reconnaît un script déjà écrit (le vôtre, celui d'une IA, un PDF copié…)
// et le transforme en scénario : scènes, personnages (avec leur couleur), répliques, indications, actions.
// Formats acceptés, même mélangés :
//   LUCAS : Salut.        Lucas : Salut.        **LUCAS** — Salut.      LUCAS (souriant) : Salut.
//   LUCAS                 (nom seul sur sa ligne, réplique en dessous — format scénario classique)
//   Salut.
//   INT. CUISINE — NUIT   Scène 2 : Intérieur bar, soir      ## SCÈNE 3        FONDU AU NOIR.
import { el, norm, findCharacterByName, formatSceneHeading } from './model.js';

const SCENE_RE = /^(int|ext|int\.?\s*\/\s*ext|ext\.?\s*\/\s*int|i\/e|intérieur|interieur|extérieur|exterieur)\b[.\s:—–-]/i;
const SCENE_NUM_RE = /^(?:sc[eè]ne|s[ée]quence|seq\.?)\s*(?:n[°o]\s*)?\d+\s*[:.—–-]?\s*(.*)$/i;
const TRANS_RE = /^(?=.*\b(FONDU|CUT|COUPE|FADE|ENCHA[ÎI]N|NOIR|SMASH|RETOUR|FIN)\b)[A-ZÀ-Þ0-9 .,'’-]+[:.]?$/;
const EXT_RE = /^(v\.?o\.?|o\.?s\.?|o\.?c\.?|off|voix off|hors champ|h\.?c\.?|cont'?d?|suite|au t[ée]l[ée]phone|v\.?f\.?)$/i;
const NAME_CHARS = /^[A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ'’. -]{0,28}$/;
// lignes « Mot : … » qui ne sont pas des personnages
const NOT_NAMES = new Set(['note', 'notes', 'nb', 'titre', 'title', 'auteur', 'auteurs', 'personnages', 'personnage', 'lieu', 'lieux', 'decor', 'durée', 'duree', 'resume', 'synopsis', 'pitch',
  'logline', 'genre', 'scene', 'acte', 'sequence', 'exemple', 'remarque', 'attention', 'important', 'objectif', 'contexte', 'ambiance', 'musique', 'son', 'plan', 'image', 'action',
  'description', 'didascalie', 'indication', 'indications', 'il dit', 'elle dit', 'ils disent', 'il repond', 'elle repond', 'on entend', 'version', 'format', 'fin', 'date', 'heure', 'moment', 'temps']);
const nameKey = (n) => norm(n).replace(/\.$/, '');

// Nettoie le Markdown et les puces : « **LUCAS** », « ## Scène 2 », « > texte », « • ».
function clean(raw) {
  let l = raw.replace(/ /g, ' ').replace(/\s+/g, ' ').trim();
  let header = false;
  if (/^#{1,6}\s/.test(l)) { header = true; l = l.replace(/^#{1,6}\s*/, ''); }
  l = l.replace(/^>\s*/, '').replace(/^[•▪●◦]\s*/, '').replace(/\*\*|__/g, '');
  const it = l.match(/^[*_]([^*_].*?)[*_]$/);              // *(il sourit)* ou _texte_ : ligne en italique
  if (it) l = it[1].trim();
  return { l, header, italic: !!it };
}

// « LUCAS (off) : texte » -> { name, ext, paren, body }
function inline(l) {
  const m = l.match(/^([^:—–()]{1,30}?)\s*(?:\(([^()]{1,40})\))?\s*(?::|：|—|–)\s*(.*)$/);
  if (!m) return null;
  const name = m[1].trim().replace(/^[-*]\s*/, '');
  if (!NAME_CHARS.test(name) || name.split(/\s+/).length > 4) return null;
  const inner = (m[2] || '').trim();
  return { name, ext: EXT_RE.test(inner) ? inner.toUpperCase() : '', paren: inner && !EXT_RE.test(inner) ? inner : '', body: m[3].trim() };
}

// « LUCAS » / « LUCAS (V.O.) » / « LUCAS : » seul sur une ligne
function cue(l) {
  const m = l.replace(/\s*:$/, '').match(/^([A-ZÀ-ÖØ-Þ][A-ZÀ-ÖØ-Þ'’. -]{0,28}?)\s*(?:\(([^()]{1,40})\))?$/);
  if (!m || m[1].split(/\s+/).length > 4 || /[.!?]$/.test(m[1]) && !/^[A-Z]\.$/.test(m[1].split(' ')[0])) return null;
  const inner = (m[2] || '').trim();
  return { name: m[1].trim(), ext: EXT_RE.test(inner) ? inner.toUpperCase() : '', paren: inner && !EXT_RE.test(inner) ? inner : '' };
}

const isUpper = (s) => s === s.toUpperCase() && /[A-ZÀ-Þ]/.test(s);

// Texte -> éléments. Les personnages sont désignés par `name` (créés seulement à l'insertion).
export function parseScript(text, project = { characters: [] }) {
  const rows = String(text || '').replace(/\r\n?/g, '\n').split('\n').map(clean);
  // 1er passage : quels « Nom : » reviennent souvent ? (un prénom en minuscules n'est retenu que s'il revient)
  const count = {};
  for (const r of rows) { const m = inline(r.l); if (m) { const k = nameKey(m.name); count[k] = (count[k] || 0) + 1; } }
  const inlineLines = Object.entries(count).filter(([k, n]) => !NOT_NAMES.has(k)).reduce((a, [, n]) => a + n, 0);
  const accept = (name) => {
    const k = nameKey(name);
    if (!k || NOT_NAMES.has(k) || /^\d/.test(k)) return false;
    if (findCharacterByName(project, name)) return true;
    if (isUpper(name.replace(/[^A-Za-zÀ-ÿ]/g, ''))) return true;
    return /^[A-ZÀ-Þ]/.test(name) && ((count[k] || 0) >= 2 || inlineLines >= 3);
  };

  const out = [];
  let speaker = null;          // personnage dont on lit la réplique (format « nom seul sur sa ligne »)
  let lastName = null;         // dernier personnage ayant parlé (pour ne pas répéter son nom)
  const say = (name, ext, paren, body) => {
    const last = out[out.length - 1];
    const same = nameKey(name) === nameKey(lastName || '') && last && (last.type === 'dialogue' || last.type === 'paren') && !ext;
    if (!same) out.push(el('character', '', { name, ext }));
    if (paren) out.push(el('paren', paren));
    if (body) {
      const prev = out[out.length - 1];
      if (same && !paren && prev.type === 'dialogue') prev.text += ' ' + body; else out.push(el('dialogue', body));
    }
    lastName = name;
  };
  const action = (t) => { const last = out[out.length - 1]; if (last?.type === 'action' && !last.gap) last.text += '\n' + t; else out.push(el('action', t)); lastName = null; };

  for (let i = 0; i < rows.length; i++) {
    const { l, header, italic } = rows[i];
    if (!l || /^(-{3,}|\*{3,}|_{3,}|={3,})$/.test(l)) { speaker = null; const last = out[out.length - 1]; if (last) last.gap = true; continue; }
    // en-têtes de scène
    const sn = l.match(SCENE_NUM_RE);
    if (SCENE_RE.test(l) || sn) {
      const rest = sn ? sn[1].trim() : l;
      out.push(el('scene', rest ? (formatSceneHeading(rest) || rest.toUpperCase()) : l.toUpperCase()));
      speaker = lastName = null; continue;
    }
    if (header) { if (!out.length && !speaker) continue; speaker = null; out.push(el('scene', formatSceneHeading(l) || l.toUpperCase())); lastName = null; continue; }
    if (TRANS_RE.test(l) && !cue(l)?.paren && (l.endsWith(':') || l.split(' ').length >= 2)) { out.push(el('transition', l.replace(/\.$/, ''))); speaker = lastName = null; continue; }
    // indication seule « (un temps) »
    const pm = l.match(/^\(([^()]{1,120})\)$/);
    if (pm) {
      if (speaker || (lastName && out[out.length - 1]?.type === 'dialogue' && !out[out.length - 1].gap)) { out.push(el('paren', pm[1].trim())); continue; }
      const nx = rows.slice(i + 1).find(r => r.l)?.l || '';
      const ni = inline(nx);
      if (ni && accept(ni.name)) { rows[i + 1 + rows.slice(i + 1).findIndex(r => r.l)].pre = pm[1].trim(); continue; }
      action(`(${pm[1].trim()})`); continue;
    }
    // « LUCAS : réplique »
    const m = !italic && inline(l);
    if (m && accept(m.name)) {
      speaker = null;
      if (!m.body) { speaker = m.name; say(m.name, m.ext, m.paren || rows[i].pre, ''); continue; }
      say(m.name, m.ext, m.paren || rows[i].pre || '', m.body.replace(/^[«"“]\s*|\s*[»"”]$/g, '')); continue;
    }
    // « LUCAS » seul sur sa ligne, suivi d'une réplique
    const c = !italic && cue(l);
    const next = rows[i + 1]?.l;
    if (c && next && !SCENE_RE.test(next) && accept(c.name) && !TRANS_RE.test(l)) { speaker = c.name; say(c.name, c.ext, c.paren, ''); continue; }
    if (speaker && !italic) {
      const last = out[out.length - 1];
      if (last.type === 'dialogue') last.text += ' ' + l; else out.push(el('dialogue', l));
      continue;
    }
    action(l);
  }
  out.forEach(e => delete e.gap);
  // une ligne de personnage sans rien derrière n'a pas de sens
  const elements = out.filter((e, k) => e.type !== 'character' || ['dialogue', 'paren'].includes(out[k + 1]?.type));
  const names = [];
  for (const e of elements) if (e.type === 'character' && !names.some(n => nameKey(n) === nameKey(e.name))) names.push(e.name);
  const dashLines = elements.filter(e => e.type === 'action' && /^[—–-]\s|^[«"“]/m.test(e.text)).length;
  return {
    elements, names, dashLines,
    replies: elements.filter(e => e.type === 'character').length,
    scenes: elements.filter(e => e.type === 'scene').length,
  };
}

// Crée les personnages manquants et relie les répliques à leur fiche (couleur, renommage global).
export function materialize(parsed, project, addChar) {
  const created = [];
  const els = parsed.elements.map(e => {
    if (e.type !== 'character') return e;
    let c = findCharacterByName(project, e.name);
    if (!c) { c = addChar(e.name); if (c) created.push(c); }
    const { name, ...rest } = e;
    return { ...rest, charId: c?.id || null, text: c ? '' : name.toUpperCase() };
  });
  return { elements: els, created };
}
