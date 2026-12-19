'use strict';
/* ---------- ربط Trello داخل MONO ----------
   الربط الأساسي بضغطة واحدة (Trello 1/authorize → توكن في الـfragment)،
   واللصق اليدوي لسه موجود كطريقة تانية (مفيش سيرفر ولا client secret).
   المفتاح والتوكن بيتخزنوا على الجهاز بس، ومش بيدخلوا في أي تصدير ولا نسخة احتياطية. */

const T_STORE = 'mono_trello_v1';
const T_STATUS_STORE = 'mono_trello_status_v1';
const T_API = 'https://api.trello.com/1';
/* مفتاح تطبيق MONO المسجل في Power-Up Admin — مفتاح عام (Trello بيسمح إنه يبقى في الكود)،
   والسر مش موجود هنا خالص. الأصل المسجل في التطبيق هو https://marwanmetowlly.github.io */
const T_APP_KEY = 'd3271ef3397faee7f007c734adb2572e';
/* مفاتيح تطبيق MONO القديمة: أي ربط محفوظ بيها بقى لاغي، فبيتمسح لوحده عند الفتح */
const T_RETIRED_KEYS = ['a6d8164249960a50904cd9a974854cb2'];
const T_AUTH = 'https://trello.com/1/authorize';
const T_RETURN = 'https://marwanmetowlly.github.io/MONO/';
const T_ERR = {
  offline: 'تعذر الاتصال بـTrello. اتأكد من النت أو جرّب بعد شوية.',
  auth: 'تريلو رفض الطلب (401/403). راجع إن الـAPI key والـToken في الخانتين الصح، وإن التوكن لسه ساري والحساب مسموح له.',
  rate: 'طلبات كتير على Trello في وقت قصير. استنى دقيقة وجرب تاني.',
  gone: 'الحاجة دي مش موجودة في Trello — ممكن اتشالت أو الحساب مالوش صلاحية عليها.',
  empty: 'لسه مش متظبط: اكتب المفتاح والتوكن الأول.',
  emptyKey: 'خانة API key فاضية. الصق المفتاح فيها الأول.',
  emptyToken: 'خانة Token فاضية. الصق التوكن في خانة اللصق نفسها.',
  detect: 'ماقدرتش أتعرف على API key. الصق المفتاح والتوكن في خانة واحدة وبينهم مسافة أو سطر جديد، أو الصق كل قيمة لوحدها.',
  reject: 'Trello رفض التعديل. اتأكد من البيانات المطلوبة، وإن التوكن صلاحيته تعديل مش قراءة بس.',
  readonly: 'التوكن اللي مربوط صلاحيته قراءة بس، فالتعديل مش هيشتغل. اعمل توكن جديد من trello.com/app-key بصلاحية Read and Write والصقه في الإعدادات.'
};

let tConn = null;
let tPendingCredentials = { key: '', token: '' };

