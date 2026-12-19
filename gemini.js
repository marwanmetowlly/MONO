'use strict';
/* ---------- صوت Gemini (Google AI Studio) للوكلاء ----------
   نفس مفتاح Gemini اللي في الإعدادات (بيخدم الوكلاء والصوت)، وبيتبعت من المتصفح
   على generativelanguage.googleapis.com بالهيدر x-goog-api-key — مش بيتخزن في الريبو
   ولا في أي تصدير، وبيتعاد استخدام gmTts اللي في vo.js.
   الأصوات المصرية بتتجاب من مكتبة أصوات جوجل بفلتر ar-EG وبتتكاش على الجهاز. */

const GM_AG_VOICES_STORE = 'mono_gm_ag_voices_v1';
const GM_AG_VOICES_TS = 'mono_gm_ag_voices_t';   // وقت آخر تحديث للقايمة (12 ساعة)
const GM_AG_MODELS_STORE = 'mono_gm_agent_models_v1';
const GM_AG_MODELS_TS = 'mono_gm_agent_models_t';
/* موديلات الصوت بالترتيب اللي بنفضّله — الأحدث والأرخص الأول.
   ملاحظة: موديل المحادثة (زي gemini-3.5-flash-lite) مش موديل صوت ومينفعش هنا. */
const GM_AG_MODELS = ['gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts', 'gemini-3.1-flash-tts-preview', 'gemini-2.5-flash-preview-tts'];
let gmSeq = 0;

function gmAgentVoices() {
  try {
    const l = JSON.parse(localStorage.getItem(GM_AG_VOICES_STORE) || 'null');
    if (Array.isArray(l) && l.length) return l;
  } catch (e) {}
  return null;
}

function gmAgentVoiceName(id) {
  const l = gmAgentVoices() || [];
  const hit = l.find(v => v.id === id);
  if (hit) return hit.name;
  if (typeof GM_VOICES !== 'undefined') {
    const pre = GM_VOICES.find(v => v[0] === id);
    if (pre) return pre[0] + ' — ' + pre[1];
  }
  return id;
}

function gmVoicesFresh() {
  try { return Date.now() - (+localStorage.getItem(GM_AG_VOICES_TS) || 0) < 12 * 3600 * 1000; } catch (e) { return false; }
}

/* بيجيب أصوات المكتبة المصرية من جوجل مرة كل 12 ساعة، وبعدها بيقرا من الكاش */
/* ---------- مكتبة أصوات جوجل المصرية ---------- */
const GM_VOICES_DIAG = 'mono_gm_voices_diag_v1';

function gmVoicesDiag() {
  try { return JSON.parse(localStorage.getItem(GM_VOICES_DIAG) || 'null') || null; } catch (e) { return null; }
}

