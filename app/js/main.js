// SCRIPTVOICE — application (PWA, local-first, sans compte).
import { h, icon, btn, toast, modal, confirmBox, fmtTime, fmtDate, download, slug, setCharColor } from './ui.js';
import { store, prefs } from './store.js';
import { newProject, addCharacter, renameCharacter, el, displayText, scenesOf, moveScene, estimateDuration, fmtDuration, uid, norm, TYPE_SHORT, defaultSettings, findCharacterByName, CHAR_COLORS, COLOR_PRESETS, parseReplacements, insertionPoint, lastSpeakers, insertTake, formatSceneHeading as formatSceneHeadingSafe } from './model.js';
import { createEditor } from './editor.js';
import { createReview, reviewItems } from './review.js';
import { transcriptToScript } from './parse.js';
import { whisperPrompt, whisperHotwords } from './prompt.js';
import { toFountain, fromFountain } from './fountain.js';
import { paginate } from './paginate.js';
import { Recorder, canRecord, recoverOrphans, analyzeBlob, blobDuration, extFor } from './audio.js';
import * as engine from './engine.js';
import { LiveDictation, liveAvailable } from './livespeech.js';
import { createWave } from './wave.js';
import { openPaste } from './pastegame.js';

const app = document.getElementById('app');
let P = null;                 // projet ouvert
let editor = null, review = null;
let saveT = null, histT = null;
let hist = { undo: [], redo: [], last: null };
let rec = null;               // enregistreur actif
let fontsB64 = null;

// ---------------------------------------------------------------------------
// Thème
function applyNameColors() { document.body.classList.toggle('names-color', prefs.get('colorNames', true)); }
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
  if (structural) rec(); else histT = setTimeout(rec, 700);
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
  clearTimeout(histT); const cur = snap(); if (cur !== hist.last) { hist.undo.push(hist.last); hist.last = cur; hist.redo = []; }
  if (!hist.undo.length) return;
  hist.redo.push(hist.last); hist.last = hist.undo.pop(); applySnap(hist.last); afterHistory();
}
function redo() {
  if (!hist.redo.length) return;
  hist.undo.push(hist.last); hist.last = hist.redo.pop(); applySnap(hist.last); afterHistory();
}
function afterHistory() { P.updatedAt = Date.now(); save(); renderTab(); updateUndo(); }

addEventListener('keydown', (ev) => {
  if (!P) return;
  const mod = ev.metaKey || ev.ctrlKey;
  if (mod && ev.key.toLowerCase() === 'z') { ev.preventDefault(); ev.shiftKey ? redo() : undo(); }
  else if (mod && ev.key.toLowerCase() === 'y') { ev.preventDefault(); redo(); }
  else if (mod && ev.key.toLowerCase() === 's') { ev.preventDefault(); editor?.commitActive(); save(); toast('Enregistré sur cet appareil.'); }
});

// ---------------------------------------------------------------------------
// Routeur
function route() {
  const m = location.hash.match(/^#\/p\/([^/]+)(?:\/(\w+))?/);
  if (m) return openProject(m[1], m[2] || 'write');
  P = null; return renderHome();
}
addEventListener('hashchange', route);
const go = (hash) => { if (location.hash !== hash) location.hash = hash; else route(); };

// ---------------------------------------------------------------------------
// Accueil : bibliothèque
async function renderHome() {
  document.title = 'SCRIPTVOICE';
  const list = await store.listProjects();
  const q = h('input.inp.search', { type: 'search', placeholder: 'Rechercher un titre, un personnage, une réplique…', 'aria-label': 'Rechercher' });
  const grid = h('div.lib');
  const fill = () => {
    const s = norm(q.value);
    const items = list.filter(p => !s || norm(p.title).includes(s) || p.characters.some(c => norm(c.name).includes(s)) || p.elements.some(e => norm(e.text).includes(s)));
    grid.replaceChildren(...items.map(card), ...(items.length ? [] : [h('div.lib-empty', {}, list.length ? 'Aucun résultat.' : h('div', {}, h('p.big', {}, 'Aucun scénario pour l\'instant.'), h('p.muted', {}, 'Créez un projet, nommez vos personnages, puis improvisez à voix haute.')))]));
  };
  q.addEventListener('input', fill);
  const file = h('input', { type: 'file', accept: '.fountain,.txt,.svproj,.json', hidden: true, onchange: (e) => importFile(e.target.files[0]) });
  app.className = 'app home';
  app.replaceChildren(
    h('header.topbar', {}, h('div.brand', {}, h('span.logo', { 'aria-hidden': 'true' }), 'SCRIPTVOICE'), h('div.spacer'), engineBadge(), ideaBtn(), h('button.icon-btn', { onclick: openSettings, 'aria-label': 'Réglages', title: 'Réglages' }, icon('gear')), themeBtn()),
    h('main.home-main', {},
      h('div.home-head', {},
        h('h1', {}, 'Scénarios'),
        h('div.home-actions', {}, btn('Nouveau projet', newProjectDialog, { icon: 'plus', cls: 'primary' }), btn('Ouvrir un fichier', () => file.click(), { icon: 'upload' }), file)),
      q, grid,
      h('p.foot', {}, 'Données stockées sur cet appareil uniquement · aucun compte · aucune télémétrie')));
  fill();
}

function card(p) {
  const sc = scenesOf(p).filter(s => s.id).length;
  const queued = (p.recordings || []).filter(r => ['queued', 'transcribing', 'transcribed'].includes(r.status)).length;
  return h('a.card', { href: `#/p/${p.id}/write` },
    h('div.card-page', { 'aria-hidden': 'true' }, p.elements.slice(0, 7).map(e => h('div', { class: 'mini-' + e.type }, displayText(p, e).slice(0, 40)))),
    h('div.card-body', {},
      h('h3', {}, p.title || 'Sans titre'),
      h('p.muted', {}, [`${sc} scène${sc > 1 ? 's' : ''}`, `${p.characters.length} perso.`, `≈ ${fmtDuration(estimateDuration(p))}`].join(' · ')),
      h('p.card-foot', {}, h('span.muted', {}, fmtDate(p.updatedAt)), queued ? h('span.pill.warn', {}, `${queued} prise${queued > 1 ? 's' : ''} en attente`) : null)));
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
    h('div.fld-l', {}, h('span', {}, 'Personnages (à annoncer à voix haute avant chaque réplique)'), rows, h('button.btn.ghost', { type: 'button', onclick: () => addRow() }, icon('plus', 16), h('span', {}, 'Ajouter un personnage'))));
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
    const text = await f.text();
    let p;
    if (/\.(svproj|json)$/i.test(f.name)) {
      const d = JSON.parse(text);
      if (d.format !== 'scriptvoice-backup') throw new Error('Ce fichier n\'est pas une sauvegarde SCRIPTVOICE.');
      p = d.project;
      const ex = await store.getProject(p.id);
      if (ex && !(await confirmBox('Projet déjà présent', `« ${ex.title} » existe déjà sur cet appareil (modifié ${fmtDate(ex.updatedAt)}). Le remplacer par la sauvegarde ?`, 'Remplacer', true))) return;
      for (const [id, a] of Object.entries(d.audio || {})) await store.putAudio(id, await (await fetch(a.data)).blob(), a.name);
    } else {
      p = fromFountain(text, { title: f.name.replace(/\.\w+$/, '') });
    }
    p.settings = { ...defaultSettings(), ...(p.settings || {}) };
    await store.putProject(p);
    toast(`« ${p.title} » importé.`);
    go(`#/p/${p.id}/write`);
  } catch (e) { toast('Import impossible : ' + e.message, { kind: 'err', ms: 6000 }); }
}

// ---------------------------------------------------------------------------
// Moteur PC : badge d'état honnête
function engineBadge() {
  const b = h('button.engine', { onclick: openSettings, title: 'Moteur de transcription' });
  const upd = (s) => {
    b.className = 'engine ' + (s.online && s.ready ? 'on' : s.checked ? 'off' : '');
    b.replaceChildren(h('i.led'), h('span', {}, !s.checked ? 'Moteur PC…' : s.online && s.ready ? 'PC connecté' : s.online ? 'PC : moteur absent' : 'PC hors ligne'));
  };
  upd(engine.engineState);
  const off = engine.onEngine(s => { if (!b.isConnected) return off(); upd(s); });
  return b;
}