function tLoad() {
  try {
    const s = JSON.parse(localStorage.getItem(T_STORE) || 'null');
    if (!s) return null;
    const key = tCleanSecret(s.key), token = tCleanSecret(s.token);
    if (!key || !token) return null;
    if (T_RETIRED_KEYS.indexOf(key) !== -1) { try { localStorage.removeItem(T_STORE); } catch (e) {} return null; }
    if (key !== s.key || token !== s.token) {
      const clean = Object.assign({}, s, { key, token });
      try { localStorage.setItem(T_STORE, JSON.stringify(clean)); } catch (e) {}
      return clean;
    }
    return s;
  } catch (e) { return null; }
}
function tSave(c) {
  const clean = Object.assign({}, c || {}, { key: tCleanSecret(c && c.key), token: tCleanSecret(c && c.token) });
  tConn = clean;
  try { localStorage.setItem(T_STORE, JSON.stringify(clean)); } catch (e) {}
}
function tForget() { tConn = null; try { localStorage.removeItem(T_STORE); } catch (e) {} }
function tReady() { if (!tConn) tConn = tLoad(); return !!(tConn && tConn.key && tConn.token && tConn.connected !== false); }
function tCleanSecret(value) { return String(value || '').replace(/[\s\u200B-\u200D\uFEFF]/g, ''); }
function tLoadStatus() {
  try {
    const s = JSON.parse(localStorage.getItem(T_STATUS_STORE) || 'null');
    if (!s || typeof s.message !== 'string' || !s.message) return null;
    return { message: s.message, kind: ['ok', 'info'].includes(s.kind) ? s.kind : 'error' };
  } catch (e) { return null; }
}
function tStatusMarkup() {
  const s = tLoadStatus();
  if (!s) return '';
  const role = s.kind === 'error' ? 'alert' : 'status';
  const live = s.kind === 'error' ? 'assertive' : 'polite';
  return `<div class="t-status t-status-${s.kind}" role="${role}" aria-live="${live}"><p>${esc(s.message)}</p><button type="button" data-tact="tDismissStatus" aria-label="إخفاء رسالة Trello">إخفاء الرسالة</button></div>`;
}
function tSetStatus(message, kind) {
  const s = { message: String(message || ''), kind: kind || 'error' };
  try { localStorage.setItem(T_STATUS_STORE, JSON.stringify(s)); } catch (e) {}
  const el = $('#tStatus');
  if (el) el.innerHTML = tStatusMarkup();
}
function tClearStatus() {
  try { localStorage.removeItem(T_STATUS_STORE); } catch (e) {}
  const el = $('#tStatus');
  if (el) el.innerHTML = '';
}
function tMaskSecret(value) {
  const s = tCleanSecret(value);
  return !s ? 'لسه مش موجود' : s.length <= 8 ? '••••••••' : s.slice(0, 4) + '…' + s.slice(-4);
}
function tCredentialPreviewMarkup() {
  const saved = tLoad();
  const hasDraft = !!(tPendingCredentials.key || tPendingCredentials.token);
  const key = hasDraft ? tPendingCredentials.key : (saved && saved.key);
  const token = hasDraft ? tPendingCredentials.token : (saved && saved.token);
  if (!key && !token) return '<p class="muted" id="tCredentialPreview">الصق المفتاح أو التوكن هنا، وهقولك إيه اللي اتعرف.</p>';
  const label = hasDraft ? 'القيم اللي اتعرفت، لسه مش محفوظة:' : 'القيم المحفوظة على الجهاز:';
  return `<div class="t-credential-preview" id="tCredentialPreview"><p class="muted">${label}</p><p>API key: <code dir="ltr">${esc(tMaskSecret(key))}</code></p><p>Token: <code dir="ltr">${esc(tMaskSecret(token))}</code></p></div>`;
}
function tStorePastedValues(text) {
  const parts = String(text || '').trim().split(/\s+/).map(tCleanSecret).filter(Boolean);
  if (!parts.length) return;
  const keyIndex = parts.findIndex(v => /^[a-f0-9]{32}$/i.test(v));
  if (keyIndex >= 0) {
    tPendingCredentials.key = parts[keyIndex];
    const otherParts = parts.filter((_, i) => i !== keyIndex);
    if (otherParts.length) tPendingCredentials.token = otherParts.join('');
  } else if (parts.length === 1) {
    tPendingCredentials.token = parts[0];
  } else {
    tSetStatus(T_ERR.detect, 'error');
    return;
  }
  const el = $('#tCredentialPreview');
  if (el) el.outerHTML = tCredentialPreviewMarkup();
  const pasteInput = $('#tCredentialPaste');
  if (pasteInput) pasteInput.value = '';
}
function tDraftCredentials() {
  const saved = tLoad();
  return {
    key: tCleanSecret(tPendingCredentials.key || (saved && saved.key)),
    token: tCleanSecret(tPendingCredentials.token || (saved && saved.token))
  };
}
function tUser() { const c = tConn || tLoad(); return (c && c.username) || ''; }
/* صلاحية التعديل: بنعرفها من Trello نفسه وقت الربط، ولو لسه مش معروفة بنفترض إنها موجودة */
function tCanWrite() { const c = tConn || tLoad(); return !!(c && c.perm && c.perm.write === false ? false : true); }
function tPermKnown() { const c = tConn || tLoad(); return !!(c && c.perm); }

/* أي نداء لـTrello — المفتاح والتوكن بيروحوا مع الطلب، والأخطاء بتترجم للعربي
   opts.method: GET (الافتراضي) أو POST/PUT — والتعديل بيروح في جسم الطلب JSON */
async function tApi(path, params, opts, credentials) {
  const c = credentials || (tReady() ? tConn : null);
  if (!c || !c.key || !c.token) throw new Error(!c || !c.key ? T_ERR.emptyKey : T_ERR.emptyToken);
  const o = opts || {};
  const u = new URL(T_API + path);
  u.searchParams.set('key', c.key);
  u.searchParams.set('token', c.token);
  if (params) Object.keys(params).forEach(k => { if (params[k] != null) u.searchParams.set(k, params[k]); });
  const init = { method: o.method || 'GET' };
  if (o.json) { init.headers = { 'Content-Type': 'application/json' }; init.body = JSON.stringify(o.json); }
  let res;
  try { res = await fetch(u.toString(), init); } catch (e) { throw new Error(T_ERR.offline); }
  if (res.status === 401 || res.status === 403) throw new Error(T_ERR.auth);
  if (res.status === 429) throw new Error(T_ERR.rate);
  if (res.status === 404) throw new Error(T_ERR.gone);
  if (res.status === 400) throw new Error(T_ERR.reject);
  if (!res.ok) throw new Error('Trello رجّع خطأ (' + res.status + '). جرب تاني.');
  if (res.status === 204) return null;
  try { return await res.json(); } catch (e) { return null; }
}

