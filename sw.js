// Lets IELTS Daily be installed as an app and open without internet.
// Network first: you always get the newest version when online; the saved copy is used only when offline.
// Only this site's own files are handled (recordings, fonts and the AI checker go straight to the internet).
// index.html asks for each script and style with ?v=<version>, so the page and its files always belong
// together: online no older copy is reused, and offline the exact files of the saved page are looked up first.
const CACHE = 'ielts-daily-v2';   // a new name: the old copies mixed files of different versions, so they go
const PAGE = new URL('./', self.location).href;
const isPage = url => url.href.split('#')[0].split('?')[0].replace(/index\.html$/, '') === PAGE;

// save the page and the exact files it asks for, so it opens offline from the start
const saveVersion = async () => {
  const res = await fetch(PAGE, { cache: 'no-cache' });
  if (!res.ok) return;
  const html = await res.clone().text(), c = await caches.open(CACHE);
  const files = Array.from(html.matchAll(/(?:src|href)="([^":]+\?v=[^"]+)"/g), m => new URL(m[1], PAGE).href);
  await Promise.all(files.map(u => c.add(u).catch(() => {})));
  await c.put(PAGE, res);
};

self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil(saveVersion().catch(() => {}));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('ielts-daily-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin || req.headers.has('range')) return;
  // the app's page is kept under one name, whatever address opened it, so the newest page is the one saved
  const page = req.mode === 'navigate' && isPage(url), key = page ? PAGE : req;
  // pages and the app manifest: ask GitHub every time (it lets a browser reuse its copy for 10 minutes),
  // so a new version, name or icon shows at once
  const net = req.mode === 'navigate' ? fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' })
    : /\.webmanifest$/.test(url.pathname) ? fetch(req, { cache: 'no-cache' }) : fetch(req);
  e.respondWith(net.then(res => {
    if (res.ok && res.type === 'basic') { const copy = res.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(key, copy)).catch(() => {})); }
    return res;
  }).catch(() => caches.match(key)
    .then(hit => hit || (page ? null : caches.match(req, { ignoreSearch: true })))
    .then(hit => hit || Response.error())));
});
