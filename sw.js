const CACHE = 'mono-v240'; // غيّر الرقم مع كل تحديث للملفات
const VERSION = '240';     // نفس رقم CACHE — لازم يتطابق مع version.json و __IV في index.html
const FILES = ['./', './index.html', './style.css', './app.js', './scope.js', './google.js', './srv.js', './trello.js', './eleven.js', './pixabay.js', './github.js', './notion.js', './canva.js', './memory.js', './fb.js', './gemini.js', './vo.js', './call.js', './office.js', './weekagent.js', './fableagent.js', './fablepub.js', './numbersagent.js', './craftagent.js', './marketagent.js', './sttagent.js', './charts.js', './search.js', './buffer.js', './vendor/chart.umd.min.js', './vendor/minisearch.umd.js', './offersagent.js', './skills/week-agent.md', './skills/week-agent-editor.md', './skills/fable-story.md', './skills/fable-episode.md', './skills/fable-canon.md', './skills/fable-canon-review.md', './skills/fable-publish.md', './skills/fable-analytics.md', './skills/content-numbers.md', './skills/content-writer.md', './skills/content-editing.md', './skills/content-ideas.md', './skills/content-visual.md', './skills/content-offers.md', './skills/content-offers-editor.md', './skills/content-pricing.md', './persona.js', './games.js', './levels.js', './sokoban.js', './chess.js', './platformer.js', './runner.js', './fight.js', './shift.js', './update.js', './version.json', './fighters.json', './manifest.json', './icon.svg',
  './fonts/cairo-arabic.woff2', './fonts/cairo-latin.woff2',
  './fonts/tajawal-arabic-400.woff2', './fonts/tajawal-arabic-700.woff2',
  './fonts/tajawal-latin-400.woff2', './fonts/tajawal-latin-700.woff2',
  './fonts/inter-latin.woff2',
  './chars/shift/boy.png', './chars/shift/rock.png', './chars/shift/ghost.png', './chars/shift/fire.png', './chars/shift/ice.png', './chars/shift/speed.png', './chars/shift/fly.png', './chars/shift/water.png', './chars/shift/electric.png', './chars/shift/insect.png', './chars/shift/plant.png',
  './chars/shift/boy-w1.png', './chars/shift/boy-w2.png', './chars/shift/boy-j1.png', './chars/shift/boy-j2.png', './chars/shift/boy-atk.png', './chars/shift/boy-hurt.png', './chars/shift/rock-w1.png', './chars/shift/rock-w2.png', './chars/shift/rock-j1.png', './chars/shift/rock-j2.png', './chars/shift/rock-atk.png', './chars/shift/rock-hurt.png', './chars/shift/ghost-w1.png', './chars/shift/ghost-w2.png', './chars/shift/ghost-j1.png', './chars/shift/ghost-j2.png', './chars/shift/ghost-atk.png', './chars/shift/ghost-hurt.png', './chars/shift/fire-w1.png', './chars/shift/fire-w2.png', './chars/shift/fire-j1.png', './chars/shift/fire-j2.png', './chars/shift/fire-atk.png', './chars/shift/fire-hurt.png', './chars/shift/ice-w1.png', './chars/shift/ice-w2.png', './chars/shift/ice-j1.png', './chars/shift/ice-j2.png', './chars/shift/ice-atk.png', './chars/shift/ice-hurt.png', './chars/shift/speed-w1.png', './chars/shift/speed-w2.png', './chars/shift/speed-j1.png', './chars/shift/speed-j2.png', './chars/shift/speed-atk.png', './chars/shift/speed-hurt.png', './chars/shift/fly-w1.png', './chars/shift/fly-w2.png', './chars/shift/fly-j1.png', './chars/shift/fly-j2.png', './chars/shift/fly-atk.png', './chars/shift/fly-hurt.png', './chars/shift/water-w1.png', './chars/shift/water-w2.png', './chars/shift/water-j1.png', './chars/shift/water-j2.png', './chars/shift/water-atk.png', './chars/shift/water-hurt.png', './chars/shift/electric-w1.png', './chars/shift/electric-w2.png', './chars/shift/electric-j1.png', './chars/shift/electric-j2.png', './chars/shift/electric-atk.png', './chars/shift/electric-hurt.png', './chars/shift/insect-w1.png', './chars/shift/insect-w2.png', './chars/shift/insect-j1.png', './chars/shift/insect-j2.png', './chars/shift/insect-atk.png', './chars/shift/insect-hurt.png', './chars/shift/plant-w1.png', './chars/shift/plant-w2.png', './chars/shift/plant-j1.png', './chars/shift/plant-j2.png', './chars/shift/plant-atk.png', './chars/shift/plant-hurt.png',
  './chars/shift/e-crawler-w1.png', './chars/shift/e-crawler-w2.png', './chars/shift/e-crawler-atk.png', './chars/shift/e-crawler-hurt.png', './chars/shift/e-crawler-cast.png', './chars/shift/e-flyer-w1.png', './chars/shift/e-flyer-w2.png', './chars/shift/e-flyer-atk.png', './chars/shift/e-flyer-hurt.png', './chars/shift/e-flyer-cast.png', './chars/shift/e-brute-w1.png', './chars/shift/e-brute-w2.png', './chars/shift/e-brute-atk.png', './chars/shift/e-brute-hurt.png', './chars/shift/e-brute-cast.png', './chars/shift/e-sorcerer-w1.png', './chars/shift/e-sorcerer-w2.png', './chars/shift/e-sorcerer-atk.png', './chars/shift/e-sorcerer-hurt.png', './chars/shift/e-sorcerer-cast.png', './chars/shift/e-scientist-w1.png', './chars/shift/e-scientist-w2.png', './chars/shift/e-scientist-atk.png', './chars/shift/e-scientist-hurt.png', './chars/shift/e-scientist-cast.png', './chars/shift/e-boss-w1.png', './chars/shift/e-boss-w2.png', './chars/shift/e-boss-atk.png', './chars/shift/e-boss-hurt.png', './chars/shift/e-boss-cast.png',
  './chars/shift/e-flyer.png', './chars/shift/e-brute.png', './chars/shift/e-crawler.png', './chars/shift/e-sorcerer.png', './chars/shift/e-scientist.png', './chars/shift/e-boss.png', './chars/shift/e-ant.png', './chars/shift/e-wasp.png',
  './chars/agents/1.png', './chars/agents/2.png', './chars/agents/3.png', './chars/agents/4.png', './chars/agents/5.png', './chars/agents/6.png', './chars/agents/7.png', './chars/agents/8.png', './chars/agents/9.png', './chars/agents/10.png', './chars/agents/11.png', './chars/agents/12.png', './chars/agents/13.png', './chars/agents/14.png', './chars/agents/15.png', './chars/agents/16.png', './chars/agents/17.png', './chars/agents/18.png', './chars/agents/19.png', './chars/agents/20.png',
  './chars/nur.jpg', './chars/lama.jpg', './chars/sakhr.jpg', './chars/zell.jpg', './chars/cobra.jpg', './chars/saqr.jpg', './chars/wahsh.jpg', './chars/asad.jpg', './chars/faraon.jpg', './chars/aqrab.jpg',
  './chars/nur-sprite.png', './chars/lama-sprite.png', './chars/sakhr-sprite.png', './chars/zell-sprite.png', './chars/cobra-sprite.png', './chars/saqr-sprite.png', './chars/wahsh-sprite.png', './chars/asad-sprite.png', './chars/faraon-sprite.png', './chars/aqrab-sprite.png',
  './chars/nur-idle.png', './chars/nur-walk.png', './chars/nur-punch.png', './chars/nur-hurt.png', './chars/nur-super.png', './chars/lama-idle.png', './chars/lama-walk.png', './chars/lama-punch.png', './chars/lama-hurt.png', './chars/lama-super.png', './chars/sakhr-idle.png', './chars/sakhr-walk.png', './chars/sakhr-punch.png', './chars/sakhr-hurt.png', './chars/sakhr-super.png', './chars/zell-idle.png', './chars/zell-walk.png', './chars/zell-punch.png', './chars/zell-hurt.png', './chars/zell-super.png', './chars/cobra-idle.png', './chars/cobra-walk.png', './chars/cobra-punch.png', './chars/cobra-hurt.png', './chars/cobra-super.png', './chars/saqr-idle.png', './chars/saqr-walk.png', './chars/saqr-punch.png', './chars/saqr-hurt.png', './chars/saqr-super.png', './chars/wahsh-idle.png', './chars/wahsh-walk.png', './chars/wahsh-punch.png', './chars/wahsh-hurt.png', './chars/wahsh-super.png', './chars/asad-idle.png', './chars/asad-walk.png', './chars/asad-punch.png', './chars/asad-hurt.png', './chars/asad-super.png', './chars/faraon-idle.png', './chars/faraon-walk.png', './chars/faraon-punch.png', './chars/faraon-hurt.png', './chars/faraon-super.png', './chars/aqrab-idle.png', './chars/aqrab-walk.png', './chars/aqrab-punch.png', './chars/aqrab-hurt.png', './chars/aqrab-super.png',
  './pf/s1/index.html', './pf/s1/main.css', './pf/s2/index.html', './pf/s2/main.css', './pf/s3/index.html', './pf/s3/main.css', './pf/s4/index.html', './pf/s4/main.css', './pf/s5/index.html', './pf/s5/main.css', './pf/s6/index.html', './pf/s6/main.css',
  './journey/index.html', './journey/main.css', './journey/main.js', './journey/land.js', './journey/landmarks.js'];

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
