'use strict';
/* MONO — مكالمة صوتية مستمرة مع وكيل (نسخة ١٤٤: ١٦ لغة، كلها متجرّبة، ولكل لغة مزوّدها وأصواتها).
   تفتح المكالمة → الوكيل بيسلم بصوته → بيتسمع تلقائيًا → تسكت → يبعت النص → يرد بصوت → يرجع يسمع لوحده.
   مفيش ElevenLabs ولا رصيد: التعرف على الكلام من المتصفح (Web Speech) والصوت من أصوات الجهاز (speechSynthesis). */

const CALL_LANGS = [
  { code: 'ar-EG', cc: 'EG', name: 'مصري', say: 'العربي المصري' },
  { code: 'ar', cc: 'AR', name: 'فصحى', say: 'العربية الفصحى' },
  { code: 'en-US', cc: 'US', name: 'English', say: 'English' },
  { code: 'fr-FR', cc: 'FR', name: 'Français', say: 'français' },
  { code: 'de-DE', cc: 'DE', name: 'Deutsch', say: 'Deutsch' },
  { code: 'es-ES', cc: 'ES', name: 'Español', say: 'español' },
  { code: 'it-IT', cc: 'IT', name: 'Italiano', say: 'italiano' },
  { code: 'tr-TR', cc: 'TR', name: 'Türkçe', say: 'Türkçe' },
  { code: 'ru-RU', cc: 'RU', name: 'Русский', say: 'русский' },
  { code: 'id-ID', cc: 'ID', name: 'إندونيسي', say: 'الإندونيسية' },
  { code: 'ms-MY', cc: 'MY', name: 'ماليزي', say: 'الماليزية' },
  { code: 'ko-KR', cc: 'KR', name: 'كوري', say: 'الكورية' },
  { code: 'ja-JP', cc: 'JP', name: 'ياباني', say: 'اليابانية' },
  { code: 'zh-CN', cc: 'CN', name: 'صيني', say: 'الصينية' },
  { code: 'fa-IR', cc: 'IR', name: 'فارسي', say: 'الفارسية' },
  { code: 'th-TH', cc: 'TH', name: 'تايلندي', say: 'التايلاندية' }
];
const CALL_LANG_KEY = 'mono_call_lang';
const CALL_SILENCE_MS = 850;      // مدة السكوت قبل ما نبعت اللي اتقال
const CALL_AUTO = 'mono_call_auto';
const CALL_TURNS = 10;
const CALL_MIC = '<svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true" focusable="false"><path fill="currentColor" d="M12 14a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v5a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-3.08A7 7 0 0 0 19 11h-2z"/></svg>';
const CALL_MUTE = '<svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true" focusable="false"><path fill="currentColor" d="M3.3 4.7 4.7 3.3l16 16-1.4 1.4-4.1-4.1A7 7 0 0 1 13 17.92V21h-2v-3.08A7 7 0 0 1 5 11h2a5 5 0 0 0 7.6 4.3l-1.5-1.5A3 3 0 0 1 9 11V9.8L3.3 4.7zM15 6v5.2L9.9 6.1A3 3 0 0 1 15 6z"/></svg>';
const CALL_END = '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M12 9c-1.6 0-3.15.25-4.6.72v3.1c0 .39-.23.74-.56.9-.98.49-1.87 1.12-2.66 1.85-.18.18-.43.28-.7.28-.28 0-.53-.11-.71-.29L.29 13.08a.956.956 0 0 1-.29-.7c0-.28.11-.53.29-.71C3.34 8.78 7.46 7 12 7s8.66 1.78 11.71 4.67c.18.18.29.43.29.71 0 .27-.11.52-.29.7l-2.48 2.48a.996.996 0 0 1-1.41 0 11.6 11.6 0 0 0-2.66-1.85.996.996 0 0 1-.56-.9v-3.1C15.15 9.25 13.6 9 12 9z"/></svg>';

/* ---------- الصوت قبل المكالمة (v141) ----------
   كل مزوّد صوت عنصر واحد في CALL_PROVIDERS، والترتيب هو ترتيب التجربة:
   أول مزوّد متاح → اللي بعده → صوت الجهاز في الآخر دايماً.
   أي مزوّد جديد = عنصر واحد هنا وبس (on = متاح؟ / voices = قايمة الأصوات / say = بيرجّع Promise<true|false>). */
const CALL_PROV_KEY = 'mono_call_prov';
const CALL_GENDER_KEY = 'mono_call_gender';
const CALL_VOICE_KEY = 'mono_call_v_';
const CALL_HF_KEY = 'mono_hf_tts';        // override اختياري: {url, voices:[{id,name,gender,meta,def}]}
const CALL_HF_BUDGET = 4000;              // أقصى انتظار لـpiper في المكالمة قبل ما ننزل للمزوّد اللي بعده
const CALL_HF_CHECK = 20000;              // أقصى انتظار لاختبار الحالة (عشان نعرف لو بيصحّي الخدمة)
/* piper على Hugging Face Space عام (nipponjo/tts-arabic-demo) — الأصوات الأربعة، والجنس متقاس من طبقة الصوت */
const CALL_HF_DEFAULT = {
  url: 'https://nipponjo-tts-arabic-demo.hf.space',
  voices: [
    { id: 'spk0', name: 'صوت ١', gender: 'راجل', meta: 'spk0 · piper' },
    { id: 'spk1', name: 'صوت ٢', gender: 'راجل', meta: 'spk1 · piper · أعمق', def: true },
    { id: 'spk2', name: 'صوت ٣', gender: 'بنت', meta: 'spk2 · piper' },
    { id: 'spk3', name: 'صوت ٤', gender: 'بنت', meta: 'spk3 · piper' }
  ]
};
let callHfState = { status: 'idle', ms: 0, at: 0 };
const CALL_SAMPLE = 'أهلاً يا مروان، أنا معاك في المكالمة. قولي هنشتغل على إيه النهارده؟';
const CALL_GENDERS = [['all', 'الكل'], ['male', 'راجل'], ['female', 'بنت']];
/* جنس أصوات Gemini الجاهزة — من صفحة جوجل نفسها، وبيتغلّب عليه اللي بييجي من مكتبة الأصوات */
const GM_F = ['Achernar', 'Aoede', 'Autonoe', 'Callirrhoe', 'Despina', 'Erinome', 'Gacrux', 'Kore', 'Laomedeia', 'Leda', 'Pulcherrima', 'Sulafat', 'Vindemiatrix', 'Zephyr'];
const GM_M = ['Achird', 'Algenib', 'Algieba', 'Alnilam', 'Charon', 'Enceladus', 'Fenrir', 'Iapetus', 'Orus', 'Puck', 'Rasalgethi', 'Sadachbia', 'Sadaltager', 'Schedar', 'Umbriel', 'Zubenelgenubi'];

