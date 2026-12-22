'use strict';
/* ---------- ذاكرة MONO السحابية على جوجل درايف (appDataFolder) ----------
   الفكرة: حالة التطبيق (الوكلاء، المشاريع، المهام، السجل، الإعدادات) تتخزن في ملف واحد
   mono-memory.json جوه مساحة appDataFolder المخفية الخاصة بالتطبيق في درايف مروان،
   فتفضل موجودة على التليفون واللابتوب ومتضيعش لو اتمسحت بيانات المتصفح.
   - القراءة أول ما التطبيق يفتح، والكتابة بعد أي تغيير بـdebounce ٤ ثواني.
   - لو الجهازين اختلفوا: الأحدث (updatedAt) بيكسب.
   - المفاتيح والأسرار مابقاش ليها أي وجود هنا: كلها أسرار على سيرفر MONO (الـworker).
   - لو مفيش نت أو الدخول مش متاح: التطبيق شغال عادي من localStorage، وبنكتب
     «آخر مزامنة فشلت» — ومابنمسحش أي حاجة محلية أبدًا.
   - السكوب المطلوب: drive.appdata (مساحة التطبيق المخفية بس، مش باقي درايف). */

const MEM_STORE = 'mono_mem_v1';
const MEM_DEV_STORE = 'mono_device_v1';
const MEM_KEYS_FLAG = 'mono_mem_keys';
const MEM_OFF_FLAG = 'mono_mem_off';      /* المستخدم قفل المزامنة بنفسه — مانشغّلهاش تلقائي */
const MEM_AUTO_EVERY = 3 * 60 * 1000;     /* مزامنة دورية كل ٣ دقايق والتطبيق مفتوح */
const MEM_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
const MEM_FILE = (typeof window !== 'undefined' && window.MONO_MEM_FILE) ? String(window.MONO_MEM_FILE) : 'mono-memory.json';
const MEM_BACKUP_PREFIX = 'mono-memory.backup-';
const MEM_DEBOUNCE = 4000;
/* بعد موافقة مروان على مسح المفاتيح القديمة بتتحول true */
const KEYS_PURGE_ENABLED = true;

const MEM_ERR = {
  off: 'المزامنة مقفولة — البيانات على الجهاز بس.',
  needAuth: 'محتاج تدوس «تشغيل المزامنة» وتوافق على صلاحية درايف مرة واحدة.',
  offline: 'مفيش نت — البيانات محفوظة على الجهاز، وهنحاول تاني.',
  scope: 'صلاحية درايف للتطبيق مش كفاية. اقطع الربط واربط تاني ووافق على كل الصلاحيات.',
  denied: 'جوجل ماأكملش الموافقة. لو ظهرت شاشة «التطبيق مش موثّق» اضغط Advanced ثم «الانتقال إلى MONO».'
};

let memTok = null;
let memClient = null;
let memWaiting = null;
let memBusy = false;
let memTimer = null;
let memApplying = false;
let memAutoTimer = null;
let memFails = 0;
let memNextTry = 0;

/* ---------- الحالة والتخزين ---------- */
function memLoad() {
  try {
    const s = JSON.parse(localStorage.getItem(MEM_STORE) || 'null');
    return s && typeof s === 'object' ? s : { on: false, files: {}, last: null };
  } catch (e) { return { on: false, files: {}, last: null }; }
}
function memSaveState(patch) {
  const s = Object.assign(memLoad(), patch || {});
  try { localStorage.setItem(MEM_STORE, JSON.stringify(s)); } catch (e) {}
  return s;
}
function memOn() { return !!memLoad().on; }
function memDisabledByUser() { try { return localStorage.getItem(MEM_OFF_FLAG) === '1'; } catch (e) { return false; } }
function memSetDisabled(v) { try { v ? localStorage.setItem(MEM_OFF_FLAG, '1') : localStorage.removeItem(MEM_OFF_FLAG); } catch (e) {} }

