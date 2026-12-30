'use strict';
/* ---------- وكيل أرقام المنشورات — Marketing Contentory ----------
   أرقام الأسبوع (وصول، تفاعل، حفظ، زيارات بروفايل، متابعين جداد، رسايل، مصدر المشاهدات)
   + اختياري أرقام الأسبوع اللي قبله → قراءة + تشخيص + ٣ قرارات، عربي مصري.
   كل قرار مربوط برقم، وأي رقم مش موجود يتكتب «ناقص».

   البرومبت في skills/content-numbers.md (بيتقرا وقت التشغيل).
   النداء على /app/gemini. النتايج محليًا + صفوف فايرستور: users/{uid}/contentnums/{id}. */

window.MonoNums = (function () {
  const STORE = 'mono_nums_v1';
  const SKILL = 'skills/content-numbers.md';
  const P = 'nm';
  const MODELS = ['gemini-3.7-flash', 'gemini-3.6-flash', 'gemini-3.5-flash'];
  const MS = 75000;

  let skill = '', busy = false, msg = '', curId = '', hydrated = false;

  /* خانات الأرقام — نفس الستة اللي الوكيل بيفهمها */
  const FIELDS = [
    { id: 'reach',   label: 'وصول',            ph: '12400' },
    { id: 'eng',     label: 'تفاعل',            ph: '640' },
    { id: 'save',    label: 'حفظ',              ph: '48' },
    { id: 'profile', label: 'زيارات بروفايل',   ph: '210' },
    { id: 'follow',  label: 'متابعين جداد',     ph: '37' },
    { id: 'msg',     label: 'رسايل',            ph: '6' }
  ];
  /* المنصات — كل مجموعة أرقام بتتكتب لمنصة واحدة، عشان الوكيل يعرف هو بيحلل أنهي منصة */
  const PLATFORMS = ['تيك توك', 'فيسبوك', 'إنستجرام', 'يوتيوب', 'لينكدإن', 'أخرى'];
  function platSelect(id, val) {
    return `<select id="${id}" style="width:100%;margin-top:6px">` +
      PLATFORMS.map(p => `<option value="${p}"${p === val ? ' selected' : ''}>${p}</option>`).join('') + `</select>`;
  }
  function fieldInputs(prefix) {
    return FIELDS.map(f => `<label class="muted" style="font-size:13px">${f.label}<input id="${prefix}${f.id}" inputmode="numeric" dir="ltr" placeholder="${f.ph}" style="width:100%;margin-top:4px;text-align:center"></label>`).join('');
  }
  function readFields(prefix) {
    const o = {};
    FIELDS.forEach(f => {
      const el = document.getElementById(prefix + f.id);
      const v = el ? String(el.value || '').trim() : '';
      if (v) o[f.id] = v;
    });
    return o;
  }
  function fieldsText(o) {
    return FIELDS.filter(f => o[f.id]).map(f => f.label + ': ' + o[f.id]).join('\n');
  }
  function metricsOf(cur, prev) {
    const num = (v) => (window.MonoChart && window.MonoChart.num) ? window.MonoChart.num(v) : (isFinite(parseFloat(v)) ? parseFloat(v) : null);
    return FIELDS.map(f => {
      const c = cur[f.id] !== undefined ? num(cur[f.id]) : null;
      const p = prev && prev[f.id] !== undefined ? num(prev[f.id]) : null;
      if (c === null && p === null) return null;
      return { id: f.id, label: f.label, value: c, prev: p };
    }).filter(Boolean);
  }

  function rows() { try { const a = JSON.parse(localStorage.getItem(STORE) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function setRows(a) { try { localStorage.setItem(STORE, JSON.stringify(a.slice(0, 40))); } catch (e) {} }
  function curRow() { return rows().find(r => r.id === curId) || null; }
  function fdate(t) { try { return new Date(t).toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' }); } catch (e) { return ''; } }

  async function loadSkill() {
    if (skill) return skill;
    try {
      const r = await fetch(SKILL + '?v=' + (window.__IV || '0'), { cache: 'no-cache' });
      if (r.ok) { const t = await r.text(); if (t && t.length > 300) skill = t; }
    } catch (e) {}
    if (!skill) skill = 'إنت محلل أرقام محتوى. المدخل أرقام أسبوع. المخرج عربي مصري: قراءة + تشخيص + ٣ قرارات، كل قرار مربوط برقم من المدخل. أي رقم ناقص اكتبه «ناقص» ومتخمّنش. ممنوع وعود أو نصايح عامة.';
    return skill;
  }

  async function callTimed(sys, user, model) {
    const prev = (S && S.settings) ? S.settings.model : '';
    let timer = 0;
    try {
      if (S && S.settings) S.settings.model = model;
      const call = callLLM(sys, user);
      const timeout = new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('timeout')), MS); });
      return await Promise.race([call, timeout]);
    } finally {
      clearTimeout(timer);
      if (S && S.settings) S.settings.model = prev;
    }
  }
  async function callBest(sys, user) {
    let lastErr = null;
    for (const m of MODELS) {
      try { const out = await callTimed(sys, user, m); if (out && out.trim()) return { out: out.trim(), model: m }; }
      catch (e) { lastErr = e; }
    }
    throw lastErr || new Error('مفيش موديل رد');
  }

  function say(t) { msg = t; const el = document.getElementById(P + 'Msg'); if (el) el.textContent = t; }

  function outHTML(row) {
    if (!row) return '';
    return `
      <div class="card" id="${P}OutCard">
        <div class="row between"><h3>${esc(row.topic)}</h3><button id="${P}Copy" class="primary">نسخ</button></div>
        <p class="muted" style="margin:6px 0 0">${esc(fdate(row.at))} · ${esc(row.model || '')}</p>
        <pre id="${P}Out" dir="auto" style="white-space:pre-wrap;word-break:break-word;font-family:inherit;line-height:1.9;margin-top:12px">${esc(row.output)}</pre>
      </div>
      ${chartHTML(row)}`;
  }

  function hasPrev(m) { return (m || []).some(x => x.value !== null && x.prev !== null && x.prev > 0); }
  function chartHTML(row) {
    const m = row && row.metrics;
    if (!m || !m.length || !window.MonoChart) return '';
    const h = Math.max(150, m.filter(x => x.value !== null).length * 46 + 40);
    return `<div class="card" id="${P}ChartCard">
      <div class="row between"><h3>الرسم البياني</h3><span class="muted" style="font-size:12px">من الأرقام اللي كتبتها بس</span></div>
      <div style="height:${h}px;margin-top:10px"><canvas id="${P}Chart"></canvas></div>
      ${hasPrev(m) ? `<p class="muted" style="margin:14px 0 4px">التغيير عن الأسبوع اللي قبله</p><div style="height:${h}px"><canvas id="${P}Chart2"></canvas></div>` : ''}
    </div>`;
  }
  function drawCharts() {
    const row = curRow();
    if (!row || !row.metrics || !window.MonoChart) return;
    try {
      window.MonoChart.draw(P + 'Chart', row.metrics);
      if (hasPrev(row.metrics)) window.MonoChart.drawChange(P + 'Chart2', row.metrics);
    } catch (e) {}
  }

  function page() {
    const list = rows(); const row = curRow();
    return `
    <div class="row between" style="align-items:flex-start">
      <div>
        <h2 style="margin:0">وكيل أرقام المنشورات</h2>
        <span class="muted">Marketing Contentory · أرقام الأسبوع → تشخيص و٣ قرارات</span>
        ${window.toolPreLine ? window.toolPreLine('nums') : ''}
      </div>
      <button data-act="tab" data-v="home">رجوع</button>
    </div>

    <div class="card" style="margin-top:12px">
      <label class="muted" for="nmPlatform">المنصة</label>
      ${platSelect('nmPlatform', 'تيك توك')}
      <label class="muted" for="nmWeek" style="display:block;margin-top:12px">الأسبوع</label>
      <input id="nmWeek" placeholder="مثال: ٢١–٢٧ ديسمبر" style="width:100%;margin-top:6px">
      <div class="muted" style="margin-top:12px;font-size:13px">أرقام الأسبوع — اكتب اللي عندك بس، وسيب الباقي فاضي</div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:8px">${fieldInputs('nm_')}</div>
      <label style="display:flex;gap:8px;align-items:center;margin-top:14px;cursor:pointer">
        <input type="checkbox" id="nmPrevOn"> <span class="muted">عندي أرقام الأسبوع اللي قبله (بتظهر رسمة التغيير %)</span>
      </label>
      <div id="nmPrevBox" style="display:none;margin-top:8px">
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">${fieldInputs('nmPrev_')}</div>
      </div>
      <div class="row" style="margin-top:12px">
        <button id="${P}Go" class="primary" ${busy ? 'disabled' : ''}>${busy ? 'بيحلل…' : 'حلّل الأرقام'}</button>
        <button data-nmpaste="1">الصق أرقام بدل الخانات</button>
        <button data-nmbuffer="1">هات من Buffer</button>
      </div>
      <div id="nmPasteBox" style="display:none;margin-top:10px">
        <textarea id="nmPaste" rows="4" placeholder="وصول: 12,400&#10;تفاعل: 640&#10;حفظ: 48" style="width:100%"></textarea>
        <div class="row" style="margin-top:8px"><button data-nmfill="1">املأ الخانات</button><button data-nmfill="prev">املأ خانات الأسبوع اللي قبله</button></div>
      </div>
      <p class="muted" id="${P}Msg" style="margin:8px 0 0">${esc(msg)}</p>
    </div>

    ${outHTML(row)}

    ${list.length ? `<div class="card"><h3>تحليلات قبل كده (${list.length})</h3>
      ${list.map(r => `<div class="row between" style="margin-top:8px;gap:10px">
        <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(r.topic)}</span>
        <span class="row" style="flex:0 0 auto;gap:6px"><button data-${P}="${esc(r.id)}">عرض</button><button data-${P}del="${esc(r.id)}">حذف</button></span>
      </div>`).join('')}</div>` : ''}`;
  }

  async function generate() {
    if (busy) return;
    const g = id => ((document.getElementById(id) || {}).value || '').trim();
    const week = g('nmWeek');
    const plat = g('nmPlatform');
    const cur = readFields('nm_');
    const prevOn = !!(document.getElementById('nmPrevOn') || {}).checked;
    const prevF = prevOn ? readFields('nmPrev_') : {};
    const nums = fieldsText(cur), prev = fieldsText(prevF);
    if (!nums) { say('اكتب رقم واحد على الأقل من خانات الأسبوع'); return; }
    if (typeof srvLinked === 'function' && !srvLinked()) { say('سجّل دخول بحسابك في MONO من الإعدادات الأول'); return; }
    busy = true; say('بيحلل… من ١٠ لـ ٣٠ ثانية'); render();
    try {
      const sys = await loadSkill();
      const user = 'المنصة: ' + (plat || 'مش محددة') + '\n\nالأسبوع: ' + (week || 'مش محدد') + '\n\nأرقام الأسبوع:\n' + nums +
        (prev ? '\n\nأرقام الأسبوع اللي قبله:\n' + prev : '\n\n(مفيش أرقام للأسبوع اللي قبله)') +
        '\n\nاكتب الملف كامل بالشكل اللي في التعليمات، عربي مصري، من غير أي كلام قبله أو بعده.' +
        (window.toolPreNote ? window.toolPreNote('nums') : '');
      const res = await callBest(sys, user);
      let metrics = [];
      try { metrics = metricsOf(cur, prevF); } catch (e) {}
      const row = { id: uid(), at: Date.now(), topic: (week || 'أرقام أسبوع') + (plat ? ' — ' + plat : ''), platform: plat, model: res.model, output: res.out, metrics: metrics, inputs: { cur: cur, prev: prevF } };
      const all = rows(); all.unshift(row); setRows(all);
      curId = row.id;
      try { if (window.MonoShared) window.MonoShared.add({ tool: 'nums', title: row.topic, text: row.output }); } catch (e) {}
      if (window.MonoFBNums) { try { window.MonoFBNums.save(row); } catch (e) {} }
      busy = false; say('خلص — ' + Math.round(res.out.length / 100) / 10 + 'k حرف');
      render();
      const c = document.getElementById(P + 'OutCard'); if (c) c.scrollIntoView({ block: 'start' });
    } catch (e) {
      busy = false; say('فشل: ' + ((e && e.message) || e)); render();
    } finally { if (busy) { busy = false; render(); } }
  }

  async function copyOut() {
    const row = curRow(); if (!row) return;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(row.output || '');
      else { const ta = document.createElement('textarea'); ta.value = row.output || ''; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); }
      toast('اتنسخ');
    } catch (e) { toast('تعذر النسخ'); }
  }

  function afterRender(tab) {
    if (tab !== 'nums') return;
    if (!hydrated && window.MonoFBNums) {
      hydrated = true;
      window.MonoFBNums.list().then(list => {
        if (!list || !list.length) return;
        const local = rows(); const ids = new Set(local.map(r => r.id));
        const add = list.filter(r => !ids.has(r.id));
        if (!add.length) return;
        setRows(local.concat(add).sort((a, b) => (b.at || 0) - (a.at || 0)));
        render();
      }).catch(() => {});
    }
    drawCharts();
    const go = document.getElementById(P + 'Go'); if (go) go.addEventListener('click', generate);
    const pv = document.getElementById('nmPrevOn'), pvb = document.getElementById('nmPrevBox');
    if (pv && pvb) pv.addEventListener('change', () => { pvb.style.display = pv.checked ? 'block' : 'none'; });
    const pbtn = document.querySelector('[data-nmpaste]'), pbox = document.getElementById('nmPasteBox');
    if (pbtn && pbox) pbtn.addEventListener('click', () => { pbox.style.display = pbox.style.display === 'none' ? 'block' : 'none'; });
    document.querySelectorAll('[data-nmbuffer]').forEach(b => b.addEventListener('click', async () => {
      if (!window.MonoBuffer) { say('Buffer مش متاح في النسخة دي'); return; }
      say('بقرا من Buffer…');
      try {
        await window.MonoBuffer.load('');
        let s = window.MonoBuffer.summary(30);
        if (!s || !s.posts) s = window.MonoBuffer.summary(365);
        if (!s || !s.posts) { say('Buffer مرجّعش أي بوست منشور'); return; }
        const set = (id, v) => { const e = document.getElementById(id); if (e) e.value = String(v); };
        set('nm_reach', s.totals.reach);
        set('nm_eng', s.totals.engagement);
        set('nm_save', s.totals.saves);
        say('اتملى من Buffer: ' + s.posts + ' بوست على ' + s.channels.join(' + ') + ' (آخر ' + s.days + ' يوم) — زيارات البروفايل والمتابعين والرسايل مش موجودة في Buffer، سيبها فاضية أو اكتبها بنفسك.');
      } catch (e) { say('فشل: ' + ((e && e.message) || e)); }
    }));
    document.querySelectorAll('[data-nmfill]').forEach(b => b.addEventListener('click', () => {
      const txt = ((document.getElementById('nmPaste') || {}).value || '').trim();
      if (!txt) { say('الصق الأرقام في المربع الأول'); return; }
      const isPrev = b.getAttribute('data-nmfill') === 'prev';
      const parsed = window.MonoChart ? window.MonoChart.parse(txt) : {};
      let filled = 0;
      FIELDS.forEach(f => {
        if (parsed[f.id] !== undefined) {
          const el = document.getElementById((isPrev ? 'nmPrev_' : 'nm_') + f.id);
          if (el) { el.value = String(parsed[f.id].value); filled++; }
        }
      });
      if (isPrev) { const c = document.getElementById('nmPrevOn'); if (c) { c.checked = true; const bx = document.getElementById('nmPrevBox'); if (bx) bx.style.display = 'block'; } }
      say(filled ? ('اتملى ' + filled + ' خانة') : 'مقدرتش أقرا أرقام من النص ده');
    }));
    const cp = document.getElementById(P + 'Copy'); if (cp) cp.addEventListener('click', copyOut);
    document.querySelectorAll('[data-' + P + 'del]').forEach(b => b.addEventListener('click', async () => {
      const id = b.getAttribute('data-' + P + 'del');
      setRows(rows().filter(r => r.id !== id));
      if (curId === id) curId = '';
      if (window.MonoFBNums && window.MonoFBNums.del) { try { await window.MonoFBNums.del(id); } catch (e) {} }
      render();
    }));
    document.querySelectorAll('[data-' + P + ']').forEach(b => b.addEventListener('click', () => {
      curId = b.getAttribute('data-' + P); msg = ''; render();
      const c = document.getElementById(P + 'OutCard'); if (c) c.scrollIntoView({ block: 'start' });
    }));
  }

  return { page: page, afterRender: afterRender, generate: generate, rows: rows };
})();
