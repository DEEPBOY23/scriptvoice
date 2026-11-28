// Rendu PDF via jsPDF, à partir de la pagination maison. Courier Prime 12 pt embarquée.
import { paginate, lineX, TOP, LINE, PAPER, wrap } from './paginate.js';
import { sceneElements, scenesOf, readableOn, hexToRgb } from './model.js';

const BASE = 0.125; // décalage de la ligne de base dans une ligne de 1/6"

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
  } = opts;
  const ink2For = Object.fromEntries((p.characters || []).filter(c => c.color2).map(c => [c.id, hexToRgb(readableOn(c.color2, '#ffffff', 3.2))]));
  const tintFor = Object.fromEntries((p.characters || []).map(c => [c.id, hexToRgb(c.color || '#cccccc').map(v => Math.round(v + (255 - v) * 0.8))]));
  const CW = 0.1; // Courier 12 pt : 1/10 de pouce par caractère
  // couleur lisible sur papier blanc (un personnage « blanc » sort en gris foncé)
  const inkFor = Object.fromEntries((p.characters || []).map(c => [c.id, hexToRgb(readableOn(c.color || '#000000', '#ffffff', 3.2))]));
  const elements = sceneId ? sceneElements(p, sceneId) : p.elements;
  const { pages } = paginate(p, { elements, paper, sceneNumbers, boldHeadings });
  const P = PAPER[paper];
  const doc = new JsPDF({ unit: 'in', format: paper === 'A4' ? 'a4' : 'letter', compress: true });
  doc.addFileToVFS('CP-R.ttf', fonts.regular); doc.addFont('CP-R.ttf', 'CourierPrime', 'normal');
  doc.addFileToVFS('CP-B.ttf', fonts.bold); doc.addFont('CP-B.ttf', 'CourierPrime', 'bold');
  // italique (actions / réactions classées) : si la police n'est pas fournie, on reste en romain
  const hasI = !!fonts.italic, hasBI = !!fonts.boldItalic;
  if (hasI) { doc.addFileToVFS('CP-I.ttf', fonts.italic); doc.addFont('CP-I.ttf', 'CourierPrime', 'italic'); }
  if (hasBI) { doc.addFileToVFS('CP-BI.ttf', fonts.boldItalic); doc.addFont('CP-BI.ttf', 'CourierPrime', 'bolditalic'); }
  const style = (bold, italic) => italic && (bold ? hasBI : hasI) ? (bold ? 'bolditalic' : 'italic') : bold ? 'bold' : 'normal';
  doc.setFont('CourierPrime', 'normal');
  doc.setFontSize(12);
  doc.setProperties({ title: p.title || 'Scénario', author: p.author || '', creator: 'SCRIPTVOICE' });

  let first = true;
  const nextPage = () => { if (!first) doc.addPage(); first = false; };
  const at = (row) => TOP + row * LINE + BASE;

  if (titlePage) {
    nextPage();
    const center = (txt, row, bold = false) => {
      doc.setFont('CourierPrime', bold ? 'bold' : 'normal');
      doc.text(txt, P.w / 2, at(row), { align: 'center' });
    };
    const titleLines = wrap((p.title || 'SANS TITRE').toUpperCase(), 50);
    titleLines.forEach((l, i) => center(l, 18 + i, true));
    let r = 18 + titleLines.length + 2;
    if (sceneId) { const s = scenesOf(p).find(s => s.id === sceneId); if (s) { center(`Extrait : ${s.heading}`, r); r += 2; } }
    if (p.author) { center('Écrit par', r); center(p.author, r + 2); }
    doc.setFont('CourierPrime', 'normal');
    if (p.contact) p.contact.split('\n').forEach((l, i, a) => doc.text(l, 1.5, at(P.lines - a.length + i)));
  }

  pages.forEach((pg, idx) => {
    nextPage();
    if (idx > 0) doc.text(`${pg.number}.`, 7.5, 0.5 + BASE, { align: 'right' });
    let speaker = null;
    pg.lines.forEach((ln, row) => {
      if (ln.type === 'character') speaker = ln.charId;
      else if (!['dialogue', 'paren', 'blank'].includes(ln.type)) speaker = null;
      if (ln.type === 'blank' || !ln.text) return;
      const colored = colorNames && ln.type === 'character' && inkFor[ln.charId];
      if (colorNames && tintLines && speaker && tintFor[speaker] && ['dialogue', 'paren'].includes(ln.type) && !ln.italic) {
        doc.setFillColor(...tintFor[speaker]);
        doc.rect(lineX(ln) - 0.05, TOP + row * LINE + 0.01, ln.text.length * CW + 0.1, LINE, 'F');
      }
      doc.setFont('CourierPrime', style(ln.bold || colored, ln.italic));
      if (colored && ink2For[ln.charId]) {
        // dégradé : chaque lettre prend une couleur entre la 1re et la 2e
        const a = inkFor[ln.charId], b = ink2For[ln.charId], n = Math.max(1, ln.text.length - 1), x0 = lineX(ln);
        [...ln.text].forEach((ch, k) => { doc.setTextColor(...a.map((v, i) => Math.round(v + (b[i] - v) * k / n))); doc.text(ch, x0 + k * CW, at(row)); });
      } else {
        if (colored) doc.setTextColor(...inkFor[ln.charId]);
        doc.text(ln.text, lineX(ln), at(row));
      }
      if (colored) doc.setTextColor(0, 0, 0);
      if (ln.tag) {     // sigle « ACT » / « REACT » juste à gauche du texte
        doc.setFont('CourierPrime', 'bold'); doc.setFontSize(7); doc.setTextColor(110, 110, 110);
        doc.text(ln.tag === 'action' ? 'ACT' : 'REACT', lineX(ln) - 0.12, at(row) - 0.02, { align: 'right' });
        doc.setFontSize(12); doc.setTextColor(0, 0, 0);
      }
      if (ln.sceneNo) {
        doc.setFont('CourierPrime', 'normal');
        doc.text(String(ln.sceneNo), 1.5 - 0.6, at(row), { align: 'right' });
        doc.text(String(ln.sceneNo), 7.5 + 0.35, at(row));
      }
    });
  });

  // Notes de réalisation : section séparée, jamais mêlée au scénario
  if (includeNotes) {
    const blocks = [];
    if (p.notes?.trim()) blocks.push({ h: 'NOTES GÉNÉRALES', t: p.notes });
    for (const s of scenesOf(p)) if (s.id && p.sceneNotes?.[s.id]?.trim() && (!sceneId || s.id === sceneId)) blocks.push({ h: s.heading, t: p.sceneNotes[s.id] });
    if (blocks.length) {
      nextPage();
      let row = 0;
      const put = (txt, bold) => {
        if (row >= P.lines) { doc.addPage(); row = 0; }
        doc.setFont('CourierPrime', bold ? 'bold' : 'normal');
        if (txt) doc.text(txt, 1.5, at(row));
        row++;
      };
      put('NOTES DE RÉALISATION (hors scénario)', true); put('');
      for (const b of blocks) { put(b.h, true); wrap(b.t, 60).forEach(l => put(l)); put(''); }
    }
  }
  return doc;
}