/* اسم الجهاز اللي بيظهر في سطر آخر مزامنة */
function memDevice() {
  let d = null;
  try { d = JSON.parse(localStorage.getItem(MEM_DEV_STORE) || 'null'); } catch (e) {}
  if (d && d.id && d.label) return d;
  const ua = String((typeof navigator !== 'undefined' && navigator.userAgent) || '');
  let os = 'جهاز';
  if (/Android/i.test(ua)) os = 'أندرويد';
  else if (/iPhone|iPad|iPod/i.test(ua)) os = 'آيفون';
  else if (/Windows/i.test(ua)) os = 'ويندوز';
  else if (/Mac OS X/i.test(ua)) os = 'ماك';
  else if (/Linux/i.test(ua)) os = 'لينكس';
  let br = 'متصفح';
  if (/Edg\//i.test(ua)) br = 'Edge';
  else if (/OPR\//i.test(ua)) br = 'Opera';
  else if (/Chrome\//i.test(ua)) br = 'Chrome';
  else if (/Safari\//i.test(ua)) br = 'Safari';
  else if (/Firefox\//i.test(ua)) br = 'Firefox';
  d = { id: 'd' + Math.random().toString(36).slice(2, 10), label: os + ' · ' + br };
  try { localStorage.setItem(MEM_DEV_STORE, JSON.stringify(d)); } catch (e) {}
  return d;
}

function memStamp(ts) {
  if (!ts) return '';
  try {
    const s = new Date(ts).toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' });
    return s;
  } catch (e) { return new Date(ts).toISOString().slice(0, 16); }
}

/* ---------- توكن درايف (سكوب appdata لوحده) ---------- */
function memLoadGis() {
  if (typeof gLoadGis === 'function') return gLoadGis();
  return new Promise((resolve, reject) => {
    if (window.google && google.accounts && google.accounts.oauth2) return resolve();
    const sc = document.createElement('script');
    sc.src = 'https://accounts.google.com/gsi/client'; sc.async = true;
    sc.onload = () => (window.google && google.accounts) ? resolve() : reject(new Error(MEM_ERR.offline));
    sc.onerror = () => reject(new Error(MEM_ERR.offline));
    document.head.appendChild(sc);
  });
}

function memClientInit() {
  if (memClient) return memClient;
  memClient = google.accounts.oauth2.initTokenClient({
    client_id: G_CLIENT,
    scope: MEM_SCOPE,
    callback: r => { const w = memWaiting; if (w) w(r); },
    error_callback: err => { const w = memWaiting; if (w) w({ error: (err && (err.type || err.message)) || 'popup' }); }
  });
  return memClient;
}

/* التوكن بقى هو نفسه توكن ربط جوجل المتجدد (google.js) — مفيش توكن منفصل بساعة واحدة */
async function memToken(interactive) {
  if (typeof gToken === 'function') {
    try {
      return await gToken();
    } catch (e) {
      if (interactive && typeof gConnect === 'function') {
        await gConnect();          /* بيروح لشاشة موافقة جوجل ويرجع — المزامنة بتكمل بعد الرجوع */
        return null;
      }
      throw new Error(MEM_ERR.needAuth);
    }
  }
  /* احتياطي: لو google.js مش محمّل لأي سبب — نفس السلوك القديم */
  if (memTok && memTok.exp - 120000 > Date.now()) return memTok.access_token;
  await memLoadGis();
  const c = memClientInit();
  const r = await new Promise(resolve => {
    const done = v => { clearTimeout(to); memWaiting = null; resolve(v); };
    const to = setTimeout(() => { if (memWaiting) { memWaiting = null; resolve({ error: 'timeout' }); } }, interactive ? 180000 : 15000);
    memWaiting = done;
    try { c.requestAccessToken({ prompt: interactive ? 'consent' : '' }); }
    catch (e) { clearTimeout(to); memWaiting = null; resolve({ error: 'popup' }); }
  });
  if (!r || r.error || !r.access_token) {
    memTok = null;
    if (!interactive) return null;
    throw new Error(MEM_ERR.denied);
  }
  memTok = { access_token: r.access_token, exp: Date.now() + ((r.expires_in || 3600) * 1000), scope: r.scope || MEM_SCOPE };
  return memTok.access_token;
}

/* ---------- نداءات درايف ---------- */
async function memFetch(path, opts) {
  const tok = await memToken(false);
  if (!tok) throw new Error(MEM_ERR.needAuth);
  const o = Object.assign({}, opts || {});
  o.headers = Object.assign({ Authorization: 'Bearer ' + tok }, o.headers || {});
  let res;
  try { res = await fetch('https://www.googleapis.com' + path, o); }
  catch (e) { throw new Error(MEM_ERR.offline); }
  if (res.status === 401) { memTok = null; throw new Error(MEM_ERR.needAuth); }
  if (res.status === 403) {
    let m = '';
    try { const j = await res.json(); m = String((j && j.error && (j.error.message || j.error)) || ''); } catch (e) {}
    if (/scope|permission|insufficient/i.test(m)) throw new Error(MEM_ERR.scope);
    throw new Error('جوجل رفض الطلب (403). ' + m.slice(0, 120));
  }
  if (res.status === 404) { const e = new Error('الملف مش موجود في درايف (404).'); e.notFound = true; throw e; }
  if (res.status === 429) throw new Error('طلبات كتير على درايف في وقت قصير — استنى دقيقة وجرب تاني.');
  if (!res.ok) throw new Error('درايف رجّع خطأ (' + res.status + '). جرب تاني.');
  return res;
}

/* كل ملفات الذاكرة في مساحة التطبيق، الأحدث الأول.
   بنبحث بالوسم appProperties أولًا (الاسم ممكن يتغيّر)، وبعدين بالاسم للنسخ القديمة
   اللي اتعملت قبل ما الوسم يتضاف. الترتيب مقصود: `files[0]` من غير ترتيب كان
   بيخلي كل جهاز يمسك نسخة مختلفة لما يبقى فيه أكتر من ملف. */
async function memFindAll() {
  const seen = new Map();
  const add = (arr) => (arr || []).forEach(f => {
    if (!f || !f.id || seen.has(f.id)) return;
    seen.set(f.id, { id: f.id, name: f.name, modified: f.modifiedTime, size: Number(f.size || 0) });
  });
  const queries = [
    "appProperties has { key='mono' and value='memory' } and trashed=false",
    "name='" + MEM_FILE + "' and trashed=false"
  ];
  for (const q of queries) {
    try {
      const r = await memFetch('/drive/v3/files?spaces=appDataFolder&fields=files(id,name,modifiedTime,size)&orderBy=modifiedTime desc&pageSize=20&q=' + encodeURIComponent(q));
      const d = await r.json().catch(() => null);
      add(d && d.files);
    } catch (e) { /* لو استعلام فشل، التاني بيكمّل */ }
  }
  return Array.from(seen.values());
}

/* الأحدث ملف واحد (باقي الكود بيستخدمه زي mono-keys.json) */
async function memFind(name) {
  if (name === MEM_FILE) { const all = await memFindAll(); return all.length ? all[0] : null; }
  const q = encodeURIComponent("name='" + name + "' and trashed=false");
  const r = await memFetch('/drive/v3/files?spaces=appDataFolder&fields=files(id,name,modifiedTime)&orderBy=modifiedTime desc&pageSize=5&q=' + q);
  const d = await r.json().catch(() => null);
  const f = d && d.files && d.files[0];
  return f ? { id: f.id, name: f.name, modified: f.modifiedTime } : null;
}

async function memRead(id) {
  const r = await memFetch('/drive/v3/files/' + encodeURIComponent(id) + '?alt=media');
  const t = await r.text();
  try { return JSON.parse(t); } catch (e) { return null; }
}

function memMultipart(meta, content) {
  const b = 'mono' + Math.random().toString(36).slice(2);
  const body = '--' + b + '\r\n' +
    'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
    JSON.stringify(meta) + '\r\n' +
    '--' + b + '\r\n' +
    'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
    content + '\r\n' +
    '--' + b + '--';
  return { body: body, contentType: 'multipart/related; boundary=' + b };
}

/* كتابة نص خام كملف جديد (للنسخة الاحتياطية) */
async function memWriteRaw(name, text) {
  const mp = memMultipart({ name: name, parents: ['appDataFolder'] }, text);
  const r = await memFetch('/upload/drive/v3/files?uploadType=multipart&fields=id,name', {
    method: 'POST',
    headers: { 'Content-Type': mp.contentType },
    body: mp.body
  });
  const d = await r.json().catch(() => null);
  return (d && d.id) || null;
}

/* نسخة احتياطية مؤرخة قبل أي كتابة فوق ملف موجود */
async function memBackup(remote) {
  try {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const name = MEM_BACKUP_PREFIX + stamp + '.json';
    const text = remote ? JSON.stringify(remote) : '';
    if (!text) return null;
    return await memWriteRaw(name, text);
  } catch (e) { return null; }   /* النسخة الاحتياطية مش حرجة — مانفشلش المزامنة بسببها */
}

async function memWrite(name, obj, existingId, guarded) {
  const content = JSON.stringify(obj);
  if (existingId) {
    try {
      const r = await memFetch('/upload/drive/v3/files/' + encodeURIComponent(existingId) + '?uploadType=media', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json; charset=UTF-8' },
        body: content
      });
      const d = await r.json().catch(() => null);
      return (d && d.id) || existingId;
    } catch (e) {
      if (!e.notFound) throw e;
      /* الملف اتشال من برّه — بنعمله من جديد */
    }
  }
  /* حارس قبل الإنشاء: لو فيه أي ملف ذاكرة موجود، بنكتب عليه بدل ما نعمل واحد جديد.
     ده اللي كان بيخلي نسختين يتكوّنوا لما البحث يرجّع فاضي في لحظة معيّنة. */
  if (!guarded) {
    const existing = await memFindAll().catch(() => []);
    if (existing.length) return await memWrite(name, obj, existing[0].id, true);
  }
  const mp = memMultipart({ name: name, parents: ['appDataFolder'], appProperties: { mono: 'memory' } }, content);
  const r = await memFetch('/upload/drive/v3/files?uploadType=multipart&fields=id,name', {
    method: 'POST',
    headers: { 'Content-Type': mp.contentType },
    body: mp.body
  });
  const d = await r.json().catch(() => null);
  if (!d || !d.id) throw new Error('درايف مارجّعش رقم الملف بعد الإنشاء.');
  return d.id;
}

/* ---------- بناء الحِزم ---------- */
/* «فيه شغل» = وكلاء أو مشاريع أو مهام. السجل لوحده مش دليل:
   أي فتحة للتطبيق أو ربط جوجل بيضيف سطر في السجل، فلو حسبناه
   الجهاز الجديد بيتحسب «فيه شغل» ويرفع حالته الفاضية فوق السحابة. */
function memSubstance(state) {
  const s = state || {};
  const n = k => (Array.isArray(s[k]) ? s[k].length : 0);
  /* المشاريع مش محسوبة: أي تثبيت جديد بيبدأ بمشروع افتراضي واحد،
     فلو حسبناها كل جهاز جديد بيبقى «فيه شغل» ويرفع حالته فوق السحابة. */
  return n('agents') + n('tasks');
}

/* «جهاز فاضي» = مفيش وكلاء ولا مشاريع ولا مهام (السجل مش محسوب) */
function memEmptyState(state) { return memSubstance(state) === 0; }

function memMemoryPayload() {
  const dev = memDevice();
  return {
    v: 1,
    app: 'MONO',
    updatedAt: Number(S.updatedAt || Date.now()),
    device: dev,
    state: S
  };
}

/* ---------- تنضيف المفاتيح القديمة ----------
   المفاتيح بقت على سيرفر MONO، فبنمسح أي أثر ليها على الجهاز وبنمسح ملف
   mono-keys.json من مساحة التطبيق في درايف. بيحصل مرة واحدة بس. */
const MEM_PURGE_FLAG = 'mono_keys_purged_v1';
const MEM_OLD_KEY_STORES = ['mono_secret_api_key', 'mono_eleven_v1', 'mono_trello_v1', 'mono_pixabay_v1', 'mono_github_v1', 'mono_notion_v1'];
const MEM_KEY_FIELDS = {
  mono_eleven_v1: ['api_key'],
  mono_github_v1: ['token'],
  mono_notion_v1: ['secret'],
  mono_pixabay_v1: ['api_key'],
  mono_trello_v1: ['key', 'token']
};

async function memDeleteFile(id) {
  const r = await memFetch('/drive/v3/files/' + encodeURIComponent(id), { method: 'DELETE' });
  if (!r.ok && r.status !== 404) throw new Error('drive delete ' + r.status);
  return true;
}

async function memPurgeOldKeys() {
  if (!KEYS_PURGE_ENABLED) return;
  try { if (localStorage.getItem(MEM_PURGE_FLAG) === '1') return; } catch (e) { return; }
  /* 1) أي مفتاح متخزن لوحده في localStorage */
  try { localStorage.removeItem('mono_secret_api_key'); } catch (e) {}
  /* 2) حقول المفاتيح جوه كائنات التكاملات (بنسيب باقي الإعدادات زي الصوت والموديل) */
  Object.keys(MEM_KEY_FIELDS).forEach(store => {
    try {
      const o = JSON.parse(localStorage.getItem(store) || 'null');
      if (!o || typeof o !== 'object') return;
      MEM_KEY_FIELDS[store].forEach(f => { delete o[f]; });
      delete o.connected;
      localStorage.setItem(store, JSON.stringify(o));
    } catch (e) {}
  });
  /* 3) ملف المفاتيح من درايف */
  let removed = false;
  try {
    if (memOn()) {
      const f = await memFind('mono-keys.json');
      if (f && f.id) { await memDeleteFile(f.id); removed = true; }
    }
  } catch (e) {}
  try { localStorage.setItem(MEM_PURGE_FLAG, '1'); } catch (e) {}
  try { logEvt('تنضيف المفاتيح القديمة', removed ? 'اتمسح mono-keys.json من درايف وكل أثر محلي' : 'اتمسح كل أثر محلي للمفاتيح', true); } catch (e) {}
}

function memRecord(ok, extra) {
  const st = memLoad();
  st.last = Object.assign({ at: Date.now(), ok: !!ok, from: memDevice().label }, extra || {});
  memSaveState({ last: st.last });
  memRenderStatus();
}

/* بنسيب آخر ٥ نسخ احتياطية بس (الباقي بيتحول لسلة المهملات، مش بيتمسح نهائي) */
const MEM_BACKUP_KEEP = 5;
const MEM_DAILY_DAYS = 14;   /* نحتفظ بأقدم كتابة في كل يوم لآخر ١٤ يوم */
/* الاحتفاظ: آخر ٥ كتابات + أقدم كتابة في كل يوم لآخر ١٤ يوم.
   لازم spaces=appDataFolder في الاستعلام، وإلا بيرجع فاضي ومابيتشالش حاجة أبدًا. */
async function memPruneBackups(keep) {
  const n = Number(keep || MEM_BACKUP_KEEP);
  try {
    const q = encodeURIComponent("name contains '" + MEM_BACKUP_PREFIX + "' and trashed=false");
    const r = await memFetch('/drive/v3/files?spaces=appDataFolder&fields=files(id,name,createdTime)&orderBy=createdTime desc&pageSize=1000&q=' + q);
    const d = await r.json().catch(() => null);
    const files = (d && d.files) || [];
    if (!files.length) return 0;
    const keepIds = new Set();
    files.slice(0, n).forEach(f => keepIds.add(f.id));          /* آخر n كتابات */
    const byDay = new Map();                                     /* أقدم كتابة في كل يوم */
    for (const f of files) {
      const ms = Date.parse(f.createdTime || '');
      if (!ms) continue;
      const day = new Date(ms).toISOString().slice(0, 10);
      const cur = byDay.get(day);
      if (!cur || ms < cur.ms) byDay.set(day, { id: f.id, ms: ms });
    }
    Array.from(byDay.keys()).sort().reverse().slice(0, MEM_DAILY_DAYS)
      .forEach(day => keepIds.add(byDay.get(day).id));
    let deleted = 0;
    for (const f of files) {
      if (keepIds.has(f.id)) continue;
      try {
        await memFetch('/drive/v3/files/' + encodeURIComponent(f.id), {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ trashed: true })
        });
        deleted++;
      } catch (e) {}
    }
    return deleted;
  } catch (e) { return 0; }
}

/* ---------- توحيد النسخ ----------
   لو لقينا أكتر من ملف ذاكرة (حصل لما جهاز يبدأ بذاكرة فاضية قبل ما يلاقي الملف
   الموجود)، بنقرا الكل، الأساس هو الأحدث داخليًا، وبنضم اللي مش موجود:
   وكلاء/مشاريع/مهام بالـid، المحادثات بالمفتاح، والسجل اتحاد مرتب بالتاريخ.
   بعدها بنكتب على ملف الأساس وبنغيّر اسم الباقي (اسم جديد، مش مسح) عشان
   مفيش جهاز يلاقي أكتر من ملف. */
async function memRepairOnce(list) {
  const loaded = [];
  for (const f of (list || [])) {
    try {
      const o = await memRead(f.id);
      if (o && o.state) loaded.push({ f: f, o: o });
    } catch (e) {}
  }
  if (loaded.length < 2) return false;
  loaded.sort((a, b) => Number(b.o.updatedAt || 0) - Number(a.o.updatedAt || 0));
  const base = loaded[0];
  const state = Object.assign({}, base.o.state || {});
  const byId = (arr) => { const m = new Map(); (arr || []).forEach(x => { if (x && x.id && !m.has(x.id)) m.set(x.id, x); }); return m; };
  ['agents', 'projects', 'tasks'].forEach(key => {
    const m = byId(base.o.state && base.o.state[key]);
    loaded.slice(1).forEach(other => ((other.o.state || {})[key] || []).forEach(x => { if (x && x.id && !m.has(x.id)) m.set(x.id, x); }));
    state[key] = Array.from(m.values());
  });
  const chats = Object.assign({}, (base.o.state || {}).chats || {});
  loaded.slice(1).forEach(other => {
    const oc = (other.o.state || {}).chats || {};
    Object.keys(oc).forEach(k => { if (!chats[k]) chats[k] = oc[k]; });
  });
  state.chats = chats;
  /* لو جهاز تاني لسه على المفتاح القديم (agentId بس) نرحّله هنا كمان */
  if (typeof migrateChats === 'function') { try { migrateChats(state); } catch (e) {} }
  const seen = new Set();
  const log = [];
  [].concat.apply([], loaded.map(x => (x.o.state || {}).log || []))
    .sort((a, b) => Number(b.t || 0) - Number(a.t || 0))
    .forEach(e => {
      const k = Number(e.t || 0) + '|' + String(e.action || '') + '|' + String(e.detail || '');
      if (seen.has(k)) return;
      seen.add(k); log.push(e);
    });
  state.log = log.slice(0, 200);
  state.updatedAt = Math.max.apply(null, loaded.map(x => Number((x.o.state || {}).updatedAt || 0)));

  const merged = {
    v: 1,
    app: 'MONO',
    updatedAt: Math.max.apply(null, loaded.map(x => Number(x.o.updatedAt || 0))),
    device: base.o.device,
    state: state
  };
  await memBackup(base.o);
  const id = await memWrite(MEM_FILE, merged, base.f.id, true);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  for (const other of loaded.slice(1)) {
    try {
      await memFetch('/drive/v3/files/' + encodeURIComponent(other.f.id), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'mono-memory.merged-' + stamp + '.json' })
      });
    } catch (e) {}
  }
  memSaveState({ files: { memory: id } });
  try { logEvt('مزامنة سحابية', 'كان فيه ' + loaded.length + ' نسخ من ملف الذاكرة — اتوحدوا على الأحدث (' + state.agents.length + ' وكيل، ' + state.tasks.length + ' مهمة)', true); } catch (e) {}
  try { toast('كان فيه نسخ متكررة من ملف الذاكرة — اتوحدوا على أحدث نسخة'); } catch (e) {}
  return true;
}

