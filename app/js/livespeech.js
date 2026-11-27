// Dictée en direct avec le moteur de reconnaissance vocale du navigateur
// (Safari sur iPhone : moteur d'Apple, celui de la dictée / Notes ; Chrome : moteur de Google).
// Gratuit, fonctionne en 4G sans le Mac. Limites : en direct uniquement (pas de fichiers),
// pas d'horodatage par mot (on l'estime), ponctuation souvent absente.
const SR = typeof window !== 'undefined' ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;

export const liveAvailable = () => !!SR;

export class LiveDictation {
  constructor({ lang = 'fr-FR', onText, onError } = {}) {
    this.lang = lang; this.onText = onText; this.onError = onError;
    this.segments = [];          // { text, s, e } — s/e en secondes depuis le début
    this.active = false;
    this.restarts = 0;
  }
  now() { return (performance.now() - this.t0) / 1000; }
  start() {
    this.t0 = performance.now();
    this.active = true;
    this._session();
  }
  _session() {
    const r = new SR();
    r.lang = this.lang; r.continuous = true; r.interimResults = true; r.maxAlternatives = 1;
    const first = {};           // index -> instant où l'on a vu le résultat pour la 1re fois
    const done = new Set();
    this.interim = '';
    r.onresult = (ev) => {
      let interim = '';
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const res = ev.results[i];
        if (first[i] == null) first[i] = Math.max(0, this.now() - 0.6);   // le moteur répond avec un léger retard
        const text = res[0].transcript.trim();
        if (res.isFinal) {
          if (!done.has(i) && text) { done.add(i); this.segments.push({ text, s: first[i], e: this.now(), conf: res[0].confidence }); }
        } else interim += ' ' + text;
      }
      this.interim = interim.trim();
      this.onText?.(this.text(), this.interim);
    };
    r.onerror = (e) => {
      if (e.error === 'no-speech' || e.error === 'aborted') return;            // silence : on relance
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed' || e.error === 'audio-capture') { this.active = false; this.onError?.(e.error); }
    };
    r.onend = () => {
      // Le moteur s'arrête seul après un silence ou une durée limite : on relance tant que l'enregistrement continue.
      if (this.interim) { this.segments.push({ text: this.interim, s: Math.max(0, this.now() - 1.5), e: this.now(), conf: 0.5 }); this.interim = ''; }
      if (this.active) { this.restarts++; setTimeout(() => { if (this.active) { try { this._session(); } catch (err) { this.onError?.(String(err)); } } }, 120); }
      else this._resolveStop?.();
    };
    this.rec = r;
    r.start();
  }
  text() { return this.segments.map(s => s.text).join(' '); }
  stop() {
    this.active = false;
    return new Promise(res => {
      this._resolveStop = res;
      try { this.rec?.stop(); } catch { res(); }
      setTimeout(res, 2500);     // sécurité si le moteur ne rend pas la main
    }).then(() => toTranscript(this.segments, this.now()));
  }
}

// Segments horodatés -> mots horodatés (temps répartis selon la longueur des mots).
export function toTranscript(segments, duration) {
  const words = [];
  for (const seg of segments) {
    const toks = seg.text.split(/\s+/).filter(Boolean);
    if (!toks.length) continue;
    const span = Math.max(0.3 * toks.length, seg.e - seg.s);
    const s0 = Math.max(words.length ? words[words.length - 1].e + 0.05 : 0, seg.e - span);
    const total = toks.reduce((a, t) => a + t.length + 1, 0);
    let t = s0;
    toks.forEach((tok, i) => {
      const d = (seg.e - s0) * (tok.length + 1) / total;
      words.push({ w: ' ' + tok, s: +t.toFixed(3), e: +(t + d * 0.9).toFixed(3), p: seg.conf > 0 ? seg.conf : 0.9, segEnd: i === toks.length - 1 });
      t += d;
    });
  }
  return { words, duration, model: 'dictée du navigateur', live: true };
}
