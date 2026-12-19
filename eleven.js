'use strict';
/* ---------- ربط ElevenLabs داخل MONO ----------
   ElevenLabs مابتسمحش للمواقع تستخدم توكن تسجيل الدخول (OAuth) في طلبات المتصفح،
   فالمفتاح هو الطريقة الوحيدة: مفتاح API واحد بيتلصق مرة واحدة وبيتخزن على الجهاز.
   الصوت بيشتغل في زرار «اسمع» وكمان في مولّد تعليق صوتي كامل بينزل MP3.
   المفتاح مش بيدخل في أي تصدير ولا نسخة احتياطية. */

const E_STORE = 'mono_eleven_v1';
const E_STATUS_STORE = 'mono_eleven_status_v1';
const E_VOICES_STORE = 'mono_eleven_voices_v1';
const E_API = 'https://api.elevenlabs.io/v1';
const E_KEYS_PAGE = 'https://elevenlabs.io/app/developers/api-keys';

/* أصوات ElevenLabs الجاهزة — بتظهر لو مقدرناش نجيب أصوات الحساب نفسه */
const E_VOICES = [
  { id: 'EXAVITQu4vr4xnSDxMaL', name: 'Sarah — أنثى، دافئ وطبيعي' },
  { id: 'XB0fDUnXU5powFXDhCwa', name: 'Charlotte — أنثى، هادي وسلس' },
  { id: '9BWtsMINqrJLrRacOk9x', name: 'Aria — أنثى، حيوي' },
  { id: 'FGY2WhTYpPnrIDTdsKH5', name: 'Laura — أنثى، شبابي' },
  { id: '21m00Tcm4TlvDq8ikWAM', name: 'Rachel — أنثى، إخباري' },
  { id: 'onwK4e9ZLuTAKqWW03F9', name: 'Daniel — ذكر، إخباري' },
  { id: 'JBFqnCBsd6RMkjVDRZzb', name: 'George — ذكر، عميق' },
  { id: 'nPczCjzI2devNBz1zQrb', name: 'Brian — ذكر، وثائقي' },
  { id: 'TX3LPaxmHKxFdv7VOQHJ', name: 'Liam — ذكر، شبابي' },
  { id: 'cjVigY5qzO86Huf0OWal', name: 'Eric — ذكر، واضح' }
];
const E_MODELS = [
  { id: 'eleven_multilingual_v2', name: 'Multilingual v2 — متوازن وثابت' },
  { id: 'eleven_v3', name: 'v3 — أحدث وأعلى تعبير' },
  { id: 'eleven_turbo_v2_5', name: 'Turbo v2.5 — أسرع وأرخص' }
];
const E_ERR = {
  offline: 'تعذر الاتصال بـElevenLabs. اتأكد من النت أو جرّب بعد شوية.',
  auth: 'المفتاح مرفوض (401). راجع المفتاح في ElevenLabs ← Developers ← API Keys.',
  quota: 'رصيد الحروف خلص. الحد المجاني بيتجدد أول كل شهر، أو اربط حساب مدفوع.',
  empty: 'اكتب النص الأول.',
  long: 'النص أطول من الحد المسموح في الطلب الواحد (10,000 حرف). قسّمه جزئين.',
  nokey: 'لسه مفيش مفتاح. الصق مفتاح ElevenLabs الأول.',
  short: 'المفتاح قصير أوي. مفتاح ElevenLabs بيبدأ بـsk_ وطوله حوالي 51 حرف.'
};

let eConn = null;

function eLoad() {
  try { return JSON.parse(localStorage.getItem(E_STORE) || 'null'); } catch (e) { return null; }
}
function eSave(patch) {
  eConn = Object.assign({}, eLoad() || {}, patch || {});
  try { localStorage.setItem(E_STORE, JSON.stringify(eConn)); } catch (e) {}
  return eConn;
}
function eForget() {
  eConn = null;
  try { localStorage.removeItem(E_STORE); localStorage.removeItem(E_VOICES_STORE); } catch (e) {}
}
function eGet() { if (!eConn) eConn = eLoad(); return eConn; }
function eReady() {
  const c = eGet();
  return !!(c && c.api_key && c.connected !== false);
}
function eVoiceId() { const c = eGet() || {}; return c.voice || E_VOICES[0].id; }
function eModelId() { const c = eGet() || {}; return c.model || E_MODELS[0].id; }

