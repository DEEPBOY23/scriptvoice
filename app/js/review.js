// Vérification après transcription : UNE question à la fois, en langage simple, avec de gros boutons.
// Les outils avancés (texte, diviser, fusionner, indication) restent accessibles dans « Plus d'options ».
import { h, icon, toast, modal, setCharColor } from './ui.js';
import { el, displayText, addCharacter, charName } from './model.js';
import { store } from './store.js';

export function reviewItems(p) {
  return p.elements.filter(e => e.pending || (e.flags || []).some(f => !f.resolved));
}

function replyRange(p, idx) {
  let c = idx;
  while (c > 0 && ['dialogue', 'paren'].includes(p.elements[c].type)) c--;
  if (p.elements[c]?.type !== 'character') return null;
  let end = c;
  while (end + 1 < p.elements.length && ['dialogue', 'paren'].includes(p.elements[end + 1].type)) end++;
  return { c, end };
}

// Le type de question à poser pour un élément signalé
function kindOf(e) {
  if (e.pending) return 'pause';
  const f = (e.flags || []).find(f => !f.resolved);
  if (!f) return 'done';
  return { unknownName: 'unknown', speaker: 'speaker', voice: 'speaker', lowconf: 'words', paren: 'paren', scene: 'scene', pause: 'pause' }[f.kind] || 'other';
}

