'use strict';
/* ---------- ربط Trello داخل MONO ----------
   بيدخل بالـAPI key + Token بتاع حساب Trello (مفيش سيرفر ولا client secret).
   المفتاح والتوكن بيتخزنوا على الجهاز بس، ومش بيدخلوا في أي تصدير ولا نسخة احتياطية. */

const T_STORE = 'mono_trello_v1';
const T_API = 'https://api.trello.com/1';
const T_ERR = {
  offline: 'تعذر الاتصال بـTrello. اتأكد من النت وجرب تاني.',
  auth: 'المفتاح أو التوكن غلط أو اتشال. اعمل توكن جديد من trello.com/app-key والصقه هنا.',
  rate: 'طلبات كتير على Trello في وقت قصير. استنى دقيقة وجرب تاني.',
  gone: 'الحاجة دي مش موجودة في Trello — ممكن اتشالت أو الحساب مالوش صلاحية عليها.',
  empty: 'لسه مش متظبط: اكتب المفتاح والتوكن الأول.'
};

let tConn = null;

function tLoad() { try { const s = JSON.parse(localStorage.getItem(T_STORE) || 'null'); if (s && s.key && s.token) return s; } catch (e) {} return null; }
function tSave(c) { tConn = c; try { localStorage.setItem(T_STORE, JSON.stringify(c)); } catch (e) {} }
function tForget() { tConn = null; try { localStorage.removeItem(T_STORE); } catch (e) {} }
function tReady() { if (!tConn) tConn = tLoad(); return !!(tConn && tConn.key && tConn.token); }
function tUser() { const c = tConn || tLoad(); return (c && c.username) || ''; }

/* أي نداء لـTrello — المفتاح والتوكن بيروحوا مع الطلب، والأخطاء بتترجم للعربي */
async function tApi(path, params) {
  if (!tReady()) throw new Error(T_ERR.empty);
  const u = new URL(T_API + path);
  u.searchParams.set('key', tConn.key);
  u.searchParams.set('token', tConn.token);
  if (params) Object.keys(params).forEach(k => { if (params[k] != null) u.searchParams.set(k, params[k]); });
  let res;
  try { res = await fetch(u.toString()); } catch (e) { throw new Error(T_ERR.offline); }
  if (res.status === 401 || res.status === 403) throw new Error(T_ERR.auth);
  if (res.status === 429) throw new Error(T_ERR.rate);
  if (res.status === 404) throw new Error(T_ERR.gone);
  if (!res.ok) throw new Error('Trello رجّع خطأ (' + res.status + '). جرب تاني.');
  try { return await res.json(); } catch (e) { return null; }
}

/* كارت Trello في الإعدادات */
function trelloCard() {
  const on = tReady();
  const u = tUser();
  if (on) return `<div class="card g-card">
    <div class="row between"><h3>Trello (بوردات المحتوى)</h3><span class="g-dot on"></span></div>
    <p class="muted">متصل${u ? ' بحساب <b dir="ltr">@' + esc(u) + '</b>' : ''}. MONO بيقرا بورداتك وقوايمها وكروتها، والمفتاح والتوكن متخزنين على الجهاز ده بس.</p>
    <div class="row"><button class="primary" data-tact="tBoards">افتح بورداتي</button><button data-tact="tEdit">تغيير المفتاح</button><button class="danger" data-tact="tOff">قطع الربط</button></div>
    <p class="muted" style="margin:10px 0 0">الصلاحية قراءة بس: MONO مش بيعدّل ولا يمسح أي كارت.</p>
  </div>`;
  return `<div class="card g-card">
    <div class="row between"><h3>Trello (بوردات المحتوى)</h3><span class="g-dot"></span></div>
    <p class="muted">اربط Trello عشان تشوف بورداتك، وتفتح البورد تشوف القوايم والكروت، وتفتح كارت وتقرا محتواه كنص جوه التطبيق.</p>
    <label>API key</label><input id="tKey" dir="ltr" autocomplete="off" placeholder="من trello.com/app-key">
    <label>Token</label><input id="tToken" type="password" dir="ltr" autocomplete="off" placeholder="التوكن اللي بيطلع تحت المفتاح">
    <div class="row" style="margin-top:12px"><button class="primary" data-tact="tSave">حفظ وربط</button></div>
    <p class="muted" style="margin:10px 0 0">هات المفتاح والتوكن من <b dir="ltr">trello.com/app-key</b>. الاتنين بيتخزنوا على الجهاز ده بس، ومش بيدخلوا في الكود ولا في النسخة الاحتياطية.</p>
  </div>`;
}

