// Brouillons : des idées de scripts notées vite, sur l'accueil.
// Chacun : n°, titre, texte, date, priorité (🔴 au plus vite / 🟠 bientôt / 🟢 pas pressé), épinglé.
// « Convertir » crée un script et ouvre l'outil Coller avec le texte ; le brouillon passe en ✅ Converti.
// Gardés sur l'appareil (store kv 'drafts') et envoyés avec la synchro.
import { h, icon, toast, modal, fmtDate, onLongPress, actionSheet } from './ui.js';
import { store } from './store.js';
import { uid } from './model.js';

export const PRIOS = [
  ['urgent', '🔴', 'Au plus vite'],
  ['soon', '🟠', 'Bientôt'],
  ['later', '🟢', 'Pas pressé'],
];
const prioRank = (d) => d.converted ? 9 : ({ urgent: 0, soon: 1, later: 2 }[d.prio] ?? 3);

export const loadDrafts = () => store.getKV('drafts', []);
export const saveDrafts = (l) => store.setKV('drafts', l);

// tri : épinglés > priorité > date (les convertis à la fin)
export function sortDrafts(l) {
  return [...l].sort((a, b) => (!!b.pinned - !!a.pinned) || (prioRank(a) - prioRank(b)) || (b.updatedAt - a.updatedAt));
}

// synchro : on garde, pour chaque brouillon, la version la plus récente
export async function mergeDrafts(incoming = []) {
  if (!incoming?.length) return 0;
  const mine = await loadDrafts();
  let n = 0;
  for (const d of incoming) {
    const i = mine.findIndex(x => x.id === d.id);
    if (i < 0) { mine.push(d); n++; } else if ((d.updatedAt || 0) > (mine[i].updatedAt || 0)) { mine[i] = d; n++; }
  }
  if (n) await saveDrafts(mine);
  return n;
}

const preview = (t) => { t = String(t || '').replace(/\s+/g, ' ').trim(); return t.length > 90 ? t.slice(0, 88) + '…' : t; };

