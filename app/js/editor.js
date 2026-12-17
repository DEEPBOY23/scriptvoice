// Éditeur de scénario par blocs : un champ par élément, mise en forme automatique.
import { h, icon, toast, setCharColor, modal, confirmBox, onLongPress, actionSheet } from './ui.js';
import { TYPES, TYPE_LABELS, TYPE_SHORT, el, displayText, findCharacterByName, addCharacter, norm, formatSceneHeading, reassignPart, mergeWithPrevious, splitAt, categorize, setReactor, pieceAs, toReply, blockOf, neighbours, moveHeadUp, moveTailDown, deleteBlock, duplicateBlock, duplicateScene, deleteScene, scenesOf, reactRoles, shotIssues, nextShot } from './model.js';

const NEXT = { scene: 'action', action: 'action', cam: 'action', character: 'dialogue', paren: 'dialogue', dialogue: 'character', transition: 'scene' };
const CYCLE = ['action', 'cam', 'character', 'paren', 'dialogue', 'transition', 'scene'];
const PLACEHOLDER = { scene: 'INT. LIEU — JOUR', action: 'Action…', cam: 'Plan serré, slider avant lent…', character: 'PERSONNAGE', paren: '(indication)', dialogue: 'Réplique…', transition: 'COUPE FRANCHE :' };

