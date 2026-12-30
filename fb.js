'use strict';
/* ---------- ذاكرة MONO على Firebase (تسجيل دخول جوجل + فايرستور) ----------
   الفكرة: نفس حساب جوجل على أي جهاز أو متصفح = نفس المستخدم (uid) = نفس المستند،
   فمفيش تاني «نسختين» ولا سؤال «أي حساب درايف».
   - localStorage هو الكاش المحلي دايمًا: التطبيق شغال ويحفظ عادي من غير نت.
   - لو فايربيز مش متاح (مفيش نت / لسه مسجلش دخول / الـSDK مفتحش): مفيش أي كسر،
     بنكمل من الجهاز وبنسجّل «آخر مزامنة فشلت».
   - قبل أي كتابة فوق النسخة السحابية بنعمل نسخة احتياطية سحابية (آخر نسختين).
   - القواعد: كل مستخدم على مستنده هو بس (users/{uid}/{document=**}) — مستندات فرعية بس، مش المستند الأب.
   - المستند بيتقسم لِ chunks لو كبر عن حد فايرستور (1MB). */

const FB_CFG = {
  apiKey: 'AIzaSyDXPeZp19ZQVGt0epLbVd6YbpK2cIo3QZI',
  authDomain: 'mono-144f8.firebaseapp.com',
  projectId: 'mono-144f8',
  storageBucket: 'mono-144f8.firebasestorage.app',
  messagingSenderId: '1005599326622',
  appId: '1:1005599326622:web:294c91b1c40d0cdb05968f'
};
const FB_SDK = 'https://www.gstatic.com/firebasejs/10.12.5/';
const FB_STORE = 'mono_fb_v1';
const FB_OFF_FLAG = 'mono_fb_off';
const FB_DEBOUNCE = 4000;
const FB_AUTO_EVERY = 3 * 60 * 1000;
const FB_CHUNK = 700000;          /* حد آمن تحت 1MB للمستند الواحد */
const FB_BAK_KEEP = 2;

/* ---------- الحسابات (v163) ----------
   نفس قائمة قواعد Firestore. الحسابات دي بس بتشتغل، وكل واحد بيشوف بياناته هو بس. */
const MONO_OWNER = 'digital.mktg.journey@gmail.com';
const MONO_ALLOWED = [
  'digital.mktg.journey@gmail.com',
  'marwanmetowlly500@gmail.com',
  'marwanmetowlly@gmail.com',
  'farismagdi500@gmail.com',
  'adambusiness500@gmail.com',
  'farismohmed500@gmail.com',
  'sushi.awel.marra@gmail.com',
  'marwanmktg500@gmail.com',
  'fabelforge.studio@gmail.com'
];
function fbAllowedEmail(email) { return MONO_ALLOWED.indexOf(String(email || '').toLowerCase()) !== -1; }
/* دلو الحالة لازم يطابق الحساب الحالي — التبديل بيعمل إعادة تحميل */
function fbBucketSync(uid, email) {
  if (typeof monoSetBucket !== 'function') return false;
  const cur = (typeof monoBucket === 'function') ? monoBucket() : 'guest';
  const want = uid || 'guest';
  if (cur === want) return false;
  if (uid && uid !== 'guest') {
    /* المالك بس هو اللي بيورث بيانات الجهاز القديمة — الإيميل بييجي من الحساب نفسه،
       مش من حالة الدلو الحالي (وإلا أي حساب جديد هياخد بيانات اللي قبله). */
    const isOwner = String(email || '').toLowerCase() === MONO_OWNER;
    if (isOwner && typeof monoAdoptGuest === 'function') monoAdoptGuest(uid, { owner: true });
  }
  return monoSetBucket(want);
}

const FB_ERR = {
  auth: 'محتاج تدوس «الدخول بجوجل» الأول.',
  offline: 'مفيش نت — بياناتك على الجهاز وهنحاول تاني.',
  sdk: 'مكتبة فايربيز مفتحتش (نت ضعيف؟) — البيانات على الجهاز زي ما هي.'
};

let fbApp = null, fbAuth = null, fbDb = null, fbM = null, fbUser = null;
let fbBusy = false, fbTimer = null, fbAutoTimer = null, fbApplying = false;
let fbFails = 0, fbNextTry = 0, fbReady = null;

