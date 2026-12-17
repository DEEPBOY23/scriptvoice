// Rendu PDF via jsPDF, à partir de la pagination maison. Courier Prime 12 pt embarquée.
import { paginate, lineX, LINE, PAPER, wrap } from './paginate.js';
import { sceneElements, scenesOf, readableOn, hexToRgb } from './model.js';

const BASE = 0.125; // décalage de la ligne de base dans une ligne de 1/6"

// Scènes choisies et rangées pour l'export (layout.order = ordre voulu, layout.skip = scènes retirées).
// Le scénario lui-même n'est pas modifié. Renvoie aussi le numéro d'origine de chaque scène.
export function arrangeElements(p, layout = {}) {
  const sc = scenesOf(p), skip = new Set(layout.skip || []);
  const sceneNoOf = {}; sc.filter(s => s.id).forEach((s, i) => { sceneNoOf[s.id] = i + 1; });
  const pos = new Map((layout.order || []).map((id, i) => [id, i]));
  const ordered = sc.map((s, i) => ({ s, k: s.id == null ? -1 : pos.has(s.id) ? pos.get(s.id) : 1e6 + i })).sort((a, b) => a.k - b.k).map(x => x.s);
  const elements = ordered.filter(s => !skip.has(s.id ?? '_pre')).flatMap(s => p.elements.slice(s.start, s.end + 1));
  return { elements, sceneNoOf, partial: skip.size > 0 };
}

