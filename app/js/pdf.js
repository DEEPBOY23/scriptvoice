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
    colorNames = false,         // version couleur : noms des personnages dans leur couleur
  } = opts;
  // couleur lisible sur papier blanc (un personnage « blanc » sort en gris foncé)
  const inkFor = Object.fromEntries((p.characters || []).map(c => [c.id, hexToRgb(readableOn(c.color || '#000000', '#ffffff', 3.2))]));
  const elements = sceneId ? sceneElements(p, sceneId) : p.elements;
  const { pages } = paginate(p, { elements, paper, sceneNumbers, boldHeadings });
  const P = PAPER[paper];
  const doc = new JsPDF({ unit: 'in', format: paper === 'A4' ? 'a4' : 'letter', compress: true });
  doc.addFileToVFS('CP-R.ttf', fonts.regular); doc.addFont('CP-R.ttf', 'CourierPrime', 'normal');
  doc.addFileToVFS('CP-B.ttf', fonts.bold); doc.addFont('CP-B.ttf', 'CourierPrime', 'bold');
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
    pg.lines.forEach((ln, row) => {
      if (ln.type === 'blank' || !ln.text) return;
      const colored = colorNames && ln.type === 'character' && inkFor[ln.charId];
      doc.setFont('CourierPrime', ln.bold || colored ? 'bold' : 'normal');
      if (colored) doc.setTextColor(...inkFor[ln.charId]);
      doc.text(ln.text, lineX(ln), at(row));
      if (colored) doc.setTextColor(0, 0, 0);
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
