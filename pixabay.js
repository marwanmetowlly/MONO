'use strict';
/* ---------- ربط Pixabay داخل MONO ----------
   Pixabay مابتديش تسجيل دخول (OAuth) للمواقع، فالمفتاح هو الطريقة الوحيدة:
   مفتاح API واحد بيتلصق مرة واحدة وبيتخزن على الجهاز (localStorage) زي ElevenLabs بالظبط.
   شروط Pixabay اللي مطبقة هنا:
   1) لازم يبان إن النتايج من Pixabay في أي مكان بتتعرض فيه (اسم Pixabay + لينك المصدر على كل نتيجة).
   2) ممنوع hotlink دائم: لينكات Pixabay بتتعرض مؤقتاً، وأي ملف المستخدم بيستخدمه بيتنزّل على جهازه.
   3) نتايج البحث بتتكاش 24 ساعة زي ما الـAPI بتطلب.
   المفتاح مش بيدخل في أي تصدير ولا نسخة احتياطية. */

const PB_STORE = 'mono_pixabay_v1';
const PB_STATUS_STORE = 'mono_pixabay_status_v1';
const PB_CACHE_STORE = 'mono_pixabay_cache_v1';
const PB_CACHE_MS = 24 * 60 * 60 * 1000;   /* Pixabay: لازم كاش 24 ساعة للطلبات */
const PB_CACHE_MAX = 8;                    /* آخر 8 عمليات بحث بس، عشان مساحة المتصفح */
const PB_API = 'https://pixabay.com/api/';
const PB_VIDEO_API = 'https://pixabay.com/api/videos/';
const PB_KEYS_PAGE = 'https://pixabay.com/api/docs/';
const PB_HOME = 'https://pixabay.com/';
const PB_PER_PAGE = 20;

const PB_ERR = {
  nokey: 'لسه مفيش مفتاح. الصق مفتاح Pixabay الأول.',
  empty: 'اكتب كلمة بحث الأول.',
  short: 'المفتاح قصير أوي. مفتاح Pixabay طوله عادة 30 حرف أو أكتر — انسخه كله من صفحة الـAPI.',
  offline: 'تعذر الاتصال بـPixabay. اتأكد من النت أو جرّب بعد شوية.',
  auth: 'Pixabay رفض المفتاح (400). راجع المفتاح: صفحة الـAPI ← خانة key في لينك البحث. لو لسه جديد، اتأكد إنك فعّلت الحساب.',
  blocked: 'Pixabay رفض الطلب. غالباً المفتاح غلط أو ناقص. راجع المفتاح في صفحة الـAPI؛ ولو متأكد منه، استنى دقيقة وجرب تاني (احتمال تكون عدّيت حد الطلبات).',
  rate: 'طلبات كتير على Pixabay في وقت قصير (429). الحد 100 طلب في الدقيقة — استنى دقيقة وجرب تاني.',
  badjson: 'رد Pixabay مش مفهوم. جرّب تاني بعد شوية.',
  nores: 'مفيش نتايج للكلمة دي. جرّب كلمة تانية أو بالإنجليزي (Pixabay بيبحث بالإنجليزي أحسن).'
};

let pbConn = null;
let pbType = 'image';      /* image | video */
let pbLast = null;         /* { q, type, hits, total, ts } */
let pbQ = '';              /* كلمة البحث الأخيرة (بتفضل في الخانة بعد أي إعادة رسم) */
let pbBusy = false;

/* ---------- التخزين ---------- */
function pbLoad() {
  try { return JSON.parse(localStorage.getItem(PB_STORE) || 'null'); } catch (e) { return null; }
}
function pbSave(patch) {
  pbConn = Object.assign({}, pbLoad() || {}, patch || {});
  try { localStorage.setItem(PB_STORE, JSON.stringify(pbConn)); } catch (e) {}
  return pbConn;
}
function pbForget() {
  pbConn = null;
  try { localStorage.removeItem(PB_STORE); } catch (e) {}
}
function pbGet() { if (!pbConn) pbConn = pbLoad(); return pbConn; }
function pbReady() {
  const c = pbGet();
  return !!(c && c.api_key && c.connected !== false);
}
function pbKey() { const c = pbGet() || {}; return String(c.api_key || ''); }
function pbCleanKey(v) { return String(v || '').replace(/[\s\u200B-\u200D\uFEFF]/g, ''); }

