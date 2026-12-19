'use strict';
/* ---------- ربط Notion داخل MONO (قراءة بس) ----------
   Internal Integration Secret واحد بيتلصق مرة واحدة وبيتخزن على الجهاز (localStorage)
   زي ElevenLabs وPixabay وGitHub بالظبط. النداءات على https://api.notion.com/v1
   بهيدر Authorization: Bearer <secret> + Notion-Version: 2022-06-28.
   الوظائف: بحث في الصفحات والداتابيز اللي الإنتيجريشن متشارك عليها، عرض عناصر أي
   داتابيز في كروت، وقراءة محتوى صفحة كنص مقروء. قراءة بس — مفيش تعديل ولا إنشاء.
   الكاش دقيقتين زي باقي التطبيق، وزرار «تحديث» بيتخطاه. */

const NB_STORE = 'mono_notion_v1';
const NB_STATUS_STORE = 'mono_notion_status_v1';
const NB_CACHE_STORE = 'mono_notion_cache_v1';
const NB_CACHE_MS = 2 * 60 * 1000;
const NB_API = 'https://api.notion.com/v1';
const NB_VER = '2022-06-28';
const NB_INTEGRATIONS = 'https://www.notion.so/profile/integrations';
const NB_MAX_CHARS = 20000;
const NB_PAGE_SIZE = 20;

const NB_ERR = {
  nokey: 'لسه مفيش سر. الصق Internal Integration Secret الأول.',
  empty: 'خانة السر فاضية.',
  short: 'السر قصير أوي. الـInternal Integration Secret بيبدأ بـsecret_ أو ntn_ وطوله أطول من كده بكتير.',
  offline: 'تعذر الاتصال بـNotion. اتأكد من النت أو جرّب بعد شوية.',
  auth: 'السر مرفوض (401). اعمل Integration جديد من notion.so/profile/integrations وانسخ الـInternal Integration Secret كله.',
  forbidden: 'الإنتيجريشن مش متشارك على الصفحة أو الداتابيز دي (403). افتحها في Notion ← ••• ← Connections ← اختار الإنتيجريشن بتاع MONO، وبعدها جرّب تاني.',
  missing: 'الصفحة أو الداتابيز دي مش موجودة أو اتشالت (404).',
  rate: 'طلبات كتير على Notion في وقت قصير (429). استنى شوية وجرّب تاني.',
  badjson: 'رد Notion مش مفهوم. جرّب تاني بعد شوية.',
  emptySearch: 'مفيش نتايج. لازم تفتح الصفحة أو الداتابيز في Notion ← ••• ← Connections ← اختار الإنتيجريشن بتاع MONO، وبعدها ابحث تاني.'
};

let nbConn = null;
let nbBusy = false;
let nbQuery = '';
let nbResults = null;      /* نتايج البحث [{id,type,title}] */
let nbDb = null;           /* {id,title,rows:[{id,title,chips:[]}]} */
let nbPage = null;         /* {id,title,text} */

/* ---------- التخزين ---------- */
function nbLoad() {
  try { return JSON.parse(localStorage.getItem(NB_STORE) || 'null'); } catch (e) { return null; }
}
function nbSave(patch) {
  nbConn = Object.assign({}, nbLoad() || {}, patch || {});
  try { localStorage.setItem(NB_STORE, JSON.stringify(nbConn)); } catch (e) {}
  return nbConn;
}
function nbForget() {
  nbConn = null;
  try { localStorage.removeItem(NB_STORE); localStorage.removeItem(NB_CACHE_STORE); } catch (e) {}
  nbResults = null; nbDb = null; nbPage = null;
}
function nbGet() { if (!nbConn) nbConn = nbLoad(); return nbConn; }
function nbReady() {
  const c = nbGet();
  return !!(c && c.secret && c.connected !== false);
}
function nbSecret() { const c = nbGet() || {}; return String(c.secret || ''); }
function nbClean(v) { return String(v || '').replace(/[\s\u200B-\u200D\uFEFF]/g, ''); }

