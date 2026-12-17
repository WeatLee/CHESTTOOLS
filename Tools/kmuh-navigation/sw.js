// 離線快取。改任何檔案後請把 CACHE 版本號加一。
const CACHE_PREFIX = 'chesttools-kmuh-navigation-';
const CACHE = CACHE_PREFIX + 'v113';
const FILES = ['./', 'index.html', 'style.css?v=113', 'app.js?v=113', 'router.js', 'pano.js?v=113', 'data/map.js?v=113', 'manifest.webmanifest', 'icon.svg'];
// 安裝只下載介面與縮圖，全景依路線或手動下載。
const PHOTOS = ["p01","p02","p06-lobby","p05-qichuan","p22-qichuan","p21-qichuan","p19-qichuan","p18-qichuan","p07-corridor","p08-hall","p09-junction","p10-junction","p13-elevators","p14-junction","p15","p17","p16","p03","p05"];

['p01', 'p06-lobby'].forEach(id => FILES.push('photos/thumb/' + id + '.jpg'));
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith(CACHE_PREFIX) && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
const pending = new Map();
async function loadPhoto(url) {
  const cache = await caches.open(CACHE);
  const saved = await cache.match(url);
  if (saved) return saved;
  if (!pending.has(url)) {
    const task = fetch(url).then(async response => {
      if (response.ok && response.headers.get('content-type')?.startsWith('image/')) {
        await cache.put(url, response.clone()).catch(() => {});
      }
      return response;
    });
    pending.set(url, task.finally(() => pending.delete(url)));
  }
  return (await pending.get(url)).clone();
}

self.addEventListener('fetch', e => {
  const url = e.request.url;
  if (e.request.method !== 'GET' || !url.startsWith(self.registration.scope)) return;
  if (url.startsWith(self.registration.scope + 'photos/pano/')) {
    e.respondWith(loadPhoto(url));
    return;
  }
  e.respondWith(fetch(e.request).catch(async () => {
    const cache = await caches.open(CACHE);
    return (await cache.match(e.request, { ignoreSearch: true })) || Response.error();
  }));
});

async function prepare(ids, client) {
  const cache = await caches.open(CACHE);
  let done = 0;
  for (const id of ids) {
    const url = self.registration.scope + 'photos/pano/' + id + '.jpg';
    try {
      await loadPhoto(url);
      if (await cache.match(url)) done++;
    } catch {
      // 暫時斷線時仍繼續檢查其他已儲存照片。
    }
    if (client) client.postMessage({ type: 'offline', done, total: ids.length });
  }
  if (client) client.postMessage({ type: 'offline', done, total: ids.length, finished: true });
}

self.addEventListener('message', e => {
  if (e.data?.type === 'all') e.waitUntil(prepare(PHOTOS, e.source));
  if (e.data?.type === 'route' && Array.isArray(e.data.photos)) {
    const ids = [...new Set(e.data.photos.filter(id => PHOTOS.includes(id)))];
    e.waitUntil(prepare(ids));
  }
});
