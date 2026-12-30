// Bump assetVersion AND cacheVersion in every deploy that touches any asset.
// index.html, downloads.html and app.js carry the same assetVersion in their URLs.
const cacheVersion = 'abber-site-v27';
const assetVersion = '20261230w';
const scope = new URL(self.registration.scope);
const shell = new URL('./index.html', scope).href;
const files = [
  './index.html', './styles.css?v=' + assetVersion, './app.js?v=' + assetVersion,
  './translation.js?v=' + assetVersion, './downloads-cards.js?v=' + assetVersion,
  './account.html', './account.js?v=' + assetVersion, './pay.html', './pay.js?v=' + assetVersion,
  './admin.html', './admin.js?v=' + assetVersion,
  './manifest.webmanifest',
  './icon.svg', './icon-192.png', './icon-512.png', './icon-maskable.png',
  './baloo-arabic.woff2', './baloo-latin.woff2',
  './fustat-arabic.woff2', './fustat-latin.woff2',
].map(path => new URL(path, scope).href);
const paths = new Set(files.map(href => new URL(href).pathname));

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheVersion).then(cache => cache.addAll(files)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(names => Promise.all(names
    .filter(name => name.startsWith('abber-site-') && name !== cacheVersion)
    .map(name => caches.delete(name)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== scope.origin) return;
  const isHome = request.mode === 'navigate' && (url.pathname === scope.pathname || url.pathname === new URL(shell).pathname);
  if (!isHome && !paths.has(url.pathname)) return;

  event.respondWith((async () => {
    try {
      return await fetch(request);
    } catch {
      const cache = await caches.open(cacheVersion);
      return (await cache.match(isHome ? shell : request, { ignoreSearch: true })) || Response.error();
    }
  })());
});