// La section « Brouillons » de l'accueil
export async function draftsSection({ onConvert, onOpenScript, refresh, query = '' }) {
  const all = await loadDrafts();
  const q = query.trim().toLowerCase();
  const list = sortDrafts(all).filter(d => !q || (d.title + ' ' + d.text).toLowerCase().includes(q));
  const open = list.filter(d => !d.converted), done = list.filter(d => d.converted);
  const save = async (d) => { const l = await loadDrafts(); const i = l.findIndex(x => x.id === d.id); if (i >= 0) l[i] = d; else l.push(d); await saveDrafts(l); };
  const remove = async (d) => { await saveDrafts((await loadDrafts()).filter(x => x.id !== d.id)); };

  const menu = (d) => actionSheet(`Brouillon n° ${d.no}`, d.title || preview(d.text) || 'Sans titre', [
    { label: d.pinned ? 'Désépingler' : 'Épingler en haut', icon: 'pin', run: async () => { if (d.pinned) delete d.pinned; else d.pinned = true; await save(d); refresh(); } },
    ...(!d.converted ? PRIOS.map(([k, e, l]) => ({ label: `${e} ${l}${d.prio === k ? ' ✓' : ''}`, run: async () => { d.prio = d.prio === k ? null : k; d.updatedAt = Date.now(); await save(d); refresh(); } })) : []),
    !d.converted ? { label: 'Convertir en script', icon: 'file', run: () => convert(d) } : { label: 'Ouvrir le script', icon: 'file', run: () => onOpenScript(d.converted) },
    { label: 'Supprimer', icon: 'trash', danger: true, run: async () => {
      await remove(d); refresh();
      toast(`Brouillon n° ${d.no} supprimé.`, { action: { label: 'Annuler', run: async () => { await save(d); refresh(); } } });
    } },
  ].filter(Boolean));

  async function convert(d) {
    if (!(d.text || '').trim()) return toast('Ce brouillon est vide : écrivez d\'abord le texte.');
    const pid = await onConvert(d);
    if (!pid) return;
    d.converted = pid; d.convertedAt = Date.now(); d.updatedAt = Date.now(); delete d.pinned;
    await save(d);
  }

  const row = (d) => {
    const prio = PRIOS.find(p => p[0] === d.prio);
    const r = h('button.draft', { type: 'button', class: (d.converted ? 'done ' : '') + (d.pinned ? 'pinned' : ''), onclick: () => d.converted ? onOpenScript(d.converted) : edit(d) },
      h('span.draft-no', {}, String(d.no)),
      h('span.draft-main', {},
        h('span.draft-title', {}, d.title || preview(d.text) || 'Sans titre'),
        d.title && d.text ? h('span.draft-prev', {}, preview(d.text)) : null,
        h('span.draft-meta', {}, d.converted ? `✅ Converti · ${fmtDate(d.convertedAt)}` : fmtDate(d.updatedAt))),
      d.pinned ? h('span.draft-pin', { 'aria-label': 'Épinglé' }, icon('pin', 13)) : null,
      !d.converted && prio ? h('span.draft-prio', { title: prio[2], 'aria-label': prio[2] }, prio[1]) : null,
      h('span.draft-more', { role: 'button', tabindex: 0, 'aria-label': 'Plus d\'actions', onclick: (ev) => { ev.stopPropagation(); menu(d); } }, icon('dots', 16)));
    onLongPress(r, () => menu(d));
    return r;
  };

  // éditer un brouillon : titre, texte, priorité ; enregistré à chaque frappe
  async function edit(d) {
    const fresh = !d;
    if (fresh) {
      const l = await loadDrafts();
      d = { id: uid('d_'), no: Math.max(0, ...l.map(x => x.no || 0)) + 1, title: '', text: '', prio: null, createdAt: Date.now(), updatedAt: Date.now() };
    }
    let timer = null, saved = !fresh;
    const keep = () => { clearTimeout(timer); timer = setTimeout(async () => { if (!saved && !d.title.trim() && !d.text.trim()) return; d.updatedAt = Date.now(); await save(d); saved = true; }, 400); };
    const title = h('input.inp.draft-t', { value: d.title, placeholder: 'Titre (facultatif)', autocomplete: 'off', 'aria-label': 'Titre du brouillon', oninput: (e) => { d.title = e.target.value; keep(); } });
    const text = h('textarea.inp.draft-x', { rows: 10, value: d.text, placeholder: 'Notez votre idée, une scène, des répliques en vrac…', 'aria-label': 'Texte du brouillon', oninput: (e) => { d.text = e.target.value; keep(); } });
    const chips = h('div.draft-chips', {}, PRIOS.map(([k, e, l]) => {
      const b = h('button.chip', { type: 'button', class: d.prio === k ? 'on' : '', onclick: () => { d.prio = d.prio === k ? null : k; chips.querySelectorAll('.chip').forEach(x => x.classList.toggle('on', x === b && d.prio === k)); keep(); } }, `${e} ${l}`);
      return b;
    }));
    const r = await modal(`Brouillon n° ${d.no}`, h('div.form.draft-edit', {}, title, text, h('div', {}, h('p.small.muted', {}, 'Priorité'), chips),
      h('p.small.muted', {}, 'Enregistré tout seul. « Convertir » crée un script et ouvre l\'outil Coller pour reconnaître qui parle.')),
    [{ label: 'Fermer', value: 'close' }, { label: 'Convertir en script', value: 'convert', primary: true }], { wide: true });
    clearTimeout(timer);
    if (d.title.trim() || d.text.trim()) { d.updatedAt = Date.now(); await save(d); }
    if (r === 'convert') await convert(d);
    refresh();
  }

  const head = h('div.drafts-head', {},
    h('h2', {}, 'Brouillons', all.filter(d => !d.converted).length ? h('span.muted', {}, ` · ${all.filter(d => !d.converted).length}`) : null),
    h('button.btn.small', { type: 'button', onclick: () => edit(null) }, icon('plus', 14), h('span', {}, 'Nouveau brouillon')));
  const body = open.length ? h('div.drafts-list', {}, open.map(row))
    : h('p.small.muted.drafts-empty', {}, q && all.length ? 'Aucun brouillon ne correspond.' : 'Une idée de script ? Notez-la ici en vrac, même incomplète. Vous la convertirez en script quand vous serez prêt.');
  const doneBox = done.length ? h('details.drafts-done', {}, h('summary.small.muted', {}, `✅ Convertis (${done.length})`), h('div.drafts-list', {}, done.map(row))) : null;
  return h('section.drafts', {}, head, body, doneBox);
}

