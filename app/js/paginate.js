// Mise en page « scénario de cinéma » : police monospace 12 pt => 10 caractères/pouce, 6 lignes/pouce.
// Pur JS, sans DOM : sert au PDF et au compte de pages.
import { displayText, printableElements, reactRoles, forVersion } from './model.js';

export const PAPER = {
  Letter: { w: 8.5, h: 11, lines: 54 },     // marges : haut 1", bas 1"
  A4: { w: 8.27, h: 11.69, lines: 57 },     // marges : haut 1", bas ~1,15"
};
export const TOP = 1.0;           // pouces
export const LINE = 1 / 6;        // 12 pt
// Positions standard depuis le bord gauche de la page (pouces) et largeur en caractères
export const GEO = {
  scene: { x: 1.5, w: 60 },
  action: { x: 1.5, w: 60 },
  character: { x: 3.7, w: 33 },
  paren: { x: 3.1, w: 25 },
  dialogue: { x: 2.5, w: 35 },
  transition: { right: 7.5, w: 25 },
  more: { x: 3.7 },
};
// Réglages de mise en page (Export → « Agencer »). Par défaut = format standard du scénario.
export const LAYOUT0 = { size: 12, spacing: 1, margins: 'std', style: 'film', sceneNewPage: false, keepSpeech: false, breaks: [] };
const MARGINS = { narrow: { left: 1.0, right: 0.6, top: 0.7, bottom: 0.7 }, std: null, wide: { left: 1.75, right: 1.25, top: 1.25, bottom: 1.25 } };
// Géométrie de la page en pouces : marges, hauteur de ligne, largeur d'un caractère, position de chaque type de ligne.
export function geometry(paper = 'A4', layout = {}) {
  const pp = PAPER[paper] || PAPER.A4, L = { ...LAYOUT0, ...layout };
  const m = MARGINS[L.margins] || { left: 1.5, right: pp.w - 7.5, top: TOP, bottom: pp.h - TOP - pp.lines * LINE };
  const line = L.size / 72 * L.spacing, cw = L.size / 120;
  const lines = Math.max(10, Math.floor((pp.h - m.top - m.bottom) / line + 1e-6));
  const textW = pp.w - m.left - m.right, k = textW / 6, cols = Math.floor(textW / cw + 1e-6);
  const col = (n) => Math.max(12, Math.round(cols * n / 60));
  const stage = L.style === 'stage';
  const X = stage
    ? { scene: m.left, action: m.left, character: m.left, paren: m.left + 4 * cw, dialogue: m.left + 4 * cw, more: m.left }
    : { scene: m.left, action: m.left, character: m.left + 2.2 * k, paren: m.left + 1.6 * k, dialogue: m.left + 1.0 * k, more: m.left + 2.2 * k };
  const W = stage
    ? { scene: cols, action: cols, character: cols, paren: cols - 4, dialogue: cols - 4, transition: col(25) }
    : { scene: cols, action: cols, character: col(33), paren: col(25), dialogue: col(35), transition: col(25) };
  return { ...pp, ...m, line, cw, lines, X, W, right: pp.w - m.right, size: L.size, L };
}
const SPACE_BEFORE = { scene: 1, action: 1, cam: 1, character: 1, transition: 1, paren: 0, dialogue: 0 };
const SUITE = '(SUITE)';

// Espaces insécables de la typographie française pour éviter « ? » seul en début de ligne.
function frNbsp(s) {
  return s.replace(/ ([?!:;»%])/g, ' $1').replace(/« /g, '« ');
}

export function wrap(text, width) {
  const out = [];
  for (const para of frNbsp(String(text)).split('\n')) {
    const words = para.split(/ +/);
    let line = '';
    for (let w of words) {
      while (w.length > width) {               // mot trop long : coupe dure
        if (line) { out.push(line); line = ''; }
        out.push(w.slice(0, width)); w = w.slice(width);
      }
      if (!line) line = w;
      else if ((line + ' ' + w).length <= width) line += ' ' + w;
      else { out.push(line); line = w; }
    }
    out.push(line);
  }
  return out.map(l => l.replace(/ /g, ' '));
}

