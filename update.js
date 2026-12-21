'use strict';
/* ---------- التحديث من غير refresh يدوي ----------
   المشكلة: بعد أي نشر جديد، الصفحة المفتوحة بتفضل شغالة بالنسخة القديمة
   لحد ما المستخدم يعمل refresh بنفسه (حصلت مرتين: ElevenLabs وبعدها Pixabay).
   الحل هنا:
   1) الـservice worker بيبلّغ الصفحات المفتوحة أول ما يفعّل نسخة جديدة.
   2) الصفحة بتسأل version.json كل دقيقة (ومن غير كاش) وتقارنه بالنسخة اللي شغالة.
   3) لما يظهر فرق، بيطلع شريط صغير «في نسخة جديدة — تحديث» بدوسة واحدة،
      وبيعمل تحديث تلقائي لو مفيش إدخال جاري ولا نافذة مفتوحة (مع حد أقصى مرتين
      عشان مايحصلش لوب لو النشر ناقص).
   ملاحظة للنشر: version.json و CACHE في sw.js لازم يتغيّروا مع كل نسخة. */

const UPD_JSON = 'version.json';
const UPD_EVERY = 60 * 1000;      /* فحص كل دقيقة والصفحة مفتوحة */
const UPD_AUTO_DELAY = 3000;      /* مهلة قصيرة قبل التحديث التلقائي */
const UPD_RETRY = 10000;          /* إعادة محاولة لما يكون فيه إدخال جاري */
const UPD_MAX_AUTO = 2;           /* حد أقصى للتحديث التلقائي لكل نسخة */
const UPD_TRIES = 'mono_upd_tries_';

let updSeen = '';                 /* النسخة الجديدة اللي عرفناها */
let updSnap = new WeakMap();      /* قيمة كل خانة وقت الرسم — عشان نفرّق بين نص مكتوب ومحتوى جاهز */
let updAutoTimer = null;
let updScheduled = false;
let updReg = null;

function updCurrent() { return String(window.__IV || ''); }

function updBar() {
  let el = document.getElementById('upBar');
  if (el) return el;
  el = document.createElement('div');
  el.id = 'upBar';
  el.className = 'up-bar hidden';
  el.setAttribute('role', 'status');
  el.setAttribute('aria-live', 'polite');
  el.innerHTML = '<span id="upTxt">في نسخة جديدة — تحديث</span><button type="button" id="upBtn">تحديث</button>';
  document.body.appendChild(el);
  const b = el.querySelector('#upBtn');
  if (b) b.addEventListener('click', () => updReload());
  return el;
}

function updText(t) {
  const el = document.getElementById('upTxt');
  if (el) el.textContent = t;
}

function updShow(v) {
  updSeen = v;
  const el = updBar();
  el.classList.remove('hidden');
  updText('في نسخة جديدة — تحديث');
  updAuto();
}

function updHide() {
  const el = document.getElementById('upBar');
  if (el) el.classList.add('hidden');
  updSeen = '';
  updScheduled = false;
  clearTimeout(updAutoTimer);
}

function updTries(v) {
  try { return Number(sessionStorage.getItem(UPD_TRIES + v) || 0); } catch (e) { return 0; }
}

/* هل التحديث التلقائي آمن؟ لازم مفيش إدخال جاري ولا نافذة مفتوحة ولا مهمة شغالة */
function updSafe() {
  if (document.visibilityState && document.visibilityState !== 'visible') return false;
  /* ممنوع التحديث التلقائي واحنا جوه لعبة شغالة — بيقفل المرحلة على اللاعب */
  if (window.__monoPlaying && window.__monoPlaying()) return false;
  const a = document.activeElement;
  if (a) {
    const tag = (a.tagName || '').toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || a.isContentEditable) return false;
  }
  const modal = document.getElementById('modal');
  if (modal && !modal.classList.contains('hidden')) return false;
  try {
    if (typeof S !== 'undefined' && S && Array.isArray(S.tasks) && S.tasks.some(t => t.status === 'running')) return false;
  } catch (e) {}
  if (updFieldDirty()) return false;
  return true;
}

