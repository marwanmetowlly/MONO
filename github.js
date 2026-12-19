'use strict';
/* ---------- ربط GitHub داخل MONO (قراءة بس) ----------
   Personal Access Token واحد بيتلصق مرة واحدة وبيتخزن على الجهاز (localStorage)
   زي ElevenLabs وPixabay بالظبط. الوظيفة هنا: قايمة ملفات ريبو marwanmetowlly/MONO،
   قراءة محتوى ملف، وآخر الكوميتات — قراءة بس، مفيش كتابة ولا push من التطبيق.
   النداءات على https://api.github.com بهيدر Authorization: Bearer <token>.
   الكاش دقيقتين عشان التنقل بين التابات مايستهلكش من حد الطلبات، وزرار «تحديث» بيتخطاه. */

const GH_STORE = 'mono_github_v1';
const GH_STATUS_STORE = 'mono_github_status_v1';
const GH_CACHE_STORE = 'mono_github_cache_v1';
const GH_CACHE_MS = 2 * 60 * 1000;
const GH_API = 'https://api.github.com';
const GH_OWNER = 'marwanmetowlly';
const GH_REPO_NAME = 'MONO';
const GH_REPO = GH_OWNER + '/' + GH_REPO_NAME;
const GH_TOKENS_PAGE = 'https://github.com/settings/tokens';
const GH_REPO_PAGE = 'https://github.com/' + GH_REPO;
const GH_MAX_CHARS = 20000;

const GH_ERR = {
  nokey: 'لسه مفيش توكن. الصق Personal Access Token الأول.',
  empty: 'خانة التوكن فاضية.',
  short: 'التوكن قصير أوي. توكن GitHub بيبدأ بـghp_ أو github_pat_ وطوله أطول من كده بكتير.',
  offline: 'تعذر الاتصال بـGitHub. اتأكد من النت أو جرّب بعد شوية.',
  auth: 'التوكن مرفوض (401). اعمل توكن جديد من GitHub ← Settings ← Developer settings ← Personal access tokens، واتأكد إنك نسخته كله.',
  scope: 'GitHub رفض الطلب (403) — التوكن مالوش صلاحية كفاية، أو عدّيت حد الطلبات. لو التوكن fine-grained لازم يكون مسموح له على الريبو ده ويقرأ Contents.',
  rate: 'عدّيت حد طلبات GitHub. من غير توكن الحد 60 طلب في الساعة — استنى شوية أو استخدم توكن.',
  missing: 'الريبو مش موجود أو التوكن مالوش صلاحية عليه (404).',
  badjson: 'رد GitHub مش مفهوم. جرّب تاني بعد شوية.',
  big: 'الملف كبير أوي على العرض هنا (أكبر من ميجا). افتحه على GitHub.',
  binary: 'الملف ده مش نص (صورة أو خط) — بيتعرض على GitHub بس.'
};

let ghConn = null;
let ghTab = 'files';        /* files | commits */
let ghFiles = null;         /* [{path,size}] */
let ghCommits = null;       /* [{sha,msg,author,date}] */
let ghBusy = false;
let ghQuery = '';           /* فلتر قايمة الملفات */

/* ---------- التخزين ---------- */
function ghLoad() {
  try { return JSON.parse(localStorage.getItem(GH_STORE) || 'null'); } catch (e) { return null; }
}
function ghSave(patch) {
  ghConn = Object.assign({}, ghLoad() || {}, patch || {});
  try { localStorage.setItem(GH_STORE, JSON.stringify(ghConn)); } catch (e) {}
  return ghConn;
}
function ghForget() {
  ghConn = null;
  try { localStorage.removeItem(GH_STORE); localStorage.removeItem(GH_CACHE_STORE); } catch (e) {}
  ghFiles = null; ghCommits = null;
}
function ghGet() { if (!ghConn) ghConn = ghLoad(); return ghConn; }
function ghReady() {
  const c = ghGet();
  return !!(c && c.token && c.connected !== false);
}
function ghToken() { const c = ghGet() || {}; return String(c.token || ''); }
function ghCleanToken(v) { return String(v || '').replace(/[\s\u200B-\u200D\uFEFF]/g, ''); }

