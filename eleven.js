'use strict';
/* ---------- ربط ElevenLabs داخل MONO ----------
   الربط الأساسي بضغطة واحدة: MONO يوديك لصفحة موافقة ElevenLabs (OAuth + PKCE)،
   توافق، وترجع للتطبيق لوحدك، والتوكن بيتحفظ على الجهاز. مفيش نسخ ولا لصق.
   واللصق اليدوي لمفتاح API موجود كطريقة تانية لو حصلت مشكلة.
   كل حاجة بتتخزن في المتصفح على الجهاز ده بس، ومش بتدخل في أي تصدير ولا نسخة احتياطية. */

const E_STORE = 'mono_eleven_v1';
const E_STATUS_STORE = 'mono_eleven_status_v1';
const E_PKCE_STORE = 'mono_eleven_pkce_v1';
const E_CLIENT_ID = 'https://marwanmetowlly.github.io/MONO/oauth-client.json';
const E_REDIRECT = 'https://marwanmetowlly.github.io/MONO/';
const E_AUTH = 'https://elevenlabs.io/app/oauth/authorize';
const E_TOKEN = 'https://api.us.elevenlabs.io/v1/oauth/token';
const E_API = 'https://api.elevenlabs.io/v1';
const E_SCOPE = 'text_to_speech user_read';
const E_SPEAK_LIMIT = 3000;   // حد أقصى للحروف في زرار «اسمع» عشان الرصيد ما يخلصش مرة واحدة

/* أصوات ElevenLabs الجاهزة (Preset) — كلها متاحة لأي حساب، مش محتاجة صلاحية قراءة الأصوات */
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
  auth: 'ElevenLabs رفض التوكن (401). اقطع الربط واربط تاني.',
  quota: 'رصيد الحروف خلص. الحد المجاني بيتجدد أول كل شهر، أو اربط حساب مدفوع.',
  empty: 'اكتب النص الأول.',
  long: 'النص أطول من الحد المسموح في الطلب الواحد. قسّمه جزئين.',
  keybad: 'المفتاح مرفوض. راجع المفتاح في ElevenLabs ← Developers ← API Keys.',
  nokey: 'لسه مش مربوط. اربط الحساب أو الصق مفتاح API.',
  popup: 'المتصفح منع فتح صفحة الموافقة. افتح MONO من تاب عادي وجرّب تاني.'
};

let eConn = null;

