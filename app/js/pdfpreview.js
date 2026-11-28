// Aperçu du PDF dans l'appli : le même code que le PDF (buildPDF) dessine sur des pages <canvas>
// au lieu de jsPDF. Pas de nouvel onglet (sur iPhone, l'appli installée restait bloquée sur une page blanche).
import { h, icon } from './ui.js';

const SIZES = { a4: [8.27, 11.69], letter: [8.5, 11] };

// Imite la petite partie de jsPDF qu'utilise buildPDF, en notant les ordres de dessin page par page.
export class CanvasDoc {
  constructor({ format = 'a4' } = {}) {
    [this.w, this.h] = SIZES[format] || SIZES.a4;
    this.pages = [[]];
    this.st = { style: 'normal', size: 12, fill: [0, 0, 0], ink: [0, 0, 0] };
  }
  addFileToVFS() {} addFont() {} setProperties() {}
  setFont(_f, style = 'normal') { this.st.style = style; }
  setFontSize(s) { this.st.size = s; }
  setTextColor(r, g, b) { this.st.ink = [r, g, b]; }
  setFillColor(r, g, b) { this.st.fill = [r, g, b]; }
  addPage() { this.pages.push([]); }
  rect(x, y, w, hh) { this.pages.at(-1).push({ k: 'r', x, y, w, h: hh, c: this.st.fill }); }
  addImage(src, _fmt, x, y, w, hh) { this.pages.at(-1).push({ k: 'i', src, x, y, w, h: hh }); }
  text(t, x, y, o = {}) { this.pages.at(-1).push({ k: 't', t: String(t), x, y, a: o.align || 'left', s: this.st.style, z: this.st.size, c: this.st.ink }); }
}

const IMG = new Map();
const loadImages = (doc) => Promise.all(doc.pages.flat().filter(o => o.k === 'i' && !IMG.has(o.src)).map(o => new Promise(res => {
  const im = new Image(); im.onload = () => { IMG.set(o.src, im); res(); }; im.onerror = res; im.src = o.src;
})));
const fontOf = (style, px) => `${style.includes('italic') ? 'italic ' : ''}${style.includes('bold') ? 700 : 400} ${px}px 'Courier Prime', 'Courier New', monospace`;

function draw(cv, doc, ops) {
  const ppi = cv.width / doc.w, g = cv.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height);
  for (const o of ops) {
    if (o.k === 'i') { const im = IMG.get(o.src); if (im) g.drawImage(im, o.x * ppi, o.y * ppi, o.w * ppi, o.h * ppi); continue; }
    if (o.k === 'r') { g.fillStyle = `rgb(${o.c})`; g.fillRect(o.x * ppi, o.y * ppi, o.w * ppi, o.h * ppi); continue; }
    g.font = fontOf(o.s, o.z / 72 * ppi); g.fillStyle = `rgb(${o.c})`; g.textAlign = o.a; g.textBaseline = 'alphabetic';
    g.fillText(o.t, o.x * ppi, o.y * ppi);
  }
}

// Pages les unes sous les autres, dessinées quand elles arrivent à l'écran (sert à l'aperçu en direct et au plein écran).
export async function pagesView(doc, cls = 'pdf-pgs') {
  await Promise.all(['normal', 'bold', 'italic'].map(s => document.fonts?.load(fontOf(s, 16)).catch(() => {})));
  await loadImages(doc);
  const n = doc.pages.length;
  const el = h('div.' + cls);
  const io = new IntersectionObserver((es) => es.forEach(e => {
    if (!e.isIntersecting || e.target.dataset.done) return;
    e.target.dataset.done = 1;
    const cv = e.target.querySelector('canvas');
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(e.target.clientWidth * dpr); cv.height = Math.round(cv.width * doc.h / doc.w);
    draw(cv, doc, doc.pages[+e.target.dataset.i]);
  }), { root: el, rootMargin: '600px 0px' });
  doc.pages.forEach((_, i) => el.append(h('div.pdf-pg', { 'data-i': i },
    h('canvas', { 'aria-label': `Page ${i + 1} sur ${n}`, style: `aspect-ratio:${doc.w}/${doc.h}` }), h('span.pdf-pg-n', {}, `${i + 1} / ${n}`))));
  const start = () => el.querySelectorAll('.pdf-pg').forEach(p => io.observe(p));
  return { el, n, start, stop: () => io.disconnect() };
}

// Fenêtre plein écran.
export async function showPreview(doc, { title = 'Aperçu', onDownload, onShare } = {}) {
  const v = await pagesView(doc);
  const d = h('dialog.modal.pdfview', { 'aria-label': 'Aperçu du PDF' });
  const close = () => { v.stop(); d.close(); d.remove(); };
  d.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  d.append(
    h('div.pv-bar', {},
      h('div.pv-t', {}, h('b', {}, title), h('span.small.muted', {}, `${v.n} page${v.n > 1 ? 's' : ''}`)),
      onDownload ? h('button.btn.small', { type: 'button', onclick: onDownload, title: 'Télécharger le PDF' }, icon('download', 16), h('span.pv-l', {}, 'Télécharger')) : null,
      onShare ? h('button.btn.small', { type: 'button', onclick: onShare, title: 'Envoyer le PDF' }, icon('share', 16), h('span.pv-l', {}, 'Envoyer')) : null,
      h('button.btn.small.primary', { type: 'button', onclick: close }, 'Fermer')),
    v.el);
  document.body.append(d);
  d.showModal();
  v.start();
}
