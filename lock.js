'use strict';
/* ---------- قفل PIN اختياري لـMONO ----------
   الـPIN من 4 لـ6 أرقام، وبيتخزن hash (SHA-256 + salt) في localStorage — مش نص صريح.
   القفل مقفول افتراضي، ومابيتفعّلش غير لما المستخدم يشغّله بنفسه من الإعدادات.
   شاشة القفل بتظهر قبل أي حاجة تانية (index.html بيحط data-lock على <html> قبل الرسم
   لو القفل مفعّل، والستايل بيخفي التطبيق ويظهر الشاشة).
   «نسيت الـPIN» بيمسح القفل بس — أي مفتاح أو إعداد تاني في localStorage مابيتلمسش.
   الفتح بيفضل لحد ما التطبيق يتقفل (sessionStorage)، فإعادة تحميل الصفحة مش بتطلب PIN تاني. */

const LOCK_STORE = 'mono_lock_v1';
const LOCK_SESSION = 'mono_lock_ok';
const LOCK_ITER = 1500;   /* تكرار الهاش عشان تخمين 4 أرقام يبقى أبطأ */

function lockLoad() {
  try {
    const s = JSON.parse(localStorage.getItem(LOCK_STORE) || 'null');
    if (!s || !s.on || !s.hash || !s.salt) return null;
    return s;
  } catch (e) { return null; }
}
function lockOn() { return !!lockLoad(); }
function lockSave(rec) {
  try { localStorage.setItem(LOCK_STORE, JSON.stringify(rec)); } catch (e) {}
}
function lockClear() {
  try { localStorage.removeItem(LOCK_STORE); } catch (e) {}
  try { sessionStorage.removeItem(LOCK_SESSION); } catch (e) {}
  try { document.documentElement.removeAttribute('data-lock'); } catch (e) {}
}
function lockUnlocked() {
  const s = lockLoad();
  if (!s) return true;
  try { return sessionStorage.getItem(LOCK_SESSION) === s.hash; } catch (e) { return false; }
}

function lockHex(buf) {
  const b = new Uint8Array(buf);
  let out = '';
  for (let i = 0; i < b.length; i++) out += ('0' + b[i].toString(16)).slice(-2);
  return out;
}
function lockRandomHex(n) {
  const b = new Uint8Array(n);
  crypto.getRandomValues(b);
  return lockHex(b.buffer);
}
function lockCryptoOk() {
  return !!(typeof crypto !== 'undefined' && crypto.subtle && crypto.getRandomValues);
}

/* SHA-256(salt + ':' + pin) مكرر LOCK_ITER مرة — نفس المدخلات بتطلع نفس الهاش */
async function lockHash(pin, salt, iter) {
  const enc = new TextEncoder();
  let data = enc.encode(String(salt) + ':' + String(pin));
  const n = Number(iter) || LOCK_ITER;
  let digest = await crypto.subtle.digest('SHA-256', data);
  for (let i = 1; i < n; i++) {
    const prev = new Uint8Array(digest);
    const merged = new Uint8Array(prev.length + 1);
    merged.set(prev, 0);
    merged[prev.length] = i & 255;
    digest = await crypto.subtle.digest('SHA-256', merged);
  }
  return lockHex(digest);
}

function lockPinOk(pin) { return /^\d{4,6}$/.test(String(pin || '')); }

async function lockMake(pin) {
  const salt = lockRandomHex(16);
  const hash = await lockHash(pin, salt, LOCK_ITER);
  return { v: 1, on: true, salt, hash, iter: LOCK_ITER, len: String(pin).length, at: Date.now() };
}

async function lockVerify(pin) {
  const s = lockLoad();
  if (!s) return true;
  const h = await lockHash(pin, s.salt, s.iter || LOCK_ITER);
  return h === s.hash;
}

