'use strict';
/* ---------- ورقة السوق — الصق وحلّل ----------
   مروان بيلزق لينك أو نص منشور أو سكرين شوت → تحليل: الزاوية، الجمهور، العرض، نقط الضعف.
   ممنوع البحث في جوجل وممنوع تخمين أرقام المنافس: المصدر الوحيد هو اللي اتلزق.
   أي رقم أو معلومة مش في اللي اتلزق = «ناقص».
   النداء على /app/gemini. النتايج محليًا + صفوف فايرستور: users/{uid}/marketagent/{id}. */

window.MonoMarket = (function () {
  const STORE = 'mono_market_v1';
  const SKILL = 'skills/market-paste.md';
  const EDITOR = 'skills/market-paste-editor.md';
  const P = 'mk';
  const MODELS = ['gemini-3.7-flash', 'gemini-3.6-flash', 'gemini-3.5-flash'];
  const MS = 75000;
  const MAXTXT = 14000;

  let skill = '', editorText = '', busy = false, msg = '', curId = '', hydrated = false, shot = null, linkNote = '';

  function rows() { try { const a = JSON.parse(localStorage.getItem(STORE) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function setRows(a) { try { localStorage.setItem(STORE, JSON.stringify(a.slice(0, 40))); } catch (e) {} }
  function curRow() { return rows().find(r => r.id === curId) || null; }
  function fdate(t) { try { return new Date(t).toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' }); } catch (e) { return ''; } }
  function say(t) { msg = t; const el = document.getElementById(P + 'Msg'); if (el) el.textContent = t; }

  async function loadSkill() {
    if (skill) return skill;
    try {
      const r = await fetch(SKILL + '?v=' + (window.__IV || '0'), { cache: 'no-cache' });
      if (r.ok) { const t = await r.text(); if (t && t.trim().length > 200) skill = t; }
    } catch (e) {}
    if (!skill) skill = 'إنت بتحلل إعلان أو عرض من اللي اتلزق بس. المخرج: الزاوية، الجمهور، العرض، نقط الضعف، ناقص. أي رقم أو معلومة مش في اللي اتلزق اكتب «ناقص». ممنوع تخمين أرقام المنافس أو الكلام عن السوق من برّه المنشور.';
    return skill;
  }

  async function loadEditor() {
    if (editorText) return editorText;
    try {
      const r = await fetch(EDITOR + '?v=' + (window.__IV || '0'), { cache: 'no-cache' });
      if (r.ok) { const t = await r.text(); if (t && t.trim().length > 100) editorText = t; }
    } catch (e) {}
    if (!editorText) editorText = 'إنت مراجع إملاء. صحّح الإملاء والترقيم بس. ممنوع تغيّر أي رقم أو تشيل «ناقص» أو تحذف/تضيف سطر. رجّع النص كامل بس.';
    return editorText;
  }

  async function callTimed(sys, user, media, model) {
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
      try { const out = await callTimed(sys, user, media, m); if (out && out.trim()) return { out: out.trim(), model: m }; }
      catch (e) { lastErr = e; }
    }
    throw lastErr || new Error('مفيش موديل رد');
  }

  function looksLikeLink(t) {
    const s = String(t || '').trim();
    if (!s || /\s/.test(s)) return '';
    return /^https?:\/\/\S+$/i.test(s) ? s : '';
  }

  function htmlToText(html) {
    let t = String(html || '');
    t = t.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ')
         .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ');
    t = t.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|h[1-6]|li|tr)>/gi, '\n').replace(/<[^>]+>/g, ' ');
    t = t.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
    return t.replace(/[ \t\u00a0]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  }

  /* فتح اللينك اللي اتلزق بس (مش بحث). لو الموقع منع القراءة → نطلب نص أو سكرين شوت. */
  /* فتح اللينك بيعدي على سيرفر MONO (/app/webread) — بحدود وحماية، والتوكن بتاع الحساب */
  async function fetchLink(url) {
    if (typeof srvWebRead !== 'function') throw new Error('no_reader');
    const d = await srvWebRead(url);
    const txt = String((d && d.text) || '');
    if (!d || !d.ok || txt.trim().length < 80) throw new Error('empty');
    return txt.slice(0, MAXTXT);
  }

  function outHTML(row) {
    if (!row) return '';
    return `
      <div class="card" id="${P}OutCard">
        <div class="row between"><h3>${esc(row.topic)}</h3><button id="${P}Copy" class="primary">نسخ</button></div>
        <p class="muted" style="margin:6px 0 0">${esc(fdate(row.at))} · ${esc(row.model || '')}${row.source ? ' · ' + esc(row.source) : ''}</p>
        <pre id="${P}Out" dir="auto" style="white-space:pre-wrap;word-break:break-word;font-family:inherit;line-height:1.9;margin-top:12px">${esc(row.output)}</pre>
      </div>`;
  }

  function page() {
    const list = rows(); const row = curRow();
    return `
    <div class="row between" style="align-items:flex-start">
      <div>
        <h2 style="margin:0">ورقة السوق</h2>
        <span class="muted">الصق وحلّل · الزاوية والجمهور والعرض ونقط الضعف — من اللي اتلزق بس</span>
        ${window.toolPreLine ? window.toolPreLine('market') : ''}
      </div>
      <button data-act="tab" data-v="home">رجوع</button>
    </div>

    <div class="card" style="margin-top:12px">
      <label class="muted" for="mkPaste">اللينك أو نص المنشور</label>
      <textarea id="mkPaste" rows="7" placeholder="الصق هنا لينك إعلان، أو نص المنشور زي ما هو" style="width:100%;margin-top:6px"></textarea>
      <div class="row" style="margin-top:10px;gap:10px;align-items:center;flex-wrap:wrap">
        <label class="muted" for="mkFile" style="cursor:pointer;border:1px solid currentColor;border-radius:10px;padding:6px 12px">سكرين شوت (اختياري)</label>
        <input id="mkFile" type="file" accept="image/*" style="display:none">
        <span class="muted" id="mkShotNote">${shot ? 'سكرين شوت مرفوع ✓' : 'مفيش سكرين شوت'}</span>
      </div>
      <div class="row" style="margin-top:12px"><button id="${P}Go" class="primary" ${busy ? 'disabled' : ''}>${busy ? 'بيحلل…' : 'حلّل'}</button></div>
      <p class="muted" id="${P}Msg" style="margin:8px 0 0">${esc(msg || linkNote)}</p>
      <p class="muted" style="margin:6px 0 0;font-size:12px">مفيش بحث في جوجل ومفيش تخمين أرقام. أي رقم أو معلومة مش في اللي اتلزق هتتكتب «ناقص».</p>
    </div>

    ${outHTML(row)}

    ${list.length ? `<div class="card"><h3>تحليلات قبل كده (${list.length})</h3>
      ${list.map(r => `<div class="row between" style="margin-top:8px;gap:10px">
        <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(r.topic)}</span>
        <span class="row" style="flex:0 0 auto;gap:6px"><button data-${P}="${esc(r.id)}">عرض</button><button data-${P}del="${esc(r.id)}">حذف</button></span>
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

  async function generate() {
    if (busy) return;
    const paste = ((document.getElementById('mkPaste') || {}).value || '').trim();
    if (!paste && !shot) { say('الصق لينك أو نص المنشور، أو ارفع سكرين شوت'); return; }
    if (typeof srvLinked === 'function' && !srvLinked()) { say('سجّل دخول بحسابك في MONO من الإعدادات الأول'); return; }
    busy = true; say('بيحلل…'); render();
    let body = paste, source = shot ? 'سكرين شوت' : 'نص ملزوق', link = '';
    try {
      const url = looksLikeLink(paste);
      if (url) {
        link = url;
        say('بيفتح اللينك…'); render();
        try { body = await fetchLink(url); source = 'لينك: ' + url.replace(/^https?:\/\//, '').slice(0, 60); }
        catch (e) { body = ''; }
        if (!body) {
          busy = false;
          say('مقدرتش أفتح اللينك ده (إنستجرام وفيسبوك بيمنعوا القراءة عادة). الزق نص المنشور أو ارفع سكرين شوت.');
          render(); return;
        }
      }
      const sys = await loadSkill();
      const user = 'اللي اتلزق (المصدر الوحيد):\n\n' + (body ? body : '(مفيش نص — اقرا من السكرين شوت)') +
        '\n\nحلّل بالشكل اللي في التعليمات، عربي مصري، من غير أي كلام قبله أو بعده. أي رقم أو معلومة مش في اللي فوق = «ناقص».' +
        (window.toolPreNote ? window.toolPreNote('market') : '');
      const media = shot ? [{ inlineData: { mimeType: shot.mime, data: shot.data } }] : null;
      say('بيحلل… من ١٠ لـ ٣٠ ثانية'); render();
      const res = await callBest(sys, user, media);
      let out = res.out, model = res.model;
      try {
        say('مراجعة إملاء… خطوة أخيرة');
        const ed = await loadEditor();
        const fixed = await callBest(ed, 'التحليل اللي عايز تراجعه:\n\n' + out);
        if (fixed.out && fixed.out.length > out.length * 0.7) { out = fixed.out; model = fixed.model + ' + مراجع'; }
      } catch (e) {}
      const head = body ? body.replace(/\s+/g, ' ').slice(0, 70) : 'سكرين شوت';
      const row = { id: uid(), at: Date.now(), topic: head, model: model, output: out, source: source, link: link };
      const all = rows(); all.unshift(row); setRows(all);
      curId = row.id;
      try { if (window.MonoShared) window.MonoShared.add({ tool: 'market', title: row.topic, text: row.output }); } catch (e) {}
      if (window.MonoFBMarket) { try { window.MonoFBMarket.save(row); } catch (e) {} }
      busy = false; say('خلص — ' + Math.round(out.length / 100) / 10 + 'k حرف');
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
    if (tab !== 'market') return;
    if (!hydrated && window.MonoFBMarket) {
      hydrated = true;
      window.MonoFBMarket.list().then(list => {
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
    const f = document.getElementById('mkFile');
    if (f) f.addEventListener('change', e => {
      readShot(e.target.files[0], s => {
        shot = s;
        const n = document.getElementById('mkShotNote');
        if (n) n.textContent = s ? 'سكرين شوت مرفوع ✓' : 'مفيش سكرين شوت';
      });
    });
    document.querySelectorAll('[data-' + P + 'del]').forEach(b => b.addEventListener('click', async () => {
      const id = b.getAttribute('data-' + P + 'del');
      setRows(rows().filter(r => r.id !== id));
      if (curId === id) curId = '';
      if (window.MonoFBMarket && window.MonoFBMarket.del) { try { await window.MonoFBMarket.del(id); } catch (e) {} }
      render();
    }));
    document.querySelectorAll('[data-' + P + ']').forEach(b => b.addEventListener('click', () => {
      curId = b.getAttribute('data-' + P); msg = ''; render();
      const c = document.getElementById(P + 'OutCard'); if (c) c.scrollIntoView({ block: 'start' });
    }));
  }

  return { page: page, afterRender: afterRender, generate: generate, rows: rows };
})();