async function openSettings() {
  const s = engine.engineState;
  const url = h('input.inp', { name: 'u', value: engine.serverUrl(), placeholder: 'https://192.168.1.20:8765', autocomplete: 'off', inputmode: 'url' });
  const tok = h('input.inp', { name: 'k', value: engine.serverToken(), placeholder: 'jeton affiché par le serveur', autocomplete: 'off' });
  const model = h('select.inp', { name: 'm' }, h('option', { value: '' }, `Modèle par défaut du PC${s.model ? ' (' + s.model + ')' : ''}`), ['small', 'medium', 'large-v3-turbo', 'large-v3'].map(m => h('option', { value: m, selected: prefs.get('model', '') === m }, m)));
  const paper = h('select.inp', { name: 'p' }, ['A4', 'Letter'].map(x => h('option', { value: x, selected: prefs.get('paper', 'A4') === x }, x === 'A4' ? 'A4' : 'US Letter')));
  const status = h('p.status-line');
  const show = (st) => status.replaceChildren(h('i.led', { class: st.online && st.ready ? 'on' : 'off' }), h('span', {}, st.online && st.ready ? `Connecté — faster-whisper prêt (modèle par défaut : ${st.model}).` : st.error || 'Non vérifié.'));
  show(s);
  const body = h('div.form', {},
    h('h4', {}, 'Moteur de transcription (votre PC)'),
    h('p.muted.small', {}, 'La transcription tourne sur votre ordinateur avec faster-whisper (gratuit, local). Lancez le serveur, puis ouvrez le lien d\'appairage qu\'il affiche, ou recopiez ici son adresse et son jeton.'),
    h('label.fld-l', {}, h('span', {}, 'Adresse du serveur'), url),
    h('label.fld-l', {}, h('span', {}, 'Jeton d\'appairage'), tok),
    h('label.fld-l', {}, h('span', {}, 'Modèle Whisper'), model),
    status,
    h('button.btn', { type: 'button', onclick: async () => { engine.setServer(url.value, tok.value); show(await engine.check()); } }, 'Tester la connexion'),
    h('h4', {}, 'Mise en page'),
    h('label.fld-l', {}, h('span', {}, 'Format de papier par défaut'), paper),
    h('p.muted.small', {}, 'Stockage : ', h('span.storage', {}, '…')));
  navigator.storage?.estimate?.().then(e => { const n = body.querySelector('.storage'); if (n) n.textContent = `${(e.usage / 1e6).toFixed(1)} Mo utilisés sur cet appareil.`; });
  const r = await modal('Réglages', body, [{ label: 'Fermer', value: null }, { label: 'Enregistrer', primary: true, collect: () => ({ u: url.value, k: tok.value, m: model.value, p: paper.value }) }]);
  if (!r) return;
  engine.setServer(r.u, r.k); prefs.set('model', r.m); prefs.set('paper', r.p);
  toast('Réglages enregistrés.');
}

// ---------------------------------------------------------------------------
// « Suggérer une amélioration » : l'idée est enregistrée sur le PC (data/ameliorations.jsonl).
// PC éteint : elle attend sur l'appareil et part dès qu'il est joignable.
function ideaBtn() { return h('button.icon-btn', { onclick: ideaDialog, title: 'Suggérer une amélioration', 'aria-label': 'Suggérer une amélioration' }, icon('idea')); }
async function ideaDialog() {
  const ta = h('textarea.inp', { name: 'i', rows: 5, placeholder: 'Ex. : quand je vérifie une réplique, j\'aimerais pouvoir…' });
  const txt = await modal('Suggérer une amélioration', h('div.form', {}, h('p.small.muted', {}, 'Décrivez ce qui vous gêne ou ce que vous aimeriez. L\'écran où vous êtes est joint automatiquement.'), ta),
    [{ label: 'Annuler', value: null }, { label: 'Envoyer', primary: true, collect: () => ta.value.trim() }]);
  if (!txt) return;
  const context = { ecran: P ? `${P.title} › ${curTab}` : 'bibliothèque', version: document.querySelector('script[type=module]')?.src.split('v=')[1] || '', appareil: navigator.userAgent.replace(/^.*?\(([^)]*)\).*$/, '$1') };
  const pending = prefs.get('pendingIdeas', []);
  pending.push({ text: txt, context });
  prefs.set('pendingIdeas', pending);
  const sent = await flushIdeas();
  toast(sent ? 'Merci ! Idée enregistrée sur le PC.' : 'Merci ! Idée gardée sur cet appareil : elle partira quand le PC sera joignable.');
}
async function flushIdeas() {
  const pending = prefs.get('pendingIdeas', []);
  if (!pending.length) return true;
  if (!engine.engineState.online) return false;
  const left = [];
  for (const i of pending) { try { await engine.sendFeedback(i.text, i.context); } catch { left.push(i); } }
  prefs.set('pendingIdeas', left);
  return !left.length;
}

// ---------------------------------------------------------------------------
// Projet
const TABS = [
  { id: 'write', label: 'Écrire', icon: 'pen' },
  { id: 'chars', label: 'Personnages', icon: 'users' },
  { id: 'record', label: 'Enregistrer', icon: 'mic' },
  { id: 'scenes', label: 'Scènes', icon: 'list' },
  { id: 'export', label: 'Export PDF', icon: 'file' },
];
let curTab = 'write';

async function openProject(id, tab) {
  if (!P || P.id !== id) {
    if (rec) { toast('Un enregistrement est en cours.'); return; }
    const p = await store.getProject(id);
    if (!p) { toast('Projet introuvable.'); return go('#/'); }
    p.settings = { ...defaultSettings(), ...(p.settings || {}), commands: { ...defaultSettings().commands, ...(p.settings?.commands || {}) } };
    P = p;
    hist = { undo: [], redo: [], last: snap() };
    editor = createEditor({ getProject: () => P, change, onFlag: (id) => review.open(id), onFocusType: markType });
    review = createReview({ getProject: () => P, change: (o) => { change(o); editor.render(); refreshSide(); }, onClose: () => refreshSide(), onGoTo: (eid) => highlightRow(eid) });
    resumeJobs();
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
      engineBadge(), ideaBtn(), themeBtn()),
    h('nav.tabs', { 'aria-label': 'Sections du projet' }, TABS.map(t => h('a.tab', { href: `#/p/${P.id}/${t.id}`, class: (t.id === curTab ? 'active ' : '') + (t.id === 'record' ? 'rec-tab' : ''), 'aria-current': t.id === curTab ? 'page' : null },
      h('span.tab-ic', {}, icon(t.icon, t.id === 'record' ? 24 : 20)), h('span.tab-l', {}, t.label)))),
    h('div.body', {}, h('main.content'), review.el));
  updateUndo();
  renderTab();
}

function renderTab() {
  const c = app.querySelector('.content');
  if (!c) return;
  ({ write: renderWrite, record: renderRecord, chars: renderChars, scenes: renderScenes, export: renderExport })[curTab](c);
  review.refresh();
}

// ---------------------------------------------------------------------------
// Onglet Écrire
let readMode = false;
function renderWrite(c) {
  const types = ['scene', 'action', 'character', 'paren', 'dialogue', 'transition'];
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
      h('button', { class: readMode ? 'on' : '', onclick: () => { readMode = true; renderTab(); } }, 'Lecture acteurs')),
    flagged ? h('button.btn.warn', { onclick: () => review.open() }, icon('flag', 16), h('span', {}, `${flagged} à vérifier`)) : null,
    h('span.muted.dur', { title: 'Estimation indicative à partir des dialogues et des pauses' }, `≈ ${fmtDuration(estimateDuration(P))} · ${paginate(P, { paper: P.settings.paperSize }).pages.length} p.`));
  const side = sceneNav();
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
    h('div.sn-total', {}, h('span', {}, 'Durée indicative'), h('b', {}, fmtDuration(estimateDuration(P)))));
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
  for (const e of P.elements) {
    if (e.pending) continue;
    const t = displayText(P, e);
    if (!t) continue;
    if (e.type === 'character') cur = e.charId;
    else if (!['paren', 'dialogue'].includes(e.type)) cur = null;
    const node = h('div.ar', { 'data-id': e.id, class: `a-${e.type}${cur && cur === hlChar && ['character', 'paren', 'dialogue'].includes(e.type) ? ' mine' : ''}` }, t);
    if (e.type === 'character') setCharColor(node, P.characters.find(c => c.id === e.charId)?.color);
    body.append(node);
  }
  return h('div.actor-wrap', {}, h('div.actor-tools', {}, sel, h('span.muted.small', {}, 'Lecture seule · notes de réalisation masquées')), body);
}

