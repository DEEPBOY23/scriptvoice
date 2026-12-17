// Petits utilitaires d'interface (sans framework).
import { readableOn } from './model.js';
// Couleur d'un personnage : version lisible sur papier clair et sur papier sombre.
// color2 (facultatif) : nom du personnage en dégradé de color à color2
export function setCharColor(node, color, color2 = null) {
  if (!node || !color) return;
  node.style.setProperty('--cc', color);
  node.style.setProperty('--cc-on-light', readableOn(color, '#ffffff'));
  node.style.setProperty('--cc-on-dark', readableOn(color, '#1a1a1d'));
  node.classList.toggle('cg', !!color2);
  if (color2) {
    node.style.setProperty('--cc2', color2);
    node.style.setProperty('--cc-grad-l', `linear-gradient(90deg, ${readableOn(color, '#ffffff')}, ${readableOn(color2, '#ffffff')})`);
    node.style.setProperty('--cc-grad-d', `linear-gradient(90deg, ${readableOn(color, '#1a1a1d')}, ${readableOn(color2, '#1a1a1d')})`);
  }
}
export function h(tag, attrs = {}, ...kids) {
  const [name, ...cls] = tag.split('.');
  const e = document.createElement(name || 'div');
  if (cls.length) e.className = cls.join(' ');
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className += (e.className ? ' ' : '') + v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
    else if (k === 'html') e.innerHTML = v;
    else if (k === 'value') e.value = v;          // <textarea> ignore l'attribut value : on passe par la propriété
    else if (k in e && typeof v !== 'string') e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat(Infinity)) if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(String(k)));
  return e;
}

const ICONS = {
  back: '<path d="M15 18l-6-6 6-6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
  undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 010 10h-3"/>',
  redo: '<path d="M15 14l5-5-5-5"/><path d="M20 9H9a5 5 0 000 10h3"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0014 0M12 18v3"/>',
  pen: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0113 0"/><path d="M16 4.5a3.5 3.5 0 010 7M18 14.5a6.5 6.5 0 013.5 5.5"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>',
  file: '<path d="M14 3H6a2 2 0 00-2 2v14a2 2 0 002 2h12a2 2 0 002-2V9z"/><path d="M14 3v6h6M9 14h6M9 17h4"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 01-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 010-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 014 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 010 4h-.1a1.7 1.7 0 00-1.5 1z"/>',
  moon: '<path d="M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  auto: '<circle cx="12" cy="12" r="9"/><path d="M12 3v18" /><path d="M12 3a9 9 0 010 18z" fill="currentColor"/>',
  play: '<path d="M7 4l13 8-13 8z"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  check: '<path d="M4 12l5 5L20 6"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  flag: '<path d="M5 21V4h11l-2 4 2 4H5"/>',
  up: '<path d="M6 15l6-6 6 6"/>',
  down: '<path d="M6 9l6 6 6-6"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  upload: '<path d="M12 16V4M7 9l5-5 5 5M5 20h14"/>',
  download: '<path d="M12 4v12M7 11l5 5 5-5M5 20h14"/>',
  share: '<path d="M12 3v12M8 7l4-4 4 4"/><path d="M5 12v7a2 2 0 002 2h10a2 2 0 002-2v-7"/>',
  pc: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  book: '<path d="M4 4h6a2 2 0 012 2v14a2 2 0 00-2-2H4zM20 4h-6a2 2 0 00-2 2v14a2 2 0 012-2h6z"/>',
  scissors: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4L8.1 15.9M14.5 14.5L20 20M8.1 8.1L12 12"/>',
  merge: '<path d="M6 3v6a6 6 0 006 6h6M15 12l3 3-3 3"/>',
  idea: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 00-3.6 10.8c.6.5 1 1.2 1 2V16h5.2v-.2c0-.8.4-1.5 1-2A6 6 0 0012 3z"/>',
  pin: '<path d="M9 3.5h6l-1 6 3.5 3.5v1.5h-11V13L10 9.5z"/><path d="M12 14.5V21"/>',
  video: '<rect x="3" y="6.5" width="12.5" height="11" rx="2"/><path d="M15.5 10.5l5-3v9l-5-3z"/>',
  hash: '<path d="M5 9h14M5 15h14M10.5 4l-2 16M15.5 4l-2 16"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3a1 1 0 011 1v10a1 1 0 01-1 1H4a1 1 0 01-1-1V9a1 1 0 011-1z"/><circle cx="12" cy="13.5" r="3.5"/>',
  sync: '<path d="M20 11a8 8 0 00-14.3-4.9L4 8"/><path d="M4 3v5h5"/><path d="M4 13a8 8 0 0014.3 4.9L20 16"/><path d="M20 21v-5h-5"/>',
  spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>',
  grip: '<circle cx="9" cy="6" r="1.4"/><circle cx="15" cy="6" r="1.4"/><circle cx="9" cy="12" r="1.4"/><circle cx="15" cy="12" r="1.4"/><circle cx="9" cy="18" r="1.4"/><circle cx="15" cy="18" r="1.4"/>',
  folder: '<path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 00-2-2H6a2 2 0 00-2 2v8a2 2 0 002 2h2"/>',
  dots: '<circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/>',
};
export function icon(name, size = 20) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', size); s.setAttribute('height', size);
  s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '1.8');
  s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round'); s.setAttribute('aria-hidden', 'true');
  s.innerHTML = ICONS[name] || '';
  return s;
}

