'use strict';
/* ---------- سيرفر MONO ----------
   التطبيق مبقى فيه ولا بيخزّن أي مفتاح API. كل نداء لخدمة خارجية (Gemini، ElevenLabs،
   GitHub، Notion، Trello، Pixabay) بيعدي على الـworker بتاع MONO، والمفاتيح هناك
   كأسرار على السيرفر مش في المتصفح ولا في درايف.

   المصادقة: التطبيق بيبعت توكن جوجل بتاع مروان (ID token، أو access token لو الـID
   token مش متاح) في هيدر Authorization، والـworker بيتحقق من التوقيع والـaud والإيميل
   قبل أي تنفيذ. مفيش أي مسار مفتوح من غير تحقق. */

const SRV_BASE = (typeof G_SRV !== 'undefined') ? G_SRV : 'https://mono-telegram.mono-telegram-bot.workers.dev';
const SRV_GEMINI = SRV_BASE + '/app/gemini';
const SRV_ELEVEN = SRV_BASE + '/app/eleven';
const SRV_GITHUB = SRV_BASE + '/app/github';
const SRV_NOTION = SRV_BASE + '/app/notion';
const SRV_TRELLO = SRV_BASE + '/app/trello';
const SRV_PIXABAY = SRV_BASE + '/app/pixabay';
const SRV_LLM = SRV_BASE + '/app/llm';
const SRV_WEBREAD = SRV_BASE + '/app/webread';
const SRV_STATE = SRV_BASE + '/app/state';          // v235: حالة التطبيق اللي البوت بيقرا منها
const SRV_PROJSTATE = SRV_BASE + '/app/projstate';  // قراءة بس: البوت شايف إيه دلوقتي
const SRV_NOTIFY = SRV_BASE + '/app/notify';         // v240: إشعار تليجرام لما السلسلة تخلص
const SRV_CANVA = SRV_BASE + '/app/canva';
const SRV_ARTEZA = SRV_BASE + '/app/arteza';

const SRV_ERR = {
  noauth: 'سجّل دخول بحسابك في MONO الأول (الإعدادات ← الحساب والربط). مش محتاج ربط جوجل درايف.',
  wrongacct: 'الحساب المربوط مش حساب MONO. اربط حساب digital.mktg.journey@gmail.com.',
  offline: 'تعذر الاتصال بسيرفر MONO. اتأكد من النت وجرب تاني.',
  server: 'سيرفر MONO رجّع خطأ. جرب تاني بعد شوية.'
};

/* الحساب مربوط بجوجل؟ (ده شرط استخدام السيرفر — مفيش مفتاح محلي خلاص) */
/* لو النداء فشل قبل ما يوصل: نفحص هل السيرفر شغال والجهاز متصل، ونقول السبب الحقيقي
   بدل «مشكلة في النت» العامة. OPTIONS على /app/whoami بيرجع CORS من غير توكن. */
async function srvDiag(err) {
  const raw = String((err && err.message) || err || '').slice(0, 80);
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'الجهاز مش متصل بالنت أصلًا (' + raw + ').';
  try {
    const r = await fetch(SRV_BASE + '/app/whoami', { method: 'OPTIONS', cache: 'no-store' });
    if (r.status === 204 || r.ok) return 'سيرفر MONO شغال، بس النداء نفسه ماحصلش (' + raw + '). جرّب تحديث الصفحة أو أعد المحاولة.';
    return 'سيرفر MONO رد ' + r.status + ' على فحص الاتصال (' + raw + ').';
  } catch (e2) {
    return 'الجهاز مش قادر يوصل لسيرفر MONO خالص (' + raw + '). ده حجب شبكة أو DNS مش خطأ في التطبيق.';
  }
}

/* الحساب جاهز لنداء السيرفر لو: فيه توكن جوجل، أو فيه جلسة MONO (Firebase) مسجّلة.
   السيرفر بيقبل الاتنين، فمش لازم ربط درايف عشان الموديل يشتغل. */
function srvFbUser() {
  try { return (typeof fbAuth !== 'undefined' && fbAuth && fbAuth.currentUser) ? fbAuth.currentUser : null; } catch (e) { return null; }
}
function srvLinked() {
  try {
    const st = (typeof gLoadState === 'function') ? gLoadState() : null;
    if (st && (st.access_token || st.refresh_token)) return true;
  } catch (e) {}
  return !!srvFbUser();
}

/* توكن التطبيق على السيرفر: ID token لو لسه صالح، وإلا access token (الاتنين بيتحققوا على السيرفر) */
async function srvToken() {
  const st = (typeof gLoadState === 'function' ? gLoadState() : null) || {};
  if (st.access_token || st.refresh_token) {
    try {
      if (typeof gToken !== 'function') throw new Error('no gtoken');
      const fresh = await gToken();
      if (st.id_token && st.id_exp && (st.id_exp - 60000) > Date.now()) return st.id_token;
      const g = fresh || st.access_token || '';
      if (g) return g;
    } catch (e) {}
  }
  const u = srvFbUser();
  if (u) {
    try { const t = await u.getIdToken(); if (t) return t; } catch (e) {}
  }
  throw new Error(SRV_ERR.noauth);
}

/* أي نداء لسيرفر MONO: بيضيف توكن جوجل، وبيجدد مرة واحدة لو التوكن انتهى */
async function srvFetch(url, opts) {
  if (!srvLinked()) throw new Error(SRV_ERR.noauth);
  const o = Object.assign({}, opts || {});
  let tok = '';
  try { tok = await srvToken(); } catch (e) { throw new Error(SRV_ERR.noauth); }
  o.headers = Object.assign({}, o.headers || {}, { Authorization: 'Bearer ' + tok });
  let res;
  try { res = await fetch(url, o); } catch (e) { throw new Error(await srvDiag(e)); }
  if (res.status === 401) {
    /* التوكن ممكن يكون انتهى — بنجدد مرة واحدة ونعيد */
    try {
      if (typeof gRefreshRemote === 'function') {
        const st = gLoadState() || {};
        if (st.refresh_token) await gRefreshRemote(st.refresh_token);
      }
    } catch (e) {}
    try { tok = await srvToken(); } catch (e) { throw new Error(SRV_ERR.noauth); }
    o.headers.Authorization = 'Bearer ' + tok;
    try { res = await fetch(url, o); } catch (e) { throw new Error(SRV_ERR.offline); }
  }
  if (res.status === 403) {
    /* بنفرّق بين رفض الحساب على السيرفر ورفض الخدمة نفسها */
    let peek = null;
    try { const c = res.clone(); peek = await c.json(); } catch (e) {}
    if (peek && peek.error === 'wrong_account') throw new Error(SRV_ERR.wrongacct);
  }
  return res;
}

/* قراءة لينك: السيرفر بيفتح الصفحة (بحدود حجم ووقت وحماية) ويرجّع النص */
async function srvWebRead(url) {
  const r = await srvFetch(SRV_WEBREAD, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: String(url || '') })
  });
  let d = null;
  try { d = await r.json(); } catch (e) { d = null; }
  if (!d) throw new Error(SRV_ERR.server);
  return d;
}

/* حالة المشروع اللي البوت شايفها (قراءة بس) */
async function srvProjState() {
  const r = await srvFetch(SRV_PROJSTATE);
  if (!r.ok) throw new Error(SRV_ERR.server);
  return await r.json().catch(() => null);
}

/* اختبار سريع إن السيرفر شايف الحساب صح */
async function srvWhoami() {  const r = await srvFetch(SRV_BASE + '/app/whoami');
  if (!r.ok) throw new Error(SRV_ERR.server);
  return await r.json().catch(() => null);
}