// Barre de types collée au-dessus du clavier virtuel (mobile)
function placeToolbar() {
  const vv = window.visualViewport;
  if (!vv || placeToolbar.on) return;
  placeToolbar.on = true;
  const upd = () => {
    const kb = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
    document.documentElement.style.setProperty('--kb', kb + 'px');
    document.body.classList.toggle('kb-open', kb > 80);
  };
  vv.addEventListener('resize', upd); vv.addEventListener('scroll', upd); upd();
}

// ---------------------------------------------------------------------------
// Onglet Enregistrer
function renderRecord(c) {
  const sc = scenesOf(P).filter(s => s.id);
  const target = h('select.inp', { 'aria-label': 'Où insérer la transcription' },
    h('option', { value: 'end' }, 'À la fin du scénario'),
    sc.map((s, i) => h('option', { value: s.id }, `À la fin de la scène ${i + 1} — ${s.heading}`)),
    h('option', { value: 'new' }, 'Dans une nouvelle scène…'));
  target.value = prefs.get('target:' + P.id, 'end');
  if (![...target.options].some(o => o.value === target.value)) target.value = 'end';
  const heading = h('input.inp', { placeholder: 'INT. APPARTEMENT — NUIT', hidden: target.value !== 'new', 'aria-label': 'En-tête de la nouvelle scène' });
  target.addEventListener('change', () => { heading.hidden = target.value !== 'new'; prefs.set('target:' + P.id, target.value); });
  const getTarget = () => ({ where: target.value, heading: heading.value.trim() });

  const mode = liveAvailable() ? prefs.get('engineMode', 'pc') : 'pc';
  const modeSeg = h('div.seg.small.mode-seg', { role: 'tablist', 'aria-label': 'Moteur de transcription' },
    h('button', { class: mode === 'pc' ? 'on' : '', disabled: !!rec, onclick: () => { prefs.set('engineMode', 'pc'); renderTab(); } }, 'Whisper sur le PC'),
    h('button', { class: mode === 'live' ? 'on' : '', disabled: !!rec || !liveAvailable(), title: liveAvailable() ? '' : 'Ce navigateur ne propose pas de dictée', onclick: () => { prefs.set('engineMode', 'live'); renderTab(); } }, 'Dictée du téléphone'));
  const liveBox = h('div.livebox', { hidden: !(rec && rec.live), 'aria-live': 'polite' });
  const timer = h('div.rec-time', {}, '0:00');
  const meter = createWave();
  const recBtn = h('button.recbtn', { 'aria-label': 'Démarrer l\'enregistrement', onclick: () => rec ? stopRecording() : (mode === 'live' ? startLive(getTarget(), { timer, meter, recBtn, pauseBtn, liveBox }) : startRecording(getTarget(), { timer, meter, recBtn, pauseBtn })) }, h('span.dot'));
  const pauseBtn = h('button.btn', { hidden: true, onclick: () => { if (!rec) return; if (rec.state === 'paused') { rec.resume(); pauseBtn.lastChild.textContent = 'Pause'; } else { rec.pause(); pauseBtn.lastChild.textContent = 'Reprendre'; } } }, icon('pause', 16), h('span', {}, 'Pause'));
  const file = h('input', { type: 'file', accept: 'audio/*,video/*,.m4a,.mp3,.wav,.ogg,.webm,.aac,.flac,.mov,.mp4', hidden: true, onchange: (e) => { [...e.target.files].forEach(f => importAudio(f, getTarget())); e.target.value = ''; } });
  const can = canRecord();
  const cmds = P.settings.commands;
  const names = P.characters.map(c => c.name[0] + c.name.slice(1).toLowerCase());

  c.replaceChildren(h('div.rec', {},
    h('section.rec-main', {},
      liveAvailable() ? modeSeg : null,
      h('div.rec-stage', { class: rec ? 'live' : '' }, timer, meter.el, recBtn, h('div.rec-btns', {}, pauseBtn),
        h('p.rec-hint', {}, mode === 'live' ? (rec ? 'Dictée en cours… le texte apparaît ci-dessous.' : 'Touchez pour improviser. Marquez une courte pause après chaque prénom.') : can ? (rec ? 'Enregistrement… l\'audio est sauvé chaque seconde.' : 'Touchez pour improviser. Annoncez le prénom avant chaque réplique.') : 'Le micro n\'est pas accessible ici (il faut HTTPS ou localhost). Vous pouvez importer un fichier audio.'),
        liveBox),
      h('div.rec-opts', {},
        h('label.fld-l', {}, h('span', {}, 'Insérer dans'), target, heading),
        h('button.btn', { onclick: () => file.click() }, icon('upload', 16), h('span', {}, mode === 'live' ? 'Importer un fichier audio (transcrit par le PC)' : 'Importer un fichier audio')), file,
        h('button.btn', { onclick: () => pasteText(getTarget()) }, icon('file', 16), h('span', {}, 'Coller un texte (jeu « Qui parle ? »)'))),
      mode === 'live' ? liveCard() : engineCard()),
    h('section.rec-side', {},
      h('h3', {}, 'Prises'),
      takesList(),
      h('details.cheat', { open: !P.recordings?.length }, h('summary', {}, 'Comment dicter'),
        h('ul', {},
          h('li', {}, h('b', {}, names.length ? names.slice(0, 2).join('. ') + '.' : 'Lucas.'), ' — annonce le personnage, puis sa réplique.'),
          h('li', {}, h('b', {}, `${cap(cmds.action[0])}. … ${cap(cmds.actionEnd[0])}.`), ' — description d\'action.'),
          h('li', {}, h('b', {}, `${cap(cmds.scene[0])}. Intérieur cuisine, nuit.`), ' — nouvel en-tête.'),
          h('li', {}, h('b', {}, `${cap(cmds.paren[0])}. En colère.`), ' ou ', h('b', {}, 'Un temps.'), ' juste après le prénom — indication de jeu.'),
          h('li', {}, h('b', {}, `${cap(cmds.transition[0])}. Fondu au noir.`), ' — transition.'),
          h('li', {}, 'Les silences sont mesurés dans l\'audio et proposés, jamais imposés.'))),
      lexiconBox(),
      detectionSettings())));
}

// « Coller un texte » : jeu « Qui parle ? », puis insertion comme une prise
function pasteText(target) {
  openPaste({ getProject: () => P, change, onDone: async (els) => {
    if (!els.length) return;
    const t = prepareTarget(target);
    const { elements: added } = insertTake(P, els, t);
    change({ structural: true }); await save();
    toast(`Texte inséré : ${added.filter(e => e.type === 'character').length} répliques.`);
    readMode = false;
    if (curTab !== 'write') go(`#/p/${P.id}/write`); else renderTab();
    setTimeout(() => { if (added[0]) editor.focus(added[0].id, 0); }, 150);
  } });
}