/* أصوات Edge (Microsoft) عبر الـworker — مجانية وبتشتغل لكل اللغات، ومش بتاكل حصة Gemini */
const EDGE_VOICES = {
  ar: [
    { id: 'ar-EG-SalmaNeural', name: 'سلمى', gender: 'بنت', meta: 'مصري' },
    { id: 'ar-EG-ShakirNeural', name: 'شاكر', gender: 'راجل', meta: 'مصري' },
    { id: 'ar-SA-ZariyahNeural', name: 'زارية', gender: 'بنت', meta: 'سعودي' },
    { id: 'ar-SA-HamedNeural', name: 'حامد', gender: 'راجل', meta: 'سعودي' }
  ],
  en: [
    { id: 'en-US-AriaNeural', name: 'Aria', gender: 'بنت', meta: 'US' },
    { id: 'en-US-GuyNeural', name: 'Guy', gender: 'راجل', meta: 'US' },
    { id: 'en-GB-SoniaNeural', name: 'Sonia', gender: 'بنت', meta: 'UK' },
    { id: 'en-GB-RyanNeural', name: 'Ryan', gender: 'راجل', meta: 'UK' }
  ],
  fr: [
    { id: 'fr-FR-DeniseNeural', name: 'Denise', gender: 'بنت', meta: 'FR' },
    { id: 'fr-FR-HenriNeural', name: 'Henri', gender: 'راجل', meta: 'FR' }
  ],
  de: [
    { id: 'de-DE-KatjaNeural', name: 'Katja', gender: 'بنت', meta: 'DE' },
    { id: 'de-DE-ConradNeural', name: 'Conrad', gender: 'راجل', meta: 'DE' }
  ],
  es: [
    { id: 'es-ES-ElviraNeural', name: 'Elvira', gender: 'بنت', meta: 'ES' },
    { id: 'es-ES-AlvaroNeural', name: 'Alvaro', gender: 'راجل', meta: 'ES' }
  ],
  it: [
    { id: 'it-IT-ElsaNeural', name: 'Elsa', gender: 'بنت', meta: 'IT' },
    { id: 'it-IT-DiegoNeural', name: 'Diego', gender: 'راجل', meta: 'IT' }
  ],
  tr: [
    { id: 'tr-TR-EmelNeural', name: 'Emel', gender: 'بنت', meta: 'TR' },
    { id: 'tr-TR-AhmetNeural', name: 'Ahmet', gender: 'راجل', meta: 'TR' }
  ]
};
function callEdgeVoices() {
  const p = String(callLang() || 'ar').slice(0, 2).toLowerCase();
  const list = EDGE_VOICES[p] || EDGE_VOICES.en;
  return list.map(v => ({ id: v.id, name: v.name, gender: gmLabelGender(v.gender), meta: 'Edge · ' + String(v.meta || '') }));
}
async function callEdgeSay(text, voiceId) {
  if (typeof srvLinked === 'function' && !srvLinked()) return false;
  const parts = (typeof ttsChunks === 'function' ? ttsChunks(text) : [String(text || '')]);
  for (const part of parts) {
    let blob = null;
    try {
      const u = (typeof SRV_BASE !== 'undefined' ? SRV_BASE : 'https://mono-telegram.mono-telegram-bot.workers.dev')
        + '/app/tts/edge?voice=' + encodeURIComponent(voiceId || 'ar-EG-SalmaNeural')
        + '&text=' + encodeURIComponent(String(part || '').slice(0, 900));
      const r = await srvFetch(u, { method: 'GET' });
      if (!r || !r.ok) return false;
      blob = await r.blob();
      if (!blob || !blob.size) return false;
    } catch (e) { return false; }
    const played = await callPlay(blob, 3000 + String(part || '').length * 160);
    if (!played) return false;
  }
  return true;
}

const CALL_PROVIDERS = [
  /* def:true = المرشّح الافتراضي لو متاح. langs = اللغات اللي المزوّد بيشتغل بيها (بادئة كود اللغة).
     الترتيب فوق هو ترتيب الاحتياط، وصوت الجهاز آخر واحد دايماً. */
  { id: 'hf', name: 'piper', def: true, langs: ['ar'], on: () => !!callHfConf(), voices: callHfVoices, say: callHfSay },
  /* Edge: الكود جاهز لكن endpoint مايكروسوفت بيرجّع 403 دلوقتي (اتأكدت ٢٢ ديسمبر) — معطّل لحد ما يتصلح */
  { id: 'edge', name: 'Edge', def: false, on: () => false, voices: callEdgeVoices, say: callEdgeSay },
  { id: 'gemini', name: 'Gemini', def: false, on: () => (typeof srvLinked === 'function' && srvLinked()), voices: callGmVoices, say: callGmSay },
  { id: 'device', name: 'صوت الجهاز', def: true, on: () => true, langOk: l => callDevLangOk(l), voices: callDevVoices, say: callDevSay }
];