/* ---------- المزامنة ---------- */
/* النسخة الجديدة (فايربيز) بتقفل مزامنة درايف القديمة تمامًا:
   جهاز عمره ما استخدم المزامنة القديمة كان بيلاقي ربط جوجل فيشغّلها لوحده وينزّل حالة درايف القديمة. */
function memHardOff() {
  try { return typeof window !== 'undefined' && !!window.MONO_DRIVE_OFF; } catch (e) { return false; }
}

async function memSync(opts) {
  if (memHardOff()) return;
  const o = opts || {};
  if (!memOn() && !o.forceOn) return;
  if (memBusy) return;
  memBusy = true;
  try {
    const st = memLoad();
    const pinned = (st.files || {}).memory || null;
    /* 0) لو فيه أكتر من ملف ذاكرة: نوحّدهم على الأحدث قبل أي قراءة أو كتابة */
    let list = await memFindAll();
    if (list.length > 1) {
      await memRepairOnce(list);
      list = await memFindAll();
    }
    /* 1) الحالة (الوكلاء والمهام والإعدادات) */
    let remote = null;
    let remoteId = (pinned && list.some(f => f.id === pinned)) ? pinned : (list.length ? list[0].id : null);
    if (remoteId) {
      try { remote = await memRead(remoteId); }
      catch (e) { if (!e.notFound) throw e; remoteId = null; remote = null; }
    }
    const localAt = Number(S.updatedAt || 0);
    const remoteAt = Number((remote && remote.updatedAt) || 0);
    const localSub = memSubstance(S);
    const remoteSub = (remote && remote.state) ? memSubstance(remote.state) : 0;
    /* أول مزامنة على الجهاز ده (مفيش lastSyncAt محفوظ) = قراءة من السحابة بس، وممنوع أي رفع */
    const firstSync = !st.last;
    let merged = false;

    /* 1) بنقرا السحابة: أول مزامنة دايمًا بتطبّقها، وبعدها لو السحابة أحدث */
    if (remote && remote.state && (firstSync || remoteAt > localAt + 1000)) {
      memApplying = true;
      try {
        S = migrate(Object.assign(fresh(), remote.state));
        S.updatedAt = remoteAt;
        try { const c = Object.assign({}, S); delete c.tab; save.__cmp = JSON.stringify(c); } catch (e) {}
        save();
      } finally { memApplying = false; }
      merged = true;
      try { render(); } catch (e) {}
    }

    /* 2) الرفع: ممنوع تمامًا في أول مزامنة، وبنسخة احتياطية قبل أي كتابة فوق ملف موجود */
    let needPush = !firstSync && !merged && (!remote || (localAt > remoteAt && (localSub > 0 || remoteSub === 0)));
    let memId = remoteId;
    if (needPush) {
      if (remote) { await memBackup(remote); await memPruneBackups(MEM_BACKUP_KEEP); }
      memId = await memWrite(MEM_FILE, memMemoryPayload(), remoteId);
    }

    /* مفيش أي ملف مفاتيح هنا خلاص — المزامنة بتلمس mono-memory.json بس */
    memSaveState({ files: { memory: memId || null } });
    if (memFails > 0) { try { logEvt('مزامنة سحابية', 'رجعت تشتغل بعد ' + memFails + ' محاولة فاشلة', true); } catch (e) {} }
    memFails = 0; memNextTry = 0;
    memRecord(true, { from: merged && remote && remote.device ? String(remote.device.label || '') : memDevice().label, merged: merged });
  } catch (e) {
    const msg = String((e && e.message) || e);
    if (o.quiet) {
      /* فشل المزامنة التلقائية مش لازم يزعج: بنسجّله مرة واحدة ونعيد المحاولة بهدوء */
      memFails++;
      memNextTry = Date.now() + Math.min(60000 * Math.pow(2, memFails - 1), 600000);
      if (memFails === 1) { try { logEvt('مزامنة سحابية', 'فشلت — هحاول تاني بهدوء: ' + msg, false); } catch (e2) {} }
    }
    memRecord(false, { err: msg });
  } finally {
    memBusy = false;
  }
}