export function createEditor({ getProject, change, onFlag, onFocusType, onPasteScript, signature, version = () => 'tech' }) {
  const root = h('div.script', { role: 'textbox', 'aria-label': 'Scénario', 'aria-multiline': 'true' });
  let focusedId = null;
  let ac = null; // autocomplétion
  // mode « Sélectionner » : on touche des répliques pour les classer en action / réaction (italique)
  let selecting = false, catbar = null;
  const selected = new Set();
  const CAT_LABEL = { action: 'Action', reaction: 'Réaction' };
  const P = () => getProject();

  function fieldValue(e) {
    const p = P();
    if (e.type === 'character') return e.charId || e.ext ? displayText(p, e) : (e.text || '');
    if (e.type === 'paren') return e.text ? displayText(p, e) : '';
    return e.text || '';
  }

  // garde la page immobile pendant le calcul de hauteur (sinon iPhone la fait sauter)
  function autosize(ta) { const y = window.scrollY; ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px'; if (window.scrollY !== y) window.scrollTo(0, y); }
  // fait apparaître la ligne au-dessus du clavier et de la barre d'outils, sans bouger si elle est déjà visible
  function reveal(row) {
    if (!row) return;
    const vv = window.visualViewport, r = row.getBoundingClientRect();
    // iPhone : avec le clavier ouvert, les positions sont mesurées dans la partie visible, comme les barres flottantes
    // bas utile = au-dessus des barres flottantes (barre d'outils du clavier, barre de la réplique)
    const bars = [...document.querySelectorAll('body.kb-open .toolbar, .row.focus .rowbar')].map(b => b.getBoundingClientRect()).filter(x => x.height);
    const top = 60;
    const bottom = bars.length ? Math.min(...bars.map(x => x.top)) - 16 : (vv ? vv.height : window.innerHeight) - 90;
    if (r.bottom > bottom) window.scrollBy(0, Math.min(r.bottom - bottom, r.top - top));
    else if (r.top < top) window.scrollBy(0, r.top - top);
  }

  // Barre sous la réplique touchée : « Couper ici » bien visible, « C'est un nom » si la ligne n'est qu'un prénom, « Plus… »
  function nameIn(e, t) {
    const v = (t.value || '').trim().replace(/\s*:$/, '');
    if (!v || v.length > 25) return null;
    const c = findCharacterByName(P(), v);
    if (c) return { name: c.name, c };
    return null;   // seulement les personnages connus (dans un script en majuscules, « NON » ressemblerait à un nom)
  }
  function rowBar(e, t) {
    const press = (fn) => (ev) => { ev.preventDefault(); fn(); };
    return h('div.rowbar', {},
      h('button.rb-btn.rb-clip', { type: 'button', hidden: true, onpointerdown: press(() => cutSel(e, t)) }, icon('scissors', 15), h('span', {}, 'Couper')),
      h('span.rb-cats', {},
        h('button.rb-btn.rb-cat', { type: 'button', 'data-cat': 'reply', title: 'C\'est une réplique : choisir qui parle', onpointerdown: press(() => pieceTo(e, t, 'reply')) }, h('span', {}, 'Réplique')),
        h('button.rb-btn.rb-cat', { type: 'button', 'data-cat': 'action', title: 'C\'est une action (italique)', onpointerdown: press(() => pieceTo(e, t, 'action')) }, h('span', {}, 'ACT')),
        h('button.rb-btn.rb-cat', { type: 'button', 'data-cat': 'reaction', title: 'C\'est une réaction (italique)', onpointerdown: press(() => pieceTo(e, t, 'reaction')) }, h('span', {}, 'REACT'))),
      h('button.rb-btn.rb-paste', { type: 'button', hidden: true, onpointerdown: press(() => pasteClip(e, t)) }, icon('file', 15), h('span.rb-paste-l')),
      h('button.rb-btn.rb-cut', { type: 'button', onpointerdown: press(() => cutAt(e, t)) }, h('span.rb-split', { 'aria-hidden': 'true' }, '⇅'), h('span', {}, 'Séparer ici')),
      h('button.rb-btn.rb-name', { type: 'button', hidden: true, onpointerdown: press(() => makeSpeaker(e, t)) }, icon('users', 15), h('span.rb-name-l')),
      h('button.rb-btn', { type: 'button', onpointerdown: press(() => openSheet(e.id)) }, icon('dots', 15), h('span', {}, 'Plus…')),
      h('span.rb-hint.small.muted'));
  }
  function updateBar(e, t) {
    const bar = t.closest('.row')?.querySelector('.rowbar'); if (!bar) return;
    const n = nameIn(e, t), nb = bar.querySelector('.rb-name');
    nb.hidden = !n;
    if (n) bar.querySelector('.rb-name-l').textContent = `${n.name.toUpperCase()} parle ici`;
    const hasSel = t.selectionEnd - t.selectionStart > 0 && !!t.value.slice(t.selectionStart, t.selectionEnd).trim();
    bar.querySelector('.rb-clip').hidden = !hasSel;
    const cur = e.type === 'action' ? (e.cat === 'action' ? 'action' : 'none') : e.cat === 'reaction' ? 'reaction' : 'reply';
    bar.querySelectorAll('.rb-cat').forEach(b => b.classList.toggle('on', !hasSel && b.dataset.cat === cur));
    bar.querySelector('.rb-cats').classList.toggle('sel', hasSel);
    bar.querySelector('.rb-paste').hidden = !clip || hasSel;
    if (clip) bar.querySelector('.rb-paste-l').textContent = `Coller « ${clip.length > 18 ? clip.slice(0, 17) + '…' : clip} »`;
    bar.querySelector('.rb-cut').hidden = hasSel;
    bar.querySelector('.rb-hint').textContent = hasSel || n ? '' : clip ? 'Placez le curseur où coller' : 'Sélectionnez un passage pour le couper';
  }
  // Couper / Coller un passage d'une réplique à l'autre (presse-papier de l'appli + celui du téléphone)
  let clip = '';
  function cutSel(e, t) {
    const a = t.selectionStart, b = t.selectionEnd, piece = t.value.slice(a, b).trim();
    if (!piece) return;
    t.value = (t.value.slice(0, a).replace(/\s+$/, '') + ' ' + t.value.slice(b).replace(/^\s+/, '')).trim();
    commitField(e, t); autosize(t);
    try { t.setSelectionRange(a, a); } catch { /* */ }
    clip = piece; navigator.clipboard?.writeText(piece).catch(() => {});
    if (!e.text) change({ structural: true });
    hideSel(); updateBar(e, t);
    toast('Passage coupé. Touchez une réplique, placez le curseur, puis « Coller ».');
  }
  // Réplique / ACT / REACT : sur le morceau sélectionné, sinon sur toute la ligne
  function pieceTo(e, t, cat) {
    let a = t.selectionStart, b = t.selectionEnd;
    const piece = b > a && t.value.slice(a, b).trim();
    commitField(e, t);
    if (!piece) { a = 0; b = (e.text || '').length; }
    const p = P();
    if (cat === 'reply') {
      const r = toReply(p, e.id, a, b);
      if (!r) return;
      hideSel(); change({ structural: true }); render();
      const ce = p.elements.find(x => x.id === r.charElId);
      const f = root.querySelector(`[data-id="${r.charElId}"] textarea`);
      if (f && ce) { f.focus({ preventScroll: true }); showAc(ce, f, true); reveal(f.closest('.row')); }
      toast(r.ask ? 'C\'est une réplique : choisissez qui parle (en haut).' : 'C\'est une réplique. Vérifiez qui parle en haut.');
      return;
    }
    const id = piece ? pieceAs(p, e.id, a, b, cat) : (categorize(p, e.id, cat) ? e.id : null);
    if (!id) return toast(cat === 'reaction' ? 'Aucun personnage au-dessus à qui donner cette réaction.' : 'C\'est déjà le cas.');
    hideSel(); change({ structural: true }); render();
    toast(cat === 'action' ? (piece ? 'Morceau sorti du dialogue : c\'est une action (ACT).' : 'Ligne classée en action (ACT).') : (piece ? 'Morceau classé en réaction (REACT).' : 'Ligne classée en réaction (REACT).'));
    const r = root.querySelector(`[data-id="${id}"]`); if (r) reveal(r);
  }
  function pasteClip(e, t) {
    if (!clip) return;
    const a = t.selectionStart, before = t.value.slice(0, a), after = t.value.slice(a);
    t.value = (before + (before && !/\s$/.test(before) ? ' ' : '') + clip + (after && !/^\s/.test(after) ? ' ' : '') + after).trim();
    const at = Math.min(t.value.length, before.length + clip.length + 1);
    commitField(e, t); autosize(t);
    try { t.setSelectionRange(at, at); } catch { /* */ }
    clip = ''; updateBar(e, t);
    toast('Passage collé.');
  }
  // couper au curseur ; curseur au début ou à la fin : on ouvre la fenêtre où l'on touche le mot
  function cutAt(e, t) {
    commitField(e, t);
    const pos = t.selectionStart, len = (t.value || '').trimEnd().length;
    if (pos <= 0 || pos >= len) { toast('Touchez le mot où couper.'); return openSheet(e.id); }
    splitHere();
  }
  // la ligne n'est qu'un nom (« MARIUS ») : elle devient le nom du personnage qui dit la suite
  function makeSpeaker(e, t) {
    const n = nameIn(e, t); if (!n) return;
    const p = P();
    const c = n.c || addCharacter(p, n.name.charAt(0) + n.name.slice(1).toLowerCase(), { provisional: p.nameKind === 'provisoire' });
    e.type = 'character'; e.charId = c.id; e.text = ''; e.ext = ''; delete e.cat; delete e.was;
    change({ structural: true }); render();
    const nx = p.elements[p.elements.indexOf(e) + 1];
    toast(nx && ['dialogue', 'paren'].includes(nx.type) ? `La suite est maintenant dite par ${c.name}.` : `${c.name} : écrivez sa réplique.`);
    if (nx && ['dialogue', 'paren'].includes(nx.type)) focus(nx.id, 0); else newAfter(e.id, 'dialogue');
  }

  function row(e) {
    const flags = (e.flags || []).filter(f => !f.resolved);
    const ta = h('textarea.fld', { rows: 1, spellcheck: e.type === 'action' || e.type === 'dialogue', lang: 'fr', placeholder: PLACEHOLDER[e.type], 'aria-label': TYPE_LABELS[e.type], autocapitalize: e.type === 'character' || e.type === 'scene' || e.type === 'transition' ? 'characters' : 'sentences' });
    ta.value = fieldValue(e);
    ta.addEventListener('focus', () => { focusedId = e.id; const y0 = r.getBoundingClientRect().top; root.querySelectorAll('.row.focus').forEach(x => x.classList.remove('focus')); r.classList.add('focus'); const dy = r.getBoundingClientRect().top - y0; if (Math.abs(dy) > 1) window.scrollBy(0, dy); updateBar(e, ta); onFocusType?.(e.type); if (e.type === 'character' && e.charId) showAc(e, ta, true); });
    ta.addEventListener('blur', () => { setTimeout(() => { if (document.activeElement !== ta) { commitField(e, ta); if (ac?.e === e) closeAc(); } }, 120); });
    ta.addEventListener('input', () => { onInput(e, ta); if (ta.classList.contains('tone-f')) fitTone(ta); });
    ta.addEventListener('keydown', (ev) => onKey(ev, e, ta));
    // coller un script de plusieurs lignes : personnages et scènes reconnus
    ta.addEventListener('paste', (ev) => {
      const t = ev.clipboardData?.getData('text/plain') || '';
      if (!onPasteScript || t.split('\n').filter(x => x.trim()).length < 2) return;
      commitField(e, ta);
      if (onPasteScript(e, t)) ev.preventDefault();
    });
    const role = roles.get(e.id);
    const who = e.type === 'action' && e.cat === 'action' && e.who ? P().characters.find(c => c.id === e.who) : null;
    const reactor = role === 'mute' ? cueChar(e) : null;
    const inl = who || reactor;            // prénom posé au début de la ligne, à sa couleur
    const r = h('div.row', { class: `t-${e.type}${e.cat ? ' cat-' + e.cat : ''}${role ? ' react-' + role : ''}${selected.has(e.id) ? ' picked' : ''}${e.pending ? ' pending' : ''}${flags.length ? ' flagged' : ''}`, 'data-id': e.id },
      h('span.tlabel', { 'aria-hidden': 'true' }, TYPE_SHORT[e.type]),
      e.cat === 'action' && e.type === 'action' ? h('button.cattag.act-who', { type: 'button', class: 'ct-action', title: 'À qui est cette action ? (toucher pour choisir)', onclick: (ev) => { ev.stopPropagation(); pickActor(e); } }, 'ACT')
        : e.cat ? h('span.cattag', { class: 'ct-' + e.cat, title: e.cat === 'action' ? 'Action' : 'Réaction' }, e.cat === 'action' ? 'ACT' : 'REACT') : null,
      (e.shot || carried.get(e.id)) ? h('button.shotno', { type: 'button', class: issues.has(e.id) ? 'warn' : '', title: issues.get(e.id) || 'Numéro de plan (toucher pour changer)', onclick: () => editShot(e) }, `[${e.shot || carried.get(e.id)}]`) : null,
      e.type === 'cam' ? h('span.cam-ico', { 'aria-hidden': 'true' }, icon('video', 15)) : null,
      role === 'tone' ? h('span.tone-p', { 'aria-hidden': 'true' }, '(') : null,
      inl ? h('button.inl-who', { type: 'button', title: who ? 'Qui fait l\'action ? (toucher pour changer)' : 'Qui réagit ? (toucher pour changer)', onclick: (ev) => { ev.stopPropagation(); who ? pickActor(e) : pickReactor(e); } }, inl.name.toUpperCase()) : null,
      ta,
      role === 'tone' ? h('span.tone-p', { 'aria-hidden': 'true' }, ')') : null,
      e.type === 'dialogue' || e.type === 'action' ? rowBar(e, ta) : null,
      h('button.row-more', { type: 'button', title: 'Plus d\'actions', 'aria-label': 'Plus d\'actions', tabindex: -1, onclick: (ev) => { ev.stopPropagation(); quickMenu(e.id); } }, icon('dots', 16)),
      flags.length ? h('button.flagbtn', { title: flags.map(f => f.msg).join('\n'), 'aria-label': 'Passage à vérifier', onclick: () => onFlag?.(e.id) }, icon('flag', 14)) : null,
      e.pending ? h('span.pendacts', {},
        h('button.mini.ok', { title: 'Accepter la suggestion', 'aria-label': 'Accepter', onclick: () => { e.pending = false; (e.flags || []).forEach(f => f.resolved = true); change({ structural: true }); render(); } }, icon('check', 14)),
        h('button.mini.no', { title: 'Refuser la suggestion', 'aria-label': 'Refuser', onclick: () => removeEl(e.id, false) }, icon('x', 14))) : null,
    );
    if (role === 'tone') { ta.classList.add('tone-f'); fitTone(ta); }
    if (e.type === 'character') { const c = P().characters.find(c => c.id === e.charId); if (c) setCharColor(r, c.color, c.color2); }
    if (who) { setCharColor(r, who.color, who.color2); r.classList.add('spk', 'has-who'); }
    if (inl) { r.classList.add('has-inl'); ta.style.textIndent = `calc(${inl.name.length}ch + 1.2ch)`; }
    // réplique et indication : couleur de leur personnage (bande à gauche), pour voir qui dit quoi
    if (e.type === 'dialogue' || e.type === 'paren') {
      const els = P().elements; let k = els.indexOf(e) - 1;
      while (els[k]?.type === 'paren' || els[k]?.type === 'dialogue') k--;
      const c = els[k]?.type === 'character' && P().characters.find(c => c.id === els[k].charId);
      if (c) { setCharColor(r, c.color, c.color2); r.classList.add('spk'); }
    }
    return r;
  }

  let roles = new Map(), issues = new Map(), carried = new Map(), actors = false;
  const fitTone = (ta) => { ta.style.width = `calc(${Math.max(3, (ta.value || '').length)}ch + 1px)`; };
  // prénom suivi seulement de réactions muettes : affiché en retrait (il n'est pas imprimé dans le PDF)
  function render() {
    const p = P();
    const keepFocus = focusedId && document.activeElement?.closest?.('.script') === root ? { id: focusedId, pos: document.activeElement.selectionStart } : null;
    // on garde la position de lecture : la page ne doit pas sauter quand le script est redessiné
    const y = window.scrollY;
    root.style.minHeight = root.offsetHeight + 'px';
    roles = reactRoles(p.elements);
    issues = shotIssues(p.elements);
    actors = version() === 'actors';
    carried = new Map();
    if (actors) { let c = null; for (const x of p.elements) { if (x.type === 'cam') { if (x.shot && !c) c = x.shot; continue; } if (c && !x.shot && x.type !== 'scene') { carried.set(x.id, c); c = null; } else if (x.shot) c = null; } }
    root.classList.toggle('v-actors', actors);
    root.replaceChildren(...p.elements.map(row));
    if (!p.elements.length) root.append(h('div.empty-script', {}, h('p', {}, 'Page blanche.'), h('p.muted', {}, 'Tapez pour écrire, ou collez un script : les personnages sont reconnus en couleur.'),
      h('button.btn.primary', { onclick: () => { p.elements.push(el('scene', '')); change({ structural: true }); render(); focus(p.elements[0].id); } }, 'Commencer par une scène')));
    const sig = p.elements.length && signature?.();
    if (sig) root.append(h('div.script-sign', { 'aria-label': 'Signature' }, h('span.ss-rule'), h('span', {}, sig)));
    root.querySelectorAll('textarea').forEach(t => { t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px'; });
    root.style.minHeight = '';
    if (window.scrollY !== y) window.scrollTo(0, y);
    if (keepFocus) focus(keepFocus.id, keepFocus.pos);
    if (selecting) paintPicked();
    if (moving) paintMove();
  }

  // ---- Déplacer une réplique (prénom + texte) ou une ligne : on la choisit, puis on touche « Ici »
  let moving = null, mvBar = null;
  const HEADS = ['scene', 'action', 'cam', 'transition', 'character'];
  let bsKill = 0;   // moment où ⌫ a supprimé une ligne vide ; remis à 0 quand on relâche la touche
  root.addEventListener('keyup', (ev) => { if (ev.key === 'Backspace' && bsKill && Date.now() - bsKill >= 350) bsKill = 0; else if (ev.key === 'Backspace') setTimeout(() => { bsKill = 0; }, 350); });
  function unitRange(els, i) {
    let s = i;
    while (s > 0 && ['paren', 'dialogue'].includes(els[s].type)) s--;
    if (els[s].type !== 'character') s = i;
    let e = s;
    if (els[s].type === 'character') while (['paren', 'dialogue'].includes(els[e + 1]?.type)) e++;
    return [s, e];
  }
  function startMove(id) {
    const els = P().elements, i = els.findIndex(x => x.id === id);
    if (i < 0 || els[i].type === 'scene') return;
    const [s, e] = unitRange(els, i);
    moving = { ids: els.slice(s, e + 1).map(x => x.id) };
    mvBar?.remove();
    mvBar = h('div.mv-bar', { role: 'status' }, h('span', {}, 'Touchez « Ici » à l\'endroit où mettre la ligne.'), h('button.btn.small', { type: 'button', onclick: endMove }, 'Annuler'));
    document.body.append(mvBar);
    render();
    setTimeout(() => root.querySelector('.row.mv-src')?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 50);
  }
  function endMove() { moving = null; mvBar?.remove(); mvBar = null; root.querySelectorAll('.mv-here').forEach(b => b.remove()); root.querySelectorAll('.mv-src').forEach(r => r.classList.remove('mv-src')); }
  function paintMove() {
    const els = P().elements;
    const s = els.findIndex(x => x.id === moving.ids[0]); if (s < 0) return endMove();
    const e = s + moving.ids.length - 1;
    moving.ids.forEach(id => root.querySelector(`.row[data-id="${id}"]`)?.classList.add('mv-src'));
    const here = (k) => h('button.mv-here', { type: 'button', onclick: () => moveTo(k) }, '↳ Ici');
    els.forEach((x, k) => { if (HEADS.includes(x.type) && !(k === 0 && x.type === 'scene') && k !== s && k !== e + 1 && !(k > s && k <= e)) root.querySelector(`.row[data-id="${x.id}"]`)?.before(here(k)); });
    if (e + 1 < els.length) root.querySelector(`.row[data-id="${els[els.length - 1].id}"]`)?.after(here(els.length));
  }
  function moveTo(k) {
    const els = P().elements;
    const s = els.findIndex(x => x.id === moving.ids[0]), n = moving.ids.length;
    const block = els.splice(s, n);
    if (k > s) k -= n;
    els.splice(k, 0, ...block);
    const id = block[0].id;
    endMove(); change({ structural: true }); render(); toast('Ligne déplacée. Annulable avec la flèche ↶.');
    setTimeout(() => root.querySelector(`.row[data-id="${id}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 60);
  }

  function ta(id) { return root.querySelector(`.row[data-id="${id}"] textarea`); }
  function focus(id, pos = null) {
    // synchrone : aucune frappe ne doit se perdre entre « Entrée » et le nouveau champ
    const t = ta(id); if (!t) return;
    t.focus({ preventScroll: true });
    const at = pos == null ? t.value.length : Math.min(pos, t.value.length);
    try { t.setSelectionRange(at, at); } catch { /* */ }
    autosize(t);
    reveal(t.closest('.row'));
    [350, 700].forEach(ms => setTimeout(() => { if (document.activeElement === t) reveal(t.closest('.row')); }, ms));   // clavier qui s'ouvre
  }

  function commitField(e, t) {
    // seul un champ de texte de cette ligne peut l'enregistrer (avant, le bouton ⋯ passait pour un champ vide et effaçait la réplique)
    if (!t || t.tagName !== 'TEXTAREA' || typeof t.value !== 'string' || t.closest('.row')?.dataset.id !== e.id) return;
    const p = P();
    const v = t.value;
    if (e.type === 'character') {
      const m = v.trim().match(/^(.*?)\s*(?:\(([^)]*)\))?$/);
      const name = (m?.[1] || '').trim();
      const ext = (m?.[2] || '').trim();
      if (!name) { if (e.charId) { e.charId = null; e.ext = ''; change({}); } return; }
      let c = findCharacterByName(p, name);
      if (!c) { c = addCharacter(p, name, { provisional: p.nameKind === 'provisoire' }); toast(`Nouveau personnage : ${c.name}`); }
      if (e.charId !== c.id || (e.ext || '') !== ext) { e.charId = c.id; e.ext = ext; e.text = ''; (e.flags || []).forEach(f => { if (f.kind === 'speaker' || f.kind === 'voice') f.resolved = true; }); change({ structural: true }); }
      t.value = displayText(p, e);
      setCharColor(t.closest('.row'), c.color, c.color2);
      // la couleur des répliques qui suivent change aussi
      for (let k = p.elements.indexOf(e) + 1; ['dialogue', 'paren'].includes(p.elements[k]?.type); k++) { const r = root.querySelector(`[data-id="${p.elements[k].id}"]`); if (r) { setCharColor(r, c.color, c.color2); r.classList.add('spk'); } }
      return;
    }
    let val = v;
    if (e.type === 'paren') val = v.trim().replace(/^\(+/, '').replace(/\)+$/, '');
    if (e.type === 'scene' && /^(int[ée]rieur|ext[ée]rieur)\b/i.test(val)) { val = formatSceneHeading(val); t.value = val; }
    if (val !== e.text) { e.text = val; change({}); }
  }

  function onInput(e, t) {
    autosize(t);
    updateBar(e, t);
    if (e.type === 'character') return showAc(e, t);
    if (e.type === 'action' && /^(INT|EXT|INT\.\/EXT|I\/E)\.\s/i.test(t.value)) { setType(e.id, 'scene'); return; }
    if (e.type === 'dialogue' && t.value === '(') { e.text = ''; setType(e.id, 'paren'); return; }
    if (e.type !== 'character') { const val = e.type === 'paren' ? t.value.replace(/^\(+|\)+$/g, '') : t.value; e.text = val; change({ text: true }); }
  }

  // --- autocomplétion des personnages
  // all = true : en touchant un nom déjà attribué, on propose tous les personnages pour changer qui parle
  function showAc(e, t, all = false) {
    const p = P();
    const q = all ? '' : norm(t.value.replace(/\(.*$/, ''));
    const list = p.characters.filter(c => !q || norm(c.name).startsWith(q) || (c.aliases || []).some(a => norm(a).startsWith(q))).slice(0, all ? 20 : 6);
    closeAc();
    if (!list.length || (!all && list.length === 1 && norm(list[0].name) === q) || (all && list.length < 2)) return;
    const cur = list.findIndex(c => c.id === e.charId);
    const tap = (fn) => ({ onmousedown: (ev) => { ev.preventDefault(); fn(); }, ontouchstart: (ev) => { ev.preventDefault(); fn(); } });
    ac = { e, t, list, sel: Math.max(0, cur), box: h('div.ac', { role: 'listbox', class: all ? 'ac-who' : '' }, all ? h('div.ac-head', {}, 'Qui parle ? Touchez pour changer') : null,
      list.map((c, i) => h('button.ac-item', { role: 'option', class: (i === Math.max(0, cur) ? 'sel ' : '') + (c.id === e.charId ? 'cur' : ''), onmousedown: (ev) => { ev.preventDefault(); pickAc(i); }, ontouchstart: (ev) => { ev.preventDefault(); pickAc(i); } }, h('i.dot', { style: { background: c.color2 ? `linear-gradient(135deg, ${c.color}, ${c.color2})` : c.color } }), c.name))) };
    if (all && canMerge(e.id)) ac.box.append(h('button.ac-merge', { type: 'button', ...tap(() => { closeAc(); doMerge(e.id); }) }, '⤒ Recoller à la réplique d\'avant'));
    // téléphone : en haut de la partie visible (le clavier cache le bas de l'écran)
    if (all && matchMedia('(max-width: 760px)').matches) { ac.box.classList.add('ac-top'); placeBar(); document.body.append(ac.box); }
    else t.closest('.row').append(ac.box);
  }
  function pickAc(i) {
    if (!ac) return;
    const { e, t, list } = ac;
    t.value = list[i].name; closeAc(); commitField(e, t);
    const idx = P().elements.findIndex(x => x.id === e.id);
    const nx = P().elements[idx + 1];
    if (nx && (nx.type === 'dialogue' || nx.type === 'paren')) focus(nx.id, 0); else newAfter(e.id, 'dialogue');
  }
  function closeAc() { ac?.box.remove(); ac = null; }

  // --- clavier
  function onKey(ev, e, t) {
    const p = P();
    const idx = p.elements.findIndex(x => x.id === e.id);
    const mod = ev.metaKey || ev.ctrlKey;
    if (ac) {
      if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') { ev.preventDefault(); ac.sel = (ac.sel + (ev.key === 'ArrowDown' ? 1 : ac.list.length - 1)) % ac.list.length; ac.box.querySelectorAll('.ac-item').forEach((b, i) => b.classList.toggle('sel', i === ac.sel)); return; }
      if (ev.key === 'Enter' || ev.key === 'Tab') { ev.preventDefault(); pickAc(ac.sel); return; }
      if (ev.key === 'Escape') { closeAc(); return; }
    }
    if (mod && /^[1-7]$/.test(ev.key)) { ev.preventDefault(); setType(e.id, ['scene', 'action', 'cam', 'character', 'paren', 'dialogue', 'transition'][+ev.key - 1]); return; }
    if (ev.key === 'Tab') {
      ev.preventDefault();
      const i = CYCLE.indexOf(e.type);
      setType(e.id, CYCLE[(i + (ev.shiftKey ? CYCLE.length - 1 : 1)) % CYCLE.length]);
      return;
    }
    if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) {
      ev.preventDefault();
      commitField(e, t);
      // « LUCAS » tapé dans une action qui correspond à un personnage : devient un nom de personnage
      if (e.type === 'action' && t.value.trim() && findCharacterByName(p, t.value.trim()) && t.value.trim() === t.value.trim().toUpperCase()) {
        const c = findCharacterByName(p, t.value.trim());
        e.type = 'character'; e.charId = c.id; e.text = '';
        change({ structural: true }); render(); newAfter(e.id, 'dialogue'); return;
      }
      if (!t.value.trim() && e.type !== 'scene') { // champ vide : on change de type plutôt que d'empiler des lignes vides
        setType(e.id, { action: 'character', character: 'action', dialogue: 'action', paren: 'dialogue', transition: 'scene' }[e.type]);
        return;
      }
      const pos = t.selectionStart;
      if (pos < t.value.length && (e.type === 'action' || e.type === 'dialogue')) {
        const before = t.value.slice(0, pos).trimEnd(), after = t.value.slice(pos).trimStart();
        e.text = before;
        const n = el(e.type, after);
        p.elements.splice(idx + 1, 0, n);
        change({ structural: true }); render(); focus(n.id, 0); return;
      }
      newAfter(e.id, NEXT[e.type]);
      return;
    }
    // ⌫ maintenu (ou tapé très vite) : après avoir supprimé une ligne vide, il s'arrête ; sinon il mangeait la ligne du dessus
    if (ev.key === 'Backspace' && (ev.repeat || Date.now() - bsKill < 350) && bsKill) { ev.preventDefault(); return; }
    if (ev.key === 'Backspace' && t.selectionStart === 0 && t.selectionEnd === 0 && idx > 0) {
      const prev = p.elements[idx - 1];
      if (!t.value) { ev.preventDefault(); if (ev.repeat) return; bsKill = Date.now(); removeEl(e.id, true); return; }
      if (ev.repeat) { ev.preventDefault(); return; }   // pas de fusion de lignes en gardant la touche appuyée
      if (prev.type === e.type && (e.type === 'action' || e.type === 'dialogue')) {
        ev.preventDefault();
        const at = prev.text.length + 1;
        prev.text = (prev.text + ' ' + e.text).trim();
        p.elements.splice(idx, 1);
        change({ structural: true }); render(); focus(prev.id, at); return;
      }
    }
    if (ev.key === 'ArrowUp' && t.selectionStart === 0 && idx > 0) { ev.preventDefault(); focus(p.elements[idx - 1].id); return; }
    if (ev.key === 'ArrowDown' && t.selectionStart === t.value.length && idx < p.elements.length - 1) { ev.preventDefault(); focus(p.elements[idx + 1].id, 0); return; }
  }

  function newAfter(id, type, text = '') {
    const p = P();
    const idx = id ? p.elements.findIndex(x => x.id === id) : p.elements.length - 1;
    const n = el(type, text);
    p.elements.splice(idx + 1, 0, n);
    change({ structural: true }); render();
    focus(n.id, type === 'paren' ? 0 : null);
    return n;
  }

  function removeEl(id, focusPrev) {
    const p = P();
    const idx = p.elements.findIndex(x => x.id === id);
    if (idx < 0) return;
    p.elements.splice(idx, 1);
    change({ structural: true }); render();
    if (focusPrev && p.elements[idx - 1]) focus(p.elements[idx - 1].id);
  }

  function setType(id, type) {
    const p = P();
    const e = p.elements.find(x => x.id === id);
    if (!e || e.type === type) { if (e) focus(id); return; }
    const t = ta(id);
    const raw = t ? t.value : fieldValue(e);
    // « Cam » dans une réplique : la réplique est gardée (avant, elle devenait la ligne caméra et disparaissait)
    if (type === 'cam' && ['dialogue', 'paren'].includes(e.type)) {
      const els = p.elements, i = els.indexOf(e);
      if (raw.trim()) {
        const c = el('cam', '');
        let at = unitRange(els, i)[1] + 1; while (els[at]?.type === 'cam') at++;   // après les lignes caméra déjà là
        els.splice(at, 0, c);
        change({ structural: true }); render(); focus(c.id); onFocusType?.('cam');
        toast('Ligne caméra ajoutée sous la réplique (la réplique est gardée).');
        return;
      }
      // réplique vide : elle devient la ligne caméra, et le prénom resté sans réplique est retiré
      const [s0, e0] = unitRange(els, i);
      e.type = 'cam'; e.text = '';
      if (els[s0].type === 'character' && !els.slice(s0 + 1, e0 + 1).some(x => x !== e && (x.text || '').trim())) els.splice(s0, i - s0);
      change({ structural: true }); render(); focus(id); onFocusType?.('cam');
      return;
    }
    if (type === 'character') {
      const c = findCharacterByName(p, raw.trim());
      e.charId = c?.id || null; e.text = c ? '' : raw.trim(); e.ext = '';
    } else if (e.type === 'character') {
      e.text = raw; delete e.charId; delete e.ext;
    } else if (type === 'paren') e.text = raw.replace(/^\(+|\)+$/g, '');
    else if (type === 'scene' && /^(int[ée]rieur|ext[ée]rieur)\b/i.test(raw)) e.text = formatSceneHeading(raw);
    else e.text = e.type === 'paren' ? raw.replace(/^\(+|\)+$/g, '') : raw;
    e.type = type;
    change({ structural: true }); render(); focus(id);
    onFocusType?.(type);
  }

  // Insère une indication de jeu avant la réplique courante (ou après le personnage).
  function insertParen(text) {
    const p = P();
    let idx = p.elements.findIndex(x => x.id === focusedId);
    if (idx < 0) return toast('Placez d\'abord le curseur dans une réplique.');
    const cur = p.elements[idx];
    if (cur.type === 'paren') { cur.text = text; change({ structural: true }); render(); focus(cur.id); return; }
    if (cur.type === 'character') idx = idx + 1;
    else if (cur.type !== 'dialogue') return toast('Une indication de jeu se place dans une réplique.');
    const n = el('paren', text);
    p.elements.splice(idx, 0, n);
    change({ structural: true }); render(); focus(n.id);
  }

  function addScene() {
    const p = P();
    const idx = focusedId ? p.elements.findIndex(x => x.id === focusedId) : p.elements.length - 1;
    // après la fin de la scène courante
    let end = idx;
    while (end + 1 < p.elements.length && p.elements[end + 1].type !== 'scene') end++;
    const n = el('scene', '');
    p.elements.splice(end + 1, 0, n);
    change({ structural: true }); render(); focus(n.id);
  }

  // --- Sélection d'un passage : le donner à un autre personnage, ou recoller à la réplique d'avant
  const canMerge = (id) => { const t = { ...P(), elements: P().elements.map(x => ({ ...x })) }; return !!mergeWithPrevious(t, id); };
  function doMerge(id) {
    const t = document.activeElement; if (t?.closest?.('.script') === root) { const cur = P().elements.find(x => x.id === focusedId); if (cur) commitField(cur, t); t.blur(); }
    const keep = mergeWithPrevious(P(), id);
    if (!keep) return toast('Rien à recoller avant.');
    change({ structural: true }); render(); toast('Répliques recollées.'); setTimeout(() => focus(keep), 60);
  }
  let selInfo = null;
  const selbar = h('div.selbar', { hidden: true, role: 'toolbar', 'aria-label': 'Passage sélectionné' });
  document.querySelectorAll('.selbar').forEach(b => b.remove());   // barre d'un projet ouvert avant
  document.body.append(selbar);
  const vv = window.visualViewport;
  const placeBar = () => document.documentElement.style.setProperty('--vvtop', (vv?.offsetTop || 0) + 'px');
  if (!window.__svVV) { window.__svVV = true; vv?.addEventListener('scroll', placeBar); vv?.addEventListener('resize', placeBar); }
  function drawSelbar() {
    const p = P();
    const tap = (fn) => ({ type: 'button', onpointerdown: (ev) => { ev.preventDefault(); fn(); }, onclick: (ev) => ev.preventDefault() });
    const dot = (c) => h('i.dot', { style: { background: c.color2 ? `linear-gradient(135deg, ${c.color}, ${c.color2})` : c.color } });
    selbar.replaceChildren(
      h('span.selbar-l', {}, 'Donner ce passage à'),
      h('div.selbar-btns', {},
        p.characters.map(c => h('button.selbar-b', tap(() => giveTo(c.id)), dot(c), c.name)),
        h('button.selbar-b', tap(() => giveTo('action')), 'Action'),
        canMerge(selInfo.e.id) ? h('button.selbar-b', tap(() => { hideSel(); doMerge(selInfo.e.id); }), '⤒ Recoller avant') : null,
        h('button.selbar-x', { ...tap(hideSel), 'aria-label': 'Fermer' }, icon('x', 14))));
  }
  function hideSel() { selbar.hidden = true; selInfo = null; }
  function giveTo(target) {
    if (!selInfo) return;
    const { e, t, start, end } = selInfo;
    commitField(e, t);
    const id = reassignPart(P(), e.id, start, end, target);
    hideSel();
    if (!id) return toast(target === 'action' ? 'C\'est déjà une action.' : 'Ce passage est déjà à ce personnage.');
    t.value = e.text;            // le champ quitté ne doit pas remettre l'ancien texte
    t.blur();
    change({ structural: true }); render();
    const c = P().characters.find(x => x.id === target);
    toast(target === 'action' ? 'Passage mis en action.' : `Passage donné à ${c?.name}.`);
    setTimeout(() => root.querySelector(`[data-id="${id}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 80);
  }
  // Safari (iPhone) ne signale pas toujours une sélection dans un champ : on la vérifie de plusieurs façons
  function checkSel() {
    const t = document.activeElement;
    if (t?.tagName === 'TEXTAREA' && t.closest('.script') === root) { const ce = P().elements.find(x => x.id === t.closest('.row')?.dataset.id); if (ce) updateBar(ce, t); }
    if (!t || t.tagName !== 'TEXTAREA' || t.closest('.script') !== root) { if (selInfo) setTimeout(() => { const a = document.activeElement; if (!a || a.closest?.('.script') !== root) hideSel(); }, 250); return; }
    const e = P().elements.find(x => x.id === t.closest('.row')?.dataset.id);
    const s0 = t.selectionStart, s1 = t.selectionEnd;
    if (!e || !['dialogue', 'action'].includes(e.type) || s1 - s0 < 1 || !t.value.slice(s0, s1).trim()) { if (selInfo) hideSel(); return; }
    if (selInfo && selInfo.e === e && selInfo.start === s0 && selInfo.end === s1 && !selbar.hidden) return;
    const changed = !selInfo || selInfo.e !== e;
    selInfo = { e, t, start: s0, end: s1 };
    if (changed || selbar.hidden) { drawSelbar(); placeBar(); selbar.hidden = false; }
  }
  const soon = () => setTimeout(checkSel, 60);
  document.addEventListener('selectionchange', checkSel);
  root.addEventListener('select', checkSel, true);
  for (const ev of ['touchend', 'mouseup', 'keyup']) root.addEventListener(ev, soon, true);
  let selPoll = null;
  root.addEventListener('focusin', () => { clearInterval(selPoll); selPoll = setInterval(() => { if (!root.isConnected || !root.contains(document.activeElement)) { clearInterval(selPoll); selPoll = null; } checkSel(); }, 350); });

  // Fenêtre « Réplique » : toucher un mot pour couper, envoyer un morceau à la réplique d'au-dessus / d'en dessous
  // ou à un autre personnage, réécrire le texte, recoller, effacer.
  function openSheet(id) {
    const a = document.activeElement;
    if (a?.closest?.('.script') === root) { const cur = P().elements.find(x => x.id === a.closest('.row')?.dataset.id); if (cur) commitField(cur, a); a.blur(); }
    closeAc(); hideSel();
    const p = P(), b = blockOf(p, id);
    if (!b) return;
    const e = b.el, text = e.text || '';
    const nb = neighbours(p, id);
    const nameOf = (w) => w === 'action' ? 'l\'action' : (p.characters.find(c => c.id === w)?.name || 'sans nom');
    const charOf = (w) => p.characters.find(c => c.id === w);
    const words = [...text.matchAll(/\S+/g)].map(m => ({ w: m[0], at: m.index }));
    let cut = null;
    let dlg = null;
    const done = (msg) => { change({ structural: true }); render(); toast(msg); dlg?.querySelector('.modal-actions button')?.click(); };
    const short = (t) => { t = t.trim(); return t.length > 42 ? t.slice(0, 40) + '…' : t; };
    const wordsBox = h('div.sh-words');
    const acts = h('div.sh-acts');
    const draw = () => {
      wordsBox.replaceChildren(...words.map((x, i) => h('button.sh-w', { type: 'button', class: (cut != null && x.at >= cut ? 'b' : cut != null ? 'a' : '') + (x.at === cut ? ' cut' : ''), onclick: () => { cut = i === 0 ? null : x.at; draw(); } }, x.w)));
      const head = cut != null ? text.slice(0, cut) : '', tail = cut != null ? text.slice(cut) : '';
      const btn = (label, fn, on = true, cls = '') => h('button.btn.small' + cls, { type: 'button', disabled: !on, onclick: fn }, label);
      const give = cut != null ? h('div.sh-give', {}, h('span.small.muted', {}, 'Donner « ' + short(tail) + ' » à :'),
        h('div.chips', {}, p.characters.map(c => { const ch = h('button.chip.pchip', { type: 'button', onclick: () => { const r = reassignPart(P(), id, cut, text.length, c.id); if (r) done(`Passage donné à ${c.name}.`); else toast('Ce passage est déjà à ' + c.name + '.'); } }, h('i.dot'), c.name); setCharColor(ch, c.color, c.color2); return ch; }),
          h('button.chip', { type: 'button', onclick: () => { if (reassignPart(P(), id, cut, text.length, 'action')) done('Passage mis en action.'); } }, 'Action'))) : null;
      acts.replaceChildren(...[
        cut == null ? h('p.small.muted', {}, 'Touchez le mot où couper : le morceau avant passe en clair, le morceau après en gras.') : null,
        cut != null ? h('div.sh-row', {},
          btn(nb.up ? `↑ « ${short(head)} » → réplique d'au-dessus (${nameOf(nb.upWho)})` : '↑ Pas de réplique au-dessus', () => { if (moveHeadUp(P(), id, cut)) done('Début envoyé à la réplique d\'au-dessus.'); }, !!nb.up),
          btn(nb.down ? `↓ « ${short(tail)} » → réplique d'en dessous (${nameOf(nb.downWho)})` : '↓ Pas de réplique en dessous', () => { if (moveTailDown(P(), id, cut)) done('Fin envoyée à la réplique d\'en dessous.'); }, !!nb.down),
          btn('✂ Couper en deux répliques', () => { const nid = splitAt(P(), id, cut); if (nid) { done('Réplique coupée : choisissez qui dit la suite.'); setTimeout(() => { const f = root.querySelector(`[data-id="${nid}"] textarea`); const ne = P().elements.find(x => x.id === nid); if (f && ne?.type === 'character') { f.focus(); showAc(ne, f, true); } }, 80); } })) : null,
        give].filter(Boolean));
    };
    draw();
    const ta = h('textarea.inp.sh-ta', { rows: 4, value: text, 'aria-label': 'Texte de la réplique' });
    const isAct = e.type === 'action' && e.cat === 'action', isReact = e.type === 'dialogue' && e.cat === 'reaction';
    const reactor = isReact ? (() => { const els = p.elements; let c = els.indexOf(e) - 1; while (['paren', 'dialogue'].includes(els[c]?.type)) c--; return els[c]?.type === 'character' ? els[c].charId : null; })() : null;
    // REACT sans personnage au-dessus : on demande qui réagit
    const askReactor = () => {
      if (!p.characters.length) return toast('Ajoutez d\'abord un personnage.');
      dlg?.querySelector('.modal-actions button')?.click();
      actionSheet('Qui réagit ?', short(text), p.characters.map(c => ({ label: c.name, icon: 'users', run: () => {
        const els = P().elements, i = els.findIndex(x => x.id === id), x = els[i]; if (!x) return;
        els.splice(i, 0, el('character', '', { charId: c.id })); x.type = 'dialogue'; x.cat = 'reaction'; delete x.who; delete x.was;
        change({ structural: true }); render(); toast(`Réaction de ${c.name}.`);
      } })));
    };
    const who = b.speaker ? charOf(b.speaker) : isAct && e.who ? charOf(e.who) : null;
    const head = h('div.sh-head', {}, who ? (() => { const x = h('span.chip.pchip', {}, h('i.dot'), who.name); setCharColor(x, who.color, who.color2); return x; })() : h('span.chip', {}, e.type === 'action' ? 'Action' : 'Sans personnage'));
    const body = h('div.form.sheet', {},
      head,
      h('div.sh-sec', {}, h('b', {}, 'C\'est…'),
        h('div.seg.small.sh-cat', {}, [[null, 'Une réplique'], ['action', 'Une action'], ['reaction', 'Une réaction']].map(([k, l]) =>
          h('button', { type: 'button', class: (e.cat || null) === k ? 'on' : '', onclick: () => {
            // ACT ou REACT : la fenêtre se rouvre tout de suite sur « Qui ? » pour choisir le personnage
            if (categorize(P(), id, k)) { done(k ? `Classée en ${CAT_LABEL[k].toLowerCase()} : choisissez qui.` : 'Redevenue une réplique.'); if (k) setTimeout(() => openSheet(id), 120); }
            else if (k === 'reaction') askReactor();
          } }, l))),
        h('p.small.muted', {}, 'Action : ce qui se passe (indication). Réaction : ce que fait le personnage sans parler. Les deux passent en italique.')),
      isAct || isReact ? h('div.sh-sec.sh-who', {}, h('b', {}, isAct ? 'Qui fait l\'action ?' : 'Qui réagit ?'),
        h('div.chips', {}, p.characters.map(c => { const on = (isAct ? e.who : reactor) === c.id; const ch = h('button.chip.pchip', { type: 'button', class: on ? 'on' : '', onclick: () => {
            if (isAct) { e.who = c.id; done(`Action de ${c.name}.`); }
            else if (setReactor(P(), id, c.id)) done(`Réaction de ${c.name}.`); else done(`Réaction de ${c.name}.`);
          } }, h('i.dot'), c.name, on ? ' ✓' : ''); setCharColor(ch, c.color, c.color2); return ch; }),
          isAct ? h('button.chip', { type: 'button', class: e.who ? '' : 'on', onclick: () => { delete e.who; done('Action sans personnage.'); } }, 'Personne en particulier') : null),
        h('p.small.muted', {}, isAct ? 'Son prénom s\'affiche au-dessus de l\'action, à sa couleur, et dans la marge du PDF.' : 'Son prénom s\'affiche au-dessus de la réaction : chaque comédien voit qui réagit.')) : null,
      h('div.sh-sec', {}, h('b', {}, 'Couper et déplacer'), wordsBox, acts),
      h('details.sh-sec', {}, h('summary', {}, h('b', {}, 'Réécrire la réplique')), ta,
        h('div.sh-row', {}, h('button.btn.small.primary', { type: 'button', onclick: () => { const v = ta.value.trim(); if (!v) return toast('Texte vide : utilisez « Effacer la réplique ».'); e.text = v; done('Réplique réécrite.'); } }, 'Enregistrer le texte'))),
      h('div.sh-row.sh-end', {},
        canMerge(id) ? h('button.btn.small', { type: 'button', onclick: () => { if (mergeWithPrevious(P(), id)) done('Répliques recollées.'); } }, '⤒ Recoller à la réplique d\'avant') : null,
        h('button.btn.small.ghost-danger', { type: 'button', onclick: async () => { if (!(await confirmBox('Effacer cette réplique ?', `« ${short(text)} »${who ? ' — ' + who.name : ''}. Annulable avec la flèche ↶.`, 'Effacer', true))) return; deleteBlock(P(), id); done('Réplique effacée.'); } }, icon('trash', 14), h('span', {}, 'Effacer la réplique'))));
    modal(e.type === 'action' ? 'Action' : 'Réplique', body, [{ label: 'Fermer', value: null }]);
    dlg = [...document.querySelectorAll('dialog.modal')].pop();
  }

  // --- Mode « Sélectionner »
  function textIdOf(rowEl) {
    const els = P().elements; let i = els.findIndex(x => x.id === rowEl?.dataset.id);
    if (i < 0) return null;
    while (['character', 'paren'].includes(els[i]?.type)) i++;
    return ['dialogue', 'action'].includes(els[i]?.type) ? els[i].id : null;
  }
  function paintPicked() {
    const els = P().elements;
    root.querySelectorAll('.row').forEach(r => { const id = textIdOf(r); r.classList.toggle('picked', !!id && selected.has(id) && (r.dataset.id === id || ['character', 'paren'].includes(els.find(x => x.id === r.dataset.id)?.type))); });
    if (!catbar) return;
    const n = selected.size;
    catbar.querySelector('.cb-n').textContent = n ? `${n} sélectionnée${n > 1 ? 's' : ''}` : 'Touchez les répliques à classer';
    catbar.querySelectorAll('.cb-act').forEach(b => b.disabled = !n);
  }
  function applyCat(cat) {
    const p = P(); let n = 0, refused = 0;
    for (const id of selected) { if (categorize(p, id, cat)) n++; else if (cat === 'reaction' && p.elements.find(x => x.id === id)?.type === 'action') refused++; }
    selected.clear();
    if (n) { change({ structural: true }); render(); }
    paintPicked();
    toast(n ? `${n} ${n > 1 ? 'passages classés' : 'passage classé'} en ${cat ? CAT_LABEL[cat].toLowerCase() : 'réplique'}${cat ? ' (italique)' : ''}.` : 'Rien à changer.');
    if (refused) toast(`${refused} action${refused > 1 ? 's' : ''} sans personnage au-dessus : laissée${refused > 1 ? 's' : ''} telle${refused > 1 ? 's' : ''} quelle${refused > 1 ? 's' : ''}.`);
  }
  function onPick(ev) {
    if (!selecting) return;
    const r = ev.target.closest?.('.row'); if (!r) return;
    ev.preventDefault(); ev.stopPropagation();
    const id = textIdOf(r); if (!id) return;
    if (selected.has(id)) selected.delete(id); else selected.add(id);
    paintPicked();
  }
  root.addEventListener('click', onPick, true);

  // --- Appui long sur une ligne (pas celle qu'on est en train d'écrire) : dupliquer / supprimer
  // numéro de plan : tapé par l'auteur, jamais recalculé ; l'appli propose le suivant
  function editShot(e) {
    const p = P();
    const v = window.prompt('Numéro de plan (ex. 7, 14 bis). Laisser vide pour l\'enlever.', e.shot || nextShot(p.elements));
    if (v == null) return;
    const t = v.replace(/^\[|\]$/g, '').trim();
    if (t) e.shot = t; else delete e.shot;
    change({ structural: true }); render();
    const msg = shotIssues(p.elements).get(e.id);
    if (msg) toast(msg + ' Rien n\'est renuméroté : à toi de voir.', { ms: 5000 });
  }
  // personnage du prénom au-dessus d'une réplique
  function cueChar(e) { const els = P().elements; let k = els.indexOf(e) - 1; while (['paren', 'dialogue'].includes(els[k]?.type)) k--; return els[k]?.type === 'character' ? P().characters.find(c => c.id === els[k].charId) : null; }
  // REACT : choisir qui réagit
  function pickReactor(e) {
    const p = P(), cur = cueChar(e);
    const t = String(e.text || '').replace(/\s+/g, ' ').trim();
    actionSheet('Qui réagit ?', t.length > 60 ? t.slice(0, 58) + '…' : t, p.characters.map(c => ({ label: c.name + (cur?.id === c.id ? ' ✓' : ''), icon: 'users', run: () => { if (setReactor(P(), e.id, c.id)) { change({ structural: true }); render(); } toast(`Réaction de ${c.name}.`); } })));
  }
  // ACT : choisir le personnage qui fait l'action
  function pickActor(e) {
    const p = P();
    const t = String(e.text || '').replace(/\s+/g, ' ').trim();
    actionSheet('À qui est cette action ?', t.length > 60 ? t.slice(0, 58) + '…' : t, [
      ...p.characters.map(c => ({ label: c.name + (e.who === c.id ? ' ✓' : ''), icon: 'users', run: () => { e.who = c.id; change({}); render(); toast(`Action de ${c.name}.`); } })),
      e.who ? { label: 'Personne en particulier', icon: 'x', run: () => { delete e.who; change({}); render(); toast('Action sans personnage.'); } } : null]);
  }
  function quickMenu(id) {
    const p = P(), els = p.elements;
    let e = els.find(x => x.id === id); if (!e) return;
    const a = document.activeElement; if (a?.closest?.('.script') === root) { const cur = els.find(x => x.id === a.closest('.row')?.dataset.id); if (cur) commitField(cur, a); a.blur(); }
    closeAc(); hideSel();
    const short = (t) => { t = String(t || '').replace(/\s+/g, ' ').trim(); return t.length > 60 ? t.slice(0, 58) + '…' : t; };
    const after = (msg, focusId) => { change({ structural: true }); render(); toast(msg); if (focusId) setTimeout(() => root.querySelector(`.row[data-id="${focusId}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 60); };
    // nouvelle ligne CAM (mouvement de caméra), juste après la réplique / l'action / l'en-tête de scène
    const addCam = async (afterId) => {
      const CAMS = ['Plan large', 'Plan serré', 'Gros plan', 'Travelling avant', 'Travelling arrière', 'Panoramique', 'Caméra portée', 'Plan fixe', 'Contrechamp', 'Plongée', 'Contre-plongée'];
      const inp = h('input.inp', { name: 'cam', placeholder: 'Ex. : Travelling avant lent sur Flore', autocomplete: 'off', 'aria-label': 'Mouvement de caméra' });
      const chips = h('div.cam-chips', {}, ...CAMS.map(c => h('button.chip', { type: 'button', onclick: () => { inp.value = inp.value.trim() ? inp.value.trim() + ', ' + c.toLowerCase() : c; inp.focus(); } }, c)));
      const isScene = P().elements.find(x => x.id === afterId)?.type === 'scene';
      let where = 'below';
      const segb = (w, l) => h('button', { type: 'button', class: w === where ? 'on' : '', onclick: (ev) => { where = w; ev.currentTarget.parentNode.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === ev.currentTarget)); } }, l);
      const pos = isScene ? null : h('div.seg.small.cam-pos', { role: 'group', 'aria-label': 'Position' }, segb('above', '↑ Au-dessus de la ligne'), segb('below', '↓ En dessous'));
      const v = await modal('Mouvement de caméra', h('div.form', {}, h('p.small.muted', {}, 'Ajouté en ligne CAM. Visible dans la version technique, masqué pour les comédiens.'), pos, inp, chips),
        [{ label: 'Annuler', value: null }, { label: 'Ajouter', primary: true, collect: d => d.querySelector('[name=cam]').value.trim() }]);
      if (!v) return;
      const q = P(), b = q.elements[0]?.id === afterId || q.elements.find(x => x.id === afterId)?.type === 'scene' ? null : blockOf(q, afterId);
      const at = b ? (where === 'above' ? b.start : b.end + 1) : q.elements.findIndex(x => x.id === afterId) + 1;
      const c = el('cam', v.replace(/^cam\s*[—:-]\s*/i, ''));
      q.elements.splice(at, 0, c);
      after(version() === 'actors' ? 'Mouvement de caméra ajouté (visible en version Technique).' : 'Mouvement de caméra ajouté.', c.id);
    };
    // nouvelle réplique (prénom + texte vide) juste après : on choisit qui parle, puis on écrit
    const addLine = (afterId) => {
      const q = P();
      const put = (ch) => {
        if (!ch) return;
        const els = q.elements, i = els.findIndex(x => x.id === afterId);
        const at = els[i]?.type === 'scene' ? i + 1 : unitRange(els, i)[1] + 1;
        const d = el('dialogue', '');
        els.splice(at, 0, el('character', '', { charId: ch.id }), d);
        change({ structural: true }); render(); focus(d.id);
        setTimeout(() => root.querySelector(`.row[data-id="${d.id}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 60);
        toast(`Réplique de ${ch.name} ajoutée : écrivez le texte.`);
      };
      actionSheet('Qui parle ?', 'La nouvelle réplique est ajoutée juste en dessous.', [
        ...q.characters.map(c => ({ label: c.name, icon: 'users', run: () => put(c) })),
        { label: 'Nouveau personnage…', icon: 'plus', run: async () => {
          const n = await modal('Nouveau personnage', h('input.inp', { name: 'n', autocomplete: 'off', placeholder: 'Prénom', 'aria-label': 'Prénom' }), [{ label: 'Annuler', value: null }, { label: 'Ajouter', primary: true, collect: d => d.querySelector('[name=n]').value.trim() }]);
          if (n) put(addCharacter(q, n, { provisional: q.nameKind === 'provisoire' }));
        } },
      ]);
    };
    if (e.type === 'scene') {
      const s = scenesOf(p).find(x => x.id === e.id), n = s ? s.end - s.start : 0;
      return actionSheet('Scène', displayText(p, e) || 'Scène sans titre', [
        { label: 'Ajouter une réplique', icon: 'plus', run: () => addLine(e.id) },
        { label: 'Ajouter un mouvement de caméra', icon: 'video', run: () => addCam(e.id) },
        { label: 'Dupliquer la scène', icon: 'plus', run: () => { const nid = duplicateScene(P(), e.id); if (nid) after('Scène dupliquée (la copie est juste après).', nid); } },
        { label: 'Supprimer la scène', icon: 'trash', danger: true, run: async () => {
          if (!(await confirmBox('Supprimer cette scène ?', `${displayText(p, e) || 'Scène'} et tout son contenu (${n} élément${n > 1 ? 's' : ''}). Annulable avec la flèche ↶.`, 'Supprimer', true))) return;
          if (deleteScene(P(), e.id)) after('Scène supprimée.');
        } },
      ]);
    }
    const orig = e;
    if (['character', 'paren'].includes(e.type)) { let j = els.indexOf(e); while (['character', 'paren'].includes(els[j]?.type)) j++; if (els[j]?.type === 'dialogue') e = els[j]; }
    const b = blockOf(p, e.id);
    const who = b?.speaker ? p.characters.find(c => c.id === b.speaker) : null;
    const kind = e.type === 'dialogue' ? 'la réplique' : e.type === 'action' ? 'l\'action' : e.type === 'transition' ? 'la transition' : 'la ligne';
    const title = e.type === 'dialogue' ? `Réplique${who ? ' de ' + who.name : ''}` : TYPE_LABELS[e.type] || 'Ligne';
    actionSheet(title, short(displayText(p, e)), [
      { label: 'Ajouter une réplique', icon: 'plus', run: () => addLine(orig.id) },
      { label: 'Ajouter un mouvement de caméra', icon: 'video', run: () => addCam(e.id) },
      { label: 'Déplacer ' + kind + '…', icon: 'grip', run: () => startMove(orig.id) },
      { label: 'Dupliquer ' + kind, icon: 'plus', run: () => { const nid = duplicateBlock(P(), e.id); if (nid) after('Copie ajoutée juste en dessous.', nid); } },
      { label: 'Copier le texte', icon: 'file', run: async () => { try { await navigator.clipboard.writeText(e.text || ''); toast('Texte copié.'); } catch { toast('Copie impossible ici.', { kind: 'err' }); } } },
      { label: orig.shot ? `Numéro de plan [${orig.shot}]…` : 'Numéro de plan…', icon: 'hash', run: () => editShot(orig) },
      orig.type === 'action' && orig.cat === 'action' ? { label: 'À qui est cette action ?', icon: 'users', run: () => pickActor(orig) } : null,
      orig.type === 'action' && !orig.cat ? { label: 'En faire une ligne Cam', icon: 'video', run: () => { setType(orig.id, 'cam'); } } : null,
      ['dialogue', 'action'].includes(e.type) ? { label: 'Plus d\'options…', icon: 'dots', run: () => openSheet(e.id) } : null,
      { label: 'Supprimer ' + kind, icon: 'trash', danger: true, run: () => { if (deleteBlock(P(), e.id)) after(({ dialogue: 'Réplique supprimée', action: 'Action supprimée', transition: 'Transition supprimée' }[e.type] || 'Ligne supprimée') + '. Annulable avec la flèche ↶.'); } },
    ]);
  }
  onLongPress(root, (ev) => {
    const r = ev.target.closest?.('.row'); if (!r || selecting) return;
    r.classList.add('lp-hold'); setTimeout(() => r.classList.remove('lp-hold'), 400);
    quickMenu(r.dataset.id);
  }, { skip: (ev) => selecting || !ev.target.closest?.('.row') || ev.target.closest('button, .rowbar, .ac, .cattag') || (ev.target === document.activeElement) });
  function selectMode(on) {
    if (on === selecting) return;
    selecting = on; selected.clear();
    root.classList.toggle('selecting', on);
    document.body.classList.toggle('selecting', on);
    catbar?.remove(); catbar = null;
    if (on) {
      const a = document.activeElement; if (a?.closest?.('.script') === root) a.blur();
      closeAc(); hideSel();
      const b = (cat, label, cls = '') => h('button.btn.small.cb-act' + cls, { type: 'button', onclick: () => applyCat(cat) }, label);
      catbar = h('div.catbar', { role: 'toolbar', 'aria-label': 'Classer la sélection' },
        h('span.cb-n'),
        h('div.cb-btns', {}, b('action', 'Action', '.cb-i'), b('reaction', 'Réaction', '.cb-i'), b(null, 'Réplique'),
          h('button.btn.small.primary', { type: 'button', onclick: () => selectMode(false) }, 'Terminé')));
      document.body.append(catbar);
    }
    paintPicked();
    document.dispatchEvent(new CustomEvent('sv-selectmode', { detail: on }));
  }

  // « Couper ici » : coupe la réplique au curseur, puis propose de choisir qui dit la suite
  function splitHere() {
    const t = document.activeElement;
    if (!t || t.closest?.('.script') !== root) return toast('Placez le curseur dans une réplique, à l\'endroit où couper.');
    const e = P().elements.find(x => x.id === t.closest('.row')?.dataset.id);
    if (!e || !['dialogue', 'action'].includes(e.type)) return toast('Placez le curseur dans une réplique ou une action.');
    commitField(e, t);
    const pos = t.selectionStart;
    const id = splitAt(P(), e.id, pos);
    if (!id) return toast('Placez le curseur au milieu du texte, là où la réplique doit être coupée.');
    t.value = e.text;
    change({ structural: true }); render();
    const ne = P().elements.find(x => x.id === id);
    toast(ne?.type === 'character' ? 'Réplique coupée : choisissez qui dit la suite.' : 'Action coupée en deux.');
    setTimeout(() => { const f = root.querySelector(`[data-id="${id}"] textarea`); if (f) { f.focus({ preventScroll: true }); if (ne?.type === 'character') showAc(ne, f, true); reveal(f.closest('.row')); [350, 700].forEach(ms => setTimeout(() => reveal(f.closest('.row')), ms)); } }, 60);
  }

  return {
    el: root, render, focus, splitHere, selectMode, get selecting() { return selecting; },
    openSheet() { const t = document.activeElement; const id = t?.closest?.('.script') === root ? t.closest('.row')?.dataset.id : focusedId; const e = P().elements.find(x => x.id === id); if (!e) return toast('Touchez d\'abord une réplique.'); if (e.type === 'character') { const nx = P().elements[P().elements.indexOf(e) + 1]; if (nx) return openSheet(nx.type === 'paren' ? P().elements[P().elements.indexOf(e) + 2]?.id : nx.id); } if (!['dialogue', 'action'].includes(e.type)) return toast('Touchez une réplique ou une action.'); openSheet(e.id); }, setType: (t) => { const a = document.activeElement; const id = (a?.closest?.('.script') === root && a.closest('.row')?.dataset.id) || focusedId; return id ? setType(id, t) : newAfter(null, t); }, insertParen, addScene, newAfter,
    get focusedId() { return focusedId; },
    commitActive() { const t = document.activeElement; if (t?.closest?.('.script') === root) { const e = P().elements.find(x => x.id === focusedId); if (e) commitField(e, t); } },
    autosizeAll() { root.querySelectorAll('textarea').forEach(autosize); },
  };
}