// Lexique + corrections : le moyen gratuit le plus efficace d'améliorer la transcription
function lexiconBox() {
  const s = P.settings;
  return h('details.cheat', { open: !(s.lexicon || []).length }, h('summary', {}, 'Mots à bien reconnaître'),
    h('div.form', {},
      h('p.small.muted', {}, 'Argot, mots anglais, noms propres… Whisper les reconnaîtra beaucoup mieux s\'il les connaît à l\'avance. Les prénoms des personnages sont déjà inclus.'),
      h('label.fld-l', {}, h('span', {}, 'Mots (séparés par des virgules)'),
        h('textarea.inp', { rows: 2, placeholder: 'nails, meuf, relou, dinguerie, wesh', value: (s.lexicon || []).join(', '), onchange: (e) => { s.lexicon = e.target.value.split(',').map(x => x.trim()).filter(Boolean); change({}); } })),
      h('label.fld-l', {}, h('span', {}, 'Corrections automatiques (une par ligne)'),
        h('textarea.inp', { rows: 3, placeholder: 'DNA → nails', value: (s.replacements || []).map(r => `${r.from} → ${r.to}`).join('\n'), onchange: (e) => { s.replacements = parseReplacements(e.target.value); e.target.value = s.replacements.map(r => `${r.from} → ${r.to}`).join('\n'); change({}); } })),
      h('p.small.muted', {}, 'Les corrections s\'appliquent aux prochaines transcriptions. La transcription d\'origine reste conservée.')));
}
const cap = s => s ? s[0].toUpperCase() + s.slice(1) : s;

function engineCard() {
  const box = h('div.engine-card');
  const upd = (s) => {
    if (!box.isConnected && box.dataset.mounted) return off();
    box.dataset.mounted = 1;
    const q = (P?.recordings || []).filter(r => r.status === 'queued').length;
    box.className = 'engine-card ' + (s.online && s.ready ? 'on' : 'off');
    box.replaceChildren(h('i.led'), h('div', {},
      h('b', {}, s.online && s.ready ? 'Transcription disponible' : 'Transcription indisponible pour le moment'),
      h('p.small.muted', {}, s.online && s.ready ? `Moteur local faster-whisper sur votre PC (${prefs.get('model', '') || s.model}). L'audio ne quitte pas votre réseau.`
        : `${s.error || ''} Vous pouvez enregistrer quand même : les prises restent dans la file d'attente${q ? ` (${q})` : ''} et seront transcrites dès que le PC sera joignable.`)));
  };
  const off = engine.onEngine(upd);
  upd(engine.engineState);
  return box;
}

const STATUS = {
  recording: ['Enregistrement…', 'live'], queued: ['En attente du PC', 'warn'], transcribing: ['Transcription…', 'busy'],
  transcribed: ['Transcrite — prête à insérer', 'ok'], inserted: ['Insérée dans le scénario', 'done'], error: ['Erreur', 'err'],
};
function takesList() {
  const list = h('div.takes');
  const items = [...(P.recordings || [])].reverse();
  if (!items.length) list.append(h('p.muted.small', {}, 'Aucune prise pour l\'instant.'));
  for (const r of items) {
    const [label, kind] = STATUS[r.status] || [r.status, ''];
    const prog = r.status === 'transcribing' ? (r.position ? ` (file : ${r.position})` : r.progress ? ` ${Math.round(r.progress * 100)} %` : '') : '';
    const waitPrev = r.status === 'transcribed' && r.auto && (P.recordings || []).some(o => o.auto && o.createdAt < r.createdAt && o.status === 'transcribing');
    list.append(h('div.take', { 'data-id': r.id },
      h('div.take-l', {}, h('b', {}, r.name || `Prise — ${fmtDate(r.createdAt)}`), h('span.muted.small', {}, `${fmtTime(r.duration)}${r.recovered ? ' · récupérée après interruption' : ''}`),
        h('span.pill', { class: kind }, waitPrev ? 'Transcrite — attend la prise précédente' : label + prog), r.error ? h('span.small.err', {}, r.error) : null),
      h('div.take-a', {},
        h('button.icon-btn', { title: 'Écouter', 'aria-label': 'Écouter', onclick: (e) => playTake(r, e.currentTarget) }, icon('play', 18)),
        ['queued', 'error'].includes(r.status) ? h('button.btn.small', { onclick: () => transcribe(r, { auto: true }) }, 'Transcrire') : null,
        r.status === 'transcribed' ? h('button.btn.small.primary', { onclick: () => insertTranscript(r) }, 'Insérer et relire') : null,
        r.status === 'inserted' ? h('button.btn.small', { title: 'Réinsérer la transcription (copie)', onclick: () => insertTranscript(r) }, 'Réinsérer') : null,
        h('button.icon-btn', { title: 'Supprimer la prise', 'aria-label': 'Supprimer la prise', onclick: async () => {
          if (!(await confirmBox('Supprimer la prise ?', 'L\'audio original sera effacé de cet appareil. Le texte déjà inséré dans le scénario reste.', 'Supprimer', true))) return;
          P.recordings = P.recordings.filter(x => x.id !== r.id); await store.deleteAudio(r.id); change({ structural: true }); renderTab();
        } }, icon('trash', 18)))));
  }
  return list;
}
let player = null;
async function playTake(r, b) {
  if (player && player._rid === r.id && !player.paused) { player.pause(); return; }
  player?.pause();
  const a = await store.getAudio(r.id);
  if (!a) return toast('Audio absent de cet appareil.');
  player = new Audio(URL.createObjectURL(a.blob)); player._rid = r.id; player.play().catch(() => toast('Lecture impossible dans ce navigateur.'));
}

function detectionSettings() {
  const s = P.settings;
  const num = (k, label, step, unit) => h('label.fld-l.inline', {}, h('span', {}, label), h('input.inp', { type: 'number', step, value: s[k], onchange: (e) => { s[k] = +e.target.value; change({}); } }), h('span.muted', {}, unit));
  const list = (path, label) => {
    const [a, b] = path;
    const val = b ? s[a][b] : s[a];
    return h('label.fld-l', {}, h('span', {}, label), h('input.inp', { value: val.join(', '), onchange: (e) => { const v = e.target.value.split(',').map(x => x.trim().toLowerCase()).filter(Boolean); if (b) s[a][b] = v; else s[a] = v; change({}); } }));
  };
  return h('details.cheat', {}, h('summary', {}, 'Réglages de détection'),
    h('div.form', {},
      num('pauseShort', 'Silence proposé « (un temps) » dès', 0.1, 's'),
      num('pauseLong', 'Silence proposé « (long silence) » dès', 0.1, 's'),
      num('silenceDb', 'Seuil de silence', 1, 'dBFS'),
      num('splitGap', 'Pause pouvant signaler un prénom oublié', 0.1, 's'),
      list(['commands', 'action'], 'Commande « action »'),
      list(['commands', 'actionEnd'], 'Commande « fin d\'action »'),
      list(['commands', 'scene'], 'Commande « scène »'),
      list(['commands', 'paren'], 'Commande « indication »'),
      list(['commands', 'transition'], 'Commande « transition »'),
      list(['parens'], 'Indications de jeu rapides'),
      h('p.small.muted', {}, 'Séparez les variantes par des virgules. Les prénoms et leurs variantes se règlent dans « Personnages ».')));
}

