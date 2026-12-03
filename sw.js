/* Games hub service worker: installs the hub as an app and saves every game for offline play.
   Each game folder also has its own sw.js; both can run side by side.
   When you add a game: add its files to GAMES_FILES and bump VERSION. */
const PREFIX = 'games-hub-';
const VERSION = PREFIX + 'v1';
const HUB = ['./', './index.html', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png', './icons/maskable-512.png', './icons/apple-touch-icon.png'];
const GAMES_FILES = [
  './seaplane/', './seaplane/index.html', './seaplane/manifest.webmanifest', './seaplane/cover.jpg', './seaplane/cover-640.jpg',
  './seaplane/icons/icon-192.png', './seaplane/icons/icon-512.png', './seaplane/icons/maskable-512.png', './seaplane/icons/apple-touch-icon.png'
];
// game libraries from CDNs (versioned, never change)
const LIBS = [
  "https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js",
  "https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/shaders/CopyShader.js",
  "https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/shaders/LuminosityHighPassShader.js",
  "https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/shaders/FXAAShader.js",
  "https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/postprocessing/EffectComposer.js",
  "https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/postprocessing/RenderPass.js",
  "https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/postprocessing/ShaderPass.js",
  "https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/postprocessing/UnrealBloomPass.js",
  "https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/csm/CSMShader.js",
  "https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/csm/Frustum.js",
  "https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/csm/CSM.js"
];
const CDN_HOSTS = /(^|\.)(cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net|unpkg\.com|fonts\.googleapis\.com|fonts\.gstatic\.com)$/;

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    await cache.addAll(HUB);
    await Promise.allSettled(GAMES_FILES.map(u => cache.add(u)));
    await Promise.allSettled(LIBS.map(u => cache.add(new Request(u, { mode: 'cors' }))));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    // only clear this hub's old caches: every app on this domain shares one cache store
    for (const key of await caches.keys()) if (key.startsWith(PREFIX) && key !== VERSION) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (req.mode === 'navigate') {
    // pages: newest from the network when online, saved copy when offline
    event.respondWith((async () => {
      try {
        const res = await fetch(req);
        if (res.ok) (await caches.open(VERSION)).put(req, res.clone());
        return res;
      } catch (e) {
        const hit = await caches.match(req, { ignoreSearch: true });
        if (hit) return hit;
        const scope = new URL(self.registration.scope);
        const rel = url.pathname.slice(scope.pathname.length);
        const game = rel.split('/')[0];
        return (game && await caches.match('./' + game + '/index.html')) || (await caches.match('./index.html')) || Response.error();
      }
    })());
    return;
  }
  if (url.origin !== self.location.origin && !CDN_HOSTS.test(url.hostname)) return;
  // everything else: saved copy first, then the network (and keep a copy)
  event.respondWith((async () => {
    const hit = await caches.match(req);
    if (hit) return hit;
    try {
      const res = await fetch(req);
      if (res.ok || res.type === 'opaque') (await caches.open(VERSION)).put(req, res.clone());
      return res;
    } catch (e) {
      return Response.error();
    }
  })());
});
