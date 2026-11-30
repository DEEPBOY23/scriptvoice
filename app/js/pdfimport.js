// Ouvrir un PDF de scénario : le texte est lu avec pdf.js (Mozilla, dans vendor/pdfjs), puis chaque ligne
// est classée d'après sa place sur la page, comme on lit un scénario : en-tête de scène et action à la marge,
// réplique en retrait, nom du personnage plus loin, transition à droite. Les sigles « ACT » / « REACT »
// redeviennent des actions / réactions. Rien ne quitte l'appareil.
import { newProject, addCharacter, el } from './model.js';

const PT = 72;   // points par pouce

// pdf.js -> pages de morceaux de texte { s, x, y (depuis le haut), size, font }
export async function readPdf(buf) {
  const pdfjs = await import('../vendor/pdfjs/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buf), isEvalSupported: false }).promise;
  const pages = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const pg = await doc.getPage(n);
    const vp = pg.getViewport({ scale: 1 });
    const tc = await pg.getTextContent();
    pages.push({ w: vp.width, h: vp.height, items: tc.items.filter(i => i.str != null).map(i => ({
      s: i.str, x: i.transform[4], y: vp.height - i.transform[5], w: i.width, size: Math.hypot(i.transform[0], i.transform[1]) || 12, font: i.fontName,
    })) });
  }
  const meta = await doc.getMetadata().catch(() => null);
  return { pages, title: meta?.info?.Title || '' };
}

