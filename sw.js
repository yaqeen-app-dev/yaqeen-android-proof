// The name carries the build stamp deploy.sh writes in, so every deploy installs a
// new worker with a new cache. A fixed name is why a returning browser kept the old
// shell: byte-identical sw.js means no install, no activate, no pruning.
const CACHE = 'yaqeen-a84c6b3-46bd4e7e';
const SHELL = './index.html';
const ASSETS = ['./', './index.html', './manifest.webmanifest', './logo.jpg', './favicon.svg'];

// Install must never be blocked by one missing file: a worker that fails to
// install leaves the previous one in charge for another deploy.
self.addEventListener('install', (e) => {
  e.waitUntil(
    caches
      .open(CACHE)
      .then((c) => Promise.all(ASSETS.map((u) => c.add(u).catch(() => {}))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// App shell: network first so an update always arrives, cache only as the
// offline fallback, and always stored under the same key so one deploy's HTML
// can never be served for another path.
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Backend API calls must always hit the network: a cached error or stale
  // read would otherwise stick forever.
  if (url.origin !== self.location.origin) {
    // QF chapter audio streams (word-highlight mode) must never be cached by the SW: the
    // Quran Foundation terms allow downloads only through the app's own offline feature.
    if (/supabase\.co$/.test(url.hostname) || url.hostname === 'world.openfoodfacts.org' || url.hostname === 'overpass-api.de' || url.hostname === 'overpass.kumi.systems' || url.hostname === 'download.quranicaudio.com' || url.hostname === 'audio.qurancdn.com' || url.hostname === 'cdn.mp3quran.net' || url.hostname === 'www.mp3quran.net') return;
  }
  const shell = req.mode === 'navigate' || url.pathname.endsWith('.html') || url.pathname === '/';
  if (shell) {
    e.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(SHELL, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match(SHELL, { ignoreSearch: true }).then((hit) => hit || Response.error())),
    );
    return;
  }
  // Hashed build assets and media: cache first, then network. On failure answer
  // with a real network error. NEVER answer a script or a stylesheet with the
  // HTML shell: that is a 200 with the wrong type, the module never runs, and
  // the page is blank with no visible error. That is what a returning visitor
  // saw for four minutes after a deploy.
  e.respondWith(
    caches.match(req).then((hit) => {
      if (hit) return hit;
      return fetch(req)
        .then((res) => {
          // only cache good responses; never cache an API or server error
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => {
          if (req.destination === 'document') return caches.match(SHELL).then((h) => h || Response.error());
          return Response.error();
        });
    }),
  );
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.openWindow('./'));
});
