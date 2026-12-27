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
      <label class="muted" for="nmWeek">الأسبوع</label>
      <input id="nmWeek" placeholder="مثال: ٢١–٢٧ ديسمبر" style="width:100%;margin-top:6px">
      <label class="muted" for="nmNums" style="display:block;margin-top:10px">أرقام الأسبوع</label>
      <textarea id="nmNums" rows="7" placeholder="وصول: 12,400&#10;تفاعل: 640&#10;حفظ: 48&#10;زيارات بروفايل: 210&#10;متابعين جداد: 37&#10;رسايل / استفسارات: 6&#10;مصدر المشاهدات: For You 70% / متابعين 30%" style="width:100%;margin-top:6px"></textarea>
      <label class="muted" for="nmPrev" style="display:block;margin-top:10px">أرقام الأسبوع اللي قبله (اختياري)</label>
      <textarea id="nmPrev" rows="3" placeholder="وصول: 9,800 / تفاعل: 510 / متابعين جداد: 21" style="width:100%;margin-top:6px"></textarea>
      <div class="row" style="margin-top:12px"><button id="${P}Go" class="primary" ${busy ? 'disabled' : ''}>${busy ? 'بيحلل…' : 'حلّل الأرقام'}</button></div>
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
    const week = g('nmWeek'), nums = g('nmNums'), prev = g('nmPrev');
    if (!nums) { say('اكتب أرقام الأسبوع الأول'); return; }
    if (typeof srvLinked === 'function' && !srvLinked()) { say('اربط حساب جوجل من الإعدادات الأول'); return; }
    busy = true; say('بيحلل… من ١٠ لـ ٣٠ ثانية'); render();
    try {
      const sys = await loadSkill();
      const user = 'الأسبوع: ' + (week || 'مش محدد') + '\n\nأرقام الأسبوع:\n' + nums +
        (prev ? '\n\nأرقام الأسبوع اللي قبله:\n' + prev : '\n\n(مفيش أرقام للأسبوع اللي قبله)') +
        '\n\nاكتب الملف كامل بالشكل اللي في التعليمات، عربي مصري، من غير أي كلام قبله أو بعده.' +
        (window.toolPreNote ? window.toolPreNote('nums') : '');
      const res = await callBest(sys, user);
      let metrics = [];
      try { if (window.MonoChart) metrics = window.MonoChart.list(window.MonoChart.parse(nums), prev ? window.MonoChart.parse(prev) : {}); } catch (e) {}
      const row = { id: uid(), at: Date.now(), topic: week || 'أرقام أسبوع', model: res.model, output: res.out, metrics: metrics };
      const all = rows(); all.unshift(row); setRows(all);
      curId = row.id;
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
