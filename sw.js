/* Network first, saved copy when there is no connection. The data files are stored as they are: encrypted. */
const CACHE = 'sp-mobile-5';
const SHELL = ['./', 'style.css', 'config.js', 'app.js', 'learn.js', 'engine/scan-engine.js', 'manifest.webmanifest', 'icons/icon-192.png',
  ...['guard', 'rights', 'bom-import', 'trash', 'publish-filter', 'backend'].map(f => `vendor/${f}.js`)];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('sp-mobile-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    try {
      const r = await fetch(e.request.url, { cache: 'no-cache' });
      if (r.ok) e.waitUntil(c.put(e.request.url, r.clone()).catch(() => { }));
      return r;
    } catch (x) { const r = await c.match(e.request.url, { ignoreSearch: true }); if (r) return r; throw x; }
  })());
});
