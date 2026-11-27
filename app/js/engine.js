// Client du serveur personnel (PC) : état réel, transcription par travaux, transfert de projets.
// Le moteur est interchangeable : l'appli n'attend que { words:[{w,s,e,p}], duration }.
import { prefs } from './store.js';
import { extFor } from './audio.js';

const listeners = new Set();
export const engineState = { online: false, ready: false, checked: false, model: null, models: [], error: null, url: '' };

export function serverUrl() { return (prefs.get('serverUrl') || '').replace(/\/+$/, ''); }
export function serverToken() { return prefs.get('serverToken') || ''; }
export function setServer(url, token) {
  if (url !== undefined) prefs.set('serverUrl', url.trim());
  if (token !== undefined) prefs.set('serverToken', token.trim());
  check();
}

// Lien d'appairage « …/#pair=JETON » affiché par le serveur
export async function initPairing() {
  const m = location.hash.match(/pair=([A-Za-z0-9_-]+)/);
  // Appli publiée (GitHub Pages) : le lien donne aussi l'adresse du PC, « &pc=https://mon-mac.local:8765 »
  const pc = location.hash.match(/[#&]pc=(https?:\/\/[A-Za-z0-9.:\[\]_-]+)/);
  if (pc) prefs.set('serverUrl', pc[1]);
  if (m) {
    prefs.set('serverToken', m[1]);
    history.replaceState(null, '', location.pathname + location.search + location.hash.replace(/[#&]?pair=[A-Za-z0-9_-]+/, '').replace(/[#&]?pc=[^&]*/, '').replace(/^#?$/, ''));
  }
  if (!serverUrl()) {
    // L'appli est-elle servie par le serveur SCRIPTVOICE lui-même ?
    try {
      const r = await fetch('/api/status', { cache: 'no-store' });
      if (r.ok && (await r.json()).app === 'scriptvoice') prefs.set('serverUrl', location.origin);
    } catch { /* appli servie ailleurs */ }
  }
}

export function onEngine(fn) { listeners.add(fn); return () => listeners.delete(fn); }
const emit = () => listeners.forEach(f => f(engineState));

async function fetchT(url, opts = {}, ms = 4000) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  try { return await fetch(url, { ...opts, signal: c.signal, cache: 'no-store' }); } finally { clearTimeout(t); }
}

export async function check() {
  const url = serverUrl();
  engineState.url = url;
  if (!url) { Object.assign(engineState, { online: false, ready: false, checked: true, error: 'Aucun serveur PC configuré.' }); emit(); return engineState; }
  try {
    const r = await fetchT(url + '/api/status');
    const j = await r.json();
    Object.assign(engineState, { online: true, ready: !!j.engineReady, model: j.defaultModel, models: j.models || [], queue: j.queue, checked: true,
      error: j.engineReady ? null : 'Serveur joignable mais faster-whisper n\'est pas installé sur le PC.' });
  } catch {
    Object.assign(engineState, { online: false, ready: false, checked: true, error: 'Serveur PC injoignable (éteint, autre réseau Wi-Fi, ou certificat HTTPS non accepté).' });
  }
  emit();
  return engineState;
}

let timer = null;
export function startWatching() {
  if (timer) return;
  check();
  timer = setInterval(() => { if (document.visibilityState === 'visible') check(); }, 20000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
  addEventListener('online', check);
}

async function api(path, opts = {}, ms = 30000) {
  const r = await fetchT(serverUrl() + path, { ...opts, headers: { 'X-Token': serverToken(), ...(opts.headers || {}) } }, ms);
  const j = r.headers.get('content-type')?.includes('json') ? await r.json() : await r.blob();
  if (!r.ok) { const e = new Error(j.error || `Erreur ${r.status}`); e.status = r.status; e.body = j; throw e; }
  return j;
}

export async function submitJob(blob, { prompt, model, lang = 'fr', name, hotwords } = {}) {
  const q = new URLSearchParams({ lang, prompt: prompt || '', hotwords: hotwords || '' });
  if (model) q.set('model', model);
  return api(`/api/jobs?${q}`, { method: 'POST', body: blob, headers: { 'X-Filename': encodeURIComponent(name || 'audio' + extFor(blob.type)) } }, 300000);
}
export const jobStatus = (id) => api(`/api/jobs/${id}`, {}, 10000);

export const sendFeedback = (text, context) => api('/api/feedback', { method: 'POST', body: JSON.stringify({ text, context }), headers: { 'Content-Type': 'application/json' } });

// --- transfert téléphone <-> PC
export const remoteProjects = () => api('/api/projects');
export const remoteProject = (id) => api(`/api/projects/${id}`);
export const remoteAudio = (id) => api(`/api/audio/${id}`, {}, 120000);
export const pushProject = (p, force = false) => api(`/api/projects/${p.id}${force ? '?force=1' : ''}`, { method: 'PUT', body: JSON.stringify(p), headers: { 'Content-Type': 'application/json' } });
export const pushAudio = (id, blob) => api(`/api/audio/${id}`, { method: 'PUT', body: blob, headers: { 'X-Filename': 'a' + extFor(blob.type) } }, 300000);