/* بيتنادى من save() بعد أي تغيير — كتابة مؤجلة ٤ ثواني */
function memTouched() {
  if (!memOn() || memApplying) return;
  clearTimeout(memTimer);
  memTimer = setTimeout(() => { memSync({ quiet: true }); }, MEM_DEBOUNCE);
}

/* ---------- التشغيل / الإيقاف ---------- */
async function memEnable() {
  if (memHardOff()) { toast('مزامنة درايف القديمة مقفولة في هذه النسخة — استخدم مزامنة فايربيز'); return; }
  memSetDisabled(false);
  try {
    await memToken(false);
  } catch (e) {
    /* محتاج موافقة جوجل على صلاحية المزامنة — بنفتح شاشة الموافقة والمزامنة هتكمل بعد الرجوع */
    memSaveState({ on: true });
    memRecord(false, { err: 'محتاج موافقة جوجل على صلاحية المزامنة' });
    memRenderStatus();
    if (typeof gConnect === 'function') { try { await gConnect(); } catch (e2) {} }
    return;
  }
  memSaveState({ on: true });
  memRecord(true, { from: memDevice().label });
  memRenderStatus();
  if (typeof render === 'function' && S.tab === 'settings') render();
  memAutoStart();
  await memSync({ quiet: true });
}

