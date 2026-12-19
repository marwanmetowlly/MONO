'use strict';
/* ---------- ربط جوجل داخل MONO ----------
   الدخول بيحصل في المتصفح بـ Google Identity Services: توكن من غير client secret.
   التوكن بيتخزن على الجهاز بس، وبيتجدد بصمت طالما جلسة جوجل في المتصفح لسه شغالة. */

const G_CLIENT = '958226681526-eocn075dcsou9fprcclma388r5d0fn5k.apps.googleusercontent.com';
const G_SCOPES = [
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/spreadsheets'
].join(' ');
const G_STORE = 'mono_google_v1';
const GIS_SRC = 'https://accounts.google.com/gsi/client';
const G_ERR = {
  offline: 'تعذر الاتصال بجوجل. اتأكد من النت وجرب تاني.',
  expired: 'انتهت جلسة جوجل. اضغط "ربط حساب جوجل" تاني.',
  scope: 'صلاحيات جوجل ناقصة. اقطع الربط واربط تاني ووافق على كل الصلاحيات.',
  denied: 'جوجل ما أكملش الطلب. لو ظهرت شاشة "التطبيق مش موثّق" اضغط Advanced ثم "الانتقال إلى MONO (غير آمن)".',
  lib: 'تعذر تحميل مكتبة تسجيل الدخول من جوجل. اتأكد من النت وجرب تاني.',
  blocked: 'المتصفح منع نافذة تسجيل الدخول. اسمح بالنوافذ المنبثقة وجرب تاني.'
};

let gTok = null, gClient = null, gisLoad = null, gWaiting = null;

function gLoadState() { try { const s = JSON.parse(localStorage.getItem(G_STORE) || 'null'); if (s && s.access_token) return s; } catch (e) {} return null; }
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
    callback: r => { const w = gWaiting; gWaiting = null; if (w) w(r); },
    error_callback: err => { const w = gWaiting; gWaiting = null; if (w) w({ error: (err && (err.type || err.message)) || 'popup' }); }
  });
  return gClient;
}

/* توكن: تفاعلي (بضغطة من المستخدم) أو صامت (لو جلسة جوجل لسه شغالة، من غير ما يسأله) */
async function gRequest(interactive) {
  await gLoadGis();
  const c = gClientInit();
  const r = await new Promise(resolve => {
    gWaiting = resolve;
    try { c.requestAccessToken({ prompt: interactive ? 'consent' : '' }); }
    catch (e) { gWaiting = null; resolve({ error: 'popup' }); }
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

/* توكن صالح للاستخدام — بيجدد بصمت الأول قبل ما يقول للمستخدم يربط تاني */
async function gToken() {
  if (gAlive()) return gTok.access_token;
  if (!gTok) gTok = gLoadState();
  if (!gTok) throw new Error(G_ERR.expired);
  const t = await gRequest(false);
  if (!t) { gForget(); if (S && S.tab) render(); throw new Error(G_ERR.expired); }
  return t;
}

/* نداء لأي API من جوجل بأخطاء عربية مفهومة */
async function gApi(path, opts) {
  const tok = await gToken();
  const o = Object.assign({}, opts || {});
  o.headers = Object.assign({ Authorization: 'Bearer ' + tok }, o.headers || {});
  let res;
  try { res = await fetch(/^https?:/.test(path) ? path : 'https://www.googleapis.com' + path, o); }
  catch (e) { throw new Error(G_ERR.offline); }
  if (res.status === 401) { gForget(); render(); throw new Error(G_ERR.expired); }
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

async function gConnect() {
  try {
    toast('بفتح تسجيل دخول جوجل…');
    await gRequest(true);
    const info = await gWho();
    gSaveState(Object.assign({}, gTok, info));
    logEvt('ربط جوجل', info.email || '', true);
    render(); toast('اتربط حساب جوجل ✓');
  } catch (e) {
    logEvt('ربط جوجل', e.message, false);
    toast(e.message);
  }
}

function gDisconnect() {
  if (!confirm('قطع الربط بجوجل؟ MONO مش هيقدر يقرا درايف لحد ما تربط تاني.')) return;
  try { if (window.google && google.accounts && google.accounts.oauth2 && gTok) google.accounts.oauth2.revoke(gTok.access_token, () => {}); } catch (e) {}
  const was = gEmail();
  gForget();
  logEvt('قطع ربط جوجل', was, true);
  render(); toast('اتقطع الربط بجوجل');
}

/* كارت جوجل في الإعدادات */
function googleCard() {
  if (!gTok) gTok = gLoadState();
  const on = !!(gTok && gTok.access_token);
  const mail = (gTok && gTok.email) || '';
  return `<div class="card g-card">
    <div class="row between"><h3>جوجل (درايف ودوكس وشيتس)</h3><span class="g-dot ${on ? 'on' : ''}"></span></div>
    ${on ? `<p class="muted">متصل${mail ? ' بحساب <b dir="ltr">' + esc(mail) + '</b>' : ''}. MONO بيقرا ملفاتك ويكتب ملفات جديدة لما تطلب، والتوكن متخزن على الجهاز ده بس.</p>
      <div class="row"><button data-gact="gReconnect">تحديث الصلاحية</button><button class="danger" data-gact="gOff">قطع الربط</button></div>`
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
});