function eLoadStatus() {
  try {
    const s = JSON.parse(localStorage.getItem(E_STATUS_STORE) || 'null');
    if (!s || typeof s.message !== 'string' || !s.message) return null;
    return { message: s.message, kind: ['ok', 'info'].includes(s.kind) ? s.kind : 'error' };
  } catch (e) { return null; }
}
function eStatusMarkup() {
  const s = eLoadStatus();
  if (!s) return '';
  const role = s.kind === 'error' ? 'alert' : 'status';
  const live = s.kind === 'error' ? 'assertive' : 'polite';
  return `<div class="t-status t-status-${s.kind}" role="${role}" aria-live="${live}"><p>${esc(s.message)}</p><button type="button" data-eact="eDismissStatus">إخفاء الرسالة</button></div>`;
}
function eSetStatus(message, kind) {
  const s = { message: String(message || ''), kind: kind || 'error' };
  try { localStorage.setItem(E_STATUS_STORE, JSON.stringify(s)); } catch (e) {}
  const el = $('#eStatus');
  if (el) el.innerHTML = eStatusMarkup();
}
function eClearStatus() {
  try { localStorage.removeItem(E_STATUS_STORE); } catch (e) {}
  const el = $('#eStatus');
  if (el) el.innerHTML = '';
}

/* ---------- الاتصال ---------- */
async function eFetch(path, opts) {
  const c = eGet();
  if (!c || !c.api_key) throw new Error(E_ERR.nokey);
  const headers = Object.assign({}, (opts && opts.headers) || {}, { 'xi-api-key': c.api_key });
  let res;
  try {
    res = await fetch(E_API + path, Object.assign({}, opts || {}, { headers }));
  } catch (e) {
    throw new Error(E_ERR.offline);
  }
  return res;
}

async function eRefreshUser() {
  const res = await eFetch('/user');
  if (res.status === 401) throw new Error(E_ERR.auth);
  if (!res.ok) throw new Error('ElevenLabs رجّع ' + res.status + ' على بيانات الحساب.');
  const u = await res.json();
  const sub = u.subscription || {};
  eSave({
    email: u.email || '',
    name: u.first_name || '',
    tier: sub.tier || '',
    chars_used: sub.character_count || 0,
    chars_limit: sub.character_limit || 0,
    user_checked: Date.now()
  });
  return u;
}

async function eLoadVoices() {
  try {
    const res = await eFetch('/voices');
    if (!res.ok) return null;
    const d = await res.json();
    const list = (d.voices || []).map(v => {
      const l = v.labels || {};
      const bits = [l.gender, l.accent, l.description].filter(Boolean).slice(0, 2).join('، ');
      return { id: v.voice_id, name: (v.name || 'صوت') + (bits ? ' — ' + bits : '') };
    }).filter(v => v.id);
    if (list.length) {
      try { localStorage.setItem(E_VOICES_STORE, JSON.stringify(list)); } catch (e) {}
      return list;
    }
  } catch (e) {}
  return null;
}
function eVoiceList() {
  try {
    const s = JSON.parse(localStorage.getItem(E_VOICES_STORE) || 'null');
    if (Array.isArray(s) && s.length) return s;
  } catch (e) {}
  return E_VOICES;
}

function eRemaining() {
  const c = eGet() || {};
  if (!c.chars_limit) return '';
  const left = Math.max(0, c.chars_limit - (c.chars_used || 0));
  return left.toLocaleString('en-US') + ' حرف فاضل من ' + Number(c.chars_limit).toLocaleString('en-US');
}