const mode = (arr) => { const c = new Map(); let best = null, bn = 0; for (const v of arr) { const n = (c.get(v) || 0) + 1; c.set(v, n); if (n > bn) { bn = n; best = v; } } return best; };
const isUpper = (s) => /[A-ZÀ-Ý]/.test(s) && s === s.toUpperCase();
const SCENE = /^(\d+\s*[.)]?\s*)?(INT|EXT|INT\.?\s*\/\s*EXT|I\/E|EXT\.?\s*\/\s*INT)[.\s]/i;
const TRANS = /(:|\bAU NOIR\.?|\bCUT\.?|\bTO:?)$/i;
const MORE = /^\(?\s*(SUITE|CONT'?D|CONTINUED|MORE|À SUIVRE)\s*\)?$/i;

// Morceaux -> lignes (même hauteur), en recollant les lettres d'un nom en dégradé.
function toLines(page, body) {
  const its = page.items.filter(i => i.s.trim()).sort((a, b) => a.y - b.y || a.x - b.x);
  const lines = [];
  for (const it of its) {
    const ln = lines.find(l => Math.abs(l.y - it.y) < body * 0.35);
    if (ln) ln.items.push(it); else lines.push({ y: it.y, items: [it] });
  }
  return lines.map(l => {
    l.items.sort((a, b) => a.x - b.x);
    const small = l.items.filter(i => i.size < body * 0.8);
    const main = l.items.filter(i => i.size >= body * 0.8);
    const tag = small.map(i => i.s.trim()).find(s => /^(RE)?ACT$/.test(s));
    let s = '', end = null;
    for (const i of main) {
      if (end != null && i.x - end > body * 0.3 && !s.endsWith(' ')) s += ' ';
      s += i.s; end = i.x + (i.w || i.s.length * body * 0.6);
    }
    return { y: l.y, x: main[0]?.x ?? l.items[0].x, end: end ?? 0, text: s.replace(/\s+/g, ' ').trim(), smallOnly: !main.length, smallText: small.map(i => i.s).join(' ').trim(),
      tag: tag === 'ACT' ? 'action' : tag === 'REACT' ? 'reaction' : null, font: main[0]?.font, size: main[0]?.size || body };
  }).filter(l => l.text || l.smallOnly);
}

// Pages lues -> projet SCRIPTVOICE. Renvoie null si le PDF ne ressemble pas à un scénario (aucune réplique trouvée).
export function layoutToProject(pdf, { title = '' } = {}) {
  const all = pdf.pages.flatMap(p => p.items).filter(i => i.s.trim());
  if (!all.length) return null;
  const body = mode(all.map(i => Math.round(i.size)));
  const bodyFont = mode(all.filter(i => Math.round(i.size) === body).map(i => i.font));
  let pages = pdf.pages.map(p => ({ ...p, lines: toLines(p, body) }));

  // Marge gauche : la colonne la plus à gauche qui revient souvent
  const xs = pages.flatMap(p => p.lines.filter(l => !l.smallOnly).map(l => Math.round(l.x)));
  const cnt = new Map(); xs.forEach(x => cnt.set(x, (cnt.get(x) || 0) + 1));
  const L = Math.min(...[...cnt].filter(([, n]) => n >= Math.max(3, xs.length * 0.04)).map(([x]) => x).concat(xs.length ? [] : [72]));
  const inch = (x) => (x - L) / PT;

  // Page de titre : 1re page sans aucune ligne à la marge gauche, texte centré
  let titlePage = null;
  const p0 = pages[0];
  if (pages.length > 1 && p0.lines.length && p0.lines.filter(l => !l.smallOnly).every(l => Math.abs((l.x + l.end) / 2 - p0.w / 2) < 0.6 * PT || l.y > p0.h * 0.7)) {
    titlePage = p0; pages = pages.slice(1);
  }

  // Retire numéros de page, en-têtes / bas de page (petits caractères), numéros de scène dans la marge
  const top = Math.min(...pages.flatMap(p => p.lines.filter(l => !l.smallOnly).map(l => l.y)));
  const rows = [];
  pages.forEach((p, pi) => {
    p.lines.forEach(l => {
      if (l.smallOnly) return;
      let t = l.text;
      if (/^\d+\.?$/.test(t) && (l.y <= top + 2 || l.y > p.h - 1.1 * PT)) return;             // numéro de page
      if (l.size < body * 0.8) return;
      t = t.replace(/^\d+[A-Z]?\s+(?=\S)/, (m) => (inch(l.x) < -0.2 ? '' : m)).replace(/\s+\d+[A-Z]?$/, (m) => (l.end > p.w - 0.9 * PT ? '' : m));
      if (inch(l.x) < -0.2 && /^\d+[A-Z]?$/.test(t)) return;
      if (/^_{3,}$/.test(t.trim())) return;
      rows.push({ ...l, text: t.trim(), page: pi });
    });
  });
  if (!rows.length) return null;
  const gaps = rows.slice(1).map((r, i) => r.page === rows[i].page ? Math.round(r.y - rows[i].y) : null).filter(g => g > 0);
  const lh = mode(gaps) || body;

  // Style « théâtre » : noms à la marge, répliques en léger retrait
  const far = rows.filter(r => inch(r.x) >= 1.6 && inch(r.x) < 3 && isUpper(r.text) && !TRANS.test(r.text)).length;
  const stage = far < 2 && rows.filter(r => inch(r.x) > 0.15 && inch(r.x) < 0.9).length > rows.length * 0.3;

  const kind = (r, prev) => {
    const dx = inch(r.x), t = r.text;
    if (MORE.test(t)) return 'more';
    if (dx < 0.5 && SCENE.test(t)) return 'scene';
    if (dx > 3 && isUpper(t) && TRANS.test(t)) return 'transition';
    if (dx > 3) return 'more';      // texte calé à droite (signature, date…) : hors scénario
    if (stage) {
      if (dx < 0.15 && isUpper(t) && t.length <= 40 && !/[.!?]$/.test(t.replace(/\(.*\)$/, '').trim())) return 'character';
      if (dx >= 0.15 && dx < 1.2) return t.startsWith('(') ? 'paren' : 'dialogue';
    } else {
      if (dx >= 1.6 && isUpper(t.replace(/\(.*\)/g, '')) && t.length <= 45) return 'character';
      if (dx >= 1.2 && t.startsWith('(')) return 'paren';
      if (dx >= 0.6 && dx < 1.6) return prev && ['character', 'paren', 'dialogue'].includes(prev) ? 'dialogue' : 'action';
      if (dx >= 1.2 && prev === 'paren' && !/^\(/.test(t)) return 'paren';
    }
    if (dx < 0.5 && r.font !== bodyFont && isUpper(t)) return 'scene';
    return 'action';
  };

  const p = newProject({ title: title || 'Scénario importé', nameKind: 'définitif' });
  const els = [];
  let prevKind = null, prevRow = null, cur = null, speaker = null;
  for (const r of rows) {
    let k = kind(r, prevKind);
    const newPara = !prevRow || r.page !== prevRow.page || r.y - prevRow.y > lh * 1.5;
    if (k === 'more') { prevRow = r; continue; }
    if (k === 'character') {
      const name = r.text.replace(/\s*\((SUITE|CONT'?D|CONTINUED|suite)\)\s*$/i, '').trim();
      const ext = (name.match(/\s*(\([^)]*\))\s*$/) || [])[1] || '';
      const base = name.replace(/\s*\([^)]*\)\s*$/, '').trim();
      // nom répété après un saut de page : la réplique continue
      if (/\((SUITE|CONT'?D|CONTINUED)\)/i.test(r.text) && speaker && speaker.base === base) { prevKind = cur?.type || 'character'; prevRow = { ...r, page: -1 }; continue; }
      const c = addCharacter(p, base);
      els.push(el('character', '', { charId: c.id, ...(ext ? { ext } : {}) }));
      speaker = { base }; cur = null;
    } else if (k === 'dialogue' || k === 'paren') {
      if (cur && cur.type === k && !r.tag && (k === 'dialogue' ? !(r.page === prevRow?.page && r.y - prevRow.y > lh * 1.5) : !cur.text.endsWith(')'))) cur.text += ' ' + r.text;
      else { cur = el(k, r.text); els.push(cur); }
      if (r.tag) cur.cat = r.tag;
    } else {
      if (k !== 'scene' && k !== 'transition') speaker = null;
      if (k === 'action' && cur?.type === 'action' && !newPara && !r.tag) cur.text += ' ' + r.text;
      else { cur = el(k, r.text); els.push(cur); if (k === 'scene' || k === 'transition') { speaker = null; cur = null; } }
      if (r.tag && cur) cur.cat = r.tag;
    }
    prevKind = k === 'action' && !newPara && prevKind === 'action' ? 'action' : k;
    prevRow = r;
  }
  // nom du personnage sans réplique derrière : c'était sans doute une ligne d'action en majuscules
  p.elements = els.filter((e, i) => !(e.type === 'character' && !['dialogue', 'paren'].includes(els[i + 1]?.type)));
  if (!p.elements.some(e => e.type === 'character')) return null;
  const used = new Set(p.elements.filter(e => e.charId).map(e => e.charId));
  p.characters = p.characters.filter(c => used.has(c.id));

  if (titlePage) {      // titre, auteur, contact
    const tl = toLines(titlePage, body).filter(l => !l.smallOnly).map(l => l.text);
    const cap = (t) => t.charAt(0) + t.slice(1).toLowerCase();
    const ei = tl.findIndex(t => /«.*»/.test(t));       // « ÉPISODE » sous le nom du concept
    if (ei > 0) {
      const m = tl[ei].match(/^(?:ÉPISODE\s+(\S+)\s*:\s*)?«\s*(.*?)\s*»/i);
      if (!title && m) p.title = cap(m[2]);
      p.settings = { ...(p.settings || {}), layout: { title: { concept: cap(tl.slice(0, ei).join(' ')), ...(m?.[1] ? { epNum: m[1] } : {}) } } };
    } else if (!title && tl[0]) p.title = cap(tl[0]);
    const k = tl.findIndex(t => /^(écrit|ecrit|written|scénario|de|par)\b/i.test(t));
    if (k >= 0 && tl[k + 1]) p.author = tl[k + 1];
  }
  return p;
}

// Texte brut du PDF, ligne par ligne (pour les PDF qui ne sont pas des scénarios mis en page).
export function plainText(pdf) {
  const all = pdf.pages.flatMap(p => p.items);
  const body = mode(all.map(i => Math.round(i.size))) || 12;
  return pdf.pages.map(p => toLines(p, body).filter(l => !l.smallOnly).map(l => l.text).join('\n')).join('\n\n');
}