/* ---------- الحالة الظاهرة ---------- */
function ghLoadStatus() {
  try {
    const s = JSON.parse(localStorage.getItem(GH_STATUS_STORE) || 'null');
    if (!s || typeof s.message !== 'string' || !s.message) return null;
    return { message: s.message, kind: ['ok', 'info'].includes(s.kind) ? s.kind : 'error' };
  } catch (e) { return null; }
}
function ghStatusMarkup() {
  const s = ghLoadStatus();
  if (!s) return '';
  const role = s.kind === 'error' ? 'alert' : 'status';
  const live = s.kind === 'error' ? 'assertive' : 'polite';
  return `<div class="t-status t-status-${s.kind}" role="${role}" aria-live="${live}"><p>${esc(s.message)}</p><button type="button" data-hact="ghDismissStatus">إخفاء الرسالة</button></div>`;
}
function ghSetStatus(message, kind) {
  const s = { message: String(message || ''), kind: kind || 'error' };
  try { localStorage.setItem(GH_STATUS_STORE, JSON.stringify(s)); } catch (e) {}
  const el = $('#ghStatus');
  if (el) el.innerHTML = ghStatusMarkup();
}
function ghClearStatus() {
  try { localStorage.removeItem(GH_STATUS_STORE); } catch (e) {}
  const el = $('#ghStatus');
  if (el) el.innerHTML = '';
}

/* ---------- كاش دقيقتين ---------- */
function ghCacheAll() {
  try {
    const d = JSON.parse(localStorage.getItem(GH_CACHE_STORE) || 'null');
    return d && typeof d === 'object' ? d : {};
  } catch (e) { return {}; }
}
function ghCacheGet(k) {
  const hit = ghCacheAll()[k];
  if (!hit || !hit.ts || (Date.now() - hit.ts) > GH_CACHE_MS) return null;
  return hit.data || null;
}
function ghCacheSet(k, data) {
  const all = ghCacheAll();
  all[k] = { ts: Date.now(), data };
  try { localStorage.setItem(GH_CACHE_STORE, JSON.stringify(all)); } catch (e) {}
}

/* ---------- النداءات ---------- */
function ghHeaders() {
  const h = { 'Accept': 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
  const t = ghToken();
  if (t) h['Authorization'] = 'Bearer ' + t;
  return h;
}

async function ghCall(path) {
  let res;
  try {
    res = await fetch(GH_API + path, { headers: ghHeaders(), cache: 'no-store' });
  } catch (e) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new Error(GH_ERR.offline);
    throw new Error(GH_ERR.offline);
  }
  if (res.status === 401) throw new Error(GH_ERR.auth);
  if (res.status === 404) throw new Error(GH_ERR.missing);
  if (res.status === 403 || res.status === 429) {
    let left = '';
    try { left = res.headers.get('x-ratelimit-remaining') || ''; } catch (e) {}
    if (left === '0' || res.status === 429) throw new Error(GH_ERR.rate);
    throw new Error(GH_ERR.scope);
  }
  if (!res.ok) throw new Error('GitHub رجّع ' + res.status + '. جرّب بعد شوية.');
  try { return await res.json(); } catch (e) { throw new Error(GH_ERR.badjson); }
}

async function ghListFiles(noCache) {
  if (!noCache) {
    const c = ghCacheGet('files');
    if (c) return c;
  }
  const d = await ghCall('/repos/' + GH_REPO + '/git/trees/main?recursive=1');
  const list = (d && d.tree ? d.tree : [])
    .filter(x => x && x.type === 'blob')
    .map(x => ({ path: String(x.path || ''), size: Number(x.size || 0) }))
    .filter(x => x.path);
  ghCacheSet('files', list);
  return list;
}

async function ghListCommits(noCache) {
  if (!noCache) {
    const c = ghCacheGet('commits');
    if (c) return c;
  }
  const d = await ghCall('/repos/' + GH_REPO + '/commits?per_page=10');
  const list = (Array.isArray(d) ? d : []).map(x => {
    const cm = x.commit || {};
    return {
      sha: String(x.sha || '').slice(0, 7),
      msg: String((cm.message || '').split('\n')[0] || '').slice(0, 200),
      author: (cm.author && cm.author.name) || (x.author && x.author.login) || '',
      date: (cm.author && cm.author.date) || ''
    };
  });
  ghCacheSet('commits', list);
  return list;
}