function eLoad() {
  try {
    const s = JSON.parse(localStorage.getItem(E_STORE) || 'null');
    if (!s) return null;
    return s;
  } catch (e) { return null; }
}
function eSave(patch) {
  eConn = Object.assign({}, eLoad() || {}, patch || {});
  try { localStorage.setItem(E_STORE, JSON.stringify(eConn)); } catch (e) {}
  return eConn;
}
function eForget() {
  eConn = null;
  try { localStorage.removeItem(E_STORE); } catch (e) {}
}
function eGet() { if (!eConn) eConn = eLoad(); return eConn; }
function eReady() {
  const c = eGet();
  return !!(c && (c.refresh_token || c.api_key) && c.connected !== false);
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

/* ---------- PKCE ---------- */
function eB64Url(bytes) {
  let s = '';
  const arr = new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i++) s += String.fromCharCode(arr[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function eRandom(n) { const a = new Uint8Array(n); crypto.getRandomValues(a); return eB64Url(a); }
async function eChallenge(verifier) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return eB64Url(buf);
}

async function eConnect() {
  try {
    const verifier = eRandom(48);
    const challenge = await eChallenge(verifier);
    const state = eRandom(16);
    try { sessionStorage.setItem(E_PKCE_STORE, JSON.stringify({ verifier, state, ts: Date.now() })); } catch (e) {}
    const q = new URLSearchParams({
      response_type: 'code',
      client_id: E_CLIENT_ID,
      redirect_uri: E_REDIRECT,
      scope: E_SCOPE,
      state,
      code_challenge: challenge,
      code_challenge_method: 'S256'
    });
    window.location.href = E_AUTH + '?' + q.toString();
  } catch (e) {
    eSetStatus(E_ERR.popup, 'error');
  }
}

/* الرجوع من صفحة الموافقة: ?code=...&state=... */
async function eHandleReturn() {
  let params;
  try { params = new URLSearchParams(location.search || ''); } catch (e) { return false; }
  const code = params.get('code');
  if (!code) {
    const err = params.get('error');
    if (err) {
      eSetStatus('ElevenLabs رجّع خطأ: ' + err + (params.get('error_description') ? ' — ' + params.get('error_description') : ''), 'error');
      eStripQuery();
    }
    return false;
  }
  let pk = null;
  try { pk = JSON.parse(sessionStorage.getItem(E_PKCE_STORE) || 'null'); } catch (e) {}
  const gotState = params.get('state') || '';
  if (!pk || !pk.verifier) {
    eStripQuery();
    eSetStatus('خلص وقت الربط أو الصفحة اتفتحت من مكان تاني. دوس «اربط ElevenLabs» تاني.', 'error');
    return false;
  }
  if (pk.state && gotState && pk.state !== gotState) {
    eStripQuery();
    eSetStatus('التحقق الأمني للربط فشل (state مش متطابق). جرّب تاني.', 'error');
    return false;
  }
  eStripQuery();
  eSetStatus('بستلم التوكن من ElevenLabs…', 'info');
  try {
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: E_REDIRECT,
      client_id: E_CLIENT_ID,
      code_verifier: pk.verifier
    });
    const res = await fetch(E_TOKEN, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString()
    });
    const raw = await res.text();
    let data = null; try { data = JSON.parse(raw); } catch (e) {}
    if (!res.ok || !data || !data.access_token) {
      const msg = data && data.detail ? (data.detail.error_description || data.detail.error || JSON.stringify(data.detail)) : raw.slice(0, 160);
      throw new Error('ElevenLabs رفض تبادل الكود (' + res.status + '): ' + String(msg).slice(0, 160));
    }
    eSave({
      access_token: data.access_token,
      refresh_token: data.refresh_token || '',
      expires_at: Date.now() + ((data.expires_in || 3600) * 1000),
      scope: data.scope || E_SCOPE,
      connected: true,
      api_key: ''
    });
    try { sessionStorage.removeItem(E_PKCE_STORE); } catch (e) {}
    await eRefreshUser();
    const c = eGet() || {};
    eSetStatus('اتربط حساب ElevenLabs' + (c.email ? ' ' + c.email : '') + ' ✓ — MONO يقدر يولّد صوت من رصيدك.', 'ok');
    if (typeof render === 'function' && typeof S !== 'undefined' && S.tab === 'settings') render();
    return true;
  } catch (e) {
    eSetStatus(e.message || String(e), 'error');
    return false;
  }
}
function eStripQuery() {
  try { history.replaceState(null, '', location.pathname + location.hash); } catch (e) {}
}

/* ---------- التوكن ---------- */
async function eAccessToken() {
  const c = eGet();
  if (!c) return '';
  if (c.api_key) return '';
  if (c.access_token && c.expires_at && Date.now() < c.expires_at - 60000) return c.access_token;
  return await eRefresh();
}
async function eRefresh() {
  const c = eGet();
  if (!c || !c.refresh_token) throw new Error(E_ERR.auth);
  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: c.refresh_token,
    client_id: E_CLIENT_ID
  });
  const res = await fetch(E_TOKEN, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString()
  });
  const raw = await res.text();
  let data = null; try { data = JSON.parse(raw); } catch (e) {}
  if (!res.ok || !data || !data.access_token) throw new Error(E_ERR.auth);
  eSave({
    access_token: data.access_token,
    refresh_token: data.refresh_token || c.refresh_token,
    expires_at: Date.now() + ((data.expires_in || 3600) * 1000)
  });
  return data.access_token;
}

async function eFetch(path, opts, retry) {
  const c = eGet();
  if (!c || (!c.refresh_token && !c.api_key)) throw new Error(E_ERR.nokey);
  const headers = Object.assign({}, (opts && opts.headers) || {});
  if (c.api_key) headers['xi-api-key'] = c.api_key;
  else headers['Authorization'] = 'Bearer ' + await eAccessToken();
  let res;
  try {
    res = await fetch(E_API + path, Object.assign({}, opts || {}, { headers }));
  } catch (e) {
    throw new Error(E_ERR.offline);
  }
  if (res.status === 401 && !c.api_key && !retry) {
    await eRefresh();
    return await eFetch(path, opts, true);
  }
  if (res.status === 401 || res.status === 403) {
    if (res.status === 403 && !c.api_key) throw new Error('صلاحية ناقصة في التوكن (' + path + ').');
    throw new Error(E_ERR.auth);
  }
  return res;
}