/* ---------- حالة ظاهرة لحد ما المستخدم يخفيها (نفس أسلوب ElevenLabs/Trello) ---------- */
function pbLoadStatus() {
  try {
    const s = JSON.parse(localStorage.getItem(PB_STATUS_STORE) || 'null');
    if (!s || typeof s.message !== 'string' || !s.message) return null;
    return { message: s.message, kind: ['ok', 'info'].includes(s.kind) ? s.kind : 'error' };
  } catch (e) { return null; }
}
function pbStatusMarkup() {
  const s = pbLoadStatus();
  if (!s) return '';
  const role = s.kind === 'error' ? 'alert' : 'status';
  const live = s.kind === 'error' ? 'assertive' : 'polite';
  return `<div class="t-status t-status-${s.kind}" role="${role}" aria-live="${live}"><p>${esc(s.message)}</p><button type="button" data-pact="pbDismissStatus">إخفاء الرسالة</button></div>`;
}
function pbSetStatus(message, kind) {
  const s = { message: String(message || ''), kind: kind || 'error' };
  try { localStorage.setItem(PB_STATUS_STORE, JSON.stringify(s)); } catch (e) {}
  const el = $('#pbStatus');
  if (el) el.innerHTML = pbStatusMarkup();
}
function pbClearStatus() {
  try { localStorage.removeItem(PB_STATUS_STORE); } catch (e) {}
  const el = $('#pbStatus');
  if (el) el.innerHTML = '';
}

/* ---------- كاش 24 ساعة ---------- */
function pbCacheAll() {
  try {
    const d = JSON.parse(localStorage.getItem(PB_CACHE_STORE) || 'null');
    return d && typeof d === 'object' ? d : {};
  } catch (e) { return {}; }
}
function pbCacheGet(k) {
  const all = pbCacheAll(), hit = all[k];
  if (!hit || !hit.ts || (Date.now() - hit.ts) > PB_CACHE_MS) return null;
  return hit.data || null;
}
function pbCacheSet(k, data) {
  const all = pbCacheAll();
  all[k] = { ts: Date.now(), data };
  const keys = Object.keys(all).sort((a, b) => (all[b].ts || 0) - (all[a].ts || 0)).slice(0, PB_CACHE_MAX);
  const out = {};
  keys.forEach(x => { out[x] = all[x]; });
  try { localStorage.setItem(PB_CACHE_STORE, JSON.stringify(out)); } catch (e) {}
}

/* ---------- الطلبات ---------- */
async function pbCall(url) {
  let res;
  try {
    res = await fetch(url, { mode: 'cors', cache: 'no-store' });
  } catch (e) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new Error(PB_ERR.offline);
    throw new Error(PB_ERR.blocked);
  }
  if (res.status === 400 || res.status === 401 || res.status === 403) throw new Error(PB_ERR.auth);
  if (res.status === 429) throw new Error(PB_ERR.rate);
  if (!res.ok) throw new Error('Pixabay رجّع ' + res.status + '. جرّب بعد شوية.');
  try { return await res.json(); } catch (e) { throw new Error(PB_ERR.badjson); }
}

function pbBuildUrl(q, type, page, perPage) {
  const p = new URLSearchParams();
  p.set('key', pbKey());
  p.set('q', q);
  p.set('per_page', String(perPage || PB_PER_PAGE));
  p.set('page', String(page || 1));
  p.set('safesearch', 'true');
  p.set('order', 'popular');
  if (type === 'video') p.set('video_type', 'all');
  else p.set('image_type', 'photo');
  return (type === 'video' ? PB_VIDEO_API : PB_API) + '?' + p.toString();
}

/* تنسيق النتيجة لشكل واحد للعرض */
function pbNormalize(hit, type) {
  if (type === 'video') {
    const v = hit.videos || {};
    const pick = v.medium || v.small || v.tiny || v.large || {};
    return {
      id: hit.id, user: hit.user || '', tags: hit.tags || '', page: hit.pageURL || '',
      thumb: pick.thumbnail || (v.tiny && v.tiny.thumbnail) || '',
      file: pick.url || '', w: pick.width || 0, h: pick.height || 0, dur: hit.duration || 0
    };
  }
  return {
    id: hit.id, user: hit.user || '', tags: hit.tags || '', page: hit.pageURL || '',
    thumb: hit.previewURL || '', file: hit.webformatURL || '',
    w: hit.webformatWidth || 0, h: hit.webformatHeight || 0, dur: 0
  };
}