/* ---------- الحالة ---------- */
function fbLoadState() {
  try {
    const s = JSON.parse(localStorage.getItem(FB_STORE) || 'null');
    return s && typeof s === 'object' ? s : { on: false, last: null, uid: null, email: null };
  } catch (e) { return { on: false, last: null, uid: null, email: null }; }
}
function fbSaveState(patch) {
  const s = Object.assign(fbLoadState(), patch || {});
  try { localStorage.setItem(FB_STORE, JSON.stringify(s)); } catch (e) {}
  return s;
}
function fbOn() { return !!fbLoadState().on; }
function fbOffByUser() { try { return localStorage.getItem(FB_OFF_FLAG) === '1'; } catch (e) { return false; } }
function fbSetOff(v) { try { v ? localStorage.setItem(FB_OFF_FLAG, '1') : localStorage.removeItem(FB_OFF_FLAG); } catch (e) {} }
function fbDevice() { try { return memDevice(); } catch (e) { return { label: 'جهاز' }; } }
function fbStamp(ts) {
  if (!ts) return '';
  try { return new Date(ts).toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' }); }
  catch (e) { return new Date(ts).toISOString().slice(0, 16); }
}
/* «محتوى حقيقي» = وكلاء + مهام + مشاريع غير المشروع الافتراضي الفاضي */
function fbSubstance(state) {
  const s = state || {};
  const n = k => (Array.isArray(s[k]) ? s[k].length : 0);
  const realProjects = (Array.isArray(s.projects) ? s.projects : []).filter(p => {
    const name = String((p && p.name) || '').trim();
    const brief = String((p && p.brief) || '').trim();
    return !!name && !(name === 'مشروع تجريبي' && !brief);
  }).length;
  return n('agents') + n('tasks') + realProjects;
}
/* حالة فاضية زي أول تشغيل — مفيش أي شغل فيها */
function fbIsFresh(state) { return fbSubstance(state) === 0; }

/* ---------- تحميل الـSDK ---------- */
async function fbLoad() {
  if (fbDb) return true;
  if (fbReady) return fbReady;
  fbReady = (async () => {
    try {
      const [a, au, db] = await Promise.all([
        import(FB_SDK + 'firebase-app.js'),
        import(FB_SDK + 'firebase-auth.js'),
        import(FB_SDK + 'firebase-firestore.js')
      ]);
      fbM = { app: a, auth: au, db: db };
      fbApp = a.initializeApp(FB_CFG);
      fbAuth = au.getAuth(fbApp);
      try {
        fbDb = db.initializeFirestore(fbApp, {
          localCache: db.persistentLocalCache({ tabManager: db.persistentMultipleTabManager() })
        });
      } catch (e) {
        fbDb = db.getFirestore(fbApp);
      }
      au.onAuthStateChanged(fbAuth, u => {
        const was = fbUser;
        fbUser = u || null;
        if (u) {
          fbSaveState({ uid: u.uid, email: u.email || '' });
          /* الدخول نفسه بيفعّل المزامنة (مهم في مسار التحويل: الصفحة بترجع من جوجل من غير أي زرار) */
          if (!fbOn() && !fbOffByUser()) fbSaveState({ on: true });
        }
        /* حساب مختلف عن الدلو المفتوح = إعادة تحميل على دلو الحساب */
        if (u && fbBucketSync(u.uid, u.email)) return;
        fbGuardAccount();
        fbRenderStatus();
        fbRenderAcct();
        if (u && !was && fbOn()) { fbAutoStart(); fbSync({ quiet: true }); }
      });
      try { await au.getRedirectResult(fbAuth); } catch (e) {}
      /* رجوع من تحويل جوجل المباشر (متصفحات التطبيقات) */
      try { await fbOauthFinish(); } catch (e) { window.__fbErr = 'oauth:' + String(e && e.message || e).slice(0, 80); }
      try { if (fbAuth.authStateReady) await fbAuth.authStateReady(); } catch (e) {}
      fbUser = fbAuth.currentUser || null;
      fbRenderAcct();
      return true;
    } catch (e) {
      fbReady = null;
      throw new Error(FB_ERR.sdk);
    }
  })();
  return fbReady;
}

async function fbUid() {
  await fbLoad();
  if (!fbUser) {
    try { if (fbAuth.authStateReady) await fbAuth.authStateReady(); } catch (e) {}
    fbUser = (fbAuth && fbAuth.currentUser) || null;
  }
  return fbUser ? fbUser.uid : null;
}

/* ---------- الدخول والخروج ---------- */
/* ترتيب المحاولات: GIS (نفس اللي التطبيق بيستخدمه لدرايف — بيشتغل على الموبايل
   ومابيعتمدش على كوكيز الطرف التالت) → popup → تحويل الصفحة.
   ده اللي بيمنع الشاشة البيضا اللي بتحصل على الموبايل. */
function fbLoadGis() {
  return new Promise((resolve, reject) => {
    if (window.google && google.accounts && google.accounts.oauth2) return resolve();
    const sc = document.createElement('script');
    sc.src = 'https://accounts.google.com/gsi/client'; sc.async = true;
    sc.onload = () => (window.google && google.accounts) ? resolve() : reject(new Error('gis'));
    sc.onerror = () => reject(new Error('gis'));
    document.head.appendChild(sc);
  });
}

/* متصفح جوه تطبيق (تيليجرام/انستجرام/فيسبوك...) — النوافذ المنبثقة وصفحة handler بتفشل فيه،
   فبنستخدم تحويل جوجل المباشر (implicit) اللي بيرجع على نفس أصل التطبيق. */
function fbIsWebview() {
  try {
    const ua = String(navigator.userAgent || '');
    if (/Telegram|TelegramBot|FBAN|FBAV|Instagram|Line\/|WhatsApp|Twitter/i.test(ua)) return true;
    /* أندرويد WebView بيحط "; wv)" في الـUA */
    if (/; wv\)/i.test(ua)) return true;
    return false;
  } catch (e) { return false; }
}

const FB_OAUTH_FLAG = 'mono_fb_oauth';
const FB_GCLIENT_ID = '1005599326622-qv84gdor1m4q3q9gfomp26of464503rq.apps.googleusercontent.com';

function fbRedirectUri() {
  /* لازم يطابق حرفيًا واحد من Authorized redirect URIs في عميل جوجل */
  return location.origin + location.pathname;
}

function fbOauthStart() {
  try { sessionStorage.setItem(FB_OAUTH_FLAG, String(Date.now())); } catch (e) {}
  const u = 'https://accounts.google.com/o/oauth2/v2/auth' +
    '?client_id=' + encodeURIComponent(FB_GCLIENT_ID) +
    '&redirect_uri=' + encodeURIComponent(fbRedirectUri()) +
    '&response_type=token' +
    '&scope=' + encodeURIComponent('openid email profile') +
    '&prompt=select_account' +
    '&include_granted_scopes=true';
  location.href = u;
}