function memDisable() {
  memSaveState({ on: false });
  memSetDisabled(true);
  clearTimeout(memTimer);
  memTok = null;
  memFails = 0; memNextTry = 0;
  if (memAutoTimer) { clearInterval(memAutoTimer); memAutoTimer = null; }
  if (typeof render === 'function' && S.tab === 'settings') render();
  toast('وقفت المزامنة — البيانات محفوظة على الجهاز');
}

/* ---------- المزامنة التلقائية ---------- */
function memAutoStart() {
  if (memHardOff()) return;
  if (memAutoTimer) return;
  memAutoTimer = setInterval(() => {
    if (document.hidden) return;
    if (!memOn() || memDisabledByUser()) return;
    if (memFails && Date.now() < memNextTry) return;
    memSync({ quiet: true });
  }, MEM_AUTO_EVERY);
}

/* أول ما التطبيق يفتح: لو فيه ربط جوجل بنشغّل المزامنة ونزامن على طول من غير أي زرار */
async function memAutoBoot() {
  if (memHardOff()) return;
  if (memDisabledByUser()) return;
  if (!memOn()) {
    let ready = false;
    try { ready = typeof gLoadState === 'function' && !!gLoadState(); } catch (e) { ready = false; }
    if (!ready) return;
    memSaveState({ on: true });
    memRenderStatus();
    if (typeof render === 'function' && S.tab === 'settings') render();
    toast('المزامنة السحابية اتشغلت تلقائيًا — تقدر تقفلها من الإعدادات');
  }
  memAutoStart();
  memSync({ quiet: true });
}