async function pbSearchApi(q, type, page, noCache) {
  if (!pbKey()) throw new Error(PB_ERR.nokey);
  const k = type + ':' + String(q).toLowerCase() + ':' + (page || 1);
  if (!noCache) {
    const c = pbCacheGet(k);
    if (c) return c;
  }
  const d = await pbCall(pbBuildUrl(q, type, page, noCache ? 3 : PB_PER_PAGE));
  const out = { total: Number(d.totalHits || 0), hits: (d.hits || []).map(h => pbNormalize(h, type)) };
  if (!noCache) pbCacheSet(k, out);
  return out;
}

/* ---------- الكارت ---------- */
function pixabayCard() {
  const c = pbGet() || {};
  const on = pbReady();

  if (!on) return `<div class="card g-card">
    <div class="row between"><h3>Pixabay</h3><span class="g-dot"></span></div>
    <p class="muted">بحث صور وفيديو مجاني من مكتبة Pixabay، جوه التطبيق. محتاج مفتاح API واحد بس — بيتعمل بحساب مجاني، وبيتخزن على الجهاز ده لوحده.</p>
    <div class="row" style="margin-top:10px"><button data-pact="pbOpenKeys">افتح صفحة المفاتيح</button></div>
    <ol class="muted" style="margin:10px 0 0;padding-inline-start:18px;line-height:1.9">
      <li>سجّل دخول (أو اعمل حساب مجاني) على <b>pixabay.com</b>.</li>
      <li>افتح صفحة <b>API</b> من اللينك اللي فوق — المفتاح بتاعك مكتوب في خانة <b>key</b> جوه لينك البحث.</li>
      <li>انسخه، ارجع هنا، الصقه في الخانة، ودوس <b>حفظ وربط</b>.</li>
    </ol>
    <label style="margin-top:12px">مفتاح API</label><input id="pbKeyPaste" type="password" dir="ltr" autocomplete="off" placeholder="12345678-xxxxxxxxxxxxxxxxxxxxxxxx">
    <div class="row" style="margin-top:12px"><button class="primary" data-pact="pbSaveKey">حفظ وربط</button></div>
    <p class="muted" style="margin:10px 0 0">المفتاح مجاني، وحد الطلبات 100 طلب في الدقيقة. النتايج بتتعرض ومكتوب عليها إنها من <b>Pixabay</b>، وأي ملف بتستخدمه بيتنزّل على جهازك — ممنوع نستخدم لينكات Pixabay بشكل دائم.</p>
    <div id="pbStatus">${pbStatusMarkup()}</div>
  </div>`;

  return `<div class="card g-card">
    <div class="row between"><h3>Pixabay</h3><span class="g-dot on"></span></div>
    <p class="muted">متصل${c.checked ? ' — آخر اختبار ' + pbAgo(c.checked) : ''}. المفتاح متخزن على الجهاز ده بس.</p>
    <div class="row"><button data-pact="pbTest">اختبر الاتصال</button><button data-pact="pbEditKey">تغيير المفتاح</button><button class="danger" data-pact="pbOff">قطع الربط</button></div>

    <label style="margin-top:14px">ابحث في Pixabay</label>
    <div class="row" style="gap:8px;flex-wrap:nowrap">
      <input id="pbQuery" placeholder="مثلاً: rain / sunset / city" value="${esc(pbQ)}" style="flex:1 1 auto;min-width:0">
      <button class="primary" data-pact="pbSearch" ${pbBusy ? 'disabled' : ''}>${pbBusy ? '…' : 'ابحث'}</button>
    </div>
    <div class="seg" role="group" aria-label="نوع النتيجة">
      <button class="${pbType === 'image' ? 'on' : ''}" data-pact="pbType" data-v="image">صور</button>
      <button class="${pbType === 'video' ? 'on' : ''}" data-pact="pbType" data-v="video">فيديو</button>
    </div>
    <div id="pbStatus">${pbStatusMarkup()}</div>
    <div id="pbResults">${pbResultsHTML()}</div>
    <p class="muted" style="margin:10px 0 0">الصور والفيديوهات من <b>Pixabay</b> تحت رخصة المحتوى بتاعتهم، واسم المصوّر مكتوب على كل نتيجة. الملف بيتنزّل على جهازك وقت الاستخدام (مفيش hotlink دائم)، والنتايج متكاشة 24 ساعة زي شرط الـAPI.</p>
  </div>`;
}

