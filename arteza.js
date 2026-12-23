'use strict';
/* ---------- Arteza: توليد صور جوه MONO ----------
   المفتاح على سيرفر MONO (سر على الـworker)، والتطبيق بيعدي على /app/arteza.
   قاعدة التكلفة: أي توليد لازم يسبقه /estimate — السيرفر نفسه بيرفض التوليد لو
   الرصيد مش كافي، ولو التكلفة فوق سقف النداء الواحد بيطلب تأكيد صريح.
   المفتاح مش بيدخل في أي تصدير ولا نسخة احتياطية. */

const AR_STORE = 'mono_arteza_v1';
const AR_API = SRV_ARTEZA;
const AR_MAX_ITEMS = 6;

/* الموديلات المعروضة (الأسعار تقديرية بالكريدت — التقدير الحقيقي من /estimate) */
const AR_MODELS = [
  { id: 'nano-banana-3', name: 'Nano Banana 3 — أعلى جودة', note: '~1.2 كريدت' },
  { id: 'seedream-5-lite', name: 'Seedream 5 Lite', note: '~0.5 كريدت' },
  { id: 'flux-schnell', name: 'FLUX Schnell — أرخص', note: '~0.1 كريدت' },
  { id: 'flux-pro-ultra', name: 'FLUX Pro Ultra', note: '~0.9 كريدت' },
  { id: 'z-image-turbo', name: 'Z-Image Turbo — أسرع', note: '~0.1 كريدت' }
];
const AR_RATIOS = ['1:1', '4:5', '3:4', '9:16', '16:9', '3:2', '4:3', '2:3'];

const AR_ERR = {
  offline: 'تعذر الاتصال بسيرفر MONO. اتأكد من النت وجرب تاني.',
  noauth: 'اربط حساب جوجل من الكارت اللي فوق الأول.',
  empty: 'اكتب وصف الصورة الأول.',
  nokey: 'مفتاح Arteza مش متظبط على السيرفر.',
  low: 'الرصيد مش كافي للصورة دي. الرصيد بيترجع كل يوم.'
};

let arState = null;
let arBusy = false;

/* ---------- التخزين ---------- */
function arLoad() {
  try {
    const s = JSON.parse(localStorage.getItem(AR_STORE) || 'null');
    if (!s || typeof s !== 'object') return { model: 'nano-banana-3', ratio: '1:1', items: [] };
    return {
      balance: s.balance || null,
      checked: s.checked || 0,
      model: s.model || 'nano-banana-3',
      ratio: s.ratio || '1:1',
      prompt: s.prompt || '',
      items: Array.isArray(s.items) ? s.items.slice(0, AR_MAX_ITEMS) : [],
      est: s.est || null
    };
  } catch (e) { return { model: 'nano-banana-3', ratio: '1:1', items: [] }; }
}
function arGet() { if (!arState) arState = arLoad(); return arState; }
function arSave(patch) {
  arState = Object.assign({}, arGet(), patch || {});
  try { localStorage.setItem(AR_STORE, JSON.stringify(arState)); } catch (e) {}
  return arState;
}
function arReady() { return (typeof srvLinked === 'function') ? srvLinked() : false; }
function arAgo(ts) {
  if (!ts) return '';
  const m = Math.round((Date.now() - ts) / 60000);
  if (m < 1) return 'دلوقتي';
  if (m < 60) return 'من ' + m + ' دقيقة';
  const h = Math.round(m / 60);
  return 'من ' + h + ' ساعة';
}