/* ---------- الحالة الظاهرة ---------- */
function nbLoadStatus() {
  try {
    const s = JSON.parse(localStorage.getItem(NB_STATUS_STORE) || 'null');
    if (!s || typeof s.message !== 'string' || !s.message) return null;
    return { message: s.message, kind: ['ok', 'info'].includes(s.kind) ? s.kind : 'error' };
  } catch (e) { return null; }
}
function nbStatusMarkup() {
  const s = nbLoadStatus();
  if (!s) return '';
  const role = s.kind === 'error' ? 'alert' : 'status';
  const live = s.kind === 'error' ? 'assertive' : 'polite';
  return `<div class="t-status t-status-${s.kind}" role="${role}" aria-live="${live}"><p>${esc(s.message)}</p><button type="button" data-nact="nbDismissStatus">إخفاء الرسالة</button></div>`;
}
function nbSetStatus(message, kind) {
  const s = { message: String(message || ''), kind: kind || 'error' };
  try { localStorage.setItem(NB_STATUS_STORE, JSON.stringify(s)); } catch (e) {}
  const el = $('#nbStatus');
  if (el) el.innerHTML = nbStatusMarkup();
}
function nbClearStatus() {
  try { localStorage.removeItem(NB_STATUS_STORE); } catch (e) {}
  const el = $('#nbStatus');
  if (el) el.innerHTML = '';
}

/* ---------- كاش دقيقتين ---------- */
function nbCacheAll() {
  try {
    const d = JSON.parse(localStorage.getItem(NB_CACHE_STORE) || 'null');
    return d && typeof d === 'object' ? d : {};
  } catch (e) { return {}; }
}
function nbCacheGet(k) {
  const hit = nbCacheAll()[k];
  if (!hit || !hit.ts || (Date.now() - hit.ts) > NB_CACHE_MS) return null;
  return hit.data || null;
}
function nbCacheSet(k, data) {
  const all = nbCacheAll();
  all[k] = { ts: Date.now(), data };
  const keys = Object.keys(all).sort((a, b) => (all[b].ts || 0) - (all[a].ts || 0)).slice(0, 24);
  const out = {};
  keys.forEach(x => { out[x] = all[x]; });
  try { localStorage.setItem(NB_CACHE_STORE, JSON.stringify(out)); } catch (e) {}
}

/* ---------- النداءات ---------- */
function nbHeaders() {
  return {
    'Authorization': 'Bearer ' + nbSecret(),
    'Notion-Version': NB_VER,
    'Content-Type': 'application/json'
  };
}

async function nbCall(path, opts) {
  let res;
  try {
    res = await fetch(NB_API + path, Object.assign({ headers: nbHeaders(), cache: 'no-store' }, opts || {}));
  } catch (e) {
    throw new Error(NB_ERR.offline);
  }
  let data = null;
  try { data = await res.json(); } catch (e) { data = null; }
  if (res.ok) return data;
  const code = data && data.code ? String(data.code) : '';
  if (res.status === 401 || code === 'unauthorized') throw new Error(NB_ERR.auth);
  if (res.status === 403 || code === 'restricted_resource') throw new Error(NB_ERR.forbidden);
  if (res.status === 404 || code === 'object_not_found') throw new Error(NB_ERR.missing);
  if (res.status === 429 || code === 'rate_limited') throw new Error(NB_ERR.rate);
  const msg = data && data.message ? String(data.message).slice(0, 140) : '';
  throw new Error('Notion رجّع ' + res.status + (msg ? ': ' + msg : '.'));
}

/* ---------- استخراج النصوص ---------- */
function nbRich(arr) {
  return (arr || []).map(r => String((r && r.plain_text) || '')).join('');
}

function nbTitleOf(obj) {
  if (!obj) return '';
  if (Array.isArray(obj.title)) return nbRich(obj.title);
  const props = obj.properties || {};
  const keys = Object.keys(props);
  for (let i = 0; i < keys.length; i++) {
    const p = props[keys[i]];
    if (p && p.type === 'title') return nbRich(p.title);
  }
  if (obj.child_page && obj.child_page.title) return String(obj.child_page.title);
  return '';
}

function nbChip(p) {
  if (!p || !p.type) return '';
  const t = p.type;
  if (t === 'status' && p.status && p.status.name) return p.status.name;
  if (t === 'select' && p.select && p.select.name) return p.select.name;
  if (t === 'multi_select' && p.multi_select && p.multi_select.length) return p.multi_select.map(x => x.name).join('، ');
  if (t === 'date' && p.date && p.date.start) return p.date.start;
  if (t === 'checkbox') return p.checkbox ? '✓' : '—';
  if (t === 'number' && p.number != null) return String(p.number);
  if (t === 'people' && p.people && p.people.length) return p.people.map(x => x.name || 'شخص').join('، ');
  if (t === 'rich_text') { const v = nbRich(p.rich_text); return v.slice(0, 40); }
  if (t === 'formula' && p.formula) {
    const f = p.formula;
    return String(f.string || f.number || (f.boolean != null ? (f.boolean ? '✓' : '—') : (f.date && f.date.start) || '')).slice(0, 40);
  }
  return '';
}

