// PSGlobalHub service worker: makes the dashboard installable and keeps working on a weak connection.
// Pages always come from the network (they hold live data); shared files (styles, scripts, fonts, logos) are cached.
const CACHE = 'psg-v11';
const SHELL = ['/vendor/app.css', '/vendor/alpine.min.js', '/vendor/lucide.min.js', '/vendor/sweetalert2.min.js', '/vendor/dialogs.js', '/vendor/ux.js', '/brand/logo-mark.webp', '/brand/icon-192.png', '/offline.html'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (url.pathname.startsWith('/vendor/') || url.pathname.startsWith('/brand/')) {
    // static files: cache first, refresh in the background
    e.respondWith(caches.open(CACHE).then(async (c) => {
      const hit = await c.match(req);
      const net = fetch(req).then((r) => { if (r.ok) c.put(req, r.clone()); return r; }).catch(() => hit);
      return hit || net;
    }));
    return;
  }
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).catch(() => caches.match('/offline.html')));
  }
});