/* بيلتقط الرجوع من جوجل: #access_token=... أو #error=... */
async function fbOauthFinish() {
  const h = String(location.hash || '');
  if (!h || h.indexOf('access_token') < 0 && h.indexOf('error') < 0) return null;
  const q = new URLSearchParams(h.replace(/^#/, ''));
  const at = q.get('access_token');
  const err = q.get('error');
  try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {}
  try { sessionStorage.removeItem(FB_OAUTH_FLAG); } catch (e) {}
  if (!at) { if (err) toast('جوجل ماأكملش الدخول (' + err + ')'); return null; }
  /* مش بننده fbLoad هنا — إحنا أصلاً جواه، والنداء المتداخل بيعمل تعليق */
  if (!fbAuth || !fbM) return null;
  const cred = fbM.auth.GoogleAuthProvider.credential(null, at);
  const res = await fbM.auth.signInWithCredential(fbAuth, cred);
  const user = res && res.user ? res.user : fbAuth.currentUser;
  if (user) {
    fbUser = user;
    fbSetOff(false);
    fbSaveState({ on: true, uid: user.uid, email: user.email || '' });
    fbRenderStatus(); fbRenderAcct();
    toast('اتسجلت بجوجل: ' + (user.email || ''));
    fbAutoStart();
    fbSync({ quiet: true, forceOn: true }).catch(() => {});
  }
  return user;
}

async function fbSignInGis() {
  /* عميل مشروع فايربيز نفسه (مش عميل درايف القديم) — النطاق متضاف عليه */
  const CID = '1005599326622-qv84gdor1m4q3q9gfomp26of464503rq.apps.googleusercontent.com';
  await fbLoadGis();
  const tok = await new Promise(resolve => {
    let done = false;
    const fin = v => { if (!done) { done = true; resolve(v); } };
    const c = google.accounts.oauth2.initTokenClient({
      client_id: CID,
      scope: 'openid email profile',
      callback: r => fin(r),
      error_callback: e => fin({ error: String((e && (e.type || e.message)) || 'popup') })
    });
    try { c.requestAccessToken({ prompt: '' }); }
    catch (e) { fin({ error: 'popup' }); }
    setTimeout(() => fin({ error: 'timeout' }), 120000);
  });
  if (!tok || !tok.access_token) throw new Error('gis:' + ((tok && tok.error) || 'no-token'));
  const cred = fbM.auth.GoogleAuthProvider.credential(null, tok.access_token);
  const res = await fbM.auth.signInWithCredential(fbAuth, cred);
  return res && res.user ? res.user : null;
}

async function fbSignIn() {
  await fbLoad();
  try { sessionStorage.setItem('mono_just_signed_in', '1'); } catch (e) {}
  let user = null, lastErr = null;
  /* 0) جوه متصفح تطبيق: النوافذ المنبثقة مش بتشتغل وصفحة handler بتطلع بيضا → تحويل مباشر */
  if (fbIsWebview()) { fbOauthStart(); return; }
  /* 1) GIS الأول — بدون صفحة handler وبدون كوكيز طرف تالت (بيشتغل على الموبايل) */
  try { user = await fbSignInGis(); }
  catch (e) { lastErr = e; window.__fbErr = 'gis:' + String(e && e.message || e).slice(0, 90); }
  if (user) { fbRenderAcct(); return; }
  /* 2) popup على عميل فايربيز */
  try {
    const provider = new fbM.auth.GoogleAuthProvider();
    try { provider.setCustomParameters({ prompt: 'select_account' }); } catch (e) {}
    const r = await fbM.auth.signInWithPopup(fbAuth, provider);
    user = r && r.user ? r.user : fbAuth.currentUser;
  } catch (e) { lastErr = e; }
  /* 2b) GIS تاني لو popup فشل قبل ما يوصل */
  if (!user && !window.__fbErr) {
    try { user = await fbSignInGis(); }
    catch (e) { lastErr = lastErr || e; }
  }
  /* 3) تحويل الصفحة — آخر حل */
  if (!user) {
    try {
      const provider = new fbM.auth.GoogleAuthProvider();
      await fbM.auth.signInWithRedirect(fbAuth, provider);
      return;
    } catch (e) { lastErr = e; }
  }
  if (!user) throw new Error(String((lastErr && lastErr.message) || 'sign-in failed'));
  fbUser = user;
  fbSetOff(false);
  fbSaveState({ on: true, uid: user.uid, email: user.email || '' });
  fbRenderStatus();
  fbRenderAcct();
  toast('اتسجلت بجوجل: ' + (user.email || ''));
  fbAutoStart();
  await fbSync({ quiet: true, forceOn: true });
}

async function fbSignInLegacy() {
  await fbLoad();
  const provider = new fbM.auth.GoogleAuthProvider();
  try { provider.setCustomParameters({ prompt: 'select_account' }); } catch (e) {}
  try {
    await fbM.auth.signInWithPopup(fbAuth, provider);
  } catch (e) {
    const code = String((e && e.code) || '');
    if (/popup|blocked|cancell?ed|operation-not-supported|web-storage-unsupported/i.test(code)) {
      /* المتصفح قافل النوافذ (شائع على الموبايل) — بنروح لطريقة التحويل */
      await fbM.auth.signInWithRedirect(fbAuth, provider);
      return;
    }
    throw e;
  }
  fbUser = fbAuth.currentUser || null;
  if (fbUser) {
    fbSetOff(false);
    fbSaveState({ on: true, uid: fbUser.uid, email: fbUser.email || '' });
    fbRenderStatus();
    fbRenderAcct();
    toast('اتسجلت بجوجل: ' + (fbUser.email || ''));
    fbAutoStart();
    await fbSync({ quiet: true, forceOn: true });
  }
}

async function fbSignOut() {
  try {
    await fbLoad();
    await fbM.auth.signOut(fbAuth);
  } catch (e) {}
  fbUser = null;
  fbSaveState({ on: false });
  fbSetOff(true);
  clearTimeout(fbTimer);
  if (fbAutoTimer) { clearInterval(fbAutoTimer); fbAutoTimer = null; }
  fbRenderStatus();
  fbRenderAcct();
  toast('خرجت من فايربيز — البيانات على الجهاز زي ما هي');
}

/* ---------- الكتابة والقراءة (مع تقسيم) ---------- */
function fbPathMeta(uid) { return 'users/' + uid + '/meta/main'; }
function fbPathBak(uid, stamp) { return 'users/' + uid + '/backups/' + stamp; }

async function fbWriteJson(basePath, json) {
  const { doc, setDoc, collection, getDocs, deleteDoc } = fbM.db;
  const n = Math.max(1, Math.ceil(json.length / FB_CHUNK));
  for (let i = 0; i < n; i++) {
    await setDoc(doc(fbDb, basePath + '/chunks/' + i), { i: i, t: json.slice(i * FB_CHUNK, (i + 1) * FB_CHUNK) });
  }
  /* تنضيف أي chunks قديمة زيادة بعد ما الملف صغر */
  try {
    const snap = await getDocs(collection(fbDb, basePath + '/chunks'));
    for (const d of snap.docs) {
      if (Number(d.id) >= n) { try { await deleteDoc(d.ref); } catch (e) {} }
    }
  } catch (e) {}
  return n;
}

async function fbReadJson(basePath, meta) {
  const { doc, getDoc } = fbM.db;
  const n = Number((meta && meta.n) || 1);
  let out = '';
  for (let i = 0; i < n; i++) {
    const s = await getDoc(doc(fbDb, basePath + '/chunks/' + i));
    if (!s.exists()) return null;
    out += String((s.data() || {}).t || '');
  }
  try { return JSON.parse(out); } catch (e) { return null; }
}

/* اختبار ذاتي: يكتب مستند مؤقت تحت حساب المستخدم، يقراه، يمسحه */
async function fbSelftest() {
  await fbLoad();
  const uid = await fbUid();
  if (!uid) throw new Error('not-signed-in');
  const { doc, setDoc, getDoc, deleteDoc } = fbM.db;
  const ref = doc(fbDb, 'users/' + uid + '/selftest/ping');
  const t = Date.now();
  await setDoc(ref, { t: t, note: 'mono selftest' });
  const s = await getDoc(ref);
  const got = s.exists() ? s.data().t : null;
  await deleteDoc(ref);
  let gone = false;
  try { const a = await getDoc(ref); gone = !a.exists(); } catch (e) { gone = true; }
  return { uid: uid, wrote: t, readBack: got, match: got === t, deleted: gone };
}
window.fbSelftest = fbSelftest;

async function fbReadMeta(uid) {
  if (!uid) uid = await fbUid();          /* بدون uid كان الطلب بيرجع permission-denied مضللة */
  if (!uid) return null;
  const { doc, getDoc } = fbM.db;
  const s = await getDoc(doc(fbDb, fbPathMeta(uid)));
  return s.exists() ? (s.data() || null) : null;
}

async function fbWriteMeta(uid, meta) {
  const { doc, setDoc } = fbM.db;
  await setDoc(doc(fbDb, fbPathMeta(uid)), meta);
}

function fbPayload() {
  return { v: 1, app: 'MONO', updatedAt: Number(S.updatedAt || Date.now()), device: fbDevice(), state: S };
}

async function fbPushLocal(uid) {
  if (S._uid && String(S._uid) !== String(uid)) {
    /* الحالة دي مش بتاعة الحساب اللي بنزامنه — منرفعش حاجة */
    throw new Error('owner-mismatch');
  }
  S._uid = String(uid);
  const payload = fbPayload();
  const json = JSON.stringify(payload);
  const n = await fbWriteJson(fbPathMeta(uid), json);
  await fbWriteMeta(uid, {
    v: 1, app: 'MONO', n: n, len: json.length,
    updatedAt: Number(payload.updatedAt || Date.now()),
    device: String((payload.device && payload.device.label) || ''),
    substance: fbSubstance(payload.state),
    at: Date.now()
  });
  return true;
}

async function fbBackupRemote(uid) {
  try {
    const meta = await fbReadMeta(uid);
    if (!meta) return false;
    const payload = await fbReadJson(fbPathMeta(uid), meta);
    if (!payload) return false;
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const base = 'users/' + uid + '/backups/' + stamp;
    const json = JSON.stringify(payload);
    const n = await fbWriteJson(base, json);
    const { doc, setDoc } = fbM.db;
    await setDoc(doc(fbDb, base), {
      v: 1, n: n, len: json.length,
      updatedAt: Number(payload.updatedAt || 0),
      device: String((payload.device && payload.device.label) || ''),
      at: Date.now()
    });
    /* نسيب آخر نسختين بس */
    try {
      const { collection, getDocs, deleteDoc } = fbM.db;
      const snap = await getDocs(collection(fbDb, 'users/' + uid + '/backups'));
      const docs = snap.docs.slice().sort((a, b) => Number((b.data() || {}).at || 0) - Number((a.data() || {}).at || 0));
      for (const d of docs.slice(FB_BAK_KEEP)) { try { await deleteDoc(d.ref); } catch (e) {} }
    } catch (e) {}
    return true;
  } catch (e) { return false; }
}

/* نسخة محلية قبل أي استبدال (احتياط أخير لو حصل خطأ) */
function fbLocalBackup() {
  try {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const key = 'mono_fb_localbak_' + stamp;
    localStorage.setItem(key, JSON.stringify(S));
    const keys = Object.keys(localStorage).filter(k => k.indexOf('mono_fb_localbak_') === 0).sort();
    keys.slice(0, Math.max(0, keys.length - 2)).forEach(k => localStorage.removeItem(k));
  } catch (e) {}
}

function fbApplyRemote(payload, uid) {
  if (!payload || !payload.state) return false;
  fbLocalBackup();
  /* بنحتفظ بأي حاجة محلية مش موجودة في السحابة — السحب ميمسحش شغل */
  const localOnly = {};
  try {
    ['projects', 'agents', 'tasks'].forEach(function (k) {
      const remoteIds = new Set(((payload.state[k]) || []).map(function (x) { return x.id; }));
      localOnly[k] = ((S && S[k]) || []).filter(function (x) { return x && x.id && !remoteIds.has(x.id); });
    });
  } catch (e) { localOnly = {}; }
  /* v232: المشاريع الفاضية المحلية متتحفظش.
     كل جلسة متصفح جديدة بتعمل «مشروع تجريبي» فاضي، وكان بيتحفظ في localOnly
     ويترفع مع أول حفظ، فيتكرر المشروع في الحساب. الفاضي = من غير بريف ومن غير
     وكلاء ومن غير مهام، فمش شغل حد ومش بيتحفظ. */
  try {
    const remotePids = new Set(((payload.state.projects) || []).map(function (p) { return p.id; }));
    const hasWork = function (pid) {
      return ((S && S.agents) || []).some(function (a) { return a && a.pid === pid; }) ||
             ((S && S.tasks) || []).some(function (t) { return t && t.pid === pid; });
    };
    localOnly.projects = (localOnly.projects || []).filter(function (p) {
      if (!p || !p.id) return false;
      const name = String(p.name || '').trim(), brief = String(p.brief || '').trim();
      if (name === 'مشروع تجريبي' && !brief) return false;
      return !!brief || hasWork(p.id);
    });
    const keepPids = new Set(remotePids);
    (localOnly.projects || []).forEach(function (p) { keepPids.add(p.id); });
    localOnly.agents = (localOnly.agents || []).filter(function (a) { return a && (!a.pid || keepPids.has(a.pid)); });
    localOnly.tasks = (localOnly.tasks || []).filter(function (t) { return t && (!t.pid || keepPids.has(t.pid)); });
  } catch (e) {}
  fbApplying = true;
  try {
    S = (typeof migrate === 'function') ? migrate(Object.assign((typeof fresh === 'function' ? fresh() : {}), payload.state))
                                        : Object.assign({}, payload.state);
    ['projects', 'agents', 'tasks'].forEach(function (k) {
      const have = new Set((S[k] || []).map(function (x) { return x.id; }));
      (localOnly[k] || []).forEach(function (x) { if (!have.has(x.id)) { S[k] = S[k] || []; S[k].push(x); } });
    });
    S.updatedAt = Number(payload.updatedAt || Date.now());
    if (uid) S._uid = String(uid);          /* صاحب الحالة — حارس ضد التسريب بين الحسابات */
    try { const c = Object.assign({}, S); delete c.tab; save.__cmp = JSON.stringify(c); } catch (e) {}
    save();
  } finally { fbApplying = false; }
  try { render(); } catch (e) {}
  return true;
}

function fbRecord(ok, extra) {
  const st = fbLoadState();
  st.last = Object.assign({ at: Date.now(), ok: !!ok, from: fbDevice().label }, extra || {});
  fbSaveState({ last: st.last });
  fbRenderStatus();
}

/* ---------- المزامنة ---------- */
async function fbSync(opts) {
  const o = opts || {};
  if (!fbOn() && !o.forceOn) return;
  if (fbBusy) return;
  fbBusy = true;
  try {
    const uid = await fbUid();
    if (!uid) throw new Error(FB_ERR.auth);
    const st = fbLoadState();
    const firstSync = !st.last;
    const meta = await fbReadMeta(uid);
    const localAt = Number(S.updatedAt || 0);
    const remoteAt = Number((meta && meta.updatedAt) || 0);
    const localSub = fbSubstance(S);
    const remoteSub = Number((meta && meta.substance) || 0);
    let merged = false;

    /* 1) السحابة أحدث (أو أول مزامنة على الجهاز، أو المحلي فاضي والسحابة فيها شغل) → بنطبّقها محليًا */
    const localFresh = fbIsFresh(S);
    if (meta && (firstSync || remoteAt > localAt + 1000 || (localFresh && remoteSub > 0))) {
      const payload = await fbReadJson(fbPathMeta(uid), meta);
      if (payload && payload.state) {
        merged = fbApplyRemote(payload, uid);
      }
    }

    /* 2) الرفع: لو مفيش نسخة سحابة أصلًا ودي فيها شغل، أو المحلي أحدث فعلاً */
    let needPush = false;
    if (!meta) needPush = localSub > 0;
    else if (!merged && localAt > remoteAt && (localSub > 0 || remoteSub === 0)) needPush = true;
    if (needPush) {
      if (meta) await fbBackupRemote(uid);
      await fbPushLocal(uid);
    }

    if (fbFails > 0) { try { logEvt('مزامنة فايربيز', 'رجعت تشتغل بعد ' + fbFails + ' محاولة فاشلة', true); } catch (e) {} }
    fbFails = 0; fbNextTry = 0;
    fbRecord(true, { from: merged && meta && meta.device ? String(meta.device) : fbDevice().label, merged: merged, pushed: needPush });
  } catch (e) {
    const msg = String((e && e.message) || e);
    if (o.quiet) {
      fbFails++;
      fbNextTry = Date.now() + Math.min(60000 * Math.pow(2, fbFails - 1), 600000);
      if (fbFails === 1) { try { logEvt('مزامنة فايربيز', 'فشلت — هحاول تاني بهدوء: ' + msg, false); } catch (e2) {} }
    }
    fbRecord(false, { err: msg });
  } finally {
    fbBusy = false;
  }
}

function fbTouched() {
  if (!fbOn() || fbApplying) return;
  clearTimeout(fbTimer);
  fbTimer = setTimeout(() => { fbSync({ quiet: true }); }, FB_DEBOUNCE);
}

function fbAutoStart() {
  if (fbAutoTimer) return;
  fbAutoTimer = setInterval(() => {
    if (document.hidden) return;
    if (!fbOn() || fbOffByUser()) return;
    if (fbFails && Date.now() < fbNextTry) return;
    fbSync({ quiet: true });
  }, FB_AUTO_EVERY);
}

async function fbBoot() {
  /* المؤشر لازم يظهر على طول — حتى لو المزامنة مقفولة أو لسه مفيش حساب */
  let uid = null;
  try { uid = await fbUid(); } catch (e) { fbRenderAcct(); return; }
  if (uid && fbBucketSync(uid, fbUser && fbUser.email)) return;
  try { sessionStorage.removeItem('mono_switch_n'); } catch (e) {}   /* تحميل مستقر = نسمح بتبديل جديد */
  fbGuardAccount();
  fbRenderAcct();
  /* الدخول الصريح بيفتح المزامنة من جديد، حتى لو كانت متقفولة قبل كده بنفس الحساب */
  try {
    if (sessionStorage.getItem('mono_just_signed_in') === '1') {
      sessionStorage.removeItem('mono_just_signed_in');
      fbSetOff(false);
      if (!fbOn()) fbSaveState({ on: true });
      fbRenderStatus();
    }
  } catch (e) {}
  if (fbOffByUser()) return;
  if (!uid) return;
  if (!fbOn()) {
    fbSaveState({ on: true, uid: uid, email: (fbUser && fbUser.email) || '' });
    fbRenderStatus();
    if (typeof render === 'function' && S.tab === 'settings') render();
  }
  fbAutoStart();
  fbSync({ quiet: true });
}

/* ---------- استيراد نسخة احتياطية (ملف JSON من أي جهاز) ---------- */
async function fbImportFile(file) {
  if (!file) return;
  let o = null;
  try { o = JSON.parse(await file.text()); } catch (e) { toast('الملف مش JSON صالح'); return; }
  const state = (o && o.state && typeof o.state === 'object') ? o.state : o;
  if (!state || typeof state !== 'object' || (!state.projects && !state.agents && !state.tasks)) {
    toast('الملف مش نسخة MONO');
    return;
  }
  const n = k => (Array.isArray(state[k]) ? state[k].length : 0);
  const msg = 'هيتم استبدال بيانات الجهاز بالنسخة دي:\n' +
    n('agents') + ' وكيل · ' + n('projects') + ' مشروع · ' + n('tasks') + ' مهمة\n' +
    'نسخة الجهاز الحالية بتتحفظ قبل الاستبدال. نكمل؟';
  if (!confirm(msg)) return;
  fbLocalBackup();
  fbApplying = true;
  try {
    S = (typeof migrate === 'function') ? migrate(Object.assign((typeof fresh === 'function' ? fresh() : {}), state))
                                        : Object.assign({}, state);
    S.updatedAt = Date.now();
    try { const c = Object.assign({}, S); delete c.tab; save.__cmp = JSON.stringify(c); } catch (e) {}
    save();
  } finally { fbApplying = false; }
  try { render(); } catch (e) {}
  try { logEvt('استيراد نسخة', 'اتحمّلت نسخة احتياطية: ' + n('agents') + ' وكيل، ' + n('tasks') + ' مهمة', true); } catch (e) {}
  toast('اتحمّلت النسخة — جاري الرفع لفايربيز');
  await fbSync({ quiet: false, forceOn: true });
}

/* ---------- الكارت ---------- */
function fbStatusLine() {
  const st = fbLoadState();
  const signed = !!fbUser;
  if (!fbOn()) return signed ? 'مسجل دخول: ' + (fbUser.email || '') + ' — المزامنة مقفولة.' : 'مش مسجل دخول — البيانات على الجهاز بس.';
  if (!signed) return 'المزامنة متوقفة لحد ما تسجل دخول بجوجل.';
  const l = st.last;
  const who = ' — ' + (fbUser.email || '');
  if (!l) return 'مسجل دخول' + who + ' — لسه ماحصلش تزامن.';
  if (l.ok) return 'آخر مزامنة: ' + fbStamp(l.at) + (l.from ? ' — من ' + l.from : '') + who;
  return 'آخر مزامنة فشلت: ' + fbStamp(l.at) + ' — ' + String(l.err || '') + ' (البيانات محفوظة على الجهاز)';
}

function fbRenderStatus() {
  const el = document.getElementById('fbStatus');
  if (!el) return;
  const st = fbLoadState();
  const bad = st.on && st.last && st.last.ok === false;
  el.className = 't-status t-status-' + (st.on ? (bad ? 'error' : 'ok') : 'info');
  el.innerHTML = '<p>' + esc(fbStatusLine()) + '</p>';
}

/* ---------- مؤشر الحساب في الهيدر (زي يوتيوب) ---------- */
function fbRenderAcct() {
  const host = document.querySelector('.top-actions');
  if (!host) return;
  let el = document.getElementById('fbAcct');
  if (!el) {
    el = document.createElement('button');
    el.id = 'fbAcct';
    el.type = 'button';
    el.addEventListener('click', () => {
      if (fbAuth && fbAuth.currentUser) {
        try { S.tab = 'settings'; render(); } catch (e) {}
      } else {
        fbSignIn().catch(err => toast('الدخول ماحصلش: ' + ((err && err.message) || '')));
      }
    });
    host.insertBefore(el, host.firstChild);
  }
  const u = fbAuth && fbAuth.currentUser;
  if (u) {
    const label = u.email || 'مسجل دخول';
    const initial = (label[0] || '?').toUpperCase();
    el.className = 'fb-acct on';
    el.innerHTML = (u.photoURL ? '<img src="' + esc(u.photoURL) + '" alt="">' : '<span class="fb-av">' + esc(initial) + '</span>') +
      '<span class="fb-mail" dir="ltr">' + esc(label) + '</span>';
    el.title = 'مسجل دخول: ' + label + ' — دوس للإعدادات';
  } else {
    el.className = 'fb-acct off';
    el.innerHTML = '<span class="fb-av off">?</span><span class="fb-mail">مش مسجل دخول</span>';
    el.title = 'مش مسجل دخول — دوس عشان تدخل بجوجل';
  }
}

function fbCard() {
  const st = fbLoadState();
  const signed = !!fbUser;
  const on = !!st.on && signed;
  return `<div class="card g-card">
    <div class="row between"><h3>مزامنة فايربيز (جوجل)</h3><span class="g-dot${on ? ' on' : ''}"></span></div>
    <p class="muted" style="margin:2px 0 6px">النسخة: <b dir="ltr">v${(typeof APP_V !== 'undefined' ? APP_V : '?')}</b></p>
    ${(typeof window !== 'undefined' && window.MONO_DRIVE_OFF) ? '<p class="muted" style="margin:0 0 8px">مزامنة درايف القديمة: <b>مقفولة</b> في هذه النسخة — المزامنة هنا بفايربيز بس.</p>' : ''}
    <p class="muted">نفس حساب جوجل على أي جهاز أو متصفح بيدخلك على نفس المستند — مفيش تاني «نسخة تليفون» و«نسخة لابتوب». البيانات محفوظة على الجهاز كمان، فالتطبيق بيفضل شغال لو النت قطع أو خرجت من الحساب.</p>
    <div class="row" style="margin-top:10px">
      ${signed
        ? `<button data-fact="fbNow">مزامنة الآن</button><button class="danger" data-fact="fbOut">خروج من فايربيز</button>`
        : `<button class="primary" data-fact="fbIn">الدخول بجوجل</button>`}
      <button data-fact="fbImp">استيراد نسخة احتياطية</button>
    </div>
    <input id="fbImpFile" type="file" accept="application/json" style="display:none">
    <div id="fbStatus" class="t-status t-status-${on ? (st.last && st.last.ok === false ? 'error' : 'ok') : 'info'}"><p>${esc(fbStatusLine())}</p></div>
    <p class="muted" style="margin:8px 0 0">المستند: <b dir="ltr">users/&lt;حسابك&gt;/meta</b> في فايرستور — كل حساب بيشوف مستنده هو بس. قبل أي كتابة فوق النسخة السحابية بتتحفظ نسخة احتياطية (آخر نسختين).</p>
  </div>`;
}

/* ---------- الأحداث ---------- */
document.addEventListener('click', e => {
  const el = e.target.closest('[data-fact]');
  if (!el) return;
  const act = el.dataset.fact;
  if (act === 'fbIn') fbSignIn().catch(err => toast('الدخول ماحصلش: ' + ((err && err.message) || '')));
  else if (act === 'fbOut') fbSignOut();
  else if (act === 'fbNow') fbSync({ quiet: false, forceOn: true });
  else if (act === 'fbImp') { const f = document.getElementById('fbImpFile'); if (f) f.click(); }
});

document.addEventListener('change', e => {
  if (e.target && e.target.id === 'fbImpFile' && e.target.files && e.target.files[0]) {
    fbImportFile(e.target.files[0]).catch(err => toast('الاستيراد فشل: ' + ((err && err.message) || '')));
  }
});

window.addEventListener('load', () => {
  fbRenderAcct();
  setTimeout(() => { fbBoot(); }, 1600);
});

let fbLastVisible = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  if (!fbOn() || fbOffByUser()) return;
  if (Date.now() - fbLastVisible < 60000) return;
  fbLastVisible = Date.now();
  fbSync({ quiet: true });
});