async function eRefreshUser() {
  const res = await eFetch('/user');
  if (!res.ok) return null;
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

/* ---------- الصوت ---------- */
function eRemaining() {
  const c = eGet() || {};
  if (!c.chars_limit) return '';
  const left = Math.max(0, c.chars_limit - (c.chars_used || 0));
  return left.toLocaleString('en-US') + ' حرف فاضل من ' + Number(c.chars_limit).toLocaleString('en-US');
}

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
  if (res.status === 401 || res.status === 403) throw new Error(E_ERR.auth);
  if (!res.ok) {
    let msg = '';
    try { const d = await res.json(); msg = d && d.detail ? (d.detail.message || d.detail.code || JSON.stringify(d.detail)) : ''; } catch (e) {}
    if (/quota|character_limit|credit/i.test(msg)) throw new Error(E_ERR.quota);
    throw new Error('ElevenLabs رفض التوليد (' + res.status + ')' + (msg ? ': ' + String(msg).slice(0, 140) : ''));
  }
  const blob = await res.blob();
  // تحديث عدّاد الحروف المحلي تقديريًا لحد ما نجيب الأرقام الحقيقية من /user
  const c = eGet() || {};
  if (c.chars_used) eSave({ chars_used: (c.chars_used || 0) + clean.length });
  return URL.createObjectURL(blob);
}

/* بيتنادى من زرار «اسمع» في app.js — بيرجع null لو مش مربوط */
async function elevenSpeakUrl(text) {
  if (!eReady()) return null;
  let t = String(text || '');
  if (t.length > E_SPEAK_LIMIT) t = t.slice(0, E_SPEAK_LIMIT);
  return await eAudioUrl(t);
}

/* ---------- الكارت ---------- */
function eMaskKey(k) {
  const s = String(k || '').replace(/\s/g, '');
  return !s ? 'لسه مش موجود' : s.length <= 8 ? '••••••••' : s.slice(0, 4) + '…' + s.slice(-4);
}

function elevenCard() {
  const c = eGet() || {};
  const on = eReady();
  const isKey = !!c.api_key;
  const who = c.email || '';
  const plan = c.tier ? (c.tier === 'free' ? 'الخطة المجانية' : c.tier) : '';
  const voices = E_VOICES.map(v => `<option value="${v.id}" ${v.id === eVoiceId() ? 'selected' : ''}>${esc(v.name)}</option>`).join('');
  const models = E_MODELS.map(m => `<option value="${m.id}" ${m.id === eModelId() ? 'selected' : ''}>${esc(m.name)}</option>`).join('');

  if (!on) return `<div class="card g-card">
    <div class="row between"><h3>ElevenLabs (الصوت)</h3><span class="g-dot"></span></div>
    <p class="muted">اربط ElevenLabs بضغطة واحدة: الزرار هيوديك لصفحة موافقة ElevenLabs، تدوس <b>Allow</b>، وترجع هنا لوحدك. مش هتنسخ ولا تلصق أي حاجة.</p>
    <div class="row" style="margin-top:12px"><button class="primary" data-eact="eConnect">اربط ElevenLabs بضغطة واحدة</button></div>
    <p class="muted" style="margin:10px 0 0">بعد الربط: زرار «🔊 اسمع» في أي رد وكيل هيقرا بصوت ElevenLabs بدل صوت Gemini، وكمان تقدر تولّد تعليق صوتي كامل وتنزّله MP3. الصلاحيات: توليد صوت وقراءة بيانات الحساب بس. الرصيد من حسابك، وكل حرف = كريدت.</p>
    <details class="t-fallback" style="margin-top:12px"><summary>طريقة تانية (لصق مفتاح API)</summary>
      <label>مفتاح API</label><input id="eKeyPaste" type="password" dir="ltr" autocomplete="off" placeholder="الصق مفتاح ElevenLabs هنا">
      <p class="muted">المفتاح من ElevenLabs ← Developers ← API Keys. بيتخزن على الجهاز ده بس.</p>
      <div class="row" style="margin-top:12px"><button data-eact="eSaveKey">حفظ وربط</button></div>
    </details>
    <div id="eStatus">${eStatusMarkup()}</div>
  </div>`;

  return `<div class="card g-card">
    <div class="row between"><h3>ElevenLabs (الصوت)</h3><span class="g-dot on"></span></div>
    <p class="muted">متصل${who ? ' بحساب <b dir="ltr">' + esc(who) + '</b>' : ''}${plan ? ' — ' + esc(plan) : ''}${isKey ? ' (بمفتاح API)' : ''}. ${eRemaining() ? esc(eRemaining()) + '.' : ''} التوكن متخزن على الجهاز ده بس.</p>
    <div class="row"><button class="primary" data-eact="eSample">جرّب صوت</button><button data-eact="eTest">اختبر الاتصال</button><button data-eact="eEditKey">${isKey ? 'تغيير المفتاح' : 'تحديث الصلاحية'}</button><button class="danger" data-eact="eOff">قطع الربط</button></div>

    <label style="margin-top:14px">الصوت</label>
    <select id="eVoice" data-eact="eVoice">${voices}</select>
    <label>الموديل</label>
    <select id="eModel" data-eact="eModel">${models}</select>

    <label style="margin-top:14px">تعليق صوتي (نص كامل)</label>
    <textarea id="eText" style="min-height:110px" placeholder="اكتب أو الصق نص التعليق الصوتي هنا، وبعدين دوس «ولّد الصوت»"></textarea>
    <div class="row" style="margin-top:10px"><button class="primary" data-eact="eGen">ولّد الصوت</button><button data-eact="eDownload" disabled>نزّل MP3</button></div>
    <audio id="eAudio" controls style="width:100%;margin-top:10px;display:none"></audio>
    <p class="muted" style="margin:10px 0 0">كل حرف بيتحسب كريدت من رصيد حسابك. زرار «🔊 اسمع» بيقرا أول ${E_SPEAK_LIMIT.toLocaleString('en-US')} حرف من الرد عشان الرصيد ما يخلصش مرة واحدة.</p>
    <div id="eStatus">${eStatusMarkup()}</div>
  </div>`;
}