async function startRecording(target, ui) {
  if (!canRecord()) return toast('Micro indisponible : ouvrez l\'appli en HTTPS (ou sur localhost).', { kind: 'err' });
  const r = { id: uid('r_'), createdAt: Date.now(), status: 'recording', target, auto: true };
  try {
    rec = new Recorder(r.id, {
      onTick: (t) => { ui.timer.textContent = fmtTime(t); },
      onLevel: (v, st) => ui.meter.push(v, st === 'paused'),
      onInterrupted: async (msg) => { toast(msg + ' La partie enregistrée est conservée.', { kind: 'warn', ms: 6000 }); await stopRecording(true); },
    });
    await rec.start();
  } catch (e) {
    rec = null;
    return toast(e.name === 'NotAllowedError' ? 'Accès au micro refusé. Autorisez-le dans les réglages du navigateur.' : 'Micro indisponible : ' + e.message, { kind: 'err', ms: 6000 });
  }
  r.target = prepareTarget(target);          // seulement une fois le micro ouvert
  P.recordings = [...(P.recordings || []), r];
  await save();
  ui.recBtn.classList.add('on'); ui.recBtn.setAttribute('aria-label', 'Arrêter l\'enregistrement');
  ui.pauseBtn.hidden = false;
  document.querySelector('.rec-stage')?.classList.add('live');
  document.querySelector('.rec-hint').textContent = 'Enregistrement… l\'audio est sauvé chaque seconde.';
  // Sur mobile, passer l'appli en arrière-plan peut couper le micro : on prévient.
  document.addEventListener('visibilitychange', onHiddenWhileRec);
}
function onHiddenWhileRec() {
  if (document.visibilityState === 'visible' && rec && rec.mr?.state === 'inactive') stopRecording(true);
}
async function stopRecording(interrupted = false) {
  if (!rec) return;
  const r0 = rec; rec = null;
  document.removeEventListener('visibilitychange', onHiddenWhileRec);
  const res = await r0.stop();
  const r = P.recordings.find(x => x.id === r0.recId);
  if (res?.transcript) {                                   // dictée du téléphone : transcription déjà faite
    if (res.blob?.size) await store.putAudio(r.id, res.blob);
    if (!res.transcript.words.length) { P.recordings = P.recordings.filter(x => x !== r); change({ structural: true }); renderTab(); return toast('Aucune parole reconnue par la dictée.', { kind: 'warn' }); }
    Object.assign(r, { status: 'transcribed', duration: res.duration, transcript: res.transcript, mime: res.blob?.type, noAudio: !res.blob?.size || undefined, auto: true });
    change({ structural: true }); await save();
    return flushInserts();
  }
  // moins de ~2 Ko : aucun son n'a été capté (micro coupé ou refusé) — inutile d'envoyer au PC
  if (!res || res.blob.size < 2000) { P.recordings = P.recordings.filter(x => x !== r); change({ structural: true }); renderTab(); return toast('Aucun son enregistré : vérifiez que le micro est autorisé et non coupé.', { kind: 'err', ms: 6000 }); }
  await store.putAudio(r.id, res.blob);
  Object.assign(r, { status: 'queued', duration: res.duration, mime: res.blob.type, recovered: interrupted || undefined });
  change({ structural: true });
  await save();
  if (curTab === 'record') renderTab();
  if (engine.engineState.online && engine.engineState.ready) transcribe(r, { auto: true });
  else toast('Prise enregistrée. Elle sera transcrite quand le PC sera disponible.', { ms: 5000 });
  flushInserts();
}

// --- Dictée du téléphone (moteur du navigateur) -------------------------------
class LiveSession {
  constructor(recId, ui) { this.recId = recId; this.ui = ui; this.live = true; this.state = 'idle'; }
  async start() {
    this.dict = new LiveDictation({
      onText: (t, interim) => { this.ui.liveBox.textContent = (t + (interim ? ' ' + interim : '')).trim() || '…'; this.ui.liveBox.scrollTop = 1e9; },
      onError: (err) => { toast(err === 'not-allowed' || err === 'service-not-allowed' ? 'Dictée refusée : autorisez la reconnaissance vocale et le micro pour ce site (Réglages > Safari).' : 'La dictée s\'est arrêtée : ' + err, { kind: 'err', ms: 7000 }); stopRecording(); },
    });
    this.dict.start();
    this.state = 'recording';
    this.t0 = performance.now();
    this.timer = setInterval(() => { this.ui.timer.textContent = fmtTime(this.time()); }, 250);
    // Audio original en parallèle (pour la réécoute) — facultatif : certains téléphones refusent micro + dictée en même temps.
    if (prefs.get('liveAudio', true) && canRecord()) {
      try { this.audio = new Recorder(this.recId, { onLevel: (v) => this.ui.meter.push(v) }); await this.audio.start(); }
      catch { this.audio = null; }
    }
    if (!this.audio) this.ui.meter.note('Forme d\'onde indisponible (audio original désactivé) — le texte ci-dessous confirme la captation.');
    try { this.lock = await navigator.wakeLock?.request('screen'); } catch { /* facultatif */ }
  }
  time() { return (performance.now() - this.t0) / 1000; }
  async stop() {
    this.state = 'stopped';
    clearInterval(this.timer);
    this.lock?.release().catch(() => {});
    const transcript = await this.dict.stop();
    const a = this.audio ? await this.audio.stop() : null;
    return { transcript, blob: a?.blob, duration: this.time() };
  }
}
async function startLive(target, ui) {
  const r = { id: uid('r_'), createdAt: Date.now(), status: 'recording', target, auto: true, engine: 'live', name: 'Dictée' };
  const s = new LiveSession(r.id, ui);
  try { await s.start(); }
  catch (e) { return toast('Dictée indisponible : ' + e.message, { kind: 'err', ms: 6000 }); }
  r.target = prepareTarget(target);
  rec = s;
  P.recordings = [...(P.recordings || []), r];
  await save();
  ui.recBtn.classList.add('on'); ui.recBtn.setAttribute('aria-label', 'Arrêter la dictée');
  ui.liveBox.hidden = false; ui.liveBox.textContent = '…';
  document.querySelector('.rec-stage')?.classList.add('live');
  document.querySelector('.rec-hint').textContent = 'Dictée en cours… le texte apparaît ci-dessous.';
  document.querySelectorAll('.mode-seg button').forEach(b => b.disabled = true);
}

function liveCard() {
  return h('div.engine-card.on', {}, h('i.led'), h('div', {},
    h('b', {}, 'Dictée du téléphone — sans le Mac'),
    h('p.small.muted', {}, 'Utilise le moteur de reconnaissance vocale de votre téléphone (sur iPhone, celui de la dictée d\'Apple). Fonctionne en 4G. Selon les réglages de l\'appareil, l\'audio peut être traité par Apple ou Google. Pas d\'import de fichiers dans ce mode ; silences et voix sont estimés plus grossièrement qu\'avec Whisper.'),
    h('label.check.small', {}, h('input', { type: 'checkbox', checked: prefs.get('liveAudio', true), onchange: (e) => prefs.set('liveAudio', e.target.checked) }), h('span', {}, 'Garder l\'audio original pour la réécoute (décochez si la dictée ne démarre pas)'))));
}

async function importAudio(f, target) {
  target = prepareTarget(target);
  const r = { id: uid('r_'), createdAt: Date.now(), status: 'queued', target, name: f.name, auto: true };
  await store.putAudio(r.id, f, f.name);
  r.duration = await blobDuration(f);
  r.mime = f.type;
  P.recordings = [...(P.recordings || []), r];
  change({ structural: true }); await save();
  if (curTab === 'record') renderTab();
  if (engine.engineState.online && engine.engineState.ready) transcribe(r, { auto: true });
  else toast(`« ${f.name} » ajouté à la file d'attente (PC hors ligne).`);
}