/* ---------- نداءات ---------- */
async function arCall(path, opts) {
  if (!arReady()) throw new Error(AR_ERR.noauth);
  let res;
  try { res = await srvFetch(AR_API + '/' + path, opts); }
  catch (e) { throw new Error(e && e.message === SRV_ERR.noauth ? AR_ERR.noauth : AR_ERR.offline); }
  let d = null;
  try { d = await res.json(); } catch (e) { d = null; }
  if (!d) throw new Error(AR_ERR.offline);
  if (!res.ok) {
    if (d.error === 'insufficient_credits') throw new Error(AR_ERR.low);
    if (d.error === 'service_not_configured') throw new Error(AR_ERR.nokey);
    if (d.error === 'confirm_required') { const err = new Error('confirm'); err.estimate = d.estimate; throw err; }
    const msg = (d.error && d.error.message) || d.message || d.error || ('خطأ ' + res.status);
    throw new Error(typeof msg === 'string' ? msg : ('خطأ ' + res.status));
  }
  return d;
}

async function arBalance() {
  const d = await arCall('balance', { method: 'GET' });
  const bal = {
    credits: d && d.credits ? Number(d.credits.balance || 0) : 0,
    usd: d && d.credits ? Number(d.credits.usd_equivalent || 0) : 0
  };
  arSave({ balance: bal, checked: Date.now() });
  return bal;
}

async function arEstimate(model, prompt, ratio) {
  return await arCall('estimate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: model, input: { prompt: prompt, aspect_ratio: ratio } })
  });
}

async function arCreate(model, prompt, ratio, confirm) {
  const headers = { 'Content-Type': 'application/json' };
  if (confirm) headers['x-mono-confirm'] = String(confirm);
  return await arCall('generations', {
    method: 'POST',
    headers: headers,
    body: JSON.stringify({ model: model, input: { prompt: prompt, aspect_ratio: ratio }, metadata: { app: 'mono' } })
  });
}

async function arRead(id) {
  return await arCall('generations/' + encodeURIComponent(id), { method: 'GET' });
}

function arCredits(est) {
  try { return Number(est.price.credits.amount) || 0; } catch (e) { return 0; }
}
function arUsd(est) {
  try { return Number(est.price.usd.amount) || 0; } catch (e) { return 0; }
}
function arMoney(n) {
  const v = Number(n || 0);
  if (v > 0 && v < 0.01) return v.toFixed(3);
  return (Math.round(v * 100) / 100).toFixed(2);
}

/* ---------- الكارت ---------- */
function artezaCard() {
  const s = arGet();
  const on = arReady();
  const bal = s.balance;

  if (!on) return `<div class="card g-card">
    <div class="row between"><h3>Arteza (توليد صور)</h3><span class="g-dot"></span></div>
    <p class="muted">توليد صور بالموديلات الكبيرة (Nano Banana وFLUX وغيرهم) جوه MONO. المفتاح على سيرفر MONO — التطبيق مش شايله.</p>
    <p class="muted" style="margin:8px 0 0">محتاج حساب جوجل مربوط (كارت جوجل فوق) عشان الخدمة تشتغل.</p>
  </div>`;

  const items = s.items || [];
  return `<div class="card g-card">
    <div class="row between"><h3>Arteza (توليد صور)</h3><span class="g-dot on"></span></div>
    <p class="muted" style="margin:2px 0 8px">${bal
      ? 'الرصيد: <b>' + arMoney(bal.credits) + ' كريدت</b> (~$' + arMoney(bal.usd) + ') — آخر تحديث ' + arAgo(s.checked) + '. الرصيد بيترجع كل يوم.'
      : 'اضغط «تحديث الرصيد» عشان تشوف المتاح.'}</p>
    <div class="row"><button data-aact="bal">تحديث الرصيد</button></div>

    <label style="margin-top:14px">وصف الصورة</label>
    <textarea id="arPrompt" rows="3" placeholder="مثلاً: لوجو بسيط لماركة قهوة، ألوان ترابية، خلفية بيضاء">${esc(s.prompt || '')}</textarea>

    <div class="row" style="gap:10px">
      <div style="flex:1 1 55%;min-width:0">
        <label>الموديل</label>
        <select id="arModel">${AR_MODELS.map(m => `<option value="${m.id}" ${s.model === m.id ? 'selected' : ''}>${esc(m.name)} — ${esc(m.note)}</option>`).join('')}</select>
      </div>
      <div style="flex:1 1 40%;min-width:0">
        <label>المقاس</label>
        <select id="arRatio">${AR_RATIOS.map(r => `<option value="${r}" ${s.ratio === r ? 'selected' : ''}>${r}</option>`).join('')}</select>
      </div>
    </div>

    <div class="row" style="margin-top:12px">
      <button data-aact="est" ${arBusy ? 'disabled' : ''}>احسب التكلفة</button>
      <button class="primary" data-aact="gen" ${arBusy || !s.est ? 'disabled' : ''}>${arBusy ? '…' : 'ولّد الصورة'}</button>
    </div>
    <div id="arOut" class="muted" style="margin-top:8px">${arOutText()}</div>

    ${items.length ? `<div style="margin-top:14px"><label>آخر الصور</label>
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(110px,1fr));gap:8px">
      ${items.map(it => `<a href="${esc(it.url)}" target="_blank" rel="noopener" style="display:block">
        <img src="${esc(it.url)}" alt="${esc((it.prompt || '').slice(0, 60))}" style="width:100%;border-radius:10px;display:block">
        <span class="muted" style="font-size:11px">${esc(it.model || '')} · ${arMoney(it.credits)} كريدت</span>
      </a>`).join('')}
      </div></div>` : ''}
  </div>`;
}

