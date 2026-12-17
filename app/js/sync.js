// Synchro sans serveur : « Envoyer » partage un fichier (AirDrop, Fichiers / iCloud Drive, mail…),
// « Recevoir » l'ouvre sur l'autre appareil et garde la bonne version de chaque projet.
// Chaque appareil note la version échangée en dernier : on sait ainsi qui a changé depuis.
import { h, icon, toast, modal, fmtDate, download, slug } from './ui.js';
import { store, prefs } from './store.js';
import { uid } from './model.js';

const marks = () => prefs.get('syncMarks', {}) || {};
const mark = (p) => { const m = marks(); m[p.id] = p.updatedAt; prefs.set('syncMarks', m); };

async function shareOrDownload(blob, name) {
  const f = new File([blob], name, { type: 'application/octet-stream' });
  try {
    if (navigator.canShare?.({ files: [f] })) { await navigator.share({ files: [f], title: name }); return true; }
  } catch (e) { if (e.name === 'AbortError') return false; }
  download(blob, name); return true;
}

export async function sendProjects(projects) {
  if (!projects.length) return toast('Aucun projet à envoyer.');
  const drafts = await store.getKV('drafts', []);     // les brouillons voyagent avec la synchro
  const blob = new Blob([JSON.stringify({ format: 'scriptvoice-sync', version: 1, exportedAt: Date.now(), projects, drafts, folders: await store.getKV('folders', []) })], { type: 'application/json' });
  const name = (projects.length === 1 ? slug(projects[0].title) : 'scriptvoice-' + new Date().toISOString().slice(0, 10)) + '.svproj';
  if (await shareOrDownload(blob, name)) { projects.forEach(mark); toast(`${projects.length} projet${projects.length > 1 ? 's' : ''} prêt${projects.length > 1 ? 's' : ''} à ouvrir sur l'autre appareil.`); }
}

// Projets reçus -> ajoutés, mis à jour ou (si les deux côtés ont changé) au choix de l'utilisateur.
export async function receiveProjects(list, normalize = (p) => p) {
  const res = { added: 0, updated: 0, kept: 0, copies: 0 };
  for (let p of list) {
    p = normalize(p);
    const ex = await store.getProject(p.id);
    const last = marks()[p.id] || 0;
    if (!ex) { await store.putProject(p); mark(p); res.added++; continue; }
    if (ex.updatedAt === p.updatedAt) { mark(p); res.kept++; continue; }
    const localChanged = ex.updatedAt > last, incomingChanged = p.updatedAt > last;
    let pick = 'theirs';
    if (!incomingChanged) pick = 'mine';
    else if (localChanged) pick = await modal('Modifié des deux côtés', h('div.form', {},
      h('p', {}, `« ${p.title} » a changé sur les deux appareils depuis la dernière synchro.`),
      h('ul.small', {}, h('li', {}, `Sur cet appareil : modifié ${fmtDate(ex.updatedAt)}`), h('li', {}, `Version reçue : modifiée ${fmtDate(p.updatedAt)}`))),
      [{ label: 'Garder les deux', value: 'both' }, { label: 'Garder celle-ci', value: 'mine' }, { label: 'Prendre la reçue', value: 'theirs', primary: true }]) || 'both';
    if (pick === 'theirs') { await store.putProject(p); mark(p); res.updated++; }
    else if (pick === 'mine') { mark(p); res.kept++; }
    else { await store.putProject({ ...p, id: uid(), title: p.title + ' (autre appareil)' }); mark(p); res.copies++; }
  }
  return res;
}

export function syncSummary(r) {
  return [r.added && `${r.added} ajouté${r.added > 1 ? 's' : ''}`, r.updated && `${r.updated} mis à jour`, r.copies && `${r.copies} gardé${r.copies > 1 ? 's' : ''} en double`, r.kept && `${r.kept} déjà à jour`].filter(Boolean).join(', ') || 'rien de nouveau';
}

// Fenêtre « Synchroniser » de la bibliothèque.
export async function syncDialog({ onReceive }) {
  const all = await store.listProjects();
  const m = marks();
  const changed = all.filter(p => (m[p.id] || 0) < p.updatedAt);
  const file = h('input', { type: 'file', accept: '.svproj,.json,application/json,application/octet-stream', hidden: true, onchange: (e) => { closeD(); onReceive(e.target.files[0]); } });
  let d = null;
  const closeD = () => d?.querySelector(".modal-actions button")?.click();
  const body = h('div.form.sync', {},
    h('p', {}, 'Pour retrouver vos projets sur un autre appareil (téléphone ↔ ordinateur), sans compte ni serveur :'),
    h('ol.small', {}, h('li', {}, h('b', {}, 'Ici : '), '« Envoyer » → AirDrop, Fichiers (iCloud Drive), mail…'), h('li', {}, h('b', {}, 'Sur l\'autre appareil : '), 'ouvrez SCRIPTVOICE → Synchroniser → « Recevoir » et choisissez le fichier.')),
    h('p.small.muted', {}, 'Si un projet a changé des deux côtés, l\'appli vous demande lequel garder (ou garde les deux).'),
    h('div.sync-btns', {},
      h('button.btn.primary', { type: 'button', onclick: () => { closeD(); sendProjects(changed.length ? changed : all); } }, icon('share', 16), h('span', {}, changed.length && changed.length < all.length ? `Envoyer les ${changed.length} projet${changed.length > 1 ? 's' : ''} modifié${changed.length > 1 ? 's' : ''}` : `Envoyer tous les projets (${all.length})`)),
      changed.length && changed.length < all.length ? h('button.btn', { type: 'button', onclick: () => { closeD(); sendProjects(all); } }, h('span', {}, `Tout envoyer (${all.length})`)) : null,
      h('button.btn', { type: 'button', onclick: () => file.click() }, icon('download', 16), h('span', {}, 'Recevoir')), file));
  const pr = modal('Synchroniser', body, [{ label: 'Fermer', value: null }]);
  d = document.querySelector('dialog.modal:last-of-type');
  return pr;
}
