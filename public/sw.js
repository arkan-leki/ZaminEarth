// Keeps the app itself, so that it opens without a connection. Weather and map pictures are never kept.
// Also shows weather alerts, and opens the map at the place when one is tapped.
const FILES = []; // the build writes the names of its files here, see vite.config.ts
const SCOPE = self.registration.scope;
// Other sites can share this address (github.io), and with it the caches: touch only our own.
const PREFIX = 'zamin-earth ';
const CACHE = PREFIX + FILES.join(' ');

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll([new Request(SCOPE, { cache: 'reload' }), ...FILES]))
      .catch(() => {}) // alerts work without the copy, and later visits fill it
  );
});
self.addEventListener('activate', (event) =>
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(names.filter((name) => name.startsWith(PREFIX) && name !== CACHE).map((name) => caches.delete(name))))
      .then(() => self.clients.claim())
  )
);

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method === 'GET' && request.url.startsWith(SCOPE)) event.respondWith(answer(event));
});
/** Files in assets/ have a new name when they change, so the copy is good. All else is asked for first. */
async function answer(event) {
  const { origin, pathname } = new URL(event.request.url);
  const key = origin + pathname;
  const cache = await caches.open(CACHE);
  const kept = await cache.match(key);
  if (kept && key.startsWith(`${SCOPE}assets/`)) return kept;
  try {
    const fresh = await fetch(event.request);
    if (fresh.ok) event.waitUntil(cache.put(key, fresh.clone()).catch(() => {}));
    return fresh;
  } catch (error) {
    if (kept) return kept;
    throw error;
  }
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((open) =>
      open.length ? open[0].focus() : self.clients.openWindow(new URL(event.notification.data?.view ?? '', self.registration.scope).href)
    )
  );
});
