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
const SRV_CANVA = SRV_BASE + '/app/canva';
const SRV_ARTEZA = SRV_BASE + '/app/arteza';

const SRV_ERR = {
  noauth: 'لازم تربط حساب جوجل الأول (الإعدادات ← جوجل) عشان MONO يقدر يستخدم سيرفر MONO.',
  wrongacct: 'الحساب المربوط مش حساب MONO. اربط حساب digital.mktg.journey@gmail.com.',
  offline: 'تعذر الاتصال بسيرفر MONO. اتأكد من النت وجرب تاني.',
  server: 'سيرفر MONO رجّع خطأ. جرب تاني بعد شوية.'
};

/* الحساب مربوط بجوجل؟ (ده شرط استخدام السيرفر — مفيش مفتاح محلي خلاص) */
function srvLinked() {
  try {
    const st = (typeof gLoadState === 'function') ? gLoadState() : null;
    return !!(st && (st.access_token || st.refresh_token));
  } catch (e) { return false; }
}

/* توكن التطبيق على السيرفر: ID token لو لسه صالح، وإلا access token (الاتنين بيتحققوا على السيرفر) */
async function srvToken() {
  if (typeof gToken !== 'function') throw new Error(SRV_ERR.noauth);
  const fresh = await gToken();
  const st = (typeof gLoadState === 'function' ? gLoadState() : null) || {};
  if (st.id_token && st.id_exp && (st.id_exp - 60000) > Date.now()) return st.id_token;
  return fresh || st.access_token || '';
}

/* أي نداء لسيرفر MONO: بيضيف توكن جوجل، وبيجدد مرة واحدة لو التوكن انتهى */
async function srvFetch(url, opts) {
  if (!srvLinked()) throw new Error(SRV_ERR.noauth);
  const o = Object.assign({}, opts || {});
  let tok = '';
  try { tok = await srvToken(); } catch (e) { throw new Error(SRV_ERR.noauth); }
  o.headers = Object.assign({}, o.headers || {}, { Authorization: 'Bearer ' + tok });
  let res;
  try { res = await fetch(url, o); } catch (e) { throw new Error(SRV_ERR.offline); }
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

/* اختبار سريع إن السيرفر شايف الحساب صح */
async function srvWhoami() {
  const r = await srvFetch(SRV_BASE + '/app/whoami');
  if (!r.ok) throw new Error(SRV_ERR.server);
  return await r.json().catch(() => null);
}
