'use strict';
/* ---------- وكيل الحلقة — Fable Forge Tales ----------
   فكرة الحلقة (سطر) + اختياري رقم الفصل والشخصيات → ملف واحد إنجليزي:
   سكريبت ٤٥–٦٠ ثانية + برومبتات Flow مشهد مشهد (STILL/MOTION) + سبتايتلز + SFX + حكم كانون لكل مشهد.

   البرومبتات مش مكتوبة هنا: بتتقرا من skills/ في نفس الموقع (episode + canon + review)
   عشان الملفات تفضل هي المصدر الوحيد. النداء بيمر على /app/gemini على سيرفر MONO.
   النتيجة بتتحفظ محليًا + صف في فايرستور: users/{uid}/fableagent/{id}. */

window.MonoFable = (function () {
  const STORE = 'mono_fable_v1';
  const EP_URL = 'skills/fable-episode.md';
  const CANON_URL = 'skills/fable-canon.md';
  const REV_URL = 'skills/fable-canon-review.md';
  const KEEP = 40;
  const MODELS = ['gemini-3.7-flash', 'gemini-3.6-flash', 'gemini-3.5-flash'];
  const CALL_MS = 75000;

  const FALLBACK_EP = [
    'You are the episode agent for Fable Forge Tales, an English animated-story channel.',
    'Input: an episode idea. Output one English file: a 45-60s narrator script, per-shot Google Flow prompts',
    '(each shot marked STILL or MOTION; motion prompts start with "keep the same design, do not redraw" and',
    'describe one movement only), subtitle lines, SFX cues, edit notes, and a canon check per shot.',
    'Rules: English only, no Arabic at all; no music, SFX only and each SFX must match something visible on screen;',
    'characters strictly from the canon; no on-screen text inside images; no outro; no numbers or placeholders.'
  ].join(' ');

  let epText = '', canonText = '', revText = '';
  let busy = false, msg = '', curId = '', hydrated = false;

  function rows() {
    try { const a = JSON.parse(localStorage.getItem(STORE) || '[]'); return Array.isArray(a) ? a : []; }
    catch (e) { return []; }
  }
  function setRows(a) { try { localStorage.setItem(STORE, JSON.stringify(a.slice(0, KEEP))); } catch (e) {} }
  function curRow() { return rows().find(r => r.id === curId) || null; }
  function fdate(t) { try { return new Date(t).toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' }); } catch (e) { return ''; } }

  async function grab(url, min) {
    try {
      const r = await fetch(url + '?v=' + (window.__IV || '0'), { cache: 'no-cache' });
      if (r.ok) { const t = await r.text(); if (t && t.length > min) return t; }
    } catch (e) {}
    return '';
  }
  async function loadAll() {
    if (!epText) epText = (await grab(EP_URL, 400)) || FALLBACK_EP;
    if (!canonText) canonText = (await grab(CANON_URL, 300)) || '';
    if (!revText) revText = (await grab(REV_URL, 200)) || 'You are a strict canon reviewer. Review every shot prompt against the canon, fix violations, keep motion prompts starting with "keep the same design, do not redraw" with one movement only, keep the file fully English, then append a CANON CHECK section with PASS or FIX per shot. Return the full file only.';
    return { ep: epText, canon: canonText, rev: revText };
  }

  async function callTimed(sys, user, model, ms) {
    const prev = (S && S.settings) ? S.settings.model : '';
    let timer = 0;
    try {
      if (S && S.settings) S.settings.model = model;
      const call = callLLM(sys, user);
      const timeout = new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('timeout')), ms); });
      return await Promise.race([call, timeout]);
    } finally {
      clearTimeout(timer);
      if (S && S.settings) S.settings.model = prev;
    }
  }
  async function callBest(sys, user, ms) {
    let lastErr = null;
    for (const m of MODELS) {
      try { const out = await callTimed(sys, user, m, ms); if (out && out.trim()) return { out: out.trim(), model: m }; }
      catch (e) { lastErr = e; }
    }
    throw lastErr || new Error('no model answered');
  }

  /* لو الموديل رجّع الكانون أو أي كلام قبل ملف الحلقة، بنقطع من أول "# EPISODE" */
  function cutEp(t) {
    const i = String(t || '').indexOf('# EPISODE');
    return i > 0 ? String(t).slice(i).trim() : String(t || '').trim();
  }

  function say(t) { msg = t; const el = document.getElementById('fbMsg'); if (el) el.textContent = t; }

  function outHTML(row) {
    if (!row) return '';
    return `
      <div class="card" id="fbOutCard">
        <div class="row between"><h3>${esc(row.topic)}</h3><button id="fbCopy" class="primary">نسخ الملف</button></div>
        <p class="muted" style="margin:6px 0 0">${esc(fdate(row.at))} · ${esc(row.model || '')}</p>
        <pre id="fbOut" dir="ltr" style="white-space:pre-wrap;word-break:break-word;font-family:inherit;line-height:1.8;margin-top:12px;text-align:left">${esc(row.output)}</pre>
      </div>`;
  }

  function page() {
    const list = rows(); const row = curRow();
    return `
    <div class="row between" style="align-items:flex-start">
      <div>
        <h2 style="margin:0">وكيل الحلقة</h2>
        <span class="muted">Fable Forge Tales · سكريبت + برومبتات Flow + سبتايتلز (إنجليزي)</span>
        ${window.toolPreLine ? window.toolPreLine('fable') : ''}
      </div>
      <button data-act="tab" data-v="home">رجوع</button>
    </div>

    <div class="card" style="margin-top:12px">
      <label class="muted" for="fbTopic">فكرة الحلقة</label>
      <textarea id="fbTopic" rows="3" placeholder="A locksmith finds a key that opens every door in town" style="width:100%;margin-top:6px"></textarea>
      <div class="row" style="gap:10px;margin-top:10px">
        <div style="flex:1;min-width:0">
          <label class="muted" for="fbChap">الفصل (اختياري)</label>
          <input id="fbChap" placeholder="Chapter 2" style="width:100%;margin-top:6px">
        </div>
        <div style="flex:2;min-width:0">
          <label class="muted" for="fbChars">الشخصيات (اختياري)</label>
          <input id="fbChars" placeholder="Albert, the thief" style="width:100%;margin-top:6px">
        </div>
      </div>
      <div class="row" style="margin-top:12px">
        <button id="fbGo" class="primary" ${busy ? 'disabled' : ''}>${busy ? 'بيكتب…' : 'ولّد الحلقة'}</button>
      </div>
      <p class="muted" id="fbMsg" style="margin:8px 0 0">${esc(msg)}</p>
    </div>

    ${outHTML(row)}

    ${list.length ? `<div class="card"><h3>حلقات قبل كده (${list.length})</h3>
      ${list.map(r => `<div class="row between" style="margin-top:8px;gap:10px">
        <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(r.topic)}</span>
        <span class="row" style="flex:0 0 auto;gap:6px"><button data-fb="${esc(r.id)}">عرض</button><button data-fbdel="${esc(r.id)}">حذف</button></span>
      </div>`).join('')}</div>` : ''}

    <p class="muted" style="font-size:12px;line-height:1.8">الكانون في <span dir="ltr">skills/fable-canon.md</span> · قواعد الحلقة في <span dir="ltr">skills/fable-episode.md</span> · المراجع في <span dir="ltr">skills/fable-canon-review.md</span>.</p>`;
  }

  async function copyOut() {
    const row = curRow(); if (!row) return;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(row.output || '');
      else { const ta = document.createElement('textarea'); ta.value = row.output || ''; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); }
      toast('اتنسخ');
    } catch (e) { toast('تعذر النسخ — حدد النص وانسخه بإيدك'); }
  }

  async function generate() {
    if (busy) return;
    const idea = ((document.getElementById('fbTopic') || {}).value || '').trim();
    const chap = ((document.getElementById('fbChap') || {}).value || '').trim();
    const chars = ((document.getElementById('fbChars') || {}).value || '').trim();
    if (!idea) { say('اكتب فكرة الحلقة الأول'); return; }
    if (typeof srvLinked === 'function' && !srvLinked()) { say('سجّل دخول بحسابك في MONO من الإعدادات الأول'); return; }
    busy = true; say('بيكتب… من ١٠ لـ ٣٠ ثانية'); render();
    try {
      const s = await loadAll();
      const user = 'EPISODE IDEA: ' + idea + (chap ? '\nCHAPTER: ' + chap : '') + (chars ? '\nCHARACTERS IN THIS EPISODE: ' + chars : '') +
        '\n\nUse only the characters, props and rules in the canon below. Write the full file in English, in the exact structure from your instructions, with no text before or after it.' +
        (window.toolPreNote ? window.toolPreNote('fable') : '');
      say('بيكتب الحلقة…');
      const first = await callBest(s.ep, user + '\n\n=== CANON ===\n' + s.canon, CALL_MS);
      let out = cutEp(first.out), model = first.model;
      try {
        say('بيراجع الكانون… خطوة أخيرة');
        const fixed = await callBest(s.rev, '=== CANON ===\n' + s.canon + '\n\n=== EPISODE FILE ===\n' + out, CALL_MS);
        const fx = cutEp(fixed.out);
        if (fx && fx.length > out.length * 0.5) { out = fx; model = fixed.model + ' + canon'; }
      } catch (e) {}
      const row = { id: uid(), at: Date.now(), topic: idea + (chap ? ' — ' + chap : ''), notes: chars, model: model, output: out };
      const all = rows(); all.unshift(row); setRows(all);
      curId = row.id;
      try { if (window.MonoShared) window.MonoShared.add({ tool: 'fable', title: row.topic, text: row.output }); } catch (e) {}
      if (window.MonoFBFable) { try { window.MonoFBFable.save(row); } catch (e) {} }
      busy = false; say('خلص — ' + Math.round(out.length / 100) / 10 + 'k حرف');
      render();
      const c = document.getElementById('fbOutCard'); if (c) c.scrollIntoView({ block: 'start' });
    } catch (e) {
      busy = false; say('فشل: ' + ((e && e.message) || e)); render();
    } finally {
      if (busy) { busy = false; render(); }
    }
  }

  function afterRender(tab) {
    if (tab !== 'fable') return;
    if (!hydrated && window.MonoFBFable) {
      hydrated = true;
      window.MonoFBFable.list().then(list => {
        if (!list || !list.length) return;
        const local = rows(); const ids = new Set(local.map(r => r.id));
        const add = list.filter(r => !ids.has(r.id));
        if (!add.length) return;
        setRows(local.concat(add).sort((a, b) => (b.at || 0) - (a.at || 0)));
        render();
      }).catch(() => {});
    }
    const go = document.getElementById('fbGo'); if (go) go.addEventListener('click', generate);
    const cp = document.getElementById('fbCopy'); if (cp) cp.addEventListener('click', copyOut);
    document.querySelectorAll('[data-fbdel]').forEach(b => b.addEventListener('click', async () => {
      const id = b.getAttribute('data-fbdel');
      setRows(rows().filter(r => r.id !== id));
      if (curId === id) curId = '';
      if (window.MonoFBFable && window.MonoFBFable.del) { try { await window.MonoFBFable.del(id); } catch (e) {} }
      render();
    }));
    document.querySelectorAll('[data-fb]').forEach(b => b.addEventListener('click', () => {
      curId = b.getAttribute('data-fb'); msg = ''; render();
      const c = document.getElementById('fbOutCard'); if (c) c.scrollIntoView({ block: 'start' });
    }));
  }

  return { page: page, afterRender: afterRender, generate: generate, rows: rows };
})();
