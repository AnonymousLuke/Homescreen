// Service worker: caches the launcher's own files so the home screen opens
// instantly and works offline. It never touches requests to other sites.

const CACHE = 'homescreen-v16';
const SHELL = [
  './',
  'index.html',
  'launcher.css',
  'sites.json',
  'manifest.webmanifest',
  'js/main.js',
  'js/store.js',
  'js/grid.js',
  'js/icons.js',
  'js/nav.js',
  'js/dialogs.js',
  'js/wallpaper.js',
  'js/sync.js',
  'js/titles.js',
  'js/applelogo.js',
  'icons/icon-192.png',
  'icons/icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Network first (so edits show up right away), cache as the offline fallback.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' }) // revalidate, so updates show up at once
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true })),
  );
});