export function createReview({ getProject, change, onClose, onGoTo }) {
  const panel = h('aside.review', { 'aria-label': 'Vérification' });
  let curId = null, total = 0, first = true;
  let audio = null, audioUrl = null, audioRec = null, stopAt = null;

  async function loadAudio(recId) {
    if (audioRec === recId) return audio;
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    audio = null; audioRec = recId;
    const a = recId && await store.getAudio(recId);
    if (!a) return null;
    audioUrl = URL.createObjectURL(a.blob);
    audio = new Audio(audioUrl);
    audio.addEventListener('timeupdate', () => { if (stopAt != null && audio.currentTime >= stopAt) { audio.pause(); stopAt = null; } });
    return audio;
  }
  async function playSpan(recId, t0, t1) {
    const a = await loadAudio(recId);
    if (!a) return toast('Audio original introuvable sur cet appareil.');
    a.currentTime = Math.max(0, t0 - 0.4);
    stopAt = t1 + 0.4;
    a.play().catch(() => toast('Lecture impossible.'));
  }

  function close() { audio?.pause(); panel.classList.remove('open'); document.body.classList.remove('reviewing'); onClose?.(); }

  function open(id, { intro = false } = {}) {
    const items = reviewItems(getProject());
    if (!items.length) { toast('Rien à vérifier.'); return close(); }
    total = items.length; first = intro;
    curId = id && items.some(e => e.id === id) ? id : items[0].id;
    panel.classList.add('open'); document.body.classList.add('reviewing');
    render();
  }

  function render() {
    const p = getProject();
    const items = reviewItems(p);
    if (!items.length) {
      panel.replaceChildren(
        h('div.rv-head', {}, h('h3', {}, 'Vérification terminée'), h('button.icon-btn', { onclick: close, 'aria-label': 'Fermer' }, icon('x'))),
        h('div.rv-done', {}, icon('check', 32), h('p', {}, 'Tout est vérifié. Le scénario est prêt.')),
        h('button.btn.primary.rv-big', { onclick: close }, 'Revenir au scénario'));
      return;
    }
    total = Math.max(total, items.length);
    let pos = items.findIndex(e => e.id === curId);
    if (pos < 0) { pos = 0; curId = items[0].id; }
    const e = items[pos];
    const idx = p.elements.indexOf(e);
    const rr = replyRange(p, idx);
    const charEl = rr ? p.elements[rr.c] : null;
    const lines = rr ? p.elements.slice(rr.c + 1, rr.end + 1) : [];
    const dlg = e.type === 'dialogue' ? e : lines.find(l => l.type === 'dialogue' && !l.pending);
    const flag = (e.flags || []).find(f => !f.resolved) || {};
    const kind = kindOf(e);
    onGoTo?.(e.id);

    const done = total - items.length;
    const next = () => { curId = items[pos + 1]?.id || items[0]?.id; render(); };
    const resolve = (target = e) => {
      (target.flags || []).forEach(f => f.resolved = true);
      if (target.pending) target.pending = false;
      change({ structural: true });
      const rest = reviewItems(p);
      curId = rest[Math.min(pos, rest.length - 1)]?.id;
      render();
    };

    // --- extrait : la réplique concernée, au format scénario, avec réécoute
    const src = e.src || charEl?.src || {};
    const t0 = e.type === 'character' ? (lines[0]?.src?.t0 ?? src.t0) : src.t0;
    const t1 = e.type === 'character' ? (lines[lines.length - 1]?.src?.t1 ?? src.t1) : src.t1;
    const preview = h('div.rv-preview.sp', {}, rr
      ? [(() => { const d = h('div.p-char', {}, charEl.charId ? displayText(p, charEl) : '? ? ?'); setCharColor(d, p.characters.find(c => c.id === charEl.charId)?.color); return d; })(),
        lines.map(l => h('div', { class: (l.type === 'paren' ? 'p-paren' : 'p-dlg') + (l === e || (e.type === 'character' && l.type === 'dialogue') ? ' hl' : '') + (l.pending ? ' pend' : '') }, displayText(p, l)))]
      : h('div.p-action', {}, displayText(p, e)));
    const listen = src.recId != null && t0 != null
      ? h('button.btn.rv-play', { onclick: () => playSpan(src.recId, t0, t1 ?? t0 + 3) }, icon('play', 16), h('span', {}, 'Réécouter ce passage')) : null;

    // --- la question et ses réponses
    let question = '', why = '', answers = [];
    const big = (label, fn, { primary = false, color } = {}) => {
      const b = h('button.rv-answer', { class: primary ? 'primary' : '', onclick: fn }, color ? h('i.dot', { style: { background: color } }) : null, h('span', {}, label));
      return b;
    };
    if (kind === 'speaker') {
      question = 'Qui dit cette réplique ?';
      why = flag.kind === 'voice' ? 'Aucun prénom n\'a été annoncé ici, mais la voix a changé après une pause.' : 'Le prénom n\'a pas été entendu clairement.';
      const cands = (flag.candidates || []).filter(Boolean);
      const chars = [...p.characters].sort((a, b) => (cands.includes(b.id) ? 1 : 0) - (cands.includes(a.id) ? 1 : 0));
      answers = chars.map(c => big(c.name + (cands[0] === c.id ? ' · proposé' : ''), () => { charEl.charId = c.id; resolve(charEl); if (e !== charEl) resolve(e); }, { primary: cands[0] === c.id, color: c.color }));
      answers.push(big('+ Nouveau personnage', async () => {
        const name = await modal('Nouveau personnage', h('input.inp', { name: 'n', placeholder: 'Prénom', autocomplete: 'off' }), [{ label: 'Annuler', value: null }, { label: 'Créer', primary: true, collect: d => d.querySelector('[name=n]').value }]);
        if (name?.trim()) { const c = addCharacter(p, name, { provisional: p.nameKind === 'provisoire' }); charEl.charId = c.id; resolve(charEl); }
      }));
    } else if (kind === 'pause') {
      const sec = (flag.msg || '').match(/[\d.,]+ s/)?.[0] || '';
      question = `Un silence${sec ? ' de ' + sec : ''} a été mesuré ici. L'indiquer dans le scénario ?`;
      why = 'Rien n\'est ajouté sans votre accord.';
      answers = [big(`Oui, ajouter « (${e.text}) »`, () => resolve(), { primary: true }),
        big('Non, ne rien indiquer', () => { p.elements.splice(p.elements.indexOf(e), 1); change({ structural: true }); render(); })];
    } else if (kind === 'words') {
      question = 'Quelques mots ont peut-être été mal compris.';
      const doubt = (flag.msg || '').replace(/^.*?:\s*/, '');
      why = doubt ? `Mots incertains : ${doubt}. Corrigez le texte si besoin.` : 'Corrigez le texte si besoin.';
      const ta = h('textarea.inp.rv-text', { rows: 3, lang: 'fr', spellcheck: true, oninput: (ev) => { e.text = ev.target.value; change({ text: true }); } });
      ta.value = e.text;
      answers = [ta, big('C\'est correct', () => resolve(), { primary: true })];
    } else if (kind === 'unknown') {
      question = `« ${flag.name} » : un nouveau personnage qui prend la parole ?`;
      why = 'Ce mot a été prononcé seul, comme une annonce de prénom.';
      answers = [big(`Oui, créer ${String(flag.name).toUpperCase()}`, () => announce(p, dlg || e, flag), { primary: true }),
        big('Non, ça fait partie de la réplique', () => resolve())];
    } else if (kind === 'paren') {
      question = `« ${displayText(p, e)} » : c'est bien une indication de jeu ?`;
      why = 'Elle a été dite au milieu d\'une réplique.';
      answers = [big('Oui, c\'est une indication', () => resolve(), { primary: true }),
        big('Non, c\'est du dialogue', () => { e.type = 'dialogue'; e.text = e.text.charAt(0).toUpperCase() + e.text.slice(1) + '.'; resolve(); })];
    } else if (kind === 'scene') {
      question = 'Quel est l\'en-tête de cette nouvelle scène ?';
      why = 'Exemple : INT. CUISINE — NUIT';
      const inp = h('input.inp', { value: e.text || '', placeholder: 'INT. LIEU — JOUR', autocapitalize: 'characters', oninput: (ev) => { e.text = ev.target.value.toUpperCase(); change({ text: true }); } });
      answers = [inp, big('Valider', () => resolve(), { primary: true })];
    } else {
      question = 'Ce passage mérite un coup d\'œil.';
      why = flag.msg || '';
      answers = [big('C\'est bon', () => resolve(), { primary: true })];
    }

    panel.replaceChildren(...[
      h('div.rv-head', {},
        h('div', {}, h('h3', {}, 'Vérification'), h('span.muted.small', {}, `Passage ${pos + 1} sur ${items.length}`)),
        h('button.icon-btn', { onclick: close, 'aria-label': 'Fermer la vérification', title: 'Fermer (vous pourrez reprendre plus tard)' }, icon('x'))),
      h('div.rv-progress', {}, h('i', { style: { width: `${Math.round(done / total * 100)}%` } })),
      first ? h('p.rv-intro', {}, 'La transcription est dans le scénario. Quelques passages méritent un coup d\'œil — répondez simplement aux questions.') : null,
      h('p.rv-q', {}, question),
      why ? h('p.rv-why', {}, why) : null,
      preview, listen,
      h('div.rv-answers', {}, answers),
      h('div.rv-foot', {},
        h('button.btn.ghost', { onclick: next }, 'Passer pour l\'instant'),
        h('details.rv-more', {}, h('summary', {}, 'Plus d\'options'), advanced(p, e, rr, charEl, lines, dlg))),
    ].filter(Boolean));
    first = false;
  }

  function announce(p, d, flag) {
    const c = addCharacter(p, flag.name, { provisional: p.nameKind === 'provisoire' });
    const re = new RegExp(`^(.*?)\\b${String(flag.name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\.\\s*`, 'u');
    const m = d.text.match(re);
    const before = m ? m[1].trim() : '', after = m ? d.text.slice(m[0].length).trim() : d.text;
    const at = p.elements.indexOf(d);
    const add = [el('character', '', { charId: c.id }), el('dialogue', after, { src: d.src })];
    if (before) { d.text = before; p.elements.splice(at + 1, 0, ...add); } else p.elements.splice(at, 1, ...add);
    (d.flags || []).forEach(f => f.resolved = true);
    change({ structural: true }); toast(`${c.name} ajouté.`); render();
  }

  // Outils avancés : modifier le texte, ponctuation, diviser, fusionner, indication
  function advanced(p, e, rr, charEl, lines, dlg) {
    const box = h('div.form.rv-adv');
    if (dlg) {
      const ta = h('textarea.inp.rv-text', { rows: 3, lang: 'fr', oninput: (ev) => { dlg.text = ev.target.value; change({ text: true }); } });
      ta.value = dlg.text;
      box.append(h('label.fld-l', {}, h('span', {}, 'Texte de la réplique'), ta),
        h('div.chips', {}, ['.', '?', '!', '…'].map(m => h('button.chip', { onclick: () => { dlg.text = dlg.text.replace(/[\s.!?…,;:]*$/, '') + (m === '?' || m === '!' ? ' ' + m : m); change({ structural: true }); render(); } }, m)),
          h('button.chip', { onclick: () => {
            const at = ta.selectionStart;
            if (!at || at >= dlg.text.length) return toast('Placez d\'abord le curseur là où couper.');
            const a = dlg.text.slice(0, at).trim(), b = dlg.text.slice(at).trim();
            dlg.text = a;
            const other = p.characters.find(c => c.id !== charEl?.charId);
            const nc = el('character', '', { charId: other?.id || null, flags: [{ kind: 'speaker', level: 'warn', msg: 'Réplique divisée : vérifiez le personnage.', candidates: other ? [other.id] : [] }] });
            p.elements.splice(p.elements.indexOf(dlg) + 1, 0, nc, el('dialogue', b, { src: dlg.src ? { ...dlg.src } : undefined }));
            change({ structural: true }); curId = nc.id; render();
          } }, icon('scissors', 14), 'Couper ici')));
      if (dlg.src?.original && dlg.src.original.replace(/\s/g, '') !== dlg.text.replace(/\s/g, '')) box.append(h('p.rv-orig', {}, h('b', {}, 'Transcription d\'origine : '), dlg.src.original));
    }
    if (rr) {
      box.append(h('div.chips', {},
        h('select.inp', { 'aria-label': 'Ajouter une indication de jeu', onchange: (ev) => { const v = ev.target.value; if (!v || !dlg) return; p.elements.splice(p.elements.indexOf(dlg), 0, el('paren', v)); change({ structural: true }); render(); } },
          h('option', { value: '' }, '+ Indication de jeu…'), (p.settings.parens || []).map(x => h('option', { value: x }, `(${x})`))),
        lines.filter(l => l.type === 'paren').map(pr => h('button.chip', { onclick: () => { p.elements.splice(p.elements.indexOf(pr), 1); change({ structural: true }); render(); } }, icon('x', 12), displayText(p, pr)))));
      box.append(h('div.chips', {},
        h('button.chip', { onclick: () => {
          let pc = rr.c - 1; while (pc >= 0 && ['dialogue', 'paren'].includes(p.elements[pc].type)) pc--;
          if (pc < 0 || p.elements[pc].type !== 'character') return toast('Pas de réplique juste avant.');
          p.elements.splice(rr.c, 1); change({ structural: true }); toast(`Rattaché à ${charName(p, p.elements[pc].charId)}.`); render();
        } }, icon('merge', 14), 'Rattacher à la réplique précédente'),
        h('button.chip', { onclick: () => { if (p.elements[rr.end + 1]?.type !== 'character') return toast('Pas de réplique juste après.'); p.elements.splice(rr.end + 1, 1); change({ structural: true }); render(); } }, icon('merge', 14), 'Rattacher la suivante')));
    }
    return box;
  }

  return { el: panel, open, close, refresh: () => panel.classList.contains('open') && render(), get isOpen() { return panel.classList.contains('open'); } };
}