/* خانة اتغيّرت عن قيمتها وقت الرسم = المستخدم بيكتب فيها ولسه محفظش */
function updFieldDirty() {
  try {
    const fields = document.querySelectorAll('#view input, #view textarea');
    for (let i = 0; i < fields.length; i++) {
      const f = fields[i];
      const type = (f.type || '').toLowerCase();
      if (type === 'hidden' || type === 'checkbox' || type === 'radio' || type === 'range' || type === 'file' || type === 'button' || type === 'submit') continue;
      const val = String(f.value == null ? '' : f.value);
      if (!updSnap.has(f)) { if (val.trim()) return true; continue; }
      if (val !== updSnap.get(f)) return true;
    }
  } catch (e) {}
  return false;
}

/* بناخد صورة لقيم الخانات بعد كل رسم للشاشة */
function updSnapshot() {
  try {
    const fields = document.querySelectorAll('#view input, #view textarea');
    for (let i = 0; i < fields.length; i++) updSnap.set(fields[i], String(fields[i].value == null ? '' : fields[i].value));
  } catch (e) {}
}

function updWatchView() {
  const view = document.getElementById('view');
  if (!view || typeof MutationObserver !== 'function') return;
  let t = null;
  try {
    new MutationObserver(() => {
      clearTimeout(t);
      t = setTimeout(updSnapshot, 250);
    }).observe(view, { childList: true, subtree: true });
  } catch (e) {}
}

function updReload() {
  try {
    const v = updSeen || updCurrent();
    sessionStorage.setItem(UPD_TRIES + v, String(updTries(v) + 1));
  } catch (e) {}
  /* ?u= بيضمن إن index.html نفسه ييجي من الشبكة مش من كاش المتصفح */
  let url = location.href;
  try {
    const u = new URL(location.href);
    u.searchParams.set('u', String(Date.now()));
    url = u.toString();
  } catch (e) {}
  try { location.replace(url); } catch (e) { location.reload(); }
}

function updAuto() {
  clearTimeout(updAutoTimer);
  if (!updSeen) return;
  if (updTries(updSeen) >= UPD_MAX_AUTO) return;   /* جرّبنا كفاية — الشريط يكفي */
  if (updScheduled && updSafe()) return;
  updScheduled = true;
  updAutoTimer = setTimeout(() => {
    if (!updSeen) { updScheduled = false; return; }
    if (updSafe()) {
      updText('في نسخة جديدة — بنحدّث…');
      setTimeout(updReload, 900);
      return;
    }
    updScheduled = false;
    updText('في نسخة جديدة — تحديث');
    updAutoTimer = setTimeout(updAuto, UPD_RETRY);
  }, UPD_AUTO_DELAY);
}

async function updCheck() {
  if (!UPD_JSON) return;
  if (updReg) { try { await updReg.update(); } catch (e) {} }
  let v = '';
  try {
    const res = await fetch(UPD_JSON + '?t=' + Date.now(), { cache: 'no-store' });
    if (!res.ok) return;
    const d = await res.json();
    v = String((d && d.v) || '');
  } catch (e) { return; }
  if (!v) return;
  if (v === updCurrent()) { updHide(); return; }
  if (v !== updSeen) updShow(v);
}

function updWatch() {
  if (!('serviceWorker' in navigator)) return;
  try {
    navigator.serviceWorker.addEventListener('message', e => {
      const d = e.data || {};
      if (d.type === 'mono-updated') updCheck();
    });
    navigator.serviceWorker.ready.then(reg => { updReg = reg; }).catch(() => {});
  } catch (e) {}
}

function updStart() {
  updWatch();
  updWatchView();
  updSnapshot();
  updCheck();
  setInterval(() => { if (document.visibilityState === 'visible') updCheck(); }, UPD_EVERY);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') updCheck();
  });
}

if (document.readyState === 'complete') setTimeout(updStart, 800);
else window.addEventListener('load', () => setTimeout(updStart, 800));
