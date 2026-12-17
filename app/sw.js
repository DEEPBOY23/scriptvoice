// Service worker : l'appli s'ouvre et fonctionne hors ligne (écriture, enregistrement, PDF).
// La transcription (/api/) n'est jamais mise en cache : elle n'est disponible que si le PC répond.
const VERSION = 'sv-1.22.3';
const SHELL = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/main.js', 'js/ui.js', 'js/store.js', 'js/model.js', 'js/editor.js', 'js/review.js',
  'js/fountain.js', 'js/paginate.js', 'js/pdf.js', 'js/paste.js', 'js/pastegame.js', 'js/scriptparse.js', 'js/ai.js', 'js/photos.js', 'js/ideas.js', 'js/drafts.js', 'js/sync.js', 'js/pdfpreview.js', 'js/pdfimport.js', 'vendor/pdfjs/pdf.min.mjs', 'vendor/pdfjs/pdf.worker.min.mjs',
  'vendor/jspdf.umd.min.js', 'fonts/CourierPrime-Regular.ttf', 'fonts/CourierPrime-Bold.ttf', 'fonts/CourierPrime-Italic.ttf',
  'icons/icon.svg', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.includes('/api/')) return;
  // réseau d'abord (mises à jour), cache si hors ligne ou si le PC ne répond pas en 3 s
  // (loin de chez soi, l'adresse du Mac peut rester muette au lieu d'échouer tout de suite)
  const net = Promise.race([fetch(e.request, { cache: 'no-cache' }), new Promise((_, no) => setTimeout(() => no(new Error('lent')), 3000))]);
  e.respondWith(net.then(r => { const c = r.clone(); caches.open(VERSION).then(ca => ca.put(e.request, c)); return r; }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html'))));
});
