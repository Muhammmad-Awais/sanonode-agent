// Service Worker for SanoNode PWA

const CACHE_NAME = 'sanonode-v1';
const START_URL = '/';

// Install event - cache resources
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => {
        return cache.addAll([
          START_URL,
          '/manifest.json',
          '/favicon.ico',
          '/og-img.png'
        ]).catch(err => console.warn('SW install cache error:', err));
      })
  );
  self.skipWaiting();
});

// Fetch event - serve cached resources with network fallback
self.addEventListener('fetch', (event) => {
  // Skip non-GET requests
  if (event.request.method !== 'GET') {
    return;
  }

  // Skip chrome-extension, blob, data, etc.
  const url = new URL(event.request.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return;
  }

  if (event.request.mode === 'navigate') {
    // For navigation requests, try to fetch from cache first
    event.respondWith(
      caches.match(event.request)
        .then((response) => {
          return response || fetch(event.request).catch(() => caches.match(START_URL));
        })
    );
  } else {
    // For other requests, try cache first then network
    event.respondWith(
      caches.match(event.request)
        .then((cachedResponse) => {
          if (cachedResponse) {
            return cachedResponse;
          }
          return fetch(event.request)
            .then((networkResponse) => {
              // Cache successful responses for static assets
              if (networkResponse.ok && (url.pathname.endsWith('.js') || url.pathname.endsWith('.css') || url.pathname.endsWith('.png') || url.pathname.endsWith('.ico') || url.pathname.endsWith('.json'))) {
                const responseToCache = networkResponse.clone();
                caches.open(CACHE_NAME).then(cache => cache.put(event.request, responseToCache)).catch(() => {});
              }
              return networkResponse;
            })
            .catch(() => {
              // Return a generic offline fallback or empty response for non-critical resources
              if (event.request.destination === 'image') {
                return new Response('', { status: 204 });
              }
              // For other failed requests, return a basic offline response
              return new Response('Offline', { status: 503, statusText: 'Service Unavailable' });
            });
        })
    );
  }
});

// Activate event - clean up old caches
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames
          .filter((cacheName) => cacheName !== CACHE_NAME)
          .map((cacheName) => caches.delete(cacheName))
      );
    }).then(() => self.clients.claim())
  );
});