/* ---------- شاشة القفل ---------- */
function lockScreenInit() {
  const box = document.getElementById('lockScreen');
  if (!box) return;
  const input = document.getElementById('lockPin');
  const go = document.getElementById('lockGo');
  const err = document.getElementById('lockErr');
  const forgot = document.getElementById('lockForgot');
  if (!lockOn()) { document.documentElement.removeAttribute('data-lock'); return; }

  document.documentElement.setAttribute('data-lock', '1');
  const show = msg => { if (err) { err.textContent = msg || ''; err.style.display = msg ? '' : 'none'; } };
  show('');

  const submit = async () => {
    const pin = input ? String(input.value || '').replace(/\D/g, '') : '';
    if (!lockPinOk(pin)) { show('الـPIN من 4 لـ6 أرقام.'); return; }
    if (!lockCryptoOk()) { show('القفل محتاج متصفح حديث — افتح التطبيق على https أو من ملف محلي في Chrome.'); return; }
    if (go) go.disabled = true;
    show('بتحقق…');
    let ok = false;
    try { ok = await lockVerify(pin); } catch (e) { ok = false; }
    if (go) go.disabled = false;
    if (ok) {
      const s = lockLoad();
      try { sessionStorage.setItem(LOCK_SESSION, (s && s.hash) || '1'); } catch (e) {}
      document.documentElement.removeAttribute('data-lock');
      if (input) input.value = '';
      show('');
    } else {
      show('الـPIN غلط. جرّب تاني.');
      if (input) { input.value = ''; input.focus(); }
    }
  };

  if (go) go.addEventListener('click', submit);
  if (input) {
    input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
    input.addEventListener('input', () => { input.value = String(input.value || '').replace(/\D/g, '').slice(0, 6); });
    setTimeout(() => { try { input.focus(); } catch (e) {} }, 150);
  }
  if (forgot) forgot.addEventListener('click', () => {
    if (!confirm('نسيت الـPIN؟ هيتمسح القفل بس، ومفاتيحك وإعداداتك بتفضل زي ما هي.')) return;
    lockClear();
    document.documentElement.removeAttribute('data-lock');
    if (typeof toast === 'function') toast('اتمسح القفل — التطبيق مفتوح');
  });
}

/* ---------- كارت الإعدادات ---------- */
function lockCard() {
  const on = lockOn();
  const s = lockLoad() || {};
  return `<div class="card g-card">
    <div class="row between"><h3>القفل</h3><span class="g-dot${on ? ' on' : ''}"></span></div>
    ${on
      ? `<p class="muted">القفل مفعّل — PIN من ${esc(String(s.len || 4))} أرقام${s.at ? '، اتظبط ' + lockAgo(s.at) : ''}. بيتطلب أول ما التطبيق يفتح، والفتح بيفضل لحد ما تقفله.</p>
         <div class="row"><button data-lact="lockChange">تغيير الـPIN</button><button class="danger" data-lact="lockOff">إطفاء القفل</button></div>`
      : `<p class="muted">تقدر تقفل التطبيق بـPIN من 4 لـ6 أرقام. الـPIN بيتخزن مشفّر (SHA-256 + salt) على الجهاز، مش نص صريح، ومحدش يقدر يقراه من هنا.</p>
         <div class="row" style="margin-top:10px"><button class="primary" data-lact="lockOn">تشغيل قفل PIN</button></div>
         <p class="muted" style="margin:10px 0 0">القفل مقفول افتراضي ومش هيتفعّل غير لما تشغّله بنفسك. لو نسيته: زرار «نسيت الـPIN؟» في شاشة القفل بيمسح القفل بس — مفاتيحك وإعداداتك بتفضل زي ما هي.</p>`}
    <div id="lockStatus">${lockStatusMarkup()}</div>
  </div>`;
}

function lockAgo(ts) {
  const m = Math.max(0, Math.round((Date.now() - ts) / 60000));
  if (m < 1) return 'دلوقتي';
  if (m < 60) return 'من ' + m + ' دقيقة';
  const h = Math.round(m / 60);
  if (h < 24) return 'من ' + h + ' ساعة';
  return 'من ' + Math.round(h / 24) + ' يوم';
}

/* حالة قصيرة تظهر جوه الكارت بعد أي فعل */
let lockMsg = null;
function lockStatusMarkup() {
  if (!lockMsg) return '';
  return `<div class="t-status t-status-${lockMsg.kind}" role="${lockMsg.kind === 'error' ? 'alert' : 'status'}"><p>${esc(lockMsg.message)}</p></div>`;
}
function lockSay(message, kind) {
  lockMsg = { message: String(message || ''), kind: kind || 'error' };
  const el = document.getElementById('lockStatus');
  if (el) el.innerHTML = lockStatusMarkup();
  else if (typeof render === 'function' && S.tab === 'settings') render();
}
function lockForgetMsg() { lockMsg = null; }

/* ---------- الأفعال ---------- */
function lockForm(title, fields, submitAct) {
  openSheet(`<h2>${esc(title)}</h2>
    ${fields}
    <div class="row" style="margin-top:14px"><button class="primary" data-lact="${submitAct}">حفظ</button><button data-act="close">إلغاء</button></div>
    <div id="lockFormErr" class="lock-err" style="display:none"></div>`);
}

function lockFormErr(msg) {
  const el = document.getElementById('lockFormErr');
  if (!el) return;
  el.textContent = msg || '';
  el.style.display = msg ? '' : 'none';
}

function lockDigits(id) {
  const el = document.getElementById(id);
  return String((el && el.value) || '').replace(/\D/g, '');
}