function pbAgo(ts) {
  const m = Math.max(0, Math.round((Date.now() - ts) / 60000));
  if (m < 1) return 'دلوقتي';
  if (m < 60) return 'من ' + m + ' دقيقة';
  const h = Math.round(m / 60);
  if (h < 24) return 'من ' + h + ' ساعة';
  return 'من ' + Math.round(h / 24) + ' يوم';
}

function pbDur(s) {
  const t = Math.max(0, Math.round(Number(s) || 0));
  return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0');
}

function pbResultsHTML() {
  if (!pbLast) return '';
  const items = pbLast.hits || [];
  const isVid = pbLast.type === 'video';
  if (!items.length) return `<div class="empty">${esc(PB_ERR.nores)}</div>`;
  return `<div class="row between" style="margin-top:12px">
      <b>نتايج من Pixabay</b>
      <span class="pb-badge">Pixabay · ${items.length}${pbLast.total ? ' من ' + Number(pbLast.total).toLocaleString('en-US') : ''}</span>
    </div>
    <div class="pb-grid">${items.map((it, i) => `
      <div class="pb-item">
        <div class="pb-thumb${isVid ? ' pb-vid' : ''}">
          ${it.thumb ? `<img src="${esc(it.thumb)}" alt="${esc(it.tags)}" loading="lazy" decoding="async">` : ''}
          ${isVid && it.dur ? `<span class="pb-dur">${pbDur(it.dur)}</span>` : ''}
        </div>
        <div class="pb-body">
          <span class="pb-user" title="${esc(it.user)}">👤 ${esc(it.user || 'مصوّر')}</span>
          <button data-pact="pbGet" data-i="${i}">${isVid ? 'نزّل الفيديو' : 'نزّل الصورة'}</button>
          <a class="pb-src" href="${esc(it.page || PB_HOME)}" target="_blank" rel="noopener">Pixabay ↗</a>
        </div>
      </div>`).join('')}</div>`;
}

function pbRenderResults() {
  const el = $('#pbResults');
  if (el) el.innerHTML = pbResultsHTML();
}

/* ---------- الأفعال ---------- */
async function pbSearch() {
  const box = $('#pbQuery');
  const q = box ? box.value.trim() : pbQ;
  if (!q) return pbSetStatus(PB_ERR.empty, 'error');
  if (!pbReady()) return pbSetStatus(PB_ERR.nokey, 'error');
  if (pbBusy) return;
  pbBusy = true;
  pbQ = q;
  pbSetStatus('ببحث في Pixabay…', 'info');
  const btn = document.querySelector('[data-pact="pbSearch"]');
  if (btn) { btn.disabled = true; btn.textContent = '…'; }
  try {
    const d = await pbSearchApi(q, pbType, 1, false);
    pbLast = { q, type: pbType, hits: d.hits, total: d.total, ts: Date.now() };
    pbRenderResults();
    if (!d.hits.length) pbSetStatus(PB_ERR.nores, 'info');
    else pbSetStatus('لقيت ' + d.hits.length + ' نتيجة من Pixabay ✓', 'ok');
  } catch (e) {
    pbSetStatus(e.message || String(e), 'error');
  } finally {
    pbBusy = false;
    const b2 = document.querySelector('[data-pact="pbSearch"]');
    if (b2) { b2.disabled = false; b2.textContent = 'ابحث'; }
  }
}

async function pbTest() {
  pbSetStatus('بجرّب المفتاح…', 'info');
  try {
    const d = await pbSearchApi('sunrise', 'image', 1, true);
    pbSave({ checked: Date.now() });
    pbSetStatus('الاتصال شغال ✓ — المفتاح شغال، وPixabay رجّع ' + d.hits.length + ' نتيجة تجريبية.', 'ok');
    if (typeof render === 'function' && S.tab === 'settings') render();
  } catch (e) {
    pbSetStatus(e.message || String(e), 'error');
    if (typeof render === 'function' && S.tab === 'settings') render();
  }
}