function nbBlockLine(b) {
  const t = b.type;
  const o = (t && b[t]) || {};
  const rt = o.rich_text;
  if (t === 'divider') return '———';
  if (t === 'code') return nbRich(rt) + (o.language ? '  [' + o.language + ']' : '');
  if (t === 'child_page') return '📄 ' + String(o.title || '');
  if (t === 'child_database') return '🗂 ' + String(o.title || '');
  if (t === 'bookmark' || t === 'embed') return '🔖 ' + String(o.url || '');
  if (t === 'image') return '🖼 ' + (nbRich(o.caption) || (o.external && o.external.url) || (o.file && o.file.url) || '');
  if (t === 'video') return '🎬 ' + (nbRich(o.caption) || (o.external && o.external.url) || (o.file && o.file.url) || '');
  if (t === 'pdf' || t === 'file') return '📎 ' + (nbRich(o.caption) || (o.external && o.external.url) || (o.file && o.file.url) || '');
  if (t === 'equation') return String(o.expression || '');
  if (t === 'table_row') return (o.cells || []).map(c => nbRich(c)).join(' | ');
  if (t === 'column_list' || t === 'column' || t === 'synced_block') return '';
  const text = nbRich(rt);
  if (t === 'heading_1') return '# ' + text;
  if (t === 'heading_2') return '## ' + text;
  if (t === 'heading_3') return '### ' + text;
  if (t === 'bulleted_list_item') return '• ' + text;
  if (t === 'numbered_list_item') return '1. ' + text;
  if (t === 'to_do') return (o.checked ? '☑ ' : '☐ ') + text;
  if (t === 'quote') return '> ' + text;
  if (t === 'callout') return '💡 ' + text;
  if (t === 'toggle') return '▸ ' + text;
  return text;
}

/* ---------- الوظايف ---------- */
async function nbTest() {
  nbSetStatus('بجرّب السر…', 'info');
  try {
    const me = await nbCall('/users/me');
    const bot = (me && me.name) || 'البوت';
    const ws = (me && me.bot && me.bot.workspace_name) || '';
    nbSave({ bot, workspace: ws, checked: Date.now() });
    nbSetStatus('الاتصال شغال ✓ — ' + bot + (ws ? ' في ' + ws : '') + '.', 'ok');
    if (typeof render === 'function' && S.tab === 'settings') render();
    return me;
  } catch (e) {
    nbSetStatus(e.message || String(e), 'error');
    if (typeof render === 'function' && S.tab === 'settings') render();
    return null;
  }
}

async function nbSearch(noCache) {
  if (!nbReady()) throw new Error(NB_ERR.nokey);
  const q = String(nbQuery || '').trim();
  const k = 's:' + q.toLowerCase();
  if (!noCache) {
    const c = nbCacheGet(k);
    if (c) return c;
  }
  const body = { page_size: NB_PAGE_SIZE, sort: { direction: 'descending', timestamp: 'last_edited_time' } };
  if (q) body.query = q;
  const d = await nbCall('/search', { method: 'POST', body: JSON.stringify(body) });
  const list = ((d && d.results) || []).map(x => ({
    id: String(x.id || ''),
    type: x.object === 'database' ? 'database' : 'page',
    title: nbTitleOf(x) || '(بدون عنوان)'
  })).filter(x => x.id);
  nbCacheSet(k, list);
  return list;
}

async function nbQueryDb(id, noCache) {
  if (!nbReady()) throw new Error(NB_ERR.nokey);
  const k = 'd:' + id;
  if (!noCache) {
    const c = nbCacheGet(k);
    if (c) return c;
  }
  const d = await nbCall('/databases/' + encodeURIComponent(id) + '/query', { method: 'POST', body: JSON.stringify({ page_size: NB_PAGE_SIZE }) });
  const rows = ((d && d.results) || []).map(p => {
    const props = p.properties || {};
    const chips = [];
    Object.keys(props).forEach(name => {
      if (chips.length >= 3) return;
      const pr = props[name];
      if (!pr || pr.type === 'title') return;
      const v = nbChip(pr);
      if (v) chips.push({ label: name, value: v });
    });
    return { id: String(p.id || ''), title: nbTitleOf(p) || '(بدون عنوان)', chips };
  }).filter(r => r.id);
  nbCacheSet(k, rows);
  return rows;
}