/* بنسأل Trello عن صلاحيات التوكن نفسه (قراءة/تعديل) وانتهاء صلاحيته */
async function tCheckPerm() {
  if (!tReady()) return null;
  try {
    const tk = await tApi('/tokens/' + encodeURIComponent(tConn.token), { fields: 'permissions,dateExpires' });
    const perms = (tk && tk.permissions) || [];
    const write = perms.some(p => p && p.write);
    tSave(Object.assign({}, tConn, { perm: { write, dateExpires: (tk && tk.dateExpires) || null } }));
    return write;
  } catch (e) { return null; }
}

/* ---------- ربط بضغطة واحدة ----------
   الزرار بيوديك على صفحة تفويض Trello، وهناك تضغط Allow. تريلو بترجع للـreturn_url
   والتوكن بيوصل في الـfragment (#token=...)، فالموقع بياخده ويخزنه لوحده — مفيش نسخ ولا لصق. */
function tAuthorizeUrl() {
  const u = new URL(T_AUTH);
  u.searchParams.set('expiration', 'never');
  u.searchParams.set('scope', 'read,write');
  u.searchParams.set('response_type', 'token');
  u.searchParams.set('callback_method', 'fragment');
  u.searchParams.set('name', 'MONO');
  u.searchParams.set('key', T_APP_KEY);
  u.searchParams.set('return_url', T_RETURN);
  return u.toString();
}
function tStartAuth() {
  tSetStatus('بفتح صفحة تريلو… اضغط Allow وهترجع هنا لوحدك.', 'info');
  location.href = tAuthorizeUrl();
}
async function tHandleAuthReturn() {
  const h = String(location.hash || '');
  if (!/(^|[#&])(token|error)=/.test(h)) return false;
  const p = new URLSearchParams(h.slice(1));
  const token = tCleanSecret(p.get('token') || '');
  const err = p.get('error') || '';
  try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {}
  if (!token) {
    tSetStatus('الربط اتلغى من صفحة تريلو' + (err ? ' (' + err + ')' : '') + '. جرّب الزرار تاني.', 'error');
    render();
    return true;
  }
  tSave({ key: T_APP_KEY, token, username: '', name: '', connected: false });
  try {
    const me = await tApi('/members/me', { fields: 'fullName,username' }, null, { key: T_APP_KEY, token });
    tSave({ key: T_APP_KEY, token, username: (me && me.username) || '', name: (me && me.fullName) || '', connected: true });
    const write = await tCheckPerm();
    tPendingCredentials = { key: '', token: '' };
    tSetStatus('اتربط حساب تريلو' + ((me && me.username) ? ' @' + me.username : '') + ' ✓' + (write === false ? ' — قراءة بس، مش تعديل.' : ' — قراءة وتعديل.') + ' خلاص، مفيش حاجة تتعمل تاني.', write === false ? 'info' : 'ok');
    logEvt('ربط Trello بضغطة', (me && me.username) || '', true);
  } catch (e) {
    tSave({ key: T_APP_KEY, token, username: '', name: '', connected: false });
    tSetStatus('وصل التوكن بس Trello رفضه: ' + e.message, 'error');
    logEvt('ربط Trello بضغطة', e.message, false);
  }
  render();
  return true;
}

/* كارت Trello في الإعدادات */
function trelloCard() {
  const on = tReady();
  const u = tUser();
  const perm = (tConn || tLoad() || {}).perm;
  if (on) return `<div class="card g-card">
    <div class="row between"><h3>Trello (بوردات المحتوى)</h3><span class="g-dot on"></span></div>
    <p class="muted">متصل${u ? ' بحساب <b dir="ltr">@' + esc(u) + '</b>' : ''}. MONO بيقرا بورداتك وقوايمها وكروتها، والمفتاح والتوكن متخزنين على الجهاز ده بس.</p>
    <div class="row"><button class="primary" data-tact="tBoards">افتح بورداتي</button><button data-tact="tTest">اختبر الاتصال</button><button data-tact="tEdit">تغيير المفتاح</button><button class="danger" data-tact="tOff">قطع الربط</button></div>
    <p class="muted" style="margin:10px 0 0">${perm && perm.write === false ? 'التوكن ده صلاحيته <b>قراءة بس</b>، فالتعديل متوقف لحد ما تربط توكن فيه Read and Write.' : 'الصلاحية: <b>قراءة وتعديل</b> — تعدّل نص الكارت، تنقله لقايمة، وتضيف كارت جديد. المسح مش موجود.'}${perm && perm.dateExpires ? ' التوكن بينتهي ' + tDate(perm.dateExpires) + '.' : ''}</p>
    <div class="t-credential-preview"><p class="muted">القيم المحفوظة على الجهاز:</p><p>API key: <code dir="ltr">${esc(tMaskSecret(tConn.key))}</code></p><p>Token: <code dir="ltr">${esc(tMaskSecret(tConn.token))}</code></p></div>
    <div id="tStatus">${tStatusMarkup()}</div>
  </div>`;
  return `<div class="card g-card">
    <div class="row between"><h3>Trello (بوردات المحتوى)</h3><span class="g-dot"></span></div>
    <p class="muted">اربط Trello بضغطة واحدة: الزرار هيوديك على صفحة تريلو، تضغط <b>Allow</b>، وترجع هنا لوحدك. مش هتنسخ ولا تلصق أي حاجة.</p>
    <div class="row" style="margin-top:12px"><button class="primary" data-tact="tAuth">اربط تريلو بضغطة واحدة</button></div>
    <p class="muted" style="margin:10px 0 0">لو تريلو طلب منك تسجل دخول، سجّل بحسابك العادي وبعدها اضغط Allow. الربط بيخلي MONO يقرا بورداتك وقوايمها وكروتها، والتوكن بيتخزن على الجهاز ده بس.</p>
    <details class="t-fallback" style="margin-top:12px"><summary>طريقة تانية (لصق مفتاح وتوكن)</summary>
      <label>مفتاح API أو Token</label><input id="tCredentialPaste" type="password" dir="ltr" autocomplete="off" placeholder="الصق المفتاح أو التوكن هنا">
      <p class="muted">الصق قيمة واحدة هنا، أو المفتاح والتوكن مع بعض وبينهم مسافة أو سطر جديد. المفتاح 32 خانة Hex، والتوكن أطول.</p>
      ${tCredentialPreviewMarkup()}
      <div class="row" style="margin-top:12px"><button data-tact="tSave">حفظ وربط</button><button data-tact="tTest">اختبر الاتصال</button></div>
    </details>
    <div id="tStatus">${tStatusMarkup()}</div>
  </div>`;
}

async function tConnect() {
  const { key, token } = tDraftCredentials();
  if (!key) return tSetStatus(T_ERR.emptyKey, 'error');
  if (!token) return tSetStatus(T_ERR.emptyToken, 'error');
  toast('بتأكد من الحساب…');
  tSave({ key, token, username: '', name: '', connected: false });
  try {
    const me = await tApi('/members/me', { fields: 'fullName,username' }, null, { key, token });
    tSave({ key, token, username: (me && me.username) || '', name: (me && me.fullName) || '', connected: true });
    const write = await tCheckPerm();
    const status = write === false ? 'اتصال Trello شغال، لكن التوكن قراءة بس. التعديل متوقف لحد ما تربط توكن بصلاحية Read and Write.' : 'الاتصال بـTrello شغال ✓ — قراءة وتعديل.';
    tPendingCredentials = { key: '', token: '' };
    tSetStatus(status, write === false ? 'info' : 'ok');
    logEvt('ربط Trello', ((me && me.username) || '') + (write === false ? ' — قراءة بس' : ''), true);
    render();
  } catch (e) {
    tSave({ key, token, username: '', name: '', connected: false });
    tPendingCredentials = { key: '', token: '' };
    tSetStatus(e.message, 'error');
    logEvt('ربط Trello', e.message, false);
    render();
  }
}

let tTestBusy = false;
async function tTestConnection(button) {
  if (tTestBusy) return;
  const stored = tLoad();
  const { key, token } = tDraftCredentials();
  if (!key) return tSetStatus(T_ERR.emptyKey, 'error');
  if (!token) return tSetStatus(T_ERR.emptyToken, 'error');

  tTestBusy = true;
  if (button) { button.disabled = true; button.dataset.oldText = button.textContent; button.textContent = 'بيختبر الاتصال…'; }
  try {
    const me = await tApi('/members/me', { fields: 'fullName,username' }, null, { key, token });
    const username = (me && me.username) ? ' @' + me.username : '';
    const matchesSaved = !!(stored && key === stored.key && token === stored.token);
    const status = matchesSaved ? 'الاتصال بـTrello شغال ✓' + username : 'الاتصال بالقيم اللي لصقتها شغال ✓' + username + '. لسه مش محفوظة، اضغط «حفظ وربط».';
    tSetStatus(status, 'ok');
    logEvt('اختبار اتصال Trello', (me && me.username) || 'الاتصال شغال', true);
    if (stored && key === stored.key && token === stored.token) {
      tSave(Object.assign({}, stored, { username: (me && me.username) || '', name: (me && me.fullName) || '', connected: true }));
      await tCheckPerm();
      tPendingCredentials = { key: '', token: '' };
      render();
    }
  } catch (e) {
    if (stored && key === stored.key && token === stored.token && (e.message === T_ERR.auth || e.message === T_ERR.gone)) {
      tSave(Object.assign({}, stored, { connected: false }));
      render();
    }
    tSetStatus(e.message, 'error');
    logEvt('اختبار اتصال Trello', e.message, false);
  } finally {
    tTestBusy = false;
    if (button && button.isConnected) { button.disabled = false; button.textContent = button.dataset.oldText || 'اختبر الاتصال'; }
  }
}

function tDisconnect() {
  if (!confirm('قطع الربط بـTrello؟ MONO مش هيقرا بورداتك لحد ما تربط تاني.')) return;
  const was = tUser();
  tPendingCredentials = { key: '', token: '' };
  tForget();
  logEvt('قطع ربط Trello', was, true);
  render(); toast('اتقطع الربط بـTrello');
}

/* بعد ما الصفحة تحمّل (app.js بيرسم في آخر ملفه) بنشوف لو راجعين من تريلو بتوكن */
if (document.readyState === 'complete') setTimeout(tHandleAuthReturn, 0);
else window.addEventListener('load', () => tHandleAuthReturn());

document.addEventListener('input', e => {
  if (!e.target || e.target.id !== 'tCredentialPaste') return;
  const value = e.target.value;
  e.target.value = '';
  tStorePastedValues(value);
});

document.addEventListener('paste', e => {
  const input = e.target;
  if (!input || input.id !== 'tCredentialPaste') return;
  e.preventDefault();
  const clip = e.clipboardData || window.clipboardData;
  tStorePastedValues(clip ? clip.getData('text') : '');
});

document.addEventListener('click', e => {
  const el = e.target.closest('[data-tact]');
  if (!el) return;
  const a = el.dataset.tact;
  if (a === 'tAuth') tStartAuth();
  else if (a === 'tSave') tConnect();
  else if (a === 'tTest') tTestConnection(el);
  else if (a === 'tDismissStatus') tClearStatus();
  else if (a === 'tOff') tDisconnect();
  else if (a === 'tEdit') {
    const current = tLoad();
    tPendingCredentials = { key: (current && current.key) || '', token: (current && current.token) || '' };
    tForget();
    render();
  }
  else if (a === 'tBoards') tBoardsSheet();
  else if (a === 'tBackCard') tCardSheet();
  else if (a === 'tCardEdit') tCardEditSheet();
  else if (a === 'tSaveCard') tSaveCardEdit();
  else if (a === 'tMove') tMoveSheet();
  else if (a === 'tDoMove') tMoveTo(el.dataset.id);
  else if (a === 'tNew') tNewCardSheet(el.dataset.id);
  else if (a === 'tSaveNew') tAddCard();
  else if (a === 'tBoard') tOpenBoard(el.dataset.id);
  else if (a === 'tCard') tOpenCard(el.dataset.id);
  else if (a === 'tBack') tBoardsSheet();
  else if (a === 'tBackBoard') tBoardSheet();
  else if (a === 'tRefresh') tBoardsSheet();
  else if (a === 'tClose') closeSheet();
  else if (a === 'tCopy') { if (tCur) copyText(tCur.text); }
  else if (a === 'tAttach') tAttachToTask();
});

/* ---------- البوردات ---------- */
let tBoards = [], tBoard = null, tCur = null;

function tDate(iso) {
  if (!iso) return '';
  const d = new Date(iso); if (isNaN(d)) return '';
  return d.toLocaleDateString('ar-EG', { day: 'numeric', month: 'short', year: 'numeric' });
}

async function tBoardsSheet() {
  if (!tReady()) return toast(T_ERR.empty);
  tBoard = null;
  openSheet(`<div class="row between"><h2>بوردات Trello</h2><span class="muted" dir="ltr">@${esc(tUser())}</span></div>
    <div id="tList" class="g-list"><div class="empty">بجيب بورداتك…</div></div>
    <div class="row" style="margin-top:12px"><button data-tact="tClose">إغلاق</button></div>`);
  try {
    await tCheckPerm();
    tBoards = await tApi('/members/me/boards', { fields: 'name,dateLastActivity,closed', filter: 'open' });
    tBoards = (tBoards || []).sort((a, b) => String(b.dateLastActivity || '').localeCompare(String(a.dateLastActivity || '')));
    paintBoards();
  } catch (e) {
    const el = $('#tList'); if (el) el.innerHTML = '<div class="err">' + esc(e.message) + '</div>';
    tSetStatus(e.message, 'error');
    logEvt('بوردات Trello', e.message, false);
  }
}

function paintBoards() {
  const el = $('#tList'); if (!el) return;
  if (!tBoards.length) { el.innerHTML = '<div class="empty">مفيش بوردات مفتوحة في الحساب ده.</div>'; return; }
  el.innerHTML = tBoards.map(b => `<div class="g-row">
      <div class="g-main"><div class="g-name" dir="auto">${esc(b.name || 'بورد')}</div>
        <div class="muted">${b.dateLastActivity ? 'آخر نشاط ' + tDate(b.dateLastActivity) : ''}</div></div>
      <button data-tact="tBoard" data-id="${esc(b.id)}">فتح</button>
    </div>`).join('');
}

/* ---------- بورد واحد: القوايم والكروت ---------- */
async function tOpenBoard(id) {
  openSheet(`<h2>بجيب البورد…</h2><div class="empty">لحظة</div>`);
  try {
    const b = await tApi('/boards/' + encodeURIComponent(id), { fields: 'name,desc,url' });
    const lists = await tApi('/boards/' + encodeURIComponent(id) + '/lists', { fields: 'name,pos', filter: 'open' });
    const cards = await tApi('/boards/' + encodeURIComponent(id) + '/cards', { fields: 'name,idList,pos,due,closed', filter: 'open' });
    tBoard = { b, lists: (lists || []).sort((x, y) => x.pos - y.pos), cards: cards || [] };
    logEvt('فتح بورد Trello', (b && b.name) || id, true);
    tBoardSheet();
  } catch (e) {
    openSheet(`<div class="err">${esc(e.message)}</div>
      <div class="row" style="margin-top:12px"><button data-tact="tBack">رجوع للبوردات</button><button data-tact="tClose">إغلاق</button></div>`);
    tSetStatus(e.message, 'error');
    logEvt('فتح بورد Trello', e.message, false);
  }
}

function tBoardSheet() {
  if (!tBoard) return tBoardsSheet();
  const b = tBoard.b || {}, lists = tBoard.lists || [], cards = tBoard.cards || [];
  const html = lists.map(l => {
    const inList = cards.filter(c => c.idList === l.id);
    return `<div class="t-list">
      <div class="t-list-h"><b dir="auto">${esc(l.name || 'قايمة')}</b><span class="row" style="gap:8px"><span class="muted">${inList.length} كارت</span>${tCanWrite() ? `<button class="t-add" data-tact="tNew" data-id="${esc(l.id)}">+ كارت</button>` : ''}</span></div>
      ${inList.length ? inList.map(c => `<div class="g-row">
          <div class="g-main"><div class="g-name" dir="auto">${esc(c.name || 'كارت')}</div>
            <div class="muted">${c.due ? 'ميعاد ' + tDate(c.due) : 'مفتوح'}</div></div>
          <button data-tact="tCard" data-id="${esc(c.id)}">اقرا</button>
        </div>`).join('') : '<div class="muted" style="padding:8px 12px">قايمة فاضية.</div>'}
    </div>`;
  }).join('');
  openSheet(`<div class="row between"><h2 dir="auto">${esc(b.name || 'بورد')}</h2><span class="muted">${lists.length} قايمة • ${cards.length} كارت</span></div>
    ${tCanWrite() ? '' : '<p class="muted">التوكن قراءة بس — التعديل متوقف. اربط توكن فيه Read and Write عشان تضيف أو تعدّل.</p>'}
    ${b.desc ? `<p class="muted" dir="auto">${esc(b.desc).slice(0, 300)}</p>` : ''}
    <div class="g-list t-board">${html || '<div class="empty">البورد مفيهوش قوايم.</div>'}</div>
    <div class="row" style="margin-top:12px"><button data-tact="tBack">رجوع للبوردات</button><button data-tact="tClose">إغلاق</button></div>`);
}

/* ---------- كارت واحد: قراءة محتواه كنص ---------- */
async function tOpenCard(id) {
  openSheet(`<h2>بقرا الكارت…</h2><div class="empty">لحظة</div>`);
  try {
    const c = await tApi('/cards/' + encodeURIComponent(id), { fields: 'name,desc,due,closed,url,labels,dateLastActivity,idList' });
    const list = ((tBoard && tBoard.lists) || []).find(l => l.id === (c && c.idList));
    tCur = { card: c || {} };
    tCur.text = tCardText(c || {});
    tCardSheet();
    logEvt('قراءة كارت Trello', (c && c.name) || id, true);
  } catch (e) {
    openSheet(`<div class="err">${esc(e.message)}</div>
      <div class="row" style="margin-top:12px"><button data-tact="tBackBoard">رجوع للبورد</button><button data-tact="tClose">إغلاق</button></div>`);
    tSetStatus(e.message, 'error');
    logEvt('قراءة كارت Trello', e.message, false);
  }
}

function tCardText(c) {
  const list = ((tBoard && tBoard.lists) || []).find(l => l.id === (c && c.idList));
  const labels = ((c && c.labels) || []).map(l => l.name).filter(Boolean);
  const lines = [];
  lines.push('الكارت: ' + ((c && c.name) || ''));
  if (list) lines.push('القايمة: ' + list.name);
  if (labels.length) lines.push('التصنيفات: ' + labels.join('، '));
  if (c && c.due) lines.push('الميعاد: ' + tDate(c.due));
  lines.push('');
  lines.push((c && c.desc) ? c.desc.trim() : '(مفيش وصف في الكارت)');
  return lines.join('\n');
}

function tCardSheet() {
  if (!tCur) return;
  const c = tCur.card;
  const labels = (c.labels || []).map(l => l.name).filter(Boolean);
  openSheet(`<div class="row between"><h2 dir="auto">${esc(c.name || 'كارت')}</h2><span class="muted">${c.due ? tDate(c.due) : ''}</span></div>
    ${labels.length ? `<div class="chips" style="margin-bottom:8px">${labels.map(n => '<span class="chip">' + esc(n) + '</span>').join('')}</div>` : ''}
    <div class="output g-read" dir="auto">${esc((c.desc || '').trim() || '(مفيش وصف في الكارت)')}</div>
    <div class="row" style="margin-top:12px">
      ${tCanWrite() ? '<button class="primary" data-tact="tCardEdit">تعديل الكارت</button><button data-tact="tMove">نقل لقايمة</button>' : ''}
      <button data-tact="tAttach">إرفاق بمهمة</button>
      <button data-tact="tCopy">نسخ النص</button>
      <button data-tact="tBackBoard">رجوع للبورد</button>
      <button data-tact="tClose">إغلاق</button>
    </div>
    ${c.url ? `<p class="muted" style="margin:10px 0 0"><a href="${esc(c.url)}" target="_blank" rel="noopener">افتح الكارت في Trello ↗</a></p>` : ''}`);
}

function tAttachToTask() {
  if (!tCur) return;
  if (!pagents().length) return toast('أضف وكيل الأول من تبويب الوكلاء');
  const txt = tCur.text;
  const nm = (tCur.card && tCur.card.name) || 'كارت Trello';
  taskForm();
  attState = { name: nm, text: txt.slice(0, FILE_LIMIT), chars: txt.length, truncated: txt.length > FILE_LIMIT };
  attBusy = false;
  if ($('#tTitle') && !$('#tTitle').value) $('#tTitle').value = nm.slice(0, 80);
  renderAttChip();
  toast('الكارت اترفق بالمهمة — اكتب المطلوب واحفظ');
}

/* ---------- تعديل في Trello: نص الكارت، نقله، وكارت جديد ---------- */
/* بنجيب حالة البورد من جديد بعد أي تعديل، عشان اللي بيظهر يبقى هو اللي في Trello */
async function tReloadBoard() {
  if (!tBoard) return;
  const id = tBoard.b.id;
  const lists = await tApi('/boards/' + encodeURIComponent(id) + '/lists', { fields: 'name,pos', filter: 'open' });
  const cards = await tApi('/boards/' + encodeURIComponent(id) + '/cards', { fields: 'name,idList,pos,due,closed', filter: 'open' });
  tBoard.lists = (lists || []).sort((x, y) => x.pos - y.pos);
  tBoard.cards = cards || [];
}

function tCardEditSheet() {
  if (!tCur || !tCur.card) return;
  if (!tCanWrite()) return toast(T_ERR.readonly);
  const c = tCur.card;
  openSheet(`<h2>تعديل الكارت</h2>
    <label>اسم الكارت</label><input id="tcName" dir="auto" value="${esc(c.name || '')}">
    <label>الوصف</label><textarea id="tcDesc" dir="auto" style="min-height:170px" placeholder="تفاصيل الكارت">${esc(c.desc || '')}</textarea>
    <div class="row" style="margin-top:14px"><button class="primary" data-tact="tSaveCard">حفظ التعديل</button><button data-tact="tBackCard">إلغاء</button></div>
    <p class="muted" style="margin:10px 0 0">التعديل بيروح لـTrello على طول، وبيبان عندك على الموبايل والكمبيوتر.</p>`);
}

async function tSaveCardEdit() {
  if (!tCur || !tCur.card || !tCur.card.id) return;
  if (!tCanWrite()) return toast(T_ERR.readonly);
  const name = (val('tcName') || '').trim();
  const desc = (val('tcDesc') || '');
  if (!name) return toast('اسم الكارت مش ينفع يكون فاضي');
  toast('بحفظ التعديل…');
  try {
    const c = await tApi('/cards/' + encodeURIComponent(tCur.card.id), null, { method: 'PUT', json: { name, desc } });
    tCur.card = Object.assign({}, tCur.card, { name, desc });
    await tReloadBoard().catch(() => {});
    tCur.text = tCardText(tCur.card);
    tCardSheet();
    logEvt('تعديل كارت Trello', name, true);
    toast('اتحفظ التعديل ✓');
  } catch (e) {
    logEvt('تعديل كارت Trello', e.message, false);
    tSetStatus(e.message, 'error');
  }
}

function tMoveSheet() {
  if (!tCur || !tCur.card) return;
  if (!tCanWrite()) return toast(T_ERR.readonly);
  const cur = tCur.card.idList || '';
  const lists = (tBoard && tBoard.lists) || [];
  const rows = lists.map(l => {
    const n = ((tBoard && tBoard.cards) || []).filter(c => c.idList === l.id).length;
    return `<div class="g-row">
      <div class="g-main"><div class="g-name" dir="auto">${esc(l.name || 'قايمة')}</div>
        <div class="muted">${l.id === cur ? 'الكارت هنا دلوقتي' : n + ' كارت'}</div></div>
      ${l.id === cur ? '<span class="muted">—</span>' : `<button class="primary" data-tact="tDoMove" data-id="${esc(l.id)}">انقل هنا</button>`}
    </div>`;
  }).join('');
  openSheet(`<h2>نقل الكارت</h2>
    <p class="muted" dir="auto">${esc(tCur.card.name || '')}</p>
    <div class="g-list">${rows || '<div class="empty">البورد مفيهوش قوايم تانية.</div>'}</div>
    <div class="row" style="margin-top:12px"><button data-tact="tBackCard">رجوع للكارت</button><button data-tact="tClose">إغلاق</button></div>`);
}

async function tMoveTo(listId) {
  const card = tCur && tCur.card;
  if (!card || !card.id) return;
  if (!tCanWrite()) return toast(T_ERR.readonly);
  const target = ((tBoard && tBoard.lists) || []).find(l => l.id === listId);
  toast('بنقل الكارت…');
  try {
    await tApi('/cards/' + encodeURIComponent(card.id), null, { method: 'PUT', json: { idList: listId } });
    tCur.card = Object.assign({}, card, { idList: listId });
    await tReloadBoard().catch(() => {});
    tCur.text = tCardText(tCur.card);
    tCardSheet();
    logEvt('نقل كارت Trello', (card.name || '') + ' → ' + ((target && target.name) || ''), true);
    toast('اتنقل لقايمة ' + ((target && target.name) || '') + ' ✓');
  } catch (e) {
    logEvt('نقل كارت Trello', e.message, false);
    tSetStatus(e.message, 'error');
  }
}

let tNewList = '';

function tNewCardSheet(listId) {
  if (!tBoard) return tBoardsSheet();
  if (!tCanWrite()) return toast(T_ERR.readonly);
  const list = (tBoard.lists || []).find(l => l.id === listId);
  tNewList = listId;
  openSheet(`<h2>كارت جديد</h2>
    <p class="muted" dir="auto">هيتضاف في قايمة: ${esc((list && list.name) || '')}</p>
    <label>اسم الكارت</label><input id="tnName" dir="auto" placeholder="اكتب اسم الكارت">
    <label>الوصف (اختياري)</label><textarea id="tnDesc" dir="auto" placeholder="تفاصيل الكارت"></textarea>
    <div class="row" style="margin-top:14px"><button class="primary" data-tact="tSaveNew">أضف الكارت</button><button data-tact="tBackBoard">إلغاء</button></div>`);
}

async function tAddCard() {
  if (!tNewList) return tBoardSheet();
  if (!tCanWrite()) return toast(T_ERR.readonly);
  const name = (val('tnName') || '').trim();
  const desc = (val('tnDesc') || '').trim();
  if (!name) return toast('اكتب اسم الكارت الأول');
  toast('بضيف الكارت…');
  try {
    await tApi('/cards', null, { method: 'POST', json: { idList: tNewList, name, desc, pos: 'bottom' } });
    await tReloadBoard().catch(() => {});
    tBoardSheet();
    logEvt('كارت جديد Trello', name, true);
    toast('اتضاف الكارت ✓');
  } catch (e) {
    logEvt('كارت جديد Trello', e.message, false);
    tSetStatus(e.message, 'error');
  }
}