function callHfConf() {
  try { const c = JSON.parse(localStorage.getItem(CALL_HF_KEY) || 'null'); if (c && c.url) return c; } catch (e) {}
  return CALL_HF_DEFAULT;
}
function callHfVoices() {
  const c = callHfConf();
  return ((c && c.voices) || []).map(v => ({
    id: String(v.id || v.name || ''), name: String(v.name || v.id || ''),
    gender: gmLabelGender(v.gender), meta: String(v.meta || ''), def: !!v.def
  })).filter(v => v.id);
}
function callHfSpk(voiceId) {
  const m = String(voiceId || '').match(/(\d+)/);
  return m ? Math.max(0, Math.min(3, parseInt(m[1], 10))) : 1;
}
/* نداء الـSpace: POST بيدّي event_id، وبعدها SSE بيرجّع لينك الـwav. onSlow بيتنده عند ٤ ثواني. */
async function callHfAudio(text, voiceId, budgetMs, onSlow) {
  const c = callHfConf();
  if (!c || !c.url) return { ok: false, ms: 0 };
  const base = String(c.url).replace(/\/+$/, '');
  const t0 = Date.now();
  const ctl = new AbortController();
  let slow = false;
  const slowT = setTimeout(() => { slow = true; if (onSlow) onSlow(); }, CALL_HF_BUDGET);
  const hardT = setTimeout(() => { try { ctl.abort(); } catch (e) {} }, budgetMs || CALL_HF_BUDGET);
  try {
    const r = await fetch(base + '/gradio_api/call/synthesize', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: ctl.signal,
      body: JSON.stringify({ data: [String(text || ''), '', 'mixer128', 'vocos44', callHfSpk(voiceId), 'shakkelha', 1.0, 0.005, 1.0, 0.0] })
    });
    if (!r.ok) return { ok: false, ms: Date.now() - t0, slow };
    const j = await r.json().catch(() => null);
    if (!j || !j.event_id) return { ok: false, ms: Date.now() - t0, slow };
    const s = await fetch(base + '/gradio_api/call/synthesize/' + j.event_id, { signal: ctl.signal });
    const txt = await s.text();
    let url = '';
    String(txt).split('\n').forEach(line => {
      if (url) return;
      const i = line.indexOf('data: ');
      if (i === -1) return;
      try { const arr = JSON.parse(line.slice(i + 6)); if (arr && arr[0] && arr[0].url) url = arr[0].url; } catch (e) {}
    });
    if (!url) return { ok: false, ms: Date.now() - t0, slow };
    const a = await fetch(url, { signal: ctl.signal });
    if (!a.ok) return { ok: false, ms: Date.now() - t0, slow };
    const blob = await a.blob();
    return { ok: !!blob.size, ms: Date.now() - t0, blob, slow };
  } catch (e) {
    return { ok: false, ms: Date.now() - t0, slow };
  } finally {
    clearTimeout(slowT); clearTimeout(hardT);
  }
}
/* تشغيل آمن: لو الصوت ما خلّصش (جهاز بلا مخرج/تشغيل متوقف) بنفكّ الحلقة بعد مدة معقولة */
function callPlay(blob, ms) {
  return new Promise(res => {
    let done = false;
    const fin = ok => { if (done) return; done = true; res(ok); };
    try { gmPlay(blob).then(fin).catch(() => fin(false)); } catch (e) { return fin(false); }
    setTimeout(() => fin(true), ms || 20000);
  });
}
async function callHfSay(text, voice) {
  const r = await callHfAudio(text, voice, CALL_HF_BUDGET);
  if (!r.ok || !r.blob) return false;
  callHfState = { status: 'ok', ms: r.ms, at: Date.now() };
  return await callPlay(r.blob, 3000 + String(text || '').length * 160);
}
/* حالة piper: بيتأكد بنداء حقيقي (مش ping وهمي) — ولو عدّى ٤ ثواني بيقول إنه بيصحّي الخدمة */
async function callHfCheck(force) {
  if (!callHfConf()) return false;
  if (!callProvFor(callProvObj('hf'), callLang())) { callHfStatPaint(); return false; }
  const now = Date.now();
  if (!force && callHfState.at && now - callHfState.at < 60000) { callHfStatPaint(); return callHfState.status === 'ok'; }
  callHfState = { status: 'checking', ms: 0, at: now };
  callHfStatPaint();
  const r = await callHfAudio('أهلاً', callVoiceOf(callProvObj('hf')), CALL_HF_CHECK, () => {
    if (callHfState.status !== 'ok') { callHfState = { status: 'wake', ms: 0, at: now }; callHfStatPaint(); }
  });
  callHfState = { status: r.ok ? 'ok' : 'down', ms: r.ms, at: Date.now() };
  callHfStatPaint();
  return r.ok;
}
function callHfStatPaint() {
  const el = document.getElementById('vcHfStat');
  if (!el) return;
  const show = !!callHfConf() && callProvId() === 'hf' && callProvFor(callProvObj('hf'), callLang());
  el.classList.toggle('hidden', !show);
  if (!show) return;
  const st = callHfState;
  const dot = st.status === 'ok' ? 'ok' : (st.status === 'down' ? 'bad' : 'wait');
  const txt = st.status === 'ok' ? ('جاهز · ' + (st.ms / 1000).toFixed(1) + ' ث')
    : st.status === 'down' ? 'مش متاح دلوقتي — هنرجع لـGemini أو صوت الجهاز'
    : st.status === 'wake' ? 'بيحاول يصحّي الخدمة…'
    : st.status === 'checking' ? 'بيتأكد…' : 'لسه ما اتأكدش';
  el.innerHTML = '<span class="vc-dot ' + dot + '"></span><span class="vc-hfstat-t">piper — ' + txt + '</span>' +
    '<button class="vc-hfstat-b" data-cact="hftest">اختبر الصوت</button>';
}
function gmLabelGender(g) {
  const v = String(g || '').toLowerCase();
  if (v === 'male' || v === 'راجل' || v === 'ذكر') return 'راجل';
  if (v === 'female' || v === 'بنت' || v === 'أنثى') return 'بنت';
  return '';
}
function callGmGender(name) {
  const live = (typeof gmPreGender === 'function' ? (gmPreGender() || {}) : {}) || {};
  const hit = gmLabelGender(live[name]);
  if (hit) return hit;
  if (GM_M.indexOf(name) !== -1) return 'راجل';
  if (GM_F.indexOf(name) !== -1) return 'بنت';
  return '';
}
function callGmVoices() {
  const pre = (typeof GM_VOICES !== 'undefined' ? GM_VOICES : []);
  return pre.map(v => ({ id: v[0], name: v[0], gender: callGmGender(v[0]), meta: v[1] }));
}
function callDevLangOk(code) {
  const p = String(code || callLang()).slice(0, 2).toLowerCase();
  return (((typeof loadVoices === 'function' ? loadVoices() : []) || [])).some(v => String(v.lang || '').toLowerCase().indexOf(p) === 0);
}
function callDevVoices() {
  const all = (typeof loadVoices === 'function' ? loadVoices() : []) || [];
  const p = String(callLang()).slice(0, 2).toLowerCase();
  const hits = all.filter(v => String(v.lang || '').toLowerCase().indexOf(p) === 0);
  const use = hits.length ? hits : all;
  const g = n => (/\bfemale\b/i.test(n) ? 'بنت' : (/\bmale\b/i.test(n) ? 'راجل' : ''));
  return use.map(v => ({ id: v.voiceURI, name: v.name, gender: g(v.name), meta: (typeof vLang === 'function' ? vLang(v.lang) : v.lang) || v.lang }));
}
function callLangCode(code) { return String(code || callLang()).toLowerCase(); }
/* مزوّد شغال مع لغة معيّنة؟ (نفس السؤال للغة الحالية أو لأي لغة في الشيت) */
function callProvFor(p, code) {
  if (!p.on()) return false;
  const l = callLangCode(code);
  if (p.langs && !p.langs.some(x => l.indexOf(x) === 0)) return false;
  if (p.langOk && !p.langOk(l)) return false;
  return true;
}
function callProvOn(p) { return callProvFor(p, callLang()); }
function callLangProvs(code) { return CALL_PROVIDERS.filter(p => callProvFor(p, code)).map(p => p.name); }
function callProvId() {
  const live = CALL_PROVIDERS.filter(p => callProvOn(p));
  const saved = localStorage.getItem(CALL_PROV_KEY);
  const hit = live.find(p => p.id === saved);
  if (hit) return hit.id;
  /* الافتراضي = أول مزوّد متاح معلّم def (صوت الجهاز فوري، أو piper لو اللغة عربي) */
  const pref = live.find(p => p.def);
  return (pref || live[0] || CALL_PROVIDERS[CALL_PROVIDERS.length - 1]).id;
}
function callProvObj(id) { return CALL_PROVIDERS.find(p => p.id === (id || callProvId())) || CALL_PROVIDERS[CALL_PROVIDERS.length - 1]; }
function callGender() { const g = localStorage.getItem(CALL_GENDER_KEY); return ['all', 'male', 'female'].indexOf(g) !== -1 ? g : 'all'; }
function callVoicesOf(p) {
  const g = callGender();
  const all = (p.voices() || []);
  if (g === 'all') return all;
  return all.filter(v => v.gender === (g === 'male' ? 'راجل' : 'بنت'));
}
function callVoiceOf(p) {
  p = p || callProvObj();
  const saved = localStorage.getItem(CALL_VOICE_KEY + p.id) || '';
  const all = p.voices() || [];
  if (saved && all.some(v => v.id === saved)) return saved;
  const shown = callVoicesOf(p);
  const pref = shown.find(v => v.def) || all.find(v => v.def);
  return (pref || shown[0] || all[0] || {}).id || '';
}
function callVoiceName(p, id) {
  const v = ((p || callProvObj()).voices() || []).find(x => x.id === (id || callVoiceOf(p)));
  return v ? v.name : '';
}
function callChain() {
  const live = CALL_PROVIDERS.filter(p => callProvOn(p));
  const first = live.find(p => p.id === callProvId()) || live[0];
  /* اللي بعده في الترتيب، وصوت الجهاز في الآخر دايماً — ولو هو نفسه المختار، يبقى لوحده */
  return [first].concat(live.filter(p => p !== first && p.id !== 'device'), live.filter(p => p !== first && p.id === 'device'));
}