/* ---------- الكارت ---------- */
function memStatusLine() {
  const st = memLoad();
  if (!st.on) return 'المزامنة مقفولة — البيانات على الجهاز بس.';
  const l = st.last;
  if (!l) return 'المزامنة شغالة — لسه ماحصلش تزامن.';
  if (l.ok) return 'آخر مزامنة: ' + memStamp(l.at) + (l.from ? ' — من ' + l.from : '');
  return 'آخر مزامنة فشلت: ' + memStamp(l.at) + ' — ' + String(l.err || '') + ' (البيانات محفوظة على الجهاز)';
}

function memRenderStatus() {
  const el = document.getElementById('memStatus');
  if (!el) return;
  const st = memLoad();
  const kind = st.on ? (st.last && st.last.ok === false ? 'error' : 'ok') : 'info';
  el.className = 't-status t-status-' + kind;
  el.innerHTML = '<p>' + esc(memStatusLine()) + '</p>';
}

function memoryCard() {
  const st = memLoad();
  const on = !!st.on;
  return `<div class="card g-card">
    <div class="row between"><h3>الذاكرة السحابية</h3><span class="g-dot${on ? ' on' : ''}"></span></div>
    <p class="muted">بيانات MONO (الوكلاء، المشاريع، المهام، السجل، الإعدادات) تتخزن في ملف واحد جوه مساحة التطبيق المخفية في درايف (<b dir="ltr">appDataFolder</b>) — مش في مجلد ظاهر ومش بتزحم درايفك. تفضل موجودة على التليفون واللابتوب، ومتضيعش لو اتمسحت بيانات المتصفح. النسخة المحلية بتفضل زي ما هي دايمًا.</p>
    <div class="row" style="margin-top:10px">
      ${on ? `<button data-mact="memNow">مزامنة الآن</button><button class="danger" data-mact="memOff">إيقاف المزامنة</button>`
           : `<button class="primary" data-mact="memOn">تشغيل المزامنة</button>`}
    </div>
    <div id="memStatus" class="t-status t-status-${on ? (st.last && st.last.ok === false ? 'error' : 'ok') : 'info'}"><p>${esc(memStatusLine())}</p></div>
    <p class="muted" style="margin:8px 0 0">المفاتيح مابقتش تتزامن ولا تتخزن هنا خلاص — كلها أسرار على سيرفر MONO. الملف الوحيد في درايف هو <b dir="ltr">mono-memory.json</b> (بيانات الشغل بس).</p>
    <p class="muted" style="margin:8px 0 0">الصلاحية المطلوبة <b dir="ltr">drive.appdata</b> — مساحة التطبيق لوحده، مش باقي درايف. لو النت قطع أو الجلسة انتهت، التطبيق بيكمل من الجهاز وبيعلم «آخر مزامنة فشلت».</p>
  </div>`;
}

