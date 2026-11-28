const CACHE_PREFIX = 'ruangdzikir-shell-';
const CACHE_NAME = `${CACHE_PREFIX}v1`;
const scope = new URL(self.registration.scope);
const shell = [
  './',
  './tailwind.generated.css?v=20260919',
  './styles.css?v=20261015-search-spacing',
  './mosque-map.css?v=20261015-map3',
  './app.js?v=20261128-offline1',
  './mosque-map.js?v=20261015-map3',
  './manifest.webmanifest',
  './icons/ruang-dzikir-180.png',
  './icons/ruang-dzikir-192.png',
  './icons/ruang-dzikir-512.png'
].map(path => new URL(path, scope).href);

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache =>
    cache.addAll(shell.map(url => new Request(url, { cache: 'reload' })))
  ));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  if (request.mode === 'navigate' && url.origin === scope.origin &&
      [scope.pathname, new URL('index.html', scope).pathname].includes(url.pathname)) {
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        if (response.status < 500) return response;
      } catch (_) {
        // A missing connection can still use the precached page.
      }
      const cache = await caches.open(CACHE_NAME);
      return (await cache.match(scope.href)) || Response.error();
    })());
    return;
  }

  if (shell.includes(url.href)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      return (await cache.match(request)) || fetch(request);
    })());
  }
});
