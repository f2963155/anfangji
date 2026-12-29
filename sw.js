/* 离线缓存：仅在 HTTPS 或 localhost 下生效。
   策略：Stale-While-Revalidate（先秒开本地缓存，联网时后台静默更新缓存，确保离线可用且更新不卡死）。 */
const CACHE = 'homeorg-v2';
const ASSETS = [
  './',
  './index.html',
  './app.css',
  './icons.js',
  './store.js',
  './ui.js',
  './app.js',
  './manifest.webmanifest',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE)
      .then(c => c.addAll(ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin) return;

  e.respondWith(
    caches.open(CACHE).then(cache =>
      cache.match(e.request, { ignoreSearch: true }).then(cached => {
        const net = fetch(e.request).then(resp => {
          if (resp && resp.ok && resp.type === 'basic') {
            cache.put(e.request, resp.clone()).catch(() => {});
          }
          return resp;
        }).catch(() => cached || cache.match('./index.html'));
        return cached || net;
      })
    )
  );
});
