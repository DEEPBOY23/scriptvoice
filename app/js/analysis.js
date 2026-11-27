// Analyse acoustique, indépendante du moteur de transcription. Pur JS (navigateur et Node).
//  - silences réels : énergie RMS par trame de 20 ms, seuil en dBFS réglable
//  - hauteur de voix (F0) : méthode YIN simplifiée, calculée à la demande sur un intervalle
export function analyzePCM(pcm, sr, { silenceDb = -42, minSilence = 0.25 } = {}) {
  const hop = Math.round(sr * 0.02);
  const n = Math.floor(pcm.length / hop);
  const db = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let j = i * hop, end = j + hop; j < end; j++) s += pcm[j] * pcm[j];
    db[i] = 10 * Math.log10(s / hop + 1e-12);
  }
  // seuil adaptatif : jamais en dessous du bruit de fond + 6 dB
  const sorted = Array.from(db).sort((a, b) => a - b);
  const floor = sorted[Math.floor(sorted.length * 0.1)] ?? -90;
  const peak = sorted[Math.floor(sorted.length * 0.95)] ?? -20;
  let thr = Math.max(silenceDb, floor + 6);
  if (thr > peak - 10) thr = peak - 10;   // enregistrement très bruité : rester sous la voix
  const silences = [];
  let start = -1;
  for (let i = 0; i <= n; i++) {
    const quiet = i < n && db[i] < thr;
    if (quiet && start < 0) start = i;
    if (!quiet && start >= 0) {
      const s = start * 0.02, e = i * 0.02;
      if (e - s >= minSilence) silences.push([+s.toFixed(2), +e.toFixed(2)]);
      start = -1;
    }
  }
  const cache = new Map();
  function f0(s, e) {
    const k = s.toFixed(2) + ':' + e.toFixed(2);
    if (cache.has(k)) return cache.get(k);
    const v = pitchOver(pcm, sr, s, e, db, thr);
    cache.set(k, v);
    return v;
  }
  return { silences, f0, threshold: thr, duration: pcm.length / sr };
}

function pitchOver(pcm, sr, s, e, db, thr) {
  const N = Math.round(sr * 0.032);
  const minLag = Math.floor(sr / 400), maxLag = Math.ceil(sr / 65);
  const a = Math.max(0, Math.floor(s * sr)), b = Math.min(pcm.length - N - maxLag, Math.floor(e * sr));
  if (b <= a) return null;
  const step = Math.max(Math.round(sr * 0.02), Math.floor((b - a) / 60));   // ≤ 60 trames par intervalle
  const vals = [];
  const d = new Float32Array(maxLag + 1);
  for (let st = a; st < b; st += step) {
    if (db[Math.floor(st / (sr * 0.02))] < thr + 6) continue;               // trames voisées seulement
    d[0] = 1;
    let run = 0;
    for (let tau = 1; tau <= maxLag; tau++) {
      let sum = 0;
      for (let j = 0; j < N; j++) { const x = pcm[st + j] - pcm[st + j + tau]; sum += x * x; }
      run += sum;
      d[tau] = run ? sum * tau / run : 1;
    }
    let tau = -1;
    for (let t = minLag; t <= maxLag; t++) {
      if (d[t] < 0.15) { while (t + 1 <= maxLag && d[t + 1] < d[t]) t++; tau = t; break; }
    }
    if (tau > 0) vals.push(sr / tau);
  }
  if (vals.length < 3) return null;
  vals.sort((x, y) => x - y);
  return vals[Math.floor(vals.length / 2)];
}
