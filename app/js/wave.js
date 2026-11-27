// Forme d'onde défilante pendant l'enregistrement (comme Dictaphone) : preuve visuelle que le micro capte.
export function createWave() {
  const wrap = document.createElement('div');
  wrap.className = 'wave';
  const cv = document.createElement('canvas');
  const note = document.createElement('span');
  note.className = 'wave-note';
  wrap.append(cv, note);
  const BAR = 3, GAP = 2;
  let hist = [], last = 0, raf = 0, peakHold = 0;
  const color = () => getComputedStyle(wrap).getPropertyValue('--wave').trim() || '#e5484d';
  const dim = () => getComputedStyle(wrap).getPropertyValue('--wave-dim').trim() || '#888';

  function draw() {
    raf = 0;
    const dpr = window.devicePixelRatio || 1;
    const w = wrap.clientWidth, hgt = wrap.clientHeight;
    if (!w) return;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(hgt * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(hgt * dpr); }   // la taille affichée vient du CSS (100 %) : pas de boucle d'agrandissement
    const g = cv.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, hgt);
    const n = Math.floor(w / (BAR + GAP));
    const data = hist.slice(-n);
    const mid = hgt / 2;
    g.fillStyle = dim();
    g.fillRect(0, mid - 0.5, w, 1);
    data.forEach((d, i) => {
      const x = w - (data.length - i) * (BAR + GAP);
      // échelle perceptive : la voix normale remplit ~60 % de la hauteur
      const amp = Math.min(1, Math.sqrt(d.v) * 2.2);
      const bh = Math.max(2, amp * (hgt - 6));
      g.fillStyle = d.p ? dim() : color();
      g.beginPath();
      g.roundRect ? g.roundRect(x, mid - bh / 2, BAR, bh, 1.5) : g.rect(x, mid - bh / 2, BAR, bh);
      g.fill();
    });
  }
  const api = {
    el: wrap,
    push(v, paused = false) {
      const now = performance.now();
      peakHold = Math.max(peakHold, v);
      if (now - last < 50) return;               // 20 barres par seconde
      last = now;
      hist.push({ v: peakHold, p: paused }); peakHold = 0;
      if (hist.length > 600) hist = hist.slice(-400);
      wrap.classList.toggle('quiet', hist.length >= 60 && hist.slice(-60).every(d => d.v < 0.002 && !d.p));   // 3 s sans aucun son
      if (!raf) raf = requestAnimationFrame(draw);
    },
    note(t) { note.textContent = t || ''; wrap.classList.toggle('has-note', !!t); },
    reset() { hist = []; api.note(''); if (!raf) raf = requestAnimationFrame(draw); },
  };
  requestAnimationFrame(draw);
  return api;
}
