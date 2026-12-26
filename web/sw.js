// greatride – service worker: האפליקציה נפתחת גם בלי קליטה, ונתוני השבילים נשמרים במכשיר
const V = 'greatride-v1';
const SHELL = ['./', 'index.html', 'styles.css', 'config.js', 'js/app.js', 'js/graph.js', 'js/match.js', 'js/api.js',
  'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'data/network.json', 'data/pois.json'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(V).then(c => Promise.all(SHELL.map(u => c.add(u).catch(() => null)))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  // מציג מהמטמון מיד, ומעדכן ברקע
  e.respondWith(caches.open(V).then(async c => {
    const cached = await c.match(e.request);
    const net = fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; }).catch(() => cached);
    return cached || net;
  }));
});
