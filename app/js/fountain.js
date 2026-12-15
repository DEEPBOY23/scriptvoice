// Import / export Fountain (https://fountain.io) — sous-ensemble utile aux skits.
import { displayText, el, addCharacter, newProject, forVersion, reactRoles } from './model.js';

const HEADING_RE = /^(INT|EXT|EST|INT\.?\/EXT|EXT\.?\/INT|I\/E)[.\s]/i;

export function toFountain(p, { elements = p.elements, notes = false, titlePage = true } = {}) {
  const out = [];
  if (titlePage) {
    out.push(`Title: ${p.title || 'Sans titre'}`);
    if (p.author) out.push(`Author: ${p.author}`);
    if (p.contact) out.push(`Contact: ${p.contact.replace(/\n/g, '\n    ')}`);
    out.push('');
  }
  let prev = null;
  for (const e of elements) {
    if (e.pending) continue;
    const t = displayText(p, e);
    if (!t && e.type !== 'character') continue;
    const inDialogue = prev && ['character', 'paren', 'dialogue'].includes(prev.type) && ['paren', 'dialogue'].includes(e.type);
    if (!inDialogue && out.length && out[out.length - 1] !== '') out.push('');
    switch (e.type) {
      case 'scene':
        out.push(HEADING_RE.test(t) ? t : '.' + t);
        if (notes && p.sceneNotes?.[e.id]) out.push('', `[[${p.sceneNotes[e.id]}]]`);
        break;
      case 'character': out.push(/[a-zà-ÿ]/.test(t) ? '@' + t : t); break;
      case 'paren': out.push(t); break;
      case 'dialogue': out.push(e.cat ? t.split('\n').map(l => l.trim() ? `*${l}*` : l).join('\n') : t.replace(/\n\n+/g, '\n  \n')); break;   // réaction : italique Fountain
      case 'transition': out.push('> ' + t); break;
      case 'cam': out.push('!CAM — ' + t); break;
      default: {
        // action : forcer si la ligne ressemble à un personnage ou un en-tête
        const lines = t.split('\n');
        out.push(lines.map(l => e.cat && l.trim() ? `*${l}*` : (/^[^a-zà-ÿ]*[A-ZÀ-Ý][^a-zà-ÿ]*$/.test(l) || HEADING_RE.test(l)) ? '!' + l : l).join('\n'));
      }
    }
    prev = e;
  }
  if (notes && p.notes) out.push('', `[[NOTES DE RÉALISATION : ${p.notes}]]`);
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

export function fromFountain(text, base = {}) {
  const src = String(text).replace(/\r\n?/g, '\n').replace(/\/\*[\s\S]*?\*\//g, '');
  const p = newProject({ title: base.title || 'Import Fountain', nameKind: 'définitif' });
  let lines = src.split('\n');

  // Page de titre
  if (/^[A-Za-z ]+:/.test(lines[0] || '')) {
    let i = 0, key = null;
    const meta = {};
    for (; i < lines.length && lines[i].trim() !== ''; i++) {
      const m = lines[i].match(/^([A-Za-z ]+):\s*(.*)$/);
      if (m) { key = m[1].toLowerCase(); meta[key] = m[2]; }
      else if (key) meta[key] += (meta[key] ? '\n' : '') + lines[i].trim();
    }
    if (meta.title) p.title = meta.title.replace(/[_*]/g, '').trim();
    if (meta.author || meta.authors) p.author = (meta.author || meta.authors).trim();
    if (meta.contact) p.contact = meta.contact.trim();
    lines = lines.slice(i);
  }

  const blocks = [];
  let cur = [];
  for (const l of lines) {
    if (l.trim() === '' && l !== '  ') { if (cur.length) blocks.push(cur); cur = []; }
    else cur.push(l);
  }
  if (cur.length) blocks.push(cur);

  let lastSceneId = null;
  for (const raw of blocks) {
    const b = raw.map(l => l.replace(/\[\[[\s\S]*?\]\]/g, '').replace(/\s+$/, '')).filter((l, i, a) => l.trim() || a.length === 1);
    const noteMatch = raw.join('\n').match(/^\s*\[\[([\s\S]*)\]\]\s*$/);
    if (noteMatch) { if (lastSceneId) p.sceneNotes[lastSceneId] = noteMatch[1].trim(); continue; }
    if (!b.length || !b[0].trim()) continue;
    const first = b[0].trim();
    if (/^(#|=)/.test(first)) continue;                       // sections / synopsis ignorés
    if (/^\.[^.]/.test(first) || (b.length === 1 && HEADING_RE.test(first))) {
      const e = el('scene', first.replace(/^\./, '').replace(/\s*#[^#]+#\s*$/, '').toUpperCase());
      p.elements.push(e); lastSceneId = e.id; continue;
    }
    if (/^>/.test(first) && !/<$/.test(first)) { p.elements.push(el('transition', first.replace(/^>\s*/, ''))); continue; }
    if (b.length === 1 && /^[A-ZÀ-Ý\s.']+(TO|À|:)\s*:?$/.test(first) && /:$/.test(first)) { p.elements.push(el('transition', first)); continue; }
    const isChar = b.length > 1 && (first.startsWith('@') || (/^[^a-zà-ÿ]*[A-ZÀ-Ý][^a-zà-ÿ]*$/.test(first.replace(/\(.*\)$/, '')) && !first.startsWith('!')));
    if (isChar) {
      const m = first.replace(/^@/, '').replace(/\s*\^$/, '').match(/^(.*?)\s*(?:\(([^)]*)\))?$/);
      const c = addCharacter(p, m[1].trim(), { provisional: false });
      p.elements.push(el('character', '', { charId: c.id, ext: m[2] || '' }));
      let buf = [];
      const flush = () => { if (buf.length) { p.elements.push(el('dialogue', buf.join('\n'))); buf = []; } };
      for (const l of b.slice(1)) {
        const t = l.trim();
        if (/^\(.*\)$/.test(t)) { flush(); p.elements.push(el('paren', t.slice(1, -1))); }
        else buf.push(t);
      }
      flush();
      continue;
    }
    p.elements.push(el('action', b.map(l => l.replace(/^!/, '')).join('\n')));
  }
  return p;
}

// Texte simple à copier / envoyer, dans le format que l'appli relit au collage :
// « [7] CAM — … », prénom seul, « (ton) », « ACT : … », « REACT : … ». version : 'tech' ou 'actors' (sans Cam).
export function toScriptText(p, version = 'tech') {
  const els = forVersion(p.elements.filter(e => !e.pending), version);
  const roles = reactRoles(els);
  const out = [];
  const shot = (e) => (e.shot ? `[${e.shot}] ` : '');
  let pendingName = null;
  for (let i = 0; i < els.length; i++) {
    const e = els[i], t = displayText(p, e);
    if (!t && e.type !== 'character') continue;
    const inSpeech = ['paren', 'dialogue'].includes(e.type);
    if (!inSpeech) pendingName = null;
    if (e.type === 'character') { pendingName = shot(e) + t; continue; }
    if (inSpeech && roles.get(e.id) === 'mute') { out.push('', shot(e) + 'REACT : ' + t); continue; }
    if (inSpeech) {
      if (pendingName) { out.push('', pendingName); pendingName = null; }
      out.push(roles.get(e.id) === 'tone' ? `(${t})` : shot(e) + (e.type === 'paren' ? t : t));
      continue;
    }
    if (e.type === 'cam') out.push('', shot(e) + 'CAM — ' + t);
    else if (e.type === 'action') { const who = e.cat === 'action' && (p.characters.find(c => c.id === e.who)?.name || e.whoName); out.push('', shot(e) + (e.cat === 'action' ? (who ? `ACT (${who.toUpperCase()}) : ` : 'ACT : ') : '') + t); }
    else out.push('', shot(e) + t);
  }
  return out.join('\n').replace(/^\n+/, '') + '\n';
}