/* ---------- الحساب والربط لكل حساب (v163) ---------- */
const INTG_LIST = [
  { id: 'google', name: 'جوجل (درايف ودوكس وشيتس)', note: 'ربط حقيقي بحساب جوجل — كل حساب بيربط درايفه هو.' },
  { id: 'ai', name: 'مزود الذكاء الاصطناعي', note: 'المفاتيح على سيرفر MONO — الربط بيفعّل الخدمة للحساب ده.' },
  { id: 'notion', name: 'Notion', note: 'بيستخدم حساب نوشن المربوط على سيرفر MONO.' },
  { id: 'trello', name: 'Trello', note: 'بيستخدم حساب تريلو المربوط على سيرفر MONO.' },
  { id: 'github', name: 'GitHub', note: 'بيستخدم توكن GitHub الموجود على سيرفر MONO.' },
  { id: 'pixabay', name: 'Pixabay', note: 'المفتاح على سيرفر MONO.' },
  { id: 'arteza', name: 'Arteza (توليد صور)', note: 'المفتاح على سيرفر MONO — ١٠ كريدت مجانًا كل يوم.' },
  { id: 'eleven', name: 'ElevenLabs (صوت)', note: 'المفتاح على سيرفر MONO — الرصيد مشترك.' },
  { id: 'canva', name: 'Canva', note: 'ربط حقيقي بحساب Canva — التصميم والتصدير من مونو.' }
];
/* الربط اللي بيتأكد من السيرفر: مابيتفعّلش افتراضيًا لأي حساب، وبيفضل مربوط للحساب اللي عمله بس */
const INTG_SERVER_LIST = ['canva'];
/* هل الحساب الحالي هو المالك؟ (بيتقرا من الحساب نفسه مش من الحالة) */
function fbIsOwnerAcct() {
  try { return String((fbAuth && fbAuth.currentUser && fbAuth.currentUser.email) || '').toLowerCase() === MONO_OWNER; }
  catch (e) { return false; }
}
/* حالة الربط: لو الحساب لسه ملهوش flags محفوظة، المالك بيبقى مربوط افتراضيًا.
   كده مزامنة السحابة (اللي بتستبدل الحالة) مش بتلغي الربط. */
