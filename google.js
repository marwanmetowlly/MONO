'use strict';
/* ---------- ربط جوجل داخل MONO ----------
   الدخول بيحصل في المتصفح عند جوجل بـ flow الكود + PKCE مع access_type=offline،
   فبناخد refresh token ونجدد بيه من غير ما المستخدم يعمل دخول كل شوية.
   مفيش client secret في التطبيق: تبديل الكود وتجديد التوكن بيتموا على سيرفر MONO (الـWorker). */

const G_CLIENT = '958226681526-eocn075dcsou9fprcclma388r5d0fn5k.apps.googleusercontent.com';
const G_SCOPES = [
  'openid',
  'email',
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.appdata',
  'https://www.googleapis.com/auth/spreadsheets'
].join(' ');
const G_STORE = 'mono_google_v1';
const G_PKCE = 'mono_google_pkce';
const G_SRV = 'https://mono-telegram.mono-telegram-bot.workers.dev';
const G_REDIRECT = (location.origin + location.pathname).replace(/index\.html$/, '');
const GIS_SRC = 'https://accounts.google.com/gsi/client';
const G_ERR = {
  offline: 'تعذر الاتصال بجوجل. اتأكد من النت وجرب تاني.',
  expired: 'انتهت جلسة جوجل. اضغط "ربط حساب جوجل" تاني.',
  scope: 'صلاحيات جوجل ناقصة. اقطع الربط واربط تاني ووافق على كل الصلاحيات.',
  denied: 'جوجل ما أكملش الطلب. لو ظهرت شاشة "التطبيق مش موثّق" اضغط Advanced ثم "الانتقال إلى MONO (غير آمن)".',
  lib: 'تعذر تحميل مكتبة تسجيل الدخول من جوجل. اتأكد من النت وجرب تاني.',
  blocked: 'المتصفح منع نافذة تسجيل الدخول. اسمح بالنوافذ المنبثقة وجرب تاني.',
  server: 'سيرفر MONO مش راضي يكمّل الربط. جرب تاني بعد شوية.'
};

let gTok = null, gClient = null, gisLoad = null, gWaiting = null, gBooted = false;

function gLoadState() { try { const s = JSON.parse(localStorage.getItem(G_STORE) || 'null'); if (s && (s.access_token || s.refresh_token)) return s; } catch (e) {} return null; }
function gSaveState(t) { gTok = t; try { localStorage.setItem(G_STORE, JSON.stringify(t)); } catch (e) {} }
function gForget() { gTok = null; gWaiting = null; try { localStorage.removeItem(G_STORE); } catch (e) {} }
function gEmail() { return (gTok && gTok.email) || ''; }
function gAlive() { return !!(gTok && gTok.access_token && gTok.exp && gTok.exp - 120000 > Date.now()); }

/* مكتبة جوجل بتتحمّل وقت الاستخدام بس (مش مع فتح الموقع) */
function gLoadGis() {
  if (window.google && google.accounts && google.accounts.oauth2) return Promise.resolve();
  if (gisLoad) return gisLoad;
  gisLoad = new Promise((resolve, reject) => {
    const sc = document.createElement('script');
    sc.src = GIS_SRC; sc.async = true; sc.defer = true;
    sc.onload = () => (window.google && google.accounts && google.accounts.oauth2) ? resolve() : reject(new Error(G_ERR.lib));
    sc.onerror = () => reject(new Error(G_ERR.lib));
    document.head.appendChild(sc);
    setTimeout(() => { if (!(window.google && google.accounts)) reject(new Error(G_ERR.lib)); }, 15000);
  }).catch(e => { gisLoad = null; throw e; });
  return gisLoad;
}

function gClientInit() {
  if (gClient) return gClient;
  gClient = google.accounts.oauth2.initTokenClient({
    client_id: G_CLIENT,
    scope: G_SCOPES,
    callback: r => { const w = gWaiting; if (w) w(r); },
    error_callback: err => { const w = gWaiting; if (w) w({ error: (err && (err.type || err.message)) || 'popup' }); }
  });
  return gClient;
}

