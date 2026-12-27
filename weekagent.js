'use strict';
/* ---------- وكيل الأسبوع — Marketing Contentory ----------
   مروان بيكتب الموضوع (سطر أو اتنين) → الوكيل بيرجّع ملف واحد فيه:
   سكريبت ريل تيك توك + ٣ بوستات لينكدإن (الحد/التلات/الخميس) + كابشن وهاشتاجات.

   البرومبت نفسه مش مكتوب هنا: بيتقرا من skills/week-agent.md في نفس الموقع،
   عشان الملف يفضل هو المصدر الوحيد اللي بيتعدّل. لو الفتح فشل (أول تشغيل أوفلاين)
   بيرجع لنسخة مختصرة مدمجة.

   النداء بيمر على /app/gemini على سيرفر MONO — مفيش أي مفتاح في المتصفح.
   النتيجة بتتحفظ محليًا + صف في فايرستور: users/{uid}/weekagent/{id}. */

window.MonoWeek = (function () {
  const STORE = 'mono_week_v1';
  const SKILL_URL = 'skills/week-agent.md';
  const KEEP = 40;
  const EDITOR_URL = 'skills/week-agent-editor.md';
  /* موديلات مجانية بترتيب الأولوية — لو واحد علّق أو فشل بننزل للتالي */
  const MODELS = ['gemini-3.7-flash', 'gemini-3.6-flash', 'gemini-3.5-flash'];
  const CALL_MS = 75000;      /* أي نداء يعلّق أكتر من كده يتقطع، مفيش جولة تفضل معلقة */
  const EDIT_MS = 75000;

  /* نسخة احتياطية قصيرة — لو ملف المهارة مش متاح */
  const FALLBACK = [
    'إنت مسؤول محتوى Marketing Contentory (علامة مروان في التسويق).',
    'المدخل: موضوع. المخرج: ملف واحد فيه: سكريبت ريل تيك توك (~٣٥ ثانية: هوك في أول ثانيتين + لقطات + إقفال)،',
    '٣ بوستات لينكدإن (الحد/التلات/الخميس)، كابشن وهاشتاجات لكل واحد، وملاحظات إنتاج.',
    'قواعد ثابتة: عربي مصري في الكابشن من غير إنجليزي كتير؛ مفيش موسيقى خالص (SFX بس)؛',
    'CTA متابعة + شير + كومنت وممنوع «احفظ الفيديو»؛ صوت AI مصري مش صوت مروان؛',
    'لوجو + متابعة في آخر الريل؛ مفيش أرقام أو قصص مخترعة — اكتب [محتاج رقم] بدل التخمين؛',
    'مفيش كلام سياسي؛ ممنوع الـAI tells (مش X لكن Y، سؤال بيجاوب نفسه، «الحقيقة هي»، شرطة طويلة، بروكري).'
  ].join(' ');

  let skillText = '', editorText = '';
  let busy = false;
  let msg = '';
  let curId = '';
  let hydrated = false;

  function rows() {
    try { const a = JSON.parse(localStorage.getItem(STORE) || '[]'); return Array.isArray(a) ? a : []; }
    catch (e) { return []; }
  }
  function setRows(a) {
    try { localStorage.setItem(STORE, JSON.stringify(a.slice(0, KEEP))); } catch (e) {}
  }
  function curRow() { return rows().find(r => r.id === curId) || null; }
  function fdate(t) {
    try { return new Date(t).toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' }); }
    catch (e) { return ''; }
  }

  async function loadSkill() {
    if (skillText) return skillText;
    try {
      const r = await fetch(SKILL_URL + '?v=' + (window.__IV || '0'), { cache: 'no-cache' });
      if (r.ok) {
        const t = await r.text();
        if (t && t.length > 400) skillText = t;
      }
    } catch (e) {}
    if (!skillText) skillText = FALLBACK;
    return skillText;
  }

  async function loadEditor() {
    if (editorText) return editorText;
    try {
      const r = await fetch(EDITOR_URL + '?v=' + (window.__IV || '0'), { cache: 'no-cache' });
      if (r.ok) {
        const t = await r.text();
        if (t && t.length > 300) editorText = t;
      }
    } catch (e) {}
    if (!editorText) editorText = 'إنت محرر. رجّع نفس الملف بس بعد إصلاح: أي جملة «مش X، Y» تخليها جملة واحدة، شيل «بس» المكررة، خلي كل بوست ٤–٦ فقرات كل فقرة جملتين، كل بوست ينتهي بسؤال، شيل أي رقم أو [محتاج …]، وصحّح الإملاء.';
    return editorText;
  }

  /* نداء بموديل محدد ومهلة — بيرجع النص أو يرمي */
  async function callTimed(sys, user, model, ms) {
    const prev = (S && S.settings) ? S.settings.model : '';
    let timer = 0;
    try {
      if (S && S.settings) S.settings.model = model;
      const call = callLLM(sys, user);
      const timeout = new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('الموديل ' + model + ' عدّى ' + Math.round(ms / 1000) + ' ثانية من غير رد')), ms); });
      return await Promise.race([call, timeout]);
    } finally {
      clearTimeout(timer);
      if (S && S.settings) S.settings.model = prev;
    }
  }

  /* بيجرب الموديلات بالترتيب، وأول واحد بيرد بنستخدمه */
  async function callBest(sys, user, ms) {
    let lastErr = null;
    for (const m of MODELS) {
      try {
        const out = await callTimed(sys, user, m, ms);
        if (out && out.trim()) return { out: out.trim(), model: m };
      } catch (e) { lastErr = e; }
    }
    throw lastErr || new Error('مفيش موديل رد');
  }

  function say(t) { msg = t; const el = document.getElementById('wkMsg'); if (el) el.textContent = t; }

  function outHTML(row) {
    if (!row) return '';
    return `
      <div class="card" id="wkOutCard">
        <div class="row between"><h3>${esc(row.topic)}</h3><button id="wkCopy" class="primary">نسخ الملف</button></div>
        <p class="muted" style="margin:6px 0 0">${esc(fdate(row.at))} · ${esc(row.model || '')}</p>
        <pre id="wkOut" dir="auto" style="white-space:pre-wrap;word-break:break-word;font-family:inherit;line-height:1.9;margin-top:12px">${esc(row.output)}</pre>
      </div>`;
  }

  function page() {
    const list = rows();
    const row = curRow();
    return `
    <div class="row between" style="align-items:flex-start">
      <div>
        <h2 style="margin:0">وكيل الأسبوع</h2>
        <span class="muted">Marketing Contentory · سكريبت ريل + ٣ بوستات لينكدإن</span>
        ${window.toolPreLine ? window.toolPreLine('week') : ''}
      </div>
      <button data-act="tab" data-v="home">رجوع</button>
    </div>

    <div class="card" style="margin-top:12px">
      <label class="muted" for="wkTopic">الموضوع</label>
      <textarea id="wkTopic" rows="3" placeholder="مثال: ليه صفحتك مش بتبيع" style="width:100%;margin-top:6px"></textarea>
      <label class="muted" for="wkNotes" style="display:block;margin-top:10px">حاجة تحب تركز عليها (اختياري)</label>
      <textarea id="wkNotes" rows="2" placeholder="مثال: الجمهور أصحاب محلات صغيرة في إسكندرية" style="width:100%;margin-top:6px"></textarea>
      <div class="row" style="margin-top:12px">
        <button id="wkGo" class="primary" ${busy ? 'disabled' : ''}>${busy ? 'بيكتب…' : 'ولّد الملف'}</button>
      </div>
      <p class="muted" id="wkMsg" style="margin:8px 0 0">${esc(msg)}</p>
    </div>

    ${outHTML(row)}

    ${list.length ? `<div class="card"><h3>ملفات قبل كده (${list.length})</h3>
      ${list.map(r => `<div class="row between" style="margin-top:8px;gap:10px">
        <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(r.topic)}</span>
        <span class="row" style="flex:0 0 auto;gap:6px"><button data-wk="${esc(r.id)}">عرض</button><button data-wkdel="${esc(r.id)}">حذف</button></span>
      </div>`).join('')}</div>` : ''}

    <p class="muted" style="font-size:12px;line-height:1.8">مبني على marketingskills (MIT، Corey Haines) و agency-agents (MIT، AgentLand Contributors) — التفاصيل في <span dir="ltr">skills/week-agent.md</span>.</p>`;
  }

  async function copyOut() {
    const row = curRow(); if (!row) return;
    const txt = row.output || '';
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(txt);
      else {
        const ta = document.createElement('textarea');
        ta.value = txt; document.body.appendChild(ta); ta.select();
        document.execCommand('copy'); ta.remove();
      }
      toast('اتنسخ');
    } catch (e) { toast('تعذر النسخ — حدد النص وانسخه بإيدك'); }
  }

  async function generate() {
    if (busy) return;
    const tEl = document.getElementById('wkTopic');
    const nEl = document.getElementById('wkNotes');
    const topic = (tEl && tEl.value || '').trim();
    const notes = (nEl && nEl.value || '').trim();
    if (!topic) { say('اكتب الموضوع الأول'); return; }
    if (typeof srvLinked === 'function' && !srvLinked()) { say('سجّل دخول بحسابك في MONO من الإعدادات الأول'); return; }
    busy = true; say('بيكتب… من ١٠ لـ ٣٠ ثانية'); render();
    try {
      const sys = await loadSkill();
      const today = new Date().toLocaleDateString('ar-EG', { weekday: 'long', day: 'numeric', month: 'long' });
      const user = 'الموضوع: ' + topic + (notes ? '\nملاحظات من مروان: ' + notes : '') +
        '\n\nالنهارده: ' + today + '\nاكتب الملف كامل بالترتيب اللي في التعليمات، من غير أي كلام قبله أو بعده.' +
        (window.toolPreNote ? window.toolPreNote('week') : '');
      say('بيكتب… من ١٠ لـ ٣٠ ثانية');
      const first = await callBest(sys, user, CALL_MS);
      let out = first.out, model = first.model;
      /* محرر تاني: نفس الملف بيتنضف ميكانيكيًا قبل ما يتسلّم */
      try {
        say('بيحرر… خطوة أخيرة');
        const ed = await loadEditor();
        const eUser = 'الموضوع: ' + topic + '\n\nالملف اللي عايز تحرره:\n\n' + out;
        const fixed = await callBest(ed, eUser, EDIT_MS);
        if (fixed.out && fixed.out.length > out.length * 0.5) { out = fixed.out; model = fixed.model + ' + محرر'; }
      } catch (e) { /* لو المحرر فشل، بنسلّم الملف الأول زي ما هو */ }
      const row = { id: uid(), at: Date.now(), topic: topic, notes: notes, model: model, output: out };
      const all = rows(); all.unshift(row); setRows(all);
      curId = row.id;
      if (window.MonoFBWeek) { try { window.MonoFBWeek.save(row); } catch (e) {} }
      busy = false; say('خلص — ' + Math.round(out.length / 100) / 10 + 'k حرف');
      render();
      const c = document.getElementById('wkOutCard'); if (c) c.scrollIntoView({ block: 'start' });
    } catch (e) {
      busy = false; say('فشل: ' + ((e && e.message) || e));
      render();
    } finally {
      if (busy) { busy = false; render(); }   /* مفيش جولة تفضل معلقة تقفل الصفحة */
    }
  }

  function afterRender(tab) {
    if (tab !== 'week') return;
    if (!hydrated && window.MonoFBWeek) {
      hydrated = true;
      window.MonoFBWeek.list().then(list => {
        if (!list || !list.length) return;
        const local = rows(); const ids = new Set(local.map(r => r.id));
        const add = list.filter(r => !ids.has(r.id));
        if (!add.length) return;
        setRows(local.concat(add).sort((a, b) => (b.at || 0) - (a.at || 0)));
        render();
      }).catch(() => {});
    }
    const go = document.getElementById('wkGo');
    if (go) go.addEventListener('click', generate);
    const cp = document.getElementById('wkCopy');
    if (cp) cp.addEventListener('click', copyOut);
    document.querySelectorAll('[data-wkdel]').forEach(b => b.addEventListener('click', async () => {
      const id = b.getAttribute('data-wkdel');
      const all = rows().filter(r => r.id !== id);
      setRows(all);
      if (curId === id) curId = '';
      if (window.MonoFBWeek && window.MonoFBWeek.del) { try { await window.MonoFBWeek.del(id); } catch (e) {} }
      render();
    }));
    document.querySelectorAll('[data-wk]').forEach(b => b.addEventListener('click', () => {
      curId = b.getAttribute('data-wk'); msg = ''; render();
      const c = document.getElementById('wkOutCard'); if (c) c.scrollIntoView({ block: 'start' });
    }));
  }

  return { page: page, afterRender: afterRender, generate: generate, rows: rows };
})();
