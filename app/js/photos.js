// Photos (repérages, décors, personnages, captures pour les idées) : prises avec l'appareil photo
// ou choisies dans la galerie, réduites (1280 px max) et gardées dans le projet, sur l'appareil.
import { h, icon, toast, modal } from './ui.js';

async function shrink(file, max = 1280) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Image illisible')); i.src = url; });
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const cv = document.createElement('canvas');
    cv.width = Math.round(img.naturalWidth * k); cv.height = Math.round(img.naturalHeight * k);
    cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
    return cv.toDataURL('image/jpeg', 0.78);
  } finally { URL.revokeObjectURL(url); }
}

// Ouvre le choix « Prendre une photo / Photothèque » du téléphone (ou le sélecteur de fichiers sur ordinateur).
export function pickPhotos({ multiple = true } = {}) {
  return new Promise((res) => {
    const inp = h('input', { type: 'file', accept: 'image/*', multiple, hidden: true });
    inp.addEventListener('change', async () => {
      const out = [];
      for (const f of inp.files || []) { try { out.push({ id: 'ph' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), src: await shrink(f), at: Date.now() }); } catch (e) { toast(e.message, { kind: 'err' }); } }
      inp.remove(); res(out);
    });
    document.body.append(inp); inp.click();
  });
}

export function viewPhoto(p, onDelete) {
  const acts = [{ label: 'Fermer', value: null }];
  if (onDelete) acts.unshift({ label: 'Supprimer la photo', value: 'del', danger: true });
  modal('Photo', h('div.photo-big', {}, h('img', { src: p.src, alt: '' })), acts).then(r => { if (r === 'del') onDelete(); });
}

// Rangée de vignettes + bouton « Photo ». list : tableau modifié sur place ; onChange : appelé après ajout/suppression.
export function photoStrip(list, onChange, { label = 'Photo' } = {}) {
  const box = h('div.photos');
  const draw = () => box.replaceChildren(
    ...list.map((p, i) => h('button.photo-th', { type: 'button', title: 'Voir la photo', 'aria-label': `Voir la photo ${i + 1}`, onclick: () => viewPhoto(p, () => { list.splice(list.indexOf(p), 1); onChange(); draw(); }) }, h('img', { src: p.src, alt: '', loading: 'lazy' }))),
    h('button.btn.small.photo-add', { type: 'button', onclick: async () => { const add = await pickPhotos(); if (add.length) { list.push(...add); onChange(); draw(); } } }, icon('camera', 14), h('span', {}, label)));
  draw();
  return box;
}
