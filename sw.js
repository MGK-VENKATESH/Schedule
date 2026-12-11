/* SCHEDULER service worker — offline shell only.
   It caches the app itself (HTML/CSS/JS/icons) and never caches:
     • anything not on this origin (Firebase / Google APIs),
     • non-GET requests,
     • signed-in API responses.
   So no private cloud data can end up in a shared cache. */
const CACHE = 'scheduler-shell-v10';
const SHELL = [
  './', './index.html', './manifest.webmanifest', './icon.svg', './icon-maskable.svg',
  './css/styles.css?v=r17',
  './js/storage-sync.js?v=r17', './js/schedule-logic.js?v=r17', './js/rendering.js?v=r17',
  './js/features.js?v=r17', './js/effects.js?v=r17', './js/main.js?v=r17'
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

  // Network-first for the app's own CSS/JS, so a new deploy is never masked by
  // an old cache entry. Falls back to the cached copy when offline.
  const isAsset = /\/(css|js)\//.test(url.pathname) || /\.(css|js)$/.test(url.pathname);
  if (isAsset) {
    event.respondWith(
      fetch(req)
        .then(res => {
          if (res && res.ok && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE).then(c => c.put(req, copy)).catch(() => undefined);
          }
          return res;
        })
        .catch(() => caches.match(req).then(hit => hit || caches.match(req, {ignoreSearch: true})))
    );
    return;
  }

  // Cache-first for icons and other small static files.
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
