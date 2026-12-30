// CORTEX service worker — v5.27 cloud sync foundation and offline/cache hardening.
// Cache keys intentionally ignore query strings so versioned HTML URLs
// (for example /app.js?v=527) still resolve to the pre-cached /app.js offline.
const CACHE = 'cortex-vdbb5110ba951';
const SHELL = [
  '/', '/index.html', '/app.css', '/cortex-mix.css', '/app.js', '/aethon-splash.js',
  '/cortex-open.js', '/cortex-mark.png',
  '/theme/accent-row.css', '/theme/accent-row.js',
  '/wall-blur.png',
  '/icon-splash.png', '/manifest.webmanifest',
  '/icon.svg', '/icon-192.png', '/icon-512.png',
  '/apple-touch-icon.png', '/favicon-32.png'
];

function cacheKey(request) {
  const url = new URL(request.url);
  url.search = '';
  url.hash = '';
  return new Request(url.href, { method: 'GET' });
}

async function cached(request) {
  const cache = await caches.open(CACHE);
  return (await cache.match(request)) || (await cache.match(cacheKey(request)));
}

async function updateCache(request, response) {
  if (!response || !response.ok || response.type === 'opaque') return;
  const cache = await caches.open(CACHE);
  await cache.put(cacheKey(request), response.clone());
}

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE)
      .then(cache => cache.addAll(SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key.startsWith('cortex-') && key !== CACHE).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

async function networkFirst(request, fallbackToShell = false) {
  try {
    const response = await fetch(request);
    await updateCache(request, response);
    return response;
  } catch {
    const hit = await cached(request);
    if (hit) return hit;
    if (fallbackToShell) {
      const shell = await caches.match('/index.html');
      if (shell) return shell;
    }
    return new Response('Offline: this resource is not available in the local cache.', {
      status: 503,
      statusText: 'Service Unavailable',
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }
    });
  }
}

async function staleWhileRevalidate(request) {
  const hit = await cached(request);
  const refresh = fetch(request).then(response => {
    if (response.ok) return updateCache(request, response).then(() => response);
    return response;
  }).catch(() => null);
  return hit || (await refresh) || new Response('', { status: 503, statusText: 'Offline' });
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || request.headers.has('range')) return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // external APIs/media remain network-only
  // Live state is never cached. An OAuth callback is a navigation to /api/..., and a cached answer there means
  // the function never runs and the person lands signed out with no error anywhere. This sits after the origin
  // check so it covers both branches below, and before them so nothing reaches the cache at all.
  if (url.pathname === '/api' || url.pathname.indexOf('/api/') === 0) return;

  if (request.mode === 'navigate') {
    event.respondWith(networkFirst(request, true));
    return;
  }
  if (/\/(app\.js|app\.css|manifest\.webmanifest|aethon-splash\.js)$/.test(url.pathname)) {
    event.respondWith(networkFirst(request));
    return;
  }
  event.respondWith(staleWhileRevalidate(request));
});