function gmMapVoice(v) {
  return {
    id: String(v.id || v.name || '').replace(/^voices\//, ''),
    name: v.display_name || v.displayName || v.id || v.name,
    accent: v.accent || '',
    lang: v.language_code || v.languageCode || '',
    gender: v.gender || ''
  };
}

/* بيسأل مكتبة الأصوات بأكتر من طريقة: الهيدر، ثم ?key=، ثم من غير page_size،
   ولو ar-EG رجّع صفر بيوسّع لـ ar وبعدين بيفلتر بنفسه على أي حاجة مصرية.
   وكل محاولة بتتسجل في diag عشان نعرف على جهازه جوجل ردّت بإيه بالظبط. */
async function gmLoadAgentVoices(force) {
  const key = localStorage.getItem(KEY) || '';
  if (!key) return [];
  const cached = gmAgentVoices();
  if (!force && cached && gmVoicesFresh()) return cached;
  const base = 'https://generativelanguage.googleapis.com/v1beta/voices';
  const tries = [
    { label: 'header/ar-EG', url: base + '?language_code=ar-EG&page_size=100', opts: { headers: { 'x-goog-api-key': key } } },
    { label: 'key-param/ar-EG', url: base + '?language_code=ar-EG&page_size=100&key=' + encodeURIComponent(key) },
    { label: 'header/ar-EG/nopage', url: base + '?language_code=ar-EG', opts: { headers: { 'x-goog-api-key': key } } },
    { label: 'header/ar', url: base + '?language_code=ar&page_size=100', opts: { headers: { 'x-goog-api-key': key } } },
    { label: 'header/all', url: base + '?page_size=1000', opts: { headers: { 'x-goog-api-key': key } } }
  ];
  const diag = { at: new Date().toISOString(), tries: [] };
  let list = [];
  for (const t of tries) {
    try {
      const r = await fetch(t.url, t.opts || {});
      const txt = await r.text();
      let d = null; try { d = JSON.parse(txt); } catch (e) {}
      const raw = (d && d.voices) || [];
      let mapped = raw.map(gmMapVoice).filter(v => v.id);
      if (t.label === 'header/ar' || t.label === 'header/all') {
        mapped = mapped.filter(v => /ar/i.test(v.lang || '') || /egypt|مصر/i.test(v.accent || '') || /egypt|مصر/i.test(v.name || ''));
      }
      diag.tries.push({ label: t.label, status: r.status, count: mapped.length, msg: r.ok ? '' : String((d && d.error && d.error.message) || txt).slice(0, 120) });
      if (mapped.length) { list = mapped; break; }
    } catch (e) {
      diag.tries.push({ label: t.label, status: 0, count: 0, msg: (e && e.message ? e.message : String(e)).slice(0, 120) });
    }
  }
  diag.final = list.length;
  try { localStorage.setItem(GM_VOICES_DIAG, JSON.stringify(diag)); } catch (e) {}
  if (list.length) {
    try { localStorage.setItem(GM_AG_VOICES_STORE, JSON.stringify(list)); localStorage.setItem(GM_AG_VOICES_TS, String(Date.now())); } catch (e) {}
  }
  return list;
}

function gmAgentModels() {
  try {
    const l = JSON.parse(localStorage.getItem(GM_AG_MODELS_STORE) || 'null');
    if (Array.isArray(l) && l.length) return l;
  } catch (e) {}
  return GM_AG_MODELS;
}

/* بيسأل جوجل إيه موديلات الصوت المتاحة للمفتاح ده، وبيرتّبها بالأولوية فوق */
async function gmLoadAgentModels(force) {
  const key = localStorage.getItem(KEY) || '';
  if (!key) return gmAgentModels();
  const cached = gmAgentModels();
  let fresh = false;
  try { fresh = Date.now() - (+localStorage.getItem(GM_AG_MODELS_TS) || 0) < 12 * 3600 * 1000; } catch (e) {}
  if (!force && fresh && cached !== GM_AG_MODELS) return cached;
  try {
    const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { headers: { 'x-goog-api-key': key } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const d = await r.json();
    const names = ((d && d.models) || [])
      .filter(m => /tts/i.test(m.name || '') && (m.supportedGenerationMethods || []).indexOf('generateContent') !== -1)
      .map(m => String(m.name || '').replace(/^models\//, ''))
      .filter(Boolean);
    if (!names.length) throw new Error('مفيش موديل صوت للمفتاح ده');
    const ordered = GM_AG_MODELS.filter(x => names.indexOf(x) !== -1)
      .concat(names.filter(x => GM_AG_MODELS.indexOf(x) === -1));
    try { localStorage.setItem(GM_AG_MODELS_STORE, JSON.stringify(ordered)); localStorage.setItem(GM_AG_MODELS_TS, String(Date.now())); } catch (e) {}
    return ordered;
  } catch (e) {
    return cached;
  }
}

/* ---------- جنس الصوت ---------- */
const GM_PRE_GENDER_STORE = 'mono_gm_pre_gender_v1';
const GM_PRE_GENDER_TS = 'mono_gm_pre_gender_t';

function gmGenderLabel(g) {
  const v = String(g || '').toLowerCase();
  if (v === 'male') return 'راجل';
  if (v === 'female') return 'بنت';
  return '';   // محايد أو مش معروف: منكتبش حاجة بدل ما نغلط
}

function gmPreGender() {
  try {
    const m = JSON.parse(localStorage.getItem(GM_PRE_GENDER_STORE) || 'null');
    if (m && typeof m === 'object') return m;
  } catch (e) {}
  return {};
}

/* جنس الأصوات الجاهزة (الـ30) مش في التوثيق — بنجيبه من مكتبة الأصوات نفسها بفلتر prebuilt */
async function gmLoadPrebuiltGenders(force) {
  const key = localStorage.getItem(KEY) || '';
  if (!key) return gmPreGender();
  let fresh = false;
  try { fresh = Date.now() - (+localStorage.getItem(GM_PRE_GENDER_TS) || 0) < 12 * 3600 * 1000; } catch (e) {}
  if (!force && fresh && Object.keys(gmPreGender()).length) return gmPreGender();
  const base = 'https://generativelanguage.googleapis.com/v1beta/voices';
  const grab = async url => {
    try {
      const r = await fetch(url, { headers: { 'x-goog-api-key': key } });
      if (!r.ok) return [];
      const d = await r.json();
      return (d && d.voices) || [];
    } catch (e) { return []; }
  };
  const map = {};
  const put = (v, g) => {
    if (!g) return;
    const id = String(v.id || v.name || '').replace(/^voices\//, '');
    if (id) map[id] = g;
    if (v.display_name) map[v.display_name] = g;
  };
  (await grab(base + '?type=prebuilt&page_size=1000')).forEach(v => put(v, gmGenderLabel(v.gender)));
  /* لو المكتبة مش راجعة بجنس، بنسألها مرتين: رجالة وستات، والفرق بينهم هو الخريطة */
  if (!Object.keys(map).length) {
    (await grab(base + '?type=prebuilt&gender=male&page_size=1000')).forEach(v => put(v, 'ذكر'));
    (await grab(base + '?type=prebuilt&gender=female&page_size=1000')).forEach(v => put(v, 'أنثى'));
  }
  if (Object.keys(map).length) {
    try { localStorage.setItem(GM_PRE_GENDER_STORE, JSON.stringify(map)); localStorage.setItem(GM_PRE_GENDER_TS, String(Date.now())); } catch (e) {}
    return map;
  }
  return gmPreGender();
}

/* عنصر الصوت واحد للتطبيق كله: القسم في الإعدادات بيعمله، ولو مش موجود بنعمله هنا */
function gmEl() {
  let el = document.getElementById('gmAudio');
  if (!el) {
    el = document.createElement('audio');
    el.id = 'gmAudio';
    el.style.display = 'none';
    document.body.appendChild(el);
  }
  return el;
}
function gmStop() { gmSeq++; const el = document.getElementById('gmAudio'); if (el) { try { el.pause(); } catch (e) {} } }

let gmNoted = false;
/* لو جيمناي وقع (حصة/شبكة) الرد بيكمّل بصوت الجهاز بدل ما يقف */
function gmFallbackToDevice(text, a, onDone) {
  if (!gmNoted) { gmNoted = true; toast('Gemini مش متاح دلوقتي — الوكلاء هيقروا بصوت جهازك لحد ما ترجع'); }
  try { return say(text, { voice: '', pitch: (a && a.pitch) || 1 }, onDone); }
  catch (e) { if (onDone) onDone(); }
}

function gmQuotaMsg(e) {
  const d = (e && e.data) || {};
  const raw = JSON.stringify(d).slice(0, 4000);
  const det = (d.error && d.error.details) || [];
  let delay = '';
  det.forEach(x => { if (x && /RetryInfo/.test(String(x['@type'] || '')) && x.retryDelay) delay = String(x.retryDelay); });
  const secs = (delay.match(/(\d+(?:\.\d+)?)/) || [])[1];
  if (/PerDay|per day|daily/i.test(raw)) return 'حصة Gemini الصوتية للمشروع خلصت النهاردة — بترجع بكرة';
  if (secs) return 'جوجل رافضة الطلبات دلوقتي — استنى ' + Math.ceil(+secs) + ' ثانية وجرّب تاني';
  return 'جوجل مشغولة أو الحصة قربت تخلص — استنى شوية وجرّب تاني';
}

function gmPlay(blob) {
  return new Promise(res => {
    const au = gmEl();
    if (!au) return res(false);
    const url = URL.createObjectURL(blob);
    let done = false;
    const fin = ok => { if (done) return; done = true; try { URL.revokeObjectURL(url); } catch (e) {} res(ok); };
    au.onended = () => fin(true);
    au.onerror = () => fin(false);
    try {
      au.src = url;
      const p = au.play();
      if (p && p.catch) p.catch(() => fin(false));
    } catch (e) { fin(false); }
  });
}

async function gmSay(text, a, onDone) {
  const key = localStorage.getItem(KEY) || '';
  if (!key) { toast('محتاج مفتاح Gemini في الإعدادات الأول'); if (onDone) onDone(); return; }
  const voice = String((a && a.voice) || '').slice(3);
  const parts = ttsChunks(text);
  if (!parts.length) { if (onDone) onDone(); return; }
  const my = ++gmSeq;
  const models = gmAgentModels();
  let model = '';

  for (let i = 0; i < parts.length; i++) {
    if (my !== gmSeq) return;
    const ck = voice + '|' + parts[i];
    const hit = gmCache.get(ck);
    let blob = null;
    if (hit) { blob = hit.blob; model = model || hit.model; }
    else {
      const tryList = model ? [model] : models;
      let lastErr = null;
      for (const m of tryList) {
        if (my !== gmSeq) return;
        try { blob = await gmTts(parts[i], key, m, voice); model = m; break; }
        catch (e) {
          lastErr = e;
          if (e && e.status === 429) { gmFallbackToDevice(text, a, onDone); return; }
        }
      }
      if (!blob) { gmFallbackToDevice(text, a, onDone); return; }
      if (gmCache.size > 40) gmCache.clear();
      gmCache.set(ck, { blob, model });
    }
    if (i === 0 && typeof gmVoiceFellBack !== 'undefined' && gmVoiceFellBack) toast('الصوت ده مش متاح على الموديل — اتقرا بالصوت الافتراضي');
    if (my !== gmSeq) return;
    const ok = await gmPlay(blob);
    if (!ok) { toast('المتصفح منع التشغيل — دوس الزرار تاني'); if (onDone) onDone(); return; }
    if (my !== gmSeq) return;
  }
  if (my === gmSeq && onDone) onDone();
}