export function btn(label, onclick, { icon: ic, cls = '', title, disabled } = {}) {
  return h('button.btn', { class: cls, onclick, title: title || (ic && !label ? undefined : undefined), 'aria-label': title || label || ic, disabled }, ic ? icon(ic, 18) : null, label ? h('span', {}, label) : null);
}

let toastT;
export function toast(msg, { kind = '', ms = 3200, action = null } = {}) {
  let t = document.querySelector('.toast');
  if (!t) { t = h('div.toast', { role: 'status', 'aria-live': 'polite' }); document.body.append(t); }
  t.textContent = msg; t.className = 'toast show ' + kind;
  if (action) { ms = Math.max(ms, 6000); t.append(h('button.toast-act', { onclick: () => { t.classList.remove('show'); action.run(); } }, action.label)); }
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), ms);
  return t;
}

// Boîte de dialogue modale (<dialog>) — retourne une promesse.
export function modal(title, body, actions = [{ label: 'OK', value: true, primary: true }], { wide = false } = {}) {
  return new Promise(res => {
    const d = h('dialog.modal', { class: wide ? 'wide' : '' });
    const close = (v) => { d.close(); d.remove(); res(v); };
    d.append(
      h('form.modal-inner', { method: 'dialog', onsubmit: (e) => { e.preventDefault(); const a = actions.find(a => a.primary); close(a?.collect ? a.collect(d) : a?.value); } },
        h('h2', {}, title),
        h('div.modal-body', {}, body),
        h('div.modal-actions', {}, actions.map(a => h('button.btn', { type: a.primary ? 'submit' : 'button', class: (a.primary ? 'primary ' : '') + (a.danger ? 'danger' : ''), onclick: a.primary ? null : () => close(a.collect ? a.collect(d) : a.value) }, a.label)))));
    d.addEventListener('cancel', (e) => { e.preventDefault(); close(null); });
    // Sur téléphone : la fenêtre se limite à la partie visible au-dessus du clavier,
    // et le champ touché défile pour rester visible.
    const vv = window.visualViewport;
    const fit = () => { if (vv) document.documentElement.style.setProperty('--vvh', vv.height + 'px'); };
    fit(); vv?.addEventListener('resize', fit);
    d.addEventListener('focusin', (e) => setTimeout(() => e.target.scrollIntoView?.({ block: 'center', behavior: 'smooth' }), 350));
    d.addEventListener('close', () => vv?.removeEventListener('resize', fit));
    document.body.append(d);
    d.showModal();
    // Sur téléphone, pas de focus automatique : le clavier masquerait le formulaire et ses boutons.
    if (matchMedia('(pointer: fine)').matches) d.querySelector('input,textarea,select')?.focus();
  });
}
export const confirmBox = (title, text, okLabel = 'Confirmer', danger = false) =>
  modal(title, h('p', {}, text), [{ label: 'Annuler', value: false }, { label: okLabel, value: true, primary: true, danger }]);

