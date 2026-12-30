'use strict';
/* ---------- ورشة المحتوى — ٤ أدوات كانت أسماء من غير صفحات ----------
   كاتب المحتوى (writer) · المونتاج (editing) · صائد الأفكار (ideas) · المدير الفني (visual)
   كل أداة: ملف مهارة في skills/ + مدخلات + مخرج جاهز للنسخ.
   النداء على /app/gemini. النتايج محليًا + صفوف فايرستور: users/{uid}/craft{writer|editing|ideas|visual}/{id}. */

window.MonoCraft = (function () {
  const MODELS = ['gemini-3.7-flash', 'gemini-3.6-flash', 'gemini-3.5-flash'];
  const MS = 75000;
  const PLATFORMS = ['تيك توك', 'فيسبوك', 'إنستجرام', 'لينكدإن'];

  const T = {
    writer: {
      store: 'mono_craft_writer_v1', col: 'craftwriter', skill: 'skills/content-writer.md', p: 'cw',
      title: 'كاتب المحتوى', sub: 'Marketing Contentory · فكرة + زاوية → نص جاهز للنشر', plat: 'تيك توك',
      fields: [
        { id: 'idea', label: 'الفكرة أو الموضوع', ph: 'مثال: صاحب مشروع بيسأل ليه الإعلان مش بيجيب نتيجة', rows: 3 },
        { id: 'angle', label: 'الزاوية المطلوبة', ph: 'مثال: من ناحية الفلوس اللي بتضيع في إعلان غلط', rows: 2 },
        { id: 'format', label: 'الشكل', ph: 'سكريبت ريل (الافتراضي) أو بوست', rows: 1 }
      ],
      build: v => 'الفكرة: ' + v.idea + '\nالزاوية: ' + (v.angle || 'مش محددة') + '\nالشكل: ' + (v.format || 'سكريبت ريل') +
        '\n\nاكتب النص كامل بالشكل اللي في التعليمات، عربي مصري، من غير أي كلام قبله أو بعده.'
    },
    editing: {
      store: 'mono_craft_editing_v1', col: 'craftediting', skill: 'skills/content-editing.md', p: 'ce',
      title: 'المونتاج', sub: 'Marketing Contentory · سكريبت جاهز → خطة مونتاج لقطة بلقطة', plat: 'تيك توك',
      fields: [
        { id: 'script', label: 'السكريبت', ph: 'الصق السكريبت الجاهز هنا — الكلام اللي هيتقال', rows: 8 }
      ],
      build: v => 'السكريبت:\n' + v.script +
        '\n\nطلّع خطة المونتاج كاملة بالشكل اللي في التعليمات، من غير أي كلام قبلها أو بعدها.'
    },
    ideas: {
      store: 'mono_craft_ideas_v1', col: 'craftideas', skill: 'skills/content-ideas.md', p: 'ci',
      title: 'صائد الأفكار', sub: 'Marketing Contentory · مجال أو مشكلة → ١٠ أفكار محتوى', plat: '',
      fields: [
        { id: 'field', label: 'المجال أو الجمهور', ph: 'مثال: أصحاب المشاريع الصغيرة في إسكندرية', rows: 1 },
        { id: 'problem', label: 'المشكلة أو السؤال', ph: 'مثال: مش عارفين يوصلوا لعملاء من السوشيال', rows: 2 },
        { id: 'count', label: 'عدد الأفكار', ph: '١٠', rows: 1 }
      ],
      build: v => 'المجال أو الجمهور: ' + (v.field || 'مش محدد') + '\nالمشكلة: ' + (v.problem || 'مش محددة') +
        '\nعدد الأفكار: ' + (v.count || '١٠') +
        '\n\nطلّع الأفكار بالشكل اللي في التعليمات، من غير أي كلام قبلها أو بعدها.'
    },
    visual: {
      store: 'mono_craft_visual_v1', col: 'craftvisual', skill: 'skills/content-visual.md', p: 'cv',
      title: 'المدير الفني', sub: 'Marketing Contentory · نص أو فكرة → قرارات الشكل + برومبت التوليد', plat: 'تيك توك',
      fields: [
        { id: 'text', label: 'النص أو السكريبت أو فكرة البوست', ph: 'الصق النص الجاهز، أو اكتب الفكرة في سطرين', rows: 5 },
        { id: 'refs', label: 'مراجع بصرية عندك (اختياري)', ph: 'لينك بورد بينترست أو اسم حساب مصمم — سيبها فاضية لو مفيش', rows: 2 }
      ],
      build: v => 'النص أو الفكرة:\n' + v.text + (v.refs ? '\n\nمراجع بصرية من مروان:\n' + v.refs : '') +
        '\n\nطلّع قرارات الشكل كاملة بالشكل اللي في التعليمات، من غير أي كلام قبلها أو بعدها.'
    }
  };

  const skills = {};
  let busy = false, msg = {}, curId = {}, hydrated = {};

  function cfg(tool) { return T[tool] || T.writer; }
  function rows(c) { try { const a = JSON.parse(localStorage.getItem(c.store) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function setRows(c, a) { try { localStorage.setItem(c.store, JSON.stringify(a.slice(0, 40))); } catch (e) {} }
  function curRow(tool) { const c = cfg(tool); return rows(c).find(r => r.id === curId[tool]) || null; }
  function fdate(t) { try { return new Date(t).toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' }); } catch (e) { return ''; } }
  function say(tool, t) { msg[tool] = t; const el = document.getElementById(cfg(tool).p + 'Msg'); if (el) el.textContent = t; }

  async function loadSkill(tool) {
    const c = cfg(tool);
    if (skills[tool]) return skills[tool];
    try {
      const r = await fetch(c.skill + '?v=' + (window.__IV || '0'), { cache: 'no-cache' });
      if (r.ok) { const t = await r.text(); if (t && t.length > 200) skills[tool] = t; }
    } catch (e) {}
    if (!skills[tool]) skills[tool] = 'إنت مساعد محتوى لصفحة Marketing Contentory. التزم بالمدخل وبالملف المطلوب، عربي مصري، ومتخترعش أرقام أو مراجع. أي معلومة ناقصة اكتب «ناقص».';
    return skills[tool];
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

  function platSelect(id, val) {
    return `<select id="${id}" style="width:100%;margin-top:6px">` +
      PLATFORMS.map(p => `<option value="${p}"${p === val ? ' selected' : ''}>${p}</option>`).join('') + `</select>`;
  }

  function fieldHTML(f) {
    const tag = f.rows > 1
      ? `<textarea id="cf_${f.id}" rows="${f.rows}" placeholder="${esc(f.ph)}" style="width:100%;margin-top:6px"></textarea>`
      : `<input id="cf_${f.id}" placeholder="${esc(f.ph)}" style="width:100%;margin-top:6px">`;
    return `<label class="muted" for="cf_${f.id}" style="display:block;margin-top:10px">${esc(f.label)}</label>${tag}`;
  }

  function outHTML(tool, row) {
    if (!row) return '';
    const c = cfg(tool);
    return `
      <div class="card" id="${c.p}OutCard">
        <div class="row between"><h3>${esc(row.topic)}</h3><button id="${c.p}Copy" class="primary">نسخ</button></div>
        <p class="muted" style="margin:6px 0 0">${esc(fdate(row.at))} · ${esc(row.model || '')}</p>
        <pre id="${c.p}Out" dir="auto" style="white-space:pre-wrap;word-break:break-word;font-family:inherit;line-height:1.9;margin-top:12px">${esc(row.output)}</pre>
      </div>`;
  }

  function page(tool) {
    const c = cfg(tool);
    const list = rows(c), row = curRow(tool);
    return `
    <div class="row between" style="align-items:flex-start">
      <div>
        <h2 style="margin:0">${esc(c.title)}</h2>
        <span class="muted">${esc(c.sub)}</span>
        ${window.toolPreLine ? window.toolPreLine(tool) : ''}
      </div>
      <button data-act="tab" data-v="home">رجوع</button>
    </div>

    <div class="card" style="margin-top:12px">
      ${c.plat ? `<label class="muted" for="cf_platform">المنصة</label>${platSelect('cf_platform', c.plat)}` : ''}
      ${c.fields.map(fieldHTML).join('')}
      <div class="row" style="margin-top:12px">
        <button id="${c.p}Go" class="primary" ${busy ? 'disabled' : ''}>${busy ? 'بيشتغل…' : 'ولّد'}</button>
      </div>
      <p class="muted" id="${c.p}Msg" style="margin:8px 0 0">${esc(msg[tool] || '')}</p>
    </div>

    ${outHTML(tool, row)}

    ${list.length ? `<div class="card"><h3>قبل كده (${list.length})</h3>
      ${list.map(r => `<div class="row between" style="margin-top:8px;gap:10px">
        <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(r.topic)}</span>
        <span class="row" style="flex:0 0 auto;gap:6px"><button data-${c.p}="${esc(r.id)}">عرض</button><button data-${c.p}del="${esc(r.id)}">حذف</button></span>
      </div>`).join('')}</div>` : ''}`;
  }

  async function generate(tool) {
    const c = cfg(tool);
    if (busy) return;
    const g = id => ((document.getElementById(id) || {}).value || '').trim();
    const v = {};
    c.fields.forEach(f => { v[f.id] = g('cf_' + f.id); });
    const first = c.fields[0].id;
    if (!v[first]) { say(tool, 'اكتب ' + c.fields[0].label + ' الأول'); return; }
    if (typeof srvLinked === 'function' && !srvLinked()) { say(tool, 'سجّل دخول بحسابك في MONO من الإعدادات الأول'); return; }
    const plat = c.plat ? g('cf_platform') : '';
    const topic = (v[first] || c.title).slice(0, 60) + (plat ? ' — ' + plat : '');
    busy = true; say(tool, 'بيشتغل… من ١٠ لـ ٣٠ ثانية'); render();
    try {
      const sys = await loadSkill(tool);
      const user = (plat ? 'المنصة: ' + plat + '\n\n' : '') + c.build(v) + (window.toolPreNote ? window.toolPreNote(tool) : '');
      const res = await callBest(sys, user);
      const row = { id: uid(), at: Date.now(), topic: topic, platform: plat, model: res.model, output: res.out };
      const all = rows(c); all.unshift(row); setRows(c, all);
      curId[tool] = row.id;
      try { if (window.MonoShared) window.MonoShared.add({ tool: tool, title: row.topic, text: row.output }); } catch (e) {}
      if (window.MonoFBCraft) { try { window.MonoFBCraft.save(c.col, row); } catch (e) {} }
      busy = false; say(tool, 'خلص — ' + Math.round(res.out.length / 100) / 10 + 'k حرف');
      render();
      const el = document.getElementById(c.p + 'OutCard'); if (el) el.scrollIntoView({ block: 'start' });
    } catch (e) {
      busy = false; say(tool, 'فشل: ' + ((e && e.message) || e)); render();
    } finally { if (busy) { busy = false; render(); } }
  }

  async function copyOut(tool) {
    const row = curRow(tool); if (!row) return;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(row.output || '');
      else { const ta = document.createElement('textarea'); ta.value = row.output || ''; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); }
      toast('اتنسخ');
    } catch (e) { toast('تعذر النسخ'); }
  }

  function afterRender(tab) {
    if (!T[tab]) return;
    const c = cfg(tab);
    if (!hydrated[tab] && window.MonoFBCraft) {
      hydrated[tab] = true;
      window.MonoFBCraft.list(c.col).then(list => {
        if (!list || !list.length) return;
        const local = rows(c); const ids = new Set(local.map(r => r.id));
        const add = list.filter(r => !ids.has(r.id));
        if (!add.length) return;
        setRows(c, local.concat(add).sort((a, b) => (b.at || 0) - (a.at || 0)));
        render();
      }).catch(() => {});
    }
    const go = document.getElementById(c.p + 'Go'); if (go) go.addEventListener('click', () => generate(tab));
    const cp = document.getElementById(c.p + 'Copy'); if (cp) cp.addEventListener('click', () => copyOut(tab));
    document.querySelectorAll('[data-' + c.p + 'del]').forEach(b => b.addEventListener('click', async () => {
      const id = b.getAttribute('data-' + c.p + 'del');
      setRows(c, rows(c).filter(r => r.id !== id));
      if (curId[tab] === id) curId[tab] = '';
      if (window.MonoFBCraft && window.MonoFBCraft.del) { try { await window.MonoFBCraft.del(c.col, id); } catch (e) {} }
      render();
    }));
    document.querySelectorAll('[data-' + c.p + ']').forEach(b => b.addEventListener('click', () => {
      curId[tab] = b.getAttribute('data-' + c.p); msg[tab] = ''; render();
      const el = document.getElementById(c.p + 'OutCard'); if (el) el.scrollIntoView({ block: 'start' });
    }));
  }

  return { page: page, afterRender: afterRender, generate: generate, rows: t => rows(cfg(t)) };
})();
