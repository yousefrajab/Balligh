/*
 * بلّغ service worker: makes the app open without a connection.
 * - Pages: network first, falling back to the saved app shell (the app is one page; React draws the rest).
 * - Built files (/assets/*, names contain a hash): cache first; a new version has new names.
 * - Map tiles: served from the cache when present and refreshed in the background (capped).
 * - API and uploads: never cached here; reports written offline wait in IndexedDB (src/lib/outbox.ts).
 */
const VERSION = 'v2';
const SHELL = `balligh-shell-${VERSION}`;
const ASSETS = `balligh-assets-${VERSION}`;
const TILES = 'balligh-tiles';
const MAX_TILES = 600;
const TILE_HOSTS = ['tile.openstreetmap.org', 'server.arcgisonline.com', 'basemaps.cartocdn.com'];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    if (DEV) return self.skipWaiting();
    await (await caches.open(SHELL)).addAll(['/', '/boot.js', '/favicon.svg', '/manifest.webmanifest', '/icons/icon-192.png']);
    // Every built page and style, so screens never opened before also open offline.
    try {
      const manifest = await (await fetch('/asset-manifest.json', { cache: 'no-store' })).json();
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

// Registered as /sw.js?dev=1 by the development server: notifications only, no caching (cached files
// would hide the change you just made).
const DEV = new URL(self.location.href).searchParams.has('dev');

self.addEventListener('fetch', (event) => {
  if (DEV) return;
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

// ── Notifications (Web Push): shown even when the site is closed ──
self.addEventListener('push', (event) => {
  let msg = {};
  try { msg = event.data ? event.data.json() : {}; } catch { msg = { body: event.data && event.data.text() }; }
  const title = msg.title || 'بلّغ';
  event.waitUntil(self.registration.showNotification(title, {
    body: msg.body || '',
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    dir: 'rtl',
    lang: 'ar',
    tag: msg.tag || undefined,
    renotify: !!msg.tag,
    data: { url: msg.url || '/app/notifications' },
  }));
});

// Tapping the notification opens the related page: an open بلّغ tab is reused, otherwise a new one.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || '/app', self.location.origin).href;
  event.waitUntil((async () => {
    const tabs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const tab of tabs) {
      if (new URL(tab.url).origin === self.location.origin && 'focus' in tab) {
        await tab.focus();
        return tab.navigate ? tab.navigate(target) : undefined;
      }
    }
    return self.clients.openWindow(target);
  })());
});

// The browser renewed the subscription (keys rotated): tell the server about the new one.
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil((async () => {
    const key = await (await fetch('/api/v1/push/key')).json();
    if (!key.publicKey) return;
    const sub = await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key.publicKey });
    await fetch('/api/v1/push/subscribe', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(sub.toJSON()) });
  })());
});
