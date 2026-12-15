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
  // « LUCAS<tab>Salut » (copié d'un tableau) : la tabulation sépare le nom de la réplique
  let l = raw.replace(/^([^\t:]{1,30})\t+(?=\S)/, '$1 : ').replace(/ /g, ' ').replace(/\s+/g, ' ').trim();
  let header = false;
  if (/^#{1,6}\s/.test(l)) { header = true; l = l.replace(/^#{1,6}\s*/, ''); }
  l = l.replace(/^>\s*/, '').replace(/^[•▪●◦]\s*/, '').replace(/\*\*|__/g, '');
  l = l.replace(/^\d{1,4}\s*[.)]\s+(?=\S)/, '');                     // « 12. LUCAS : … » (lignes numérotées)
  l = l.replace(/^[-–—]\s+(?=[A-Za-zÀ-ÿ][^:]{0,30}\s*(?:\([^()]*\))?\s*:)/, ''); // « - Lucas : … »
  const it = l.match(/^[*_]([^*_].*?)[*_]$/) || l.match(/^\*\s+(\S.*)$/);   // *(il sourit)*, _texte_ ou « * texte » : action en italique
  if (it) l = it[1].trim();
  // numéro de plan en tête de ligne : « [7] … », « [14 bis] »
  let shot = null;
  const sm = l.match(/^\[\s*(\d+[^\]]{0,10})\s*\]\s*/);
  if (sm) { shot = sm[1].trim(); l = l.slice(sm[0].length); }
  // ligne caméra : « CAM — … », « CAM : … »
  const cm = l.match(/^CAM\s*[—–:\-]\s*(\S.*)$/i);
  if (cm) return { l: cm[1].trim(), header, italic: false, mark: 'cam', shot };
  // « ACT (AMANDINE) : … » ou « ACT · AMANDINE : … » : action de ce personnage
  const aw = l.match(/^ACT\s*(?:\(\s*([^()]{1,30}?)\s*\)|[·•]\s*([^:：—–]{1,30}?))\s*[:：—–-]\s*(\S.*)$/);
  if (aw) return { l: aw[3].trim(), header, italic: false, mark: 'action', actor: (aw[1] || aw[2]).trim(), shot };
  // sigles écrits devant la ligne : « ACT : … », « REACT : … », « [ACT] … »
  const mk = l.match(/^\[?\s*(ACT|REACT)\s*\]?\s*[:：—–-]?\s+(\S.*)$/);
  let mark = null;
  if (mk && (mk[0].startsWith('[') || /^(ACT|REACT)\s*[:：—–-]/.test(l))) { mark = mk[1] === 'ACT' ? 'action' : 'reaction'; l = mk[2].trim(); }
  return { l, header, italic: !!it, mark, shot };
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

