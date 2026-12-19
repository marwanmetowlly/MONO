'use strict';
/* ---------- صوت Gemini (Google AI Studio) للوكلاء ----------
   نفس مفتاح Gemini اللي في الإعدادات (بيخدم الوكلاء والصوت)، وبيتبعت من المتصفح
   على generativelanguage.googleapis.com بالهيدر x-goog-api-key — مش بيتخزن في الريبو
   ولا في أي تصدير، وبيتعاد استخدام gmTts اللي في vo.js.
   الأصوات المصرية بتتجاب من مكتبة أصوات جوجل بفلتر ar-EG وبتتكاش على الجهاز. */

const GM_AG_VOICES_STORE = 'mono_gm_ag_voices_v1';
const GM_AG_VOICES_TS = 'mono_gm_ag_voices_t';   // وقت آخر تحديث للقايمة (12 ساعة)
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
      gender: v.gender || ''
    })).filter(v => v.id);
    if (list.length) { try { localStorage.setItem(GM_AG_VOICES_STORE, JSON.stringify(list)); localStorage.setItem(GM_AG_VOICES_TS, String(Date.now())); } catch (e) {} }
    return list;
  } catch (e) {
    return [];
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
  const model = (typeof gmModel === 'function') ? gmModel() : 'gemini-2.5-flash-preview-tts';
  const my = ++gmSeq;
  const parts = ttsChunks(text);
  for (let i = 0; i < parts.length; i++) {
    if (my !== gmSeq) return;
    let blob;
    try { blob = await gmTts(parts[i], key, model, voice); }
    catch (e) { toast(e.message || 'Gemini TTS فشل'); if (onDone) onDone(); return; }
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