/* كل مزوّد بيرجّع Promise<true|false> بعد ما الصوت يخلص (مش أول ما يبدأ) */
function callDevSay(text, voice) {
  return new Promise(res => {
    if (!('speechSynthesis' in window)) return res(false);
    const prev = window.__callVoiceURI;
    window.__callVoiceURI = voice || '';
    let fin = false;
    const done = ok => { if (fin) return; fin = true; window.__callVoiceURI = prev; res(ok); };
    try { say(text, { voice: voice || '' }, () => done(true)); } catch (e) { return done(false); }
    setTimeout(() => done(true), 4000 + String(text || '').length * 170);   // أمان لو onend مش جاي
  });
}
async function callGmSay(text, voice) {
  if (typeof srvLinked === 'function' && !srvLinked()) return false;
  const parts = (typeof ttsChunks === 'function' ? ttsChunks(text) : [String(text || '')]);
  const models = (typeof gmAgentModels === 'function' ? (gmAgentModels() || []) : []);
  for (const part of parts) {
    let blob = null;
    for (const m of models) {
      try { blob = await gmTts(part, '', m, voice); break; }
      catch (e) {
        /* موديل ممكن يرفض لغة (زي التايلندي على flash-lite) أو يكون هو نفسه مستهلك الحصة — بنجرب اللي بعده */
        blob = null;
      }
    }
    if (!blob) return false;
    const played = await callPlay(blob, 3000 + String(part || '').length * 160);
    if (!played) return false;
  }
  return true;
}

/* بيتكلم بالصوت المختار، ولو وقع بينزل للمزوّد اللي بعده لحد صوت الجهاز */
async function callSpeak(text) {
  const chain = callChain();
  for (let i = 0; i < chain.length; i++) {
    const p = chain[i];
    let ok = false;
    try { ok = await p.say(text, callVoiceOf(p)); } catch (e) { ok = false; }
    if (ok) return true;
    if (i < chain.length - 1) callStatus('الصوت مش متاح — بجرّب ' + chain[i + 1].name + '…');
  }
  return false;
}

function callVoiceLabelPaint() {
  const el = document.getElementById('vcVoice');
  if (!el) return;
  const p = callProvObj();
  const n = callVoiceName(p);
  el.textContent = '🔊 ' + (n ? n + ' · ' + p.name : p.name);
}

function callDevHasLang() {
  const p = String(callLang()).slice(0, 2).toLowerCase();
  return (((typeof loadVoices === 'function' ? loadVoices() : []) || [])).some(v => String(v.lang || '').toLowerCase().indexOf(p) === 0);
}
function callSetupNote(p) {
  const all = (p.voices() || []);
  if (p.id === 'edge') return 'Edge مجاني ومش بيستهلك حصة، بس اتصاله بمايكروسوفت بيرجّع 403 حاليًا فمعطّل لحد ما يتصلح.'
  if (p.id === 'gemini') return 'Gemini احتياطي أخير: صوته أحلى (٣٠ صوت) بس بيستهلك حصة يومية صغيرة. لو الحصة خلصت بيرجع لصوت الجهاز لوحده.' + (callLangCode().indexOf('ar') === 0 ? '' : ' بيرد بأي لغة بنفس الأصوات الـ٣٠.');
  if (p.id === 'device') {
    if (!all.length) return 'مفيش أي صوت على الجهاز — نزّل صوت من إعدادات الجهاز، أو اختار مزوّد تاني.';
    if (!callDevHasLang()) return 'الجهاز مش منزّل صوت للغة «' + callLangObj().name + '» — الاستماع شغال، بس النطق هيطلع بصوت افتراضي. نزّل صوت من إعدادات الجهاز أو اختار مزوّد تاني.';
    return 'أصوات جهازك فورية ومجانية، من غير إنترنت ولا حصة.';
  }
  return 'piper على Space عام (مش بتاعنا) — مجاني وبيرد في حوالي ثانية. لو نام أو اتأخر أكتر من ٤ ثواني، بنرجع لـGemini وبعده صوت الجهاز، والمكالمة مبتقفش.';
}