/* ---------- أفعال الكارت ---------- */
async function eTest() {
  try {
    const u = await eRefreshUser();
    const c = eGet() || {};
    eSetStatus('الاتصال شغال ✓' + (u && u.email ? ' — ' + u.email : '') + (eRemaining() ? ' — ' + eRemaining() : ''), 'ok');
    if (typeof render === 'function' && S.tab === 'settings') render();
  } catch (e) {
    eSetStatus(e.message || String(e), 'error');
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
      // بعد تحديث الأرقام من الحساب بنعيد رسم الكارت، فبنحافظ على النص والصوت
      const keep = text;
      render();
      const b2 = $('#eText'); if (b2) b2.value = keep;
      const a2 = $('#eAudio');
      if (a2) { a2.src = url; a2.style.display = 'block'; }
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

function eSaveKey() {
  const el = $('#eKeyPaste');
  const key = (el && el.value || '').replace(/\s/g, '');
  if (!key) return eSetStatus('خانة المفتاح فاضية.', 'error');
  if (key.length < 20) return eSetStatus(E_ERR.keybad, 'error');
  eSave({ api_key: key, access_token: '', refresh_token: '', expires_at: 0, connected: true });
  eTest();
}

function eEditKey() {
  const c = eGet() || {};
  openSheet(`<h2>ElevenLabs</h2>
    ${c.api_key ? '<p class="muted">غيّر مفتاح API. المفتاح الجديد بيتخزن على الجهاز ده بس.</p><label>مفتاح API</label><input id="eKeyPaste2" type="password" dir="ltr" autocomplete="off" placeholder="الصق المفتاح الجديد">' : '<p class="muted">التوكن صلاحيته ساعة، وMONO بيجدده لوحده. لو التجديد فشل، اربط من جديد.</p>'}
    <div class="row" style="margin-top:14px">${c.api_key ? '<button class="primary" data-eact="eSaveKey2">حفظ</button>' : '<button class="primary" data-eact="eReconnect">اربط من جديد</button>'}<button data-act="close">إلغاء</button></div>`);
}

function eSaveKey2() {
  const el = $('#eKeyPaste2');
  const key = (el && el.value || '').replace(/\s/g, '');
  if (!key || key.length < 20) return toast(E_ERR.keybad);
  eSave({ api_key: key, access_token: '', refresh_token: '', expires_at: 0, connected: true });
  if (typeof closeSheet === 'function') closeSheet(); else $('#modal').classList.add('hidden');
  eTest();
}

function eOff() {
  eForget();
  eClearStatus();
  toast('اتقطع الربط بـElevenLabs');
  if (typeof render === 'function' && S.tab === 'settings') render();
}

/* ---------- الأحداث ---------- */
document.addEventListener('click', e => {
  const el = e.target.closest('[data-eact]');
  if (!el) return;
  const act = el.dataset.eact;
  if (act === 'eConnect' || act === 'eReconnect') { if (act === 'eReconnect') $('#modal').classList.add('hidden'); eConnect(); }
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

/* الرجوع من OAuth: بنشتغل قبل ما app.js يرسم، وبعد الرسم بنحدّث الشاشة */
window.addEventListener('load', () => { eHandleReturn(); });