function lockEnableForm() {
  lockForm('تشغيل قفل PIN',
    `<p class="muted">اختار PIN من 4 لـ6 أرقام. خليه حاجة تفتكرها — مفيش استرجاع، بس فيه «نسيت الـPIN؟» بيمسح القفل.</p>
     <label>الـPIN</label><input id="lkNew" type="password" inputmode="numeric" autocomplete="new-password" maxlength="6" dir="ltr" placeholder="4–6 أرقام">
     <label>تأكيد الـPIN</label><input id="lkNew2" type="password" inputmode="numeric" autocomplete="new-password" maxlength="6" dir="ltr" placeholder="نفس الأرقام">`,
    'lockDoEnable');
}

async function lockDoEnable() {
  const a = lockDigits('lkNew'), b = lockDigits('lkNew2');
  if (!lockPinOk(a)) return lockFormErr('الـPIN من 4 لـ6 أرقام.');
  if (a !== b) return lockFormErr('التأكيد مش مطابق.');
  if (!lockCryptoOk()) return lockFormErr('القفل محتاج متصفح حديث — افتح التطبيق على https أو من ملف محلي في Chrome.');
  lockFormErr('');
  try {
    lockSave(await lockMake(a));
    closeSheet();
    lockMsg = { message: 'القفل اتفعّل ✓ — هيظهر PIN أول ما التطبيق يفتح تاني.', kind: 'ok' };
    if (typeof render === 'function' && S.tab === 'settings') render();
  } catch (e) {
    lockFormErr('تعذر تفعيل القفل: ' + (e.message || e));
  }
}

function lockChangeForm() {
  lockForm('تغيير الـPIN',
    `<p class="muted">اكتب الـPIN الحالي، وبعدين الجديد مرتين.</p>
     <label>الـPIN الحالي</label><input id="lkCur" type="password" inputmode="numeric" autocomplete="off" maxlength="6" dir="ltr">
     <label>الـPIN الجديد</label><input id="lkNew" type="password" inputmode="numeric" autocomplete="new-password" maxlength="6" dir="ltr" placeholder="4–6 أرقام">
     <label>تأكيد الجديد</label><input id="lkNew2" type="password" inputmode="numeric" autocomplete="new-password" maxlength="6" dir="ltr">`,
    'lockDoChange');
}

async function lockDoChange() {
  const cur = lockDigits('lkCur'), a = lockDigits('lkNew'), b = lockDigits('lkNew2');
  if (!lockPinOk(a)) return lockFormErr('الـPIN الجديد من 4 لـ6 أرقام.');
  if (a !== b) return lockFormErr('تأكيد الـPIN الجديد مش مطابق.');
  lockFormErr('بتحقق…');
  let ok = false;
  try { ok = await lockVerify(cur); } catch (e) { ok = false; }
  if (!ok) return lockFormErr('الـPIN الحالي غلط.');
  try {
    lockSave(await lockMake(a));
    try { sessionStorage.removeItem(LOCK_SESSION); } catch (e) {}
    closeSheet();
    lockMsg = { message: 'اتغيّر الـPIN ✓', kind: 'ok' };
    if (typeof render === 'function' && S.tab === 'settings') render();
  } catch (e) {
    lockFormErr('تعذر تغيير الـPIN: ' + (e.message || e));
  }
}

function lockOffForm() {
  lockForm('إطفاء القفل',
    `<p class="muted">اكتب الـPIN الحالي عشان تقفل القفل. مفاتيحك وإعداداتك مش هتتأثر.</p>
     <label>الـPIN الحالي</label><input id="lkCur" type="password" inputmode="numeric" autocomplete="off" maxlength="6" dir="ltr">`,
    'lockDoOff');
}

async function lockDoOff() {
  const cur = lockDigits('lkCur');
  if (!lockPinOk(cur)) return lockFormErr('اكتب الـPIN (4 لـ6 أرقام).');
  lockFormErr('بتحقق…');
  let ok = false;
  try { ok = await lockVerify(cur); } catch (e) { ok = false; }
  if (!ok) return lockFormErr('الـPIN غلط.');
  lockClear();
  closeSheet();
  lockMsg = { message: 'اتطفى القفل ✓ — التطبيق بقى يفتح من غير PIN.', kind: 'ok' };
  if (typeof render === 'function' && S.tab === 'settings') render();
}

document.addEventListener('click', e => {
  const el = e.target.closest('[data-lact]');
  if (!el) return;
  const act = el.dataset.lact;
  if (act === 'lockOn') { lockForgetMsg(); lockEnableForm(); }
  else if (act === 'lockDoEnable') lockDoEnable();
  else if (act === 'lockChange') { lockForgetMsg(); lockChangeForm(); }
  else if (act === 'lockDoChange') lockDoChange();
  else if (act === 'lockOff') { lockForgetMsg(); lockOffForm(); }
  else if (act === 'lockDoOff') lockDoOff();
});

lockScreenInit();