/* ---------- الأحداث ---------- */
document.addEventListener('click', e => {
  const el = e.target.closest('[data-mact]');
  if (!el) return;
  const act = el.dataset.mact;
  if (act === 'memOn') memEnable();
  else if (act === 'memOff') memDisable();
  else if (act === 'memNow') memSync({ quiet: true });
});
/* أول ما التطبيق يفتح: بنقرا الريموت ونقارن — لو مقفولة مابنعملش حاجة */
/* ---------- التشغيل التلقائي ---------- */
/* أول ما التطبيق يفتح */
window.addEventListener('load', () => {
  setTimeout(() => { memAutoBoot(); }, 1200);
  /* تنضيف أي أثر قديم للمفاتيح (مرة واحدة، ومقفول لحد ما مروان يوافق) */
  setTimeout(() => { memPurgeOldKeys().catch(() => {}); }, 2500);
});

/* الرجوع للتاب: مزامنة فورية لو فاتت أكتر من دقيقة */
let memLastVisible = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  if (!memOn() || memDisabledByUser()) return;
  if (Date.now() - memLastVisible < 60000) return;
  memLastVisible = Date.now();
  memSync({ quiet: true });
});

/* قبل ما الصفحة تتقفل: محاولة أخيرة بأقل ضجة (best effort) */
window.addEventListener('pagehide', () => {
  if (!memOn() || memDisabledByUser()) return;
  try { memSync({ quiet: true }); } catch (e) {}
});

/* مزامنة فورية لو المستخدم ضغط زرار المزامنة اليدوي (بيبقى زي ما هو) */