function callSetupPaint() {
  if (!CL) return;
  const cur = callProvId();
  const pEl = document.getElementById('vcProv');
  if (pEl) pEl.innerHTML = CALL_PROVIDERS.map(p => {
    const on = callProvOn(p);
    const cls = 'vc-chip' + (p.id === cur ? ' on' : '') + (on ? '' : ' off');
    return '<button class="' + cls + '" ' + (on ? 'data-cact="vprov" data-id="' + p.id + '"' : 'disabled aria-disabled="true"') + '>' +
      esc(p.name) + (on ? '' : ' · مش متاح') + '</button>';
  }).join('');
  const hint = document.getElementById('vcProvHint');
  if (hint) {
    hint.textContent = callProvFor(callProvObj('hf'), callLang())
      ? '' : 'piper عربي بس — اللغة دي بتشتغل على Gemini أو صوت الجهاز.';
    hint.classList.toggle('hidden', !hint.textContent);
  }
  const gEl = document.getElementById('vcGen');
  if (gEl) gEl.innerHTML = CALL_GENDERS.map(x => '<button class="vc-chip' + (callGender() === x[0] ? ' on' : '') + '" data-cact="vgen" data-g="' + x[0] + '">' + x[1] + '</button>').join('');
  const p = callProvObj(cur);
  const sel = callVoiceOf(p);
  const list = callVoicesOf(p);
  const vEl = document.getElementById('vcVoices');
  if (vEl) {
    vEl.innerHTML = list.length ? list.map(v =>
      '<button class="vc-vrow' + (v.id === sel ? ' on' : '') + '" data-cact="vvoice" data-id="' + esc(v.id) + '">' +
        '<span class="vc-vtxt"><span class="vc-vname">' + esc(v.name) + '</span>' +
        ((v.gender || v.meta) ? '<span class="vc-vmeta">' + esc([v.gender, v.meta].filter(Boolean).join(' · ')) + '</span>' : '') +
        '</span><span class="vc-vchk" aria-hidden="true">✓</span></button>').join('')
      : '<div class="vc-vempty">مفيش أصوات بجنس «' + (callGender() === 'male' ? 'راجل' : 'بنت') + '» على ' + esc(p.name) + '. جرّب «الكل».</div>';
  }
  const note = document.getElementById('vcSetupNote');
  if (note) note.textContent = callSetupNote(p);
  const lEl = document.getElementById('vcSetupLang');
  if (lEl) lEl.textContent = callLangObj().name;
  callHfStatPaint();
  callVoiceLabelPaint();
}

async function callSampleVoice() {
  if (!CL) return;
  const p = callProvObj();
  const v = callVoiceOf(p);
  const btn = document.querySelector('[data-cact="vsample"]');
  const note = document.getElementById('vcSetupNote');
  if (btn) { btn.disabled = true; btn.textContent = '⏳ بجهّز النموذج…'; }
  if (note) note.textContent = p.id === 'device' ? 'بسمّعك صوت الجهاز…' : 'بجهّز النموذج من ' + p.name + '…';
  let ok = false;
  try { ok = await p.say(CALL_SAMPLE, v); } catch (e) { ok = false; }
  if (btn) { btn.disabled = false; btn.textContent = '🔊 اسمع نموذج'; }
  if (note) note.textContent = ok
    ? 'ده ' + (callVoiceName(p, v) || p.name) + ' — عايزه؟ اضغط «ابدأ المكالمة».'
    : p.name + ' مش متاح دلوقتي — جرّب تاني، أو اختار مزوّد تاني أو صوت الجهاز.';
  setTimeout(() => { if (CL) callSetupPaint(); }, 4000);
}

function callStartCall() {
  if (!CL) return;
  const st = document.getElementById('vcSetup');
  if (st) st.classList.add('hidden');
  callVoiceLabelPaint();
  const a = agent(CL.agentId);
  const greet = (typeof greetOf === 'function') ? greetOf(a) : '';
  const startListening = () => {
    if (!CL || CL.muted) return;
    if (!callSupported()) { callShowType(true); callSetState('muted', 'المتصفح ده مش بيحوّل الكلام لنص — اكتب رسالتك تحت والوكيل هيرد بصوته.'); return; }
    callStart();
  };
  if (greet) {
    callSetState('speaking', 'بيسلم عليك…');
    setTimeout(() => {
      if (!CL) return;
      callSpeak(greet).then(() => { if (CL) setTimeout(startListening, 250); });
    }, 320);
  } else {
    setTimeout(startListening, 250);
  }
}

let CL = null;   // { agentId, msgs, state, rec, final, interim, err, empties, muted, started }

function callSupported() { return !!(window.SpeechRecognition || window.webkitSpeechRecognition); }
function callLang() {
  const saved = localStorage.getItem(CALL_LANG_KEY);
  return CALL_LANGS.some(l => l.code === saved) ? saved : CALL_LANGS[0].code;
}
function callLangObj(code) { return CALL_LANGS.find(l => l.code === (code || callLang())) || CALL_LANGS[0]; }
function callLangSet(code) {
  if (!CALL_LANGS.some(l => l.code === code)) return;
  localStorage.setItem(CALL_LANG_KEY, code);
  window.__callLang = code;
  callLangPaint();
  if (!CL) return;
  if (document.getElementById('vcSetup') && !document.getElementById('vcSetup').classList.contains('hidden')) {
    callSetupPaint();
    if (callProvObj().id === 'hf' && !callProvFor(callProvObj('hf'), code)) callHfStatPaint();
  }
  const l = callLangObj(code);
  const has = callVoiceFor(code);
  callSetState(CL.muted ? 'muted' : 'listening', 'لغة المكالمة: ' + l.name + (has ? '' : ' — الجهاز مش منزّل صوت للغة دي، هيتكلم بصوت افتراضي'));
  if (CL.state === 'listening' && !CL.muted) { callHalt(false); callStart(); }
}
function callVoiceFor(code) {
  const list = (typeof loadVoices === 'function' ? loadVoices() : []) || [];
  const p = String(code || '').slice(0, 2).toLowerCase();
  const hits = list.filter(v => String(v.lang || '').toLowerCase().indexOf(p) === 0);
  return hits.find(v => v.localService) || hits[0] || null;
}
function callAuto() { const v = localStorage.getItem(CALL_AUTO); return v === null ? true : v === '1'; }

function callEl() {
  let el = document.getElementById('call');
  if (!el) { el = document.createElement('div'); el.id = 'call'; el.className = 'call hidden'; document.body.appendChild(el); }
  return el;
}