async function nbPageText(id, noCache) {
  if (!nbReady()) throw new Error(NB_ERR.nokey);
  const k = 'p:' + id;
  if (!noCache) {
    const c = nbCacheGet(k);
    if (c) return c;
  }
  const d = await nbCall('/blocks/' + encodeURIComponent(id) + '/children?page_size=100');
  const lines = ((d && d.results) || []).map(nbBlockLine).filter(x => String(x || '').trim());
  const more = !!(d && d.has_more);
  const text = lines.join('\n');
  const out = { text: text, more };
  nbCacheSet(k, out);
  return out;
}

/* ---------- الكارت ---------- */
function notionCard() {
  const c = nbGet() || {};
  const on = nbReady();

  if (!on) return `<div class="card g-card">
    <div class="row between"><h3>Notion</h3><span class="g-dot"></span></div>
    <p class="muted">قراءة صفحات وداتابيز Notion من جوه التطبيق: بحث، عناصر أي داتابيز في كروت، ومحتوى أي صفحة كنص. محتاج Internal Integration Secret واحد — بيتخزن على الجهاز ده لوحده، وقراءة بس.</p>
    <div class="row" style="margin-top:10px"><button data-nact="nbOpenIntegrations">افتح صفحة الإنتيجريشنز</button></div>
    <ol class="muted" style="margin:10px 0 0;padding-inline-start:18px;line-height:1.9">
      <li>من الصفحة اللي فتحت: <b>New integration</b> ← اسم زي MONO ← Save.</li>
      <li>انسخ <b>Internal Integration Secret</b> (بيبدأ بـsecret_ أو ntn_).</li>
      <li>في Notion: افتح الصفحة أو الداتابيز ← <b>•••</b> ← <b>Connections</b> ← اختار MONO (من غير الخطوة دي الإنتيجريشن مش هيشوف حاجة).</li>
      <li>ارجع هنا، الصق السر في الخانة، ودوس <b>حفظ وربط</b>.</li>
    </ol>
    <label style="margin-top:12px">Internal Integration Secret</label><input id="nbSecretPaste" type="password" dir="ltr" autocomplete="off" placeholder="secret_…">
    <div class="row" style="margin-top:12px"><button class="primary" data-nact="nbSaveSecret">حفظ وربط</button></div>
    <p class="muted" style="margin:10px 0 0">السر بيتخزن على الجهاز ده بس ومش بيدخل في أي تصدير ولا نسخة احتياطية. التطبيق بيقرا بس — مفيش تعديل ولا إنشاء صفحات.</p>
    <div id="nbStatus">${nbStatusMarkup()}</div>
  </div>`;

  const who = c.bot ? ' — البوت <b>' + esc(c.bot) + '</b>' + (c.workspace ? ' في ' + esc(c.workspace) : '') : '';
  return `<div class="card g-card">
    <div class="row between"><h3>Notion</h3><span class="g-dot on"></span></div>
    <p class="muted">متصل${who}${c.checked ? ' — آخر اختبار ' + nbAgo(c.checked) : ''}. السر على الجهاز ده بس.</p>
    <div class="row"><button data-nact="nbRefresh">تحديث</button><button data-nact="nbTest">اختبر الاتصال</button><button data-nact="nbEditSecret">تغيير السر</button><button class="danger" data-nact="nbOff">قطع الربط</button></div>

    <label style="margin-top:14px">ابحث في Notion</label>
    <div class="row" style="gap:8px;flex-wrap:nowrap">
      <input id="nbQuery" placeholder="اسم صفحة أو داتابيز — سيبه فاضي يعرض الكل" value="${esc(nbQuery)}" style="flex:1 1 auto;min-width:0">
      <button class="primary" data-nact="nbDoSearch" ${nbBusy ? 'disabled' : ''}>ابحث</button>
    </div>
    <div id="nbStatus">${nbStatusMarkup()}</div>
    <div id="nbResults">${nbResultsHTML()}</div>
    <p class="muted" style="margin:10px 0 0">قراءة بس من Notion API: الصفحات والداتابيز اللي الإنتيجريشن متشارك عليها، عناصر أي داتابيز (العنوان + الحالة + التاريخ)، ومحتوى أي صفحة كنص. البيانات متكاشة دقيقتين و«تحديث» بيجيب الأحدث.</p>
  </div>`;
}