// --- Transcription (file d'attente) ---------------------------------------
const polling = new Set();
const sending = new Set();     // prises en cours d'envoi : jamais deux envois pour la même prise
async function transcribe(r, { auto = false } = {}) {
  if (sending.has(r.id) || r.status === 'transcribing') return;
  sending.add(r.id);
  try { await transcribeOnce(r, { auto }); } finally { sending.delete(r.id); }
}
async function transcribeOnce(r, { auto }) {
  const st = await engine.check();
  if (!st.online || !st.ready) { toast('PC indisponible : la prise reste en file d\'attente.', { kind: 'warn' }); return; }
  const a = await store.getAudio(r.id);
  if (!a) return toast('Audio introuvable sur cet appareil.');
  try {
    r.status = 'transcribing'; r.error = null; r.auto = auto || r.auto; change({}); refreshTakes();
    const job = await engine.submitJob(a.blob, { prompt: whisperPrompt(P), hotwords: whisperHotwords(P), model: prefs.get('model', '') || undefined, name: a.name || 'audio' + extFor(a.blob.type) });
    r.jobId = job.id; r.position = job.position; change({}); await save();
    poll(P.id, r.id);
  } catch (e) {
    r.status = e.status ? 'error' : 'queued'; r.error = e.status ? e.message : null;
    if (e.status === 401) r.error = 'Jeton refusé : refaites l\'appairage dans Réglages.';
    change({}); refreshTakes(); toast('Envoi impossible : ' + e.message, { kind: 'err' });
  }
}
async function poll(pid, rid) {
  const k = pid + rid; if (polling.has(k)) return; polling.add(k);
  try {
    for (;;) {
      await new Promise(r => setTimeout(r, 1500));
      const p = P?.id === pid ? P : await store.getProject(pid);
      const r = p?.recordings?.find(x => x.id === rid);
      if (!r || r.status !== 'transcribing') return;
      let j;
      try { j = await engine.jobStatus(r.jobId); }
      catch (e) {
        if (e.status === 404) { r.status = 'queued'; r.jobId = null; await persist(p); return; }   // serveur redémarré
        await new Promise(res => setTimeout(res, 5000)); continue;                                   // PC momentanément injoignable
      }
      r.progress = j.progress; r.position = j.position;
      if (j.status === 'done') {
        r.transcript = j.result; r.status = 'transcribed'; r.jobId = null;
        await persist(p);
        if (P?.id === pid && r.auto) { if (rec) toast('Prise précédente transcrite : elle sera insérée à la fin de l\'enregistrement.'); else await flushInserts(); }
        else toast(`Transcription prête : « ${p.title} ».`);
        return;
      }
      if (j.status === 'error') { r.status = 'error'; r.error = j.error; await persist(p); return; }
      if (P?.id === pid) refreshTakes();
    }
  } finally { polling.delete(k); }
}
async function persist(p) {
  if (P && p.id === P.id) { change({}); await save(); refreshTakes(); } else { await store.putProject(p); }
}
function refreshTakes() {
  const t = document.querySelector('.takes');
  if (t && P) t.replaceWith(takesList());
}
function resumeJobs() {
  for (const r of P.recordings || []) {
    if (r.status === 'transcribing' && r.jobId) poll(P.id, r.id);
    if (r.status === 'recording') r.status = 'queued';      // enregistrement coupé
  }
}
// Quand le PC redevient joignable : transcrire la file d'attente et envoyer les transferts en attente.
let queueRunning = false;
async function processQueue() {
  const s = engine.engineState;
  if (!s.online || !s.ready || queueRunning || rec) return;
  queueRunning = true;
  try {
    for (const p0 of await store.listProjects()) {
      const p = P?.id === p0.id ? P : p0;
      for (const r of p.recordings || []) {
        if (r.status !== 'queued') continue;
        if (P?.id === p.id) { await transcribe(r, {}); continue; }
        const a = await store.getAudio(r.id); if (!a) continue;
        try {
          const job = await engine.submitJob(a.blob, { prompt: whisperPrompt(p), hotwords: whisperHotwords(p), model: prefs.get('model', '') || undefined, name: a.name });
          r.status = 'transcribing'; r.jobId = job.id; await store.putProject(p); poll(p.id, r.id);
        } catch { /* on réessaiera */ }
      }
      if (p.syncPending && p.autoSync) await sendToPC(p, { quiet: true }).catch(() => {});
    }
  } finally { queueRunning = false; }
}

// « Nouvelle scène » : la scène est créée dès le début de la prise ; les prises suivantes s'y ajoutent.
function prepareTarget(t) {
  if (!t || t.where !== 'new') return t || { where: 'end' };
  const sc = el('scene', t.heading ? formatHeadingInput(t.heading) : '', t.heading ? {} : { flags: [{ kind: 'scene', level: 'info', msg: 'Nouvelle scène : ajoutez son en-tête (INT./EXT. — LIEU — JOUR/NUIT).' }] });
  P.elements.push(sc);
  change({ structural: true });
  prefs.set('target:' + P.id, sc.id);
  const sel = document.querySelector('.rec-opts select');
  if (sel) { const n = scenesOf(P).filter(s => s.id).length; sel.insertBefore(h('option', { value: sc.id }, `À la fin de la scène ${n} — ${sc.text || 'nouvelle scène'}`), sel.lastElementChild); sel.value = sc.id; sel.nextElementSibling.hidden = true; }
  return { where: sc.id };
}
const formatHeadingInput = (t) => /^(int[ée]rieur|ext[ée]rieur)\b/i.test(t.trim()) ? formatSceneHeadingSafe(t) : t.toUpperCase();

// Insère les prises transcrites DANS L'ORDRE où elles ont été enregistrées :
// une prise attend que les précédentes (encore en transcription) soient prêtes.
let flushing = false;
async function flushInserts() {
  if (rec || !P || flushing) return;
  flushing = true;
  try {
    const pending = (P.recordings || []).filter(r => r.auto && ['transcribing', 'transcribed'].includes(r.status)).sort((a, b) => a.createdAt - b.createdAt);
    const ready = [];
    for (const r of pending) { if (r.status !== 'transcribed') break; ready.push(r); }
    const waiting = pending.length - ready.length;
    for (const r of ready) await insertTranscript(r, { last: r === ready[ready.length - 1] });
    if (waiting && ready.length === 0 && pending[0]?.status === 'transcribing') refreshTakes();
  } finally { flushing = false; }
}

async function insertTranscript(r, { last = true } = {}) {
  if (!r.transcript) return;
  if (r.target?.where === 'new') {             // ancienne prise : on crée la scène une fois, partagée par les prises sœurs
    const t = r.target, nt = prepareTarget(t);
    for (const o of P.recordings) if (o.target === t || (o.target?.where === 'new' && o.target?.heading === t.heading)) o.target = nt;
    r.target = nt;
  }
  const a = await store.getAudio(r.id);
  let analysis = null;
  if (a && !r.transcript.live) { try { analysis = await analyzeBlob(a.blob, P.settings); } catch { toast('Analyse audio impossible dans ce navigateur : les silences sont estimés depuis la transcription.', { kind: 'warn', ms: 5000 }); } }
  const at0 = insertionPoint(P, r.target);
  const { elements, profiles } = transcriptToScript(P, r.transcript, analysis, { recId: r.id, prevSpeakers: lastSpeakers(P, at0) });
  if (!elements.length) { toast('Aucune parole reconnue dans cette prise.'); r.status = 'inserted'; r.auto = false; change({ structural: true }); return; }
  for (const [id, f0] of Object.entries(profiles || {})) { const c = P.characters.find(c => c.id === id); if (c) c.voice = { f0: c.voice?.f0 ? Math.round((c.voice.f0 + f0) / 2) : f0 }; }
  const { elements: added } = insertTake(P, elements, r.target);
  // La prise a dicté sa propre scène (« Scène. Intérieur… ») : les prises suivantes continuent dans cette scène.
  const lastScene = [...added].reverse().find(e => e.type === 'scene');
  if (lastScene && r.target?.where && r.target.where !== 'end') {
    const old = r.target.where;
    for (const o of P.recordings) if (o !== r && o.target?.where === old && o.status !== 'inserted') o.target = { where: lastScene.id };
    if (prefs.get('target:' + P.id) === old) prefs.set('target:' + P.id, lastScene.id);
  }
  r.status = 'inserted'; r.insertedAt = Date.now(); r.auto = false;
  change({ structural: true }); await save();
  if (!last) return;
  const n = reviewItems(P).length;
  toast(n ? `Prise insérée. ${n} passage${n > 1 ? 's' : ''} à vérifier.` : 'Prise insérée. Aucun passage ambigu.');
  readMode = false;
  if (curTab !== 'write') go(`#/p/${P.id}/write`); else renderTab();
  setTimeout(() => { if (added[0]) editor.focus(added[0].id, 0); if (n) review.open(added.find(e => reviewItems(P).includes(e))?.id, { intro: true }); }, 150);
}