function callHTML(a) {
  return `<div class="vc-setup" id="vcSetup">
    <div class="vc-setup-head">
      <b>إعداد المكالمة</b>
      <button class="vc-x" data-cact="close" aria-label="اقفل">✕</button>
    </div>
    <button class="vc-setup-lang" data-cact="lang"><span id="vcSetupLang">مصري</span><span class="vc-setup-lang-l">اللغة</span></button>
    <div class="vc-sec"><span class="vc-lab">الصوت</span><div class="vc-chips" id="vcProv"></div>
      <p class="vc-hint hidden" id="vcProvHint"></p></div>
    <div class="vc-hfstat hidden" id="vcHfStat"></div>
    <div class="vc-sec"><span class="vc-lab">الجنس</span><div class="vc-chips" id="vcGen"></div></div>
    <div class="vc-vlist" id="vcVoices"></div>
    <p class="vc-note" id="vcSetupNote"></p>
    <div class="vc-setup-actions">
      <button class="vc-sample" data-cact="vsample">🔊 اسمع نموذج</button>
      <button class="primary vc-go" data-cact="vstart">ابدأ المكالمة</button>
    </div>
  </div>

  <div class="vc-top">
    <div class="vc-who">
      ${avHTML(Object.assign({}, a, { col: "#0F766E" }), 34)}
      <div class="vc-who-txt">
        <b>${esc(a.name)}</b>
        <span id="vcVoice">🔊 ${esc(voiceLabel(a))}</span>
      </div>
    </div>
    <button class="vc-badge" id="vcBadge" data-cact="lang" aria-label="لغة المكالمة"><svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true" focusable="false"><path fill="currentColor" d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm6.93 6h-2.95a15.7 15.7 0 0 0-1.38-3.56A8.03 8.03 0 0 1 18.93 8zM12 4.04c.83 1.2 1.48 2.53 1.91 3.96h-3.82c.43-1.43 1.08-2.76 1.91-3.96zM4.26 14a7.82 7.82 0 0 1 0-4h3.38a16.5 16.5 0 0 0 0 4H4.26zm.82 2h2.95c.32 1.25.78 2.45 1.38 3.56A7.99 7.99 0 0 1 5.08 16zm2.95-8H5.08a7.99 7.99 0 0 1 4.33-3.56A15.7 15.7 0 0 0 8.03 8zM12 19.96c-.83-1.2-1.48-2.53-1.91-3.96h3.82c-.43 1.43-1.08 2.76-1.91 3.96zM14.34 14H9.66a14.7 14.7 0 0 1 0-4h4.68a14.7 14.7 0 0 1 0 4zm.25 5.56c.6-1.11 1.06-2.31 1.38-3.56h2.95a8.03 8.03 0 0 1-4.33 3.56zM16.36 14a16.5 16.5 0 0 0 0-4h3.38a7.82 7.82 0 0 1 0 4h-3.38z"/></svg><span id="vcLangName">مصري</span></button>
  </div>

  <div class="vc-stage">
    <div class="vc-av" id="vcAv">${avHTML(Object.assign({}, a, { col: "#0F766E" }), 116)}</div>
    <div class="vc-name">${esc(a.name)}</div>
    <div class="vc-pill" id="vcPill"><i></i><span id="callStatus">بنجهّز المايك…</span></div>
  </div>

  <div class="vc-body" id="callBody"></div>

  <div class="vc-live hidden" id="callLive"></div>

  <div class="vc-type hidden" id="callType">
    <div class="row" style="gap:8px;flex-wrap:nowrap">
      <input id="callInput" placeholder="اكتب رسالتك…" autocomplete="off" enterkeyhint="send">
      <button class="primary" data-cact="send">إرسال</button>
    </div>
  </div>

  <div class="vc-sheet hidden" id="vcSheet">
    <div class="vc-sheet-box">
      <div class="vc-sheet-head">
        <b>لغة المكالمة</b>
        <button class="vc-x" data-cact="langclose" aria-label="اقفل">✕</button>
      </div>
      <div class="vc-langs" id="vcLangs"></div>
      <p class="muted vc-note" id="vcLangNote"></p>
    </div>
  </div>

  <div class="vc-bar">
    <button class="vc-btn vc-mute" id="callMic" data-cact="mic" aria-label="كتم المايك">${CALL_MIC}</button>
    <button class="vc-end" data-cact="close">${CALL_END}<span>إنهاء المكالمة</span></button>
    <button class="vc-btn vc-type-b" data-cact="type" aria-label="اكتب بدل الكلام">⌨</button>
  </div>`;
}

/* ---------- فتح/قفل ---------- */
function callOpen(agentId) {
  const a = agent(agentId);
  if (!a) return toast('اختار وكيل الأول');
  speakStop();
  CL = { agentId: a.id, msgs: [], state: 'prep', rec: null, final: '', interim: '', err: '', empties: 0, muted: false, started: Date.now() };
  const el = callEl();
  el.innerHTML = callHTML(a);
  el.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  window.__callLang = callLang();
  callLangPaint();
  callSetState('prep', 'اختار الصوت وابدأ المكالمة');
  callSetupPaint();
  callHfCheck(false);
  if (!loadVoices().length) setTimeout(() => { loadVoices(); if (CL) callSetupPaint(); }, 400);
  /* جنس أصوات Gemini بيتجاب من مكتبة جوجل — لو رجع، بنعيد رسم القايمة */
  if (typeof gmLoadPrebuiltGenders === 'function') gmLoadPrebuiltGenders().then(() => { if (CL) callSetupPaint(); }).catch(() => {});
}

function callClose() {
  speakStop();
  if (CL && CL.rec) { try { CL.rec.onend = null; CL.rec.onerror = null; CL.rec.abort(); } catch (e) {} }
  if (CL && typeof chatPush === 'function' && (CL.msgs.length || Date.now() - (CL.started || Date.now()) > 4000)) {
    chatPush(CL.agentId, { who: 'call', dur: fmtDur(Date.now() - (CL.started || Date.now())) });
  }
  CL = null;
  window.__callLang = '';
  const el = document.getElementById('call');
  if (el) { el.classList.add('hidden'); el.innerHTML = ''; }
  document.body.style.overflow = '';
}

/* ---------- لغة المكالمة ---------- */
function callLangPaint() {
  const cur = callLang();
  const l = callLangObj(cur);
  const nameEl = document.getElementById('vcLangName');
  if (nameEl) nameEl.textContent = l.name;
  const box = document.getElementById('vcLangs');
  if (box) {
    box.innerHTML = CALL_LANGS.map(x => {
      const on = x.code === cur;
      const provs = callLangProvs(x.code);
      const ok = provs.length > 0;
      return '<button class="vc-lang' + (on ? ' on' : '') + (ok ? '' : ' off') + '" ' +
        (ok ? 'data-cact="langset" data-code="' + x.code + '"' : 'disabled aria-disabled="true"') + '>' +
        '<span class="vc-lang-cc">' + x.cc + '</span>' +
        '<span class="vc-lang-name">' + esc(x.name) + '</span>' +
        '<span class="vc-lang-code">' + esc(provs.length ? provs.join(' · ') : 'مش متاح') + '</span>' +
        (on ? '<span class="vc-lang-on">✓</span>' : '') + '</button>';
    }).join('');
  }
  const note = document.getElementById('vcLangNote');
  if (note) {
    const has = !!callVoiceFor(cur);
    note.textContent = has
      ? 'اللغة بتتحكم في الاستماع والنطق مع بعض. الاختيار بيتحفظ للمكالمة اللي بعدها.'
      : 'الجهاز مش منزّل صوت للغة دي — الاستماع شغال عادي، بس الرد هيتقرا بصوت افتراضي. نزّل صوت اللغة من إعدادات الجهاز لو عايزه يبان طبيعي.';
  }
}

/* ---------- الحالة ---------- */
function callStatus(msg) { const el = document.getElementById('callStatus'); if (el) el.textContent = msg || ''; }

