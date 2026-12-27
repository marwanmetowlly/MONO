'use strict';
/* ---------- تفريغ الصوت (Gemini) ----------
   رفع ملف صوت أو فيديو → نص. عربي/إنجليزي/أي لغة.
   الملف الصغير بيتبعت زي ما هو (inlineData). الملف الكبير بيتفك بالـWebAudio،
   بيتحول لـWAV 16kHz مونو، وبيتقسم أجزاء ٤ دقايق (٧.٦ ميجا للجزء) وكل جزء بيتبعت لوحده.
   النداء على /app/gemini بالمفتاح اللي على سيرفر MONO.
   النتايج محليًا + صفوف فايرستور: users/{uid}/transcripts/{id}. */

window.MonoSTT = (function () {
  const STORE = 'mono_stt_v1';
  const SKILL = 'skills/audio-transcribe.md';
  const P = 'st';
  const MODELS = ['gemini-3.5-flash', 'gemini-3.7-flash', 'gemini-3.6-flash'];
  const MS = 150000;              /* التفريغ أطول من الكتابة */
  const MAX_INLINE = 6 * 1024 * 1024;    /* حد الإرسال المباشر (بعد base64 ~8 ميجا — المزود بيرفض أكبر من كده) */
  const CHUNK_SEC = 120;                 /* دقيقتين = ٣.٨ ميجا WAV (٥.١ ميجا بعد base64) */
  const MAX_MIN = 180;                   /* ٣ ساعات حد أقصى */
  const RATE = 16000;

  let skill = '', busy = false, msg = '', curId = '', hydrated = false, progress = '', picked = null;

  function rows() { try { const a = JSON.parse(localStorage.getItem(STORE) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function setRows(a) { try { localStorage.setItem(STORE, JSON.stringify(a.slice(0, 30))); } catch (e) {} }
  function curRow() { return rows().find(r => r.id === curId) || null; }
  function fdate(t) { try { return new Date(t).toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' }); } catch (e) { return ''; } }
  function say(t) { msg = t; const el = document.getElementById(P + 'Msg'); if (el) el.textContent = t; }
  function fsize(b) { const n = Number(b) || 0; return n > 1048576 ? (Math.round(n / 104857) / 10) + ' ميجا' : Math.round(n / 1024) + ' كيلو'; }
  function fmin(sec) { const s = Math.round(Number(sec) || 0); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }

  async function loadSkill() {
    if (skill) return skill;
    try {
      const r = await fetch(SKILL + '?v=' + (window.__IV || '0'), { cache: 'no-cache' });
      if (r.ok) { const t = await r.text(); if (t && t.trim().length > 150) skill = t; }
    } catch (e) {}
    if (!skill) skill = 'إنت بتفرّغ صوت لنص. اكتب كل اللي اتقال بنفس اللغة، من غير تلخيص ولا ترجمة ولا إضافة. الكلمة غير الواضحة اكتبها «غير واضح».';
    return skill;
  }

  function b64(u8) {
    let s = ''; const CH = 0x8000;
    for (let i = 0; i < u8.length; i += CH) s += String.fromCharCode.apply(null, u8.subarray(i, i + CH));
    return btoa(s);
  }

  /* WAV مونو ١٦ بت من مقطع من البافر */
  function wavChunk(buf, startSec, endSec) {
    const from = Math.max(0, Math.floor(startSec * RATE));
    const to = Math.min(buf.length, Math.floor(endSec * RATE));
    const n = Math.max(0, to - from);
    const out = new Uint8Array(44 + n * 2);
    const dv = new DataView(out.buffer);
    const wr = (o, s) => { for (let i = 0; i < s.length; i++) out[o + i] = s.charCodeAt(i); };
    wr(0, 'RIFF'); dv.setUint32(4, 36 + n * 2, true); wr(8, 'WAVE'); wr(12, 'fmt ');
    dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
    dv.setUint32(24, RATE, true); dv.setUint32(28, RATE * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
    wr(36, 'data'); dv.setUint32(40, n * 2, true);
    const ch = buf.getChannelData ? buf.getChannelData(0) : buf;
    for (let i = 0; i < n; i++) {
      let v = ch[from + i] || 0;
      v = Math.max(-1, Math.min(1, v));
      dv.setInt16(44 + i * 2, v < 0 ? v * 0x8000 : v * 0x7FFF, true);
    }
    return out;
  }

  async function decode16k(file, onStep) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) throw new Error('متصفحك مش بيدعم فك الصوت');
    const ctx = new AC();
    let buf;
    try { buf = await ctx.decodeAudioData(await file.arrayBuffer()); }
    catch (e) { try { await ctx.close(); } catch (x) {} throw new Error('مش قادر أفصل الصوت من الملف ده في المتصفح'); }
    try { await ctx.close(); } catch (e) {}
    if (buf.duration > MAX_MIN * 60) throw new Error('الملف أطول من ٣ ساعات — قسّمه وارفع جزء جزء');
    if (onStep) onStep('بفك الصوت… ' + fmin(buf.duration));
    const frames = Math.max(1, Math.ceil(buf.duration * RATE));
    const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const off = new OAC(1, frames, RATE);
    const src = off.createBufferSource(); src.buffer = buf; src.connect(off.destination); src.start();
    const rendered = await off.startRendering();
    return { pcm: rendered, duration: buf.duration };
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

  /* التفريغ: بيتنادى من الصفحة ومن الوكلاء */
  async function transcribe(file, opts) {
    const o = opts || {};
    if (!file) throw new Error('مفيش ملف');
    if (typeof srvLinked === 'function' && !srvLinked()) throw new Error('سجّل دخول بحسابك في MONO من الإعدادات الأول');
    const sys = await loadSkill();
    const lang = o.lang === 'ar' ? 'اللغة عربي.' : (o.lang === 'en' ? 'اللغة إنجليزي.' : 'اللغة زي ما هي في الصوت.');
    const step = o.onStep || function () {};
    const parts = [];
    let model = '';
    let chunks = 1;
    let seconds = 0;

    if (file.size <= MAX_INLINE) {
      step('برفع الملف… ' + fsize(file.size));
      const data = b64(new Uint8Array(await file.arrayBuffer()));
      const media = [{ inlineData: { mimeType: file.type || 'audio/mpeg', data: data } }];
      step('بيفرّغ… الملف كله');
      const res = await callBest(sys, 'فرّغ الصوت ده نصًا كامل.\n' + lang + '\n\nالنص بس.', media);
      parts.push(res.out); model = res.model;
    } else {
      const dec = await decode16k(file, step);
      seconds = dec.duration;
      chunks = Math.max(1, Math.ceil(dec.duration / CHUNK_SEC));
      for (let i = 0; i < chunks; i++) {
        const a = i * CHUNK_SEC, b = Math.min(dec.duration, a + CHUNK_SEC);
        step('بيفرّغ الجزء ' + (i + 1) + ' من ' + chunks + ' (' + fmin(a) + '–' + fmin(b) + ')');
        const wav = wavChunk(dec.pcm, a, b);
        const media = [{ inlineData: { mimeType: 'audio/wav', data: b64(wav) } }];
        const res = await callBest(sys, 'فرّغ الصوت ده نصًا كامل.\n' + lang + '\nده الجزء ' + (i + 1) + ' من ' + chunks + ' من تسجيل أطول — فرّغ اللي فيه بس.\n\nالنص بس.', media);
        parts.push(res.out); model = res.model;
      }
    }
    return { text: parts.join('\n\n').trim(), model: model, chunks: chunks, seconds: seconds, size: file.size };
  }

  function outHTML(row) {
    if (!row) return '';
    return `
      <div class="card" id="${P}OutCard">
        <div class="row between"><h3>${esc(row.topic)}</h3><button id="${P}Copy" class="primary">نسخ</button></div>
        <p class="muted" style="margin:6px 0 0">${esc(fdate(row.at))} · ${esc(row.model || '')}${row.chunks > 1 ? ' · ' + row.chunks + ' أجزاء' : ''}${row.seconds ? ' · ' + esc(fmin(row.seconds)) : ''}${row.size ? ' · ' + esc(fsize(row.size)) : ''}</p>
        <pre id="${P}Out" dir="auto" style="white-space:pre-wrap;word-break:break-word;font-family:inherit;line-height:1.9;margin-top:12px">${esc(row.output)}</pre>
      </div>`;
  }

  function page() {
    const list = rows(); const row = curRow();
    return `
    <div class="row between" style="align-items:flex-start">
      <div>
        <h2 style="margin:0">تفريغ الصوت</h2>
        <span class="muted">صوت أو فيديو → نص · عربي وإنجليزي وأي لغة · من غير أي اشتراك</span>
        ${window.toolPreLine ? window.toolPreLine('stt') : ''}
      </div>
      <button data-act="tab" data-v="home">رجوع</button>
    </div>

    <div class="card" style="margin-top:12px">
      <label class="muted" for="stFile" style="cursor:pointer;border:1px solid currentColor;border-radius:10px;padding:8px 14px;display:inline-block">اختار ملف صوت أو فيديو</label>
      <input id="stFile" type="file" accept="audio/*,video/*" style="display:none">
      <p class="muted" id="stFileNote" style="margin:8px 0 0">${picked ? esc(picked.name + ' · ' + fsize(picked.size) + (picked.size > MAX_INLINE ? ' · هيتقسم أجزاء' : '')) : 'مفيش ملف'}</p>
      <label class="muted" for="stLang" style="display:block;margin-top:10px">اللغة</label>
      <select id="stLang" style="width:100%;margin-top:6px">
        <option value="">تلقائي (زي ما هو في الصوت)</option>
        <option value="ar">عربي</option>
        <option value="en">إنجليزي</option>
      </select>
      <div class="row" style="margin-top:12px"><button id="${P}Go" class="primary" ${busy ? 'disabled' : ''}>${busy ? 'بيفرّغ…' : 'فرّغ'}</button></div>
      <p class="muted" id="${P}Msg" style="margin:8px 0 0">${esc(msg)}</p>
      <p class="muted" style="margin:6px 0 0;font-size:12px">تحت ٦ ميجا بيتبعت زي ما هو. أكبر من كده بيتفك في المتصفح ويتقسم أجزاء دقيقتين. أقصى مدة ٣ ساعات.</p>
    </div>

    ${outHTML(row)}

    ${list.length ? `<div class="card"><h3>تفريغات قبل كده (${list.length})</h3>
      ${list.map(r => `<div class="row between" style="margin-top:8px;gap:10px">
        <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(r.topic)}</span>
        <span class="row" style="flex:0 0 auto;gap:6px"><button data-${P}="${esc(r.id)}">عرض</button><button data-${P}del="${esc(r.id)}">حذف</button></span>
      </div>`).join('')}</div>` : ''}`;
  }

  async function run() {
    if (busy) return;
    const f = (document.getElementById('stFile') || {}).files;
    const file = (f && f[0]) || picked;
    if (!file) { say('اختار ملف الأول'); return; }
    if (typeof srvLinked === 'function' && !srvLinked()) { say('سجّل دخول بحسابك في MONO من الإعدادات الأول'); return; }
    busy = true; say('بيفرّغ…'); render();
    try {
      const lang = ((document.getElementById('stLang') || {}).value) || '';
      const res = await transcribe(file, { lang: lang, onStep: t => { say(t); } });
      const row = {
        id: uid(), at: Date.now(), topic: file.name || 'تسجيل',
        model: res.model, output: res.text, chunks: res.chunks, seconds: res.seconds, size: res.size
      };
      const all = rows(); all.unshift(row); setRows(all);
      curId = row.id;
      if (window.MonoFBSTT) { try { window.MonoFBSTT.save(row); } catch (e) {} }
      busy = false; say('خلص — ' + Math.round(res.text.length / 100) / 10 + 'k حرف');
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
    if (tab !== 'stt') return;
    if (!hydrated && window.MonoFBSTT) {
      hydrated = true;
      window.MonoFBSTT.list().then(list => {
        if (!list || !list.length) return;
        const local = rows(); const ids = new Set(local.map(r => r.id));
        const add = list.filter(r => !ids.has(r.id));
        if (!add.length) return;
        setRows(local.concat(add).sort((a, b) => (b.at || 0) - (a.at || 0)));
        render();
      }).catch(() => {});
    }
    const go = document.getElementById(P + 'Go'); if (go) go.addEventListener('click', run);
    const cp = document.getElementById(P + 'Copy'); if (cp) cp.addEventListener('click', copyOut);
    const f = document.getElementById('stFile');
    if (f) f.addEventListener('change', e => {
      const file = e.target.files[0] || null;
      picked = file;
      const n = document.getElementById('stFileNote');
      if (n) n.textContent = file ? (file.name + ' · ' + fsize(file.size) + (file.size > MAX_INLINE ? ' · هيتقسم أجزاء' : '')) : 'مفيش ملف';
    });
    document.querySelectorAll('[data-' + P + 'del]').forEach(b => b.addEventListener('click', async () => {
      const id = b.getAttribute('data-' + P + 'del');
      setRows(rows().filter(r => r.id !== id));
      if (curId === id) curId = '';
      if (window.MonoFBSTT && window.MonoFBSTT.del) { try { await window.MonoFBSTT.del(id); } catch (e) {} }
      render();
    }));
    document.querySelectorAll('[data-' + P + ']').forEach(b => b.addEventListener('click', () => {
      curId = b.getAttribute('data-' + P); msg = ''; render();
      const c = document.getElementById(P + 'OutCard'); if (c) c.scrollIntoView({ block: 'start' });
    }));
  }

  return { page: page, afterRender: afterRender, run: run, rows: rows, transcribe: transcribe, fsize: fsize, fmin: fmin };
})();