function arOutText() {
  const s = arGet();
  if (!s.est) return 'التكلفة بتتحسب قبل أي خصم — اضغط «احسب التكلفة» الأول.';
  const c = arCredits(s.est), u = arUsd(s.est);
  const bal = s.balance ? arMoney(s.balance.credits) : '؟';
  return 'التكلفة: <b>' + arMoney(c) + ' كريدت</b> (~$' + arMoney(u) + ') — رصيدك ' + bal + ' كريدت.' +
    (s.est.affordable === false ? ' <b>الرصيد مش كافي.</b>' : '');
}

function arOut(html) {
  const el = $('#arOut');
  if (el) el.innerHTML = html;
}

/* ---------- الأفعال ---------- */
function arReadForm() {
  const p = $('#arPrompt'), m = $('#arModel'), r = $('#arRatio');
  return {
    prompt: p ? p.value.trim() : (arGet().prompt || ''),
    model: m ? m.value : (arGet().model || 'nano-banana-3'),
    ratio: r ? r.value : (arGet().ratio || '1:1')
  };
}

async function arDoBalance() {
  if (arBusy) return;
  arBusy = true;
  arOut('بجيب الرصيد…');
  try {
    const b = await arBalance();
    arOut('الرصيد: <b>' + arMoney(b.credits) + ' كريدت</b> (~$' + arMoney(b.usd) + ').');
    if (typeof render === 'function') render();
  } catch (e) {
    arOut(esc(e.message || String(e)));
  } finally {
    arBusy = false;
    const b = document.querySelector('[data-aact="bal"]');
    if (b) b.disabled = false;
  }
}

async function arDoEstimate() {
  if (arBusy) return;
  const f = arReadForm();
  if (!f.prompt) { arOut(AR_ERR.empty); return; }
  arBusy = true;
  arSave({ prompt: f.prompt, model: f.model, ratio: f.ratio });
  arOut('بحسب التكلفة…');
  try {
    const est = await arEstimate(f.model, f.prompt, f.ratio);
    arSave({ est: est });
    if (!arGet().balance) { try { await arBalance(); } catch (e) {} }
    if (typeof render === 'function') render();
    else arOut(arOutText());
  } catch (e) {
    arSave({ est: null });
    arOut(esc(e.message || String(e)));
  } finally {
    arBusy = false;
    /* إعادة الرسم بتحصل وarBusy لسه true، فبنفكّ الزرار بعده */
    const g = document.querySelector('[data-aact="gen"]');
    if (g) { g.disabled = !arGet().est; g.textContent = 'ولّد الصورة'; }
    const b = document.querySelector('[data-aact="est"]');
    if (b) b.disabled = false;
  }
}

