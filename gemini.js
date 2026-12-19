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
let gmAudioEl = null, gmSeq = 0;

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

function gmStop() {
  gmSeq++;
  if (gmAudioEl) { try { gmAudioEl.pause(); } catch (e) {} gmAudioEl = null; }
}

/* بيقرا النص بالصوت المختار: كل جزء من ttsChunks بيتولّد لوحده وبيتشغّل بالترتيب */
async function gmSay(text, a, onDone) {
  const key = localStorage.getItem(KEY) || '';
  if (!key) { toast('محتاج مفتاح Gemini في الإعدادات الأول'); if (onDone) onDone(); return; }
  const voice = String((a && a.voice) || '').slice(3);
  const my = ++gmSeq;
  const parts = ttsChunks(text);
  if (!parts.length) { if (onDone) onDone(); return; }
  const models = gmAgentModels();

  /* أول جزء بيجرّب الموديلات بالترتيب لحد ما واحد يرجّع صوت، والباقي بيكمّل بنفس الموديل */
  let blob0 = null, model = '', lastErr = '';
  for (let k = 0; k < models.length; k++) {
    if (my !== gmSeq) return;
    try { blob0 = await gmTts(parts[0], key, models[k], voice); model = models[k]; break; }
    catch (e) { lastErr = (e && e.message) || String(e); }
  }
  if (!blob0) {
    toast(/\b429\b/.test(lastErr)
      ? 'حصة Gemini الصوتية على الخطة المجانية خلصت — جرّب تاني بكرة أو فعّل الفاتورة في AI Studio'
      : (lastErr || 'Gemini TTS فشل'));
    if (onDone) onDone();
    return;
  }
  for (let i = 0; i < parts.length; i++) {
    if (my !== gmSeq) return;
    let blob = blob0;
    if (i > 0) {
      try { blob = await gmTts(parts[i], key, model, voice); }
      catch (e) { toast((e && e.message) || 'Gemini TTS فشل'); if (onDone) onDone(); return; }
    }
    if (i === 0 && typeof gmVoiceFellBack !== 'undefined' && gmVoiceFellBack) toast('الصوت ده مش متاح على الموديل — اتقرا بالصوت الافتراضي');
    if (my !== gmSeq) return;
    const url = URL.createObjectURL(blob);
    const au = new Audio(url);
    gmAudioEl = au;
    await new Promise(res => {
      au.onended = res; au.onerror = res;
      try { au.play().catch(res); } catch (e) { res(); }
    });
    try { URL.revokeObjectURL(url); } catch (e) {}
    if (my !== gmSeq) return;
  }
  if (my === gmSeq && onDone) onDone();
}
