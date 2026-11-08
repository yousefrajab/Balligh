/*
 * بلّغ service worker: makes the app open without a connection.
 * - Pages: network first, falling back to the saved app shell (the app is one page; React draws the rest).
 * - Built files (/assets/*, names contain a hash): cache first; a new version has new names.
 * - Map tiles: served from the cache when present and refreshed in the background (capped).
 * - API and uploads: never cached here; reports written offline wait in IndexedDB (src/lib/outbox.ts).
 */
const VERSION = 'v1';
const SHELL = `balligh-shell-${VERSION}`;
const ASSETS = `balligh-assets-${VERSION}`;
const TILES = 'balligh-tiles';
const MAX_TILES = 600;
const TILE_HOSTS = ['tile.openstreetmap.org', 'server.arcgisonline.com', 'basemaps.cartocdn.com'];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    await (await caches.open(SHELL)).addAll(['/', '/favicon.svg', '/manifest.webmanifest', '/icons/icon-192.png']);
    // Every built page and style, so screens never opened before also open offline.
    try {
      const manifest = await (await fetch('/.vite/manifest.json', { cache: 'no-store' })).json();
      const files = new Set();
      for (const entry of Object.values(manifest)) {
        files.add(`/${entry.file}`);
        for (const css of entry.css ?? []) files.add(`/${css}`);
      }
      await (await caches.open(ASSETS)).addAll([...files]);
    } catch { /* not critical: files are also cached as they are used */ }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keep = [SHELL, ASSETS, TILES];
    for (const key of await caches.keys()) if (!keep.includes(key)) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (url.origin === self.location.origin) {
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/uploads/')) return;
    if (req.mode === 'navigate') return event.respondWith(page(req));
    if (url.pathname.startsWith('/assets/')) return event.respondWith(cacheFirst(req, ASSETS));
    return event.respondWith(cacheFirst(req, SHELL));
  }
  if (TILE_HOSTS.some((h) => url.hostname.endsWith(h))) event.respondWith(tile(event, req));
});

async function page(req) {
  try {
    const res = await fetch(req);
    if (res.ok) (await caches.open(SHELL)).put('/', res.clone());
    return res;
  } catch {
    return (await caches.match('/', { ignoreVary: true })) ?? new Response('غير متصل', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  }
}

async function cacheFirst(req, name) {
  const hit = await caches.match(req, { ignoreVary: true });
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) (await caches.open(name)).put(req, res.clone());
  return res;
}

async function tile(event, req) {
  const cache = await caches.open(TILES);
  const hit = await cache.match(req);
  const refresh = fetch(req).then(async (res) => {
    if (res.ok || res.type === 'opaque') {
      await cache.put(req, res.clone());
      const keys = await cache.keys();
      for (const k of keys.slice(0, Math.max(0, keys.length - MAX_TILES))) await cache.delete(k);
    }
    return res;
  });
  if (hit) {
    event.waitUntil(refresh.catch(() => undefined));
    return hit;
  }
  return refresh;
}
