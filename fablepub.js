'use strict';
/* ---------- وكيل النشر + وكيل التحليل — Fable Forge Tales ----------
   النشر: رقم الحلقة + سطرين أحداث (أو ملف من وكيل الحلقة) → ٣ عناوين يوتيوب + وصف + ٥ هاشتاجات تيك توك
   + كابشن إنستجرام + نص ثامبنيل + سؤال آخر ٣ ثواني.
   التحليل: أرقام الحلقة (أو سكرين شوت) → تشخيص + ٣ قرارات، من غير أي رقم من عند الموديل.

   البرومبتات في skills/fable-publish.md و skills/fable-analytics.md.
   النداء على /app/gemini. النتايج محليًا + صفوف فايرستور: users/{uid}/fablepub/{id}. */

window.MonoPub = (function () {
  const MODELS = ['gemini-3.7-flash', 'gemini-3.6-flash', 'gemini-3.5-flash'];
  const MS = 75000;

  let busy = false, msg = '', curId = '', hydrated = false;
  let shot = null;          /* {mime, data} سكرين شوت التحليل */

  const A = {
    pub: {
      store: 'mono_pub_v1', skill: 'skills/fable-publish.md', p: 'pp',
      title: 'وكيل النشر', sub: 'Fable Forge · عناوين + وصف + هاشتاجات + كابشن'
    },
    stats: {
      store: 'mono_stats_v1', skill: 'skills/fable-analytics.md', p: 'st',
      title: 'وكيل التحليل', sub: 'Fable Forge · أرقام الحلقة → تشخيص و٣ قرارات'
    }
  };
  const texts = {};

  function rows(cfg) { try { const a = JSON.parse(localStorage.getItem(cfg.store) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function setRows(cfg, a) { try { localStorage.setItem(cfg.store, JSON.stringify(a.slice(0, 40))); } catch (e) {} }
  function curRow(cfg) { return rows(cfg).find(r => r.id === curId) || null; }
  function fdate(t) { try { return new Date(t).toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' }); } catch (e) { return ''; } }

  async function loadText(cfg) {
    if (texts[cfg.skill]) return texts[cfg.skill];
    try {
      const r = await fetch(cfg.skill + '?v=' + (window.__IV || '0'), { cache: 'no-cache' });
      if (r.ok) { const t = await r.text(); if (t && t.length > 300) texts[cfg.skill] = t; }
    } catch (e) {}
    if (!texts[cfg.skill]) texts[cfg.skill] = 'You write publishing copy for an English animated-story channel. English only, no Arabic at all. No numbers or performance claims.';
    return texts[cfg.skill];
  }

  async function callTimed(sys, user, model, media) {
    const prev = (S && S.settings) ? S.settings.model : '';
    let timer = 0;
    try {
      if (S && S.settings) S.settings.model = model;
      const call = callLLM(sys, user, media);
      const timeout = new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('timeout')), MS); });
      return await Promise.race([call, timeout]);
    } finally {
      clearTimeout(timer);
      if (S && S.settings) S.settings.model = prev;
    }
  }
  async function callBest(sys, user, media) {
    let lastErr = null;
    for (const m of MODELS) {
      try { const out = await callTimed(sys, user, m, media); if (out && out.trim()) return { out: out.trim(), model: m }; }
      catch (e) { lastErr = e; }
    }
    throw lastErr || new Error('no model answered');
  }

  function say(cfg, t) { msg = t; const el = document.getElementById(cfg.p + 'Msg'); if (el) el.textContent = t; }

  function outHTML(cfg, row) {
    if (!row) return '';
    return `
      <div class="card" id="${cfg.p}OutCard">
        <div class="row between"><h3>${esc(row.topic)}</h3><button id="${cfg.p}Copy" class="primary">نسخ</button></div>
        <p class="muted" style="margin:6px 0 0">${esc(fdate(row.at))} · ${esc(row.model || '')}</p>
        <pre id="${cfg.p}Out" dir="ltr" style="white-space:pre-wrap;word-break:break-word;font-family:inherit;line-height:1.8;margin-top:12px;text-align:left">${esc(row.output)}</pre>
      </div>`;
  }

  function page(which) {
    const cfg = A[which];
    const list = rows(cfg); const row = curRow(cfg);
    const fableList = (window.MonoFable ? window.MonoFable.rows() : []);
    const isStats = which === 'stats';
    return `
    <div class="row between" style="align-items:flex-start">
      <div><h2 style="margin:0">${cfg.title}</h2><span class="muted">${cfg.sub}</span>${window.toolPreLine ? window.toolPreLine(which) : ''}</div>
      <button data-act="tab" data-v="home">رجوع</button>
    </div>

    <div class="card" style="margin-top:12px">
      ${isStats ? `
        <label class="muted" for="stPlat">المنصة</label>
        <select id="stPlat" style="width:100%;margin-top:6px"><option value="يوتيوب">يوتيوب</option><option value="إنستجرام">إنستجرام</option><option value="تيك توك">تيك توك</option></select>
        <label class="muted" for="stChap" style="display:block;margin-top:10px">الفصل / الحلقة</label>
        <input id="stChap" placeholder="Chapter 1" style="width:100%;margin-top:6px">
        <label class="muted" for="stNums" style="display:block;margin-top:10px">الأرقام</label>
        <textarea id="stNums" rows="6" placeholder="views: 94&#10;avg watch time: 0:11&#10;swipe away in first 2s: 78%&#10;completion: 21%&#10;new followers: 0&#10;traffic source: For You 97%&#10;&#10;previous episode: views 129, avg 0:09, swipe 2s 76%" style="width:100%;margin-top:6px"></textarea>
        <div class="row" style="margin-top:10px;gap:10px;align-items:center">
          <input id="stShot" type="file" accept="image/*" style="flex:1;min-width:0">
          <span class="muted" id="stShotNote">${shot ? 'سكرين شوت مرفوع' : 'سكرين شوت (اختياري)'}</span>
        </div>
      ` : `
        <label class="muted" for="ppChap">الفصل / الحلقة</label>
        <input id="ppChap" placeholder="Chapter 2" style="width:100%;margin-top:6px">
        <label class="muted" for="ppEvents" style="display:block;margin-top:10px">سطرين عن أحداثها</label>
        <textarea id="ppEvents" rows="4" placeholder="A key nobody owns turns up inside the mayor's safe. Albert traces it to a locksmith." style="width:100%;margin-top:6px"></textarea>
        ${fableList.length ? `<label class="muted" for="ppPick" style="display:block;margin-top:10px">أو اختار حلقة من وكيل الحلقة</label>
        <select id="ppPick" style="width:100%;margin-top:6px"><option value="">— بدون —</option>
        ${fableList.map(r => `<option value="${esc(r.id)}">${esc(r.topic)}</option>`).join('')}</select>` : ''}
      `}
      <div class="row" style="margin-top:12px"><button id="${cfg.p}Go" class="primary" ${busy ? 'disabled' : ''}>${busy ? 'بيكتب…' : 'ولّد'}</button></div>
      <p class="muted" id="${cfg.p}Msg" style="margin:8px 0 0">${esc(msg)}</p>
    </div>

    ${outHTML(cfg, row)}

    ${list.length ? `<div class="card"><h3>قبل كده (${list.length})</h3>
      ${list.map(r => `<div class="row between" style="margin-top:8px;gap:10px">
        <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(r.topic)}</span>
        <span class="row" style="flex:0 0 auto;gap:6px"><button data-${cfg.p}="${esc(r.id)}">عرض</button><button data-${cfg.p}del="${esc(r.id)}">حذف</button></span>
      </div>`).join('')}</div>` : ''}`;
  }

  function readShot(file, cb) {
    if (!file) return cb(null);
    const fr = new FileReader();
    fr.onload = () => {
      const s = String(fr.result || '');
      const i = s.indexOf(',');
      cb(i > 0 ? { mime: file.type || 'image/png', data: s.slice(i + 1) } : null);
    };
    fr.onerror = () => cb(null);
    fr.readAsDataURL(file);
  }

  async function generate(which) {
    const cfg = A[which];
    if (busy) return;
    const g = id => (document.getElementById(id) || {}).value || '';
    let topic = '', user = '', media = null;
    if (which === 'pub') {
      const chap = g('ppChap').trim(), ev = g('ppEvents').trim();
      const pick = g('ppPick');
      let epFile = '';
      if (pick && window.MonoFable) {
        const r = window.MonoFable.rows().find(x => x.id === pick);
        if (r) epFile = String(r.output || '').slice(0, 9000);
      }
      if (!ev && !epFile) { say(cfg, 'اكتب سطرين عن الحلقة أو اختار حلقة'); return; }
      topic = (chap || 'Episode') + (ev ? ' — ' + ev.slice(0, 60) : '');
      user = 'CHAPTER: ' + (chap || 'not given') + '\n\nEPISODE EVENTS: ' + (ev || '(see the episode file below)') +
        (epFile ? '\n\n=== EPISODE FILE (from the episode agent) ===\n' + epFile : '') +
        '\n\nWrite the full publish pack in English, exact structure, no text before or after.' +
        (window.toolPreNote ? window.toolPreNote('pub') : '');
    } else {
      const plat = g('stPlat').trim();
      const chap = g('stChap').trim(), nums = g('stNums').trim();
      if (!nums && !shot) { say(cfg, 'اكتب الأرقام أو ارفع سكرين شوت'); return; }
      topic = (chap || 'Episode') + ' — ' + (plat ? plat + ' — ' : '') + 'أرقام';
      user = 'PLATFORM: ' + (plat || 'not given') + ' (the numbers below are for this platform only; do not mix platforms)\n\nCHAPTER: ' + (chap || 'not given') + '\n\nNUMBERS GIVEN BY THE USER:\n' + (nums || '(none written, read them from the screenshot)') +
        '\n\nIf a number is not in the input, write "ناقص". Never invent a number.' +
        (window.toolPreNote ? window.toolPreNote('stats') : '');
      if (shot) media = [{ inlineData: { mimeType: shot.mime, data: shot.data } }];
    }
    if (typeof srvLinked === 'function' && !srvLinked()) { say(cfg, 'سجّل دخول بحسابك في MONO من الإعدادات الأول'); return; }
    busy = true; say(cfg, 'بيكتب… من ١٠ لـ ٣٠ ثانية'); render();
    try {
      const sys = await loadText(cfg);
      const res = await callBest(sys, user, media);
      const row = { id: uid(), at: Date.now(), topic: topic, platform: (which === 'stats' ? plat : ''), model: res.model, output: res.out };
      const all = rows(cfg); all.unshift(row); setRows(cfg, all);
      curId = row.id;
      try { if (window.MonoShared) window.MonoShared.add({ tool: which, title: row.topic, text: row.output }); } catch (e) {}
      const FB = (which === 'pub') ? window.MonoFBPub : window.MonoFBStats;
      if (FB) { try { FB.save(row); } catch (e) {} }
      busy = false; say(cfg, 'خلص — ' + Math.round(res.out.length / 100) / 10 + 'k حرف');
      render();
      const c = document.getElementById(cfg.p + 'OutCard'); if (c) c.scrollIntoView({ block: 'start' });
    } catch (e) {
      busy = false; say(cfg, 'فشل: ' + ((e && e.message) || e)); render();
    } finally { if (busy) { busy = false; render(); } }
  }

  async function copyOut(cfg) {
    const row = curRow(cfg); if (!row) return;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(row.output || '');
      else { const ta = document.createElement('textarea'); ta.value = row.output || ''; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); }
      toast('اتنسخ');
    } catch (e) { toast('تعذر النسخ'); }
  }

  function afterRender(tab) {
    const which = tab === 'pub' ? 'pub' : (tab === 'stats' ? 'stats' : null);
    if (!which) return;
    const cfg = A[which];
    const FB = (which === 'pub') ? window.MonoFBPub : window.MonoFBStats;
    if (!hydrated && FB) {
      hydrated = true;
      FB.list().then(list => {
        if (!list || !list.length) return;
        const local = rows(cfg); const ids = new Set(local.map(r => r.id));
        const add = list.filter(r => !ids.has(r.id));
        if (!add.length) return;
        setRows(cfg, local.concat(add).sort((a, b) => (b.at || 0) - (a.at || 0)));
        render();
      }).catch(() => {});
    }
    const go = document.getElementById(cfg.p + 'Go');
    if (go) go.addEventListener('click', () => generate(which));
    const cp = document.getElementById(cfg.p + 'Copy');
    if (cp) cp.addEventListener('click', () => copyOut(cfg));
    const sh = document.getElementById('stShot');
    if (sh) sh.addEventListener('change', () => {
      readShot(sh.files && sh.files[0], s => {
        shot = s;
        const n = document.getElementById('stShotNote');
        if (n) n.textContent = s ? 'سكرين شوت مرفوع ✓' : 'مقدرتش أقرا الصورة';
      });
    });
    document.querySelectorAll('[data-' + cfg.p + 'del]').forEach(b => b.addEventListener('click', async () => {
      const id = b.getAttribute('data-' + cfg.p + 'del');
      setRows(cfg, rows(cfg).filter(r => r.id !== id));
      if (curId === id) curId = '';
      if (FB && FB.del) { try { await FB.del(id); } catch (e) {} }
      render();
    }));
    document.querySelectorAll('[data-' + cfg.p + ']').forEach(b => b.addEventListener('click', () => {
      curId = b.getAttribute('data-' + cfg.p); msg = ''; render();
      const c = document.getElementById(cfg.p + 'OutCard'); if (c) c.scrollIntoView({ block: 'start' });
    }));
  }

  return {
    pubPage: () => page('pub'),
    statsPage: () => page('stats'),
    afterRender: afterRender,
    rows: (which) => rows(A[which || 'pub'])
  };
})();