function intgOn(id) {
  try {
    if (S && S.settings && S.settings.intg) return !!S.settings.intg[id];
    var u = (fbAuth && fbAuth.currentUser) || null;
    return !!(u && fbAllowedEmail(u.email));
  } catch (e) { return false; }
}
function intgAny() {
  return INTG_LIST.some(function (x) { return intgOn(x.id); });
}
function intgSet(id, v) {
  try {
    if (!S.settings.intg) S.settings.intg = {};
    S.settings.intg[id] = !!v;
    save();
  } catch (e) {}
  try { render(); } catch (e) {}
}
/* كل حساب مسموح بيبدأ مربوط بكل حاجة — مرة واحدة بس لكل حساب.
   الفصل بين البيانات مش من هنا: الدلو لكل uid والقواعد uid==auth.uid.
   مفاتيح الخدمات مشتركة على السيرفر أصلًا، والسيرفر هو البوابة (ALLOWED_APP_EMAILS). */
function intgOwnerDefaults(email) {
  try {
    if (!fbAllowedEmail(email)) return;
    if (S.settings.intg && Object.keys(S.settings.intg).length) return;
    S.settings.intg = {};
    INTG_LIST.forEach(function (x) { if (INTG_SERVER_LIST.indexOf(x.id) !== -1) return; S.settings.intg[x.id] = true; });
    save();
    try { render(); } catch (e) {}
  } catch (e) {}
}
function intgLocked(id) {
  const it = INTG_LIST.filter(function (x) { return x.id === id; })[0] || { id: id, name: id, note: '' };
  return '<div class="card g-card"><div class="row between"><h3>' + esc(it.name) + '</h3><span class="g-dot"></span></div>' +
    '<p class="muted" style="margin:2px 0 8px">مش مربوط في الحساب ده.</p>' +
    '<button class="primary" data-iact="' + esc(it.id) + '">ربط</button></div>';
}
function intgCard() {
  const u = fbAuth && fbAuth.currentUser;
  const mail = u ? String(u.email || '') : '';
  const rows = INTG_LIST.map(function (x) {
    const on = intgOn(x.id);
    return '<div class="row between" style="align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid rgba(127,127,127,.15)">' +
      '<div><b>' + esc(x.name) + '</b><div class="muted" style="font-size:12px">' + (on ? esc(x.note) : 'مش مربوط') + '</div></div>' +
      (on ? '<button data-iact="off:' + esc(x.id) + '">قطع</button>' : '<button class="primary" data-iact="' + esc(x.id) + '">ربط</button>') +
      '</div>';
  }).join('');
  return '<div class="card g-card">' +
    '<div class="row between"><h3>الحساب والربط</h3><span class="g-dot' + (u ? ' on' : '') + '"></span></div>' +
    (u
      ? '<p class="muted" style="margin:2px 0 10px">الحساب الحالي: <b dir="ltr">' + esc(mail) + '</b><br>كل حساب ليه مشاريعه ووكلاؤه ومهامه وإعداداته لوحده.</p>' +
        '<div class="row"><button data-iact="switch">تبديل الحساب</button></div>'
      : '<p class="muted" style="margin:2px 0 10px">مش مسجل دخول — البيانات على الجهاز بس. سجّل دخول بجوجل عشان كل حساب يبقى مساحة لوحده.</p>' +
        '<div class="row"><button class="primary" data-iact="signin">الدخول بجوجل</button></div>') +
    '<div style="margin-top:10px">' + rows + '</div>' +
    '<div class="row" style="margin-top:10px"><button data-iact="testall">اختبر الخدمات</button></div>' +
    '<div id="intgTest" style="margin-top:8px"></div>' +
    '<p class="muted" style="margin:10px 0 0">الربط هنا بيفعّل الخدمة للحساب ده. مفاتيح الخدمات على سيرفر MONO ومشتركة بين الحسابات، فحساب نوشن/تريلو اللي وراها هو حسابك.</p>' +
    '</div>';
}
/* ---------- اختبار حقيقي لكل خدمة (v218) ----------
   كل نداء بيعدي على سيرفر MONO بالمفتاح المخزّن عنده، فالناتج بيقول إن كان المفتاح شغال فعلًا. */
