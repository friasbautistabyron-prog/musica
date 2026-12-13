const CACHE = 'mi-musica-v4';
const LOCAL = ['./', './index.html', './style.css', './app.js', './audio.js', './manifest.json'];
const CDN = 'https://cdnjs.cloudflare.com/ajax/libs/jsmediatags/3.9.5/jsmediatags.min.js';

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(LOCAL.map(u => new Request(u, { cache: 'reload' })));
    try {
      const r = await fetch(CDN, { mode: 'cors' });
      if (r.ok) await cache.put(CDN, r);
    } catch (err) {}
  })());
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

const timeout = ms => new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms));

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const sameOrigin = url.origin === location.origin;

  e.respondWith((async () => {
    if (sameOrigin) {
      try {
        const res = await Promise.race([fetch(req, { cache: 'no-cache' }), timeout(5000)]);
        if (res && res.ok) {
          const c = await caches.open(CACHE);
          c.put(req, res.clone());
          return res;
        }
        const old = await caches.match(req, { ignoreSearch: true });
        return old || res;
      } catch (err) {
        const old = await caches.match(req, { ignoreSearch: true });
        if (old) return old;
        if (req.mode === 'navigate') {
          const home = await caches.match('./index.html');
          if (home) return home;
        }
        return Response.error();
      }
    }
    const cached = await caches.match(req, { ignoreSearch: true });
    if (cached) return cached;
    try {
      const res = await fetch(req);
      if (res && (res.ok || res.type === 'opaque') && url.href === CDN) {
        const c = await caches.open(CACHE);
        c.put(req, res.clone());
      }
      return res;
    } catch (err) {
      return Response.error();
    }
  })());
});
