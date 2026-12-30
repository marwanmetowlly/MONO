'use strict';
/* ---------- وكيل العروض للعملاء — Marketing Contentory ----------
   نوع العميل + اللي محتاجه → عرض صفحة واحدة عربي مصري.
   الأسعار من skills/content-pricing.md بس: أي بند مش فيه = «ناقص — محتاج تحدده مروان».
   النداء على /app/gemini. النتايج محليًا + صفوف فايرستور: users/{uid}/contentoffers/{id}. */

window.MonoOffers = (function () {
  const STORE = 'mono_offers_v1';
  const SKILLS = ['skills/content-offers.md', 'skills/content-pricing.md'];
  const EDITOR = 'skills/content-offers-editor.md';
  const P = 'of';
  const MODELS = ['gemini-3.7-flash', 'gemini-3.6-flash', 'gemini-3.5-flash'];
  const MS = 75000;

  let skill = '', editorText = '', busy = false, msg = '', curId = '', hydrated = false;

  function rows() { try { const a = JSON.parse(localStorage.getItem(STORE) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function setRows(a) { try { localStorage.setItem(STORE, JSON.stringify(a.slice(0, 40))); } catch (e) {} }
  function curRow() { return rows().find(r => r.id === curId) || null; }
  function fdate(t) { try { return new Date(t).toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' }); } catch (e) { return ''; } }

  async function loadSkill() {
    if (skill) return skill;
    const out = [];
    for (const f of SKILLS) {
      try {
        const r = await fetch(f + '?v=' + (window.__IV || '0'), { cache: 'no-cache' });
        if (r.ok) { const t = await r.text(); if (t && t.trim()) out.push('=== ' + f + ' ===\n' + t); }
      } catch (e) {}
    }
    skill = out.join('\n\n') || 'إنت بتكتب عرض خدمة. الأسعار من الملف بس، وأي سعر مش موجود تكتب «ناقص». ممنوع اختراع سعر أو خصم أو وعد بالنتايج.';
    return skill;
  }

  async function loadEditor() {
    if (editorText) return editorText;
    try {
      const r = await fetch(EDITOR + '?v=' + (window.__IV || '0'), { cache: 'no-cache' });
      if (r.ok) { const t = await r.text(); if (t && t.length > 200) editorText = t; }
    } catch (e) {}
    if (!editorText) editorText = 'إنت مراجع إملاء. صحّح أي غلطة في النص (بيشرع→بيبدأ، متفصلة→مفصلة)، شيل الإنجليزي الزيادة، سيب الأسعار زي ما هي، وسيب آخر سطر «راجع السعر قبل الإرسال». رجّع النص كامل بس.';
    return editorText;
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
      </div>`;
  }

  function page() {
    const list = rows(); const row = curRow();
    return `
    <div class="row between" style="align-items:flex-start">
      <div>
        <h2 style="margin:0">وكيل العروض للعملاء</h2>
        <span class="muted">Marketing Contentory · عرض صفحة واحدة من ملف الأسعار</span>
        ${window.toolPreLine ? window.toolPreLine('offers') : ''}
      </div>
      <button data-act="tab" data-v="home">رجوع</button>
    </div>

    <div class="card" style="margin-top:12px">
      <label class="muted" for="ofClient">العميل / نوع النشاط</label>
      <input id="ofClient" placeholder="مثال: عيادة أسنان في سموحة" style="width:100%;margin-top:6px">
      <label class="muted" for="ofNeed" style="display:block;margin-top:10px">محتاج إيه</label>
      <textarea id="ofNeed" rows="4" placeholder="مثال: محتاج محتوى شهري للصفحة، عنده صفحة إنستجرام بس ومش بينزل بانتظام" style="width:100%;margin-top:6px"></textarea>
      <label class="muted" for="ofExtra" style="display:block;margin-top:10px">أي تفاصيل إضافية (اختياري)</label>
      <textarea id="ofExtra" rows="2" placeholder="مثال: عايز يبدأ أول الشهر، ومهتم بتيك توك" style="width:100%;margin-top:6px"></textarea>
      <div class="row" style="margin-top:12px"><button id="${P}Go" class="primary" ${busy ? 'disabled' : ''}>${busy ? 'بيكتب…' : 'اعمل العرض'}</button></div>
      <p class="muted" id="${P}Msg" style="margin:8px 0 0">${esc(msg)}</p>
    </div>

    ${outHTML(row)}

    ${list.length ? `<div class="card"><h3>عروض قبل كده (${list.length})</h3>
      ${list.map(r => `<div class="row between" style="margin-top:8px;gap:10px">
        <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(r.topic)}</span>
        <span class="row" style="flex:0 0 auto;gap:6px"><button data-${P}="${esc(r.id)}">عرض</button><button data-${P}del="${esc(r.id)}">حذف</button></span>
      </div>`).join('')}</div>` : ''}`;
  }

  async function generate() {
    if (busy) return;
    const g = id => ((document.getElementById(id) || {}).value || '').trim();
    const client = g('ofClient'), need = g('ofNeed'), extra = g('ofExtra');
    if (!client || !need) { say('اكتب العميل ومحتاجه الأول'); return; }
    if (typeof srvLinked === 'function' && !srvLinked()) { say('اررب حساب جوجل من الإعدادات الأول'); return; }
    busy = true; say('بيكتب العرض…'); render();
    try {
      const sys = await loadSkill();
      const user = 'العميل: ' + client + '\nمحتاجه: ' + need + (extra ? '\nتفاصيل إضافية: ' + extra : '') +
        '\n\nاكتب العرض بالشكل اللي في التعليمات، عربي مصري، من غير أي كلام قبله أو بعده.' +
        (window.toolPreNote ? window.toolPreNote('offers') : '');
      const res = await callBest(sys, user);
      let out = res.out, model = res.model;
      try {
        say('مراجعة إملاء… خطوة أخيرة');
        const ed = await loadEditor();
        const fixed = await callBest(ed, 'العرض اللي عايز تراجعه:\n\n' + out);
        if (fixed.out && fixed.out.length > out.length * 0.6) { out = fixed.out; model = fixed.model + ' + مراجع'; }
      } catch (e) {}
      const row = { id: uid(), at: Date.now(), topic: client, model: model, output: out };
      const all = rows(); all.unshift(row); setRows(all);
      curId = row.id;
      try { if (window.MonoShared) window.MonoShared.add({ tool: 'offers', title: row.topic, text: row.output }); } catch (e) {}
      if (window.MonoFBOf) { try { window.MonoFBOf.save(row); } catch (e) {} }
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
    if (tab !== 'offers') return;
    if (!hydrated && window.MonoFBOf) {
      hydrated = true;
      window.MonoFBOf.list().then(list => {
        if (!list || !list.length) return;
        const local = rows(); const ids = new Set(local.map(r => r.id));
        const add = list.filter(r => !ids.has(r.id));
        if (!add.length) return;
        setRows(local.concat(add).sort((a, b) => (b.at || 0) - (a.at || 0)));
        render();
      }).catch(() => {});
    }
    const go = document.getElementById(P + 'Go'); if (go) go.addEventListener('click', generate);
    const cp = document.getElementById(P + 'Copy'); if (cp) cp.addEventListener('click', copyOut);
    document.querySelectorAll('[data-' + P + 'del]').forEach(b => b.addEventListener('click', async () => {
      const id = b.getAttribute('data-' + P + 'del');
      setRows(rows().filter(r => r.id !== id));
      if (curId === id) curId = '';
      if (window.MonoFBOf && window.MonoFBOf.del) { try { await window.MonoFBOf.del(id); } catch (e) {} }
      render();
    }));
    document.querySelectorAll('[data-' + P + ']').forEach(b => b.addEventListener('click', () => {
      curId = b.getAttribute('data-' + P); msg = ''; render();
      const c = document.getElementById(P + 'OutCard'); if (c) c.scrollIntoView({ block: 'start' });
    }));
  }

  return { page: page, afterRender: afterRender, generate: generate, rows: rows };
})();
