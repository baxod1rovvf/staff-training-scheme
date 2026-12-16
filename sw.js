// Lets IELTS Daily be installed as an app and open without internet.
// Network first: you always get the newest version when online; the saved copy is used only when offline.
// Only this site's own files are handled (recordings, fonts and the AI checker go straight to the internet).
const CACHE = 'ielts-daily-v1';

self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(['./', 'index.html'])).catch(() => {}));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('ielts-daily-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin || req.headers.has('range')) return;
  // pages and the app manifest: ask GitHub every time (it lets a browser reuse its copy for 10 minutes),
  // so a new version, name or icon shows at once
  const path = new URL(req.url).pathname;
  const net = req.mode === 'navigate' ? fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' })
    : /\.webmanifest$/.test(path) ? fetch(req, { cache: 'no-cache' }) : fetch(req);
  e.respondWith(net.then(res => {
    if (res.ok && res.type === 'basic') { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)).catch(() => {}); }
    return res;
  }).catch(() => caches.match(req, { ignoreSearch: true })
    .then(hit => hit || (req.mode === 'navigate' ? caches.match('./') : null))
    .then(hit => hit || Response.error())));
});
