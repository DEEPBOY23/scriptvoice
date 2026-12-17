// SCRIPTVOICE — application (PWA, local-first, sans compte).
import { h, icon, btn, toast, modal, confirmBox, fmtTime, fmtDate, download, slug, setCharColor, onLongPress, actionSheet } from './ui.js';
import { store, TRASH_DAYS, prefs } from './store.js';
import { reactRoles, newProject, addCharacter, renameCharacter, el, displayText, scenesOf, moveScene, estimateDuration, fmtDuration, uid, norm, TYPE_SHORT, defaultSettings, findCharacterByName, CHAR_COLORS, COLOR_PRESETS, GRADIENTS, insertTake, duplicateScene, deleteScene, forVersion, formatSceneHeading as formatSceneHeadingSafe } from './model.js';
import { createEditor } from './editor.js';
import { createReview, reviewItems } from './review.js';
import { toFountain, fromFountain, toScriptText } from './fountain.js';
import { paginate } from './paginate.js';
import { openPaste } from './pastegame.js';
import { parseScript, materialize, classifyLine } from './scriptparse.js';
import { aiConf, setAiConf, aiReady, aiFormat, aiTest, PROVIDERS } from './ai.js';
import { photoStrip, pickPhotos } from './photos.js';
import { ideaBtn } from './ideas.js';
import { draftsSection, mergeDrafts } from './drafts.js';
import { syncDialog, receiveProjects, syncSummary, sendProjects } from './sync.js';

const app = document.getElementById('app');
let P = null;                 // projet ouvert
let editor = null, review = null;
let saveT = null, histT = null, typing = false;
let hist = { undo: [], redo: [], last: null };
let fontsB64 = null;

// ---------------------------------------------------------------------------
// Thème
// « Mes couleurs » : null = couleur d'origine (qui suit le thème clair / sombre)
const MY_COLORS = [
  ['cam', 'Mouvements de caméra (lignes CAM)', 'Travelling lent vers Marius'],
  ['act', 'Actions (ACT)', 'Amandine coupe le micro de son téléphone.'],
  ['react', 'Réactions (REACT)', 'Amandine souffle par le nez.'],
  ['tone', 'Ton (avant une réplique)', '(sèche)'],
  ['shot', 'Numéros de plan', '[9]'],
  ['scene', 'En-têtes de scène', 'INT. SALON — NUIT'],
];
const myColors = () => ({ ...(prefs.get('myColors', {}) || {}), cam: prefs.get('camColor', '#0f8b8d') === '#0f8b8d' ? (prefs.get('myColors', {}) || {}).cam || null : prefs.get('camColor') });
function applyMyColors() {
  const c = myColors(), st = document.documentElement.style;
  for (const [k] of MY_COLORS) if (k !== 'cam') { if (c[k]) st.setProperty('--c-' + k, c[k]); else st.removeProperty('--c-' + k); }
}
function applyNameColors() { applyMyColors(); document.documentElement.style.setProperty('--cam', myColors().cam || '#0f8b8d'); document.body.classList.toggle('names-color', prefs.get('colorNames', true)); document.body.classList.toggle('lines-color', prefs.get('colorLines', true)); }
function applyTheme() {
  const t = prefs.get('theme', 'auto');
  if (t === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t;
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() || '#111');
}
function themeBtn() {
  const order = ['auto', 'light', 'dark'];
  const t = prefs.get('theme', 'auto');
  const b = h('button.icon-btn', { title: { auto: 'Thème : automatique', light: 'Thème : clair', dark: 'Thème : sombre' }[t], 'aria-label': 'Changer de thème', onclick: () => {
    prefs.set('theme', order[(order.indexOf(prefs.get('theme', 'auto')) + 1) % 3]); applyTheme(); b.replaceWith(themeBtn());
  } }, icon({ auto: 'auto', light: 'sun', dark: 'moon' }[t]));
  return b;
}

// ---------------------------------------------------------------------------
// Sauvegarde automatique + annuler/rétablir
const SNAP_KEYS = ['title', 'author', 'contact', 'nameKind', 'characters', 'elements', 'sceneNotes', 'notes', 'settings'];
const snap = () => JSON.stringify(SNAP_KEYS.map(k => P[k]));
function applySnap(s) { JSON.parse(s).forEach((v, i) => { P[SNAP_KEYS[i]] = v; }); }

function change({ structural = false } = {}) {
  if (!P) return;
  P.updatedAt = Date.now();
  if (P.syncedAt) P.syncPending = true;
  setSaveState('…');
  clearTimeout(saveT);
  saveT = setTimeout(save, 400);
  clearTimeout(histT);
  const rec = () => { const cur = snap(); if (cur !== hist.last) { hist.undo.push(hist.last); if (hist.undo.length > 300) hist.undo.shift(); hist.redo = []; hist.last = cur; } updateUndo(); };
  if (structural) { typing = false; rec(); }
  else {
    // frappe : une étape d'annulation par rafale, enregistrée tout de suite (sinon une action juste après la fusionnait
    // avec le texte tapé, et l'annuler effaçait aussi ce texte)
    if (!typing) { hist.undo.push(hist.last); if (hist.undo.length > 300) hist.undo.shift(); hist.redo = []; typing = true; }
    hist.last = snap(); updateUndo();
    histT = setTimeout(() => { typing = false; }, 700);
  }
  if (structural) refreshSide();
}
async function save() {
  if (!P) return;
  try { await store.putProject(P); setSaveState('Enregistré'); } catch (e) { setSaveState('Erreur de sauvegarde'); toast('Sauvegarde locale impossible : ' + e.message, { kind: 'err' }); }
}
function setSaveState(t) { const s = document.querySelector('.savestate'); if (s) s.textContent = t; }
function updateUndo() {
  document.querySelectorAll('[data-act=undo]').forEach(b => b.disabled = !hist.undo.length);
  document.querySelectorAll('[data-act=redo]').forEach(b => b.disabled = !hist.redo.length);
}
function undo() {
  editor?.commitActive();
  clearTimeout(histT); typing = false; const cur = snap(); if (cur !== hist.last) { hist.undo.push(hist.last); hist.last = cur; hist.redo = []; }
  if (!hist.undo.length) return;
  hist.redo.push(hist.last); hist.last = hist.undo.pop(); applySnap(hist.last); afterHistory();
}
function redo() {
  clearTimeout(histT); typing = false;
  if (!hist.redo.length) return;
  hist.undo.push(hist.last); hist.last = hist.redo.pop(); applySnap(hist.last); afterHistory();
}
function afterHistory() { P.updatedAt = Date.now(); save(); renderTab(); updateUndo(); }

addEventListener('keydown', (ev) => {
  if (!P) return;
  const mod = ev.metaKey || ev.ctrlKey;
  // dans une fenêtre ou un champ hors du script (mouvement de caméra, nom…), ⌘Z annule la saisie de ce champ, pas le script
  const tg = ev.target;
  if (mod && /^[zy]$/i.test(ev.key) && (document.querySelector('dialog[open]') || (tg?.matches?.('input, textarea, select, [contenteditable]') && !tg.closest('.script')))) return;
  if (mod && ev.key.toLowerCase() === 'z') { ev.preventDefault(); ev.shiftKey ? redo() : undo(); }
  else if (mod && ev.key.toLowerCase() === 'y') { ev.preventDefault(); redo(); }
  else if (mod && ev.key.toLowerCase() === 's') { ev.preventDefault(); editor?.commitActive(); save(); toast('Enregistré sur cet appareil.'); }
});

// ---------------------------------------------------------------------------
// Routeur
function route() {
  editor?.selectMode(false);
  document.querySelector('.mv-bar')?.remove();
  const m = location.hash.match(/^#\/p\/([^/]+)(?:\/(\w+))?/);
  if (m) return openProject(m[1], m[2] || 'write');
  const f = location.hash.match(/^#\/f\/([^/]+)\/(tech|actors)$/);
  P = null;
  if (f) return renderSub(decodeURIComponent(f[1]), f[2]);
  return renderHome();
}
const refreshView = () => route();   // réaffiche l'écran courant (accueil ou page d'un sous-dossier)
addEventListener('hashchange', route);
const go = (hash) => { if (location.hash !== hash) location.hash = hash; else route(); };

// ---------------------------------------------------------------------------
// Accueil : bibliothèque
async function renderHome() {
  document.title = 'SCRIPTVOICE';
  const trash = await store.listTrash();
  const list = (await store.listProjects()).sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0));   // épinglés en haut
  await loadFolders();
  projIndex = new Map(list.map(p => [p.id, p]));
  // copies faites avant les numéros (1.21.0) : on leur donne leur numéro fixe une fois pour toutes
  for (const c of list.filter(x => x.duplicatedFrom && !x.no).sort((a, b) => a.createdAt - b.createdAt)) {
    const src = list.find(x => x.id === c.duplicatedFrom);
    const fam = src ? (src.family || src.id) : c.duplicatedFrom;
    if (src && !src.no) { src.no = 1; src.family = fam; await store.putProject(src); }
    c.family = fam; c.no = Math.max(1, ...list.filter(x => (x.family || x.id) === fam && x !== c).map(x => x.no || 1)) + 1;
    await store.putProject(c);
  }
  const q = h('input.inp.search', { type: 'search', placeholder: 'Rechercher un script, un brouillon, un personnage, une réplique…', 'aria-label': 'Rechercher' });
  const grid = h('div.lib');
  const fill = () => {
    const s = norm(q.value);
    const items = list.filter(p => !s || norm(p.title).includes(s) || p.characters.some(c => norm(c.name).includes(s)) || p.elements.some(e => norm(e.text).includes(s)));
    const empty = items.length ? [] : [h('div.lib-empty', {}, list.length ? 'Aucun résultat.' : h('div', {}, h('p.big', {}, 'Aucun scénario pour l\'instant.'), h('p.muted', {}, 'Créez un projet, puis écrivez ou collez votre script : les personnages sont reconnus tout seuls, chacun avec sa couleur.')))];
    // dossiers : un script range ses versions dans p.folder ; les dossiers viennent des scripts eux-mêmes
    const names = folderNames(list);
    if (!names.length) { grid.className = 'lib'; return grid.replaceChildren(...items.map(card), ...empty); }
    grid.className = 'lib-folders';
    const closed = new Set(prefs.get('foldersClosed', []));
    const boxes = names.map(n => {
      const its = items.filter(p => p.folder === n);
      if (s && !its.length) return null;
      const d = h('details.folder', { open: s ? true : !closed.has(n) },
        h('summary.folder-head', {}, icon('folder', 18), h('b', {}, n), h('span.muted.small', {}, `${its.length} script${its.length > 1 ? 's' : ''}`),
          h('button.card-more.folder-more', { type: 'button', title: 'Renommer, retirer le dossier', 'aria-label': `Actions du dossier ${n}`, onclick: (ev) => { ev.preventDefault(); ev.stopPropagation(); folderMenu(n, list); } }, icon('dots', 18))),
        ...folderInside(n, its, !!s));
      d.addEventListener('toggle', () => { if (s) return; const c = new Set(prefs.get('foldersClosed', [])); d.open ? c.delete(n) : c.add(n); prefs.set('foldersClosed', [...c]); });
      return d;
    });
    const loose = items.filter(p => !p.folder);
    grid.replaceChildren(...boxes.filter(Boolean),
      ...(loose.length ? [h('h3.folder-loose', {}, 'Hors dossier'), h('div.lib', {}, ...loose.map(card))] : []), ...empty);
  };
  const draftsBox = h('div.drafts-box');
  const fillDrafts = async () => draftsBox.replaceChildren(await draftsSection({ query: q.value, refresh: fillDrafts,
    onOpenScript: (id) => go(`#/p/${id}/write`),
    onConvert: async (d) => {        // brouillon -> nouveau script, texte prêt dans l'outil Coller (analyse lancée)
      const p = newProject({ title: d.title.trim() || `Brouillon n° ${d.no}`, nameKind: 'définitif' });
      p.settings = { ...defaultSettings(), ...(p.settings || {}) };
      p.pasteWork = { text: d.text, parsed: null, extra: [], ignore: [], orig: null, at: Date.now() };
      p.fromDraft = d.id;
      await store.putProject(p);
      pasteAuto = true;
      toast(`Script « ${p.title} » créé : vérifiez qui parle, puis « Ajouter au scénario ».`, { ms: 5000 });
      go(`#/p/${p.id}/paste`);
      return p.id;
    } }));
  q.addEventListener('input', () => { fill(); fillDrafts(); });
  const file = h('input', { type: 'file', accept: '.fountain,.txt,.svproj,.json,.pdf,application/pdf', hidden: true, onchange: (e) => importFile(e.target.files[0]) });
  app.className = 'app home';
  app.replaceChildren(
    h('header.topbar', {}, h('div.brand', {}, h('span.logo', { 'aria-hidden': 'true' }), 'SCRIPTVOICE'), h('div.spacer'), h('button.icon-btn', { onclick: () => syncDialog({ onReceive: importFile }), 'aria-label': 'Synchroniser', title: 'Synchroniser avec un autre appareil' }, icon('sync')), ideaBtn(), h('button.icon-btn', { onclick: openSettings, 'aria-label': 'Réglages', title: 'Réglages' }, icon('gear')), themeBtn()),
    h('main.home-main', {},
      h('div.home-head', {},
        h('h1', {}, 'Scénarios'),
        h('div.home-actions', {}, btn('Nouveau projet', newProjectDialog, { icon: 'plus', cls: 'primary' }), btn('Synchroniser', () => syncDialog({ onReceive: importFile }), { icon: 'sync' }), btn('Ouvrir un fichier', () => file.click(), { icon: 'upload' }), file)),
      q,
      draftsBox,
      h('div.drafts-head.lib-head', {}, h('h2.lib-title', {}, 'Scripts'),
        h('button.btn.small', { type: 'button', onclick: newFolder }, icon('folder', 14), h('span', {}, 'Nouveau dossier'))),
      grid,
      trash.length ? h('button.btn.ghost.trash-btn', { onclick: () => trashDialog(trash) }, icon('trash', 16), h('span', {}, `Corbeille (${trash.length})`)) : null,
      h('p.foot', {}, 'Données stockées sur cet appareil uniquement · aucun compte · aucune télémétrie')));
  fill(); fillDrafts();
}

let projIndex = new Map();
// version comédiens faite à partir d'un script technique : prévient si le technique a été modifié depuis
function techChanged(p) {
  if (p.kind !== 'actors' || !p.duplicatedFrom) return null;
  const src = projIndex.get(p.duplicatedFrom);
  return src && src.kind === 'tech' && src.updatedAt > (p.srcAt || p.createdAt) ? src : null;
}
function card(p) {
  const src = techChanged(p);
  const sc = scenesOf(p).filter(s => s.id).length;
  const c = h('a.card', { href: `#/p/${p.id}/write`, class: [p.pinned ? 'pinned' : '', p.duplicatedFrom ? 'is-copy' : '', p.kind === 'tech' ? 'is-tech' : ''].join(' ').trim() },
    p.pinned ? h('span.card-pin', { title: 'Épinglé', 'aria-label': 'Épinglé' }, icon('pin', 14)) : null,
    h('button.card-more', { type: 'button', title: 'Épingler, mettre à la corbeille…', 'aria-label': 'Plus d\'actions', onclick: (ev) => { ev.preventDefault(); ev.stopPropagation(); cardMenu(p); } }, icon('dots', 18)),
    h('div.card-page', { 'aria-hidden': 'true' }, (p.kind === 'actors' ? p.elements.filter(e => e.type !== 'cam') : p.elements).slice(0, 7).map(e => h('div', { class: 'mini-' + e.type }, displayText(p, e).slice(0, 40)))),
    h('div.card-body', {},
      h('h3', {}, p.no ? h('span.card-no', { title: p.no === 1 ? 'Original (n°1)' : `Copie n°${p.no}` }, `n°${p.no}`) : null, p.title || 'Sans titre'),
      h('p.muted', {}, [`${sc} scène${sc > 1 ? 's' : ''}`, `${p.characters.length} perso.`, `≈ ${fmtDuration(estimateDuration(p))}`].join(' · ')),
      h('p.card-foot', {}, h('span.muted', {}, fmtDate(p.updatedAt))),
      src ? h('div.card-alert', {},
        h('button.card-alert-t', { type: 'button', title: 'Ouvrir le script technique', onclick: (ev) => { ev.preventDefault(); ev.stopPropagation(); go(`#/p/${src.id}/write`); } }, `⚠️ Le technique « ${src.title} » a changé depuis`),
        h('button.card-alert-x', { type: 'button', title: 'Masquer cette alerte', 'aria-label': 'Masquer l\'alerte', onclick: async (ev) => { ev.preventDefault(); ev.stopPropagation(); p.srcAt = src.updatedAt; await store.putProject(p); toast('Alerte masquée. Elle reviendra si le technique change encore.'); refreshView(); } }, icon('x', 14))) : null));
  // appui long (ou clic droit) : épingler / supprimer
  onLongPress(c, () => cardMenu(p));
  return c;
}

