// Stockage local (IndexedDB) : projets, audio, morceaux d'enregistrement en cours (anti-perte).
const DB = 'scriptvoice';
let dbp = null;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DB, 2);
    r.onupgradeneeded = () => {
      const db = r.result, has = (n) => db.objectStoreNames.contains(n);
      if (!has('projects')) db.createObjectStore('projects', { keyPath: 'id' });
      if (!has('audio')) db.createObjectStore('audio');                     // clé : id d'enregistrement -> { blob, mime, name }
      if (!has('chunks')) db.createObjectStore('chunks', { autoIncrement: true }).createIndex('rec', 'recId');
      if (!has('kv')) db.createObjectStore('kv');                           // idées d'amélioration (avec photos)…
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}

function tx(store, mode, fn) {
  return open().then(db => new Promise((res, rej) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let out;
    Promise.resolve(fn(s)).then(v => { out = v; });
    t.oncomplete = () => res(out);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error);
  }));
}
const req = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export const TRASH_DAYS = 30;

export const store = {
  async listProjects() { return tx('projects', 'readonly', s => req(s.getAll())).then(a => a.filter(p => !p.trashedAt).sort((x, y) => y.updatedAt - x.updatedAt)); },
  // Corbeille : un script supprimé y reste 30 jours, puis il est effacé pour de bon
  async listTrash() {
    const all = await tx('projects', 'readonly', s => req(s.getAll()));
    const out = [];
    for (const p of all) if (p.trashedAt) { if (Date.now() - p.trashedAt > TRASH_DAYS * 864e5) await this.deleteProject(p); else out.push(p); }
    return out.sort((x, y) => y.trashedAt - x.trashedAt);
  },
  async trashProject(p) { p.trashedAt = Date.now(); delete p.pinned; return this.putProject(p); },
  async restoreProject(p) { delete p.trashedAt; return this.putProject(p); },
  async getProject(id) { return tx('projects', 'readonly', s => req(s.get(id))); },
  async putProject(p) { return tx('projects', 'readwrite', s => req(s.put(JSON.parse(JSON.stringify(p))))); },
  async deleteProject(p) {
    await tx('projects', 'readwrite', s => req(s.delete(p.id)));
    for (const r of p.recordings || []) await this.deleteAudio(r.id);
  },
  async getKV(k, d = null) { return tx('kv', 'readonly', s => req(s.get(k))).then(v => v ?? d); },
  async setKV(k, v) { return tx('kv', 'readwrite', s => req(s.put(JSON.parse(JSON.stringify(v)), k))); },
  async putAudio(id, blob, name = '') { return tx('audio', 'readwrite', s => req(s.put({ blob, mime: blob.type, name }, id))); },
  async getAudio(id) { return tx('audio', 'readonly', s => req(s.get(id))); },
  async deleteAudio(id) { return tx('audio', 'readwrite', s => req(s.delete(id))); },
  // morceaux d'un enregistrement en cours : sauvés au fil de l'eau (interruption, appel, crash…)
  async putChunk(recId, idx, blob, meta) { return tx('chunks', 'readwrite', s => req(s.add({ recId, idx, blob, ...meta }))); },
  async takeChunks(recId) {
    return tx('chunks', 'readwrite', async s => {
      const all = await req(s.index('rec').getAll(recId));
      const keys = await req(s.index('rec').getAllKeys(recId));
      keys.forEach(k => s.delete(k));
      return all.sort((a, b) => a.idx - b.idx);
    });
  },
  async orphanChunkRecs() {
    const all = await tx('chunks', 'readonly', s => req(s.getAll()));
    const m = new Map();
    for (const c of all) if (!m.has(c.recId)) m.set(c.recId, c);
    return [...m.values()];
  },
};

// Réglages de l'appareil (thème, serveur PC) : confort uniquement, tolère l'absence de stockage.
export const prefs = {
  get(k, d = null) { try { const v = localStorage.getItem('sv.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('sv.' + k, JSON.stringify(v)); } catch { /* stockage indisponible */ } },
};
