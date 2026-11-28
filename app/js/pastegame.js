// Interface du jeu « Qui parle ? » : on colle un texte, puis on attribue chaque phrase d'une touche.
import { h, icon, modal, toast, setCharColor } from './ui.js';
import { prefs } from './store.js';
import { addCharacter } from './model.js';
import { splitPasted, applyNames, suggest, buildElements, stats, itemsFromParsed } from './paste.js';
import { parseScript } from './scriptparse.js';

const draftKey = (p) => 'paste:' + p.id;

export async function openPaste({ getProject, change, onDone, text, parsed }) {
  const P = getProject();
  const draft = prefs.get(draftKey(P));
  if (text) prefs.set(draftKey(P), null);
  else if (draft?.items?.length) {
    const v = await modal('Partie en cours', h('p', {}, `Vous aviez commencé à attribuer un texte (${draft.items.filter(i => i.kind === 'line' && i.who).length} phrases sur ${draft.items.filter(i => i.kind === 'line').length}).`),
      [{ label: 'Nouveau texte', value: 'new' }, { label: 'Reprendre', value: 'resume', primary: true }]);
    if (!v) return;
    if (v === 'resume') return play({ P, getProject, change, onDone, items: draft.items, start: draft.i || 0 });
    prefs.set(draftKey(P), null);
  }
  const res = text ? { text, bySentence: true, parsed } : await askText();
  if (!res?.text?.trim()) return;
  startGame(P, getProject, change, onDone, res);
}

async function askText() {
  const ta = h('textarea.inp.qp-paste', { rows: 10, placeholder: 'Collez ici une transcription complète, un script sans noms, un dialogue…', 'aria-label': 'Texte à transformer en scénario' });
  const sent = h('input', { type: 'checkbox', checked: true });
  const res = await modal('Coller un texte', h('div', {},
    h('p.muted.small', {}, 'Vous attribuez ensuite chaque phrase à un personnage, d\'une touche. Le texte n\'est jamais reformulé. Les lignes « LUCAS : … » et les en-têtes « INT. … » sont reconnus tout seuls.'),
    ta,
    h('label.check', {}, sent, h('span', {}, 'Couper en phrases (décochez si chaque ligne est déjà une réplique)'))),
  [{ label: 'Annuler', value: null }, { label: 'Commencer', primary: true, collect: () => ({ text: ta.value, bySentence: sent.checked }) }], { wide: true });
  return res;
}

function startGame(P, getProject, change, onDone, res) {
  let created = 0;
  const add = (n) => { created++; return addCharacter(P, n, { provisional: P.nameKind === 'provisoire' }); };
  // noms déjà présents dans le texte : on part de l'analyse (mêmes attributions que l'aperçu), le jeu sert à corriger
  const parsed = res.parsed || parseScript(res.text, P);
  const items = parsed.names.length ? itemsFromParsed(parsed, P, add, { bySentence: res.bySentence }) : applyNames(splitPasted(res.text, P, { bySentence: res.bySentence }), P, add);
  if (created) change({ structural: true });
  if (!items.some(i => i.kind === 'line')) { toast('Aucune phrase trouvée dans ce texte.'); return; }
  play({ P, getProject, change, onDone, items, start: 0 });
}