async function trashDialog(items) {
  const days = (p) => Math.max(1, TRASH_DAYS - Math.floor((Date.now() - p.trashedAt) / 864e5));
  const box = h('div.trash-list');
  const fill = () => box.replaceChildren(...(items.length ? items.map(p => h('div.trash-row', {},
    h('div.trash-txt', {}, h('b', {}, p.title || 'Sans titre'), h('small.muted', {}, `supprimé ${fmtDate(p.trashedAt)} · effacé dans ${days(p)} jour${days(p) > 1 ? 's' : ''}`)),
    h('button.btn.small', { onclick: async () => { await restoreScript(p); items.splice(items.indexOf(p), 1); fill(); toast(`« ${p.title} » est revenu dans vos scénarios.`); refreshView(); } }, icon('undo', 14), h('span', {}, 'Restaurer')),
    h('button.btn.small.danger', { onclick: async () => {
      if (!(await confirmBox('Effacer pour de bon ?', `« ${p.title || 'Sans titre'} » sera effacé de cet appareil. Impossible de le récupérer ensuite.`, 'Effacer définitivement', true))) return;
      await store.deleteProject(p); items.splice(items.indexOf(p), 1); fill(); refreshView();
    } }, icon('trash', 14), h('span', {}, 'Effacer')))) : [h('p.muted', {}, 'La corbeille est vide.')]));
  fill();
  await modal('Corbeille', h('div', {}, h('p.small.muted', {}, `Les scripts supprimés restent ici ${TRASH_DAYS} jours, puis sont effacés automatiquement.`), box), [{ label: 'Fermer', value: null, primary: true }]);
}

function cardMenu(p) {
  const sc = scenesOf(p).filter(s => s.id).length;
  actionSheet(p.title || 'Sans titre', `${sc} scène${sc > 1 ? 's' : ''} · modifié ${fmtDate(p.updatedAt)}`, [
    { label: p.pinned ? 'Désépingler' : 'Épingler en haut de la liste', icon: 'pin', run: async () => {
      if (p.pinned) delete p.pinned; else p.pinned = true;
      await store.putProject(p);                 // la date de modification ne change pas
      toast(p.pinned ? `« ${p.title} » est épinglé en haut.` : `« ${p.title} » n'est plus épinglé.`);
      refreshView();
    } },
    { label: 'Dupliquer (nouvelle version)', icon: 'copy', run: () => duplicateProject(p) },
    p.no ? { label: `Changer le numéro (n°${p.no})…`, icon: 'hash', run: () => changeNo(p) } : null,
    { label: p.kind === 'tech' ? '✓ Version technique (retirer)' : 'Classer en version technique', icon: 'video', run: () => setKind(p, 'tech') },
    { label: p.kind === 'actors' ? '✓ Version comédiens (retirer)' : 'Classer en version comédiens', icon: 'users', run: () => setKind(p, 'actors') },
    { label: p.folder ? `Ranger dans… (${p.folder}${p.kind ? ' › ' + KINDS[p.kind].label : ''})` : 'Ranger dans…', icon: 'folder', run: () => moveToFolder(p) },
    { label: 'Renommer', icon: 'pen', run: async () => {
      const v = await modal('Renommer le scénario', h('input.inp', { name: 't', value: p.title || '', autocomplete: 'off', 'aria-label': 'Nouveau titre' }), [{ label: 'Annuler', value: null }, { label: 'Renommer', primary: true, collect: d => d.querySelector('[name=t]').value.trim() }]);
      if (!v || v === p.title) return;
      p.title = v; p.updatedAt = Date.now(); await store.putProject(p);
      toast(`Renommé en « ${v} ».`); refreshView();
    } },
    { label: 'Supprimer…', icon: 'trash', danger: true, run: async () => {
      const how = await modal('Supprimer ce script ?', h('div', {}, h('p', {}, h('b', {}, p.title || 'Sans titre')),
        h('p.small.muted', {}, `Corbeille : il reste ${TRASH_DAYS} jours, vous pouvez le récupérer. Définitivement : il est effacé tout de suite, impossible de le récupérer.`)),
        [{ label: 'Annuler', value: null }, { label: 'Supprimer définitivement', value: 'kill', danger: true }, { label: 'Mettre à la corbeille', value: 'trash', primary: true }]);
      if (how === 'trash') {
        await store.trashProject(p);
        toast(`« ${p.title || 'Sans titre'} » est dans la corbeille (${TRASH_DAYS} jours).`, { action: { label: 'Annuler', run: async () => { await restoreScript(p); refreshView(); } } });
      } else if (how === 'kill') {
        if (!(await confirmBox('Effacer pour de bon ?', `« ${p.title || 'Sans titre'} » sera effacé de cet appareil. Impossible de le récupérer ensuite.`, 'Effacer définitivement', true))) return;
        await store.deleteProject(p);
        toast(`« ${p.title || 'Sans titre'} » est effacé définitivement.`);
      } else return;
      refreshView();
    } },
  ]);
}

