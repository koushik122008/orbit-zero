const CACHE_VERSION = 'orbit-zero-v2.0.0';
const STATIC_ASSETS = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/data/gp-cache.json',
  '/data/asteroids-cache.json',
  '/data/launches-cache.json',
  '/data/space-weather-cache.json',
  '/data/snapshots/index.json',
  '/models/manifest.json',
  '/textures/earth-blue-marble.jpg',
  '/textures/earth-night.jpg',
  '/textures/earth-topology.png',
  '/textures/earth-water.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_VERSION)
      .then((cache) => cache.addAll(STATIC_ASSETS).catch(() => {}))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // Never cache cross-origin APIs, auth/private routes, or credential-bearing requests
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;
  if (req.headers.get('authorization')) return;

  event.respondWith(
    caches.match(req).then((cached) => {
      const networkFetch = fetch(req)
        .then((res) => {
          if (res && res.status === 200 && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE_VERSION).then((cache) => cache.put(req, copy));
          }
          return res;
        })
        .catch(() => cached || caches.match('/index.html'));

      // Network-first for mutable JSON data, cache-first for static assets/textures/bundles
      if (url.pathname.startsWith('/data/')) {
        return networkFetch;
      }
      return cached || networkFetch;
    }),
  );
});