// ---------------------------------------------------------------------------
// Onglet Personnages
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
          ch.voice?.f0 ? h('span.muted.small', { title: 'Hauteur de voix moyenne mesurée quand vous jouez ce rôle (simple indice).' }, `voix ≈ ${ch.voice.f0} Hz`) : null),
        h('div.swatches', { role: 'radiogroup', 'aria-label': `Couleur de ${ch.name}` },
          COLOR_PRESETS.map(col => h('button.swatch', { role: 'radio', 'aria-checked': String(ch.color.toLowerCase() === col), 'aria-label': col, title: col, style: { background: col }, class: ch.color.toLowerCase() === col ? 'on' : '', onclick: () => { ch.color = col; change({ structural: true }); renderTab(); } })),
          h('label.swatch.custom', { title: 'Autre couleur' }, h('input', { type: 'color', value: ch.color, 'aria-label': 'Autre couleur', onchange: (e) => { ch.color = e.target.value; change({ structural: true }); renderTab(); } }), '+'))),
      h('button.icon-btn', { title: 'Supprimer', 'aria-label': `Supprimer ${ch.name}`, onclick: async () => {
        if (counts[ch.id]) return toast(`${ch.name} a encore ${counts[ch.id]} réplique(s). Réattribuez-les d'abord.`);
        if (!(await confirmBox('Supprimer ce personnage ?', ch.name, 'Supprimer', true))) return;
        P.characters = P.characters.filter(x => x.id !== ch.id); change({ structural: true }); renderTab();
      } }, icon('trash', 18)));
    setCharColor(card, ch.color);
    list.append(card);
  }
  const add = h('form.addchar', { onsubmit: (e) => { e.preventDefault(); const i = e.target.querySelector('input'); const c = addCharacter(P, i.value, { provisional: P.nameKind === 'provisoire' }); if (c) { change({ structural: true }); renderTab(); } } },
    h('input.inp', { placeholder: 'Nouveau personnage', autocomplete: 'off', 'aria-label': 'Nouveau personnage' }), h('button.btn.primary', { type: 'submit' }, icon('plus', 16), h('span', {}, 'Ajouter')));
  c.replaceChildren(h('div.panel', {},
    h('h2', {}, 'Personnages'),
    h('fieldset.fld-l', {}, h('legend', {}, 'Les prénoms de ce projet sont…'),
      h('div.seg.small', {}, ['provisoire', 'définitif'].map(k => h('button', { class: P.nameKind === k ? 'on' : '', onclick: () => { P.nameKind = k; change({}); renderTab(); } }, k === 'provisoire' ? 'Provisoires' : 'Définitifs')))),
    h('label.check', {}, h('input', { type: 'checkbox', checked: prefs.get('colorNames', true), onchange: (e) => { prefs.set('colorNames', e.target.checked); applyNameColors(); } }), h('span', {}, 'Afficher les noms en couleur à l\'écran')),
    h('p.muted.small', {}, 'Chaque personnage a un identifiant indépendant de son nom : renommer met à jour tout le scénario, et l\'ancien prénom reste reconnu à l\'oral.'),
    list, add));
}

// ---------------------------------------------------------------------------
// Onglet Scènes
function renderScenes(c) {
  const sc = scenesOf(P);
  const list = h('div.scenes');
  sc.forEach((s, i) => {
    const els = P.elements.slice(s.start, s.end + 1);
    const who = [...new Set(els.filter(e => e.type === 'character' && e.charId).map(e => displayText(P, e)))];
    const headEl = s.id ? P.elements.find(e => e.id === s.id) : null;
    list.append(h('div.scene-card', {},
      h('div.sc-top', {},
        h('span.sc-n', {}, s.id ? String(sc.filter(x => x.id).indexOf(s) + 1) : '·'),
        headEl ? h('input.inp.sc-h', { value: headEl.text, placeholder: 'INT. LIEU — JOUR', 'aria-label': 'En-tête de scène', onchange: (e) => { headEl.text = e.target.value.toUpperCase(); change({ structural: true }); renderTab(); } }) : h('span.muted', {}, '(texte avant la première scène)'),
        h('div.sc-acts', {},
          h('button.icon-btn', { disabled: i === 0, 'aria-label': 'Monter', title: 'Monter', onclick: () => { moveScene(P, i, i - 1); change({ structural: true }); renderTab(); } }, icon('up', 18)),
          h('button.icon-btn', { disabled: i === sc.length - 1, 'aria-label': 'Descendre', title: 'Descendre', onclick: () => { moveScene(P, i, i + 1); change({ structural: true }); renderTab(); } }, icon('down', 18)),
          h('button.icon-btn', { 'aria-label': 'Écrire cette scène', title: 'Écrire', onclick: () => { go(`#/p/${P.id}/write`); setTimeout(() => s.id && editor.focus(s.id), 120); } }, icon('pen', 18)),
          h('button.icon-btn', { 'aria-label': 'Supprimer la scène', title: 'Supprimer la scène', onclick: async () => {
            if (!(await confirmBox('Supprimer cette scène ?', `${s.heading} et ses ${els.length - 1} élément(s). (Annulable avec ⌘Z.)`, 'Supprimer', true))) return;
            P.elements.splice(s.start, s.end - s.start + 1); change({ structural: true }); renderTab();
          } }, icon('trash', 18)))),
      h('p.muted.small', {}, `≈ ${fmtDuration(estimateDuration(P, els))} · ${who.join(', ') || 'aucun dialogue'}`),
      s.id ? h('label.fld-l', {}, h('span.small.muted', {}, 'Notes de réalisation (jeu, lumière, mise en scène — hors scénario)'),
        h('textarea.inp', { rows: 2, value: P.sceneNotes[s.id] || '', oninput: (e) => { P.sceneNotes[s.id] = e.target.value; change({}); } })) : null));
  });
  c.replaceChildren(h('div.panel', {},
    h('div.panel-head', {}, h('h2', {}, 'Scènes'), h('span.muted', {}, `Durée totale indicative ≈ ${fmtDuration(estimateDuration(P))}`)),
    list,
    h('button.btn', { onclick: () => { P.elements.push(el('scene', '')); change({ structural: true }); renderTab(); } }, icon('plus', 16), h('span', {}, 'Ajouter une scène')),
    h('label.fld-l', {}, h('h3', {}, 'Notes générales de réalisation'), h('p.small.muted', {}, 'Séparées du scénario destiné aux acteurs. Exclues du PDF sauf si vous cochez l\'option.'),
      h('textarea.inp', { rows: 4, value: P.notes || '', oninput: (e) => { P.notes = e.target.value; change({}); } }))));
}

// ---------------------------------------------------------------------------
// Onglet Export
async function fonts() {
  if (fontsB64) return fontsB64;
  const b64 = async (u) => { const b = new Uint8Array(await (await fetch(u)).arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s); };
  fontsB64 = { regular: await b64('fonts/CourierPrime-Regular.ttf'), bold: await b64('fonts/CourierPrime-Bold.ttf') };
  return fontsB64;
}
async function makePDF(opts) {
  if (!window.jspdf) await new Promise((res, rej) => document.head.append(h('script', { src: 'vendor/jspdf.umd.min.js', onload: res, onerror: () => rej(new Error('jsPDF introuvable')) })));
  const { buildPDF } = await import('./pdf.js');
  return buildPDF(window.jspdf.jsPDF, await fonts(), P, opts);
}