async function pbGetFile(i) {
  const it = pbLast && pbLast.hits ? pbLast.hits[i] : null;
  if (!it) return;
  if (!it.file) return pbSetStatus('مفيش لينك ملف للنتيجة دي. افتح صفحة المصدر على Pixabay.', 'error');
  const isVid = pbLast.type === 'video';
  pbSetStatus(isVid ? 'بنزّل الفيديو…' : 'بنزّل الصورة…', 'info');
  const name = 'pixabay-' + (isVid ? 'video-' : 'photo-') + it.id + (it.user ? '-' + pbSlug(it.user) : '') + (isVid ? '.mp4' : '.jpg');
  try {
    const res = await fetch(it.file, { mode: 'cors' });
    if (!res.ok) throw new Error('رد ' + res.status);
    const blob = await res.blob();
    pbSaveBlob(blob, name);
    pbSetStatus('اتحفظ على جهازك ✓ — ' + name + ' (من Pixabay، المصوّر: ' + (it.user || 'غير مذكور') + ')', 'ok');
  } catch (e) {
    /* لو المتصفح منع قراءة الملف (CORS)، بنفتحه في تاب جديد عشان المستخدم يحفظه بنفسه */
    try { window.open(it.file, '_blank', 'noopener'); } catch (e2) {}
    pbSetStatus('مقدرتش أنزّله تلقائي — فتحت الملف في تاب جديد، دوس عليه ضغطة طويلة واختار «تنزيل» عشان يتحفظ عندك (من Pixabay).', 'info');
  }
}

function pbSlug(s) {
  return String(s || '').replace(/[^\w\u0600-\u06FF-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30) || 'pixabay';
}

function pbSaveBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => { try { URL.revokeObjectURL(url); } catch (e) {} }, 4000);
}

function pbSaveKey(inputId) {
  const el = $('#' + (inputId || 'pbKeyPaste'));
  const key = pbCleanKey(el && el.value);
  if (!key) return pbSetStatus('خانة المفتاح فاضية.', 'error');
  if (key.length < 20) return pbSetStatus(PB_ERR.short, 'error');
  pbSave({ api_key: key, connected: true });
  pbSetStatus('بجرّب المفتاح…', 'info');
  pbTest();
}

function pbEditKey() {
  openSheet(`<h2>Pixabay</h2>
    <p class="muted">غيّر مفتاح API. المفتاح الجديد بيتخزن على الجهاز ده بس.</p>
    <label>مفتاح API</label><input id="pbKeyPaste2" type="password" dir="ltr" autocomplete="off" placeholder="12345678-xxxxxxxxxxxxxxxxxxxxxxxx">
    <div class="row" style="margin-top:14px"><button class="primary" data-pact="pbSaveKey2">حفظ</button><button data-act="close">إلغاء</button></div>`);
}

function pbSaveKey2() {
  const el = $('#pbKeyPaste2');
  const key = pbCleanKey(el && el.value);
  if (!key) return toast('خانة المفتاح فاضية.');
  if (key.length < 20) return toast(PB_ERR.short);
  pbSave({ api_key: key, connected: true });
  if (typeof closeSheet === 'function') closeSheet();
  pbTest();
}

function pbOff() {
  pbForget();
  pbLast = null;
  pbClearStatus();
  toast('اتقطع الربط بـPixabay');
  if (typeof render === 'function' && S.tab === 'settings') render();
}

function pbOpenKeys() {
  try { window.open(PB_KEYS_PAGE, '_blank', 'noopener'); }
  catch (e) { toast(PB_KEYS_PAGE); }
}

/* ---------- الأحداث ---------- */
document.addEventListener('click', e => {
  const el = e.target.closest('[data-pact]');
  if (!el) return;
  const act = el.dataset.pact;
  if (act === 'pbOpenKeys') pbOpenKeys();
  else if (act === 'pbSaveKey') pbSaveKey();
  else if (act === 'pbSaveKey2') pbSaveKey2();
  else if (act === 'pbEditKey') pbEditKey();
  else if (act === 'pbOff') pbOff();
  else if (act === 'pbTest') pbTest();
  else if (act === 'pbSearch') pbSearch();
  else if (act === 'pbGet') pbGetFile(Number(el.dataset.i));
  else if (act === 'pbDismissStatus') pbClearStatus();
  else if (act === 'pbType') {
    const box = $('#pbQuery');
    if (box) pbQ = box.value.trim();
    pbType = el.dataset.v === 'video' ? 'video' : 'image';
    pbLast = null;   /* النتايج القديمة نوعها مختلف، فبنفضّيها لحد البحث الجديد */
    if (typeof render === 'function' && S.tab === 'settings') render();
  }
});

document.addEventListener('keydown', e => {
  if (e.target && e.target.id === 'pbQuery' && e.key === 'Enter') { e.preventDefault(); pbSearch(); }
});
