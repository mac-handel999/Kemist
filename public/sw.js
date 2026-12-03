'use strict';
const VERSION = 'kemist-v5';
const SHELL = [
  '/',
  '/css/app.css',
  '/js/app.js',
  '/js/chat.js',
  '/js/clinical.js',
  '/js/art.js',
  '/js/tilechain.js',
  '/js/geofence.js',
  '/manifest.json',
  '/icons/icon.svg',
  '/icons/icon-192.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    // Cache each file independently so one 404 cannot abort the whole install
    // and leave an older service worker in control.
    await Promise.all(SHELL.map((url) =>
      cache.add(url).catch((e) => console.warn(`[SW] precache skipped ${url}:`, e && e.message))
    ));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

async function networkFirst(request, fallbackUrl) {
  const cache = await caches.open(VERSION);
  try {
    const res = await fetch(request);
    if (res.ok) cache.put(request, res.clone());
    return res;
  } catch (e) {
    const hit = (await cache.match(request)) || (fallbackUrl && (await cache.match(fallbackUrl)));
    if (hit) return hit;
    throw e;
  }
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(VERSION);
  const hit = await cache.match(request);
  const fresh = fetch(request)
    .then((res) => { if (res.ok) cache.put(request, res.clone()); return res; })
    .catch(() => null);
  return hit || (await fresh) || Response.error();
}

// When the network/server is unavailable, answer API calls with a valid JSON
// 503 instead of letting the fetch reject (which the browser logs as ERR_FAILED).
// The app's api() helper already handles non-ok responses.
function apiFallback() {
  return new Response(JSON.stringify({ error: 'offline' }), {
    status: 503,
    headers: { 'Content-Type': 'application/json' }
  });
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  // Only handle our own origin. Cross-origin requests (CDN scripts, fonts, map tiles) go straight to the browser.
  if (url.origin !== self.location.origin) return;

  if (url.pathname.startsWith('/api/')) {
    if (url.pathname === '/api/health') return;
    event.respondWith(networkFirst(request).catch(apiFallback));
    return;
  }
  if (request.mode === 'navigate') { event.respondWith(networkFirst(request, '/').catch(() => staleWhileRevalidate(request))); return; }
  event.respondWith(staleWhileRevalidate(request));
});