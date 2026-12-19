'use strict';
/* MONO — التعليق الصوتي (صندوق توليد الصوت من نص).
   مصدرين: ElevenLabs (الكارت بتاعه في eleven.js) أو Google AI Studio (Gemini TTS هنا).
   ملاحظة مهمة: صوت الوكلاء في الردود مش من هنا — ده أصوات جهازك المجانية في app.js. */

const VO_SRC = 'mono_vo_src';
const GM_VOICE_STORE = 'mono_gm_tts_voice';
const GM_MODEL_STORE = 'mono_gm_tts_model';
const GM_MODELS_STORE = 'mono_gm_tts_models';

/* أصوات Gemini التلقائية (أسماء جوجل الرسمية) — كلها متعددة اللغات */
const GM_VOICES = [
  ['Zephyr', 'حيوي'], ['Puck', 'شبابي'], ['Charon', 'عميق'], ['Kore', 'واثق'],
  ['Fenrir', 'قوي'], ['Leda', 'هادي'], ['Orus', 'حازم'], ['Aoede', 'خفيف'],
  ['Callirrhoe', 'مرتاح'], ['Autonoe', 'مشرق'], ['Enceladus', 'منخفض'], ['Iapetus', 'واضح'],
  ['Umbriel', 'ساكن'], ['Algieba', 'سلس'], ['Despina', 'ناعم'], ['Erinome', 'صريح'],
  ['Algenib', 'أجش'], ['Rasalgethi', 'غني'], ['Laomedeia', 'مبتهج'], ['Achernar', 'لطيف'],
  ['Alnilam', 'ثابت'], ['Schedar', 'متوازن'], ['Gacrux', 'ناضج'], ['Pulcherrima', 'رشيق'],
  ['Achird', 'ودود'], ['Zubenelgenubi', 'خفيف'], ['Vindemiatrix', 'رقيق'], ['Sadachbia', 'نشيط'],
  ['Sadaltager', 'متين'], ['Sulafat', 'دافي']
];
const GM_FALLBACK_MODELS = ['gemini-2.5-flash-preview-tts', 'gemini-2.5-pro-preview-tts'];

let gmLast = null;
let gmVoiceFellBack = false;   // اتحاول بصوت معيّن ورفضه الموديل؟   // آخر ملف صوت اتولّد (للتزيل)

function voSrc() { return localStorage.getItem(VO_SRC) === 'gm' ? 'gm' : 'el'; }
function gmKey() { return localStorage.getItem(KEY) || ''; }
function gmVoice() {
  const v = localStorage.getItem(GM_VOICE_STORE);
  return GM_VOICES.some(x => x[0] === v) ? v : GM_VOICES[0][0];
}
function gmModel() {
  const list = gmModels();
  const m = localStorage.getItem(GM_MODEL_STORE);
  return list.indexOf(m) !== -1 ? m : (list[0] || GM_FALLBACK_MODELS[0]);
}
function gmModels() {
  try {
    const s = JSON.parse(localStorage.getItem(GM_MODELS_STORE) || 'null');
    if (Array.isArray(s) && s.length) return s;
  } catch (e) {}
  return GM_FALLBACK_MODELS;
}
function gmSetStatus(msg, kind) {
  const el = document.getElementById('gmStatus');
  if (!el) return;
  el.className = 't-status' + (kind ? ' t-status-' + kind : '');
  el.textContent = msg || '';
  el.style.display = msg ? '' : 'none';
}

/* ---------- الكارت ---------- */
function voSection() {
  const src = voSrc();
  return `<div class="card">
    <div class="row between"><h3>التعليق الصوتي</h3><span class="badge">للفيديو والريل</span></div>
    <p class="muted">توليد صوت من نص. اختار المصدر — كل مصدر بحسابه ورصيده.</p>
    <div class="seg" role="group" aria-label="مصدر الصوت">
      <button class="${src === 'el' ? 'on' : ''}" data-vact="vSrc" data-v="el">ElevenLabs</button>
      <button class="${src === 'gm' ? 'on' : ''}" data-vact="vSrc" data-v="gm">Google AI Studio</button>
    </div>
    <p class="muted" style="margin:12px 0 0">🔈 صوت الوكلاء في الردود مش من هنا: بيتقرا بأصوات جهازك المجانية (زرار «🔊 اسمع»)، ومش بيستهلك رصيد أي مصدر.</p>
  </div>` + (src === 'el' ? elevenCard() : geminiCard());
}

