'use strict';
/* Canary Transit Web beta: caché de la app y los horarios para abrir sin conexión. */
const CACHE = 'canary-transit-web-v3';
const ARCHIVOS = ['./', 'index.html', 'estilo.css', 'app.js', 'manifest.webmanifest',
  'datos/datos.json', 'iconos/logo.svg', 'iconos/icono.svg'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ARCHIVOS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(
    ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (url.hostname.endsWith('tile.openstreetmap.org')) {
    /* Teselas: caché primero, red después (uso ligero, máx. 2 en la app). */
    e.respondWith(caches.open(CACHE + '-teselas').then(async c => {
      const hit = await c.match(e.request);
      if (hit) return hit;
      const res = await fetch(e.request);
      if (res.ok) c.put(e.request, res.clone());
      return res;
    }));
    return;
  }
  if (url.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(res => {
    if (res.ok) { const copia = res.clone();
      caches.open(CACHE).then(c => c.put(e.request, copia)); }
    return res;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(clients.matchAll({ type: 'window' }).then(cs => {
    if (cs.length) return cs[0].focus();
    return clients.openWindow('.');
  }));
});
