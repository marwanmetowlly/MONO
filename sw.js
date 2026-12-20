const CACHE = 'mono-v93'; // غيّر الرقم مع كل تحديث للملفات
const VERSION = '93';     // نفس رقم CACHE — لازم يتطابق مع version.json و __IV في index.html
const FILES = ['./', './index.html', './style.css', './app.js', './google.js', './srv.js', './trello.js', './eleven.js', './pixabay.js', './github.js', './notion.js', './memory.js', './gemini.js', './vo.js', './call.js', './persona.js', './games.js', './sokoban.js', './chess.js', './platformer.js', './runner.js', './fight.js', './update.js', './version.json', './fighters.json', './manifest.json', './icon.svg',
  './fonts/cairo-arabic.woff2', './fonts/cairo-latin.woff2',
  './fonts/tajawal-arabic-400.woff2', './fonts/tajawal-arabic-700.woff2',
  './fonts/tajawal-latin-400.woff2', './fonts/tajawal-latin-700.woff2',
  './fonts/inter-latin.woff2',
  './chars/nur.jpg', './chars/lama.jpg', './chars/sakhr.jpg', './chars/zell.jpg', './chars/cobra.jpg', './chars/saqr.jpg', './chars/wahsh.jpg', './chars/asad.jpg', './chars/faraon.jpg', './chars/aqrab.jpg',
  './chars/nur-sprite.png', './chars/lama-sprite.png', './chars/sakhr-sprite.png', './chars/zell-sprite.png', './chars/cobra-sprite.png', './chars/saqr-sprite.png', './chars/wahsh-sprite.png', './chars/asad-sprite.png', './chars/faraon-sprite.png', './chars/aqrab-sprite.png'];

self.addEventListener('install', e => {
  /* كل ملف لوحده: لو ملف واحد فشل (شبكة/404) الـSW الجديد لسه يتركب ويتفعّل،
     بدل ما addAll يفشل ويخلّي النسخة القديمة عالقة للأبد */
  e.waitUntil(
    caches.open(CACHE)
      .then(c => Promise.all(FILES.map(f => c.add(f).catch(() => null))))
      .catch(() => null)
  );
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.matchAll({ type: 'window' }))
      .then(list => list.forEach(c => { try { c.postMessage({ type: 'mono-updated', version: VERSION }); } catch (err) {} }))
  );
  self.clients.claim();
});

/* الصفحة بتسأل النسخة، والنسخة الجديدة بتقول للصفحات المفتوحة إن فيه تحديث */
self.addEventListener('message', e => {
  const d = e.data || {};
  if (d.type === 'mono-ask-version' && e.source) {
    try { e.source.postMessage({ type: 'mono-version', version: VERSION }); } catch (err) {}
  }
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  // never cache calls to AI providers
  if (url.origin !== location.origin || e.request.method !== 'GET') return;
  // version.json لازم ييجي من الشبكة دايماً عشان التحديث يبان فورًا
  if (url.pathname.endsWith('/version.json')) return;
  // network-first: أونلاين يجيب أحدث نسخة دايماً، والكاش للأوفلاين بس
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' }).then(r => {
      if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
      return r;
    }).catch(() => caches.match(e.request))
  );
});