function geminiCard() {
  const has = !!gmKey();
  const voices = GM_VOICES.map(v => `<option value="${esc(v[0])}" ${v[0] === gmVoice() ? 'selected' : ''}>${esc(v[0])} — ${esc(v[1])}</option>`).join('');
  const models = gmModels().map(m => `<option value="${esc(m)}" ${m === gmModel() ? 'selected' : ''}>${esc(m)}</option>`).join('');
  return `<div class="card g-card">
    <div class="row between"><h3>Google AI Studio (Gemini TTS)</h3><span class="g-dot ${has ? 'on' : ''}"></span></div>
    ${has
      ? `<p class="muted">شغال بمفتاح Gemini اللي في الإعدادات (تحت). الرصيد على حساب جوجل — الخطة المجانية لها حد طلبات يومي.</p>`
      : `<p class="muted">محتاج مفتاح Gemini الأول: انزل لخانة «مزود الذكاء الاصطناعي» تحت، الصق المفتاح، ودوس حفظ. نفس المفتاح بيخدم الوكلاء والصوت.</p>`}
    <label>الصوت</label>
    <select data-vact="gmVoice">${voices}</select>
    <label>الموديل</label>
    <select data-vact="gmModel">${models}</select>
    <div class="row" style="margin-top:8px"><button data-vact="gmModels">تحديث قايمة الموديلات</button></div>
    <label style="margin-top:14px">تعليق صوتي (نص كامل)</label>
    <textarea id="gmText" style="min-height:110px" placeholder="اكتب أو الصق نص التعليق الصوتي هنا، وبعدين دوس «ولّد الصوت»"></textarea>
    <div class="row" style="margin-top:10px"><button class="primary" data-vact="gmGen" ${has ? '' : 'disabled'}>ولّد الصوت</button><button data-vact="gmDownload" disabled>نزّل WAV</button></div>
    <audio id="gmAudio" controls style="width:100%;margin-top:10px;display:none"></audio>
    <p class="muted" style="margin:10px 0 0">الصوت بيرجع WAV بجودة 24kHz. كل طلب بياخد من حد جوجل المجاني.</p>
    <div id="gmStatus" class="t-status" style="display:none"></div>
  </div>`;
}

/* ---------- الموديلات ---------- */
async function gmLoadModels(silent) {
  const key = gmKey();
  if (!key) { if (!silent) toast('حط مفتاح Gemini الأول'); return; }
  if (!silent) gmSetStatus('بجيب قايمة الموديلات…', 'info');
  try {
    const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models?key=' + encodeURIComponent(key));
    if (!res.ok) throw new Error('جوجل رجّع ' + res.status);
    const data = await res.json();
    const names = ((data && data.models) || [])
      .filter(m => /tts/i.test(m.name || '') && (m.supportedGenerationMethods || []).indexOf('generateContent') !== -1)
      .map(m => String(m.name || '').replace(/^models\//, ''));
    if (!names.length) throw new Error('مفيش موديل صوت ظاهر للمفتاح ده');
    localStorage.setItem(GM_MODELS_STORE, JSON.stringify(names));
    if (voSrc() === 'gm') render();
    gmSetStatus('الموديلات: ' + names.join('، '), 'ok');
  } catch (e) {
    gmSetStatus(e.message || 'تعذر جلب الموديلات — بنستخدم القايمة الافتراضية', 'error');
  }
}

/* ---------- التوليد ---------- */
function b64Bytes(b64) {
  const bin = atob(b64), out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
/* جوجل بيرجّع الصوت الخام (PCM) في أغلب موديلات الصوت، فبنلفّه في هيدر WAV */
function pcmToWav(pcm, rate) {
  rate = rate || 24000;
  const h = new ArrayBuffer(44), v = new DataView(h);
  const put = (o, str) => { for (let i = 0; i < str.length; i++) v.setUint8(o + i, str.charCodeAt(i)); };
  put(0, 'RIFF'); v.setUint32(4, 36 + pcm.length, true); put(8, 'WAVE');
  put(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  put(36, 'data'); v.setUint32(40, pcm.length, true);
  const out = new Uint8Array(44 + pcm.length);
  out.set(new Uint8Array(h), 0); out.set(pcm, 44);
  return out;
}

async function gmTts(text, key, model, voice) {
  const url = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent';
  const send = async voiceName => {
    const cfg = { responseModalities: ['AUDIO'] };
    if (voiceName) cfg.speechConfig = { voiceConfig: { prebuiltVoiceConfig: { voiceName } } };
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: text }] }], generationConfig: cfg })
    });
    const raw = await res.text();
    let data = null; try { data = JSON.parse(raw); } catch (e) {}
    return { ok: res.ok, status: res.status, data, raw };
  };
  gmVoiceFellBack = false;
  let r = await send(voice);
  if (!r.ok) { gmVoiceFellBack = !!voice; r = await send(''); }   // لو الموديل مش بيقبل الصوت المحدد، جرّب الصوت الافتراضي
  if (!r.ok) {
    const m = (r.data && r.data.error && (r.data.error.message || r.data.error)) || r.raw.slice(0, 160);
    throw new Error('Gemini TTS فشل (' + r.status + '): ' + String(m).slice(0, 160));
  }
  const parts = (r.data && r.data.candidates && r.data.candidates[0] && r.data.candidates[0].content && r.data.candidates[0].content.parts) || [];
  const p = parts.find(x => (x.inlineData && x.inlineData.data) || (x.inline_data && x.inline_data.data));
  const inline = p ? (p.inlineData || p.inline_data) : null;
  if (!inline) throw new Error('جوجل رجّع رد من غير صوت');
  const bytes = b64Bytes(inline.data);
  const mime = inline.mimeType || inline.mime_type || 'audio/wav';
  const rate = (mime.match(/rate=(\d+)/) || [])[1];
  if (/L16|pcm/i.test(mime)) {
    const wav = pcmToWav(bytes, rate ? +rate : 24000);
    return new Blob([wav], { type: 'audio/wav' });
  }
  return new Blob([bytes], { type: mime });
}