/* ---------- الصوت ---------- */
async function eAudioUrl(text, opts) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) throw new Error(E_ERR.empty);
  const voice = (opts && opts.voice) || eVoiceId();
  const model = (opts && opts.model) || eModelId();
  const res = await eFetch('/text-to-speech/' + encodeURIComponent(voice) + '?output_format=mp3_44100_128', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: clean, model_id: model })
  });
  if (res.status === 401) throw new Error(E_ERR.auth);
  if (!res.ok) {
    let msg = '';
    try { const d = await res.json(); msg = d && d.detail ? (d.detail.message || d.detail.code || JSON.stringify(d.detail)) : ''; } catch (e) {}
    if (/quota|character_limit|credit/i.test(msg)) throw new Error(E_ERR.quota);
    throw new Error('ElevenLabs رفض التوليد (' + res.status + ')' + (msg ? ': ' + String(msg).slice(0, 140) : ''));
  }
  const blob = await res.blob();
  const c = eGet() || {};
  if (c.chars_used) eSave({ chars_used: (c.chars_used || 0) + clean.length });
  return URL.createObjectURL(blob);
}

/* ---------- صوت الوكيل من ElevenLabs (أصوات الشغل) ---------- */
let elNoted = false;
async function elSay(text, a, onDone) {
  const id = String((a && a.voice) || '').slice(3);
  if (typeof eReady !== 'function' || !eReady()) { toast('محتاج مفتاح ElevenLabs في الإعدادات'); if (onDone) onDone(); return; }
  if (typeof gmUnlock === 'function') gmUnlock();
  try {
    const url = await eAudioUrl(text, { voice: id });
    const blob = await (await fetch(url)).blob();
    try { URL.revokeObjectURL(url); } catch (e) {}
    const ok = await gmPlay(blob);
    if (!ok) toast('المتصفح منع التشغيل — دوس الزرار تاني');
  } catch (e) {
    if (!elNoted) { elNoted = true; toast('ElevenLabs مش متاح دلوقتي — الوكلاء هيقروا بصوت جهازك'); }
    return say(text, { voice: '', pitch: (a && a.pitch) || 1 }, onDone);
  }
  if (onDone) onDone();
}