function nbAgo(ts) {
  const m = Math.max(0, Math.round((Date.now() - ts) / 60000));
  if (m < 1) return 'دلوقتي';
  if (m < 60) return 'من ' + m + ' دقيقة';
  const h = Math.round(m / 60);
  if (h < 24) return 'من ' + h + ' ساعة';
  return 'من ' + Math.round(h / 24) + ' يوم';
}

function nbResultsHTML() {
  if (nbPage) {
    const cut = nbPage.text.length > NB_MAX_CHARS;
    const body = cut ? nbPage.text.slice(0, NB_MAX_CHARS) : nbPage.text;
    return `<div class="row between" style="margin-top:12px"><b>${esc(nbPage.title)}</b><button data-nact="nbBack">رجوع</button></div>
      <pre class="nb-text">${esc(body || '(الصفحة فاضية أو المحتوى كله جوه بلوكات متداخلة)')}</pre>
      ${nbPage.more ? '<p class="muted">فيه محتوى أكتر من 100 بلوك — بيتعرض أول 100 بس.</p>' : ''}
      <div class="row"><button data-nact="nbCopy">نسخ النص</button></div>`;
  }
  if (nbDb) {
    const rows = nbDb.rows || [];
    return `<div class="row between" style="margin-top:12px"><b>${esc(nbDb.title)}</b><button data-nact="nbBack">رجوع</button></div>
      ${rows.length ? `<div class="nb-cards">${rows.map((r, i) => `
        <div class="nb-card">
          <div class="nb-title">${esc(r.title)}</div>
          ${r.chips.length ? `<div class="nb-chips">${r.chips.map(ch => `<span class="nb-chip"><b>${esc(ch.label)}</b> ${esc(ch.value)}</span>`).join('')}</div>` : ''}
          <button data-nact="nbOpenPage" data-id="${esc(r.id)}" data-title="${esc(r.title)}">اقرا الصفحة</button>
        </div>`).join('')}</div>` : '<div class="empty">الداتابيز فاضية أو مفيش صفوف متشاركة.</div>'}`;
  }
  if (!nbResults) return '<div class="empty">دوس «ابحث» عشان يجيب الصفحات والداتابيز المتشاركة مع الإنتيجريشن.</div>';
  if (!nbResults.length) return `<div class="empty">${esc(NB_ERR.emptySearch)}</div>`;
  return `<div class="nb-cards">${nbResults.map(x => `
    <div class="nb-card">
      <div class="nb-title">${x.type === 'database' ? '🗂 ' : '📄 '}${esc(x.title)}</div>
      <div class="nb-chips"><span class="nb-chip">${x.type === 'database' ? 'داتابيز' : 'صفحة'}</span></div>
      <button data-nact="${x.type === 'database' ? 'nbOpenDb' : 'nbOpenPage'}" data-id="${esc(x.id)}" data-title="${esc(x.title)}">${x.type === 'database' ? 'اعرض العناصر' : 'اقرا الصفحة'}</button>
    </div>`).join('')}</div>`;
}

function nbRenderResults() {
  const el = $('#nbResults');
  if (el) el.innerHTML = nbResultsHTML();
}

/* ---------- الأفعال ---------- */
async function nbDoSearch(noCache) {
  if (nbBusy) return;
  nbBusy = true;
  nbPage = null; nbDb = null;
  nbSetStatus('ببحث في Notion…', 'info');
  try {
    nbResults = await nbSearch(noCache);
    nbRenderResults();
    if (!nbResults.length) nbSetStatus(NB_ERR.emptySearch, 'info');
    else nbSetStatus('لقيت ' + nbResults.length + ' حاجة متشاركة مع الإنتيجريشن ✓', 'ok');
  } catch (e) {
    nbSetStatus(e.message || String(e), 'error');
    nbRenderResults();
  } finally { nbBusy = false; }
}

