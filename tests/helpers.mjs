// Fabrique une « transcription » horodatée synthétique :
//   "{f=120} Lucas. T'étais où ? [2.5] {f=210} Emma. Pourquoi ?"
//   [n]   = silence de n secondes (inscrit aussi dans analysis.silences)
//   {f=x} = hauteur de voix (Hz) à partir de ce point
export function synth(script) {
  const words = [], silences = [], pitch = [];
  let t = 0, f0 = 150;
  for (const tok of script.trim().split(/\s+/)) {
    let m;
    if ((m = tok.match(/^\[(\d+(?:\.\d+)?)\]$/))) { silences.push([t, t + +m[1]]); t += +m[1]; continue; }
    if ((m = tok.match(/^\{f=(\d+)\}$/))) { f0 = +m[1]; continue; }
    if (/^[?!:;]$/.test(tok) && words.length) { words[words.length - 1].w += ' ' + tok; continue; }
    const d = 0.08 * tok.length + 0.1;
    words.push({ w: ' ' + tok, s: t, e: t + d, p: tok.startsWith('~') ? 0.3 : 0.95 });
    pitch.push([t, t + d, f0]);
    t += d + 0.12;
  }
  words.forEach(w => { w.w = w.w.replace('~', ''); });
  const analysis = {
    silences,
    f0(s, e) {
      const v = pitch.filter(([a, b]) => b > s && a < e).map(x => x[2]).sort((a, b) => a - b);
      return v.length ? v[Math.floor(v.length / 2)] : null;
    },
  };
  return { transcript: { words, duration: t }, analysis };
}