async function arDoGenerate() {
  if (arBusy) return;
  const s = arGet();
  const f = arReadForm();
  if (!f.prompt) { arOut(AR_ERR.empty); return; }
  if (!s.est) { arOut('احسب التكلفة الأول.'); return; }
  arBusy = true;
  arSave({ prompt: f.prompt, model: f.model, ratio: f.ratio });
  arOut('بجهّز الصورة…');
  const btn = document.querySelector('[data-aact="gen"]');
  if (btn) { btn.disabled = true; btn.textContent = '…'; }
  try {
    let gen = null;
    try {
      gen = await arCreate(f.model, f.prompt, f.ratio, null);
    } catch (e) {
      if (e.message === 'confirm' && e.estimate) {
        const c = arCredits(e.estimate);
        if (!window.confirm('الصورة دي تكلفتها ' + arMoney(c) + ' كريدت — تكمل؟')) { arOut('اتلغى — مفيش خصم.'); return; }
        gen = await arCreate(f.model, f.prompt, f.ratio, c);
      } else throw e;
    }
    /* بعض الموديلات بترجع الصورة في نفس النداء، وغيرها محتاج متابعة */
    let tries = 0;
    while (gen && gen.status && ['queued', 'running', 'in_progress', 'processing', 'pending', 'created'].indexOf(gen.status) !== -1 && tries < 40) {
      tries++;
      const pr = gen.progress && typeof gen.progress.percent === 'number' ? ' — ' + Math.round(gen.progress.percent) + '%' : '';
      arOut('الصورة بتتعمل' + pr + '…');
      await new Promise(r => setTimeout(r, 3000));
      gen = await arRead(gen.id);
    }
    if (!gen || gen.status === 'failed') {
      arOut('الصورة فشلت' + (gen && gen.error && gen.error.message ? ': ' + esc(gen.error.message) : '') + ' — الكريدت بيرجع تلقائي.');
      return;
    }
    const files = (gen.output && gen.output.files) || [];
    const img = files.filter(x => x && x.url).map(x => x.url)[0];
    const spent = gen.billing ? Number(gen.billing.credits || 0) : 0;
    const items = (arGet().items || []).slice();
    if (img) items.unshift({ url: img, prompt: f.prompt, model: f.model, credits: spent, ts: Date.now() });
    arSave({ items: items.slice(0, AR_MAX_ITEMS), est: null });
    try { await arBalance(); } catch (e) {}
    if (typeof render === 'function') render();
    arOut(img ? 'خلصت ✓ — نزّل الصورة من تحت.' : 'خلصت بس مفيش رابط صورة في الرد.');
  } catch (e) {
    arOut(esc(e.message || String(e)));
  } finally {
    arBusy = false;
    const b2 = document.querySelector('[data-aact="gen"]');
    if (b2) { b2.disabled = false; b2.textContent = 'ولّد الصورة'; }
  }
}

/* ---------- الأحداث ---------- */
document.addEventListener('click', function (e) {
  const el = e.target.closest ? e.target.closest('[data-aact]') : null;
  if (!el) return;
  const a = String(el.dataset.aact || '');
  if (a === 'bal') { arDoBalance(); return; }
  if (a === 'est') { arDoEstimate(); return; }
  if (a === 'gen') { arDoGenerate(); return; }
});

/* أول ما الإعدادات تتفتح: رصيد حديث مرة كل ١٠ دقايق */
function arMaybeSync() {
  const s = arGet();
  if (!arReady() || arBusy) return;
  if (s.checked && (Date.now() - s.checked) < 10 * 60 * 1000) return;
  arBusy = true;
  arBalance().then(function () {
    arBusy = false;
    try { if (typeof S !== 'undefined' && S.tab === 'settings' && typeof render === 'function') render(); } catch (e) {}
  }).catch(function () { arBusy = false; });
}
