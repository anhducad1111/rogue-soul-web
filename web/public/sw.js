/**
 * Offline-capable PWA Service Worker for Rogue Soul Collection — Web Edition.
 *
 * Caching strategy for same-origin GET requests:
 * - Navigation requests and .swf binaries: network-first with cache fallback.
 * - Static binary media (.wasm, .mp3, .svg) and Vite content-hashed /assets/*-*.(js|css) chunks:
 *   cache-first with network fallback.
 * - App shell & metadata (.html, .js, .css, .json, .webmanifest):
 *   stale-while-revalidate with offline fallback.
 * - Non-GET, cross-origin, and byte-range requests are never written to cache.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

const CACHE_NAME = 'rs2-web-v10';

const PRECACHE_URLS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icon.svg',
  './ruffle/ruffle.js',
];

const CACHE_FIRST_PATTERN = /\.(?:wasm|mp3|svg)$/i;
const IMMUTABLE_ASSET_PATTERN = /\/assets\/[^/]+-[A-Za-z0-9_-]{6,}\.(?:js|css)$/i;
const NETWORK_FIRST_PATTERN = /\.swf$/i;
const STALE_WHILE_REVALIDATE_PATTERN = /\.(?:html|js|css|json|webmanifest)$/i;

function getScopeUrl(relativePath) {
  try {
    const base =
      self.registration && self.registration.scope
        ? self.registration.scope
        : self.location.href;
    return new URL(relativePath, base).href;
  } catch {
    return relativePath;
  }
}

function isCacheableResponse(response) {
  return (
    response !== undefined &&
    response !== null &&
    response.ok &&
    response.status === 200 &&
    response.type === 'basic'
  );
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => Promise.allSettled(PRECACHE_URLS.map((url) => cache.add(url))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((cacheNames) =>
        Promise.all(
          cacheNames
            .filter((name) => name !== CACHE_NAME)
            .map((name) => caches.delete(name)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;

  if (request.method !== 'GET') {
    return;
  }

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  if (url.origin !== self.location.origin) {
    return;
  }

  // Range requests (e.g. HTML5 <audio> scrubbing) yield 206 responses that cannot be cached.
  if (request.headers.has('range')) {
    event.respondWith(
      fetch(request).catch(async () => {
        const cache = await caches.open(CACHE_NAME);
        const cached = await cache.match(request.url);
        return (
          cached ||
          new Response('Offline', {
            status: 503,
            statusText: 'Service Unavailable',
          })
        );
      }),
    );
    return;
  }

  const pathname = url.pathname;
  const isNavigation = request.mode === 'navigate';

  if (isNavigation || NETWORK_FIRST_PATTERN.test(pathname)) {
    event.respondWith(handleNetworkFirst(request, isNavigation));
    return;
  }

  if (CACHE_FIRST_PATTERN.test(pathname) || IMMUTABLE_ASSET_PATTERN.test(pathname)) {
    event.respondWith(handleCacheFirst(request));
    return;
  }

  if (STALE_WHILE_REVALIDATE_PATTERN.test(pathname)) {
    event.respondWith(handleStaleWhileRevalidate(event, request, false));
  }
});

async function handleNetworkFirst(request, isNavigation) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const networkResponse = await fetch(request, { cache: 'no-cache' });
    if (isCacheableResponse(networkResponse)) {
      await cache.put(request, networkResponse.clone());
    }
    return networkResponse;
  } catch {
    const cached = await cache.match(request);
    if (cached) {
      return cached;
    }
    if (isNavigation) {
      const fallback =
        (await cache.match(getScopeUrl('./index.html'))) ||
        (await cache.match(getScopeUrl('./'))) ||
        (await cache.match('./index.html')) ||
        (await cache.match('./'));
      if (fallback) {
        return fallback;
      }
    }
    return new Response('Offline', {
      status: 503,
      statusText: 'Service Unavailable',
    });
  }
}

async function handleCacheFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  if (cached) {
    return cached;
  }

  try {
    const networkResponse = await fetch(request);
    if (isCacheableResponse(networkResponse)) {
      await cache.put(request, networkResponse.clone());
    }
    return networkResponse;
  } catch {
    return new Response('Offline', {
      status: 503,
      statusText: 'Service Unavailable',
    });
  }
}

async function handleStaleWhileRevalidate(event, request, isNavigation) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);

  const networkUpdate = fetch(request)
    .then(async (networkResponse) => {
      if (isCacheableResponse(networkResponse)) {
        await cache.put(request, networkResponse.clone());
      }
      return networkResponse;
    })
    .catch(async () => {
      if (cached) {
        return cached;
      }
      if (isNavigation) {
        const fallback = (await cache.match('./index.html')) || (await cache.match('./'));
        if (fallback) {
          return fallback;
        }
      }
      return new Response('Offline', {
        status: 503,
        statusText: 'Service Unavailable',
      });
    });

  if (cached) {
    event.waitUntil(networkUpdate.catch(() => {}));
    return cached;
  }

  return networkUpdate;
}