const endsSentence = l => /[.!?…»)]["»]?\s*$/.test(l.trim());

// Construit des unités insécables (ou sécables selon les règles) à partir des éléments.
function buildUnits(p, elements, opts) {
  const units = [];
  let speech = null, cue = null;     // cue : le prénom, imprimé seulement si une vraie réplique suit
  let sceneNo = 0;
  const roles = reactRoles(elements);
  // ACT / REACT d'un personnage : son prénom en tête de ligne (comme à l'écran), compté dans la coupe des lignes
  const named = (t, id, W) => {
    const nm = id && (p.characters || []).find(c => c.id === id)?.name?.trim().toUpperCase();
    return nm ? wrap(nm + ' ' + t, W).map((text, k) => ({ text, owner: id, lead: k === 0 ? nm.length : undefined })) : wrap(t, W).map(text => ({ text }));
  };
  for (const e of elements) {
    const t = displayText(p, e);
    if (e.type === 'character') {
      cue = { type: 'character', text: t, charId: e.charId, ...(e.shot ? { shot: e.shot } : {}) }; speech = null;
      continue;
    }
    if ((e.type === 'dialogue' || e.type === 'paren') && cue) {
      const role = roles.get(e.id);
      if (role === 'mute') {          // réaction muette : comme une action, à sa place
        speech = null;
        units.push({ kind: 'action', lines: named(t, cue.charId, opts.G.W.action).map((l, k) => ({ type: 'action', ...l, italic: true, cat: 'reaction', tag: k === 0 ? 'reaction' : undefined, who: k === 0 ? cue.charId : undefined, shot: k === 0 ? e.shot || cue.shot : undefined })), before: 1 });
        continue;
      }
      const n0 = speech ? speech.lines.length : 1;
      if (!speech) { speech = { kind: 'speech', charId: cue.charId, name: cue.text.replace(/\s*\(.*\)$/, ''), lines: [{ ...cue }], before: 1 }; units.push(speech); }
      if (role === 'tone') wrap(`(${t})`, opts.G.W.paren).forEach((l, k) => speech.lines.push({ type: 'paren', text: l, tone: true, cat: 'reaction', tag: k === 0 ? 'reaction' : undefined }));
      else wrap(t, opts.G.W[e.type]).forEach((l, k) => speech.lines.push({ type: e.type, text: l, italic: !!e.cat, cat: e.cat, tag: k === 0 ? e.cat : undefined }));
      if (e.shot && speech.lines[n0]) speech.lines[n0].shot = e.shot;
      continue;
    }
    if (e.type === 'cam') {          // ligne technique : « CAM — … », en couleur
      speech = null; cue = null;
      units.push({ kind: 'cam', lines: wrap('CAM — ' + t, opts.G.W.action).map((text, k) => ({ type: 'cam', text, bold: true, shot: k === 0 ? e.shot : undefined })), before: 1 });
      continue;
    }
    speech = null; cue = null;
    if (e.type === 'dialogue' || e.type === 'paren') {     // orphelin : traité comme action
      units.push({ kind: 'action', lines: wrap(t, opts.G.W.action).map((text, k) => ({ type: 'action', text, italic: !!e.cat, cat: e.cat, tag: k === 0 ? e.cat : undefined, shot: k === 0 ? e.shot : undefined })), before: 1 });
      continue;
    }
    const type = ['scene', 'action', 'transition'].includes(e.type) ? e.type : 'action';
    const actor = e.cat === 'action' && type === 'action' ? e.who : null;
    const u = { kind: type, lines: (actor ? named(t, actor, opts.G.W[type]) : wrap(t, opts.G.W[type]).map(text => ({ text }))).map(l => ({ type, ...l, bold: type === 'scene' && opts.boldHeadings, italic: !!e.cat, cat: e.cat, tag: undefined })), before: SPACE_BEFORE[type] };
    if (e.cat && u.lines[0]) u.lines[0].tag = e.cat;
    if (actor && u.lines[0]) u.lines[0].who = actor;      // ACT d'un personnage : son prénom en tête de ligne
    if (e.shot && u.lines[0]) u.lines[0].shot = e.shot;
    if (type === 'scene') { sceneNo++; u.sceneNo = opts.sceneNoOf?.[e.id] || sceneNo; u.id = e.id; u.lines[0].sceneNo = opts.sceneNumbers ? u.sceneNo : null; }
    units.push(u);
  }
  return units;
}

export function paginate(p, { elements = p.elements, paper = 'A4', sceneNumbers = false, boldHeadings = true, firstPageNumber = 1, layout = {}, sceneNoOf = null, version = 'tech' } = {}) {
  const G = geometry(paper, layout), L = G.L, breaks = new Set(L.breaks || []);
  const max = G.lines;
  const units = buildUnits(p, forVersion(printableElements(elements), version), { sceneNumbers, boldHeadings, G, sceneNoOf });
  const pages = [];
  let page = null;
  const newPage = () => { page = { lines: [] }; pages.push(page); };
  const used = () => page.lines.length;
  const push = (line) => page.lines.push(line);
  const blank = () => push({ type: 'blank', text: '' });
  newPage();

  const minHead = (u) => !u ? 0 : u.kind === 'speech' ? Math.min(u.lines.length, 3) : Math.min(u.lines.length, 2);

  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    let before = used() === 0 ? 0 : u.before;
    let remaining = max - used();
    let need = before + u.lines.length;

    // Saut de page voulu : chaque scène, ou les scènes choisies
    if (u.kind === 'scene' && used() > 0 && (L.sceneNewPage || breaks.has(u.id))) { newPage(); before = 0; remaining = max; need = u.lines.length; }
    // En-tête de scène : jamais seul en bas de page (garde au moins 2 lignes de la suite)
    if (u.kind === 'scene') {
      const nxt = units[i + 1];
      const tail = nxt ? nxt.before + minHead(nxt) : 0;
      if (need + tail > remaining && used() > 0) { newPage(); before = 0; remaining = max; need = u.lines.length; }
    }
    if (need <= remaining) {
      for (let b = 0; b < before; b++) blank();
      u.lines.forEach(push);
      continue;
    }
    // Ne tient pas : on essaie de couper proprement
    const avail = remaining - before;
    if (u.kind === 'action' && avail >= 2) {
      let k = -1;
      for (let c = Math.min(avail, u.lines.length - 2); c >= 2; c--) if (endsSentence(u.lines[c - 1].text)) { k = c; break; }
      if (k === -1 && u.lines.length > max) k = avail;     // bloc plus long qu'une page
      if (k > 0) {
        for (let b = 0; b < before; b++) blank();
        u.lines.slice(0, k).forEach(push);
        newPage();
        units.splice(i + 1, 0, { kind: 'action', lines: u.lines.slice(k), before: 0 });
        continue;
      }
    }
    if (u.kind === 'speech' && avail - 1 >= 3 && !(L.keepSpeech && u.lines.length <= max)) {           // -1 pour la ligne (SUITE)
      let k = -1;
      const maxK = Math.min(avail - 1, u.lines.length - 2);
      for (let c = maxK; c >= 3; c--) {
        const last = u.lines[c - 1], next = u.lines[c];
        if (last.type === 'dialogue' && next && endsSentence(last.text)) { k = c; break; }
      }
      if (k === -1 && u.lines.length > max) {                // réplique gigantesque : coupe à la ligne
        for (let c = maxK; c >= 3; c--) if (u.lines[c - 1].type === 'dialogue') { k = c; break; }
      }
      if (k > 0) {
        for (let b = 0; b < before; b++) blank();
        u.lines.slice(0, k).forEach(push);
        push({ type: 'more', text: SUITE });
        newPage();
        units.splice(i + 1, 0, { kind: 'speech', charId: u.charId, name: u.name, lines: [{ type: 'character', text: `${u.name} ${SUITE}`, charId: u.charId }, ...u.lines.slice(k)], before: 0 });
        continue;
      }
    }
    // Sinon : tout sur la page suivante
    if (used() > 0) newPage();
    if (u.lines.length > max) {   // sécurité : découpe brutale
      for (let s = 0; s < u.lines.length; s += max) { if (s) newPage(); u.lines.slice(s, s + max).forEach(push); }
    } else u.lines.forEach(push);
  }
  if (pages.length && pages[pages.length - 1].lines.length === 0 && pages.length > 1) pages.pop();
  pages.forEach((pg, i) => { pg.number = firstPageNumber + i; pg.lines.forEach(ln => { ln.x = lineXg(ln, G); }); while (pg.lines.length && pg.lines[pg.lines.length - 1].type === 'blank') pg.lines.pop(); });
  return { pages, paper: PAPER[paper], maxLines: max, geo: G };
}

function lineXg(line, G) {
  if (line.type === 'transition') return G.right - line.text.length * G.cw;
  return G.X[line.type] ?? G.X.action;
}
// Position X (pouces) d'une ligne
export function lineX(line) {
  if (line.x != null) return line.x;
  if (line.type === 'transition') return GEO.transition.right - line.text.length / 10;
  if (line.type === 'more') return GEO.more.x;
  return (GEO[line.type] || GEO.action).x;
}