function gmStamp() {
  const d = new Date(), p = n => String(n).padStart(2, '0');
  return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes());
}

async function gmGen() {
  const key = gmKey();
  if (!key) return toast('حط مفتاح Gemini الأول');
  const box = document.getElementById('gmText');
  const text = (box && box.value || '').trim();
  if (!text) return toast('اكتب النص الأول');
  const btn = document.querySelector('[data-vact="gmGen"]');
  if (btn) { btn.disabled = true; btn.textContent = 'بيولّد…'; }
  gmSetStatus('بيولّد الصوت…', 'info');
  try {
    const blob = await gmTts(text, key, gmModel(), gmVoice());
    if (gmLast && gmLast.url) { try { URL.revokeObjectURL(gmLast.url); } catch (e) {} }
    const url = URL.createObjectURL(blob);
    gmLast = { blob, url, name: 'mono-voiceover-' + gmStamp() + '.wav' };
    const au = document.getElementById('gmAudio');
    if (au) { au.src = url; au.style.display = ''; try { await au.play(); } catch (e) {} }
    const dl = document.querySelector('[data-vact="gmDownload"]');
    if (dl) dl.disabled = false;
    gmSetStatus('تم ✓ — الصوت جاهز، تقدر تسمعه وتنزّله.', 'ok');
  } catch (e) {
    gmSetStatus(e.message || 'التوليد فشل', 'error');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'ولّد الصوت'; }
  }
}

function gmDownload() {
  if (!gmLast) return toast('ولّد الصوت الأول');
  saveBlob(gmLast.name, gmLast.blob);
  logEvt('تنزيل تعليق صوتي', gmLast.name + ' — Google AI Studio');
}

/* ---------- الأفعال ---------- */
document.addEventListener('click', e => {
  const el = e.target.closest('[data-vact]');
  if (!el) return;
  const act = el.dataset.vact;
  if (act === 'vSrc') { localStorage.setItem(VO_SRC, el.dataset.v); render(); }
  else if (act === 'gmGen') gmGen();
  else if (act === 'gmDownload') gmDownload();
  else if (act === 'gmModels') gmLoadModels(false);
});

document.addEventListener('change', e => {
  const el = e.target;
  if (!el || !el.dataset || !el.dataset.vact) return;
  if (el.dataset.vact === 'gmVoice') localStorage.setItem(GM_VOICE_STORE, el.value);
  if (el.dataset.vact === 'gmModel') localStorage.setItem(GM_MODEL_STORE, el.value);
});
