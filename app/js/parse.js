// Transcription horodatée (mots) -> éléments de scénario.
// Règle d'or : on ne réécrit JAMAIS les phrases. On retire seulement les annonces
// (« Lucas. ») et les commandes vocales (« Action. … Fin action. »).
// Pur JS, sans DOM : testé sous Node (tests/parse.test.mjs).
import { el, norm, formatSceneHeading, defaultSettings, applyReplacements } from './model.js';

const END_RE = /[.!?…]["»)]*$/;
const PUNCT_ONLY = /^[\s.,!?…;:«»"'()-]+$/;
// Mots courts fréquents qui ne doivent pas être pris pour un prénom inconnu
const STOP = new Set(['oui', 'non', 'quoi', 'ok', 'okay', 'bon', 'bien', 'merci', 'salut', 'bonjour', 'bonsoir', 'attends', 'stop', 'pardon', 'hein', 'ah', 'oh', 'eh', 'bah', 'ben', 'voila', 'voilà', 'allez', 'viens', 'pourquoi', 'comment', 'jamais', 'toujours', 'rien', 'personne', 'super', 'parfait', 'exactement', 'vraiment', 'peut-etre', 'd\'accord', 'dacc', 'chut', 'tiens', 'regarde', 'ecoute', 'non merci', 'fin', 'action', 'scene']);

const semi = (a, b) => 12 * Math.log2(a / b);

function key(s) { return norm(s).replace(/[^a-z0-9' -]/g, '').replace(/\s+/g, ' ').trim(); }

// --- 1. Mots -> phrases, avec pauses mesurées ---------------------------------
export function toSentences(words, analysis) {
  const ws = [];
  for (const w of words) {
    const t = String(w.w ?? w.word ?? '').replace(/\s+/g, ' ');
    if (!t.trim()) continue;
    if (PUNCT_ONLY.test(t) && ws.length) { const l = ws[ws.length - 1]; l.raw += t; l.w += t.trim(); l.e = Math.max(l.e, w.e ?? w.end); continue; }
    ws.push({ w: t.trim(), raw: ws.length && !/^\s/.test(t) ? t : ' ' + t.trimStart(), s: w.s ?? w.start, e: w.e ?? w.end, p: w.p ?? w.probability ?? 1 });
  }
  // pause après chaque mot : silence réel mesuré dans l'audio entre les centres des deux mots
  for (let i = 0; i < ws.length; i++) {
    const a = ws[i], b = ws[i + 1];
    if (!b) { a.pauseAfter = 0; continue; }
    const gap = Math.max(0, b.s - a.e);
    if (analysis?.silences?.length) {
      const lo = (a.s + a.e) / 2, hi = (b.s + b.e) / 2;
      let best = 0;
      for (const [s, e] of analysis.silences) {
        if (e <= lo) continue; if (s >= hi) break;
        best = Math.max(best, Math.min(e, hi) - Math.max(s, lo));
      }
      a.pauseAfter = Math.max(best, Math.min(gap, best + 0.15));
    } else a.pauseAfter = gap;
  }
  const out = [];
  let cur = [];
  const flush = () => {
    if (!cur.length) return;
    out.push({ words: cur, text: joinWords(cur), s: cur[0].s, e: cur[cur.length - 1].e,
      pauseAfter: cur[cur.length - 1].pauseAfter });
    cur = [];
  };
  for (const w of ws) { cur.push(w); if (END_RE.test(w.w)) flush(); }
  flush();
  out.forEach((s, i) => { s.pauseBefore = i ? out[i - 1].pauseAfter : 0; s.f0 = analysis?.f0 ? analysis.f0(s.s, s.e) : null; });
  return out;
}

// --- 2. Reconnaissance des annonces et commandes ------------------------------
function buildLexicon(project, settings) {
  const names = [];
  for (const c of project.characters) for (const n of [c.name, ...(c.aliases || [])]) if (key(n)) names.push({ k: key(n), id: c.id, n: key(n).split(' ').length });
  names.sort((a, b) => b.n - a.n);
  const cmd = {};
  for (const [k, list] of Object.entries(settings.commands)) cmd[k] = list.map(key).sort((a, b) => b.length - a.length);
  const parens = settings.parens.map(key);
  return { names, cmd, parens };
}

// Retourne { id, rest, strength, punct } si la phrase commence par un prénom de personnage.
function matchName(lex, sent) {
  const tokens = sent.words.map(w => key(w.w));
  for (const nm of lex.names) {
    if (tokens.length < nm.n) continue;
    if (tokens.slice(0, nm.n).join(' ') !== nm.k) continue;
    const last = sent.words[nm.n - 1];
    const punct = (last.w.match(/[.,:;!?…]+$/) || [''])[0];
    const restWords = sent.words.slice(nm.n);
    return { id: nm.id, punct, restWords, pause: last.pauseAfter || 0, alone: restWords.length === 0 };
  }
  return null;
}

function matchCommand(lex, sent, kinds) {
  const full = key(sent.text);
  for (const kind of kinds) for (const c of lex.cmd[kind] || []) {
    if (full === c) return { kind, restWords: [] };
    const n = c.split(' ').length;
    const tokens = sent.words.map(w => key(w.w));
    if (tokens.slice(0, n).join(' ') === c) {
      const last = sent.words[n - 1];
      const nextIsPlace = kind === 'scene' && /^(int|ext)/.test(tokens[n] || '');
      if (/[:.]$/.test(last.w) || (/,$/.test(last.w) && ((last.pauseAfter || 0) >= 0.25 || nextIsPlace))) return { kind, restWords: sent.words.slice(n) };
    }
  }
  return null;
}

export function joinWords(words) {
  return words.map(w => w.raw ?? ' ' + w.w).join('').replace(/\s+/g, ' ').trim();
}

function subSentence(sent, words) {
  if (!words.length) return null;
  return { ...sent, words, text: joinWords(words), s: words[0].s, pauseBefore: words === sent.words ? sent.pauseBefore : 0 };
}

const capitalize = t => t.replace(/^(\s*[«"(]?\s*)(\p{Ll})/u, (m, a, b) => a + b.toUpperCase());

// --- 3. Machine à états ----------------------------------------------------------
export function transcriptToScript(project, transcript, analysis = null, opts = {}) {
  const settings = { ...defaultSettings(), ...(project.settings || {}) };
  const charLabel = id => project.characters.find(c => c.id === id)?.name || '?';
  const lex = buildLexicon(project, settings);
  const sents = toSentences(transcript.live ? punctuateLive(transcript.words || [], project, settings) : (transcript.words || []), analysis);
  const segs = [];
  let reply = null;          // réplique en cours
  let mode = 'dialogue';
  let action = null;
  let expectHeading = false;
  const startReply = (id, how, sent, flags = []) => { reply = { t: 'reply', charId: id, how, parts: [], flags, s: sent?.s ?? 0, e: sent?.e ?? 0 }; segs.push(reply); };
  const addLine = (sent) => {
    if (!reply) startReply(opts.initialSpeaker || null, 'none', sent, []);
    const last = reply.parts[reply.parts.length - 1];
    if (last && last.t === 'line') last.sents.push(sent); else reply.parts.push({ t: 'line', sents: [sent] });
    reply.e = sent.e;
  };

  for (let i = 0; i < sents.length; i++) {
    const sent = sents[i];
    // --- mode action : on accumule jusqu'à « Fin action »
    if (mode === 'action') {
      const end = matchCommand(lex, sent, ['actionEnd']);
      const tailEnd = !end && lex.cmd.actionEnd.find(c => key(sent.text).endsWith(' ' + c));
      if (end) { mode = 'dialogue'; action = null; continue; }
      if (tailEnd) {
        const n = tailEnd.split(' ').length;
        const kept = subSentence(sent, sent.words.slice(0, sent.words.length - n));
        if (kept) action.sents.push(kept);
        mode = 'dialogue'; action = null; continue;
      }
      action.sents.push(sent); action.e = sent.e;
      continue;
    }
    if (expectHeading) {
      expectHeading = false;
      segs.push({ t: 'scene', text: formatSceneHeading(sent.text), s: sent.s, e: sent.e, raw: sent.text });
      reply = null; continue;
    }
    // « Intérieur cuisine, nuit. » dicté seul : c'est un en-tête de scène
    if (/^(int[ée]rieur|ext[ée]rieur)\b/i.test(sent.text.trim()) && sent.words.length <= 9) {
      segs.push({ t: 'scene', text: formatSceneHeading(sent.text), s: sent.s, e: sent.e, raw: sent.text });
      reply = null; continue;
    }
    const cmd = matchCommand(lex, sent, ['actionEnd', 'action', 'scene', 'transition', 'paren']);
    if (cmd) {
      const rest = subSentence(sent, cmd.restWords);
      if (cmd.kind === 'action') {
        mode = 'action'; action = { t: 'action', sents: rest ? [rest] : [], s: sent.s, e: sent.e }; segs.push(action); reply = null;
        // « Action. Lucas s'avance. Fin action. » : la fin peut être dans la même phrase
        if (rest) {
          const tailEnd = lex.cmd.actionEnd.find(c => key(rest.text).endsWith(' ' + c) || key(rest.text) === c);
          if (tailEnd) { const n = tailEnd.split(' ').length; const kept = subSentence(rest, rest.words.slice(0, rest.words.length - n)); action.sents = kept ? [kept] : []; mode = 'dialogue'; action = null; }
        }
        continue;
      }
      if (cmd.kind === 'actionEnd') continue; // « fin action » orpheline : ignorée
      if (cmd.kind === 'scene') {
        if (rest) segs.push({ t: 'scene', text: formatSceneHeading(rest.text), s: sent.s, e: sent.e, raw: rest.text });
        else expectHeading = true;
        reply = null; continue;
      }
      if (cmd.kind === 'transition') {
        const tr = rest || sents[++i];
        if (tr) segs.push({ t: 'transition', text: tr.text.replace(/[.]+$/, '').toUpperCase(), s: sent.s, e: tr.e });
        reply = null; continue;
      }
      if (cmd.kind === 'paren') {
        const pr = rest || sents[++i];
        if (pr) { if (!reply) startReply(null, 'none', sent, []); reply.parts.push({ t: 'paren', text: pr.text.replace(/[.]+$/, '').toLowerCase(), spoken: true, s: pr.s, e: pr.e }); }
        continue;
      }
    }
    // --- annonce de personnage ?
    const nm = matchName(lex, sent);
    if (nm) {
      const isCall = /[!?]/.test(nm.punct);                  // « Lucas ! » / « Lucas ? » = on l'appelle
      const strongAlone = nm.alone && !isCall;               // « Lucas. »
      // « Lucas, t'étais où ? » : Whisper met souvent une virgule après l'annonce.
      // C'est une annonce si une pause la précède (changement de rôle) ou la suit ; sinon c'est un vocatif.
      const turn = !reply || i === 0 || sent.pauseBefore >= 0.3;
      const prefix = !nm.alone && (/[.:]/.test(nm.punct) || ((nm.punct === ',' || nm.punct === '') && (nm.pause >= 0.35 || turn)));
      const weakPrefix = !nm.alone && nm.punct === ',' && !prefix && reply?.charId === nm.id; // « Lucas, … » dit par Lucas lui-même ?
      if (strongAlone || prefix || weakPrefix) {
        const flags = [];
        if (weakPrefix) flags.push({ kind: 'speaker', level: 'warn', msg: `« ${sent.words[0].w} » : annonce de personnage ou prénom dans la réplique ?`, candidates: [nm.id] });
        if (reply && reply.charId === nm.id && reply.parts.length && !flags.length) {
          // même personnage ré-annoncé : on continue sa réplique
        } else { startReply(nm.id, 'announced', sent, flags); reply.soft = !strongAlone && !/[.:]/.test(nm.punct); }
        const rest = subSentence(sent, nm.restWords);
        if (rest) handleLine(rest);
        continue;
      }
    }
    handleLine(sent);
  }

  function handleLine(sent) {
    const k = key(sent.text);
    // « Emma, un temps, j'étais… » : indication en tête de réplique
    if (reply && !reply.parts.some(p => p.t === 'line')) {
      const toks = sent.words.map(w => key(w.w));
      for (const pk of lex.parens) {
        const n = pk.split(' ').length;
        if (n < sent.words.length && toks.slice(0, n).join(' ') === pk && /[,.:;]$/.test(sent.words[n - 1].w)) {
          const pw = sent.words.slice(0, n);
          reply.parts.push({ t: 'paren', text: joinWords(pw).replace(/[,.:;]+$/, '').toLowerCase(), spoken: true, s: pw[0].s, e: pw[n - 1].e });
          sent = subSentence(sent, sent.words.slice(n));
          break;
        }
      }
    }
    // indication de jeu prononcée seule : « Un temps. »
    if (lex.parens.includes(k)) {
      const atStart = reply && !reply.parts.some(p => p.t === 'line');
      if (!reply) startReply(null, 'none', sent, []);
      reply.parts.push({ t: 'paren', text: sent.text.replace(/[.!…]+$/, '').trim().toLowerCase(), spoken: true, s: sent.s, e: sent.e, flag: atStart ? null : { kind: 'paren', level: 'info', msg: `« ${sent.text} » interprété comme indication de jeu.` } });
      return;
    }
    // un seul mot capitalisé, isolé par des pauses : prénom inconnu ?
    const nextS = sents[sents.indexOf(sent) + 1];
    const voiceChange = sent.f0 && nextS?.f0 && reply?.lastF0 && Math.abs(semi(nextS.f0, reply.lastF0)) >= 2;
    if (sent.words.length === 1 && /^\p{Lu}[\p{L}'-]+\.$/u.test(sent.words[0].w) && !STOP.has(k) && sent.pauseBefore >= 0.3 && sent.pauseAfter >= 0.15 && sent.pauseAfter <= 1.2 && voiceChange) {
      addLine(sent);
      const last = reply.parts[reply.parts.length - 1];
      last.flagUnknown = { kind: 'unknownName', level: 'warn', msg: `« ${sent.words[0].w} » : nouveau personnage annoncé ?`, name: sent.words[0].w.replace(/\.$/, '') };
      return;
    }
    addLine(sent);
    if (sent.f0) reply.lastF0 = sent.f0;
  }

  // --- 4. Profils de voix (hauteur médiane) à partir des répliques sûres --------
  const profiles = {};
  for (const r of segs) if (r.t === 'reply' && r.charId && r.how === 'announced' && !r.flags.length) {
    for (const p of r.parts) if (p.t === 'line') for (const s of p.sents) if (s.f0) (profiles[r.charId] ||= []).push(s.f0);
  }
  for (const c of project.characters) if (c.voice?.f0 && !profiles[c.id]) profiles[c.id] = [c.voice.f0];
  const prof = {};
  for (const [id, arr] of Object.entries(profiles)) { const v = [...arr].sort((a, b) => a - b); prof[id] = v[Math.floor(v.length / 2)]; }
  const closest = (f0, exclude) => {
    let best = null;
    for (const [id, m] of Object.entries(prof)) { if (id === exclude) continue; const d = Math.abs(semi(f0, m)); if (!best || d < best.d) best = { id, d }; }
    return best;
  };
  const ranked = (f0) => Object.entries(prof).sort((a, b) => Math.abs(semi(f0, a[1])) - Math.abs(semi(f0, b[1]))).map(x => x[0]);
  // annonces « avec virgule » : vérifiées par la voix (vocatif possible)
  for (const r of segs) if (r.t === 'reply' && r.soft && prof[r.charId]) {
    const f = r.parts.find(p => p.t === 'line')?.sents.find(s => s.f0)?.f0;
    if (!f) continue;
    const other = closest(f, r.charId);
    if (Math.abs(semi(f, prof[r.charId])) >= 3 && other && other.d + 1.5 < Math.abs(semi(f, prof[r.charId])))
      r.flags.push({ kind: 'speaker', level: 'warn', msg: `« ${charLabel(r.charId)}, … » : la voix ressemble plutôt à ${charLabel(other.id)}. Annonce ou prénom dans la réplique ?`, candidates: [r.charId, other.id] });
  }

  // --- 5. Prénom oublié : coupe une réplique si pause + voix d'un autre personnage
  const out = [];
  for (const seg of segs) {
    if (seg.t !== 'reply' || !seg.charId || Object.keys(prof).length < 2) { out.push(seg); continue; }
    let curr = { ...seg, parts: [] };
    out.push(curr);
    for (const part of seg.parts) {
      if (part.t !== 'line') { curr.parts.push(part); continue; }
      let line = { t: 'line', sents: [] };
      curr.parts.push(line);
      for (const s of part.sents) {
        const own = prof[curr.charId];
        if (line.sents.length && s.pauseBefore >= settings.splitGap && s.f0 && own) {
          const dOwn = Math.abs(semi(s.f0, own));
          const other = closest(s.f0, curr.charId);
          if (other && dOwn >= 2 && other.d + 1.5 <= dOwn) {
            curr = { t: 'reply', charId: other.id, how: 'voice', parts: [], s: s.s, e: s.e,
              flags: [{ kind: 'voice', level: 'warn', msg: 'Prénom non annoncé : changement de voix détecté après une pause. Personnage déduit de la hauteur de voix.', candidates: ranked(s.f0, null).slice(0, 3) }] };
            out.push(curr);
            line = { t: 'line', sents: [] };
            curr.parts.push(line);
          }
        }
        line.sents.push(s);
      }
    }
  }

  // --- 6. Réplique sans personnage : voix, puis contexte (alternance) -----------
  // les répliques déjà présentes avant la prise servent de contexte (alternance entre prises)
  const ctx = (opts.prevSpeakers || []).filter(Boolean).map(id => ({ charId: id }));
  const replies = [...ctx, ...out.filter(s => s.t === 'reply')];
  replies.forEach((r, idx) => {
    if (r.charId || idx < ctx.length) return;
    const f0s = r.parts.flatMap(p => p.t === 'line' ? p.sents.map(s => s.f0).filter(Boolean) : []);
    const prev = replies[idx - 1], prev2 = replies[idx - 2];
    let guess = null, why = '';
    if (f0s.length && Object.keys(prof).length) { const f = f0s.sort((a, b) => a - b)[Math.floor(f0s.length / 2)]; const c = closest(f, null); if (c && c.d < 2.5) { guess = c.id; why = 'd\'après la hauteur de voix'; } }
    if (!guess && prev2?.charId && prev?.charId && prev2.charId !== prev.charId) { guess = prev2.charId; why = 'd\'après l\'alternance du dialogue'; }
    r.charId = guess;
    r.flags.push({ kind: 'speaker', level: 'warn', msg: guess ? `Personnage non annoncé — proposition ${why}.` : 'Personnage non annoncé : à attribuer.', candidates: guess ? [guess] : [] });
  });

  // --- 7. Éléments --------------------------------------------------------------
  const recId = opts.recId || null;
  const elements = [];
  const srcOf = (sents) => ({ recId, t0: sents[0].s, t1: sents[sents.length - 1].e, original: sents.map(s => s.text).join(' ') });
  let prevSpeaker = null;
  for (const seg of out) {
    if (seg.t === 'scene') { elements.push(el('scene', seg.text, { src: { recId, t0: seg.s, t1: seg.e, original: seg.raw } })); prevSpeaker = null; continue; }
    if (seg.t === 'transition') { elements.push(el('transition', seg.text, { src: { recId, t0: seg.s, t1: seg.e } })); continue; }
    if (seg.t === 'action') {
      if (!seg.sents.length) continue;
      elements.push(el('action', capitalize(seg.sents.map(s => s.text).join(' ')), { src: srcOf(seg.sents) }));
      prevSpeaker = null; continue;
    }
    // réplique
    const lines = seg.parts.filter(p => p.t === 'line' && p.sents.length);
    if (!lines.length && !seg.parts.length) continue;
    const ch = el('character', '', { charId: seg.charId, src: { recId, t0: seg.s, t1: seg.e }, flags: [...seg.flags] });
    // silence long avant la réplique : suggestion (non imposée)
    const firstSent = lines[0]?.sents[0];
    elements.push(ch);
    if (firstSent && firstSent.pauseBefore >= settings.pauseLong && prevSpeaker) {
      elements.push(el('paren', 'long silence', { pending: true, src: { recId, t0: firstSent.s - firstSent.pauseBefore, t1: firstSent.s }, flags: [{ kind: 'pause', level: 'info', msg: `Silence de ${firstSent.pauseBefore.toFixed(1)} s mesuré avant la réplique.` }] }));
    }
    for (const part of seg.parts) {
      if (part.t === 'paren') {
        elements.push(el('paren', part.text, { src: { recId, t0: part.s, t1: part.e }, flags: part.flag ? [part.flag] : [] }));
        continue;
      }
      if (!part.sents.length) continue;
      // découpe aux silences mesurés à l'intérieur de la réplique
      let buf = [];
      const flushBuf = () => {
        if (!buf.length) return;
        const flags = [];
        const low = buf.flatMap(s => s.words).filter(w => w.p < 0.5).map(w => w.w);
        if (low.length) flags.push({ kind: 'lowconf', level: 'warn', msg: `Mots peu sûrs : ${low.slice(0, 6).join(', ')}` });
        const unk = buf.find(s => s.__unknown);
        if (unk) flags.push(unk.__unknown);
        elements.push(el('dialogue', capitalize(buf.map(s => s.text).join(' ')), { src: srcOf(buf), flags }));
        buf = [];
      };
      if (part.flagUnknown) part.sents[part.sents.length - 1].__unknown = part.flagUnknown;
      part.sents.forEach((s, j) => {
        if (j && s.pauseBefore >= settings.pauseShort) {
          flushBuf();
          const long = s.pauseBefore >= settings.pauseLong;
          elements.push(el('paren', long ? 'long silence' : 'un temps', { pending: true, src: { recId, t0: s.s - s.pauseBefore, t1: s.s }, flags: [{ kind: 'pause', level: 'info', msg: `Silence de ${s.pauseBefore.toFixed(1)} s mesuré dans l'audio.` }] }));
        }
        // pause à l'intérieur d'une phrase (sans ponctuation)
        let start = 0;
        s.words.forEach((w, wi) => {
          if (wi < s.words.length - 1 && w.pauseAfter >= settings.pauseShort) {
            const part1 = subSentence(s, s.words.slice(start, wi + 1)); part1.e = w.e;
            buf.push(part1); flushBuf();
            const long = w.pauseAfter >= settings.pauseLong;
            elements.push(el('paren', long ? 'long silence' : 'un temps', { pending: true, src: { recId, t0: w.e, t1: w.e + w.pauseAfter }, flags: [{ kind: 'pause', level: 'info', msg: `Silence de ${w.pauseAfter.toFixed(1)} s mesuré dans l'audio.` }] }));
            start = wi + 1;
          }
        });
        buf.push(start ? subSentence(s, s.words.slice(start)) : s);
      });
      flushBuf();
    }
    prevSpeaker = seg.charId;
  }
  // une indication placée en dernier dans une réplique n'a pas de sens : on la retire si c'est une suggestion
  for (let i = elements.length - 1; i >= 0; i--) {
    const e = elements[i], n = elements[i + 1];
    if (e.type === 'paren' && e.pending && (!n || !['dialogue'].includes(n.type))) elements.splice(i, 1);
  }
  // personnage sans aucune réplique (ex. annonce suivie d'une action) : retiré
  for (let i = elements.length - 1; i >= 0; i--) {
    const e = elements[i], n = elements[i + 1];
    if (e.type === 'character' && (!n || !['dialogue', 'paren'].includes(n.type))) elements.splice(i, 1);
  }
  // corrections définies par l'auteur (le texte d'origine reste dans src.original)
  if ((settings.replacements || []).length) for (const e of elements) if (e.type === 'dialogue' || e.type === 'action') e.text = applyReplacements(e.text, settings.replacements);
  const profilesOut = Object.fromEntries(Object.entries(prof).map(([k, v]) => [k, Math.round(v)]));
  return { elements, sentences: sents, profiles: profilesOut };
}

export function flaggedElements(elements) {
  return elements.filter(e => (e.flags || []).some(f => !f.resolved) || e.pending);
}

// --- Dictée du navigateur (moteur Apple / Google) : texte souvent SANS ponctuation.
// On rétablit seulement les frontières utiles (annonces, commandes) en ajoutant des points ;
// les mots eux-mêmes ne sont jamais modifiés.
const LINKERS = new Set(['avec', 'a', 'à', 'de', 'du', 'des', 'pour', 'et', 'chez', 'par', 'sur', 'que', 'qu', 'sans', 'contre', 'vers', 'le', 'la', 'les', 'un', 'une', 'ton', 'ta', 'tes', 'mon', 'ma', 'mes', 'son', 'sa', 'ses', 'dis', 'appelle', 'voir', 'vu', 'comme', 'ou', 'ni', 'au', 'aux', 'est', 'c\'est', 'connais', 'aime', 'pense', 'parle']);
const ARTICLES = new Set(['l', 'l\'', 'une', 'cette', 'en', 'd', 'd\'', 'de', 'l\'action', 'des', 'son', 'ton', 'mon', 'leur']);
const TIME_WORDS = ['jour', 'nuit', 'matin', 'soir', 'aube', 'crépuscule', 'midi', 'continu', 'tard'];
export function punctuateLive(words, project, settings = defaultSettings()) {
  const ws = words.map(w => ({ ...w }));
  const lex = buildLexicon(project, settings);
  const K = ws.map(w => key(w.w));
  const endP = (i) => i < 0 || /[.!?…:]$/.test(ws[i].w);
  const dot = (i) => { if (i >= 0 && i < ws.length && !/[.!?…:,;]$/.test(ws[i].w)) ws[i].w += '.'; };
  const nameAt = (i) => { for (const nm of lex.names) if (K.slice(i, i + nm.n).join(' ') === nm.k) return nm.n; return 0; };
  ws.forEach((w, i) => { if (w.segEnd) dot(i); });
  const isCmd = (j) => ['action', 'scene', 'scène', 'seine', 'transition', 'jeu', 'indication'].includes(K[j]) || (K[j] === 'fin' && K[j + 1] === 'action');
  let inAction = false;
  for (let i = 0; i < ws.length; i++) {
    // fin action
    if (K[i] === 'fin' && K[i + 1] === 'action') { dot(i - 1); dot(i + 1); i++; inAction = false; continue; }
    if (K[i] === 'action' && !ARTICLES.has(K[i - 1] || '')) { dot(i - 1); dot(i); inAction = true; continue; }
    if (inAction) continue;                                     // dans une action, les prénoms restent du texte
    if ((K[i] === 'scene' || K[i] === 'scène' || K[i] === 'seine') && endP(i - 1)) {
      dot(i);
      for (let j = i + 1; j < Math.min(ws.length, i + 10); j++) { if (TIME_WORDS.includes(K[j]) || nameAt(j)) { if (nameAt(j)) dot(j - 1); else dot(j); break; } }
      continue;
    }
    if ((K[i] === 'transition' || K[i] === 'jeu' || K[i] === 'indication') && endP(i - 1)) { dot(i); continue; }
    const n = nameAt(i);
    if (!n) continue;
    const last = i + n - 1;
    if (last + 1 >= ws.length) continue;                         // prénom final : réplique
    if (nameAt(last + 1)) continue;                              // « Lucas Emma… » : le 1er est un appel
    if (ws[last].segEnd && isCmd(last + 1)) continue;             // « …ton frère Lucas » puis « Action… »
    if (!endP(i - 1) && LINKERS.has(K[i - 1] || '')) continue;   // « avec Lucas » : dans la phrase
    if (/[!?]$/.test(ws[last].w)) continue;
    dot(i - 1); dot(last);
    // indication de jeu dite juste après le prénom : « Emma un temps j'étais… »
    for (const pk of lex.parens) {
      const m = pk.split(' ').length;
      if (K.slice(last + 1, last + 1 + m).join(' ') === pk && last + 1 + m < ws.length) { dot(last + m); break; }
    }
    i = last;
  }
  return ws;
}
