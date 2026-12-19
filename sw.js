const CACHE = 'mono-v60'; // غيّر الرقم مع كل تحديث للملفات
const FILES = ['./', './index.html', './style.css', './app.js', './google.js', './trello.js', './eleven.js', './pixabay.js', './gemini.js', './vo.js', './call.js', './persona.js', './manifest.json', './icon.svg',
  './fonts/cairo-arabic.woff2', './fonts/cairo-latin.woff2',
  './fonts/tajawal-arabic-400.woff2', './fonts/tajawal-arabic-700.woff2',
  './fonts/tajawal-latin-400.woff2', './fonts/tajawal-latin-700.woff2',
  './fonts/inter-latin.woff2'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)));
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))));
  self.clients.claim();
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  // never cache calls to AI providers
  if (url.origin !== location.origin || e.request.method !== 'GET') return;
  // network-first: أونلاين يجيب أحدث نسخة دايماً، والكاش للأوفلاين بس
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' }).then(r => {
      if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
      return r;
    }).catch(() => caches.match(e.request))
  );
});