const INTG_PROBE = [
  { id: 'github',  name: 'GitHub',     path: '/app/github/rate_limit',                      ok: d => d && d.resources },
  { id: 'notion',  name: 'Notion',     path: '/app/notion/v1/users/me',                     ok: d => d && d.object === 'user' },
  { id: 'trello',  name: 'Trello',     path: '/app/trello/1/members/me',                    ok: d => d && d.id },
  { id: 'pixabay', name: 'Pixabay',    path: '/app/pixabay/api/?q=test&per_page=3',         ok: d => d && (d.hits || d.total) },
  { id: 'arteza',  name: 'Arteza',     path: '/app/arteza/balance',                          ok: d => d && d.object === 'balance' },
  { id: 'eleven',  name: 'ElevenLabs', path: '/app/eleven/v1/user',                          ok: d => d && d.user_id }
];
async function intgTestAll() {
  const box = document.getElementById('intgTest');
  if (box) box.innerHTML = '<span class="muted">بختبر…</span>';
  const lines = [];
  for (const p of INTG_PROBE) {
    let mark = '✗', note = '';
    try {
      const r = await srvFetch(SRV_BASE + p.path, { cache: 'no-store' });
      let d = null; try { d = await r.json(); } catch (e) { d = null; }
      if (r.ok && p.ok(d)) { mark = '✓'; note = 'شغال'; }
      else if (r.status === 503) note = 'المفتاح مش متظبط على السيرفر';
      else if (r.status === 403) note = 'الطلب مرفوض من السيرفر';
      else note = 'رد ' + r.status;
    } catch (e) { note = 'مش قادر أوصل للسيرفر'; }
    lines.push('<div class="row between" style="padding:4px 0"><span>' + mark + ' ' + esc(p.name) + '</span><span class="muted" style="font-size:12px">' + esc(note) + '</span></div>');
  }
  try {
    const r = await srvFetch(SRV_BASE + '/app/whoami', { cache: 'no-store' });
    const d = await r.json().catch(() => null);
    lines.push('<div class="row between" style="padding:4px 0"><span>' + (r.ok ? '✓' : '✗') + ' جوجل</span><span class="muted" style="font-size:12px">' + esc(r.ok ? ('الحساب: ' + (d && d.email || '')) : 'مش مربوط') + '</span></div>');
  } catch (e) { lines.push('<div class="row between" style="padding:4px 0"><span>✗ جوجل</span><span class="muted" style="font-size:12px">مش قادر أوصل للسيرفر</span></div>'); }
  if (box) box.innerHTML = lines.join('');
}