function ghB64(b64) {
  const bin = atob(String(b64 || '').replace(/\s/g, ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  try { return new TextDecoder('utf-8').decode(bytes); } catch (e) { return bin; }
}

async function ghReadFile(path) {
  const d = await ghCall('/repos/' + GH_REPO + '/contents/' + path.split('/').map(encodeURIComponent).join('/'));
  if (!d || Array.isArray(d)) throw new Error(GH_ERR.missing);
  if (d.encoding !== 'base64' || !d.content) throw new Error(GH_ERR.big);
  if (/^image\/|^font\/|^application\/(zip|pdf|octet-stream)/.test(String(d.type || ''))) throw new Error(GH_ERR.binary);
  const text = ghB64(d.content);
  if (/\u0000/.test(text.slice(0, 400))) throw new Error(GH_ERR.binary);
  return { name: d.name || path, size: Number(d.size || 0), text };
}

/* ---------- الكارت ---------- */
function githubCard() {
  const c = ghGet() || {};
  const on = ghReady();

  if (!on) return `<div class="card g-card">
    <div class="row between"><h3>GitHub</h3><span class="g-dot"></span></div>
    <p class="muted">قراءة ملفات ريبو <b dir="ltr">${GH_REPO}</b> وآخر الكوميتات من جوه التطبيق. محتاج Personal Access Token واحد — بيتخزن على الجهاز ده لوحده، وقراءة بس (مفيش كتابة ولا push).</p>
    <div class="row" style="margin-top:10px"><button data-hact="ghOpenTokens">افتح صفحة التوكنات</button></div>
    <ol class="muted" style="margin:10px 0 0;padding-inline-start:18px;line-height:1.9">
      <li>من الصفحة اللي فتحت: <b>Generate new token</b> (كلاسيك).</li>
      <li>اختار صلاحية <b>repo</b> (أو <b>public_repo</b> كفاية لو الريبو عام).</li>
      <li>دوس <b>Generate token</b> وانسخه (بيظهر مرة واحدة).</li>
      <li>ارجع هنا، الصقه في الخانة، ودوس <b>حفظ وربط</b>.</li>
    </ol>
    <label style="margin-top:12px">Personal Access Token</label><input id="ghTokenPaste" type="password" dir="ltr" autocomplete="off" placeholder="ghp_…">
    <div class="row" style="margin-top:12px"><button class="primary" data-hact="ghSaveToken">حفظ وربط</button></div>
    <p class="muted" style="margin:10px 0 0">التوكن بيتخزن على الجهاز ده بس ومش بيدخل في أي تصدير ولا نسخة احتياطية. التطبيق بيقرا بس — مفيش تعديل ولا رفع ملفات على الريبو.</p>
    <div id="ghStatus">${ghStatusMarkup()}</div>
  </div>`;

  const who = c.login ? ' — الحساب <b dir="ltr">' + esc(c.login) + '</b>' : '';
  if (!ghFiles || !ghCommits) { if (!ghBusy) setTimeout(() => ghLoadData(false), 0); }
  return `<div class="card g-card">
    <div class="row between"><h3>GitHub</h3><span class="g-dot on"></span></div>
    <p class="muted">متصل${who}. الريبو: <b dir="ltr">${GH_REPO}</b>${c.checked ? ' — آخر اختبار ' + ghAgo(c.checked) : ''}. التوكن على الجهاز ده بس.</p>
    <div class="row"><button data-hact="ghRefresh">تحديث</button><button data-hact="ghTest">اختبر الاتصال</button><button data-hact="ghEditToken">تغيير التوكن</button><button class="danger" data-hact="ghOff">قطع الربط</button></div>

    <div class="seg" role="group" aria-label="اللي بيتعرض">
      <button class="${ghTab === 'files' ? 'on' : ''}" data-hact="ghTab" data-v="files">الملفات</button>
      <button class="${ghTab === 'commits' ? 'on' : ''}" data-hact="ghTab" data-v="commits">آخر الكوميتات</button>
    </div>
    <div id="ghStatus">${ghStatusMarkup()}</div>
    <div id="ghResults">${ghResultsHTML()}</div>
    <p class="muted" style="margin:10px 0 0">قراءة بس من GitHub API: قايمة ملفات الفرع main، محتوى أي ملف، وآخر 10 كوميتات. البيانات متكاشة دقيقتين و«تحديث» بيجيب الأحدث.</p>
  </div>`;
}

function ghAgo(ts) {
  const m = Math.max(0, Math.round((Date.now() - ts) / 60000));
  if (m < 1) return 'دلوقتي';
  if (m < 60) return 'من ' + m + ' دقيقة';
  const h = Math.round(m / 60);
  if (h < 24) return 'من ' + h + ' ساعة';
  return 'من ' + Math.round(h / 24) + ' يوم';
}

function ghSize(n) {
  const b = Number(n) || 0;
  if (b < 1024) return b + ' بايت';
  if (b < 1024 * 1024) return (b / 1024).toFixed(1) + ' ك.ب';
  return (b / 1024 / 1024).toFixed(1) + ' م.ب';
}

function ghDate(iso) {
  if (!iso) return '';
  try { return new Date(iso).toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' }); } catch (e) { return String(iso); }
}

function ghResultsHTML() {
  if (ghTab === 'commits') {
    if (!ghCommits) return '<div class="empty">دوس «تحديث» عشان يجيب آخر الكوميتات.</div>';
    if (!ghCommits.length) return '<div class="empty">مفيش كوميتات ظاهرة.</div>';
    return `<div class="gh-list">${ghCommits.map(x => `
      <div class="gh-row">
        <div class="gh-main">
          <div class="gh-msg">${esc(x.msg || '(بدون رسالة)')}</div>
          <div class="muted">${esc(x.author || '')}${x.date ? ' — ' + esc(ghDate(x.date)) : ''}</div>
        </div>
        <code class="gh-sha" dir="ltr">${esc(x.sha)}</code>
      </div>`).join('')}</div>`;
  }
  if (!ghFiles) return '<div class="empty">دوس «تحديث» عشان يجيب قايمة الملفات.</div>';
  const q = String(ghQuery || '').trim().toLowerCase();
  const list = q ? ghFiles.filter(f => f.path.toLowerCase().indexOf(q) !== -1) : ghFiles;
  if (!list.length) return `<div class="empty">مفيش ملفات بالاسم ده.</div>`;
  return `<label style="margin-top:12px">فلتر بالاسم</label>
    <input id="ghFilter" placeholder="مثلاً: app.js" value="${esc(ghQuery || '')}">
    <div class="gh-list">${list.map(f => `
      <div class="gh-row">
        <div class="gh-main"><div class="gh-path" dir="ltr">${esc(f.path)}</div><div class="muted">${ghSize(f.size)}</div></div>
        <button data-hact="ghOpen" data-path="${esc(f.path)}">افتح</button>
      </div>`).join('')}</div>`;
}

function ghRenderResults() {
  const el = $('#ghResults');
  if (el) el.innerHTML = ghResultsHTML();
}

/* ---------- الأفعال ---------- */
async function ghLoadData(noCache) {
  if (ghBusy) return;
  ghBusy = true;
  if (noCache) ghSetStatus('بجيب بيانات الريبو…', 'info');
  const b = document.querySelector('[data-hact="ghRefresh"]');
  if (b) b.disabled = true;
  try {
    ghFiles = await ghListFiles(noCache);
    ghCommits = await ghListCommits(noCache);
    ghRenderResults();
    ghSetStatus('اتحدّث ✓ — ' + ghFiles.length + ' ملف و' + ghCommits.length + ' كوميت من GitHub.', 'ok');
  } catch (e) {
    ghSetStatus(e.message || String(e), 'error');
    ghRenderResults();
  } finally {
    ghBusy = false;
    const b2 = document.querySelector('[data-hact="ghRefresh"]');
    if (b2) b2.disabled = false;
  }
}

async function ghTest() {
  ghSetStatus('بجرّب التوكن…', 'info');
  try {
    const repo = await ghCall('/repos/' + GH_REPO);
    let who = '';
    try {
      const me = await ghCall('/user');
      if (me && me.login) { who = ' — الحساب ' + me.login; ghSave({ login: me.login }); }
    } catch (e) {}
    ghSave({ checked: Date.now() });
    const full = repo && repo.full_name ? repo.full_name : GH_REPO;
    ghSetStatus('الاتصال شغال ✓ — التوكن بيقرا ' + full + who + '.', 'ok');
    if (typeof render === 'function' && S.tab === 'settings') render();
  } catch (e) {
    ghSetStatus(e.message || String(e), 'error');
    if (typeof render === 'function' && S.tab === 'settings') render();
  }
}

async function ghOpenFile(path) {
  if (!path) return;
  ghSetStatus('بجيب محتوى ' + path + '…', 'info');
  try {
    const f = await ghReadFile(path);
    const cut = f.text.length > GH_MAX_CHARS;
    const body = cut ? f.text.slice(0, GH_MAX_CHARS) : f.text;
    openSheet(`<h2 dir="ltr" style="text-align:start">${esc(f.name)}</h2>
      <p class="muted">من <b dir="ltr">${GH_REPO}</b> — ${ghSize(f.size)}${cut ? ' — أول ' + GH_MAX_CHARS.toLocaleString('en-US') + ' حرف بس' : ''}</p>
      <pre class="gh-code" dir="ltr">${esc(body)}</pre>
      <div class="row" style="margin-top:12px"><button data-hact="ghCopy" data-path="${esc(path)}">نسخ المحتوى</button><button data-act="close">إغلاق</button></div>`);
    ghSetStatus('اتفتح ✓ — ' + f.name + '.', 'ok');
  } catch (e) {
    ghSetStatus(e.message || String(e), 'error');
  }
}

async function ghCopy(path) {
  const pre = document.querySelector('.gh-code');
  if (!pre) return;
  try {
    await navigator.clipboard.writeText(pre.textContent || '');
    toast('اتنسخ');
  } catch (e) {
    toast('المتصفح منع النسخ — حدد النص وانسخه بنفسك');
  }
}

function ghSaveToken(inputId) {
  const el = $('#' + (inputId || 'ghTokenPaste'));
  const t = ghCleanToken(el && el.value);
  if (!t) return ghSetStatus(GH_ERR.empty, 'error');
  if (t.length < 20) return ghSetStatus(GH_ERR.short, 'error');
  ghSave({ token: t, connected: true });
  ghSetStatus('بجرّب التوكن…', 'info');
  ghTest();
}

function ghEditToken() {
  openSheet(`<h2>GitHub</h2>
    <p class="muted">غيّر Personal Access Token. التوكن الجديد بيتخزن على الجهاز ده بس.</p>
    <label>Personal Access Token</label><input id="ghTokenPaste2" type="password" dir="ltr" autocomplete="off" placeholder="ghp_…">
    <div class="row" style="margin-top:14px"><button class="primary" data-hact="ghSaveToken2">حفظ</button><button data-act="close">إلغاء</button></div>`);
}

function ghSaveToken2() {
  const el = $('#ghTokenPaste2');
  const t = ghCleanToken(el && el.value);
  if (!t) return toast(GH_ERR.empty);
  if (t.length < 20) return toast(GH_ERR.short);
  ghSave({ token: t, connected: true });
  if (typeof closeSheet === 'function') closeSheet();
  ghTest();
}

function ghOff() {
  ghForget();
  ghClearStatus();
  toast('اتقطع الربط بـGitHub');
  if (typeof render === 'function' && S.tab === 'settings') render();
}

function ghOpenTokens() {
  try { window.open(GH_TOKENS_PAGE, '_blank', 'noopener'); }
  catch (e) { toast(GH_TOKENS_PAGE); }
}

/* ---------- الأحداث ---------- */
document.addEventListener('click', e => {
  const el = e.target.closest('[data-hact]');
  if (!el) return;
  const act = el.dataset.hact;
  if (act === 'ghOpenTokens') ghOpenTokens();
  else if (act === 'ghSaveToken') ghSaveToken();
  else if (act === 'ghSaveToken2') ghSaveToken2();
  else if (act === 'ghEditToken') ghEditToken();
  else if (act === 'ghOff') ghOff();
  else if (act === 'ghTest') ghTest();
  else if (act === 'ghRefresh') ghLoadData(true);
  else if (act === 'ghOpen') ghOpenFile(el.dataset.path);
  else if (act === 'ghCopy') ghCopy(el.dataset.path);
  else if (act === 'ghDismissStatus') ghClearStatus();
  else if (act === 'ghTab') {
    ghTab = el.dataset.v === 'commits' ? 'commits' : 'files';
    if (typeof render === 'function' && S.tab === 'settings') render();
    if (!ghFiles || !ghCommits) ghLoadData(false);
  }
});

document.addEventListener('input', e => {
  if (e.target && e.target.id === 'ghFilter') {
    ghQuery = e.target.value;
    const el = $('#ghResults');
    if (el) {
      const pos = e.target.selectionStart;
      el.innerHTML = ghResultsHTML();
      const f = $('#ghFilter');
      if (f) { f.focus(); try { f.setSelectionRange(pos, pos); } catch (err) {} }
    }
  }
});