function renderExport(c) {
  const sc = scenesOf(P).filter(s => s.id);
  const o = { paper: P.settings.paperSize || 'A4', titlePage: true, sceneId: '', includeNotes: false, sceneNumbers: false, colorNames: false };
  const opt = (k, label, input) => h('label.fld-l', {}, h('span', {}, label), input);
  const chk = (k, label) => h('label.check', {}, h('input', { type: 'checkbox', checked: o[k], onchange: (e) => { o[k] = e.target.checked; upd(); } }), h('span', {}, label));
  const info = h('p.muted.small');
  const upd = () => {
    const els = o.sceneId ? P.elements.slice(...(s => [s.start, s.end + 1])(scenesOf(P).find(s => s.id === o.sceneId))) : P.elements;
    const n = paginate(P, { elements: els, paper: o.paper }).pages.length + (o.titlePage ? 1 : 0);
    const pend = reviewItems(P).length;
    info.replaceChildren(`${n} page${n > 1 ? 's' : ''} · Courier Prime 12 pt · marges standard du scénario`, pend ? h('span.warn', {}, ` · ${pend} passage(s) non vérifié(s) : les suggestions non validées sont exclues.`) : '');
  };
  const name = () => `${slug(P.title)}${o.sceneId ? '-scene-' + (sc.findIndex(s => s.id === o.sceneId) + 1) : ''}${o.colorNames ? '-couleur' : ''}.pdf`;
  const getBlob = async () => (await makePDF({ ...o, sceneId: o.sceneId || null })).output('blob');
  const canShare = !!navigator.canShare;
  c.replaceChildren(h('div.panel.export', {},
    h('h2', {}, 'Export PDF'),
    h('div.grid2', {},
      h('div.form', {},
        opt('paper', 'Format', h('div.seg.small', {}, ['A4', 'Letter'].map(x => h('button', { class: o.paper === x ? 'on' : '', onclick: (e) => { o.paper = x; P.settings.paperSize = x; change({}); e.currentTarget.parentElement.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === e.currentTarget)); upd(); } }, x === 'A4' ? 'A4' : 'US Letter')))),
        opt('sceneId', 'Contenu', h('select.inp', { onchange: (e) => { o.sceneId = e.target.value; upd(); } }, h('option', { value: '' }, 'Scénario intégral'), sc.map((s, i) => h('option', { value: s.id }, `Scène ${i + 1} — ${s.heading}`)))),
        chk('titlePage', 'Page de titre'),
        h('div.titlefields', {},
          h('input.inp', { value: P.author || '', placeholder: 'Auteur', 'aria-label': 'Auteur', onchange: (e) => { P.author = e.target.value; change({}); } }),
          h('textarea.inp', { rows: 2, value: P.contact || '', placeholder: 'Contact (facultatif, en bas de la page de titre)', 'aria-label': 'Contact', onchange: (e) => { P.contact = e.target.value; change({}); } })),
        chk('colorNames', 'Noms des personnages en couleur (sinon : version classique noir et blanc)'),
        h('p.small.muted.colornote', {}, 'Les couleurs trop claires pour le papier blanc (ex. blanc) sont automatiquement assombries pour rester lisibles.'),
        chk('sceneNumbers', 'Numéros de scène'),
        chk('includeNotes', 'Ajouter mes notes de réalisation (section séparée, en fin de document)'),
        info,
        h('div.row-btns', {},
          h('button.btn.primary', { onclick: async () => { try { download(await getBlob(), name()); } catch (e) { toast('PDF impossible : ' + e.message, { kind: 'err' }); } } }, icon('download', 16), h('span', {}, 'Télécharger le PDF')),
          h('button.btn', { onclick: async () => { const w = window.open('', '_blank'); const u = URL.createObjectURL(await getBlob()); if (w) w.location = u; else location.href = u; } }, 'Aperçu'),
          canShare ? h('button.btn', { onclick: async () => {
            const f = new File([await getBlob()], name(), { type: 'application/pdf' });
            if (navigator.canShare({ files: [f] })) navigator.share({ files: [f], title: P.title }).catch(() => {}); else download(f, name());
          } }, icon('share', 16), h('span', {}, 'Envoyer aux acteurs')) : null)),
      h('div.form', {},
        h('h3', {}, 'Autres formats'),
        h('button.btn', { onclick: () => download(new Blob([toFountain(P)], { type: 'text/plain;charset=utf-8' }), slug(P.title) + '.fountain') }, icon('download', 16), h('span', {}, 'Fountain (.fountain)')),
        h('button.btn', { onclick: backup }, icon('download', 16), h('span', {}, 'Sauvegarde complète avec audio (.svproj)')),
        h('h3', {}, 'Téléphone ↔ PC'),
        syncBox()))));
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

function syncBox() {
  const box = h('div.sync');
  const remote = h('div.remote');
  const st = engine.engineState;
  box.append(
    h('p.small.muted', {}, st.online ? 'Le PC est joignable. Le transfert passe uniquement par votre réseau, protégé par le jeton d\'appairage.' : 'Le PC est hors ligne. « Envoyer » mettra le transfert en file d\'attente : il partira dès que le PC sera joignable (appli ouverte).'),
    h('div.row-btns', {},
      h('button.btn', { onclick: () => sendToPC(P) }, icon('pc', 16), h('span', {}, P.syncPending ? 'Envoyer au PC (en attente)' : 'Envoyer ce projet au PC')),
      h('button.btn', { disabled: !st.online, onclick: async () => {
        try {
          const { projects } = await engine.remoteProjects();
          remote.replaceChildren(...(projects.length ? projects.map(rp => h('div.take', {}, h('div.take-l', {}, h('b', {}, rp.title), h('span.muted.small', {}, `${fmtDate(rp.updatedAt)} · ${rp.recordings} prise(s)`)), h('button.btn.small', { onclick: () => pullFromPC(rp.id) }, 'Récupérer'))) : [h('p.muted.small', {}, 'Aucun projet sur le PC.')]));
        } catch (e) { toast(e.message, { kind: 'err' }); }
      } }, h('span', {}, 'Projets sur le PC…'))),
    remote);
  return box;
}

async function sendToPC(p, { quiet = false } = {}) {
  const st = await engine.check();
  if (!st.online) { p.syncPending = true; p.autoSync = true; if (p === P) change({}); else await store.putProject(p); if (!quiet) toast('PC hors ligne : transfert mis en file d\'attente.', { kind: 'warn' }); return; }
  const doPush = async (force) => {
    await engine.pushProject(p, force);
    for (const r of p.recordings || []) {
      if (r.syncedAudio) continue;
      const a = await store.getAudio(r.id); if (!a) continue;
      await engine.pushAudio(r.id, a.blob); r.syncedAudio = true;
    }
    p.syncPending = false; p.autoSync = false; p.syncedAt = Date.now();
    await engine.pushProject(p, true);
    if (p === P) { save(); renderTab(); } else await store.putProject(p);
    if (!quiet) toast('Projet envoyé au PC.');
  };
  try { await doPush(false); }
  catch (e) {
    if (e.status === 409 && !quiet && await confirmBox('Version plus récente sur le PC', 'Le PC a une version plus récente de ce projet. L\'écraser ? (Le PC garde une copie de l\'ancienne version.)', 'Écraser', true)) await doPush(true).catch(err => toast(err.message, { kind: 'err' }));
    else if (!quiet) toast('Envoi impossible : ' + e.message, { kind: 'err' });
  }
}

async function pullFromPC(id) {
  try {
    const rp = await engine.remoteProject(id);
    const local = await store.getProject(id);
    if (local && local.updatedAt > rp.updatedAt && !(await confirmBox('Version locale plus récente', `La version de cet appareil est plus récente (${fmtDate(local.updatedAt)}). La remplacer par celle du PC ?`, 'Remplacer', true))) return;
    for (const r of rp.recordings || []) {
      if (await store.getAudio(r.id)) continue;
      try { await store.putAudio(r.id, await engine.remoteAudio(r.id)); } catch { /* audio non transféré */ }
    }
    await store.putProject(rp);
    if (P?.id === id) P = null;
    toast(`« ${rp.title} » récupéré depuis le PC.`);
    go(`#/p/${id}/write`);
  } catch (e) { toast('Récupération impossible : ' + e.message, { kind: 'err' }); }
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
  await engine.initPairing();
  engine.startWatching();
  engine.onEngine(() => { processQueue(); flushIdeas(); });
  // Enregistrements interrompus (appli fermée, appel, crash) : on récupère l'audio déjà sauvé.
  try {
    const orphans = await recoverOrphans();
    if (orphans.length) {
      const projects = await store.listProjects();
      for (const o of orphans) {
        const p = projects.find(p => (p.recordings || []).some(r => r.id === o.recId));
        if (!p) continue;
        const r = p.recordings.find(r => r.id === o.recId);
        await store.putAudio(r.id, o.blob);
        Object.assign(r, { status: 'queued', duration: await blobDuration(o.blob) ?? o.duration, recovered: true, auto: false });
        await store.putProject(p);
        toast(`Enregistrement interrompu récupéré dans « ${p.title} ».`, { ms: 6000 });
      }
    }
  } catch { /* rien à récupérer */ }
  addEventListener('beforeunload', (e) => { if (rec) { e.preventDefault(); e.returnValue = ''; } });
  addEventListener('resize', () => editor?.autosizeAll());
  route();
}
boot();