function fbGuardAccount() {
  let u = null;
  try { u = (fbAuth && fbAuth.currentUser) || null; } catch (e) {}
  const host = document.getElementById('monoBlock');
  if (!u) { if (host) host.remove(); return; }
  const email = String(u.email || '').toLowerCase();
  if (fbAllowedEmail(email)) {
    if (host) host.remove();
    intgOwnerDefaults(email);
    return;
  }
  if (host) return;
  const d = document.createElement('div');
  d.id = 'monoBlock';
  d.style.cssText = 'position:fixed;inset:0;z-index:9999;background:#0B1020;color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:28px;text-align:center;font-family:inherit';
  d.innerHTML = '<div style="font-size:34px">🔒</div><h2 style="margin:0">الحساب ده مش متاح</h2>' +
    '<p style="margin:0;max-width:340px;line-height:1.7;opacity:.85">التطبيق شغال على حسابات محددة بس. الحساب الحالي <b dir="ltr">' + esc(email) + '</b> مش من ضمنهم.</p>' +
    '<button class="primary" id="monoBlockOut">تسجيل الخروج والدخول بحساب تاني</button>';
  document.body.appendChild(d);
  const b = document.getElementById('monoBlockOut');
  if (b) b.onclick = function () {
    fbSignOut().then(function () { try { monoSetBucket(null); } catch (e) {} }).catch(function () {});
  };
}
document.addEventListener('click', function (e) {
  const el = e.target.closest ? e.target.closest('[data-iact]') : null;
  if (!el) return;
  const a = String(el.dataset.iact || '');
  if (a === 'testall') { intgTestAll(); return; }
  if (a === 'switch') {
    fbSignOut().then(function () { fbSignIn().catch(function (err) { toast('الدخول ماحصلش: ' + ((err && err.message) || '')); }); }).catch(function () {});
    return;
  }
  if (a === 'signin') { fbSignIn().catch(function (err) { toast('الدخول ماحصلش: ' + ((err && err.message) || '')); }); return; }
  if (a.indexOf('off:') === 0) {
    if (a.slice(4) === 'canva' && typeof cvDisconnect === 'function') { cvDisconnect(); return; }
    intgSet(a.slice(4), false); return;
  }
  if (a === 'canva' && typeof cvConnect === 'function') { cvConnect(); return; }
  if (INTG_LIST.some(function (x) { return x.id === a; })) {
    if (a === 'google' && typeof gConnect === 'function') { intgSet('google', true); try { gConnect(); } catch (er) {} return; }
    intgSet(a, true);
  }
});