/* ---------- الكارت ---------- */
function elevenCard() {
  const c = eGet() || {};
  const on = eReady();
  const who = c.email || '';
  const plan = c.tier ? (c.tier === 'free' ? 'الخطة المجانية' : c.tier) : '';
  const list = eVoiceList();
  const voices = list.map(v => `<option value="${esc(v.id)}" ${v.id === eVoiceId() ? 'selected' : ''}>${esc(v.name)}</option>`).join('');
  const models = E_MODELS.map(m => `<option value="${m.id}" ${m.id === eModelId() ? 'selected' : ''}>${esc(m.name)}</option>`).join('');

  if (!on) return `<div class="card g-card">
    <div class="row between"><h3>ElevenLabs</h3><span class="g-dot"></span></div>
    <p class="muted">الصوت بيتولّد من حسابك، فمحتاج مفتاح API واحد بس. اعمل المفتاح من صفحة ElevenLabs، انسخه، والصقه هنا مرة واحدة — بيتخزن على الجهاز ده بس ومش بيرجع تاني لأي حد.</p>
    <div class="row" style="margin-top:10px"><button data-eact="eOpenKeys">افتح صفحة المفاتيح</button></div>
    <ol class="muted" style="margin:10px 0 0;padding-inline-start:18px;line-height:1.9">
      <li>من الصفحة اللي فتحت: <b>Create Key</b> ← اكتب اسم زي MONO.</li>
      <li>لو ظهرلك تحذير <b>No Permissions Selected</b>: اقفل زرار <b>Restrict Key</b> اللي فوق يمين، وبعدين دوس <b>Create Key</b>.</li>
      <li>دوس <b>Copy to Clipboard</b> (المفتاح بيظهر مرة واحدة بس).</li>
      <li>ارجع هنا، الصقه في الخانة، ودوس <b>حفظ وربط</b>.</li>
    </ol>
    <label style="margin-top:12px">مفتاح API</label><input id="eKeyPaste" type="password" dir="ltr" autocomplete="off" placeholder="sk_...">
    <div class="row" style="margin-top:12px"><button class="primary" data-eact="eSaveKey">حفظ وربط</button></div>
    <p class="muted" style="margin:10px 0 0">الصوت ده <b>للتعليق الصوتي بس</b> (فيديو/ريل). كلام الوكلاء في الردود بيقرا بأصوات جهازك المجانية — مش بيستهلك رصيد ElevenLabs. الرصيد من حسابك، وكل حرف = كريدت.</p>
    <div id="eStatus">${eStatusMarkup()}</div>
  </div>`;

  return `<div class="card g-card">
    <div class="row between"><h3>ElevenLabs</h3><span class="g-dot on"></span></div>
    <p class="muted">متصل${who ? ' بحساب <b dir="ltr">' + esc(who) + '</b>' : ''}${plan ? ' — ' + esc(plan) : ''}. ${eRemaining() ? esc(eRemaining()) + '.' : ''} المفتاح متخزن على الجهاز ده بس.</p>
    <div class="row"><button class="primary" data-eact="eSample">جرّب صوت</button><button data-eact="eTest">اختبر الاتصال</button><button data-eact="eEditKey">تغيير المفتاح</button><button class="danger" data-eact="eOff">قطع الربط</button></div>

    <label style="margin-top:14px">الصوت</label>
    <select data-eact="eVoice">${voices}</select>
    <label>الموديل</label>
    <select data-eact="eModel">${models}</select>

    <label style="margin-top:14px">تعليق صوتي (نص كامل)</label>
    <textarea id="eText" style="min-height:110px" placeholder="اكتب أو الصق نص التعليق الصوتي هنا، وبعدين دوس «ولّد الصوت»"></textarea>
    <div class="row" style="margin-top:10px"><button class="primary" data-eact="eGen">ولّد الصوت</button><button data-eact="eDownload" disabled>نزّل MP3</button></div>
    <audio id="eAudio" controls style="width:100%;margin-top:10px;display:none"></audio>
    <p class="muted" style="margin:10px 0 0">كل حرف بيتحسب كريدت من رصيد حسابك. ده للتعليق الصوتي بس؛ زرار «🔊 اسمع» في ردود الوكلاء شغال بأصوات الجهاز المجانية ومش بيلمس الرصيد.</p>
    <div id="eStatus">${eStatusMarkup()}</div>
  </div>`;
}

/* ---------- أفعال الكارت ---------- */
async function eTest() {
  try {
    const u = await eRefreshUser();
    await eLoadVoices();
    eSetStatus('الاتصال شغال ✓' + (u && u.email ? ' — ' + u.email : '') + (eRemaining() ? ' — ' + eRemaining() : ''), 'ok');
    if (typeof render === 'function' && S.tab === 'settings') render();
  } catch (e) {
    eSetStatus(e.message || String(e), 'error');
    if (typeof render === 'function' && S.tab === 'settings') render();
  }
}

async function eSample() {
  eSetStatus('بجهّز عيّنة صوت…', 'info');
  try {
    const url = await eAudioUrl('أهلاً يا مارو، ده صوت ElevenLabs جوه MONO. جاهز نولّد أي تعليق صوتي.');
    const a = $('#eAudio');
    if (a) { a.src = url; a.style.display = 'block'; a.play().catch(() => {}); }
    eSetStatus('اتولّدت عيّنة ✓ — اسمعها فوق.', 'ok');
    await eRefreshUser();
  } catch (e) {
    eSetStatus(e.message || String(e), 'error');
  }
}