export function buildPDF(JsPDF, fonts, p, opts = {}) {
  const {
    paper = p.settings?.paperSize || 'A4',
    titlePage = true,
    sceneId = null,             // null = scénario intégral
    includeNotes = false,
    sceneNumbers = false,
    boldHeadings = true,
    colorNames = false,         // version couleur : noms des personnages dans leur couleur (dégradé possible)
    tintLines = false,          // + répliques surlignées dans la couleur du personnage
    tintAct = false,            // + lignes ACT surlignées (couleur de qui fait l'action)
    tintReact = false,          // + lignes REACT surlignées (couleur de qui réagit)
    tintAlpha = 0.2,            // force du surlignage (0,1 léger … 0,6 fort)
    onlyChar = null,            // PDF pour un comédien : seul ce rôle est surligné (même en noir et blanc)
    tags = true,                // sigles « ACT » / « REACT » dans la marge
    version = 'tech',           // 'tech' (tout) ou 'actors' (sans les lignes Cam)
    camColor = '#0f8b8d',       // couleur des lignes Cam
    myColors = {},              // « Mes couleurs » : act, react, tone, shot, scene (null = d'origine)
    layout = null,              // mise en page choisie (taille, marges, ordre des scènes, titre, en-têtes…)
  } = opts;
  const L = layout || {}, T = L.title || {};
  const ink2For = Object.fromEntries((p.characters || []).filter(c => c.color2).map(c => [c.id, hexToRgb(readableOn(c.color2, '#ffffff', 3.2))]));
  const tintFor = Object.fromEntries((p.characters || []).map(c => [c.id, hexToRgb(c.color || '#cccccc').map(v => Math.round(v + (255 - v) * (1 - Math.min(0.8, Math.max(0.05, +tintAlpha || 0.2)))))]));
  const greyTint = [128, 128, 128].map(v => Math.round(v + (255 - v) * (1 - Math.min(0.8, Math.max(0.05, +tintAlpha || 0.2)))));
  // couleur lisible sur papier blanc (un personnage « blanc » sort en gris foncé)
  // couleurs choisies, foncées si trop pâles pour le papier
  const mine = Object.fromEntries(Object.entries(myColors || {}).filter(([k, v]) => v && k !== 'cam').map(([k, v]) => [k, hexToRgb(readableOn(v, '#ffffff', 3.2))]));
  const inkFor = Object.fromEntries((p.characters || []).map(c => [c.id, hexToRgb(readableOn(c.color || '#000000', '#ffffff', 3.2))]));
  const arr = sceneId ? { elements: sceneElements(p, sceneId) } : layout ? arrangeElements(p, L) : { elements: p.elements };
  const hasShots = arr.elements.some(e => e.shot);
  const { pages, geo: G } = paginate(p, { elements: arr.elements, paper, sceneNumbers, boldHeadings, layout: L, sceneNoOf: arr.sceneNoOf, version });
  const P = PAPER[paper];
  const CW = G.cw, FS = G.size, base = BASE * G.line / LINE;
  const doc = new JsPDF({ unit: 'in', format: paper === 'A4' ? 'a4' : 'letter', compress: true });
  doc.addFileToVFS('CP-R.ttf', fonts.regular); doc.addFont('CP-R.ttf', 'CourierPrime', 'normal');
  doc.addFileToVFS('CP-B.ttf', fonts.bold); doc.addFont('CP-B.ttf', 'CourierPrime', 'bold');
  // italique (actions / réactions classées) : si la police n'est pas fournie, on reste en romain
  const hasI = !!fonts.italic, hasBI = !!fonts.boldItalic;
  if (hasI) { doc.addFileToVFS('CP-I.ttf', fonts.italic); doc.addFont('CP-I.ttf', 'CourierPrime', 'italic'); }
  if (hasBI) { doc.addFileToVFS('CP-BI.ttf', fonts.boldItalic); doc.addFont('CP-BI.ttf', 'CourierPrime', 'bolditalic'); }
  const style = (bold, italic) => italic && (bold ? hasBI : hasI) ? (bold ? 'bolditalic' : 'italic') : bold ? 'bold' : 'normal';
  doc.setFont('CourierPrime', 'normal');
  doc.setFontSize(FS);
  doc.setProperties({ title: p.title || 'Scénario', author: p.author || '', creator: 'SCRIPTVOICE', ...(opts.embed ? { keywords: opts.embed } : {}) });

  let first = true;
  const nextPage = () => { if (!first) doc.addPage(); first = false; };
  const at = (row) => G.top + row * G.line + base;
  const small = (txt, x, y, align = 'left') => { doc.setFont('CourierPrime', 'normal'); doc.setFontSize(Math.min(10, FS)); doc.setTextColor(90, 90, 90); doc.text(txt, x, y, { align }); doc.setFontSize(FS); doc.setTextColor(0, 0, 0); };

  if (titlePage) {
    nextPage();
    const center = (txt, row, bold = false) => {
      doc.setFont('CourierPrime', bold ? 'bold' : 'normal');
      doc.text(txt, P.w / 2, at(row), { align: 'center' });
    };
    let r = T.pos === 'top' ? 4 : Math.round(18 * G.lines / P.lines);
    if (T.logo?.src) {          // logo / photo au-dessus du titre (2" de haut max)
      const hh = Math.min(2, 3 * T.logo.h / T.logo.w), ww = hh * T.logo.w / T.logo.h, y = at(r) - G.line;
      doc.addImage(T.logo.src, 'JPEG', P.w / 2 - ww / 2, y - (T.pos === 'top' ? 0 : hh + G.line), ww, hh);
      if (T.pos === 'top') r += Math.ceil(hh / G.line) + 2;
    }
    if (T.concept) {          // nom du concept / de la série, au-dessus de l'épisode, en plus grand
      doc.setFontSize(FS * 1.5);
      wrap(T.concept.toUpperCase(), 34).forEach(l => { center(l, r, true); r += 2; });
      doc.setFontSize(FS);
      r += 1;
    }
    const ep = T.text || p.title || 'SANS TITRE';
    const titleLines = wrap(((T.concept && T.epNum ? `Épisode ${T.epNum} : ` : '') + (T.concept ? `« ${ep} »` : ep)).toUpperCase(), 50);
    titleLines.forEach((l, i) => center(l, r + i, true));
    r += titleLines.length + 1;
    if (T.subtitle) { wrap(T.subtitle, 50).forEach(l => center(l, r++)); }
    r += 1;
    if (sceneId) { const s = scenesOf(p).find(s => s.id === sceneId); if (s) { center(`Extrait : ${s.heading}`, r); r += 2; } }
    if (p.author) { center(T.credit ?? 'Écrit par', r); center(p.author, r + 2); r += 4; }
    if (T.date) center(T.date, r + 1);
    doc.setFont('CourierPrime', 'normal');
    if (p.contact) p.contact.split('\n').forEach((l, i, a) => doc.text(l, G.left, at(G.lines - a.length + i)));
  }

  pages.forEach((pg, idx) => {
    nextPage();
    const num = L.pageNum || 'tr';
    if (idx > 0 || L.numFirst) {
      if (num === 'tr') doc.text(`${pg.number}.`, G.right, Math.max(0.35, G.top / 2) + base, { align: 'right' });
      if (num === 'bc') small(`${pg.number}`, P.w / 2, P.h - Math.max(0.3, (P.h - G.top - G.lines * G.line) / 2), 'center');
    }
    if (L.header) small(L.header, G.left, Math.max(0.35, G.top / 2) + base);
    if (L.footer) small(L.footer, num === 'bc' ? G.left : P.w / 2, P.h - Math.max(0.3, (P.h - G.top - G.lines * G.line) / 2), num === 'bc' ? 'left' : 'center');
    let speaker = null;
    pg.lines.forEach((ln, row) => {
      if (ln.type === 'character') speaker = ln.charId;
      else if (!['dialogue', 'paren', 'blank'].includes(ln.type)) speaker = null;
      if (ln.type === 'blank' || !ln.text) return;
      let tinted = false;
      const colored = colorNames && ln.type === 'character' && inkFor[ln.charId];
      // surlignage, au choix : répliques, ACT, REACT (chacun à la couleur de qui le porte ; ACT sans personnage : gris)
      const own = ln.owner || (['dialogue', 'paren'].includes(ln.type) ? speaker : null);
      const want = ln.cat === 'action' ? tintAct : ln.cat === 'reaction' ? tintReact : tintLines && ['dialogue', 'paren'].includes(ln.type);
      const hl = onlyChar ? (own === onlyChar && (['dialogue', 'paren'].includes(ln.type) || ln.cat) ? (colorNames && tintFor[own] ? tintFor[own] : greyTint) : null)
        : want && (own && tintFor[own] ? tintFor[own] : ln.cat ? greyTint : null);
      if ((colorNames || onlyChar) && hl) {
        doc.setFillColor(...hl);
        doc.rect(lineX(ln) - 0.05, G.top + row * G.line + 0.01, ln.text.length * CW + 0.1, G.line, 'F');
      }
      doc.setFont('CourierPrime', style(ln.bold || colored, ln.italic));
      if (colored && ink2For[ln.charId]) {
        // dégradé : chaque lettre prend une couleur entre la 1re et la 2e
        const a = inkFor[ln.charId], b = ink2For[ln.charId], n = Math.max(1, ln.text.length - 1), x0 = lineX(ln);
        [...ln.text].forEach((ch, k) => { doc.setTextColor(...a.map((v, i) => Math.round(v + (b[i] - v) * k / n))); doc.text(ch, x0 + k * CW, at(row)); });
      } else {
        if (colored) doc.setTextColor(...inkFor[ln.charId]);
        if (ln.tone) doc.setTextColor(...(mine.tone || [110, 110, 110]));       // le ton (REACT avant la réplique) : en gris
        else if (ln.cat === 'action' && mine.act) { doc.setTextColor(...mine.act); tinted = true; }
        else if (ln.cat === 'reaction' && mine.react) { doc.setTextColor(...mine.react); tinted = true; }
        if (ln.type === 'scene' && mine.scene) { doc.setTextColor(...mine.scene); tinted = true; }
        if (ln.type === 'cam') doc.setTextColor(...hexToRgb(camColor));  // ligne Cam : couleur à part
        if (ln.lead) {     // prénom en tête de ligne ACT / REACT : droit, en gras, à sa couleur en version couleur
          const own = ln.owner && inkFor[ln.owner];
          doc.setFont('CourierPrime', 'bold');
          doc.setTextColor(...(colorNames && own ? own : [0, 0, 0]));
          doc.text(ln.text.slice(0, ln.lead), lineX(ln), at(row));
          doc.setFont('CourierPrime', style(ln.bold, ln.italic));
          doc.setTextColor(...((ln.cat === 'action' ? mine.act : ln.cat === 'reaction' ? mine.react : null) || [0, 0, 0]));
          doc.text(ln.text.slice(ln.lead + 1), lineX(ln) + (ln.lead + 1) * CW, at(row));
        } else doc.text(ln.text, lineX(ln), at(row));
      }
      if (colored || tinted || ln.tone || ln.type === 'cam') doc.setTextColor(0, 0, 0);
      if (ln.shot) {     // numéro de plan « [7] » dans la marge gauche
        doc.setFont('CourierPrime', 'bold'); doc.setFontSize(Math.min(10, FS)); doc.setTextColor(...(mine.shot || [60, 60, 60]));
        doc.text(`[${ln.shot}]`, G.left - (ln.tag && tags && lineX(ln) - G.left < 0.4 ? 0.5 : 0.42), at(row), { align: 'right' });   // recule un peu devant « REACT »
        doc.setFontSize(FS); doc.setTextColor(0, 0, 0);
      }
      if (ln.tag && tags) {     // sigle « ACT » / « REACT » juste à gauche du texte
        doc.setFont('CourierPrime', 'bold'); doc.setFontSize(7 * FS / 12); doc.setTextColor(110, 110, 110);
        doc.text(ln.tag === 'action' ? 'ACT' : 'REACT', lineX(ln) - 0.12, at(row) - 0.02, { align: 'right' });
        doc.setFontSize(FS); doc.setTextColor(0, 0, 0);
      }
      if (ln.sceneNo) {
        doc.setFont('CourierPrime', 'normal');
        if (!hasShots) doc.text(String(ln.sceneNo), G.left - 0.6, at(row), { align: 'right' });   // plans à gauche, scènes à droite
        doc.text(String(ln.sceneNo), G.right + 0.35, at(row));
      }
    });
  });

  // Signature à la fin du script : un trait puis le prénom et le nom, à droite
  const sig = L.signature?.on !== false && L.signature?.name?.trim();
  if (sig && pages.length) {
    let row = pages[pages.length - 1].lines.length + 3;
    if (row + 2 > G.lines) { doc.addPage(); row = 1; }
    const w = Math.min(3, Math.max(1.6, sig.length * CW + 0.3));
    doc.setFillColor(0, 0, 0); doc.rect(G.right - w, G.top + row * G.line - 0.02, w, 0.012, 'F');
    doc.setFont('CourierPrime', 'normal');
    doc.text(sig, G.right, at(row), { align: 'right' });
    if (L.signature.date) { doc.setFontSize(Math.min(10, FS)); doc.text(L.signature.date, G.right, at(row + 1), { align: 'right' }); doc.setFontSize(FS); }
  }

  // Notes de réalisation : section séparée, jamais mêlée au scénario
  if (includeNotes) {
    const blocks = [];
    if (p.notes?.trim()) blocks.push({ h: 'NOTES GÉNÉRALES', t: p.notes });
    for (const s of scenesOf(p)) if (s.id && p.sceneNotes?.[s.id]?.trim() && (!sceneId || s.id === sceneId)) blocks.push({ h: s.heading, t: p.sceneNotes[s.id] });
    if (blocks.length) {
      nextPage();
      let row = 0;
      const put = (txt, bold) => {
        if (row >= G.lines) { doc.addPage(); row = 0; }
        doc.setFont('CourierPrime', bold ? 'bold' : 'normal');
        if (txt) doc.text(txt, G.left, at(row));
        row++;
      };
      put('NOTES DE RÉALISATION (hors scénario)', true); put('');
      for (const b of blocks) { put(b.h, true); wrap(b.t, G.W.action).forEach(l => put(l)); put(''); }
    }
  }
  return doc;
}