// ---- Dossiers et versions ------------------------------------------------
// dossiers vides créés depuis l'accueil : gardés à part (kv 'folders'), les autres viennent des scripts
let emptyFolders = [];
const loadFolders = async () => { emptyFolders = await store.getKV('folders', []); };
const saveFolders = (a) => { emptyFolders = [...new Set(a.filter(Boolean))]; return store.setKV('folders', emptyFolders); };
const folderNames = (list) => [...new Set([...list.map(p => p.folder), ...emptyFolders].filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr', { numeric: true, sensitivity: 'base' }));

async function askName(title, value, okLabel, hint) {
  return modal(title, h('div', {}, hint ? h('p.small.muted', {}, hint) : null, h('input.inp', { name: 't', value, autocomplete: 'off', 'aria-label': title })),
    [{ label: 'Annuler', value: null }, { label: okLabel, primary: true, collect: d => d.querySelector('[name=t]').value.trim() }]);
}

// copie complète : texte, personnages, notes, prises (le son est recopié, pas partagé)
async function duplicateProject(p) {
  const base = (p.title || 'Sans titre').replace(/\s*\((copie|v\d+)\)$/i, '');
  const v = await askName('Dupliquer le script', `${base} (copie)`, 'Dupliquer', 'L\'original ne bouge pas. Donnez un nom à la nouvelle version.');
  if (!v) return;
  let json = JSON.stringify(p);
  const recs = [];
  for (const r of p.recordings || []) { const nid = uid('r_'); recs.push([r.id, nid]); json = json.split(JSON.stringify(r.id)).join(JSON.stringify(nid)); }
  const c = JSON.parse(json);
  for (const [a, b] of recs) { const au = await store.getAudio(a); if (au?.blob) await store.putAudio(b, au.blob, au.name); }
  // numéro fixe : l'original est n°1, chaque copie prend le numéro suivant de la famille (jamais réattribué)
  const fam = p.family || p.id;
  const all = (await store.listProjects()).filter(x => (x.family || x.id) === fam);   // seulement les scripts encore là (pas la corbeille)
  if (!p.no) { p.no = 1; p.family = fam; await store.putProject(p); }
  const no = Math.max(1, ...all.map(x => x.no || 1)) + 1;
  Object.assign(c, { id: uid('p_'), title: v, createdAt: Date.now(), updatedAt: Date.now(), duplicatedFrom: p.id, family: fam, no, srcAt: p.updatedAt });
  delete c.familyMax; delete c.pdfName;
  delete c.pinned; delete c.pasteWork; delete c.fromDraft; delete c.trashedAt;
  await store.putProject(c);
  toast(`Copie n°${no} « ${v} » créée${c.folder ? ` dans « ${c.folder} »` : ''}. L'original est intact.`);
  refreshView();
}

const KINDS = { tech: { label: 'Version technique', short: 'Technique', ico: '🎬', sub: 'Avec les mouvements de caméra' }, actors: { label: 'Version comédiens', short: 'Comédiens', ico: '🎭', sub: 'Sans les lignes caméra' } };

// intérieur d'un dossier : sous-dossiers Technique / Comédiens (nombre + miniatures visibles fermés), puis les autres scripts
function folderInside(n, its, searching) {
  if (!its.length) return [h('p.muted.small.folder-empty', {}, 'Dossier vide. Pour y mettre un script : ⋯ sur le script → « Ranger dans… ».')];
  const subs = Object.entries(KINDS).map(([k, K]) => {
    const ks = its.filter(p => p.kind === k);
    if (!ks.length) return null;
    const head = h('a.sub-head', { href: `#/f/${encodeURIComponent(n)}/${k}` }, h('span.sub-ic', { 'aria-hidden': 'true' }, K.ico),
      h('span.sub-t', {}, h('b', {}, K.label), h('span', {}, K.sub),
        h('span.minis', { 'aria-hidden': 'true' }, ...ks.slice(0, 12).map(p => h('i', { class: p.duplicatedFrom ? 'is-copy' : '' })))),
      h('span.sub-count', {}, `${ks.length} script${ks.length > 1 ? 's' : ''}`), h('span.sub-go', { 'aria-hidden': 'true' }, '›'));
    // en recherche : les scripts trouvés s'affichent directement sous le sous-dossier
    const d = h('div.sub', { class: 'sub-' + k }, head, searching ? h('div.lib', {}, ...ks.map(card)) : null);
    return d;
  }).filter(Boolean);
  const rest = its.filter(p => !KINDS[p.kind]);
  return [...subs, ...(rest.length ? [h('div.lib', { class: subs.length ? 'lib-rest' : '' }, ...rest.map(card))] : [])];
}

// page d'un sous-dossier : « Le micro › Version comédiens », toutes ses cartes
async function renderSub(n, k) {
  const K = KINDS[k];
  const list = await store.listProjects();
  await loadFolders();
  projIndex = new Map(list.map(p => [p.id, p]));
  const ks = list.filter(p => p.folder === n && p.kind === k).sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || b.updatedAt - a.updatedAt);
  document.title = `${K.short} · ${n} — SCRIPTVOICE`;
  app.className = 'app home';
  app.replaceChildren(
    h('header.topbar', {}, h('a.icon-btn', { href: '#/', 'aria-label': 'Retour à l\'accueil', title: 'Retour à l\'accueil' }, icon('back')), h('div.brand', {}, h('span.logo', { 'aria-hidden': 'true' }), 'SCRIPTVOICE'), h('div.spacer'), themeBtn()),
    h('main.home-main', {},
      h('nav.sub-crumb', {}, h('a', { href: '#/' }, '📁 ' + n), h('span', { 'aria-hidden': 'true' }, ' › '), h('b', {}, `${K.ico} ${K.label}`)),
      h('div.home-head', {}, h('h1', {}, K.label, ' ', h('span.sub-count', {}, `${ks.length} script${ks.length > 1 ? 's' : ''}`))),
      ks.length ? h('div.lib', {}, ...ks.map(card)) : h('div.lib-empty', {}, h('p', {}, 'Plus aucun script ici.'), h('a.btn', { href: '#/' }, 'Retour à l\'accueil'))));
  scrollTo(0, 0);
}

// classer en un toucher : le script passe en jaune (technique) et va dans le sous-dossier du même nom
async function setKind(p, k) {
  if (p.kind === k) delete p.kind; else p.kind = k;
  await store.putProject(p);
  const K = KINDS[k];
  toast(p.kind ? `« ${p.title} » classé en ${K.label.toLowerCase()}${p.folder ? ` (dans « ${p.folder} » › ${K.short})` : ' — rangez-le dans un dossier pour le voir dans son sous-dossier'}.` : `« ${p.title} » n'est plus en ${K.label.toLowerCase()}.`, { ms: 4500 });
  refreshView();
}

const familyOf = async (p) => (await store.listProjects()).filter(x => x.id !== p.id && (x.family || x.id) === (p.family || p.id));
async function changeNo(p) {
  const used = new Set((await familyOf(p)).map(x => x.no || 1));
  const v = await askName('Changer le numéro', String(p.no), 'Changer', `Numéros déjà pris dans cette famille : ${[...used].sort((a, b) => a - b).join(', ') || 'aucun'}.`);
  if (v == null || v === '') return;
  const n = parseInt(v, 10);
  if (!(n >= 1 && n <= 999) || String(n) !== v.trim()) return toast('Donnez un nombre entier, par exemple 3.');
  if (used.has(n)) return toast(`Le n°${n} est déjà pris par un autre script de la famille.`);
  p.no = n; await store.putProject(p); toast(`« ${p.title} » est maintenant n°${n}.`); refreshView();
}
// restaurer depuis la corbeille : si son numéro a été repris entre-temps, il prend le suivant libre
async function restoreScript(p) {
  await store.restoreProject(p);
  if (!p.no) return;
  const fam = await familyOf(p);
  if (fam.some(x => (x.no || 1) === p.no)) { p.no = Math.max(1, ...fam.map(x => x.no || 1)) + 1; await store.putProject(p); toast(`« ${p.title} » est revenu, avec le n°${p.no} (son ancien numéro était repris).`); }
}

async function moveToFolder(p) {
  const list = await store.listProjects();
  const names = folderNames(list);
  let folder = p.folder || '', kind = p.kind || '';
  const box = h('div.rg');
  const draw = () => {
    const opt = (on, label, fn) => h('button.rg-opt', { type: 'button', class: on ? 'on' : '', onclick: () => { fn(); draw(); } }, label);
    box.replaceChildren(
      h('p.rg-lab', {}, 'Dossier'),
      h('div.rg-opts', {}, ...names.map(n => opt(folder === n, '📁 ' + n, () => { folder = n; })),
        h('div.rg-new', {}, h('input.inp', { name: 'nf', placeholder: '＋ Nouveau dossier…', value: names.includes(folder) ? '' : folder, autocomplete: 'off', 'aria-label': 'Nouveau dossier', oninput: (e) => { folder = e.target.value.trim(); box.querySelectorAll('.rg-opts .rg-opt').forEach(b => b.classList.remove('on')); } })),
        opt(!folder, 'Hors dossier', () => { folder = ''; })),
      h('p.rg-lab', {}, 'Sous-dossier'),
      h('div.rg-pair', {}, ...Object.entries(KINDS).map(([k, K]) => opt(kind === k, `${K.ico} ${K.short}`, () => { kind = kind === k ? '' : k; }))),
      h('p.small.muted', {}, kind ? `S'ouvrira en ${KINDS[kind].label.toLowerCase()}.` : 'Sans sous-dossier : rangé directement dans le dossier.'));
  };
  draw();
  const ok = await modal('Ranger dans…', h('div', {}, h('p.small.muted', {}, p.title || 'Sans titre'), box), [{ label: 'Annuler', value: null }, { label: 'Ranger', primary: true, value: true }]);
  if (!ok) return;
  if (folder) p.folder = folder; else delete p.folder;
  if (kind) p.kind = kind; else delete p.kind;
  await store.putProject(p);
  if (folder && !emptyFolders.includes(folder)) await saveFolders([...emptyFolders, folder]);   // un dossier reste tant qu'on ne le retire pas
  toast(folder ? `« ${p.title} » rangé dans « ${folder}${kind ? ' › ' + KINDS[kind].short : ''} ».` : `« ${p.title} » est hors dossier.`);
  refreshView();
}

async function newFolder() {
  const n = await askName('Nouveau dossier', '', 'Créer', 'Par exemple le nom du film. Vous y rangerez vos scripts avec ⋯ → « Ranger dans… ».');
  if (!n) return;
  const list = await store.listProjects();
  const ex = folderNames(list).find(x => x.localeCompare(n, 'fr', { sensitivity: 'base' }) === 0);
  if (ex) return toast(`Le dossier « ${ex} » existe déjà.`);
  await saveFolders([...emptyFolders, n]);
  const c = new Set(prefs.get('foldersClosed', [])); c.delete(n); prefs.set('foldersClosed', [...c]);
  toast(`Dossier « ${n} » créé.`); refreshView();
}

function folderMenu(n, list) {
  const its = list.filter(p => p.folder === n);
  actionSheet(n, `${its.length} script${its.length > 1 ? 's' : ''}`, [
    { label: 'Renommer le dossier', icon: 'pen', run: async () => {
      const v = await askName('Renommer le dossier', n, 'Renommer');
      if (!v || v === n) return;
      for (const p of its) { p.folder = v; await store.putProject(p); }
      if (emptyFolders.includes(n)) await saveFolders(emptyFolders.map(x => x === n ? v : x));
      toast(`Dossier renommé en « ${v} ».`); refreshView();
    } },
    { label: 'Retirer le dossier (garder les scripts)', icon: 'trash', danger: true, run: async () => {
      const wasEmpty = emptyFolders.includes(n);
      for (const p of its) { delete p.folder; await store.putProject(p); }
      if (wasEmpty) await saveFolders(emptyFolders.filter(x => x !== n));
      toast(its.length ? `Dossier « ${n} » retiré. Les ${its.length} script(s) sont « Hors dossier ».` : `Dossier « ${n} » retiré.`, { action: { label: 'Annuler', run: async () => { for (const p of its) { p.folder = n; await store.putProject(p); } if (wasEmpty) await saveFolders([...emptyFolders, n]); refreshView(); } } });
      refreshView();
    } },
  ]);
}

async function newProjectDialog() {
  const rows = h('div.charrows');
  const addRow = (v = '') => rows.append(h('input.inp', { name: 'c', placeholder: `Personnage ${rows.children.length + 1}`, value: v, autocomplete: 'off' }));
  addRow(); addRow();
  const body = h('div.form', {},
    h('label.fld-l', {}, h('span', {}, 'Titre'), h('input.inp', { name: 't', placeholder: 'Sans titre', autocomplete: 'off' })),
    h('label.fld-l', {}, h('span', {}, 'Auteur (facultatif)'), h('input.inp', { name: 'a', value: prefs.get('author', ''), autocomplete: 'name' })),
    h('fieldset.fld-l', {}, h('legend', {}, 'Les prénoms de vos personnages sont-ils…'),
      h('div.seg', {},
        h('label', {}, h('input', { type: 'radio', name: 'k', value: 'provisoire', checked: true }), h('span', {}, h('b', {}, 'Provisoires'), h('small', {}, 'ex. « Perso A », à renommer plus tard'))),
        h('label', {}, h('input', { type: 'radio', name: 'k', value: 'définitif' }), h('span', {}, h('b', {}, 'Définitifs'), h('small', {}, 'les vrais prénoms du scénario'))))),
    h('div.fld-l', {}, h('span', {}, 'Personnages (facultatif : ils sont aussi reconnus quand vous collez un script)'), rows, h('button.btn.ghost', { type: 'button', onclick: () => addRow() }, icon('plus', 16), h('span', {}, 'Ajouter un personnage'))));
  const r = await modal('Nouveau projet', body, [{ label: 'Annuler', value: null }, { label: 'Créer', primary: true, collect: d => ({
    title: d.querySelector('[name=t]').value.trim() || 'Sans titre', author: d.querySelector('[name=a]').value.trim(),
    nameKind: d.querySelector('[name=k]:checked').value, chars: [...d.querySelectorAll('[name=c]')].map(i => i.value.trim()).filter(Boolean) }) }]);
  if (!r) return;
  if (r.author) prefs.set('author', r.author);
  const p = newProject({ title: r.title, author: r.author, nameKind: r.nameKind, characters: r.chars });
  p.settings.paperSize = prefs.get('paper', 'A4');
  await store.putProject(p);
  go(`#/p/${p.id}/write`);
}

async function importFile(f) {
  if (!f) return;
  try {
    if (/\.pdf$/i.test(f.name) || f.type === 'application/pdf') return await importPdf(f);
    const text = await f.text();
    if (text.startsWith('%PDF')) return await importPdf(f);
    let p;
    if (/\.(svproj|json)$/i.test(f.name) || /^\s*\{/.test(text)) {
      const d = JSON.parse(text);
      const list = d.format === 'scriptvoice-sync' ? d.projects : d.format === 'scriptvoice-backup' ? [d.project] : null;
      if (!list) throw new Error('Ce fichier n\'est pas une sauvegarde SCRIPTVOICE.');
      const nd = await mergeDrafts(d.drafts);
      if (Array.isArray(d.folders)) await saveFolders([...await store.getKV('folders', []), ...d.folders]);
      const r = await receiveProjects(list, (x) => ({ ...x, settings: { ...defaultSettings(), ...(x.settings || {}) } }));
      toast('Synchro : ' + syncSummary(r) + (nd ? `, ${nd} brouillon${nd > 1 ? 's' : ''}` : '') + '.', { ms: 5000 });
      if (P && list.some(x => x.id === P.id)) P = null;
      if (list.length === 1) go(`#/p/${list[0].id}/write`); else go('#/');
      return;
    } else {
      p = fromFountain(text, { title: f.name.replace(/\.\w+$/, '') });
    }
    p.settings = { ...defaultSettings(), ...(p.settings || {}) };
    await store.putProject(p);
    toast(`« ${p.title} » importé.`);
    go(`#/p/${p.id}/write`);
  } catch (e) { toast('Import impossible : ' + e.message, { kind: 'err', ms: 6000 }); }
}

// PDF de scénario -> projet (lecture de la mise en page, sur l'appareil)
async function importPdf(f) {
  const t = toast('Lecture du PDF…', { ms: 60000 });
  try {
    const { readPdf, layoutToProject, plainText, unpackProject } = await import('./pdfimport.js');
    const pdf = await readPdf(await f.arrayBuffer());
    const same = await unpackProject(pdf.keywords);     // PDF sorti de SCRIPTVOICE : copie exacte du projet
    if (same) {
      same.id = uid('p_'); same.updatedAt = Date.now();
      same.settings = { ...defaultSettings(), ...(same.settings || {}) };
      await store.putProject(same);
      t?.classList.remove('show');
      toast(`« ${same.title} » retrouvé à l'identique.`, { ms: 5000 });
      return go(`#/p/${same.id}/write`);
    }
    const name = pdf.title || f.name.replace(/\.pdf$/i, '').replace(/[-_]+/g, ' ');
    let p = layoutToProject(pdf, { title: pdf.title });
    if (!p) {
      const txt = plainText(pdf).trim();
      if (!txt) throw new Error('ce PDF ne contient pas de texte (c\'est peut-être une image ou un scan).');
      p = fromFountain(txt, { title: name });
    }
    if (!pdf.title && p.title === 'Scénario importé') p.title = name;
    p.settings = { ...defaultSettings(), ...(p.settings || {}) };
    // Pas de création directe : le texte lu passe par l'écran de vérification de « Coller »
    // (détection ACT / REACT / CAM, tout se corrige avant d'ajouter). Les personnages repérés sont gardés.
    const text = toScriptText(p, 'tech');
    p.elements = [];
    await store.putProject(p);
    t?.classList.remove('show');
    pasteDraft = text; pasteParsed = null; pasteExtra = []; pasteIgnore = []; pasteOrig = null;
    pasteFromPdf = f.name;
    go(`#/p/${p.id}/paste`);
  } catch (e) { t?.classList.remove('show'); throw e; }
}

// ——— Mises à jour : version installée, version en ligne, relancer l'appli ———
const appVersion = () => (document.querySelector('script[type=module][src*="main.js"]')?.src.match(/[?&]v=([^&]+)/) || [])[1] || '';
async function onlineVersion() {
  try { const t = await fetch('sw.js?check=' + Date.now(), { cache: 'no-store' }).then(r => r.ok ? r.text() : ''); return (t.match(/const VERSION = 'sv-([^']+)'/) || [])[1] || ''; } catch { return ''; }
}
async function updateApp({ quiet = false } = {}) {
  const now = appVersion(), on = await onlineVersion();
  if (!on) { if (!quiet) toast('Pas de connexion : impossible de vérifier les mises à jour.', { kind: 'err' }); return; }
  if (on === now) { if (!quiet) toast(`Tu as déjà la dernière version (${now}).`); return; }
  toast(`Mise à jour vers la version ${on}…`, { ms: 8000 });
  try { const reg = await navigator.serviceWorker?.getRegistration(); await reg?.update(); } catch {}
  setTimeout(() => location.reload(), 400);
}
// Quand l'appli revient au premier plan : nouvelle version en ligne ? (au plus une fois toutes les 10 minutes)
let lastCheck = 0;
async function checkUpdate() {
  if (Date.now() - lastCheck < 600000 || !navigator.onLine || !appVersion()) return;
  lastCheck = Date.now();
  const on = await onlineVersion();
  if (on && on !== appVersion()) toast(`Nouvelle version ${on} disponible.`, { ms: 12000, action: { label: 'Mettre à jour', run: () => updateApp() } });
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkUpdate(); });
setTimeout(checkUpdate, 4000);

async function openColors() {
  const before = JSON.stringify(prefs.get('myColors', {}) || {}), beforeCam = prefs.get('camColor', '#0f8b8d');
  const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim() || '#888888';
  const DEF = { cam: '#0f8b8d', act: css('--muted'), react: css('--muted'), tone: css('--ink2'), shot: css('--muted'), scene: css('--ink') };
  const set = (k, v) => { const c = { ...(prefs.get('myColors', {}) || {}) }; if (v) c[k] = v; else delete c[k]; prefs.set('myColors', c); if (k === 'cam') prefs.set('camColor', v || '#0f8b8d'); applyNameColors(); draw(); };
  const list = h('div.mc-list');
  const draw = () => {
    const c = myColors();
    list.replaceChildren(...MY_COLORS.map(([k, label, sample]) => {
      const cur = c[k];
      const inp = h('input.mc-inp', { type: 'color', value: cur || DEF[k], 'aria-label': label, oninput: (e) => { const st = document.documentElement.style; if (k === 'cam') st.setProperty('--cam', e.target.value); else st.setProperty('--c-' + k, e.target.value); smp.style.color = e.target.value; }, onchange: (e) => set(k, e.target.value) });
      const smp = h('span.mc-sample', { class: 'mc-' + k }, sample);
      if (cur) smp.style.color = cur;
      return h('div.mc-row', {}, inp, h('div.mc-txt', {}, h('b', {}, label), smp),
        cur ? h('button.btn.small.ghost', { type: 'button', onclick: () => set(k, null) }, 'D\'origine') : h('span.small.muted.mc-def', {}, 'd\'origine'));
    }));
  };
  draw();
  const body = h('div.form', {},
    h('p.small.muted', {}, 'Touchez une pastille pour choisir la couleur. Elle s\'applique à l\'écran et dans le PDF (une couleur trop pâle y est foncée automatiquement pour rester lisible sur le papier).'),
    list,
    h('button.btn.small', { type: 'button', onclick: () => { prefs.set('myColors', {}); prefs.set('camColor', '#0f8b8d'); applyNameColors(); draw(); toast('Couleurs d\'origine remises.'); } }, icon('undo', 14), h('span', {}, 'Tout remettre d\'origine')));
  await modal('Mes couleurs', body, [{ label: 'Fermer', value: true, primary: true }]);
  if (JSON.stringify(prefs.get('myColors', {}) || {}) !== before || prefs.get('camColor', '#0f8b8d') !== beforeCam) { if (P) renderTab?.(); }
}

async function openSettings() {
  const ai = aiConf();
  const prov = h('select.inp', { 'aria-label': 'Service d\'IA' }, Object.entries(PROVIDERS).map(([k, v]) => h('option', { value: k, selected: ai.provider === k }, v.label)));
  const key = h('input.inp', { type: 'password', value: ai.key, autocomplete: 'off', spellcheck: false, 'aria-label': 'Clé de l\'IA' });
  const model = h('input.inp', { value: ai.model, autocomplete: 'off', spellcheck: false, 'aria-label': 'Modèle' });
  const keyLink = h('a.small', { target: '_blank', rel: 'noopener' });
  const syncProv = () => { const c = aiConf(); const k = prov.value; key.value = c.keys[k] || ''; key.placeholder = PROVIDERS[k].keyHint; model.value = c.models[k] || PROVIDERS[k].model; keyLink.href = PROVIDERS[k].keyUrl; keyLink.textContent = 'Obtenir une clé ' + PROVIDERS[k].label.split(' ')[0]; };
  prov.addEventListener('change', syncProv); syncProv();
  const testOut = h('span.small.muted');
  const aiBox = h('details.ai-set', { open: !!ai.key || openSettings.aiOpen },
    h('summary', {}, h('b', {}, 'IA pour l\'onglet Coller (facultatif)')),
    h('div.form', {},
      h('p.small.muted', {}, 'Sans IA, l\'appli reconnaît déjà les personnages. L\'IA sert aux textes très mal formatés (roman, transcription). Votre texte est envoyé au service choisi, avec votre propre clé (payée à l\'usage, quelques centimes par script). La clé reste sur cet appareil.'),
      h('label.fld-l', {}, h('span', {}, 'Service'), prov),
      h('label.fld-l', {}, h('span', {}, 'Clé'), key, keyLink),
      h('label.fld-l', {}, h('span', {}, 'Modèle (laisser par défaut si vous ne savez pas)'), model),
      h('div.paste-btns', {}, h('button.btn.small', { type: 'button', onclick: async () => { testOut.textContent = 'Essai…'; try { const r = await aiTest({ provider: prov.value, key: key.value.trim(), model: model.value.trim() || PROVIDERS[prov.value].model }); testOut.textContent = '✓ Ça marche (' + r + ')'; } catch (e) { testOut.textContent = '✗ ' + e.message; } } }, h('span', {}, 'Essayer la clé')), testOut)));
  openSettings.aiOpen = false;
  const paper = h('select.inp', { name: 'p' }, ['A4', 'Letter'].map(x => h('option', { value: x, selected: prefs.get('paper', 'A4') === x }, x === 'A4' ? 'A4' : 'US Letter')));
  const body = h('div.form', {},
    h('h4', {}, 'Mise en page'),
    h('label.fld-l', {}, h('span', {}, 'Format de papier par défaut'), paper),
    aiBox,
    h('h4', {}, 'Couleurs'),
    h('button.btn.small', { type: 'button', onclick: () => openColors() }, icon('spark', 14), h('span', {}, 'Mes couleurs (mouvements de caméra, ACT, REACT, plans, scènes)…')),
    h('h4', {}, 'Mise à jour'),
    h('div.upd-row', {}, h('span.small.muted', {}, `Version installée : ${appVersion() || '—'}`),
      h('button.btn.small', { type: 'button', onclick: () => updateApp() }, icon('sync', 14), h('span', {}, 'Mettre à jour l\'appli'))),
    h('p.small.muted', {}, 'Tes scénarios ne bougent pas : seule l\'appli est relancée, et les nouveautés s\'appliquent à tous tes projets, anciens compris.'),
    h('p.muted.small', {}, 'Stockage : ', h('span.storage', {}, '…')));
  navigator.storage?.estimate?.().then(e => { const n = body.querySelector('.storage'); if (n) n.textContent = `${(e.usage / 1e6).toFixed(1)} Mo utilisés sur cet appareil.`; });
  const r = await modal('Réglages', body, [{ label: 'Fermer', value: null }, { label: 'Enregistrer', primary: true, collect: () => ({ p: paper.value }) }]);
  if (!r) return;
  prefs.set('paper', r.p);
  setAiConf({ provider: prov.value, key: key.value, model: model.value });
  toast('Réglages enregistrés.');
  if (curTab === 'paste' && P) renderTab();
}

// ---------------------------------------------------------------------------
// Projet
const TABS = [
  { id: 'write', label: 'Écrire', icon: 'pen' },
  { id: 'chars', label: 'Personnages', icon: 'users' },
  { id: 'paste', label: 'Coller', icon: 'file' },
  { id: 'scenes', label: 'Scènes', icon: 'list' },
  { id: 'export', label: 'Export PDF', icon: 'file' },
];
let curTab = 'write';

async function openProject(id, tab) {
  if (!P || P.id !== id) {
    const p = await store.getProject(id);
    if (!p) { toast('Projet introuvable.'); return go('#/'); }
    p.settings = { ...defaultSettings(), ...(p.settings || {}), commands: { ...defaultSettings().commands, ...(p.settings?.commands || {}) } };
    if (p.kind) prefs.set('scriptVersion', p.kind);      // un script rangé en Comédiens s'ouvre sans les lignes caméra
    if (!p.actWho) {
      const names = p.characters.map(c => c.name);
      for (const e of p.elements) if (e.type === 'action' && e.cat === 'action' && !e.who) {
        const r = classifyLine(e.text || '', names, null);
        const c = r.kind === 'act' && r.name && findCharacterByName(p, r.name);
        if (c) e.who = c.id;
      }
      p.actWho = 1;
    }
    P = p;
    pasteLoad(P);
    hist = { undo: [], redo: [], last: snap() }; typing = false; clearTimeout(histT);
    editor = createEditor({ getProject: () => P, version: () => prefs.get('scriptVersion', 'tech'), signature: () => prefs.get('signEnd', true) ? (prefs.get('author', '') || P.author || '') : '', change, onPasteScript: pasteIntoEditor, onFlag: (id) => review.open(id), onFocusType: markType });
    review = createReview({ getProject: () => P, change: (o) => { change(o); editor.render(); refreshSide(); }, onClose: () => refreshSide(), onGoTo: (eid) => highlightRow(eid) });
  }
  curTab = TABS.some(t => t.id === tab) ? tab : 'write';
  document.title = `${P.title} — SCRIPTVOICE`;
  app.className = 'app project tab-' + curTab;
  const title = h('input.title-inp', { value: P.title, 'aria-label': 'Titre du scénario', onchange: (e) => { P.title = e.target.value.trim() || 'Sans titre'; change({ structural: true }); document.title = `${P.title} — SCRIPTVOICE`; } });
  app.replaceChildren(
    h('header.topbar', {},
      h('a.icon-btn', { href: '#/', 'aria-label': 'Bibliothèque', title: 'Bibliothèque' }, icon('back')),
      title, h('span.savestate.muted', {}, 'Enregistré'), h('div.spacer'),
      h('button.icon-btn', { 'data-act': 'undo', onclick: undo, title: 'Annuler (⌘Z)', 'aria-label': 'Annuler' }, icon('undo')),
      h('button.icon-btn', { 'data-act': 'redo', onclick: redo, title: 'Rétablir (⇧⌘Z)', 'aria-label': 'Rétablir' }, icon('redo')),
      ideaBtn(), themeBtn()),
    h('nav.tabs', { 'aria-label': 'Sections du projet' }, TABS.map(t => h('a.tab', { href: `#/p/${P.id}/${t.id}`, class: t.id === curTab ? 'active' : '', 'aria-current': t.id === curTab ? 'page' : null },
      h('span.tab-ic', {}, icon(t.icon, 20)), h('span.tab-l', {}, t.label)))),
    h('div.body', {}, h('main.content'), review.el));
  updateUndo();
  renderTab();
}

function renderTab() {
  if (curTab !== 'write' || readMode) editor?.selectMode(false);
  const c = app.querySelector('.content');
  if (!c) return;
  ({ write: renderWrite, paste: renderPaste, chars: renderChars, scenes: renderScenes, export: renderExport })[curTab](c);
  review.refresh();
}

// ---------------------------------------------------------------------------
// Onglet Écrire
let readMode = false;   // false | true (lecture acteurs) | 'source' (texte d'origine)
function renderWrite(c) {
  const types = ['scene', 'action', 'cam', 'character', 'paren', 'dialogue', 'transition'];
  const keep = (ev) => ev.preventDefault();          // garde le clavier ouvert sur mobile
  const toolbar = h('div.toolbar', { role: 'toolbar', 'aria-label': 'Type d\'élément' },
    h('div.types', {}, types.map((t, i) => h('button.tchip', { 'data-type': t, onmousedown: keep, onclick: () => editor.setType(t), title: `${t} (⌘${i + 1})` }, TYPE_SHORT[t]))),

    h('div.tools', {},
      h('div.parenmenu', {}, h('button.tchip', { onmousedown: keep, onclick: (e) => e.currentTarget.parentElement.classList.toggle('open'), title: 'Indication de jeu' }, '( … )'),
        h('div.pm-list', {}, (P.settings.parens || []).map(x => h('button', { onmousedown: keep, onclick: (e) => { e.currentTarget.closest('.parenmenu').classList.remove('open'); editor.insertParen(x); } }, `(${x})`)))),
      h('button.tchip', { onmousedown: keep, onclick: () => editor.addScene(), title: 'Nouvelle scène' }, icon('plus', 14), 'Scène')));
  const flagged = reviewItems(P).length;
  const head = h('div.write-head', {},
    h('div.seg.small', { role: 'tablist' },
      h('button', { class: readMode ? '' : 'on', onclick: () => { readMode = false; renderTab(); } }, 'Scénario'),
      h('button', { class: readMode === true ? 'on' : '', onclick: () => { readMode = true; renderTab(); } }, 'Lecture acteurs'),
      P.sources?.length ? h('button', { class: readMode === 'source' ? 'on' : '', onclick: () => { readMode = 'source'; renderTab(); } }, 'Texte d\'origine') : null),
    h('div.seg.small.verseg', { role: 'tablist', title: 'Version technique (tout) ou version comédiens (sans les lignes Cam)' },
      h('button', { class: prefs.get('scriptVersion', 'tech') === 'tech' ? 'on' : '', onclick: () => { prefs.set('scriptVersion', 'tech'); renderTab(); } }, icon('video', 14), h('span', {}, 'Technique')),
      h('button', { class: prefs.get('scriptVersion', 'tech') === 'actors' ? 'on' : '', onclick: () => { prefs.set('scriptVersion', 'actors'); renderTab(); } }, icon('users', 14), h('span', {}, 'Comédiens'))),
    readMode ? null : h('button.btn.small.selbtn', { class: editor.selecting ? 'on' : '', title: 'Choisir des répliques pour les classer en action ou en réaction', onclick: (ev) => { editor.selectMode(!editor.selecting); ev.currentTarget.classList.toggle('on', editor.selecting); } }, icon('check', 14), h('span', {}, 'Sélectionner')),
    h('label.check.small.colorlines', { title: 'Chaque réplique dans la couleur de son personnage' }, h('input', { type: 'checkbox', checked: prefs.get('colorLines', true), onchange: (e) => { prefs.set('colorLines', e.target.checked); applyNameColors(); } }), h('span', {}, 'Répliques en couleur')),
    flagged ? h('button.btn.warn', { onclick: () => review.open() }, icon('flag', 16), h('span', {}, `${flagged} à vérifier`)) : null,
    h('span.muted.dur', { title: 'Temps de parole environ (répliques seulement : sans descriptions, ACT, REACT ni silences)' }, `≈ ${fmtDuration(estimateDuration(P))} · ${paginate(P, { paper: P.settings.paperSize }).pages.length} p.`));
  const side = sceneNav();
  if (readMode === 'source') {
    c.replaceChildren(h('div.write', {}, side, h('div.pagewrap', {}, head, sourceView())));
    return;
  }
  if (readMode) {
    c.replaceChildren(h('div.write', {}, side, h('div.pagewrap', {}, head, actorView())));
    return;
  }
  c.replaceChildren(h('div.write', {}, side, h('div.pagewrap', {}, head, toolbar, h('div.page', {}, editor.el))));
  editor.render();
  placeToolbar();
}

function markType(t) {
  document.querySelectorAll('.tchip[data-type]').forEach(b => b.classList.toggle('on', b.dataset.type === t));
}
function highlightRow(id) {
  if (curTab !== 'write' || readMode) return;
  const r = document.querySelector(`.row[data-id="${id}"]`);
  document.querySelectorAll('.row.rv-hl').forEach(x => x.classList.remove('rv-hl'));
  if (r) { r.classList.add('rv-hl'); r.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
}

function sceneNav() {
  const nav = h('nav.scenenav', { 'aria-label': 'Scènes' });
  const fill = () => {
    const sc = scenesOf(P);
    nav.replaceChildren(h('h4', {}, 'Scènes'), ...sc.map((s, i) => h('button.sn', { onclick: () => { if (s.id) { readMode = false; const r = document.querySelector(`.row[data-id="${s.id}"], .ar[data-id="${s.id}"]`); r?.scrollIntoView({ block: 'start', behavior: 'smooth' }); if (!readMode) editor.focus(s.id); } } },
      h('span.sn-n', {}, s.id ? String(sc.filter(x => x.id).indexOf(s) + 1) : '·'), h('span.sn-h', {}, s.heading || 'Scène sans en-tête'), h('span.sn-d', {}, fmtDuration(estimateDuration(P, P.elements.slice(s.start, s.end + 1)))))),
    h('div.sn-total', {}, h('span', {}, 'Temps de parole'), h('b', {}, '≈ ' + fmtDuration(estimateDuration(P)))));
  };
  fill();
  nav.refresh = fill;
  return nav;
}
function refreshSide() {
  document.querySelector('.scenenav')?.refresh?.();
  const n = reviewItems(P).length;
  const b = document.querySelector('.write-head .btn.warn');
  if (b) { if (n) b.querySelector('span').textContent = `${n} à vérifier`; else b.remove(); }
  const d = document.querySelector('.write-head .dur');
  if (d) d.textContent = `≈ ${fmtDuration(estimateDuration(P))} · ${paginate(P, { paper: P.settings.paperSize }).pages.length} p.`;
}

// Vue lecture simplifiée pour les acteurs (sans notes ni suggestions)
let hlChar = '';
function actorView() {
  const sel = h('select.inp', { 'aria-label': 'Surligner un rôle', onchange: (e) => { hlChar = e.target.value; renderTab(); } },
    h('option', { value: '' }, 'Surligner un rôle…'), P.characters.map(c => h('option', { value: c.id, selected: hlChar === c.id }, c.name)));
  let cur = null;
  const body = h('div.actor');
  const list = forVersion(P.elements, prefs.get('scriptVersion', 'tech')).filter(e => !e.pending);
  const roles = reactRoles(list);
  // prénom suivi seulement de réactions muettes : pas affiché seul, il va sur la ligne de la réaction
  for (const [k, e] of list.entries()) {
    const t = displayText(P, e);
    if (!t && e.type !== 'character') continue;
    if (e.type === 'character') { cur = e.charId; if (!t) continue; }
    else if (!['paren', 'dialogue'].includes(e.type)) cur = null;
    const node = h('div.ar', { 'data-id': e.id, class: `a-${e.type}${e.cat ? ' cat-' + e.cat : ''}${(cur && cur === hlChar && ['character', 'paren', 'dialogue'].includes(e.type)) || (hlChar && e.type === 'action' && e.who === hlChar) ? ' mine' : ''}` }, e.shot ? h('span.ar-shot', {}, `[${e.shot}]`) : null, e.type === 'cam' ? h('span.cam-ico', {}, icon('video', 14)) : null, e.cat ? h('span.cattag', { class: 'ct-' + e.cat }, e.cat === 'action' ? 'ACT' : 'REACT') : null, t);
    if (e.type === 'character') { const cc = P.characters.find(c => c.id === e.charId); setCharColor(node, cc?.color, cc?.color2); }
    const actor = e.type === 'action' && e.cat === 'action' && e.who ? P.characters.find(c => c.id === e.who)
      : e.type === 'dialogue' && roles.get(e.id) === 'mute' && cur ? P.characters.find(c => c.id === cur) : null;
    if (e.type === 'dialogue' && roles.get(e.id) === 'mute') node.classList.add('a-mute');
    if (actor) { const lb = h('span.inl-who', {}, actor.name.toUpperCase()); setCharColor(lb, actor.color, actor.color2); const s = node.querySelector('.ar-shot'); node.insertBefore(lb, s ? s.nextSibling : node.firstChild); }
    body.append(node);
  }
  return h('div.actor-wrap', {}, h('div.actor-tools', {}, sel, h('span.muted.small', {}, 'Lecture seule · notes de réalisation masquées')), body);
}

// Barre de types collée au-dessus du clavier virtuel (mobile)
// Texte d'origine, tel qu'il a été collé : chaque ligne marquée de la couleur du personnage auquel elle a été attribuée
function sourceView() {
  const list = P.sources || [];
  const box = h('div.src-list');
  const charOf = (n) => n && findCharacterByName(P, n);
  for (const s of list) {
    const parsed = parseScript(s.text, P);
    const lines = s.text.replace(/\r\n?/g, '\n').split('\n');
    const col = (n) => charOf(n)?.color;
    // qui dit chaque ligne MAINTENANT (après vos corrections) : on retrouve la ligne dans le scénario, dans l'ordre
    const spans = []; let sp = null;
    for (const e of P.elements) {
      if (e.type === 'character') sp = P.characters.find(c => c.id === e.charId)?.name || null;
      else if (e.type === 'dialogue' || e.type === 'paren') spans.push({ t: norm(e.text), who: sp });
      else { sp = null; spans.push({ t: norm(e.text), who: null }); }
    }
    let pos = 0;
    const nowWho = lines.map((l, i) => {
      const k = norm(l.replace(/^\s*[-–—•*#>]+\s*/, '').replace(/^[^:]{1,30}:\s*/, '').replace(/\*\*/g, '')).trim();
      if (!k || k.length < 3) return undefined;
      if (P.characters.some(c => norm(c.name) === k.replace(/\s*\(.*$/, '').replace(/:$/, '').trim())) return undefined;   // « NOM » seul
      for (let j = pos; j < spans.length; j++) if (spans[j].t.includes(k)) { pos = j; return spans[j].who; }
      return undefined;
    });
    // ligne « NOM » seule : couleur de la réplique qui suit
    nowWho.forEach((w, i) => { if (w === undefined && parsed.rowWho[i] && nowWho[i + 1] !== undefined && norm(lines[i]).replace(/\s*\(.*$/, '') === norm(parsed.rowWho[i])) nowWho[i] = nowWho[i + 1]; });
    const body = h('div.src-text', {}, lines.map((l, i) => {
      const who = nowWho[i] !== undefined ? nowWho[i] : parsed.rowWho[i];
      const row = h('div.src-line', { class: who ? 'w' : '' });
      paintNames(row, l, P.characters.map(c => c.name), (n) => charOf(n)?.color || '#9aa0a6', false);
      if (who && charOf(who)) { setCharColor(row, col(who), charOf(who).color2); row.title = charOf(who).name; }
      return row;
    }));
    box.append(h('section.src', {},
      h('div.src-head', {}, h('b', {}, 'Collé ' + (/^\d/.test(fmtDate(s.at)) ? 'le ' : '') + fmtDate(s.at)), h('span.muted.small', {}, ' · la bande de couleur montre à qui chaque ligne a été attribuée'),
        h('button.icon-btn', { title: 'Oublier ce texte d\'origine', 'aria-label': 'Oublier ce texte d\'origine', onclick: async () => { if (!(await confirmBox('Oublier ce texte d\'origine ?', 'Le scénario n\'est pas modifié.', 'Oublier', true))) return; P.sources = P.sources.filter(x => x.id !== s.id); change({}); if (!P.sources.length) readMode = false; renderTab(); } }, icon('trash', 16))),
      h('div.chips.src-legend', {}, P.characters.filter(c => parsed.names.some(n => charOf(n)?.id === c.id)).map(c => { const ch = h('span.chip.pchip', {}, h('i.dot'), c.name); setCharColor(ch, c.color, c.color2); return ch; })),
      body));
  }
  return h('div.page.src-page', {}, box);
}
function placeToolbar() {
  const vv = window.visualViewport;
  if (!vv || placeToolbar.on) return;
  placeToolbar.on = true;
  const upd = () => {
    const kb = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
    document.documentElement.style.setProperty('--kb', kb + 'px');
    // bas de la partie visible, juste au-dessus du clavier (et de la pastille d'adresse de Safari)
    document.documentElement.style.setProperty('--kbtop', (vv.offsetTop + vv.height) + 'px');
    document.body.classList.toggle('kb-open', kb > 80);
    const tb = document.querySelector('.toolbar'); if (tb) document.documentElement.style.setProperty('--tbh', tb.offsetHeight + 'px');
  };
  vv.addEventListener('resize', upd); vv.addEventListener('scroll', upd); upd();
}

// ---------------------------------------------------------------------------
// Onglet Enregistrer
// « Qui parle ? » : attribuer soi-même chaque phrase d'un texte sans noms
function pasteText(target, text, parsed = null) {
  openPaste({ getProject: () => P, change, text, parsed, onDone: async (els) => {
    if (!els.length) return;
    keepSource(text);
    const { elements: added } = insertTake(P, els, target);
    delete P.pasteWork;
    change({ structural: true }); await save();
    pasteDraft = ''; pasteParsed = null; pasteExtra = []; pasteIgnore = [];
    toast(`Texte inséré : ${added.filter(e => e.type === 'character').length} répliques.`);
    readMode = false;
    if (curTab !== 'write') go(`#/p/${P.id}/write`); else renderTab();
    setTimeout(() => { if (added[0]) editor.focus(added[0].id, 0); }, 150);
  } });
}

// ---------------------------------------------------------------------------
// Onglet Coller : un script déjà écrit -> scènes, personnages (en couleur), répliques
let pasteDraft = '';
function targetPicker() {
  const sc = scenesOf(P).filter(s => s.id);
  const sel = h('select.inp', { 'aria-label': 'Où ajouter le script' },
    h('option', { value: 'end' }, 'À la fin du scénario'),
    sc.map((s, i) => h('option', { value: s.id }, `À la fin de la scène ${i + 1} — ${s.heading}`)));
  sel.value = prefs.get('target:' + P.id, 'end');
  if (![...sel.options].some(o => o.value === sel.value)) sel.value = 'end';
  sel.addEventListener('change', () => prefs.set('target:' + P.id, sel.value));
  return sel;
}
const previewColor = (parsed) => {
  const map = {}; let k = P.characters.length;
  for (const n of parsed.names) { const c = findCharacterByName(P, n); map[norm(n)] = c ? c.color : CHAR_COLORS[k++ % CHAR_COLORS.length]; }
  return (n) => map[norm(n)];
};
function scriptPreview(parsed, max = 14) {
  const col = previewColor(parsed);
  const rows = parsed.elements.slice(0, max).map(e => {
    if (e.type === 'character') { const r = h('div.pv.pv-char', {}, h('i.dot'), (findCharacterByName(P, e.name)?.name || e.name.toUpperCase()) + (e.ext ? ` (${e.ext})` : '')); setCharColor(r, col(e.name)); return r; }
    if (e.type === 'paren') return h('div.pv.pv-paren', {}, `(${e.text})`);
    return h('div', { class: 'pv pv-' + e.type }, e.type === 'scene' || e.type === 'transition' ? e.text.toUpperCase() : e.text);
  });
  if (parsed.elements.length > max) rows.push(h('div.pv.pv-more.muted', {}, `… et ${parsed.elements.length - max} élément(s) de plus`));
  return h('div.pv-page', {}, rows);
}
// Noms donnés à la main (« + Ajouter un nom ») ou refusés (« ce n'est pas un personnage ») pour le texte en cours
let pasteExtra = [], pasteIgnore = [], pasteOrig = null;
const escRe = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// « Personnages : Lucas, Emma et Zoé » au début du texte
const listedNames = (txt) => { const m = txt.match(/^\s*(?:\*\*)?personnages?(?:\*\*)?\s*:\s*(.+)$/im); return m ? m[1].split(/\s*(?:,|;|\bet\b|\/)\s*/).map(x => x.replace(/[*_]/g, '').trim()).filter(x => x && x.length < 30) : []; };
function pasteParse(txt) {
  return parseScript(txt, P, { extra: [...pasteExtra, ...listedNames(txt)], ignore: pasteIgnore });
}
// Surlignage des noms dans la zone de texte (calque derrière le texte, même police, même retour à la ligne)
function paintNames(back, text, names, col, nl = true) {
  const list = [...new Set(names.flatMap(n => [n, findCharacterByName(P, n)?.name].filter(Boolean)))].sort((a, b) => b.length - a.length);
  if (!list.length) { back.textContent = text + (nl ? '\n' : ''); return; }
  const re = new RegExp(`(?<![\\p{L}\\p{N}])(${list.map(escRe).join('|')})(?![\\p{L}\\p{N}])`, 'giu');
  const out = []; let i = 0;
  for (const m of text.matchAll(re)) {
    if (m.index > i) out.push(document.createTextNode(text.slice(i, m.index)));
    const mk = h('mark.nm', {}, m[0]); const n = names.find(x => norm(x) === norm(m[0])) || names.find(x => norm(findCharacterByName(P, x)?.name || '') === norm(m[0]));
    setCharColor(mk, col(n || m[0]), findCharacterByName(P, n || m[0])?.color2); out.push(mk); i = m.index + m[0].length;
  }
  out.push(document.createTextNode(text.slice(i) + (nl ? '\n' : '')));
  back.replaceChildren(...out);
}
// Analyse modifiable : pour chaque réplique, on choisit qui parle ; une action peut devenir une réplique et inversement.
// Texte modifiable dans la vérification « Qui parle ? » (sans relancer l'affichage)
function anEdit(obj, cls = 'span') {
  const t = h(cls + '.an-edit', { contenteditable: 'plaintext-only', spellcheck: true, 'aria-label': 'Modifier le texte' }, obj.text);
  t.addEventListener('input', () => { obj.text = t.textContent.replace(/\s+/g, ' ').trim(); });
  const mark = () => { const sel = window.getSelection(); if (sel?.rangeCount && t.contains(sel.anchorNode)) { const r = document.createRange(); r.selectNodeContents(t); r.setEnd(sel.anchorNode, sel.anchorOffset); anEdit.last = { obj, at: r.toString().length }; } };
  ['keyup', 'pointerup', 'input', 'focus'].forEach(k => t.addEventListener(k, () => setTimeout(mark)));
  t.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); t.blur(); } });
  return t;
}
// Garde la position de défilement pendant un réaffichage (sinon la page remonte tout en haut)
function keepScroll(node, fn) {
  const saved = [];
  for (let n = node; n; n = n.parentElement) if (n.scrollTop) saved.push([n, n.scrollTop]);
  const se = document.scrollingElement; if (se && se.scrollTop) saved.push([se, se.scrollTop]);
  // listes qui défilent à l'intérieur (ex. les lignes de « Coller ») : redessinées, on les remet au même endroit
  const inner = [...node.querySelectorAll('.an-list')].map(n => n.scrollTop);
  fn();
  for (const [n, y] of saved) n.scrollTop = y;
  node.querySelectorAll('.an-list').forEach((n, i) => { if (inner[i]) n.scrollTop = inner[i]; });
}
function analysisEditor(parsed, onChange) {
  const col = previewColor(parsed);
  const names = () => [...new Set([...parsed.names, ...P.characters.map(c => c.name)].map(n => findCharacterByName(P, n)?.name || n.toUpperCase()))];
  const ACTION = '__action';
  const picker = (current, onPick, isAction = false) => {
    const sel = h('select.inp.who-sel', { 'aria-label': 'Qui parle ?' },
      h('option', { value: ACTION, selected: isAction }, isAction ? 'Action (personne ne parle)' : '→ En faire une action'),
      names().map(n => h('option', { value: n, selected: !isAction && norm(n) === norm(current || '') }, isAction ? '→ Réplique de ' + n : n)),
      h('option', { value: '__new' }, '+ Autre personnage…'));
    sel.addEventListener('change', async () => {
      let v = sel.value;
      if (v === '__new') { v = (await modal('Nouveau personnage', h('input.inp', { name: 'n', placeholder: 'Prénom', autocomplete: 'off' }), [{ label: 'Annuler', value: null }, { label: 'OK', primary: true, collect: d => d.querySelector('[name=n]').value.trim() }])) || ''; if (!v) { sel.value = isAction ? ACTION : current; return; } }
      onPick(v === ACTION ? null : v);
    });
    if (!isAction && current) setCharColor(sel, col(current) || findCharacterByName(P, current)?.color, findCharacterByName(P, current)?.color2);
    return sel;
  };
  const els = parsed.elements;
  const rows = [];
  // ✕ : retirer une ligne (réplique entière, action, scène…) avant d'ajouter au scénario
  const del = (at, n, what) => h('button.an-del', { type: 'button', title: 'Supprimer ' + what, 'aria-label': 'Supprimer ' + what, onclick: () => { els.splice(at, n); onChange(); toast('Ligne supprimée.'); } }, icon('trash', 15));
  // ——— Genre d'une ligne (détecté sur l'appareil, corrigeable d'un toucher) ———
  const KINDS = [['', 'Description'], ['act', 'ACT'], ['react', 'REACT'], ['cam', 'CAM']];
  const speakerBefore = (at) => { for (let i = at - 1; i >= 0; i--) { if (els[i].type === 'character') return els[i].name; if (els[i].type === 'scene') break; } return null; };
  const nameFor = (text, at) => classifyLine(text, names(), speakerBefore(at)).name || speakerBefore(at) || names()[0] || null;
  const makeLine = (text, kind, name) => {
    if (kind === 'cam') return [el('cam', text)];
    if (kind === 'react' && name) return [el('character', '', { name, ext: '' }), el('dialogue', text, { cat: 'reaction' })];
    return [el('action', text, kind === 'act' || kind === 'react' ? { cat: 'action', ...(name ? { whoName: name } : {}) } : {})];
  };
  const kindSel = (cur, onSet) => {
    const sel = h('select.an-kind', { 'aria-label': 'Genre de la ligne', 'data-k': cur || 'desc' }, KINDS.map(([v, l]) => h('option', { value: v, selected: v === cur }, l)));
    sel.addEventListener('change', () => onSet(sel.value));
    return sel;
  };
  // ACT : à qui est l'action (ou en faire une réplique)
  const actPicker = (e, at) => {
    const sel = h('select.inp.who-sel', { 'aria-label': 'À qui est cette action ?' },
      h('option', { value: '', selected: !e.whoName }, 'Action (personne)'),
      h('optgroup', { label: 'Action de' }, names().map(n => h('option', { value: 'a:' + n, selected: norm(n) === norm(e.whoName || '') }, n))),
      h('optgroup', { label: 'En faire une réplique' }, names().map(n => h('option', { value: 'r:' + n }, '→ Réplique de ' + n))));
    sel.addEventListener('change', () => {
      const v = sel.value;
      if (!v) delete e.whoName;
      else if (v.startsWith('a:')) e.whoName = v.slice(2);
      else els.splice(at, 1, el('character', '', { name: v.slice(2), ext: '' }), el('dialogue', e.text.replace(/\n/g, ' ')));
      onChange();
    });
    if (e.whoName) setCharColor(sel, col(e.whoName) || findCharacterByName(P, e.whoName)?.color, findCharacterByName(P, e.whoName)?.color2);
    return sel;
  };
  // ✂ : couper une ligne en deux (après une phrase, ou là où est le curseur) ; la 2e partie devient une ligne à part
  const sentences = (t) => (t.match(/[^.!?…]+(?:[.!?…]+[»"”)]*|$)\s*/g) || [t]).map(x => x.trim()).filter(Boolean);
  const cutBtn = (obj, after) => h('button.an-del.an-cut', { type: 'button', title: 'Couper en deux', 'aria-label': 'Couper en deux', onclick: () => {
    const parts = sentences(obj.text);
    const opts = [];
    const caret = anEdit.last && anEdit.last.obj === obj ? anEdit.last.at : -1;
    if (caret > 0 && caret < obj.text.length) opts.push({ label: 'Couper là où est le curseur', icon: 'scissors', run: () => doCut(obj.text.slice(0, caret).trim(), obj.text.slice(caret).trim()) });
    for (let i = 1; i < parts.length && opts.length < 7; i++) {
      const a = parts.slice(0, i).join(' '), b = parts.slice(i).join(' ');
      opts.push({ label: `Après « ${a.length > 38 ? '…' + a.slice(-36) : a} »`, icon: 'scissors', run: () => doCut(a, b) });
    }
    if (!opts.length) return toast('Une seule phrase : touchez le texte, placez le curseur où couper, puis ✂.');
    function doCut(a, b) {
      if (!a || !b) return;
      obj.text = a;
      const at = after();
      const r = classifyLine(b, names(), speakerBefore(at));
      els.splice(at, 0, ...makeLine(b, r.kind, r.name || speakerBefore(at)));
      onChange(); toast('Ligne coupée en deux : vérifiez le genre de la 2e partie.');
    }
    actionSheet('Couper en deux', 'La 2e partie devient une ligne à part.', opts);
  } }, icon('scissors', 15));
  let k0 = 0;
  const push = (row) => { row.dataset.at = k0; rows.push(row); };
  for (let k = 0; k < els.length; k++) {
    k0 = k;
    const e = els[k];
    if (e.type === 'cam') {
      const at = k;
      push(h('div.an-action.an-cam', {}, h('span.an-camlbl', {}, icon('video', 15), 'Caméra'), h('div.an-text', {}, anEdit(e)),
        h('div.an-tools', {}, kindSel('cam', (v) => { els.splice(at, 1, ...makeLine(e.text, v, nameFor(e.text, at))); onChange(); }), cutBtn(e, () => at + 1), del(at, 1, 'cette ligne'))));
      continue;
    }
    if (e.type === 'scene') { push(h('div.an-scene.an-line', {}, h('span.an-grow', {}, anEdit(e)), del(k, 1, 'cette scène'))); continue; }
    if (e.type === 'transition') { push(h('div.an-trans.muted.an-line', {}, h('span.an-grow', {}, anEdit(e)), del(k, 1, 'cette transition'))); continue; }
    if (e.type === 'character') {
      let j = k + 1; const body = [];
      while (els[j] && (els[j].type === 'dialogue' || els[j].type === 'paren')) { body.push(els[j]); j++; }
      const at = k, n = j - k;
      const lastD = body.filter(b => b.type === 'dialogue').pop();
      const isReact = body.length === 1 && lastD?.cat === 'reaction';
      const row = h('div.an-reply', {},
        picker(e.name, (v) => {
          if (v == null) els.splice(at, n, el('action', body.filter(b => b.type === 'dialogue').map(b => b.text).join(' ')));
          else e.name = v;
          onChange();
        }),
        h('div.an-text', {}, body.map(b => b.type === 'paren' ? h('i.muted.an-paren', {}, '(', anEdit(b), ') ') : anEdit(b))),
        h('div.an-tools', {},
          isReact ? kindSel('react', (v) => { if (v === 'react') return; els.splice(at, n, ...makeLine(lastD.text, v, e.name)); onChange(); }) : null,
          lastD ? cutBtn(lastD, () => at + n) : null,
          del(at, n, 'cette réplique')));
      if (isReact) row.classList.add('an-isreact');
      setCharColor(row, col(e.name) || findCharacterByName(P, e.name)?.color, findCharacterByName(P, e.name)?.color2);
      push(row); k = j - 1; continue;
    }
    if (e.type === 'action') {
      const at = k;
      const kind = e.cat === 'action' ? 'act' : '';
      push(h('div.an-action', { 'data-k': kind || 'desc' }, kind === 'act' ? actPicker(e, at) : picker(null, (v) => { if (v) { els.splice(at, 1, el('character', '', { name: v, ext: '' }), el('dialogue', e.text.replace(/\n/g, ' '))); onChange(); } }, true),
        h('div.an-text.muted', {}, anEdit(e)),
        h('div.an-tools', {}, kindSel(kind, (v) => { els.splice(at, 1, ...makeLine(e.text, v, nameFor(e.text, at))); onChange(); }), cutBtn(e, () => at + 1), del(at, 1, 'cette ligne'))));
      continue;
    }
  }
  // ⋮⋮ : appuyer sur la poignée et glisser pour déplacer une ligne (souris, doigt, stylet)
  rows.forEach((r, i) => { r.dataset.n = (rows[i + 1] ? +rows[i + 1].dataset.at : els.length) - +r.dataset.at; r.prepend(h('button.an-grip', { type: 'button', title: 'Appuyer et glisser pour déplacer', 'aria-label': 'Déplacer cette ligne', onpointerdown: (ev) => dragRow(ev, r) }, icon('grip', 16))); });
  const list = h('div.an-list', {}, rows);
  function dragRow(ev, row) {
    if (ev.button > 0) return;
    ev.preventDefault();
    const grip = ev.currentTarget; grip.setPointerCapture?.(ev.pointerId);
    const y0 = ev.clientY, r0 = row.getBoundingClientRect(), s0 = list.scrollTop;
    const mark = h('div.an-drop'); let target = null, lastY = y0, raf = 0;
    row.classList.add('an-dragging'); list.classList.add('an-sorting');
    const place = () => {
      row.style.transform = `translateY(${lastY - y0 + list.scrollTop - s0}px)`;
      const others = rows.filter(x => x !== row);
      let before = null;
      for (const x of others) { const b = x.getBoundingClientRect(); if (lastY < b.top + b.height / 2) { before = x; break; } }
      target = before;
      if (before) list.insertBefore(mark, before); else list.append(mark);
    };
    const edge = () => {      // défile tout seul près des bords de la liste
      const b = list.getBoundingClientRect(), zone = 50;
      const v = lastY < b.top + zone ? -(b.top + zone - lastY) / 3 : lastY > b.bottom - zone ? (lastY - b.bottom + zone) / 3 : 0;
      if (v) { list.scrollTop += v; place(); }
      raf = requestAnimationFrame(edge);
    };
    const move = (e) => { lastY = e.clientY; place(); };
    const up = () => {
      cancelAnimationFrame(raf);
      grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); grip.removeEventListener('pointercancel', up);
      row.classList.remove('an-dragging'); row.style.transform = ''; list.classList.remove('an-sorting'); mark.remove();
      const at = +row.dataset.at, n = +row.dataset.n;
      let to = target ? +target.dataset.at : els.length;
      if (to === at || to === at + n) return;           // pas bougé
      const block = els.splice(at, n);
      if (to > at) to -= n;
      els.splice(to, 0, ...block);
      onChange(); toast('Ligne déplacée.');
    };
    grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up); grip.addEventListener('pointercancel', up);
    place(); raf = requestAnimationFrame(edge);
  }
  return list;
}
// Recalcule les totaux après une modification à la main
function recount(parsed) {
  parsed.names = [];
  for (const e of parsed.elements) if (e.type === 'character' && !parsed.names.some(n => norm(n) === norm(e.name))) parsed.names.push(e.name);
  parsed.replies = parsed.elements.filter(e => e.type === 'character').length;
  parsed.scenes = parsed.elements.filter(e => e.type === 'scene').length;
}
let pasteParsed = null;   // dernière analyse (gardée si l'on change d'onglet)
// Brouillon de « Coller » gardé dans le script : on peut partir, fermer l'appli, revenir plus tard
let pasteKeepT = null;
function pasteKeep() {
  if (!P) return;
  const had = !!P.pasteWork;
  if (pasteDraft.trim()) P.pasteWork = { text: pasteDraft, parsed: pasteParsed ? JSON.parse(JSON.stringify(pasteParsed)) : null, extra: [...pasteExtra], ignore: [...pasteIgnore], orig: pasteOrig, at: Date.now() };
  else delete P.pasteWork;
  if (!had && !P.pasteWork) return;
  clearTimeout(pasteKeepT); pasteKeepT = setTimeout(save, 600);
}
function pasteLoad(p) {
  const w = p?.pasteWork;
  pasteDraft = w?.text || ''; pasteParsed = w?.parsed || null; pasteExtra = w?.extra || []; pasteIgnore = w?.ignore || []; pasteOrig = w?.orig || null;
}
let pasteFromPdf = null;
let pasteAuto = false;     // brouillon converti : analyse lancée tout de suite   // nom du PDF qu'on vient d'importer : analyse lancée tout de suite
function renderPaste(c) {
  const target = targetPicker();
  const res = h('div.paste-res', { 'aria-live': 'polite' });
  const ta = h('textarea.inp.paste-ta', { rows: 12, value: pasteDraft, spellcheck: false, 'aria-label': 'Script à coller',
    placeholder: 'Collez ou tapez votre script ici, puis touchez « Analyser ».\n\nPar exemple :\nINT. CAFÉ — JOUR\nLUCAS\nT\'es en retard.\nEMMA\nComme d\'hab.' });
  const back = h('div.inp.paste-ta.paste-hl', { 'aria-hidden': 'true' });
  const wrap = h('div.paste-wrap', {}, back, ta);
  let parsed = pasteParsed && pasteParsed.text === ta.value ? pasteParsed : null;
  const paint = () => { if (parsed) paintNames(back, ta.value, parsed.names, previewColor(parsed)); else back.textContent = ta.value + '\n'; back.scrollTop = ta.scrollTop; };
  ta.addEventListener('scroll', () => { back.scrollTop = ta.scrollTop; });
  new ResizeObserver(() => { back.style.height = ta.offsetHeight + 'px'; }).observe(ta);
  const aiBtn = (label = 'Analyser avec l\'IA') => h('button.btn', { onclick: runAI, title: aiReady() ? `Avec ${PROVIDERS[aiConf().provider].label}` : 'Régler une IA dans les réglages' }, icon('spark', 16), h('span', {}, label));
  const analyse = () => {
    const txt = ta.value.trim();
    if (!txt) return toast('Collez d\'abord un texte.');
    parsed = pasteParse(txt); parsed.text = ta.value; pasteParsed = parsed;
    show();
    res.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  async function runAI() {
    if (!aiReady()) { openSettings.aiOpen = true; return openSettings(); }
    const txt = ta.value.trim(); if (!txt) return toast('Collez d\'abord un texte.');
    res.replaceChildren(h('div.paste-help', {}, h('p', {}, h('b', {}, 'L\'IA analyse votre texte…'), h('span.muted', {}, ` (${PROVIDERS[aiConf().provider].label})`)), h('div.spin')));
    try {
      const out = await aiFormat(txt, [...new Set([...P.characters.map(x => x.name), ...pasteExtra, ...listedNames(txt)])]);
      if (!out) throw new Error('réponse vide');
      pasteOrig = txt; ta.value = out; pasteDraft = out; analyse();
      toast('Texte remis en forme par l\'IA : vérifiez qui parle avant d\'ajouter.');
    } catch (e) { toast('IA : ' + e.message, { kind: 'err', ms: 7000 }); show(); }
  }
  const btnBar = () => h('div.paste-btns', {},
    h('button.btn.primary', { onclick: analyse }, icon('search', 16), h('span', {}, parsed ? 'Relancer l\'analyse' : 'Analyser : qui parle ?')),
    aiBtn(),
    pasteOrig ? h('button.btn.small.ghost', { onclick: () => { ta.value = pasteOrig; pasteDraft = pasteOrig; pasteOrig = null; parsed = pasteParsed = null; show(); } }, icon('undo', 14), h('span', {}, 'Texte d\'origine')) : null);
  function show() {
    paint(); pasteKeep();
    const txt = ta.value.trim();
    if (!txt || !parsed) {
      res.replaceChildren(...[btnBar(), h('div.paste-help', {},
        h('p', {}, h('b', {}, 'Comment ça marche ? '), 'Collez votre script, puis touchez « Analyser ». L\'appli repère qui parle (surtout si vous avez déjà mis les noms), surligne les noms dans leur couleur, et vous laisse tout corriger avant d\'ajouter.'),
        h('ul.small.muted', {}, h('li', {}, 'Le nom seul sur sa ligne, la réplique en dessous'), h('li', {}, '« LUCAS : réplique » ou « Lucas : réplique »'), h('li', {}, '« Personnages : Lucas, Emma » en première ligne pour donner la liste'), h('li', {}, '« INT. CAFÉ — JOUR » pour une nouvelle scène · « (souriant) » pour une indication')),
        txt && pasteParsed && !parsed ? h('p.small.warn-text', {}, 'Le texte a changé depuis la dernière analyse : relancez-la.') : null)].filter(Boolean));
      return;
    }
    const col = previewColor(parsed);
    const isNew = (n) => !findCharacterByName(P, n);
    const redo = () => { parsed = pasteParse(ta.value.trim()); parsed.text = ta.value; pasteParsed = parsed; show(); };
    const addName = h('form.addname', { onsubmit: (e) => { e.preventDefault(); const v = e.target.querySelector('input').value.trim(); if (!v) return; pasteExtra.push(v); pasteIgnore = pasteIgnore.filter(x => norm(x) !== norm(v)); redo(); } },
      h('input.inp', { placeholder: 'Ajouter un nom…', 'aria-label': 'Ajouter un nom de personnage', autocomplete: 'off' }), h('button.btn.small', { type: 'submit' }, icon('plus', 14), h('span', {}, 'Nom')));
    const chips = h('div.chips', {}, parsed.names.map(n => { const ch = h('span.chip.pchip', {}, h('i.dot'), findCharacterByName(P, n)?.name || n.toUpperCase(), isNew(n) ? h('small.muted', {}, 'nouveau') : null,
      h('button.chip-x', { title: 'Ce n\'est pas un personnage', 'aria-label': `${n} n'est pas un personnage`, onclick: () => { pasteIgnore.push(n); pasteExtra = pasteExtra.filter(x => norm(x) !== norm(n)); redo(); } }, icon('x', 12))); setCharColor(ch, col(n), findCharacterByName(P, n)?.color2); return ch; }), addName);
    const add = () => insertScript(parsed, { where: target.value });
    res.replaceChildren(...[
      btnBar(),
      h('div.paste-sum', {},
        h('p', {}, h('b', {}, parsed.names.length ? `${parsed.names.length} personnage${parsed.names.length > 1 ? 's' : ''}` : 'Aucun personnage trouvé'), h('span.muted', {}, ` · ${parsed.replies} réplique${parsed.replies > 1 ? 's' : ''} · ${parsed.scenes} scène${parsed.scenes > 1 ? 's' : ''}`)),
        chips,
        h('p.small.muted', {}, parsed.names.length ? '✕ si ce n\'est pas un personnage · « + Nom » s\'il en manque un (puis l\'analyse se relance).' : 'Ajoutez les noms à la main, ou utilisez le jeu « Qui parle ? » ou l\'IA.')),
      parsed.elements.length ? h('div.an-box', {},
        h('div.an-head', {}, h('b', {}, 'Qui parle ?'), h('span.small.muted', {}, ' Touchez un texte pour le corriger. Changez le personnage d\'une réplique, ou transformez une ligne en action / en réplique.')),
        analysisEditor(parsed, () => keepScroll(res, () => { recount(parsed); show(); }))) : null,
      h('label.fld-l', {}, h('span', {}, 'Ajouter'), target),
      h('div.paste-btns', {},
        h('button.btn.primary', { disabled: !parsed.elements.length, onclick: add }, icon('plus', 16), h('span', {}, 'Ajouter au scénario')),
        h('button.btn', { onclick: () => pasteText({ where: target.value }, ta.value.trim(), parsed) }, icon('users', 16), h('span', {}, parsed.names.length ? 'Corriger phrase par phrase (jeu)' : 'Jouer à « Qui parle ? »')))].filter(Boolean));
  }
  ta.addEventListener('input', () => { pasteDraft = ta.value; if (parsed) { parsed = null; show(); } else { paint(); pasteKeep(); } });
  const fromPdf = pasteFromPdf; pasteFromPdf = null;
  c.replaceChildren(h('div.panel.paste', {}, ...[
    h('div.panel-head', {}, h('h2', {}, fromPdf ? 'Vérifier le PDF importé' : 'Coller un script'),
      h('button.btn.small', { onclick: async () => { try { const x = await navigator.clipboard.readText(); if (x) { ta.value = x; pasteDraft = x; parsed = null; show(); } } catch { ta.focus(); toast('Touchez la zone de texte, puis « Coller ».'); } } }, icon('file', 14), h('span', {}, 'Coller depuis le presse-papiers'))),
    !fromPdf && P.pasteWork?.text?.trim() ? h('div.paste-draft', {}, icon('file', 16), h('span', {}, h('b', {}, 'Brouillon gardé'), ` · ${fmtDate(P.pasteWork.at)}. Tout ce que vous collez et corrigez ici est enregistré : vous pouvez partir et revenir.`),
      h('button.btn.small.ghost', { onclick: async () => { if (!(await modal('Effacer le brouillon ?', h('p', {}, 'Le texte collé et vos corrections ici seront effacés. Le scénario, lui, ne change pas.'), [{ label: 'Annuler', value: false }, { label: 'Effacer', value: true, primary: true }]))) return; pasteDraft = ''; pasteParsed = null; pasteExtra = []; pasteIgnore = []; pasteOrig = null; delete P.pasteWork; await save(); renderTab(); } }, icon('trash', 14), h('span', {}, 'Effacer'))) : null,
    fromPdf ? h('div.paste-pdf', {}, icon('file', 16), h('span', {}, h('b', {}, `« ${fromPdf} » lu sur votre appareil.`), ' Vérifiez qui parle, les actions, réactions et mouvements de caméra, corrigez si besoin, puis touchez « Ajouter au scénario ».')) : null,
    wrap, res].filter(Boolean)));
  show();
  if (fromPdf || (pasteAuto && ta.value.trim())) analyse();
  pasteAuto = false;
}
// Texte d'origine gardé dans le projet (onglet Écrire → « Texte d'origine »), pour comparer avec le script annoté
function keepSource(text) {
  if (!text?.trim()) return;
  P.sources = [{ id: uid('s_'), at: Date.now(), text: text.trim() }, ...(P.sources || [])].slice(0, 20);
}
async function insertScript(parsed, target) {
  keepSource(parsed.text);
  const { elements, created } = materialize(parsed, P, (n) => addCharacter(P, n, { provisional: P.nameKind === 'provisoire' }));
  const { elements: added } = insertTake(P, elements, target);
  delete P.pasteWork;
  change({ structural: true }); await save();
  pasteDraft = ''; pasteExtra = []; pasteIgnore = []; pasteOrig = null; pasteParsed = null;
  toast(`Script ajouté : ${added.filter(e => e.type === 'character').length} répliques${created.length ? `, ${created.length} nouveau${created.length > 1 ? 'x' : ''} personnage${created.length > 1 ? 's' : ''}` : ''}.`);
  readMode = false;
  go(`#/p/${P.id}/write`);
  setTimeout(() => { if (added[0]) editor.focus(added[0].id, 0); }, 150);
}
// Coller plusieurs lignes directement dans l'éditeur : même reconnaissance
function pasteIntoEditor(cur, text) {
  const parsed = parseScript(text, P, { extra: listedNames(text) });
  if (!parsed.names.length && !parsed.scenes) return false;           // texte simple : collage normal
  keepSource(text);
  const { elements, created } = materialize(parsed, P, (n) => addCharacter(P, n, { provisional: P.nameKind === 'provisoire' }));
  let at = P.elements.findIndex(e => e.id === cur.id);
  if (at < 0) at = P.elements.length - 1;
  const empty = !(cur.text || '').trim() && cur.type !== 'character';
  P.elements.splice(empty ? at : at + 1, empty ? 1 : 0, ...elements);
  change({ structural: true });
  editor.render(); refreshSide();
  toast(`Script reconnu : ${parsed.replies} répliques${created.length ? `, ${created.length} personnage${created.length > 1 ? 's' : ''} ajouté${created.length > 1 ? 's' : ''}` : ''}.`);
  setTimeout(() => editor.focus(elements[elements.length - 1].id), 50);
  return true;
}

// ---------------------------------------------------------------------------
// Onglet Personnages
// Choix de couleur : nuancier, dégradés prêts, ou couleurs libres (une ou deux = dégradé)
const openPick = new Set();
function colorPicker(ch) {
  const set = (c1, c2 = null) => { ch.color = c1; if (c2) ch.color2 = c2; else delete ch.color2; change({ structural: true }); renderTab(); };
  const cur = (ch.color || '').toLowerCase(), cur2 = (ch.color2 || '').toLowerCase();
  const sw = (col) => h('button.swatch', { role: 'radio', 'aria-checked': String(!cur2 && cur === col), 'aria-label': col, title: col, style: { background: col }, class: !cur2 && cur === col ? 'on' : '', onclick: () => set(col) });
  const gr = ([a, b]) => { const on = cur === a && cur2 === b; return h('button.swatch.grad', { role: 'radio', 'aria-checked': String(on), 'aria-label': `Dégradé ${a} → ${b}`, title: 'Dégradé', style: { background: `linear-gradient(135deg, ${a}, ${b})` }, class: on ? 'on' : '', onclick: () => set(a, b) }); };
  const c1 = h('input', { type: 'color', value: ch.color, 'aria-label': 'Couleur libre', onchange: (e) => set(e.target.value, ch.color2) });
  const c2 = h('input', { type: 'color', value: ch.color2 || ch.color, 'aria-label': 'Deuxième couleur du dégradé', onchange: (e) => set(ch.color, e.target.value) });
  const preview = h('span.cp-prev', {}, ch.name); setCharColor(preview, ch.color, ch.color2);
  return h('details.cpick', { open: openPick.has(ch.id), ontoggle: (e) => { if (e.target.open) openPick.add(ch.id); else openPick.delete(ch.id); } },
    h('summary', {}, h('i.dot.big'), h('span', {}, 'Couleur'), preview),
    h('div.cp-body', {},
      h('div.swatches.pal', { role: 'radiogroup', 'aria-label': `Couleur de ${ch.name}` }, COLOR_PRESETS.map(sw)),
      h('p.small.muted', {}, 'Dégradés'),
      h('div.swatches', { role: 'radiogroup', 'aria-label': `Dégradé pour ${ch.name}` }, GRADIENTS.map(gr)),
      h('div.cp-free', {},
        h('label.cp-in', {}, c1, h('span.small', {}, 'Couleur libre')),
        h('label.cp-in', {}, c2, h('span.small', {}, ch.color2 ? '2e couleur' : 'Faire un dégradé')),
        ch.color2 ? h('button.btn.small', { type: 'button', onclick: () => set(ch.color) }, 'Sans dégradé') : null)));
}
function renderChars(c) {
  const counts = {};
  for (const e of P.elements) if (e.type === 'character' && e.charId) counts[e.charId] = (counts[e.charId] || 0) + 1;
  const list = h('div.chars');
  for (const ch of P.characters) {
    const card = h('div.char', {},
      h('i.dot'),
      h('div.char-main', {},
        h('input.inp.char-name', { value: ch.name, 'aria-label': 'Nom du personnage', onchange: (e) => {
          const v = e.target.value.trim(); if (!v) { e.target.value = ch.name; return; }
          const other = findCharacterByName(P, v);
          if (other && other.id !== ch.id) { e.target.value = ch.name; return toast(`${other.name} existe déjà.`); }
          renameCharacter(P, ch.id, v); change({ structural: true }); toast(`Renommé partout en ${ch.name}.`); renderTab();
        } }),
        h('label.fld-l', {}, h('span.small.muted', {}, 'Autres façons de l\'annoncer à l\'oral (séparées par des virgules)'),
          h('input.inp', { value: (ch.aliases || []).join(', '), placeholder: 'ex. Lulu, le frère', onchange: (e) => { ch.aliases = e.target.value.split(',').map(s => s.trim()).filter(Boolean); change({}); } })),
        h('div.char-meta', {},
          h('label.check', {}, h('input', { type: 'checkbox', checked: ch.provisional, onchange: (e) => { ch.provisional = e.target.checked; change({}); renderTab(); } }), h('span', {}, 'Prénom provisoire')),
          h('span.muted.small', {}, `${counts[ch.id] || 0} réplique${(counts[ch.id] || 0) > 1 ? 's' : ''}`),
          null),
        colorPicker(ch),
        photoStrip((P.photos ||= {})[ch.id] ||= [], () => change({}), { label: 'Photo du personnage' })),
      h('button.icon-btn', { title: 'Supprimer', 'aria-label': `Supprimer ${ch.name}`, onclick: async () => {
        if (counts[ch.id]) return toast(`${ch.name} a encore ${counts[ch.id]} réplique(s). Réattribuez-les d'abord.`);
        if (!(await confirmBox('Supprimer ce personnage ?', ch.name, 'Supprimer', true))) return;
        P.characters = P.characters.filter(x => x.id !== ch.id); P.elements.forEach(x => { if (x.who === ch.id) delete x.who; }); change({ structural: true }); renderTab();
      } }, icon('trash', 18)));
    setCharColor(card, ch.color, ch.color2);
    list.append(card);
  }
  const add = h('form.addchar', { onsubmit: (e) => { e.preventDefault(); const i = e.target.querySelector('input'); const c = addCharacter(P, i.value, { provisional: P.nameKind === 'provisoire' }); if (c) { change({ structural: true }); renderTab(); } } },
    h('input.inp', { placeholder: 'Nouveau personnage', autocomplete: 'off', 'aria-label': 'Nouveau personnage' }), h('button.btn.primary', { type: 'submit' }, icon('plus', 16), h('span', {}, 'Ajouter')));
  c.replaceChildren(h('div.panel', {},
    h('h2', {}, 'Personnages'),
    h('fieldset.fld-l', {}, h('legend', {}, 'Les prénoms de ce projet sont…'),
      h('div.seg.small', {}, ['provisoire', 'définitif'].map(k => h('button', { class: P.nameKind === k ? 'on' : '', onclick: () => { P.nameKind = k; change({}); renderTab(); } }, k === 'provisoire' ? 'Provisoires' : 'Définitifs')))),
    h('label.check', {}, h('input', { type: 'checkbox', checked: prefs.get('colorNames', true), onchange: (e) => { prefs.set('colorNames', e.target.checked); applyNameColors(); } }), h('span', {}, 'Afficher les noms en couleur à l\'écran')),
    h('button.btn.small', { type: 'button', onclick: () => openColors() }, icon('spark', 14), h('span', {}, 'Mes couleurs (mouvements de caméra, ACT, REACT, plans, scènes)…')),
    h('p.muted.small', {}, 'Chaque personnage a un identifiant indépendant de son nom : renommer met à jour tout le scénario, et l\'ancien prénom reste reconnu à l\'oral.'),
    list, add));
}

// ---------------------------------------------------------------------------
// Onglet Scènes
// En-tête « INT. CAFÉ — JOUR » <-> { ie: 'INT.', lieu: 'CAFÉ', moment: 'JOUR' }
const IE = ['INT.', 'EXT.', 'INT./EXT.'];
const MOMENTS = ['JOUR', 'NUIT', 'MATIN', 'SOIR', 'AUBE', 'CRÉPUSCULE', 'PLUS TARD', 'CONTINU'];
function splitHeading(t) {
  const m = String(t || '').toUpperCase().match(/^\s*(INT\.\/EXT\.|EXT\.\/INT\.|INT\.|EXT\.)?\s*(.*?)\s*(?:[—–-]\s*([^—–-]+))?\s*$/);
  return { ie: m?.[1] === 'EXT./INT.' ? 'INT./EXT.' : (m?.[1] || ''), lieu: (m?.[2] || '').trim(), moment: (m?.[3] || '').trim() };
}
const joinHeading = ({ ie, lieu, moment }) => [[ie, lieu].filter(Boolean).join(' '), moment].filter(Boolean).join(' — ');

function sceneCard(s, i, sc, num) {
  const els = P.elements.slice(s.start, s.end + 1);
  const ids = [...new Set(els.filter(e => e.type === 'character' && e.charId).map(e => e.charId))];
  const headEl = s.id ? P.elements.find(e => e.id === s.id) : null;
  const first = els.find(e => e.type === 'dialogue' || e.type === 'action');
  const writeIt = () => { readMode = false; go(`#/p/${P.id}/write`); setTimeout(() => editor.focus(s.id || els[0]?.id), 120); };
  let head;
  if (headEl) {
    const hp = splitHeading(headEl.text);
    const save = () => { headEl.text = joinHeading({ ie: ie.value, lieu: lieu.value.trim().toUpperCase(), moment: mo.value }); change({ structural: true }); };
    const ie = h('select.inp.sc-ie', { 'aria-label': 'Intérieur ou extérieur', onchange: save }, h('option', { value: '' }, '—'), IE.map(x => h('option', { value: x, selected: hp.ie === x }, { 'INT.': 'Intérieur', 'EXT.': 'Extérieur', 'INT./EXT.': 'Int. / Ext.' }[x])));
    const lieu = h('input.inp.sc-lieu', { value: hp.lieu, placeholder: 'Lieu (ex. : CAFÉ)', 'aria-label': 'Lieu', autocapitalize: 'characters', onchange: save });
    const mo = h('select.inp.sc-mo', { 'aria-label': 'Moment', onchange: save }, h('option', { value: '' }, '—'), [...new Set([...MOMENTS, hp.moment].filter(Boolean))].map(x => h('option', { value: x, selected: hp.moment === x }, x[0] + x.slice(1).toLowerCase())));
    head = h('div.sc-head', {}, ie, lieu, mo);
  } else head = h('p.sc-intro', {}, 'Début du scénario (avant la première scène)');
  const notes = s.id ? h('details.sc-notes', { open: !!P.sceneNotes[s.id] }, h('summary', {}, icon('pen', 14), h('span', {}, P.sceneNotes[s.id] ? 'Notes de mise en scène' : 'Ajouter des notes de mise en scène')),
    h('textarea.inp', { rows: 2, value: P.sceneNotes[s.id] || '', placeholder: 'Jeu, lumière, cadrage… (pas dans le script des acteurs)', oninput: (e) => { P.sceneNotes[s.id] = e.target.value; change({}); } })) : null;
  const del = async () => {
    if (!(await confirmBox('Supprimer cette scène ?', `${s.heading} et tout son contenu (${els.length - (s.id ? 1 : 0)} élément(s)). Annulable avec la flèche ↶.`, 'Supprimer', true))) return;
    if (s.id) deleteScene(P, s.id); else P.elements.splice(s.start, s.end - s.start + 1);
    change({ structural: true }); renderTab(); toast('Scène supprimée.');
  };
  const card = h('article.scene-card', {},
    h('div.sc-top', {}, h('span.sc-n', { 'aria-label': `Scène ${num}` }, num || '·'), head),
    h('div.sc-info', {},
      h('div.chips', {}, ids.length ? ids.map(id => { const c = P.characters.find(x => x.id === id); if (!c) return null; const ch = h('span.chip.pchip', {}, h('i.dot'), c.name); setCharColor(ch, c.color, c.color2); return ch; }) : h('span.muted.small', {}, 'Aucun personnage ne parle')),
      h('span.muted.small', {}, `≈ ${fmtDuration(estimateDuration(P, els))}`)),
    first ? h('p.sc-first', {}, '« ' + first.text.slice(0, 110) + (first.text.length > 110 ? '…' : '') + ' »') : h('p.sc-first.muted', {}, 'Scène vide pour l\'instant.'),
    notes,
    s.id ? photoStrip((P.photos ||= {})[s.id] ||= [], () => change({}), { label: 'Photo (repérage, décor…)' }) : null,
    h('div.sc-acts', {},
      h('button.btn.small.primary', { onclick: writeIt }, icon('pen', 14), h('span', {}, 'Écrire')),
      h('button.btn.small', { disabled: i === 0, title: 'Déplacer avant la scène précédente', onclick: () => { moveScene(P, i, i - 1); change({ structural: true }); renderTab(); } }, icon('up', 14), h('span', {}, 'Avant')),
      h('button.btn.small', { disabled: i === sc.length - 1, title: 'Déplacer après la scène suivante', onclick: () => { moveScene(P, i, i + 1); change({ structural: true }); renderTab(); } }, icon('down', 14), h('span', {}, 'Après')),
      h('button.btn.small.ghost-danger', { onclick: del }, icon('trash', 14), h('span', {}, 'Supprimer'))));
  // appui long (ou clic droit, ou bouton ⋯) sur la carte : écrire, dupliquer, supprimer
  const menu = () => {
    actionSheet(num ? `Scène ${num}` : 'Début du scénario', s.heading, [
      { label: 'Écrire dans cette scène', icon: 'pen', run: writeIt },
      s.id ? { label: 'Dupliquer la scène', icon: 'plus', run: () => { const nid = duplicateScene(P, s.id); if (!nid) return; change({ structural: true }); renderTab(); toast('Scène dupliquée (la copie est juste après).'); setTimeout(() => document.querySelectorAll('.scene-card')[i + 1]?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 60); } } : null,
      { label: 'Supprimer la scène', icon: 'trash', danger: true, run: del },
    ]);
  };
  card.querySelector('.sc-top').append(h('button.card-more.sc-more', { type: 'button', title: 'Écrire, dupliquer, supprimer…', 'aria-label': 'Plus d\'actions', onclick: menu }, icon('dots', 18)));
  onLongPress(card, () => { card.classList.add('lp-hold'); setTimeout(() => card.classList.remove('lp-hold'), 400); menu(); }, { skip: (e) => !!e.target.closest('input, select, textarea, button, summary, a, .photos') });
  return card;
}
function renderScenes(c) {
  const sc = scenesOf(P);
  let n = 0;
  const list = h('div.scenes', {}, sc.map((s, i) => sceneCard(s, i, sc, s.id ? String(++n) : '')));
  const addScene = () => { const e = el('scene', ''); P.elements.push(e); change({ structural: true }); renderTab(); setTimeout(() => document.querySelector('.scene-card:last-child .sc-lieu')?.focus(), 50); };
  c.replaceChildren(h('div.panel.scenes-panel', {},
    h('div.panel-head', {}, h('h2', {}, 'Scènes'), h('span.muted', {}, `${n} scène${n > 1 ? 's' : ''} · ≈ ${fmtDuration(estimateDuration(P))} de parole`)),
    h('p.sc-help', {}, 'Le plan de votre film : une scène = un lieu et un moment. Ici, vous changez l\'ordre des scènes, vous précisez où et quand elles se passent, et vous notez vos idées de mise en scène. Pour écrire le texte, touchez « Écrire ».'),
    sc.length ? list : h('div.lib-empty', {}, h('p', {}, 'Pas encore de scène.'), h('p.muted.small', {}, 'Ajoutez-en une, ou collez un script dans l\'onglet « Coller » : les scènes sont créées toutes seules.')),
    h('button.btn.primary.sc-add', { onclick: addScene }, icon('plus', 16), h('span', {}, 'Ajouter une scène')),
    h('details.sc-notes.general', { open: !!P.notes }, h('summary', {}, h('b', {}, 'Notes générales de réalisation')),
      h('p.small.muted', {}, 'Séparées du script des acteurs. Exclues du PDF sauf si vous cochez l\'option à l\'export.'),
      h('textarea.inp', { rows: 4, value: P.notes || '', oninput: (e) => { P.notes = e.target.value; change({}); } }))));
}

// ---------------------------------------------------------------------------
// Onglet Export
async function fonts() {
  if (fontsB64) return fontsB64;
  const b64 = async (u) => { const b = new Uint8Array(await (await fetch(u)).arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s); };
  fontsB64 = { regular: await b64('fonts/CourierPrime-Regular.ttf'), bold: await b64('fonts/CourierPrime-Bold.ttf'), italic: await b64('fonts/CourierPrime-Italic.ttf') };
  return fontsB64;
}
async function makePDF(opts) {
  if (!window.jspdf) await new Promise((res, rej) => document.head.append(h('script', { src: 'vendor/jspdf.umd.min.js', onload: res, onerror: () => rej(new Error('jsPDF introuvable')) })));
  const { buildPDF } = await import('./pdf.js');
  const { packProject } = await import('./pdfimport.js');
  const embed = await packProject(P).catch(() => '');
  return buildPDF(window.jspdf.jsPDF, await fonts(), P, { ...opts, embed });
}

function renderExport(c) {
  const L = (P.settings.layout ||= {});
  L.title ||= {};
  const T = L.title;
  const o = { paper: P.settings.paperSize || 'A4', titlePage: L.titlePage ?? true, includeNotes: false, sceneNumbers: L.sceneNumbers ?? false, colorNames: prefs.get('exportColor', false), tintLines: prefs.get('exportTint', false), tintAct: prefs.get('exportTintAct', false), tintReact: prefs.get('exportTintReact', false), tintAlpha: prefs.get('exportTintAlpha', 0.2), version: prefs.get('scriptVersion', 'tech'), camColor: myColors().cam || '#0f8b8d', myColors: myColors(), onlyChar: null };
  if (!P.author && prefs.get('author', '')) P.author = prefs.get('author', '');
  const today = () => 'Le ' + new Date().toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
  // concept et signature : réglages gardés pour tous les épisodes (préférences de l'appareil)
  const opts = () => ({ ...o, tags: !!L.tags, sceneId: null, layout: { ...L, title: { ...T, concept: T.concept ?? prefs.get('concept', '') },
    signature: { on: prefs.get('signEnd', true), name: prefs.get('author', '') || P.author || '', date: prefs.get('signDate', false) ? today() : '' } } });
  const save = () => { change({}); upd(); };
  const info = h('p.muted.small');
  const live = h('div.ex-live');
  let view = null, liveT = 0, liveN = 0;
  const refresh = () => { try { if (!P.pdfName && !keepEmpty && document.activeElement !== nameInp) nameInp.value = autoName(); } catch {} clearTimeout(liveT); liveT = setTimeout(async () => {
    const my = ++liveN;
    const [{ buildPDF }, { CanvasDoc, pagesView }] = await Promise.all([import('./pdf.js'), import('./pdfpreview.js')]);
    const doc = buildPDF(CanvasDoc, { regular: 1, bold: 1, italic: 1 }, P, opts());
    const v = await pagesView(doc, 'ex-pages');
    if (my !== liveN) return;
    const keep = view?.el.scrollTop || 0;
    view?.stop(); view = v; live.replaceChildren(v.el); v.el.scrollTop = keep; v.start();
    const pend = reviewItems(P).length;
    info.replaceChildren(`${doc.pages.length} page${doc.pages.length > 1 ? 's' : ''} · Courier Prime ${L.size || 12} pt`, pend ? h('span.warn', {}, ` · ${pend} passage(s) non vérifié(s) : les suggestions non validées sont exclues.`) : '');
  }, 180); };
  const upd = refresh;
  // nom du fichier : proposé à partir du nom du script, modifiable ou effaçable entièrement (gardé pour ce script)
  const autoName = () => `${(P.title || 'Scénario').trim()}${P.no ? ` n°${P.no}` : ''} - ${o.version === 'actors' ? 'comédiens' : 'technique'}${(L.skip || []).length ? ' - extrait' : ''}${o.colorNames ? ' - couleur' : ''}${o.onlyChar ? ' - ' + (P.characters.find(c => c.id === o.onlyChar)?.name || '') : ''}`;
  const cleanName = (v) => v.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/\.pdf$/i, '').slice(0, 120);
  const name = () => (cleanName(P.pdfName || '') || cleanName(autoName()) || slug(P.title)) + '.pdf';
  const nameInp = h('input.inp', { name: 'pdfname', value: P.pdfName || autoName(), autocomplete: 'off', spellcheck: false, 'aria-label': 'Nom du fichier PDF',
    oninput: (e) => { P.pdfName = e.target.value; if (!P.pdfName.trim()) delete P.pdfName; keepEmpty = !e.target.value; nameReset.hidden = !P.pdfName && !keepEmpty; save(); } });
  let keepEmpty = false;
  const nameReset = h('button.btn.small.ghost', { type: 'button', hidden: !P.pdfName, title: 'Revenir au nom du script', onclick: () => { delete P.pdfName; keepEmpty = false; nameInp.value = autoName(); nameReset.hidden = true; save(); } }, icon('undo', 14), h('span', {}, 'Nom du script'));
  const nameClear = h('button.icon-btn.ex-name-x', { type: 'button', title: 'Tout effacer', 'aria-label': 'Effacer le nom', onclick: () => { nameInp.value = ''; delete P.pdfName; keepEmpty = true; nameReset.hidden = false; save(); nameInp.focus(); } }, icon('x', 16));
  nameInp.placeholder = 'Nom du fichier (vide = nom du script)';
  const nameBox = h('div.ex-name', {}, h('label.small.muted', {}, 'Nom du fichier'), h('div.ex-name-row', {}, nameInp, h('span.muted.small', {}, '.pdf'), nameClear), nameReset);
  const getBlob = async () => (await makePDF(opts())).output('blob');
  const canShare = !!navigator.canShare;
  const dl = async () => { try { download(await getBlob(), name()); } catch (e) { toast('PDF impossible : ' + e.message, { kind: 'err' }); } };
  const share = async () => {
    try {
      const f = new File([await getBlob()], name(), { type: 'application/pdf' });
      if (navigator.canShare({ files: [f] })) navigator.share({ files: [f], title: P.title }).catch(() => {}); else download(f, name());
    } catch (e) { toast('PDF impossible : ' + e.message, { kind: 'err' }); }
  };
  const full = async () => {
    try {
      const [{ buildPDF }, { CanvasDoc, showPreview }] = await Promise.all([import('./pdf.js'), import('./pdfpreview.js')]);
      showPreview(buildPDF(CanvasDoc, { regular: 1, bold: 1, italic: 1 }, P, opts()), { title: P.title || 'Aperçu', onDownload: dl, onShare: canShare ? share : null });
    } catch (e) { toast('Aperçu impossible : ' + e.message, { kind: 'err' }); }
  };

  // petits contrôles
  const opt = (label, input) => h('label.fld-l', {}, h('span', {}, label), input);
  const seg = (list, get, set) => { const s = h('div.seg.small', {}, list.map(([v, l]) => h('button', { type: 'button', class: get() === v ? 'on' : '', onclick: (e) => { set(v); s.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === e.currentTarget)); save(); } }, l))); return s; };
  const chk = (label, get, set) => h('label.check', {}, h('input', { type: 'checkbox', checked: !!get(), onchange: (e) => { set(e.target.checked); save(); } }), h('span', {}, label));
  const txt = (ph, get, set, rows) => h(rows ? 'textarea.inp' : 'input.inp', { rows, value: get() || '', placeholder: ph, 'aria-label': ph, oninput: (e) => { set(e.target.value); save(); } });
  const sect = (title, open, ...kids) => h('details.ex-sec', { open }, h('summary', {}, h('span', {}, title), icon('down', 16)), h('div.form', {}, ...kids));

  // 1. Scènes : cocher / ranger / saut de page
  const sceneBox = h('div.ex-scenes');
  const drawScenes = () => {
    const sc = scenesOf(P);
    const ids = sc.filter(s => s.id).map(s => s.id);
    const pos = new Map((L.order || []).map((id, i) => [id, i]));
    const list = sc.map((s, i) => ({ s, i, k: s.id == null ? -1 : pos.has(s.id) ? pos.get(s.id) : 1e6 + i })).sort((a, b) => a.k - b.k).map(x => x.s);
    const skip = new Set(L.skip || []), brk = new Set(L.breaks || []);
    const num = Object.fromEntries(ids.map((id, i) => [id, i + 1]));
    const move = (id, d) => { const ord = list.filter(s => s.id).map(s => s.id); const k = ord.indexOf(id), j = k + d; if (j < 0 || j >= ord.length) return; [ord[k], ord[j]] = [ord[j], ord[k]]; L.order = ord; drawScenes(); save(); };
    const toggle = (set, key, id) => { set.has(id) ? set.delete(id) : set.add(id); L[key] = [...set]; drawScenes(); save(); };
    const moved = (L.order || []).some((id, i) => ids[i] !== id);
    sceneBox.replaceChildren(
      h('div.ex-sc-top', {},
        h('span.small.muted', {}, `${list.filter(s => !skip.has(s.id ?? '_pre')).length} / ${list.length} dans le PDF`),
        h('button.btn.small', { type: 'button', onclick: () => { L.skip = skip.size ? [] : list.map(s => s.id ?? '_pre'); drawScenes(); save(); } }, skip.size ? 'Tout cocher' : 'Tout décocher'),
        moved ? h('button.btn.small', { type: 'button', onclick: () => { L.order = []; drawScenes(); save(); } }, 'Ordre du scénario') : null),
      ...list.map((s, i) => {
        const key = s.id ?? '_pre', off = skip.has(key);
        return h('div.ex-sc', { class: off ? 'off' : '' },
          h('label.ex-sc-l', {}, h('input', { type: 'checkbox', checked: !off, onchange: () => toggle(skip, 'skip', key) }),
            h('span.ex-sc-n', {}, s.id ? String(num[s.id]) : '·'), h('span.ex-sc-h', {}, s.heading)),
          s.id ? h('button.icon-btn.ex-brk', { type: 'button', class: brk.has(s.id) || L.sceneNewPage ? 'on' : '', disabled: !!L.sceneNewPage, title: 'Commencer cette scène sur une nouvelle page', 'aria-label': 'Nouvelle page avant cette scène', 'aria-pressed': brk.has(s.id) ? 'true' : 'false', onclick: () => toggle(brk, 'breaks', s.id) }, icon('file', 15)) : null,
          s.id ? h('button.icon-btn', { type: 'button', disabled: i <= (list[0].id ? 0 : 1), title: 'Monter', 'aria-label': 'Monter la scène', onclick: () => move(s.id, -1) }, '↑') : null,
          s.id ? h('button.icon-btn', { type: 'button', disabled: i === list.length - 1, title: 'Descendre', 'aria-label': 'Descendre la scène', onclick: () => move(s.id, 1) }, '↓') : null);
      }),
      h('p.small.muted', {}, 'Le scénario n\'est pas modifié : seul le PDF suit cet ordre. ', icon('file', 12), ' = la scène commence sur une nouvelle page.'));
  };
  drawScenes();

  // logo de la page de titre
  const logoBox = h('div.ex-logo');
  const drawLogo = () => logoBox.replaceChildren(T.logo
    ? h('div.row-btns', {}, h('img', { src: T.logo.src, alt: 'Logo', class: 'ex-logo-img' }), h('button.btn.small', { type: 'button', onclick: () => { delete T.logo; drawLogo(); save(); } }, 'Retirer'))
    : h('button.btn.small', { type: 'button', onclick: async () => {
      const [ph] = await pickPhotos({ multiple: false }); if (!ph) return;
      const im = await new Promise(r => { const i = new Image(); i.onload = () => r(i); i.src = ph.src; });
      T.logo = { src: ph.src, w: im.naturalWidth, h: im.naturalHeight }; drawLogo(); save();
    } }, icon('camera', 14), h('span', {}, 'Ajouter un logo ou une photo')));
  drawLogo();

  const anyTint = () => o.tintLines || o.tintAct || o.tintReact;
  const alphaOut = h('span.small.muted', {}, Math.round(o.tintAlpha * 100) + ' %');
  const alpha = h('label.ex-alpha', { hidden: !anyTint() }, h('span.small', {}, 'Intensité du surlignage'),
    h('input', { type: 'range', min: 5, max: 60, step: 5, value: Math.round(o.tintAlpha * 100), oninput: (e) => { o.tintAlpha = +e.target.value / 100; alphaOut.textContent = e.target.value + ' %'; }, onchange: () => { prefs.set('exportTintAlpha', o.tintAlpha); upd(); } }), alphaOut);
  const tchk = (key, pref, label) => h('label.check', {}, h('input', { type: 'checkbox', checked: o[key], onchange: (e) => { o[key] = e.target.checked; prefs.set(pref, o[key]); alpha.hidden = !anyTint(); upd(); } }), h('span', {}, label));
  const tint = h('div.ex-tint', { hidden: !o.colorNames },
    h('p.small.muted', {}, 'Les prénoms sont toujours en couleur, y compris devant les ACT et les REACT. Surligner en plus :'),
    tchk('tintLines', 'exportTint', 'Les répliques'), tchk('tintAct', 'exportTintAct', 'Toutes les ACT'), tchk('tintReact', 'exportTintReact', 'Toutes les REACT'), alpha);

  // PDF pour un comédien : seul son rôle est surligné (répliques, ACT, REACT)
  const actorSel = h('select.inp', { 'aria-label': 'Pour quel comédien', onchange: (e) => { o.onlyChar = e.target.value || null; actorHint.hidden = !o.onlyChar; upd(); } },
    h('option', { value: '' }, 'Tout le monde (aucun rôle mis en avant)'), ...P.characters.map(ch => h('option', { value: ch.id }, ch.name)));
  const actorHint = h('p.small.muted', { hidden: true }, 'Seul ce rôle est surligné : ses répliques, ses ACT et ses REACT. Dans sa couleur en version couleur, en gris clair en noir et blanc.');

  c.replaceChildren(h('div.panel.export', {},
    h('h2', {}, 'Export PDF'),
    h('div.ex-grid', {},
      h('div.ex-opts', {},
        nameBox,
        h('div.form', {},
          opt('Pour un comédien', h('div', {}, actorSel, actorHint)),
          opt('Version', seg([['tech', 'Technique (tout)'], ['actors', 'Comédiens (sans Cam)']], () => o.version, (v) => { o.version = v; prefs.set('scriptVersion', v); })),
          opt('Format', seg([['A4', 'A4'], ['Letter', 'US Letter']], () => o.paper, (v) => { o.paper = v; P.settings.paperSize = v; })),
          opt('Couleurs', h('div.form', {}, seg([[false, 'Noir et blanc'], [true, 'En couleur']], () => o.colorNames, (v) => { o.colorNames = v; prefs.set('exportColor', v); tint.hidden = !v; }), tint))),
        sect('Scènes : choisir et ranger', true, sceneBox),
        sect('Mise en page du texte', false,
          opt('Style', seg([['film', 'Cinéma (noms au centre)'], ['stage', 'Théâtre (noms à gauche)']], () => L.style || 'film', (v) => { L.style = v; })),
          opt('Taille du texte', seg([[10, '10'], [11, '11'], [12, '12'], [13, '13'], [14, '14']], () => L.size || 12, (v) => { L.size = v; })),
          opt('Interligne', seg([[1, 'Simple'], [1.25, '1,25'], [1.5, '1,5'], [2, 'Double']], () => L.spacing || 1, (v) => { L.spacing = v; })),
          opt('Marges', seg([['narrow', 'Étroites'], ['std', 'Standard'], ['wide', 'Larges']], () => L.margins || 'std', (v) => { L.margins = v; })),
          chk('Numéros de scène dans la marge', () => o.sceneNumbers, (v) => { o.sceneNumbers = L.sceneNumbers = v; }),
          chk('Afficher les sigles ACT / REACT dans la marge', () => !!L.tags, (v) => { L.tags = v; }),
          h('p.small.muted', {}, 'Standard = format habituel d\'un scénario (Courier 12, une page ≈ une minute).')),
        sect('Sauts de page', false,
          chk('Chaque scène commence sur une nouvelle page', () => L.sceneNewPage, (v) => { L.sceneNewPage = v; drawScenes(); }),
          chk('Ne jamais couper une réplique entre deux pages', () => L.keepSpeech, (v) => { L.keepSpeech = v; }),
          h('p.small.muted', {}, 'Pour une scène précise : touchez ', icon('file', 12), ' à côté d\'elle dans « Scènes ».')),
        sect('Page de titre', false,
          chk('Mettre une page de titre', () => o.titlePage, (v) => { o.titlePage = L.titlePage = v; }),
          opt('Concept (nom de la série, gardé pour tous les épisodes)', txt('ex. Les colocs', () => T.concept ?? prefs.get('concept', ''), (v) => { T.concept = v; prefs.set('concept', v); })),
          h('div.ex-ep', {}, opt('N° d\'épisode', txt('ex. 3', () => T.epNum, (v) => { T.epNum = v.trim(); })),
            opt('Nom de l\'épisode', txt(P.title || 'Nom du projet', () => T.text, (v) => { T.text = v; }))),
          txt('Sous-titre (ex. Épisode 1 — 2e version)', () => T.subtitle, (v) => { T.subtitle = v; }),
          h('div.ex-two', {}, txt('Mention (Écrit par)', () => T.credit, (v) => { T.credit = v || undefined; }),
            h('input.inp', { value: P.author || '', placeholder: 'Auteur', 'aria-label': 'Auteur', oninput: (e) => { P.author = e.target.value; save(); } })),
          txt('Date ou version (ex. Version du 28 novembre)', () => T.date, (v) => { T.date = v; }),
          h('textarea.inp', { rows: 2, value: P.contact || '', placeholder: 'Contact (en bas à gauche)', 'aria-label': 'Contact', oninput: (e) => { P.contact = e.target.value; save(); } }),
          opt('Place du titre', seg([['middle', 'Au milieu'], ['top', 'En haut']], () => T.pos || 'middle', (v) => { T.pos = v; })),
          logoBox),
        sect('Signature', false,
          chk('Signer à la fin de chaque script', () => prefs.get('signEnd', true), (v) => { prefs.set('signEnd', v); }),
          h('input.inp', { value: prefs.get('author', '') || P.author || '', placeholder: 'Prénom et nom', 'aria-label': 'Prénom et nom', autocomplete: 'name', oninput: (e) => { prefs.set('author', e.target.value.trim()); upd(); } }),
          chk('Ajouter la date sous la signature', () => prefs.get('signDate', false), (v) => { prefs.set('signDate', v); }),
          h('p.small.muted', {}, 'Votre nom est gardé sur cet appareil : il signe tous vos scripts, et sert d\'auteur aux nouveaux projets.')),
        sect('En-têtes et bas de page', false,
          opt('Numéro de page', seg([['tr', 'En haut à droite'], ['bc', 'En bas au centre'], ['none', 'Aucun']], () => L.pageNum || 'tr', (v) => { L.pageNum = v; })),
          chk('Numéroter aussi la 1re page', () => L.numFirst, (v) => { L.numFirst = v; }),
          txt('Texte en haut des pages (ex. titre)', () => L.header, (v) => { L.header = v; }),
          txt('Texte en bas des pages (ex. Confidentiel)', () => L.footer, (v) => { L.footer = v; })),
        h('div.form', {},
          h('label.check', {}, h('input', { type: 'checkbox', checked: o.includeNotes, onchange: (e) => { o.includeNotes = e.target.checked; upd(); } }), h('span', {}, 'Ajouter mes notes de réalisation (en fin de document)')),
          info,
          h('div.row-btns', {},
            h('button.btn.primary', { onclick: dl }, icon('download', 16), h('span', {}, 'Télécharger le PDF')),
            h('button.btn', { onclick: full }, icon('file', 16), h('span', {}, 'Aperçu plein écran')),
            h('button.btn', { onclick: async () => { const txt = toScriptText(P, o.version); try { await navigator.clipboard.writeText(txt); toast(`Texte de la version ${o.version === 'actors' ? 'comédiens' : 'technique'} copié.`); } catch { download(new Blob([txt], { type: 'text/plain;charset=utf-8' }), name().replace(/\.pdf$/, '.txt')); } } }, icon('file', 16), h('span', {}, 'Copier le texte')),
            canShare ? h('button.btn', { onclick: share }, icon('share', 16), h('span', {}, 'Envoyer aux acteurs')) : null)),
        h('div.form.ex-other', {},
          h('h3', {}, 'Autres formats'),
          h('button.btn', { onclick: () => download(new Blob([toFountain(P)], { type: 'text/plain;charset=utf-8' }), slug(P.title) + '.fountain') }, icon('download', 16), h('span', {}, 'Fountain (.fountain)')),
          h('button.btn', { onclick: () => sendProjects([P]) }, icon('sync', 16), h('span', {}, 'Envoyer ce projet sur un autre appareil')),
          h('button.btn', { onclick: backup }, icon('download', 16), h('span', {}, 'Sauvegarde complète (.svproj)')))),
      h('div.ex-side', {}, h('div.ex-side-h', {}, h('b', {}, 'Aperçu'), h('button.btn.small', { type: 'button', onclick: full }, 'Plein écran')), live))));
  upd();
}

async function backup() {
  const audio = {};
  for (const r of P.recordings || []) {
    const a = await store.getAudio(r.id); if (!a) continue;
    audio[r.id] = { name: a.name, data: await new Promise(res => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(a.blob); }) };
  }
  download(new Blob([JSON.stringify({ format: 'scriptvoice-backup', version: 1, exportedAt: Date.now(), project: P, audio })], { type: 'application/json' }), slug(P.title) + '.svproj');
}

// ---------------------------------------------------------------------------
// Démarrage
// Safari iOS (hors écran d'accueil) : quand sa barre flottante se replie, elle passe par-dessus
// le bas de la page. On remonte alors la barre d'onglets pour qu'elle reste touchable.
function watchSafariBar() {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  if (!ios || standalone) return;
  const upd = () => document.body.classList.toggle('safari-overlap', window.innerHeight > screen.height - 120);
  addEventListener('resize', upd); addEventListener('scroll', upd, { passive: true }); upd();
}

async function boot() {
  watchSafariBar();
  applyTheme();
  applyNameColors();
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', applyTheme);
  if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});
  navigator.storage?.persist?.().catch(() => {});
  if (/^#(pair|.*&pc=)/.test(location.hash)) history.replaceState(null, '', location.pathname);   // ancien lien d'appairage avec le Mac
  document.addEventListener('sv-selectmode', (ev) => document.querySelectorAll('.selbtn').forEach(b => b.classList.toggle('on', ev.detail)));
  let lastW = innerWidth;   // Safari change la hauteur en défilant : on ne recalcule que si la largeur change
  addEventListener('resize', () => { if (innerWidth !== lastW) { lastW = innerWidth; editor?.autosizeAll(); } });
  route();
}
boot();
