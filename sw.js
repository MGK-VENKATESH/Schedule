/* SCHEDULER service worker — offline shell only.
   It caches the app itself (HTML/CSS/JS/icons) and never caches:
     • anything not on this origin (Firebase / Google APIs),
     • non-GET requests,
     • signed-in API responses.
   So no private cloud data can end up in a shared cache. */
const CACHE = 'scheduler-shell-v1';
const SHELL = [
  './', './index.html', './manifest.webmanifest', './icon.svg', './icon-maskable.svg',
  './css/styles.css',
  './js/storage-sync.js', './js/schedule-logic.js', './js/rendering.js',
  './js/features.js', './js/effects.js', './js/main.js'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE)
      .then(cache => cache.addAll(SHELL).catch(() => undefined))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;                       // never cache writes
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;        // never touch Firebase/Google
  if (req.headers.get('authorization')) return;           // never cache authorised calls

  // Network-first for the page so a new deploy is picked up, cache as fallback.
  if (req.mode === 'navigate' || (req.headers.get('accept') || '').includes('text/html')) {
    event.respondWith(
      fetch(req)
        .then(res => {
          const copy = res.clone();
          caches.open(CACHE).then(c => c.put(req, copy)).catch(() => undefined);
          return res;
        })
        .catch(() => caches.match(req).then(hit => hit || caches.match('./index.html')))
    );
    return;
  }

  // Cache-first for static assets.
  event.respondWith(
    caches.match(req).then(hit => hit || fetch(req).then(res => {
      if (res && res.ok && res.type === 'basic') {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(req, copy)).catch(() => undefined);
      }
      return res;
    }).catch(() => hit))
  );
});
