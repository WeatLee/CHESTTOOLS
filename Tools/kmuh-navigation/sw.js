// 離線快取。改任何檔案後請把 CACHE 版本號加一。
const CACHE_PREFIX = 'chesttools-kmuh-navigation-';
const CACHE = CACHE_PREFIX + 'v4';
const FILES = ['./', 'index.html', 'style.css', 'app.js?v=3', 'router.js', 'pano.js', 'data/map.js?v=4', 'manifest.webmanifest', 'icon.svg'];
// 路線一、二會用到的全景與縮圖（其餘照片第一次看到時才快取）
const PHOTOS = ["p01","p06-lobby","p07-corridor","p08-hall","p13-elevators","p14-junction","p15","p16","p09-junction","p10-junction","p02"];
PHOTOS.forEach(id => FILES.push('photos/pano/' + id + '.jpg'));
['p01', 'p06-lobby'].forEach(id => FILES.push('photos/thumb/' + id + '.jpg'));
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith(CACHE_PREFIX) && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) {
      const copy = r.clone();
      e.waitUntil(caches.open(CACHE).then(c => c.put(e.request, copy)));
    }
    return r;
  }).catch(() => caches.open(CACHE).then(c => c.match(e.request))));
});