async function tConnect() {
  const key = (val('tKey') || '').trim();
  const token = (val('tToken') || '').trim();
  if (!key || !token) return toast('اكتب المفتاح والتوكن الأول');
  toast('بتأكد من الحساب…');
  const prev = tConn;
  tSave({ key, token });
  try {
    const me = await tApi('/members/me', { fields: 'fullName,username' });
    tSave({ key, token, username: (me && me.username) || '', name: (me && me.fullName) || '' });
    logEvt('ربط Trello', (me && me.username) || '', true);
    render(); toast('اتربط Trello ✓');
  } catch (e) {
    tConn = prev;
    if (prev) tSave(prev); else tForget();
    logEvt('ربط Trello', e.message, false);
    toast(e.message);
    render();
  }
}

function tDisconnect() {
  if (!confirm('قطع الربط بـTrello؟ MONO مش هيقرا بورداتك لحد ما تربط تاني.')) return;
  const was = tUser();
  tForget();
  logEvt('قطع ربط Trello', was, true);
  render(); toast('اتقطع الربط بـTrello');
}

document.addEventListener('click', e => {
  const el = e.target.closest('[data-tact]');
  if (!el) return;
  const a = el.dataset.tact;
  if (a === 'tSave') tConnect();
  else if (a === 'tOff') tDisconnect();
  else if (a === 'tEdit') { tForget(); render(); }
  else if (a === 'tBoards') tBoardsSheet();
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
    tBoards = await tApi('/members/me/boards', { fields: 'name,dateLastActivity,closed', filter: 'open' });
    tBoards = (tBoards || []).sort((a, b) => String(b.dateLastActivity || '').localeCompare(String(a.dateLastActivity || '')));
    paintBoards();
  } catch (e) {
    const el = $('#tList'); if (el) el.innerHTML = '<div class="err">' + esc(e.message) + '</div>';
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
    logEvt('فتح بورد Trello', e.message, false);
  }
}

function tBoardSheet() {
  if (!tBoard) return tBoardsSheet();
  const b = tBoard.b || {}, lists = tBoard.lists || [], cards = tBoard.cards || [];
  const html = lists.map(l => {
    const inList = cards.filter(c => c.idList === l.id);
    return `<div class="t-list">
      <div class="t-list-h"><b dir="auto">${esc(l.name || 'قايمة')}</b><span class="muted">${inList.length} كارت</span></div>
      ${inList.length ? inList.map(c => `<div class="g-row">
          <div class="g-main"><div class="g-name" dir="auto">${esc(c.name || 'كارت')}</div>
            <div class="muted">${c.due ? 'ميعاد ' + tDate(c.due) : 'مفتوح'}</div></div>
          <button data-tact="tCard" data-id="${esc(c.id)}">اقرا</button>
        </div>`).join('') : '<div class="muted" style="padding:8px 12px">قايمة فاضية.</div>'}
    </div>`;
  }).join('');
  openSheet(`<div class="row between"><h2 dir="auto">${esc(b.name || 'بورد')}</h2><span class="muted">${lists.length} قايمة • ${cards.length} كارت</span></div>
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
    const labels = ((c && c.labels) || []).map(l => l.name).filter(Boolean);
    const lines = [];
    lines.push('الكارت: ' + ((c && c.name) || ''));
    if (list) lines.push('القايمة: ' + list.name);
    if (labels.length) lines.push('التصنيفات: ' + labels.join('، '));
    if (c && c.due) lines.push('الميعاد: ' + tDate(c.due));
    lines.push('');
    lines.push((c && c.desc) ? c.desc.trim() : '(مفيش وصف في الكارت)');
    tCur = { card: c || {}, text: lines.join('\n') };
    tCardSheet();
    logEvt('قراءة كارت Trello', (c && c.name) || id, true);
  } catch (e) {
    openSheet(`<div class="err">${esc(e.message)}</div>
      <div class="row" style="margin-top:12px"><button data-tact="tBackBoard">رجوع للبورد</button><button data-tact="tClose">إغلاق</button></div>`);
    logEvt('قراءة كارت Trello', e.message, false);
  }
}

function tCardSheet() {
  if (!tCur) return;
  const c = tCur.card;
  const labels = (c.labels || []).map(l => l.name).filter(Boolean);
  openSheet(`<div class="row between"><h2 dir="auto">${esc(c.name || 'كارت')}</h2><span class="muted">${c.due ? tDate(c.due) : ''}</span></div>
    ${labels.length ? `<div class="chips" style="margin-bottom:8px">${labels.map(n => '<span class="chip">' + esc(n) + '</span>').join('')}</div>` : ''}
    <div class="output g-read" dir="auto">${esc((c.desc || '').trim() || '(مفيش وصف في الكارت)')}</div>
    <div class="row" style="margin-top:12px">
      <button class="primary" data-tact="tAttach">إرفاق بمهمة</button>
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