async function nbOpenDb(id, title) {
  nbSetStatus('بجيب عناصر الداتابيز…', 'info');
  try {
    const rows = await nbQueryDb(id, false);
    nbDb = { id, title: title || 'داتابيز', rows };
    nbPage = null;
    nbRenderResults();
    nbSetStatus('اتفتحت ✓ — ' + rows.length + ' عنصر.', 'ok');
  } catch (e) {
    nbSetStatus(e.message || String(e), 'error');
  }
}

async function nbOpenPage(id, title) {
  nbSetStatus('بقرا الصفحة…', 'info');
  try {
    const d = await nbPageText(id, false);
    nbPage = { id, title: title || 'صفحة', text: d.text, more: d.more };
    nbRenderResults();
    nbSetStatus('اتقرأت ✓ — ' + nbPage.title + '.', 'ok');
  } catch (e) {
    nbSetStatus(e.message || String(e), 'error');
  }
}

function nbBack() {
  nbPage = null; nbDb = null;
  nbRenderResults();
}

async function nbCopy() {
  const pre = document.querySelector('.nb-text');
  if (!pre) return;
  try { await navigator.clipboard.writeText(pre.textContent || ''); toast('اتنسخ'); }
  catch (e) { toast('المتصفح منع النسخ — حدد النص وانسخه بنفسك'); }
}

function nbSaveSecret(inputId) {
  const el = $('#' + (inputId || 'nbSecretPaste'));
  const s = nbClean(el && el.value);
  if (!s) return nbSetStatus(NB_ERR.empty, 'error');
  if (s.length < 20) return nbSetStatus(NB_ERR.short, 'error');
  nbSave({ secret: s, connected: true });
  nbSetStatus('بجرّب السر…', 'info');
  nbTest();
}

function nbEditSecret() {
  openSheet(`<h2>Notion</h2>
    <p class="muted">غيّر Internal Integration Secret. السر الجديد بيتخزن على الجهاز ده بس.</p>
    <label>Internal Integration Secret</label><input id="nbSecretPaste2" type="password" dir="ltr" autocomplete="off" placeholder="secret_…">
    <div class="row" style="margin-top:14px"><button class="primary" data-nact="nbSaveSecret2">حفظ</button><button data-act="close">إلغاء</button></div>`);
}

function nbSaveSecret2() {
  const el = $('#nbSecretPaste2');
  const s = nbClean(el && el.value);
  if (!s) return toast(NB_ERR.empty);
  if (s.length < 20) return toast(NB_ERR.short);
  nbSave({ secret: s, connected: true });
  if (typeof closeSheet === 'function') closeSheet();
  nbTest();
}

function nbOff() {
  nbForget();
  nbClearStatus();
  toast('اتقطع الربط بـNotion');
  if (typeof render === 'function' && S.tab === 'settings') render();
}

function nbOpenIntegrations() {
  try { window.open(NB_INTEGRATIONS, '_blank', 'noopener'); }
  catch (e) { toast(NB_INTEGRATIONS); }
}

/* ---------- الأحداث ---------- */
document.addEventListener('click', e => {
  const el = e.target.closest('[data-nact]');
  if (!el) return;
  const act = el.dataset.nact;
  if (act === 'nbOpenIntegrations') nbOpenIntegrations();
  else if (act === 'nbSaveSecret') nbSaveSecret();
  else if (act === 'nbSaveSecret2') nbSaveSecret2();
  else if (act === 'nbEditSecret') nbEditSecret();
  else if (act === 'nbOff') nbOff();
  else if (act === 'nbTest') nbTest();
  else if (act === 'nbRefresh') nbDoSearch(true);
  else if (act === 'nbDoSearch') nbDoSearch(false);
  else if (act === 'nbOpenDb') nbOpenDb(el.dataset.id, el.dataset.title);
  else if (act === 'nbOpenPage') nbOpenPage(el.dataset.id, el.dataset.title);
  else if (act === 'nbBack') nbBack();
  else if (act === 'nbCopy') nbCopy();
  else if (act === 'nbDismissStatus') nbClearStatus();
});

document.addEventListener('keydown', e => {
  if (e.target && e.target.id === 'nbQuery' && e.key === 'Enter') { e.preventDefault(); nbDoSearch(false); }
});

document.addEventListener('input', e => {
  if (e.target && e.target.id === 'nbQuery') nbQuery = e.target.value;
});
