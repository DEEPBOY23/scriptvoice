// « Suggérer une amélioration » (ampoule) : idées gardées sur l'appareil, avec photos ou captures.
// « Envoyer » les partage (Messages, Notes, mail…) ; « Copier » met le texte prêt à coller pour Claude.
import { h, icon, toast, modal, fmtDate } from './ui.js';
import { store } from './store.js';
import { photoStrip } from './photos.js';

const load = () => store.getKV('ideas', []);
const saveAll = (l) => store.setKV('ideas', l);

const asText = (l) => 'Idées d\'amélioration pour SCRIPTVOICE :\n\n' + l.map((x, i) => `${i + 1}. ${x.text}${x.where ? ` (écran : ${x.where})` : ''}${x.photos?.length ? ` [${x.photos.length} photo${x.photos.length > 1 ? 's' : ''}]` : ''}`).join('\n');

async function share(l) {
  const text = asText(l);
  const files = [];
  l.forEach((x, i) => (x.photos || []).forEach((p, k) => {
    const b = atob(p.src.split(',')[1]); const a = new Uint8Array(b.length); for (let j = 0; j < b.length; j++) a[j] = b.charCodeAt(j);
    files.push(new File([a], `idee-${i + 1}-${k + 1}.jpg`, { type: 'image/jpeg' }));
  }));
  try {
    if (files.length && navigator.canShare?.({ files, text })) return await navigator.share({ files, text });
    if (navigator.share) return await navigator.share({ text });
  } catch (e) { if (e.name === 'AbortError') return; }
  copy(l);
}
async function copy(l) {
  try { await navigator.clipboard.writeText(asText(l)); toast('Idées copiées : collez-les dans la conversation avec Claude.'); }
  catch { toast('Copie impossible sur cet appareil.', { kind: 'err' }); }
}

export function ideaBtn() {
  return h('button.icon-btn', { onclick: ideaDialog, title: 'Suggérer une amélioration', 'aria-label': 'Suggérer une amélioration' }, icon('idea'));
}

export async function ideaDialog() {
  const list = await load();
  const where = (document.querySelector('.tab.active .tab-l')?.textContent || (document.querySelector('.app.home') ? 'Bibliothèque' : '')).trim();
  const photos = [];
  const ta = h('textarea.inp', { rows: 3, placeholder: 'Ce qui vous gêne, ce que vous aimeriez…', 'aria-label': 'Votre idée' });
  const box = h('div.ideas-list');
  const draw = () => box.replaceChildren(...(list.length ? [
    h('p.small.muted', {}, `${list.length} idée${list.length > 1 ? 's' : ''} gardée${list.length > 1 ? 's' : ''} sur cet appareil`),
    ...list.map(x => h('div.idea', {},
      h('div.idea-main', {}, h('p', {}, x.text), h('p.small.muted', {}, [fmtDate(x.at), x.where].filter(Boolean).join(' · ')),
        x.photos?.length ? photoStrip(x.photos, () => saveAll(list), { label: 'Ajouter' }) : null),
      h('button.icon-btn', { type: 'button', title: 'Supprimer', 'aria-label': 'Supprimer cette idée', onclick: () => { list.splice(list.indexOf(x), 1); saveAll(list); draw(); } }, icon('trash', 16)))),
    h('div.paste-btns', {},
      h('button.btn.small', { type: 'button', onclick: () => share(list) }, icon('share', 14), h('span', {}, 'Envoyer')),
      h('button.btn.small', { type: 'button', onclick: () => copy(list) }, icon('file', 14), h('span', {}, 'Copier pour Claude')))] : []));
  draw();
  const body = h('div.form', {},
    h('label.fld-l', {}, h('span', {}, 'Nouvelle idée' + (where ? ` (écran : ${where})` : '')), ta),
    photoStrip(photos, () => {}, { label: 'Ajouter une photo ou une capture' }),
    box);
  const r = await modal('Suggérer une amélioration', body, [{ label: 'Fermer', value: null }, { label: 'Garder l\'idée', primary: true, value: true }]);
  if (!r) return;
  const text = ta.value.trim();
  if (!text && !photos.length) return;
  list.unshift({ id: 'id' + Date.now().toString(36), text: text || '(photo)', where, photos, at: Date.now() });
  await saveAll(list);
  toast('Idée gardée. Touchez l\'ampoule puis « Envoyer » pour me la transmettre.');
}
