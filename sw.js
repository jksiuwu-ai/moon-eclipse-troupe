// Moon Eclipse Troupe — offline / instant-reload service worker.
// - index.html: network-first (always get the newest build reference while online), cache fallback offline.
// - Build/* hashed files: cache-first, immutable (content-addressed by Unity nameFilesAsHashes).
// - Whenever a fresh index arrives, old Build cache entries not referenced by it are pruned.
const CACHE = 'moon-eclipse-v1';
const INDEX_KEY = './index.html';

self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

function extractBuildRefs(html) {
  const refs = new Set();
  const re = /Build\/[A-Za-z0-9._-]+/g;
  let m;
  while ((m = re.exec(html)) !== null) refs.add(m[0]);
  return refs;
}

async function handleIndex(request) {
  const cache = await caches.open(CACHE);
  try {
    const resp = await fetch(request, { cache: 'no-store' });
    if (resp && resp.ok) {
      const copy = resp.clone();
      const text = await copy.text();
      cache.put(INDEX_KEY, new Response(text, { headers: { 'Content-Type': 'text/html; charset=utf-8' } }));
      // prune old hashed build assets
      const keep = extractBuildRefs(text);
      const keys = await cache.keys();
      await Promise.all(keys.map((req) => {
        const u = new URL(req.url);
        const idx = u.pathname.indexOf('/Build/');
        if (idx < 0) return null;
        const rel = 'Build/' + u.pathname.substring(idx + 7);
        return keep.has(rel) ? null : cache.delete(req);
      }));
    }
    return resp;
  } catch (err) {
    const cached = await cache.match(INDEX_KEY);
    if (cached) return cached;
    throw err;
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  const isNavigation = req.mode === 'navigate' || (url.pathname.endsWith('/') && req.headers.get('accept') && req.headers.get('accept').includes('text/html')) || url.pathname.endsWith('.html');
  if (isNavigation) {
    event.respondWith(handleIndex(req));
    return;
  }
  if (url.pathname.includes('/Build/')) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const hit = await cache.match(req, { ignoreSearch: true });
      if (hit) return hit;
      const resp = await fetch(req);
      if (resp && resp.ok) cache.put(req, resp.clone());
      return resp;
    })());
  }
});