export function fmtTime(sec) {
  if (sec == null || isNaN(sec)) return '–';
  sec = Math.max(0, sec);
  const m = Math.floor(sec / 60), s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}
export function fmtDate(ts) {
  const d = new Date(ts), now = new Date();
  const same = d.toDateString() === now.toDateString();
  return same ? `aujourd'hui ${d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}` : d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
}
export function download(blob, name) {
  const a = h('a', { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
export const slug = s => (s || 'scenario').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'scenario';

// Le doigt qui se lève après un appui long ne doit rien toucher (ni fermer le menu qui vient de s'ouvrir).
function swallowClick() {
  const stop = (e) => { e.preventDefault(); e.stopPropagation(); };
  document.addEventListener('click', stop, { capture: true, once: true });
  setTimeout(() => document.removeEventListener('click', stop, { capture: true }), 900);
}
// Appui long (doigt immobile ~½ s) ou clic droit sur ordinateur. skip(e) -> true pour laisser le geste normal.
export function onLongPress(el, fn, { ms = 480, skip = () => false } = {}) {
  let t = 0, x0 = 0, y0 = 0, fired = false, downSkip = null, downAt = 0;
  const cancel = () => clearTimeout(t);
  el.addEventListener('pointerdown', (e) => {
    downSkip = skip(e); downAt = Date.now();      // décidé avant que le doigt / le clic ne place le curseur
    if (e.button > 0 || downSkip) return;
    fired = false; x0 = e.clientX; y0 = e.clientY; cancel();
    t = setTimeout(() => { fired = true; swallowClick(); navigator.vibrate?.(12); window.getSelection?.()?.removeAllRanges(); fn(e); }, ms);
  });
  el.addEventListener('pointermove', (e) => { if (Math.hypot(e.clientX - x0, e.clientY - y0) > 10) cancel(); });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(k => el.addEventListener(k, cancel));
  el.addEventListener('click', (e) => { if (fired) { e.preventDefault(); e.stopPropagation(); fired = false; } }, true);
  el.addEventListener('contextmenu', (e) => {
    if (Date.now() - downAt < 2000 ? downSkip : skip(e)) return;
    e.preventDefault(); cancel(); if (!fired) { fired = e.pointerType !== 'mouse' && e.button === 0; fn(e); }
  });
}

// Menu en liste (feuille d'actions). items : [{ label, icon, danger, run }]. Renvoie quand on a choisi ou fermé.
export function actionSheet(title, sub, items) {
  return new Promise(res => {
    const d = h('dialog.modal.sheet-menu');
    const close = (v) => { d.close(); d.remove(); res(v); };
    d.addEventListener('cancel', (e) => { e.preventDefault(); close(null); });
    const t0 = Date.now();
    d.addEventListener('click', (e) => { if (e.target === d && Date.now() - t0 > 700) close(null); });
    d.append(h('div.sm-in', { tabindex: -1 },
      h('div.sm-head', {}, h('b', {}, title), sub ? h('p.small.muted', {}, sub) : null),
      h('div.sm-list', {}, items.filter(Boolean).map(it => h('button.sm-item', { type: 'button', class: it.danger ? 'danger' : '', onclick: () => { close(it.label); it.run(); } }, it.icon ? icon(it.icon, 18) : null, h('span', {}, it.label)))),
      h('button.btn.sm-cancel', { type: 'button', onclick: () => close(null) }, 'Annuler')));
    document.body.append(d);
    d.showModal();
    d.querySelector('.sm-in').focus();
  });
}