/* ---------- صفوف «وكيل الأسبوع» في فايرستور ----------
   كل ملف بيتحفظ كصف مستقل: users/{uid}/weekagent/{id} — تحت نفس قواعد المستخدم. */
async function fbWeekSave(row) {
  try {
    if (!row || !row.id) return false;
    if (!(await fbLoad())) return false;
    const uid = await fbUid(); if (!uid) return false;
    const { doc, setDoc } = fbM.db;
    await setDoc(doc(fbDb, 'users/' + uid + '/weekagent/' + String(row.id)), {
      id: String(row.id), at: Number(row.at) || Date.now(),
      topic: String(row.topic || ''), notes: String(row.notes || ''),
      model: String(row.model || ''), output: String(row.output || '')
    });
    return true;
  } catch (e) { return false; }
}
async function fbWeekList() {
  try {
    if (!(await fbLoad())) return [];
    const uid = await fbUid(); if (!uid) return [];
    const { collection, getDocs } = fbM.db;
    const snap = await getDocs(collection(fbDb, 'users/' + uid + '/weekagent'));
    const out = [];
    snap.forEach(d => out.push(d.data()));
    return out.sort((a, b) => (Number(b.at) || 0) - (Number(a.at) || 0));
  } catch (e) { return []; }
}
async function fbWeekDel(id) {
  try {
    if (!id) return false;
    if (!(await fbLoad())) return false;
    const uid = await fbUid(); if (!uid) return false;
    const { doc, deleteDoc } = fbM.db;
    await deleteDoc(doc(fbDb, 'users/' + uid + '/weekagent/' + String(id)));
    return true;
  } catch (e) { return false; }
}
window.MonoFBWeek = { save: fbWeekSave, list: fbWeekList, del: fbWeekDel };

/* ---------- صفوف «وكيل الحلقة» في فايرستور: users/{uid}/fableagent/{id} ---------- */
async function fbFableSave(row) {
  try {
    if (!row || !row.id) return false;
    if (!(await fbLoad())) return false;
    const uid = await fbUid(); if (!uid) return false;
    const { doc, setDoc } = fbM.db;
    await setDoc(doc(fbDb, 'users/' + uid + '/fableagent/' + String(row.id)), {
      id: String(row.id), at: Number(row.at) || Date.now(),
      topic: String(row.topic || ''), notes: String(row.notes || ''),
      model: String(row.model || ''), output: String(row.output || '')
    });
    return true;
  } catch (e) { return false; }
}
async function fbFableList() {
  try {
    if (!(await fbLoad())) return [];
    const uid = await fbUid(); if (!uid) return [];
    const { collection, getDocs } = fbM.db;
    const snap = await getDocs(collection(fbDb, 'users/' + uid + '/fableagent'));
    const out = []; snap.forEach(d => out.push(d.data()));
    return out.sort((a, b) => (Number(b.at) || 0) - (Number(a.at) || 0));
  } catch (e) { return []; }
}
async function fbFableDel(id) {
  try {
    if (!id) return false;
    if (!(await fbLoad())) return false;
    const uid = await fbUid(); if (!uid) return false;
    const { doc, deleteDoc } = fbM.db;
    await deleteDoc(doc(fbDb, 'users/' + uid + '/fableagent/' + String(id)));
    return true;
  } catch (e) { return false; }
}
window.MonoFBFable = { save: fbFableSave, list: fbFableList, del: fbFableDel };


/* ---------- مساعد عام: صف مستقل لكل نتيجة (users/{uid}/{col}/{id}) ---------- */
async function fbRowSave(col, row) {
  try {
    if (!row || !row.id) return false;
    if (!(await fbLoad())) return false;
    const uid = await fbUid(); if (!uid) return false;
    const { doc, setDoc } = fbM.db;
    await setDoc(doc(fbDb, 'users/' + uid + '/' + col + '/' + String(row.id)), {
      id: String(row.id), at: Number(row.at) || Date.now(),
      topic: String(row.topic || ''), model: String(row.model || ''), output: String(row.output || '')
    });
    return true;
  } catch (e) { return false; }
}
async function fbRowList(col) {
  try {
    if (!(await fbLoad())) return [];
    const uid = await fbUid(); if (!uid) return [];
    const { collection, getDocs } = fbM.db;
    const snap = await getDocs(collection(fbDb, 'users/' + uid + '/' + col));
    const out = []; snap.forEach(d => out.push(d.data()));
    return out.sort((a, b) => (Number(b.at) || 0) - (Number(a.at) || 0));
  } catch (e) { return []; }
}
async function fbRowDel(col, id) {
  try {
    if (!id) return false;
    if (!(await fbLoad())) return false;
    const uid = await fbUid(); if (!uid) return false;
    const { doc, deleteDoc } = fbM.db;
    await deleteDoc(doc(fbDb, 'users/' + uid + '/' + col + '/' + String(id)));
    return true;
  } catch (e) { return false; }
}

/* ---------- صفوف وكيل النشر ووكيل التحليل: users/{uid}/fablepub/{id} ---------- */
function fbPubSave(row) { return fbRowSave('fablepub', row); }
function fbPubList() { return fbRowList('fablepub'); }
function fbPubDel(id) { return fbRowDel('fablepub', id); }
function fbStatsSave(row) { return fbRowSave('fablestats', row); }
function fbStatsList() { return fbRowList('fablestats'); }
function fbStatsDel(id) { return fbRowDel('fablestats', id); }
window.MonoFBPub = { save: fbPubSave, list: fbPubList, del: fbPubDel };
window.MonoFBStats = { save: fbStatsSave, list: fbStatsList, del: fbStatsDel };
window.MonoFBNums = { save: r => fbRowSave('contentnums', r), list: () => fbRowList('contentnums'), del: id => fbRowDel('contentnums', id) };
window.MonoFBOf = { save: r => fbRowSave('contentoffers', r), list: () => fbRowList('contentoffers'), del: id => fbRowDel('contentoffers', id) };
window.MonoFBMarket = { save: r => fbRowSave('marketagent', r), list: () => fbRowList('marketagent'), del: id => fbRowDel('marketagent', id) };
window.MonoFBSTT = { save: r => fbRowSave('transcripts', r), list: () => fbRowList('transcripts'), del: id => fbRowDel('transcripts', id) };
/* ورشة المحتوى: كاتب/مونتاج/أفكار/مدير فني — مجموعة لكل أداة */
window.MonoFBCraft = { save: (col, r) => fbRowSave(col, r), list: col => fbRowList(col), del: (col, id) => fbRowDel(col, id) };