// Forme d'un prénom : « Lucas », « Jean-Pierre », « La mère », « L’inconnu », « Mme Dupont », « Le Grand Lucas »
const PRONOUNS = new Set(['il', 'elle', 'on', 'je', 'j', 'tu', 'nous', 'vous', 'ils', 'elles', 'ce', 'c', 'ca', 'cela', 'et', 'mais', 'puis', 'alors', 'donc', 'quand', 'si', 'oui', 'non', 'bon', 'ah', 'oh', 'eh', 'hein', 'voila', 'voici', 'ici', 'la-bas', 'pourquoi', 'comment', 'qui', 'quoi']);
const ARTICLES = /^(le|la|les|l['’]|un|une|mon|ma|mes|son|sa|ses|notre|votre|leur|m\.|mme|mlle|dr|docteur|madame|monsieur|maitre|maître|tante|oncle|papa|maman|petit|petite|vieux|vieille|jeune)$/i;
export function looksLikeName(n) {
  const w = n.trim().split(/\s+/);
  if (!w[0] || w.length > 4 || !/^[A-ZÀ-Þ]/.test(w[0])) return false;
  if (PRONOUNS.has(norm(w[0]).replace(/['’].*$/, ''))) return false;
  if (/^l['’]/i.test(w[0]) && w.length === 1) return /^l['’][a-zà-ÿ]{2,}/i.test(w[0]);
  if (w.length === 1) return true;
  if (ARTICLES.test(w[0]) || /^l['’]/i.test(w[0])) return w.slice(1).every(x => /^[A-Za-zÀ-ÿ'’-]{2,}$/.test(x)) && w.length <= 3;
  return w.every(x => /^[A-ZÀ-Þ]/.test(x) || /^(de|du|des|d['’].+|von|van|le|la|el|al)$/i.test(x));
}

// « Lucas » / « Lucas (off) » seul sur sa ligne, en minuscules
function lowCue(l) {
  const m = l.replace(/\s*:$/, '').match(/^([^()]{1,30}?)\s*(?:\(([^()]{1,40})\))?$/);
  if (!m || !looksLikeName(m[1]) || /[.!?,;]$/.test(m[1])) return null;
  const inner = (m[2] || '').trim();
  return { name: m[1].trim(), ext: EXT_RE.test(inner) ? inner.toUpperCase() : '', paren: inner && !EXT_RE.test(inner) ? inner : '' };
}

// Une ligne de dialogue contient presque toujours « je / tu / on / mon / ton… », un « ? » ou un « ! ».
// Une didascalie (« IL COMMENCE À CRIER. », « LE TÉLÉPHONE SONNE. », « MARIUS SORT SON ARME. ») n'en a pas.
const SPEECH_WORDS = /(^|[^\p{L}])(?:[jtm]['’]|y ?a\b|(?:je|tu|te|toi|moi|me|mon|ma|mes|ton|ta|tes|nous|vous|votre|vos|notre|nos|on|mec|hein|ouais|bah|ben|putain|merde|ok|okay|oui|non|salut|eh|ah|oh|man|wesh|frérot|gars|allez|viens|regarde|attends|écoute|ecoute|stp|svp)(?=$|[^\p{L}]))/iu;
const looksSpoken = (l) => /[?!]/.test(l) || SPEECH_WORDS.test(l);
function isStage(l, names) {
  const k = norm(l);
  // « Marius soupire et regarde… » : le prénom puis un verbe, sans « ? » ni « ! » : c'est une action (pas « Marius, viens. »)
  if (!/[?!]/.test(l) && !/[«"“—–]/.test(l) && /^\p{Lu}/u.test(l) && /[.…]$/.test(l) && names.some(n => { const x = nameKey(n); return x && k.startsWith(x + ' ') && /^\p{Ll}/u.test(l.slice(x.length).trim()); })) return true;
  if (looksSpoken(l)) return false;
  if (names.some(n => { const x = nameKey(n); return x && (k.startsWith(x + ' ') || k.startsWith(x + ',')); })) return true;   // « MARIUS SORT SON ARME »
  return /^(il|elle|ils|elles|le|la|les|l['’]|un|une|des|du|soudain|plus tard|regard|silence|noir|temps|pause|on entend)\b/i.test(norm(l).replace(/’/g, "'")) && /[.…]$/.test(l);
}

// ——— Détection automatique, sur l'appareil, sans IA : CAM / REACT / ACT ———
// Vocabulaire de tournage : une ligne qui en parle est une ligne Cam.
const CAM_RE = /(^|[^\p{L}])(?:(?:très |tres )?gros plans?|plans? (?:large|larges|serré|serre|serrés|moyen|américain|americain|rapproché|rapproche|d['’]ensemble|séquence|sequence|fixe|poitrine|taille|subjectif|aérien|aerien|large)|insert|travellings?|slider|panoramique|pano|whip(?: pan)?|zoom|dézoom|dezoom|drone|steadicam|gimbal|caméra|camera|cam |contre-?plongée|contre-?plongee|plong[ée]e(?! dans)|focale|\d{2,3} ?mm|probe|macro|packshot|pack-shot|carton (?:de fin|final)|end ?card|champ[- ]contre-?champ|en amorce|cadrage|cadre serré|ralenti|slow[- ]?motion|time-?lapse|top shot|grand[- ]angle|téléobjectif|dolly|grue|caméra (?:à l['’]épaule|épaule)|handheld|pov|plan subjectif|over the shoulder|split screen|rack focus|bascule de point|mise au point)(?=$|[^\p{L}])/iu;
// Verbes de réaction : le personnage réagit à ce qu'on vient de lui dire.
const REACT_RE = /^(?:se fige|se crispe|se tend|se raidit|se tait|se mord la lèvre|se décompose|se decompose|sourit|souris|soupire|rougit|rit|ricane|pouffe|glousse|grimace|sursaute|recule|tressaille|blêmit|blemit|pâlit|palit|déglutit|deglutit|acquiesce|hésite|hesite|tique|frissonne|hausse (?:les|un) sourcils?|hausse les épaules|hausse les epaules|baisse les yeux|baisse la tête|lève les yeux|leve les yeux|roule des yeux|écarquille|ecarquille|cligne|détourne (?:le regard|les yeux)|detourne (?:le regard|les yeux)|fronce les sourcils|hoche la tête|hoche la tete|secoue la tête|secoue la tete|éclate (?:de rire|en sanglots)|eclate (?:de rire|en sanglots)|fond en larmes|marque (?:une|un) (?:pause|temps)|reste (?:silencieu|muet|bouche bée|figé|fige|sans voix|interdit|bloqué)|la regarde|le regarde|les regarde|le fixe|la fixe|le dévisage|la dévisage|n['’]en revient pas|lève un sourcil|serre les dents|serre la mâchoire|ferme les yeux|prend une inspiration|inspire|expire|avale sa salive|s['’]étrangle|s['’]etrangle|s['’]esclaffe|se renfrogne|se rembrunit|bougonne|lâche un soupir)\b/iu;
const escRe = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Sujet de la ligne : un personnage connu (« Amandine se fige. », « FLORE SOURIT. »), ou « Il / Elle » qui renvoie au dernier qui a parlé.
function subjectOf(text, names, lastSpk) {
  const t = text.trim();
  for (const n of [...names].sort((a, b) => b.length - a.length)) { const m = t.match(new RegExp('^' + escRe(n) + '\\s+(.*)$', 'iu')); if (m) return { name: n, rest: m[1] }; }
  const m = t.match(/^(?:il|elle)\s+(.*)$/iu);
  if (m && lastSpk) return { name: lastSpk, rest: m[1], pron: true };
  return null;
}
// Classe une ligne de description : 'cam' | 'react' | 'act' | '' (description simple)
export function classifyLine(text, names = [], lastSpk = null) {
  const t = (text || '').trim();
  if (!t || /[?!]/.test(t) && !CAM_RE.test(t)) return { kind: '' };
  if (CAM_RE.test(t)) return { kind: 'cam' };
  const sub = subjectOf(t, names, lastSpk);
  if (sub && REACT_RE.test(sub.rest) && t.split(/\s+/).length <= 14) return { kind: 'react', name: sub.name };
  if (sub && !sub.pron) return { kind: 'act', name: sub.name };
  return { kind: '' };
}
function detectKinds(out, names) {
  let lastSpk = null;
  for (let k = 0; k < out.length; k++) {
    const e = out[k];
    if (e.type === 'character') { lastSpk = e.name; continue; }
    if (e.type === 'scene') { lastSpk = null; continue; }
    if (e.type !== 'action' || e.cat) continue;               // ce que tu as marqué toi-même (ACT :, CAM —) n'est jamais changé
    // plusieurs lignes de description à la suite : séparées si elles ne sont pas du même genre (Cam, réaction, action…)
    let parts = e.text.split('\n').map(x => x.trim()).filter(Boolean);
    // une seule ligne (souvent le cas d'un PDF, qui recolle les paragraphes) : on regarde phrase par phrase
    if (parts.length === 1) parts = parts[0].split(/(?<=[.!?…])\s+(?=[A-ZÀ-ÝŒ«"—])/u);
    if (parts.length > 1 && new Set(parts.map(x => classifyLine(x, names, lastSpk).kind)).size > 1) {
      out.splice(k, 1, ...parts.map((x, j) => ({ ...e, id: e.id + (j ? 'p' + j : ''), text: x }))); k--; continue;
    }
    const r = classifyLine(e.text, names, lastSpk);
    if (r.kind === 'cam') { out[k] = { ...e, type: 'cam' }; }
    else if (r.kind === 'react') { out.splice(k, 1, { ...e, type: 'character', name: r.name, ext: '', text: '' }, { ...e, id: e.id + 'r', type: 'dialogue', cat: 'reaction' }); k++; lastSpk = r.name; }
    else if (r.kind === 'act') { e.cat = 'action'; if (r.name) e.whoName = r.name; }
  }
}

const isUpper = (s) => s === s.toUpperCase() && /[A-ZÀ-Þ]/.test(s);

// Texte -> éléments. Les personnages sont désignés par `name` (créés seulement à l'insertion).
// extra : noms donnés par l'utilisateur (« Personnages : Lucas, Emma » ou ajoutés à la main), ignore : noms refusés
export function parseScript(text, project = { characters: [] }, { extra = [], ignore = [] } = {}) {
  const ign = new Set(ignore.map(nameKey));
  const rows = String(text || '').replace(/\r\n?/g, '\n').split('\n').map(clean);
  // 1er passage : quels « Nom : » reviennent souvent ? (un prénom en minuscules n'est retenu que s'il revient)
  const count = {};
  for (const r of rows) { const m = inline(r.l); if (m) { const k = nameKey(m.name); count[k] = (count[k] || 0) + 1; } }
  const inlineLines = Object.entries(count).filter(([k, n]) => !NOT_NAMES.has(k)).reduce((a, [, n]) => a + n, 0);
  const filled = rows.filter(r => r.l).length;
  const dialogLike = filled <= 2 && inlineLines >= 1;   // une seule réplique collée
  const accept = (name) => {
    const k = nameKey(name);
    if (!k || NOT_NAMES.has(k) || ign.has(k) || /^\d/.test(k)) return false;
    if (findCharacterByName(project, name)) return true;
    if (isUpper(name.replace(/[^A-Za-zÀ-ÿ]/g, ''))) return true;
    if (extra.some(x => nameKey(x) === k)) return true;
    // « Lucas : salut » : retenu si cela ressemble à un prénom et que le texte est fait de répliques
    return looksLikeName(name) && ((count[k] || 0) >= 2 || inlineLines >= 2 || dialogLike);
  };
  // « Lucas » seul sur sa ligne (en minuscules), suivi d'une réplique : retenu s'il y a au moins 2 blocs de ce genre
  const cueCount = {};
  rows.forEach((r, i) => { const n = r.l; if (n && rows[i + 1]?.l && (!i || !rows[i - 1].l) && looksLikeName(n.replace(/\s*:$/, '')) && n.split(' ').length <= 3 && !/[.!?,;]$/.test(n)) { const k = nameKey(n.replace(/\s*:$/, '')); cueCount[k] = (cueCount[k] || 0) + 1; } });
  const cueBlocks = Object.values(cueCount).reduce((a, b) => a + b, 0);
  const acceptCue = (name) => accept(name) || (looksLikeName(name) && !NOT_NAMES.has(nameKey(name)) && cueBlocks >= 2 && Object.keys(cueCount).length >= 2 && cueCount[nameKey(name)] >= 1);
  // « Lucas. Salut. » : retenu seulement si le prénom revient ainsi plusieurs fois (ou est connu)
  const dotCount = {};
  for (const r of rows) { const m = r.l.match(/^([A-ZÀ-Þ][a-zà-ÿ'’-]{1,20})\.\s+(\S.*)$/); if (m && looksLikeName(m[1])) dotCount[nameKey(m[1])] = (dotCount[nameKey(m[1])] || 0) + 1; }
  const dotNames = Object.entries(dotCount).filter(([, n]) => n >= 2);
  const dotOk = (n) => !!findCharacterByName(project, n) || extra.some(x => nameKey(x) === nameKey(n)) || (dotNames.length >= 2 && dotCount[nameKey(n)] >= 2);

  const out = [];
  let speaker = null;          // personnage dont on lit la réplique (format « nom seul sur sa ligne »)
  let lastName = null;         // dernier personnage ayant parlé (pour ne pas répéter son nom)
  let pendingShot = null;
  const push = (...xs) => { if (pendingShot && xs[0]) { xs[0].shot = pendingShot; pendingShot = null; } return out.push(...xs); };
  const say = (name, ext, paren, body) => {
    const last = out[out.length - 1];
    const same = nameKey(name) === nameKey(lastName || '') && last && (last.type === 'dialogue' || last.type === 'paren') && !ext;
    if (!same) push(el('character', '', { name, ext }));
    if (paren) push(el('paren', paren));
    if (body) {
      const prev = out[out.length - 1];
      if (same && !paren && prev.type === 'dialogue') prev.text += ' ' + body; else push(el('dialogue', body));
    }
    lastName = name;
  };
  const action = (t) => { const last = out[out.length - 1]; if (last?.type === 'action' && !last.gap) last.text += '\n' + t; else push(el('action', t)); lastName = null; };

  // pour chaque ligne du texte d'origine : qui parle (sert à colorer le texte d'origine dans « Écrire »)
  const rowWho = [];
  const whoNow = () => { const last = out[out.length - 1]; if (!last || !['character', 'dialogue', 'paren'].includes(last.type)) return null; for (let k = out.length - 1; k >= 0; k--) if (out[k].type === 'character') return out[k].name; return null; };
  for (let i = 0; i < rows.length; i++) {
    if (i > 0) rowWho[i - 1] = rows[i - 1].l ? whoNow() : null;
    const { l, header, italic, mark, shot, actor } = rows[i];
    if (shot) pendingShot = shot;
    if (!l || /^(-{3,}|\*{3,}|_{3,}|={3,})$/.test(l)) { speaker = null; const last = out[out.length - 1]; if (last) last.gap = true; continue; }
    if (/^personnages?\s*:/i.test(l)) continue;          // « Personnages : Lucas, Emma » : la liste, pas du texte
    if (mark === 'cam') { push(el('cam', l)); speaker = lastName = null; continue; }
    // ACT (ou ligne en italique / commencée par *) : action à sa place ; REACT : réaction du personnage
    if (mark === 'reaction') {
      const known = [...new Set([...out.filter(e => e.type === 'character').map(e => e.name), ...project.characters.map(c => c.name), ...extra])];
      const who = whoNow() || known.find(n => new RegExp('^' + n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i').test(l));
      if (who) {
        if (whoNow() !== who) push(el('character', '', { name: who, ext: '' }));
        push(el('dialogue', l, { cat: 'reaction' })); lastName = who; speaker = who; continue;
      }
      push(el('action', l, { cat: 'action' })); lastName = speaker = null; continue;
    }
    if (mark === 'action' || (italic && !/^\(.*\)$/.test(l))) { push(el('action', l, { cat: 'action', ...(actor ? { whoName: actor } : {}) })); lastName = speaker = null; continue; }
    // en-têtes de scène
    const sn = l.match(SCENE_NUM_RE);
    if (SCENE_RE.test(l) || sn) {
      const rest = sn ? sn[1].trim() : l;
      push(el('scene', rest ? (formatSceneHeading(rest) || rest.toUpperCase()) : l.toUpperCase()));
      speaker = lastName = null; continue;
    }
    if (header) { if (!out.length && !speaker) continue; speaker = null; push(el('scene', formatSceneHeading(l) || l.toUpperCase())); lastName = null; continue; }
    if (TRANS_RE.test(l) && !cue(l)?.paren && (l.endsWith(':') || l.split(' ').length >= 2 || /^(CUT|FIN|NOIR|COUPE)\.$/.test(l))) { push(el('transition', l.replace(/\.$/, ''))); speaker = lastName = null; continue; }
    // indication seule « (un temps) »
    const pm = l.match(/^\(([^()]{1,120})\)$/);
    if (pm) {
      if (speaker || (lastName && out[out.length - 1]?.type === 'dialogue' && !out[out.length - 1].gap)) { push(el('paren', pm[1].trim())); continue; }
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
    const c = !italic && (cue(l) || lowCue(l));
    const next = rows[i + 1]?.l;
    if (c && next && !SCENE_RE.test(next) && acceptCue(c.name) && !TRANS_RE.test(l)) { speaker = c.name; say(c.name, c.ext, c.paren, ''); continue; }
    // « Lucas. Salut. »
    const dm = !italic && l.match(/^([A-ZÀ-Þ][a-zà-ÿ'’-]{1,20})\.\s+(\S.*)$/);
    if (dm && dotOk(dm[1]) && !ign.has(nameKey(dm[1]))) { speaker = null; say(dm[1], '', rows[i].pre || '', dm[2]); continue; }
    if (speaker && !italic) {
      const last = out[out.length - 1];
      const known = [...out.filter(e => e.type === 'character').map(e => e.name), ...Object.keys(cueCount), ...Object.keys(count), ...project.characters.map(c => c.name), ...extra];
      // 1re ligne sous le nom, courte, sans parole, suivie d'une vraie réplique : c'est une indication de jeu (« MARQUE UNE PAUSE. »)
      if (last.type === 'character' && !looksSpoken(l) && l.split(/\s+/).length <= 5 && /\.$/.test(l) && !/…/.test(l)) {
        const nx = rows[i + 1]?.l;
        if (nx && looksSpoken(nx) && !cue(nx) && !lowCue(nx)) { push(el('paren', l.replace(/\.$/, '').toLowerCase())); continue; }
      }
      // ligne suivante sans parole : la réplique est finie, c'est une action
      if (last.type === 'dialogue' && (TRANS_RE.test(l) || isStage(l, known))) {
        speaker = null;
        if (TRANS_RE.test(l)) { push(el('transition', l.replace(/\.$/, ''))); lastName = null; } else action(l);
        continue;
      }
      if (last.type === 'dialogue') last.text += ' ' + l; else push(el('dialogue', l));
      continue;
    }
    action(l);
  }
  if (rows.length) rowWho[rows.length - 1] = rows[rows.length - 1].l ? whoNow() : null;
  out.forEach(e => delete e.gap);
  // ton écrit après la réplique (« Mon amour, non. » puis « (sèche) ») : remis sous le prénom, avant la réplique
  for (let k = 1; k < out.length; k++) {
    if (out[k].type !== 'paren' || out[k - 1].type !== 'dialogue' || ['dialogue', 'paren'].includes(out[k + 1]?.type)) continue;
    let s0 = k - 1; while (['dialogue', 'paren'].includes(out[s0 - 1]?.type)) s0--;
    if (out[s0 - 1]?.type !== 'character' || out.slice(s0, k).some(e => e.type === 'paren')) continue;
    const [pe] = out.splice(k, 1); out.splice(s0, 0, pe);
  }
  detectKinds(out, [...new Set([...out.filter(e => e.type === 'character').map(e => e.name), ...project.characters.map(c => c.name), ...extra])]);
  // une ligne de personnage sans rien derrière n'a pas de sens
  const elements = out.filter((e, k) => e.type !== 'character' || ['dialogue', 'paren'].includes(out[k + 1]?.type));
  const names = [];
  for (const e of elements) if (e.type === 'character' && !names.some(n => nameKey(n) === nameKey(e.name))) names.push(e.name);
  const dashLines = elements.filter(e => e.type === 'action' && /^[—–-]\s|^[«"“]/m.test(e.text)).length;
  return {
    elements, names, dashLines, rowWho,
    replies: elements.filter(e => e.type === 'character').length,
    scenes: elements.filter(e => e.type === 'scene').length,
  };
}

// Crée les personnages manquants et relie les répliques à leur fiche (couleur, renommage global).
export function materialize(parsed, project, addChar) {
  const created = [];
  const els = parsed.elements.map(e => {
    if (e.type === 'action' && e.whoName) {                 // action attribuée à un personnage (ACT de …)
      const { whoName, ...rest } = e;
      let c = findCharacterByName(project, whoName);
      if (!c) { c = addChar(whoName); if (c) created.push(c); }
      return c && rest.cat === 'action' ? { ...rest, who: c.id } : rest;
    }
    if (e.type !== 'character') return e;
    let c = findCharacterByName(project, e.name);
    if (!c) { c = addChar(e.name); if (c) created.push(c); }
    const { name, ...rest } = e;
    return { ...rest, charId: c?.id || null, text: c ? '' : name.toUpperCase() };
  });
  return { elements: els, created };
}
