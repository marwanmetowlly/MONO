'use strict';
/* ---------- ربط Canva داخل MONO ----------
   الـclient ID والـsecret على سيرفر MONO (أسرار على الـworker). التطبيق بيطلب من السيرفر
   يفتح الـOAuth، والسيرفر بيرجع بالتوكن ويحفظه لكل إيميل لوحده. مفيش أي سر في المتصفح.
   الربط بيتحسب للحساب اللي عمله بس — فحساب digital يبان مربوط، والباقي «مش مربوط»
   لحد ما كل واحد يعمل ربط بحساب كانفا بتاعه. */

const CV_STORE = 'mono_canva_status_v1';
let cvBusy = false;
let cvLast = 0;

function cvLoad() {
  try { return JSON.parse(localStorage.getItem(CV_STORE) || 'null'); } catch (e) { return null; }
}
function cvSave(o) {
  try { localStorage.setItem(CV_STORE, JSON.stringify(o || null)); } catch (e) {}
}
function cvReady() { return (typeof srvLinked === 'function') && srvLinked(); }

/* نفس منطق S.settings.intg: علم الربط بيتخزن مع الحساب وبيتزامن مع السحابة */
function cvSet(on) {
  try {
    if (!S.settings.intg) S.settings.intg = {};
    if (!!S.settings.intg.canva === !!on) return false;
    S.settings.intg.canva = !!on;
    save();
    return true;
  } catch (e) { return false; }
}

async function cvSync(quiet) {
  if (cvBusy || !cvReady()) return null;
  cvBusy = true;
  let changed = false;
  try {
    const r = await srvFetch(SRV_CANVA + '/status');
    const d = await r.json().catch(() => null);
    if (d && typeof d.connected === 'boolean') {
      cvSave(d);
      changed = cvSet(d.connected);
      cvLast = Date.now();
    }
  } catch (e) {
    if (!quiet && typeof toast === 'function') toast('كانفا: ' + ((e && e.message) || 'تعذر الاتصال'));
  } finally {
    cvBusy = false;
  }
  if (changed) { try { render(); } catch (e) {} }
  return cvLoad();
}

/* النداء من render: مرة عند الفتح، وبعدها كل دقيقة، وإجباري على تبويب الإعدادات */
function cvMaybeSync(force) {
  if (!cvReady()) return;
  const fresh = (Date.now() - cvLast) < 60000;
  if (!force && fresh) return;
  setTimeout(function () { cvSync(true); }, 60);
}

async function cvConnect() {
  if (!cvReady()) { toast(SRV_ERR.noauth); return; }
  if (typeof toast === 'function') toast('بنجهز ربط كانفا…');
  try {
    const r = await srvFetch(SRV_CANVA + '/connect', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    const d = await r.json().catch(() => null);
    if (d && d.url) { location.href = d.url; return; }
    toast('كانفا مش متظبط على السيرفر (' + ((d && d.error) || r.status) + ')');
  } catch (e) { toast('تعذر بدء ربط كانفا: ' + ((e && e.message) || '')); }
}

async function cvDisconnect() {
  try {
    await srvFetch(SRV_CANVA + '/disconnect', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  } catch (e) {}
  cvSave(null);
  cvSet(false);
  render();
  toast('اتقطع ربط كانفا');
}

async function cvTest() {
  const out = document.getElementById('cvOut');
  if (out) out.textContent = 'بنختبر الاتصال…';
  try {
    const r = await srvFetch(SRV_CANVA + '/api/designs?limit=1');
    const d = await r.json().catch(() => null);
    if (r.status === 409) { if (out) out.textContent = 'مش مربوط على السيرفر.'; return; }
    if (!r.ok) { if (out) out.textContent = 'كانفا رجّع خطأ ' + r.status + ((d && d.message) ? ' — ' + d.message : ''); return; }
    const n = (d && Array.isArray(d.items)) ? d.items.length : 0;
    if (out) out.textContent = 'الاتصال شغال ✓' + (n ? ' — كانفا رجّعت تصميمات للحساب.' : '');
  } catch (e) { if (out) out.textContent = 'فشل الاختبار: ' + ((e && e.message) || ''); }
}

function canvaCard() {
  const st = cvLoad();
  const on = !!(st && st.connected);
  return '<div class="card g-card">' +
    '<div class="row between"><h3>Canva</h3><span class="g-dot' + (on ? ' on' : '') + '"></span></div>' +
    (on
      ? '<p class="muted" style="margin:2px 0 8px">مربوط ✓' +
          (st.canva_name ? '<br>حساب كانفا: <b dir="ltr">' + esc(st.canva_name) + '</b>' : '') +
          (st.scope ? '<br><span style="font-size:12px" dir="ltr">' + esc(st.scope) + '</span>' : '') +
        '</p>' +
        '<div class="row"><button data-cact="test">اختبار الاتصال</button><button data-cact="off">قطع</button></div>' +
        '<div id="cvOut" class="muted" style="margin-top:8px"></div>'
      : '<p class="muted" style="margin:2px 0 8px">مش مربوط في الحساب ده. الربط بيفتح صفحة كانفا وتوافق من حسابك انت.</p>' +
        '<button class="primary" data-cact="on">ربط كانفا</button>') +
    '</div>';
}

document.addEventListener('click', function (e) {
  const el = e.target.closest ? e.target.closest('[data-cact]') : null;
  if (!el) return;
  const a = String(el.dataset.cact || '');
  if (a === 'on') { cvConnect(); return; }
  if (a === 'off') { cvDisconnect(); return; }
  if (a === 'test') { cvTest(); return; }
});

/* رجوع من صفحة كانفا: ?canva=ok أو ?canva=err */
(function () {
  try {
    const p = new URLSearchParams(location.search);
    const c = p.get('canva');
    if (!c) return;
    try { history.replaceState(null, '', location.pathname + location.hash); } catch (e) {}
    setTimeout(function () {
      cvSync(false).then(function (d) {
        if (typeof toast !== 'function') return;
        toast(d && d.connected ? 'كانفا اتربط ✓' : 'ربط كانفا ماحصلش — جرب تاني');
      });
    }, 1200);
  } catch (e) {}
})();