/* توكن: تفاعلي (بضغطة من المستخدم) أو صامت (لو جلسة جوجل لسه شغالة، من غير ما يسأله) */
async function gRequest(interactive) {
  await gLoadGis();
  const c = gClientInit();
  const r = await new Promise(resolve => {
    const done = v => { clearTimeout(to); gWaiting = null; resolve(v); };
    const to = setTimeout(() => { if (gWaiting) { gWaiting = null; resolve({ error: 'timeout' }); } }, interactive ? 180000 : 20000);
    gWaiting = done;
    try { c.requestAccessToken({ prompt: interactive ? 'consent' : '' }); }
    catch (e) { clearTimeout(to); gWaiting = null; resolve({ error: 'popup' }); }
  });
  if (!r || r.error || !r.access_token) {
    const t = (r && r.error) || '';
    if (!interactive) return null;
    if (/popup|interaction|blocked|idpiframe/i.test(t)) throw new Error(G_ERR.blocked);
    throw new Error(G_ERR.denied);
  }
  const exp = Date.now() + ((r.expires_in || 3600) * 1000);
  gSaveState(Object.assign({}, gTok || gLoadState() || {}, { access_token: r.access_token, exp, scope: r.scope || G_SCOPES }));
  return r.access_token;
}

/* ---------- PKCE و flow الكود ---------- */
function gB64(buf) {
  const b = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function gRand(n) {
  const a = new Uint8Array(n);
  crypto.getRandomValues(a);
  return gB64(a.buffer);
}

/* لينك الموافقة: بنحفظ الـverifier والـstate ونروح لجوجل (صفحة كاملة مش نافذة، عشان الموبايل) */
async function gAuthUrl() {
  const verifier = gRand(48);
  const state = gRand(16);
  const chal = gB64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  try { sessionStorage.setItem(G_PKCE, JSON.stringify({ verifier, state })); } catch (e) {}
  const p = new URLSearchParams({
    client_id: G_CLIENT,
    redirect_uri: G_REDIRECT,
    response_type: 'code',
    scope: G_SCOPES,
    access_type: 'offline',
    include_granted_scopes: 'true',
    code_challenge: chal,
    code_challenge_method: 'S256',
    state
  });
  const st = gTok || gLoadState();
  if (!(st && st.refresh_token)) p.set('prompt', 'consent');  /* مرة واحدة بس عشان ناخد refresh token */
  return 'https://accounts.google.com/o/oauth2/v2/auth?' + p.toString();
}

/* نداء لسيرفر MONO (الـWorker) اللي بيعمل التبديل والتجديد بالـsecret */
async function gServer(path, payload) {
  let res;
  try {
    res = await fetch(G_SRV + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  } catch (e) { throw new Error(G_ERR.offline); }
  const d = await res.json().catch(() => null);
  if (!res.ok || !d) {
    const err = new Error((d && (d.error_description || d.error)) || G_ERR.server);
    err.status = res.status;
    err.code = (d && d.error) || '';
    throw err;
  }
  return d;
}

/* تجديد بالـrefresh token — بيرجع access token جديد، أو null لو التجديد مش متاح دلوقتي */
async function gRefreshRemote(refresh) {
  if (!refresh) return null;
  let d;
  try { d = await gServer('/google/refresh', { refresh_token: refresh }); }
  catch (e) {
    if (e.code === 'invalid_grant') { gForget(); throw new Error(G_ERR.expired); }
    return null;
  }
  if (!d.access_token) return null;
  gSaveState(Object.assign({}, gTok || {}, {
    access_token: d.access_token,
    exp: Date.now() + ((d.expires_in || 3600) * 1000),
    scope: d.scope || (gTok && gTok.scope) || G_SCOPES,
    refresh_token: d.refresh_token || refresh,
    id_token: d.id_token || (gTok && gTok.id_token) || '',
    id_exp: d.id_token ? (Date.now() + ((d.expires_in || 3600) * 1000)) : ((gTok && gTok.id_exp) || 0)
  }));
  return d.access_token;
}

/* توكن صالح للاستخدام — بالترتيب: التوكن الحالي، ثم refresh token، ثم محاولة صامتة، وبعد كده بس يطلب ربط */
async function gToken() {
  if (!gTok) gTok = gLoadState();
  if (gAlive()) return gTok.access_token;
  if (gTok && gTok.refresh_token) {
    const t = await gRefreshRemote(gTok.refresh_token);
    if (t) return t;
  }
  const s = await gRequest(false).catch(() => null);
  if (s) return s;
  /* مش بنمسح التوكن هنا: المحاولة الصامتة ممكن تفشل مؤقتًا (كوكيز الطرف التالت مثلًا) */
  throw new Error(G_ERR.expired);
}

/* نداء لأي API من جوجل بأخطاء عربية مفهومة */
async function gApi(path, opts, retried) {
  const tok = await gToken();
  const o = Object.assign({}, opts || {});
  o.headers = Object.assign({ Authorization: 'Bearer ' + tok }, o.headers || {});
  let res;
  try { res = await fetch(/^https?:/.test(path) ? path : 'https://www.googleapis.com' + path, o); }
  catch (e) { throw new Error(G_ERR.offline); }
  if (res.status === 401) {
    if (!retried && gTok && gTok.refresh_token) {
      const t = await gRefreshRemote(gTok.refresh_token).catch(() => null);
      if (t) return gApi(path, opts, true);
    }
    gForget(); render(); throw new Error(G_ERR.expired);
  }
  if (res.ok) return res;
  let msg = '';
  try { const j = await res.json(); msg = (j && j.error && (j.error.message || j.error)) || ''; } catch (e) {}
  msg = String(msg || '').slice(0, 160);
  if (res.status === 403) {
    if (/scope|permission|insufficient/i.test(msg)) throw new Error(G_ERR.scope);
    if (/quota|rate|limit/i.test(msg)) throw new Error('جوجل رفض الطلب: وصلنا لحد الاستخدام. جرب بعد شوية.');
    throw new Error('جوجل رفض الوصول لهذا الملف. اتأكد إن الحساب عنده صلاحية عليه.');
  }
  if (res.status === 404) throw new Error('الملف مش موجود أو اتشال من درايف.');
  if (res.status === 429) throw new Error('طلبات كتير على جوجل في وقت قصير. استنى دقيقة وجرب تاني.');
  throw new Error('جوجل رجّع خطأ (' + res.status + ')' + (msg ? ': ' + msg : '') + '. جرب تاني.');
}

async function gJson(path, opts) {
  const r = await gApi(path, opts);
  try { return await r.json(); } catch (e) { return null; }
}

async function gWho() {
  const r = await gJson('/drive/v3/about?fields=user(displayName,emailAddress)');
  const u = (r && r.user) || {};
  return { email: u.emailAddress || '', name: u.displayName || '' };
}

/* ---------- الرجوع من جوجل بعد الموافقة ---------- */
function gCleanUrl() { try { history.replaceState(null, '', G_REDIRECT); } catch (e) {} }

async function gBoot() {
  if (gBooted) return;
  gBooted = true;
  const q = new URLSearchParams(location.search);
  const code = q.get('code') || '';
  const state = q.get('state') || '';
  const err = q.get('error') || '';
  if (!code && !err) return;
  if (err) { gCleanUrl(); toast('جوجل ما أكملش الربط (' + err + '). جرب تاني.'); return; }
  let saved = null;
  try { saved = JSON.parse(sessionStorage.getItem(G_PKCE) || 'null'); } catch (e) {}
  if (!saved || !saved.verifier || saved.state !== state) { gCleanUrl(); toast(G_ERR.denied); return; }
  try {
    toast('بكمّل الربط مع جوجل…');
    const d = await gServer('/google/exchange', { code, code_verifier: saved.verifier, redirect_uri: G_REDIRECT });
    if (!d.access_token) throw new Error(G_ERR.server);
    const old = gTok || gLoadState() || {};
    gSaveState(Object.assign({}, old, {
      access_token: d.access_token,
      exp: Date.now() + ((d.expires_in || 3600) * 1000),
      scope: d.scope || G_SCOPES,
      refresh_token: d.refresh_token || old.refresh_token || '',
      id_token: d.id_token || old.id_token || '',
      id_exp: d.id_token ? (Date.now() + ((d.expires_in || 3600) * 1000)) : (old.id_exp || 0)
    }));
    try { sessionStorage.removeItem(G_PKCE); } catch (e) {}
    gCleanUrl();
    try { const info = await gWho(); gSaveState(Object.assign({}, gTok || {}, info)); } catch (e) {}
    logEvt('ربط جوجل', gEmail() || '', true);
    try { render(); } catch (e) {}
    toast('اتربط حساب جوجل ✓');
    /* لو المزامنة السحابية شغالة: نكمّلها على طول بعد الربط */
    try { if (typeof memOn === 'function' && memOn() && typeof memSync === 'function') setTimeout(() => memSync({ quiet: true }), 600); } catch (e) {}
  } catch (e) {
    gCleanUrl();
    try { logEvt('ربط جوجل', e.message, false); } catch (e2) {}
    toast(e.message);
    try { render(); } catch (e2) {}
  }
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => { gBoot(); });
else setTimeout(gBoot, 0);

async function gJson(path, opts) {
  const r = await gApi(path, opts);
  try { return await r.json(); } catch (e) { return null; }
}

async function gWho() {
  const r = await gJson('/drive/v3/about?fields=user(displayName,emailAddress)');
  const u = (r && r.user) || {};
  return { email: u.emailAddress || '', name: u.displayName || '' };
}

async function gConnect() {
  try {
    toast('بفتح تسجيل دخول جوجل…');
    location.assign(await gAuthUrl());
  } catch (e) {
    try { logEvt('ربط جوجل', e.message, false); } catch (e2) {}
    toast(e.message);
  }
}

async function gOpenDrive() {
  if (!gTok && !gLoadState()) return toast('اربط حساب جوجل الأول');
  driveSheet();
}

function gDisconnect() {
  if (!confirm('قطع الربط بجوجل؟ MONO مش هيقدر يقرا درايف لحد ما تربط تاني.')) return;
  try { if (window.google && google.accounts && google.accounts.oauth2 && gTok && gTok.access_token) google.accounts.oauth2.revoke(gTok.access_token, () => {}); } catch (e) {}
  const was = gEmail();
  gForget();
  try { sessionStorage.removeItem(G_PKCE); } catch (e) {}
  try { logEvt('قطع ربط جوجل', was, true); } catch (e) {}
  try { render(); } catch (e) {}
  toast('اتقطع الربط بجوجل');
}

/* كارت جوجل في الإعدادات */
function googleCard() {
  if (!gTok) gTok = gLoadState();
  const on = !!(gTok && gTok.access_token);
  const mail = (gTok && gTok.email) || '';
  return `<div class="card g-card">
    <div class="row between"><h3>جوجل (درايف ودوكس وشيتس)</h3><span class="g-dot ${on ? 'on' : ''}"></span></div>
    ${on ? `<p class="muted">متصل${mail ? ' بحساب <b dir="ltr">' + esc(mail) + '</b>' : ''}. MONO بيقرا ملفاتك ويكتب ملفات جديدة لما تطلب، والتوكن متخزن على الجهاز ده بس.</p>
      <div class="row"><button data-gact="gDrive">تصفح درايف</button><button data-gact="gReconnect">تحديث الصلاحية</button><button class="danger" data-gact="gOff">قطع الربط</button></div>`
    : `<p class="muted">اربط حساب جوجل عشان تتصفح درايف، تفتح Google Doc أو Sheet وتقراه، وتصدّر رد الوكيل كملف جديد في درايف. الدخول بيحصل في المتصفح عند جوجل، ومفيش client secret في التطبيق.</p>
      <button class="primary" data-gact="gOn">ربط حساب جوجل</button>`}
    <p class="muted" style="margin:10px 0 0">الصلاحيات المطلوبة: قراءة ملفات درايف، وإنشاء ملفات جديدة، وشيتس. مش بيتمسح حاجة، ومفيش قراءة لبريد أو كالندر في المرحلة دي.</p>
  </div>`;
}

document.addEventListener('click', e => {
  const el = e.target.closest('[data-gact]');
  if (!el) return;
  const a = el.dataset.gact;
  if (a === 'gOn') gConnect();
  else if (a === 'gOff') gDisconnect();
  else if (a === 'gReconnect') gConnect();
  else if (a === 'gDrive') gOpenDrive();
  else if (a === 'gMore') gLoadPage(false);
  else if (a === 'gClose') closeSheet();
  else if (a === 'gOpen') gOpenFile(+el.dataset.i);
  else if (a === 'gBack') driveSheet();
  else if (a === 'gAttach') gAttachToTask();
  else if (a === 'gCopy') { if (gCur) copyText(gCur.text); }
  else if (a === 'gExport') gExportSheet(el.dataset.id);
  else if (a === 'gMakeDoc') gMakeDoc();
  else if (a === 'gMakeSheet') gMakeSheet();
});

/* ---------- تصفح درايف ---------- */
const G_DOC = 'application/vnd.google-apps.document';
const G_SHEET = 'application/vnd.google-apps.spreadsheet';
const G_FOLDER = 'application/vnd.google-apps.folder';
const G_DRIVE_FIELDS = 'nextPageToken,files(id,name,mimeType,modifiedTime,size,owners(displayName))';
let gDrv = { q: '', files: [], next: null, busy: false, req: 0 };

function gTypeLabel(mime) {
  if (mime === G_DOC) return 'مستند';
  if (mime === G_SHEET) return 'جدول';
  if (mime === G_FOLDER) return 'فولدر';
  if (mime === 'application/pdf') return 'PDF';
  if (/presentation/.test(mime)) return 'عرض';
  if (/image\//.test(mime)) return 'صورة';
  if (/wordprocessing|msword/.test(mime)) return 'Word';
  if (/spreadsheet|ms-excel|csv/.test(mime)) return 'Excel';
  return 'ملف';
}
function gCanOpen(mime) { return mime === G_DOC || mime === G_SHEET; }
function gDate(iso) {
  if (!iso) return '';
  const d = new Date(iso); if (isNaN(d)) return '';
  return d.toLocaleDateString('ar-EG', { day: 'numeric', month: 'short', year: 'numeric' });
}
function gSize(n) {
  const b = Number(n || 0); if (!b) return '';
  if (b < 1024) return b + ' بايت';
  if (b < 1048576) return Math.round(b / 1024) + ' ك.ب';
  return (b / 1048576).toFixed(1) + ' م.ب';
}

async function gList(q, pageToken) {
  const p = new URLSearchParams({
    pageSize: '30',
    fields: G_DRIVE_FIELDS,
    orderBy: 'modifiedTime desc',
    q: q ? "name contains '" + q.replace(/'/g, "\\'") + "' and trashed = false" : 'trashed = false'
  });
  if (pageToken) p.set('pageToken', pageToken);
  const r = await gJson('/drive/v3/files?' + p.toString());
  return { files: (r && r.files) || [], next: (r && r.nextPageToken) || null };
}

function driveSheet() {
  gDrv = { q: '', files: [], next: null, busy: false, req: 0 };
  openSheet(`<div class="row between"><h2>درايف</h2><span class="muted g-acct" dir="ltr">${esc(gEmail())}</span></div>
    <input id="gSearch" type="search" placeholder="دوّر باسم الملف…" autocomplete="off" dir="auto">
    <div class="muted" style="margin:8px 0 4px">المستندات والجداول بتتفتح وتتقري كنص. غير كده بيتعرض نوعه بس.</div>
    <div id="gList" class="g-list"><div class="empty">بجيب ملفاتك…</div></div>
    <div class="row" style="margin-top:12px"><button data-gact="gMore" id="gMore" class="hidden">عرض المزيد</button><button data-gact="gClose">إغلاق</button></div>`);
  gLoadPage(true);
}

function gRowsHTML() {
  if (!gDrv.files.length) return '<div class="empty">' + (gDrv.q ? 'مفيش ملفات بالاسم ده.' : 'مفيش ملفات في درايف.') + '</div>';
  return gDrv.files.map((f, i) => `<div class="g-row">
      <div class="g-main"><div class="g-name">${esc(f.name)}</div>
        <div class="muted">${gTypeLabel(f.mimeType)}${f.modifiedTime ? ' • ' + gDate(f.modifiedTime) : ''}${f.size ? ' • ' + gSize(f.size) : ''}</div></div>
      ${gCanOpen(f.mimeType) ? `<button data-gact="gOpen" data-i="${i}">فتح</button>` : '<span class="g-no"></span>'}
    </div>`).join('');
}

function gPaint() {
  const el = $('#gList'); if (!el) return;
  el.innerHTML = gRowsHTML();
  const more = $('#gMore'); if (more) more.classList.toggle('hidden', !gDrv.next);
}

async function gLoadPage(reset) {
  if (gDrv.busy) return;
  const my = ++gDrv.req;
  gDrv.busy = true;
  const el = $('#gList');
  if (el && reset) el.innerHTML = '<div class="empty">بجيب ملفاتك…</div>';
  try {
    const r = await gList(gDrv.q, reset ? null : gDrv.next);
    if (my !== gDrv.req) return;
    gDrv.files = reset ? r.files : gDrv.files.concat(r.files);
    gDrv.next = r.next;
    gDrv.busy = false;
    gPaint();
  } catch (e) {
    gDrv.busy = false;
    if (el) el.innerHTML = '<div class="err">' + esc(e.message) + '</div>';
  }
}

let gSearchTimer;
function gSearchInput(v) {
  gDrv.q = String(v || '').trim();
  clearTimeout(gSearchTimer);
  gSearchTimer = setTimeout(() => gLoadPage(true), 420);
}

document.addEventListener('input', e => { if (e.target && e.target.id === 'gSearch') gSearchInput(e.target.value); });

/* ---------- فتح مستند/جدول وقراءته كنص ---------- */
let gCur = null;

async function gReadText(f) {
  const mime = f.mimeType === G_DOC ? 'text/plain' : 'text/csv';
  const res = await gApi('/drive/v3/files/' + encodeURIComponent(f.id) + '/export?mimeType=' + encodeURIComponent(mime));
  let txt = '';
  try { txt = await res.text(); } catch (e) { throw new Error('تعذر قراءة محتوى الملف من جوجل.'); }
  txt = (typeof normalizeText === 'function' ? normalizeText(txt) : txt).trim();
  if (!txt) throw new Error('الملف فاضي — مفيش نص يتقرا.');
  return txt;
}

async function gOpenFile(i) {
  const f = gDrv.files[i]; if (!f) return;
  openSheet(`<div class="row between"><h2>${esc(f.name)}</h2></div><div class="empty">بقرا الملف…</div>`);
  try {
    const txt = await gReadText(f);
    gCur = { file: f, text: txt };
    gFileSheet();
    logEvt('فتح ملف من درايف', f.name + ' — ' + txt.length + ' حرف', true);
  } catch (e) {
    openSheet(`<div class="row between"><h2>${esc(f.name)}</h2></div>
      <div class="err">${esc(e.message)}</div>
      <div class="row" style="margin-top:12px"><button data-gact="gBack">رجوع للدرايف</button><button data-gact="gClose">إغلاق</button></div>`);
    logEvt('فتح ملف من درايف', f.name + ' — ' + e.message, false);
  }
}

function gFileSheet() {
  const f = gCur.file, txt = gCur.text, cut = txt.length > FILE_LIMIT;
  const shown = cut ? txt.slice(0, FILE_LIMIT) : txt;
  openSheet(`<div class="row between"><h2>${esc(f.name)}</h2><span class="muted">${gTypeLabel(f.mimeType)}</span></div>
    <div class="muted">${esc(txt.length.toLocaleString('ar-EG'))} حرف${cut ? ' — بمعرض أول ' + FILE_LIMIT.toLocaleString('ar-EG') + ' حرف' : ''}</div>
    <div class="output g-read" dir="auto">${esc(shown)}</div>
    <div class="row" style="margin-top:12px">
      <button class="primary" data-gact="gAttach">إرفاق بمهمة</button>
      <button data-gact="gCopy">نسخ النص</button>
      <button data-gact="gBack">رجوع للدرايف</button>
      <button data-gact="gClose">إغلاق</button>
    </div>
    <p class="muted" style="margin:10px 0 0">الإرفاق بيحط نص الملف في المهمة، فالوكيل يقراه ويشتغل عليه.</p>`);
}

function gAttachToTask() {
  if (!gCur) return;
  if (!pagents().length) return toast('أضف وكيل الأول من تبويب الوكلاء');
  const f = gCur.file, txt = gCur.text;
  taskForm();
  attState = { name: f.name, text: txt.slice(0, FILE_LIMIT), chars: txt.length, truncated: txt.length > FILE_LIMIT };
  attBusy = false;
  if ($('#tTitle') && !$('#tTitle').value) $('#tTitle').value = f.name.slice(0, 80);
  renderAttChip();
  toast('الملف اترفق بالمهمة — اكتب المطلوب واحفظ');
}

/* ---------- تصدير رد الوكيل كملف جديد في درايف ---------- */
let gExp = null;

function gReplyText(t, a) {
  const out = [t.title || 'رد الوكيل', exportMeta(t, a), ''];
  const clean = s => String(s || '').replace(/\*\*(.+?)\*\*/g, '$1').replace(/`/g, '').trim();
  String(t.output || '').replace(/\r\n?/g, '\n').split('\n').forEach(raw => {
    const line = raw.replace(/[ \t]+$/, '');
    if (/^\s*\|.*\|\s*$/.test(line)) {
      if (/^\s*\|[\s:|-]+\|\s*$/.test(line)) return;
      const cells = line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(clean);
      out.push(cells.join('\t'));
      return;
    }
    const h = line.match(/^#{1,6}\s+(.+)$/);
    if (h) { out.push('', clean(h[1])); return; }
    const li = line.match(/^[ \t]*[-*•][ \t]+(.+)$/);
    if (li) { out.push('• ' + clean(li[1])); return; }
    const ol = line.match(/^[ \t]*(\d{1,2})[.)][ \t]+(.+)$/);
    if (ol) { out.push(ol[1] + '. ' + clean(ol[2])); return; }
    out.push(clean(line));
  });
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

function gExportSheet(id) {
  const t = task(id); if (!t) return;
  if (!(t.output || '').trim()) return toast('مفيش رد يتصدّر');
  const a = agent(t.agentId, t.pid);
  const tables = mdTables(t.output || '');
  gExp = { t, a, tables };
  const base = exportName(t, 'x').replace(/\.x$/, '');
  openSheet(`<h2>تصدير لدرايف</h2>
    <div class="muted">ملف جديد في حسابك <b dir="ltr">${esc(gEmail())}</b>${tables.length ? ' • الرد فيه ' + tables.length + ' جدول' : ' • الرد مفيهوش جدول'}</div>
    <label>اسم الملف</label><input id="gName" value="${esc(base)}" dir="auto">
    <div class="row" style="margin-top:14px">
      <button class="primary" data-gact="gMakeDoc">مستند Google Doc</button>
      <button data-gact="gMakeSheet" class="${tables.length ? '' : 'off'}" aria-disabled="${tables.length ? 'false' : 'true'}" title="${tables.length ? 'جدول Google Sheet' : 'Google Sheet محتاج جدول في الرد'}">جدول Google Sheet</button>
      <button data-gact="gClose">إلغاء</button>
    </div>
    <div id="gExpOut" class="muted" style="margin-top:10px"></div>`);
}

function gExpBusy(msg) {
  const o = $('#gExpOut'); if (o) o.textContent = msg;
}

async function gMakeDoc() {
  if (!gExp) return;
  const name = (val('gName') || '').trim() || 'MONO';
  gExpBusy('بنعمل المستند…');
  try {
    const text = gReplyText(gExp.t, gExp.a);
    const f = await gUpload(name, G_DOC, 'text/plain', text);
    logEvt('تصدير لدرايف (مستند)', name, true, gExp.a ? gExp.a.name : '');
    gExpDone(f, 'مستند');
  } catch (e) {
    gExpBusy('');
    toast(e.message);
    logEvt('تصدير لدرايف (مستند)', name + ' — ' + e.message, false);
  }
}

async function gMakeSheet() {
  if (!gExp || !gExp.tables.length) return toast('Google Sheet محتاج جدول في الرد');
  const name = (val('gName') || '').trim() || 'MONO';
  gExpBusy('بنعمل الجدول…');
  try {
    const f = await gCreateSheet(name, gExp.tables);
    logEvt('تصدير لدرايف (جدول)', name, true, gExp.a ? gExp.a.name : '');
    gExpDone(f, 'جدول');
  } catch (e) {
    gExpBusy('');
    toast(e.message);
    logEvt('تصدير لدرايف (جدول)', name + ' — ' + e.message, false);
  }
}

function gExpDone(f, kind) {
  gExpBusy('');
  const link = f.webViewLink || ('https://docs.google.com/document/d/' + f.id + '/edit');
  openSheet(`<h2>اتصدّر ${kind} ✓</h2>
    <div class="muted">ملف جديد في درايف: <b dir="auto">${esc(f.name || '')}</b></div>
    <div class="row" style="margin-top:12px">
      <a class="g-link" href="${esc(link)}" target="_blank" rel="noopener">افتح الملف في درايف</a>
      <button data-gact="gClose">تم</button>
    </div>`);
  toast('اتصدّر لدرايف ✓');
}

/* رفع نص لمستند Google (تحويل من نص عادي) */
async function gUpload(name, mimeType, srcType, text) {
  const b = 'mono' + Date.now();
  const meta = JSON.stringify({ name, mimeType });
  const body = '--' + b + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + meta +
    '\r\n--' + b + '\r\nContent-Type: ' + srcType + '; charset=UTF-8\r\n\r\n' + text + '\r\n--' + b + '--';
  const tok = await gToken();
  let res;
  try {
    res = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'multipart/related; boundary=' + b },
      body
    });
  } catch (e) { throw new Error(G_ERR.offline); }
  if (res.status === 401) { gForget(); render(); throw new Error(G_ERR.expired); }
  if (!res.ok) {
    let m = ''; try { const j = await res.json(); m = (j.error && j.error.message) || ''; } catch (e) {}
    if (res.status === 403 && /scope|permission/i.test(m)) throw new Error(G_ERR.scope);
    throw new Error('جوجل رفض إنشاء الملف (' + res.status + ')' + (m ? ': ' + String(m).slice(0, 120) : '') + '.');
  }
  return res.json();
}

/* إنشاء جدول Google Sheets: شيت لكل جدول في الرد */
async function gCreateSheet(name, tables) {
  const titles = tables.map((_, i) => tables.length > 1 ? 'جدول ' + (i + 1) : 'جدول 1');
  const tok = await gToken();
  const post = async (url, payload, method) => {
    let res;
    try {
      res = await fetch(url, {
        method: method || 'POST',
        headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
    } catch (e) { throw new Error(G_ERR.offline); }
    if (res.status === 401) { gForget(); render(); throw new Error(G_ERR.expired); }
    if (!res.ok) {
      let m = ''; try { const j = await res.json(); m = (j.error && j.error.message) || ''; } catch (e) {}
      throw new Error('جوجل رفض إنشاء الجدول (' + res.status + ')' + (m ? ': ' + String(m).slice(0, 120) : '') + '.');
    }
    return res.json();
  };
  const book = await post('https://sheets.googleapis.com/v4/spreadsheets?fields=spreadsheetId,spreadsheetUrl,properties.title', {
    properties: { title: name },
    sheets: titles.map(t => ({ properties: { title: t } }))
  });
  const id = book.spreadsheetId;
  for (let i = 0; i < tables.length; i++) {
    const rows = tables[i].map(r => r.map(c => String(c == null ? '' : c).replace(/<br\s*\/?>/gi, '\n').replace(/\*\*(.+?)\*\*/g, '$1').trim()));
    const range = encodeURIComponent("'" + titles[i] + "'!A1");
    await post('https://sheets.googleapis.com/v4/spreadsheets/' + id + '/values/' + range + '?valueInputOption=RAW', { values: rows }, 'PUT');
  }
  return { id, name, webViewLink: book.spreadsheetUrl || ('https://docs.google.com/spreadsheets/d/' + id + '/edit') };
}