function callSetState(state, msg) {
  if (!CL) return;
  CL.state = state;
  const pill = document.getElementById('vcPill');
  if (pill) pill.className = 'vc-pill ' + (state === 'prep' ? 'wait' : state);
  const av = document.getElementById('vcAv');
  if (av) av.className = 'vc-av ' + (state === 'prep' ? 'wait' : state);
  const mic = document.getElementById('callMic');
  if (mic) {
    const muted = state === 'muted';
    mic.className = 'vc-btn vc-mute' + (muted ? ' off' : state === 'listening' ? ' on' : state === 'thinking' ? ' think' : state === 'speaking' ? ' interrupt' : '');
    mic.innerHTML = muted ? CALL_MUTE : CALL_MIC;
    mic.setAttribute('aria-label', muted ? 'شغّل المايك' : 'كتم المايك');
  }
  const line = {
    prep: 'بنجهّز المايك…',
    listening: 'بيسمعك… اتكلم عادي',
    thinking: 'بيفكر…',
    speaking: 'بيتكلم… دوس على المايك لو عايز تقاطعه',
    muted: 'المايك مكتوم'
  }[state];
  callStatus(msg || line || '');
}

function callLive(text, interim) {
  const el = document.getElementById('callLive');
  if (!el) return;
  if (!text) { el.classList.add('hidden'); el.textContent = ''; return; }
  el.classList.remove('hidden');
  el.innerHTML = '<span class="muted">' + (interim ? 'بسمع: ' : 'كتبت: ') + '</span>' + esc(text);
}

function callBubble(who, text) {
  const body = document.getElementById('callBody'); if (!body) return;
  const d = document.createElement('div');
  d.className = 'bub ' + (who === 'me' ? 'me' : who === 'ag' ? 'ag' : 'bad');
  d.innerHTML = who === 'ag' ? replyToHTML(text) : esc(text).replace(/\n/g, '<br>');
  body.appendChild(d);
  body.scrollTop = body.scrollHeight;
}

function callShowType(show) {
  const box = document.getElementById('callType'); if (!box) return;
  box.classList.toggle('hidden', !show);
  if (show) setTimeout(() => { const i = document.getElementById('callInput'); if (i) i.focus(); }, 120);
}

/* ---------- الاستماع ---------- */
function callStart() {
  if (!CL) return;
  if (CL.muted) return;
  if (!callSupported()) { callShowType(true); callSetState('muted', 'اكتب رسالتك هنا — المتصفح ده مش بيحوّل الكلام لنص.'); return; }
  speakStop();
  let rec = null;
  try { rec = callRec(); } catch (e) { rec = null; }
  if (!rec) { callShowType(true); callSetState('muted', 'مش قادر أشغّل المايك — اكتب رسالتك.'); return; }
  CL.final = ''; CL.interim = ''; CL.err = '';
  clearTimeout(CL.silence);
  rec.lang = callLang();
  rec.continuous = false;          // المتصفح بيوقف لوحده لما تسكت
  rec.interimResults = true;
  rec.maxAlternatives = 1;
  rec.onresult = ev => {
    if (!CL) return;
    let interim = '';
    for (let i = ev.resultIndex; i < ev.results.length; i++) {
      const r = ev.results[i];
      const txt = r[0] ? r[0].transcript : '';
      if (r.isFinal) CL.final = (CL.final ? CL.final + ' ' : '') + txt.trim();
      else interim += txt;
    }
    CL.interim = interim;
    callLive((CL.final + ' ' + interim).trim(), !CL.final);
    /* مدة سكوت قصيرة: أول ما يسكت CALL_SILENCE_MS نبعت على طول */
    if ((CL.final || CL.interim).trim()) {
      clearTimeout(CL.silence);
      CL.silence = setTimeout(() => {
        if (!CL || !CL.rec) return;
        if ((CL.final || CL.interim || '').trim()) callHalt(true);
      }, CALL_SILENCE_MS);
    }
  };
  rec.onerror = ev => { CL.err = (ev && ev.error) || 'error'; };
  rec.onend = () => {
    if (!CL) return;
    CL.rec = null;
    clearTimeout(CL.silence);
    const txt = (CL.final || CL.interim || '').trim();
    if (txt) { callLive('', false); callSend(txt); return; }
    const msg = {
      'not-allowed': 'لازم تسمح للمتصفح بالميكروفون من إعدادات الموقع، وبعدها جرّب تاني.',
      'service-not-allowed': 'خدمة الكلام مقفولة للموقع ده. افتح الصفحة في Chrome أو اكتب رسالتك.',
      'no-speech': 'مسمعتش حاجة — قرّب من المايك، والمكالمة لسه شغالة.',
      'network': 'تحويل الكلام محتاج إنترنت وخدمة كلام على تليفونك. اتأكد من الاتصال، أو اكتب رسالتك.',
      'audio-capture': 'مفيش ميكروفون متاح للصفحة.'
    }[CL.err];
    if (['not-allowed', 'service-not-allowed', 'network', 'audio-capture'].indexOf(CL.err) !== -1) callShowType(true);
    CL.empties++;
    /* مفيش صوت: بيفضل سامع لوحده (مكالمة) لحد ٣ مرات، وبعدها يقف ويقول السبب */
    if (CL.empties >= 3) { callSetState('muted', msg || 'مفيش صوت واضح — دوس على المايك تاني.'); return; }
    callSetState('listening', msg || 'مسمعتش حاجة — لسه بسمعك.');
    if (CL.err !== 'not-allowed' && CL.err !== 'service-not-allowed' && CL.err !== 'audio-capture') {
      setTimeout(() => { if (CL && CL.state === 'listening' && !CL.muted) callStart(); }, 900);
    }
  };
  CL.rec = rec;
  try { rec.start(); callSetState('listening'); }
  catch (e) { CL.rec = null; callSetState('listening', 'مش قادر أشغّل المايك — جرّب تاني.'); }
}

function callRec() {
  const R = window.SpeechRecognition || window.webkitSpeechRecognition;
  return R ? new R() : null;
}

/* وقف الاستماع، وابعت اللي اتسمع */
function callHalt(send) {
  if (!CL || !CL.rec) return;
  if (!send) { CL.final = ''; CL.interim = ''; }
  else if (!CL.final && CL.interim) CL.final = CL.interim;
  try { CL.rec.stop(); } catch (e) {}
}

function callMicTap() {
  if (!CL) return;
  /* بيتكلم؟ المايك بيقاطعه ويسمعك */
  if (CL.state === 'speaking') { speakStop(); CL.muted = false; callStart(); return; }
  if (CL.state === 'listening') { CL.muted = true; callHalt(false); callLive('', false); callSetState('muted', 'المايك مكتوم — دوس تاني عشان يرجع يسمعك.'); return; }
  if (CL.state === 'thinking') return toast('استنى رد الوكيل');
  CL.muted = false;
  callStart();
}

