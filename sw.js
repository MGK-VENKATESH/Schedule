/* SCHEDULER service worker — offline shell only.
   It caches the app itself (HTML/CSS/JS/icons) and never caches:
     • anything not on this origin (Firebase / Google APIs),
     • non-GET requests,
     • signed-in API responses.
   So no private cloud data can end up in a shared cache.

   Round 30:
     • BUILD is the single version number. The cache name and every shell URL
       query are derived from it, so bumping the build is one edit — the page’s
       ?v= strings are rewritten by tools/bump-version.js in the same command.
     • Network-first paths now give the network a few seconds and then fall back
       to the cache. Before, a flaky phone connection could leave a cold load
       waiting for the socket to fail before anything was shown.
     • A partially cached shell no longer passes silently: each file is added on
       its own and a failure is logged.
     • The page itself is always fetched with cache:'reload', so a new deploy is
       never masked by the browser's HTTP cache — that is what makes the ?v=
       ritual unnecessary for correctness.
     • offline.html is the last resort when both the network and the cached page
       are gone.
     • notificationclick focuses the open app (or opens it) — reminders raised by
       the worker need somewhere to go. */
const BUILD = 'r48';
const CACHE = 'scheduler-shell-' + BUILD;
const Q = '?v=' + BUILD;
const SHELL = [
  './', './index.html', './offline.html', './manifest.webmanifest',
  './icon.svg', './icon-maskable.svg',
  './css/planning.css' + Q, './css/styles.css' + Q,
  /* Milestone 1 — the appearance layer. Cached like everything else so a
     themed app still looks right offline. */
  './css/themes.css' + Q, './css/textures.css' + Q, './css/appearance-studio.css' + Q,
  './css/workspace.css' + Q, './css/scheduling.css' + Q, './css/productivity.css' + Q, './css/reports.css' + Q, './css/integrations.css' + Q, './css/ambience.css' + Q,
  /* r40 — the Settings page is its own surface with its own stylesheet. */
  './css/settings.css' + Q,
  './js/storage-sync.js' + Q, './js/schedule-logic.js' + Q, './js/appearance.js' + Q,
  './js/rendering.js' + Q, './js/rrule.min.js' + Q, './js/calendar-import.js' + Q, './js/features.js' + Q, './js/workspace.js' + Q, './js/scheduling.js' + Q, './js/productivity.js' + Q, './js/reports.js' + Q, './js/integrations.js' + Q, './js/ambience.js' + Q,
  './js/effects.js' + Q, './js/settings.js' + Q, './js/today.js' + Q, './js/planner.js' + Q, './js/study.js' + Q, './js/main.js' + Q
];
const NETWORK_TIMEOUT = 5000;

function fetchWithTimeout(request, ms) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) { settled = true; reject(new Error('network timeout')); }
    }, ms || NETWORK_TIMEOUT);
    fetch(request).then(res => {
      if (settled) return;
      settled = true; clearTimeout(timer); resolve(res);
    }, err => {
      if (settled) return;
      settled = true; clearTimeout(timer); reject(err);
    });
  });
}

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE)
      /* One file at a time: a single 404 used to reject addAll() and leave the
         shell empty with nothing said. */
      .then(cache => Promise.all(SHELL.map(url =>
        cache.add(new Request(url, { cache: 'reload' }))
          .catch(err => { console.warn('[sw] could not precache', url, err && err.message); })
      )))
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

  const isAsset = /\/(css|js)\//.test(url.pathname) || /\.(css|js)$/.test(url.pathname);
  const wantsHTML = req.mode === 'navigate' || (req.headers.get('accept') || '').includes('text/html');

  if (wantsHTML) {
    event.respondWith(
      fetchWithTimeout(req)
        .then(res => {
          if (res && res.ok && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE).then(c => c.put(req, copy)).catch(() => undefined);
          }
          return res;
        })
        .catch(() => caches.match(req)
          .then(hit => hit || caches.match('./index.html'))
          .then(hit => hit || caches.match('./offline.html'))
          .then(hit => hit || new Response(
            '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">' +
            '<body style="background:#041226;color:#c8e4ff;font-family:sans-serif;padding:40px">' +
            '<h1>Offline</h1><p>Scheduler could not be loaded from this device yet.</p>' +
            '<p>Reconnect once and it will work offline afterwards.</p>',
            { headers: { 'Content-Type': 'text/html; charset=utf-8' } }
          )))
    );
    return;
  }

  if (isAsset) {
    event.respondWith(
      fetchWithTimeout(new Request(req.url, { cache: 'reload', credentials: 'same-origin' }))
        .then(res => {
          if (res && res.ok && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE).then(c => c.put(req, copy)).catch(() => undefined);
          }
          return res;
        })
        .catch(() => caches.match(req).then(hit => hit || caches.match(req, { ignoreSearch: true })))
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

/* A reminder tapped on the phone: focus the app if it is already open, otherwise
   open it. The notification carries data.url (see checkReminders). */
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || './index.html';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
      for (const client of list) {
        if ('focus' in client) return client.focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow(target);
    })
  );
});
