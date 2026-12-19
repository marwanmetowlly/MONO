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
async function gmLoadAgentVoices(force) {
  const key = localStorage.getItem(KEY) || '';
  if (!key) return [];
  const cached = gmAgentVoices();
  if (!force && cached && gmVoicesFresh()) return cached;
  try {
    const r = await fetch('https://generativelanguage.googleapis.com/v1beta/voices?language_code=ar-EG&page_size=100', { headers: { 'x-goog-api-key': key } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const d = await r.json();
    const list = ((d && d.voices) || []).map(v => ({
      id: String(v.id || v.name || '').replace(/^voices\//, ''),
      name: v.display_name || v.displayName || v.id || v.name,
      accent: v.accent || '',
      lang: v.language_code || v.languageCode || '',
      gender: v.gender || ''
    })).filter(v => v.id);
    if (list.length) { try { localStorage.setItem(GM_AG_VOICES_STORE, JSON.stringify(list)); localStorage.setItem(GM_AG_VOICES_TS, String(Date.now())); } catch (e) {} }
    return list;
  } catch (e) {
    return [];
  }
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
  try {
    const r = await fetch('https://generativelanguage.googleapis.com/v1beta/voices?type=prebuilt&page_size=1000', { headers: { 'x-goog-api-key': key } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const d = await r.json();
    const map = {};
    ((d && d.voices) || []).forEach(v => {
      const g = gmGenderLabel(v.gender);
      if (!g) return;
      const id = String(v.id || v.name || '').replace(/^voices\//, '');
      if (id) map[id] = g;
      if (v.display_name) map[v.display_name] = g;
    });
    if (Object.keys(map).length) {
      try { localStorage.setItem(GM_PRE_GENDER_STORE, JSON.stringify(map)); localStorage.setItem(GM_PRE_GENDER_TS, String(Date.now())); } catch (e) {}
      return map;
    }
    return gmPreGender();
  } catch (e) {
    return gmPreGender();
  }
}

let gmAudioEl = null;
const gmCache = new Map();   // نص+صوت -> {blob, model} عشان الدوسة التانية متحرقش رصيد
const GM_SILENT = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=';

function gmAudio() {
  if (!gmAudioEl) { try { gmAudioEl = new Audio(); gmAudioEl.preload = 'auto'; } catch (e) { gmAudioEl = null; } }
  return gmAudioEl;
}

/* بتتنفذ جوه دوسة الزرار نفسها: بتفتح عنصر الصوت مرة واحدة
   عشان المتصفح يسمح بالتشغيل بعد ما الصوت يتولّد (وإلا بيحجب التشغيل بصمت) */
function gmUnlock() {
  const a = gmAudio(); if (!a) return;
  try {
    a.src = GM_SILENT;
    const p = a.play();
    if (p && p.catch) p.catch(() => {});
  } catch (e) {}
}

function gmStop() { gmSeq++; if (gmAudioEl) { try { gmAudioEl.pause(); } catch (e) {} } }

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
    const au = gmAudio();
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