/* ---------- الإرسال والرد ---------- */
function callSystem(a) {
  const p = proj();
  const lang = callLangObj(callLang());
  return (a.instructions || '') + '\n\nإنت دلوقتي في مكالمة صوتية مباشرة مع المستخدم. قواعد المكالمة:\n' +
    '- ردودك بتتقرا بصوت عالي، فخلّيها قصيرة وطبيعية: جملة أو جملتين، وبحد أقصى سطرين.\n' +
    '- مفيش ماركداون ولا عناوين ولا جداول ولا رموز — كلام عادي بس.\n' +
    '- لغة المكالمة المختارة: ' + lang.say + ' (' + lang.code + '). رد بنفس اللغة دي دايماً، حتى لو المستخدم كتب أو اتكلم بلغة تانية؛ ولو عربي اتكلم مصري بنبرة هادية.\n' +
    '- لو الطلب محتاج تفاصيل طويلة أو مخرج مكتوب، قول إنك تجهزه كمهمة في MONO بدل ما تقرا كل حاجة في المكالمة.\n' +
    '- لو ناقصك حاجة، اسأل سؤال واحد بس في المرة.\n\n' +
    'المشروع "' + p.name + '":\n' + (p.brief || '(مفيش brief)');
}

function callUserText() {
  const m = CL.msgs.slice(-CALL_TURNS);
  const last = m[m.length - 1];
  if (m.length === 1) return last.text;
  return 'المكالمة لحد دلوقتي:\n' + m.slice(0, -1).map(x => (x.who === 'me' ? 'أنا: ' : 'إنت: ') + x.text).join('\n') +
    '\n\nأنا دلوقتي: ' + last.text;
}

async function callSend(text) {
  if (!CL) return;
  text = String(text || '').trim();
  if (!text) return;
  const a = agent(CL.agentId);
  if (!a) { callClose(); return toast('الوكيل ده مش موجود'); }
  CL.empties = 0;
  CL.msgs.push({ who: 'me', text });
  callBubble('me', text);
  if (typeof chatPush === 'function') chatPush(CL.agentId, { who: 'me', text });
  callSetState('thinking');
  const sys = callSystem(a), user = callUserText();
  let raw = '';
  try {
    raw = (await callLLM(sys, user) || '').trim();
    if (!raw) throw new Error('رد فاضي');
  } catch (e) {
    if (!CL) return;
    CL.msgs.pop();
    callBubble('bad', e.message || 'حصل خطأ');
    callSetState('listening', 'مردش عليك — لسه بسمعك، جرّب تاني');
    setTimeout(() => { if (CL && CL.state === 'listening' && !CL.muted) callStart(); }, 1200);
    return;
  }
  if (!CL) return;
  CL.msgs.push({ who: 'ag', text: raw });
  callBubble('ag', raw);
  if (typeof chatPush === 'function') chatPush(CL.agentId, { who: 'ag', text: raw });
  callSetState('speaking');
  const spoken = (typeof deckPlain === 'function' ? deckPlain(raw) : raw).trim() || raw;
  const after = () => {
    if (!CL) return;
    callSetState('listening', 'بيسمعك… اتكلم عادي');
    if (callAuto() && !CL.muted && callSupported()) setTimeout(() => { if (CL && CL.state === 'listening' && !CL.muted) callStart(); }, 220);
  };
  callSpeak(spoken).then(ok => {
    if (!ok) toast('مفيش صوت متاح دلوقتي — الرد مكتوب قدامك');
    after();
  });
}

/* ---------- الكلام المتواصل (تجهيز/إيقاف) ---------- */
function callAutoSet(on) {
  localStorage.setItem(CALL_AUTO, on ? '1' : '0');
  if (on && CL && !CL.muted) callStart();
  if (!on && CL && CL.state === 'listening') { CL.muted = true; callHalt(false); callSetState('muted'); }
}

/* ---------- حفظ المكالمة كمهمة ---------- */
function callSave() {
  if (!CL || !CL.msgs.length) return toast('مفيش كلام يتحفظ');
  const a = agent(CL.agentId);
  const md = CL.msgs.map(m => (m.who === 'me' ? '**أنا:** ' : '**' + (a ? a.name : 'الوكيل') + ':** ') + m.text).join('\n\n');
  const title = 'مكالمة صوتية مع ' + (a ? a.name : 'وكيل') + ' — ' + new Date().toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' });
  S.tasks.push({
    id: uid(), pid: proj().id, title, details: 'نص المكالمة الصوتية.', agentId: CL.agentId,
    status: 'done', output: md, error: '', needsApproval: false, target: '', when: '', att: null, ranAt: Date.now()
  });
  logEvt('حفظ مكالمة صوتية', title, true, a ? a.name : '');
  save(); render();
  toast('اتحفظت في المهام — تقدر تصدّرها PDF أو Word');
}

/* ---------- الأحداث ---------- */
document.addEventListener('click', e => {
  const el = e.target.closest('[data-cact]');
  if (!el) return;
  if (!CL && el.dataset.cact !== 'close') return;
  const act = el.dataset.cact;
  if (act === 'mic') return callMicTap();
  if (act === 'close') return callClose();
  if (act === 'type') { const box = document.getElementById('callType'); callShowType(box.classList.contains('hidden')); return; }
  if (act === 'lang') { const sh = document.getElementById('vcSheet'); if (sh) { callLangPaint(); sh.classList.remove('hidden'); } return; }
  if (act === 'langclose') { const sh = document.getElementById('vcSheet'); if (sh) sh.classList.add('hidden'); return; }
  if (act === 'langset') { callLangSet(el.dataset.code); const sh = document.getElementById('vcSheet'); if (sh) sh.classList.add('hidden'); return; }
  if (act === 'vprov') { localStorage.setItem(CALL_PROV_KEY, el.dataset.id); callSetupPaint(); return; }
  if (act === 'vgen') { localStorage.setItem(CALL_GENDER_KEY, el.dataset.g); callSetupPaint(); return; }
  if (act === 'vvoice') { localStorage.setItem(CALL_VOICE_KEY + callProvId(), el.dataset.id); callSetupPaint(); return; }
  if (act === 'hftest') return callHfCheck(true);
  if (act === 'vsample') return callSampleVoice();
  if (act === 'vstart') return callStartCall();
  if (act === 'save') return callSave();
  if (act === 'send') {
    const i = document.getElementById('callInput');
    const v = (i && i.value || '').trim();
    if (!v) return;
    i.value = '';
    callSend(v);
    return;
  }
});

document.addEventListener('keydown', e => {
  if (e.key !== 'Enter' || e.target.id !== 'callInput') return;
  e.preventDefault();
  const v = (e.target.value || '').trim();
  if (!v) return;
  e.target.value = '';
  callSend(v);
});