async function eGen() {
  const box = $('#eText');
  const text = box ? box.value.trim() : '';
  if (!text) return eSetStatus(E_ERR.empty, 'error');
  if (text.length > 10000) return eSetStatus(E_ERR.long, 'error');
  eSetStatus('بولّد الصوت… (' + text.length.toLocaleString('en-US') + ' حرف)', 'info');
  try {
    const url = await eAudioUrl(text);
    const a = $('#eAudio');
    if (a) { a.src = url; a.style.display = 'block'; a.play().catch(() => {}); }
    const dl = document.querySelector('[data-eact="eDownload"]');
    if (dl) { dl.disabled = false; dl.dataset.url = url; }
    eSetStatus('جاهز ✓ — اسمعه أو نزّله MP3.', 'ok');
    await eRefreshUser();
    if (typeof render === 'function' && S.tab === 'settings') {
      render();
      const b2 = $('#eText'); if (b2) b2.value = text;
      const a2 = $('#eAudio'); if (a2) { a2.src = url; a2.style.display = 'block'; }
      const dl2 = document.querySelector('[data-eact="eDownload"]');
      if (dl2) { dl2.disabled = false; dl2.dataset.url = url; }
    }
  } catch (e) {
    eSetStatus(e.message || String(e), 'error');
  }
}

function eDownload() {
  const dl = document.querySelector('[data-eact="eDownload"]');
  const url = dl && dl.dataset.url;
  if (!url) return;
  const d = new Date();
  const stamp = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const a = document.createElement('a');
  a.href = url;
  a.download = 'elevenlabs-voiceover-' + stamp + '.mp3';
  document.body.appendChild(a); a.click(); a.remove();
}

function eCleanKey(v) { return String(v || '').replace(/[\s\u200B-\u200D\uFEFF]/g, ''); }

function eSaveKey(inputId) {
  const el = $('#' + (inputId || 'eKeyPaste'));
  const key = eCleanKey(el && el.value);
  if (!key) return eSetStatus('خانة المفتاح فاضية.', 'error');
  if (key.length < 20) return eSetStatus(E_ERR.short, 'error');
  eSave({ api_key: key, connected: true });
  eSetStatus('بجرّب المفتاح…', 'info');
  eTest();
}

function eEditKey() {
  openSheet(`<h2>ElevenLabs</h2>
    <p class="muted">غيّر مفتاح API. المفتاح الجديد بيتخزن على الجهاز ده بس.</p>
    <label>مفتاح API</label><input id="eKeyPaste2" type="password" dir="ltr" autocomplete="off" placeholder="sk_...">
    <div class="row" style="margin-top:14px"><button class="primary" data-eact="eSaveKey2">حفظ</button><button data-act="close">إلغاء</button></div>`);
}

function eSaveKey2() {
  const el = $('#eKeyPaste2');
  const key = eCleanKey(el && el.value);
  if (!key || key.length < 20) return toast(E_ERR.short);
  eSave({ api_key: key, connected: true });
  if (typeof closeSheet === 'function') closeSheet();
  eTest();
}

function eOff() {
  eForget();
  eClearStatus();
  toast('اتقطع الربط بـElevenLabs');
  if (typeof render === 'function' && S.tab === 'settings') render();
}

function eOpenKeys() {
  try { window.open(E_KEYS_PAGE, '_blank', 'noopener'); }
  catch (e) { toast(E_KEYS_PAGE); }
}

/* ---------- الأحداث ---------- */
document.addEventListener('click', e => {
  const el = e.target.closest('[data-eact]');
  if (!el) return;
  const act = el.dataset.eact;
  if (act === 'eOpenKeys') eOpenKeys();
  else if (act === 'eTest') eTest();
  else if (act === 'eSample') eSample();
  else if (act === 'eGen') eGen();
  else if (act === 'eDownload') eDownload();
  else if (act === 'eSaveKey') eSaveKey();
  else if (act === 'eSaveKey2') eSaveKey2();
  else if (act === 'eEditKey') eEditKey();
  else if (act === 'eOff') eOff();
  else if (act === 'eDismissStatus') eClearStatus();
});

document.addEventListener('change', e => {
  const el = e.target.closest('[data-eact]');
  if (!el) return;
  if (el.dataset.eact === 'eVoice') eSave({ voice: el.value });
  if (el.dataset.eact === 'eModel') eSave({ model: el.value });
});