function play({ P, change, onDone, items, start }) {
  const lines = () => items.map((it, k) => k).filter(k => items[k].kind === 'line');
  let i = Math.max(0, start);
  if (items[i]?.kind !== 'line') i = lines()[0] ?? 0;
  let ended = false;
  const root = h('div.qp', { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Qui parle ?' });
  const saveDraft = () => prefs.set(draftKey(P), { items, i });
  const charOf = (id) => P.characters.find(c => c.id === id);
  const nextLine = (from, dir = 1) => { for (let k = from + dir; k >= 0 && k < items.length; k += dir) if (items[k].kind === 'line') return k; return -1; };
  const firstOpen = () => lines().find(k => !items[k].who) ?? -1;

  function close() { document.removeEventListener('keydown', onKey, true); root.remove(); document.body.classList.remove('qp-open'); }
  async function quit() {
    if (lines().some(k => items[k].who)) { saveDraft(); toast('Partie gardée : reprenez-la avec « Coller un texte ».'); }
    close();
  }
  function assign(who) {
    const it = items[i];
    it.who = who; it.auto = false;
    const card = root.querySelector('.qp-card');
    if (card) { const c = charOf(who); setCharColor(card, c?.color || '#9aa0a6'); card.classList.add('fly'); }
    saveDraft();
    setTimeout(() => {
      const n = nextLine(i);
      const open = firstOpen();
      if (n >= 0 && !items[n].who) i = n; else if (open >= 0) i = open; else { ended = true; }
      render();
    }, 170);
  }
  async function newChar() {
    const inp = h('input.inp', { placeholder: 'Prénom', autocomplete: 'off', autocapitalize: 'words' });
    const name = await modal('Nouveau personnage', h('label.fld-l', {}, h('span', {}, 'Prénom'), inp), [{ label: 'Annuler', value: null }, { label: 'Ajouter', primary: true, collect: () => inp.value.trim() }]);
    if (!name) return;
    const c = addCharacter(P, name, { provisional: P.nameKind === 'provisoire' });
    change({ structural: true });
    if (c) assign(c.id);
  }
  function split(k) {                       // couper la phrase avant le mot k
    const it = items[i], w = it.text.split(/\s+/);
    if (k <= 0 || k >= w.length) return;
    items.splice(i + 1, 0, { ...it, id: it.id + '_' + Math.random().toString(36).slice(2, 6), text: w.slice(k).join(' '), who: null, auto: false, newTurn: true });
    it.text = w.slice(0, k).join(' ');
    saveDraft(); render();
  }
  function mergePrev() {
    const p = nextLine(i, -1);
    if (p < 0) return;
    items[p].text += ' ' + items[i].text;
    items.splice(i, 1);
    i = p; saveDraft(); render();
  }
  function autoFinish() {
    for (const k of lines()) if (!items[k].who) items[k].who = suggest(items, k, P) || 'action';
    ended = true; saveDraft(); render();
  }
  function finish() {
    const els = buildElements(items);
    prefs.set(draftKey(P), null);
    close();
    onDone(els);
  }
  function onKey(e) {
    if (document.querySelector('dialog[open]')) return;
    if (e.key === 'Escape') { e.preventDefault(); return quit(); }
    if (ended) { if (e.key === 'Enter') { e.preventDefault(); finish(); } return; }
    const n = parseInt(e.key, 10);
    if (n >= 1 && n <= 9 && P.characters[n - 1]) { e.preventDefault(); return assign(P.characters[n - 1].id); }
    if (e.key === '0' || e.key.toLowerCase() === 'a') { e.preventDefault(); return assign('action'); }
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); const s = items[i].who || suggest(items, i, P); if (s) assign(s); return; }
    if (e.key === 'ArrowLeft' || e.key === 'Backspace') { e.preventDefault(); const p = nextLine(i, -1); if (p >= 0) { i = p; render(); } return; }
    if (e.key === 'ArrowRight') { e.preventDefault(); const p = nextLine(i); if (p >= 0) { i = p; render(); } }
  }

  function ribbon() {
    return h('div.qp-ribbon', { 'aria-label': 'Toutes les phrases' }, lines().map(k => {
      const it = items[k], c = charOf(it.who);
      const b = h('button.qp-dot', { class: (k === i && !ended ? 'cur ' : '') + (it.who ? 'done ' : '') + (it.who === 'action' ? 'act' : ''), title: it.text.slice(0, 60), 'aria-label': `Phrase ${lines().indexOf(k) + 1}`, onclick: () => { i = k; ended = false; render(); } });
      if (c) setCharColor(b, c.color);
      return b;
    }));
  }
  function whoLabel(who) {
    if (who === 'action') return h('span.qp-tag.act', {}, 'ACTION');
    const c = charOf(who); if (!c) return null;
    const t = h('span.qp-tag', {}, c.name); setCharColor(t, c.color); return t;
  }

  function renderEnd() {
    const els = buildElements(items);
    const st = stats(items, els);
    const total = Object.values(st.words).reduce((a, b) => a + b, 0) || 1;
    root.replaceChildren(
      h('header.qp-top', {}, h('button.icon-btn', { onclick: quit, 'aria-label': 'Quitter' }, icon('back')), h('h2', {}, 'Qui parle ?'), h('span.qp-count', {}, 'Terminé')),
      ribbon(),
      h('div.qp-end', {},
        h('p.qp-big', {}, 'Scénario prêt !'),
        h('p.muted', {}, `${st.phrases} phrase${st.phrases > 1 ? 's' : ''} → ${st.repliques} réplique${st.repliques > 1 ? 's' : ''}`),
        h('div.qp-share', {}, Object.entries(st.words).sort((a, b) => b[1] - a[1]).map(([id, n]) => {
          const c = charOf(id); if (!c) return null;
          const row = h('div.qp-share-row', {}, h('span.qp-share-name', {}, c.name), h('span.qp-share-bar', {}, h('span', { style: { width: Math.max(4, Math.round(100 * n / total)) + '%' } })), h('span.qp-share-n', {}, Math.round(100 * n / total) + ' %'));
          setCharColor(row, c.color); return row;
        })),
        h('p.muted.small', {}, 'Touchez une pastille en haut pour corriger une phrase.'),
        h('div.qp-end-btns', {}, h('button.btn', { onclick: () => { ended = false; i = lines()[0]; render(); } }, 'Tout revoir'), h('button.btn.primary', { onclick: finish }, 'Insérer dans le scénario'))));
  }

  function render() {
    if (!ended && !items[i]) ended = true;
    if (ended) return renderEnd();
    const L = lines(), pos = L.indexOf(i) + 1, done = L.filter(k => items[k].who).length;
    const it = items[i], sug = it.who ? null : suggest(items, i, P);
    const ctx = [];
    for (let k = i - 1; k >= 0 && ctx.length < 2; k--) if (items[k].kind !== 'paren') ctx.unshift(items[k]);
    const nx = nextLine(i);
    const words = it.text.split(/\s+/);
    root.replaceChildren(
      h('header.qp-top', {},
        h('button.icon-btn', { onclick: quit, 'aria-label': 'Quitter', title: 'Quitter (Échap)' }, icon('back')),
        h('h2', {}, 'Qui parle ?'),
        h('span.qp-count', {}, `${pos} / ${L.length}`)),
      h('div.qp-prog', {}, h('span', { style: { width: Math.round(100 * done / L.length) + '%' } })),
      ribbon(),
      h('div.qp-stage', {},
        h('div.qp-ctx', {}, ctx.map(o => o.kind === 'scene' ? h('p.qp-ctx-l.scene', {}, o.text) : h('p.qp-ctx-l', {}, whoLabel(o.who) || h('span.qp-tag.none', {}, '?'), ' ', o.text))),
        h('div.qp-card', {},
          h('div.qp-card-who', {}, it.who ? whoLabel(it.who) : h('span.muted.small', {}, it.auto ? 'détecté' : 'Qui dit ça ?')),
          h('p.qp-text', {}, words.map((w, k) => [k ? ' ' : '', h('span.qp-w', { title: k ? 'Couper ici' : null, onclick: () => split(k) }, w)])),
          h('p.qp-hint', {}, words.length > 3 ? 'Deux personnes dans cette phrase ? Touchez le mot où commence la 2ᵉ.' : '')),
        nx >= 0 ? h('p.qp-next', {}, items[nx].text) : null),
      h('div.qp-picks', {},
        P.characters.map((c, k) => {
          const b = h('button.qp-pick', { class: (sug === c.id ? 'sug ' : '') + (it.who === c.id ? 'on' : ''), onclick: () => assign(c.id) }, k < 9 ? h('kbd', {}, k + 1) : null, h('span', {}, c.name), sug === c.id ? h('small', {}, 'suggéré') : null);
          setCharColor(b, c.color); return b;
        }),
        h('button.qp-pick.act', { class: it.who === 'action' ? 'on' : '', onclick: () => assign('action') }, h('kbd', {}, 'A'), h('span', {}, 'Action / narration')),
        h('button.qp-pick.add', { onclick: newChar }, icon('plus', 16), h('span', {}, 'Personnage'))),
      h('footer.qp-foot', {},
        h('button.btn', { disabled: nextLine(i, -1) < 0, onclick: () => { i = nextLine(i, -1); render(); } }, '← Précédente'),
        h('button.btn', { disabled: nextLine(i, -1) < 0, onclick: mergePrev, title: 'Recoller à la phrase précédente' }, 'Recoller'),
        h('button.btn', { onclick: autoFinish, title: 'Attribuer le reste avec les suggestions' }, 'Finir auto')));
  }

  document.body.append(root);
  document.body.classList.add('qp-open');
  document.addEventListener('keydown', onKey, true);
  render();
}
