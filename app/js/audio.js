// Enregistrement (MediaRecorder), décodage et analyse locale de l'audio.
import { store } from './store.js';
import { analyzePCM } from './analysis.js';

export function pickMime() {
  if (typeof MediaRecorder === 'undefined') return null;
  // Safari (iPhone, Mac) : le MP4/AAC est son format natif, plus fiable que son WebM récent.
  const safari = /Safari/.test(navigator.userAgent) && !/Chrome|Chromium|CriOS|Edg|Firefox|FxiOS/.test(navigator.userAgent);
  const order = safari ? ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'] : ['audio/webm;codecs=opus', 'audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm', 'audio/ogg;codecs=opus'];
  for (const m of order) {
    if (MediaRecorder.isTypeSupported?.(m)) return m;
  }
  return '';
}
export const extFor = (mime = '') => mime.includes('mp4') ? '.m4a' : mime.includes('ogg') ? '.ogg' : mime.includes('wav') ? '.wav' : mime.includes('mpeg') ? '.mp3' : '.webm';

export function canRecord() {
  return !!(navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined' && window.isSecureContext);
}

// Enregistreur : chaque seconde, le morceau est écrit dans IndexedDB.
// Si l'appli est coupée (appel, verrouillage, crash), l'audio déjà capté est récupéré au redémarrage.
export class Recorder {
  constructor(recId, { onLevel, onTick, onInterrupted } = {}) {
    this.recId = recId; this.onLevel = onLevel; this.onTick = onTick; this.onInterrupted = onInterrupted;
    this.parts = []; this.idx = 0; this.elapsed = 0; this.state = 'idle';
  }
  async start() {
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true, channelCount: 1 } });
    this.mime = pickMime();
    this.mr = new MediaRecorder(this.stream, this.mime ? { mimeType: this.mime, audioBitsPerSecond: 64000 } : undefined);
    this.mime = this.mr.mimeType || this.mime || 'audio/webm';
    this.mr.ondataavailable = (e) => {
      if (!e.data || !e.data.size) return;
      this.parts.push(e.data);
      store.putChunk(this.recId, this.idx++, e.data, { mime: this.mime, at: Date.now() }).catch(() => {});
    };
    this.stream.getAudioTracks()[0].onended = () => { if (this.state !== 'stopped') this._interrupt('Le micro a été coupé par le système.'); };
    this.mr.onerror = () => this._interrupt('Erreur de l\'enregistreur.');
    this.mr.start(1000);
    this.state = 'recording';
    this.t0 = performance.now();
    this._meter();
    this._wake();
    this.timer = setInterval(() => this.onTick?.(this.time()), 250);
  }
  time() { return this.elapsed + (this.state === 'recording' ? (performance.now() - this.t0) / 1000 : 0); }
  pause() { if (this.state !== 'recording') return; this.mr.pause(); this.elapsed = this.time(); this.state = 'paused'; }
  resume() { if (this.state !== 'paused') return; this.mr.resume(); this.t0 = performance.now(); this.state = 'recording'; }
  _interrupt(msg) { if (this.state === 'stopped') return; this.onInterrupted?.(msg); }
  async stop() {
    if (this.state === 'stopped') return null;
    const duration = this.time();
    this.state = 'stopped';
    clearInterval(this.timer);
    await new Promise(res => {
      if (this.mr.state === 'inactive') return res();
      this.mr.addEventListener('stop', res, { once: true });
      try { this.mr.stop(); } catch { res(); }
    });
    this.stream.getTracks().forEach(t => t.stop());
    this.ac?.close().catch(() => {});
    this.lock?.release().catch(() => {});
    await new Promise(r => setTimeout(r, 50));
    await store.takeChunks(this.recId);                   // morceaux devenus inutiles
    return { blob: new Blob(this.parts, { type: this.mime }), duration };
  }
  async _wake() { try { this.lock = await navigator.wakeLock?.request('screen'); } catch { /* facultatif */ } }
  _meter() {
    try {
      this.ac = new (window.AudioContext || window.webkitAudioContext)();
      // Safari peut créer le contexte audio « en pause » : sans ça, la forme d'onde resterait plate.
      if (this.ac.state !== 'running') this.ac.resume().catch(() => {});
      const src = this.ac.createMediaStreamSource(this.stream);
      const an = this.ac.createAnalyser(); an.fftSize = 1024; src.connect(an);
      const buf = new Float32Array(an.fftSize);
      const loop = () => {
        if (this.state === 'stopped') return;
        an.getFloatTimeDomainData(buf);
        let s = 0; for (const v of buf) s += v * v;
        this.onLevel?.(Math.sqrt(s / buf.length), this.state);
        requestAnimationFrame(loop);
      };
      loop();
    } catch { /* l'indicateur de niveau est facultatif */ }
  }
}

// Récupère les enregistrements interrompus (morceaux restés en base).
export async function recoverOrphans() {
  const out = [];
  for (const c of await store.orphanChunkRecs()) {
    const chunks = await store.takeChunks(c.recId);
    if (!chunks.length) continue;
    const blob = new Blob(chunks.map(x => x.blob), { type: chunks[0].mime });
    out.push({ recId: c.recId, blob, duration: chunks.length, at: chunks[0].at });
  }
  return out;
}

// Décode n'importe quel fichier audio/vidéo en PCM mono 16 kHz (pour l'analyse locale).
export async function decodeToPCM(blob, sr = 16000) {
  const buf = await blob.arrayBuffer();
  const AC = window.AudioContext || window.webkitAudioContext;
  const ac = new AC();
  let audio;
  try { audio = await new Promise((res, rej) => { const p = ac.decodeAudioData(buf, res, rej); if (p?.then) p.then(res, rej); }); }
  finally { ac.close?.().catch(() => {}); }
  const len = Math.ceil(audio.duration * sr);
  const off = new OfflineAudioContext(1, len, sr);
  const src = off.createBufferSource(); src.buffer = audio; src.connect(off.destination); src.start();
  const out = await off.startRendering();
  return { pcm: out.getChannelData(0), sr, duration: audio.duration };
}

export async function analyzeBlob(blob, settings) {
  const { pcm, sr, duration } = await decodeToPCM(blob);
  return { ...analyzePCM(pcm, sr, { silenceDb: settings.silenceDb }), duration };
}

export async function blobDuration(blob) {
  try { return (await decodeToPCM(blob, 8000)).duration; } catch { return null; }
}
