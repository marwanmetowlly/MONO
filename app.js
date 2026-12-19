'use strict';
/* MONO v0.1 — وكلاء ذكاء اصطناعي، مجاني، بيشتغل كله على جهازك.
   البيانات: localStorage. مفتاح الـAPI في خانة منفصلة ولا يدخل في أي تصدير أو ذاكرة وكيل. */

const $ = s => document.querySelector(s);
const KEY = 'mono_secret_api_key';
const ST = 'mono_state_v1';
const LABEL = { proposed: 'مقترح', running: 'قيد التنفيذ', approval: 'يتطلب موافقة', done: 'اكتمل', failed: 'فشل' };
const CLS = { proposed: 's-proposed', running: 's-running', approval: 's-approval', done: 's-done', failed: 's-failed' };

const TEMPLATES = [
  { name: 'الكاتب', role: 'كتابة محتوى', instructions: 'إنت كاتب محتوى محترف. اكتب نصوص واضحة ومباشرة على حسب الـbrief. فرّق بين الميزة (Feature) والفايدة (Benefit)، وتجنب التكرار، وخلّي الخطاب محايد للجنسين لو مفيش داعي غير كده. ابدأ بالمسودة وبعدها اشرح اختياراتك في سطرين.' },
  { name: 'الباحث', role: 'بحث وتحليل', instructions: 'إنت باحث سوق. لخّص المعلومات اللي في الـbrief والمهمة، وحدد الجمهور والمنافسين والفرص. ما تخترعش أرقام أو مصادر؛ لو المعلومة مش عندك قول "غير متوفر" واقترح إزاي تتحقق منها.' },
  { name: 'مراقب الجودة', role: 'مراجعة', instructions: 'إنت مراقب جودة صارم. راجع النص المرفق من حيث: التكرار، وضوح الـUSP، الادعاءات اللي محتاجة إثبات، الحقوق، واللغة. اديني قائمة ملاحظات مرقمة ثم نسخة معدّلة مقترحة.' },
  { name: 'مدير الفريق', role: 'تخطيط وتوزيع', instructions: 'إنت مدير مشروع. حوّل الهدف لخطوات صغيرة مرتبة، وحدد لكل خطوة نوع الوكيل المناسب والمخرج المتوقع ومعيار القبول.' }
];

const GREETING = 'أزيك يا مارو، تحب نعمل إيه انهارده؟';

/* ---------- الحالة ---------- */
function uid() { return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4); }
function fresh() {
  const p = { id: uid(), name: 'مشروع تجريبي', brief: '' };
  return {
    agents: [], projects: [p], tasks: [], log: [], cur: p.id, tab: 'home',
    settings: { provider: 'gemini', model: 'gemini-3.5-flash-lite', baseUrl: 'https://api.groq.com/openai/v1', theme: 'auto', ttsModel: '' }
  };
}
function migrate(s) {
  s.log = s.log || []; s.tasks = s.tasks || [];
  s.settings = Object.assign(fresh().settings, s.settings || {});
  delete s.apiKey;
  const out = [];
  s.agents.forEach(a => {
    if (a.pid && s.projects.some(p => p.id === a.pid)) { out.push(a); return; }
    const used = [...new Set(s.tasks.filter(t => t.agentId === a.id).map(t => t.pid))];
    (used.length ? used : [s.projects[0].id]).forEach((pid, i) => {
      const id = i ? uid() : a.id;
      out.push(Object.assign({}, a, { id, pid }));
      if (i) s.tasks.forEach(t => { if (t.pid === pid && t.agentId === a.id) t.agentId = id; });
    });
  });
  s.agents = out;
  if (!s.projects.some(p => p.id === s.cur)) s.cur = s.projects[0].id;
  return s;
}
function load() {
  try { const s = JSON.parse(localStorage.getItem(ST)); if (s && Array.isArray(s.agents) && Array.isArray(s.projects) && s.projects.length) return migrate(s); } catch (e) {}
  return fresh();
}
let S = load();
function save() { try { localStorage.setItem(ST, JSON.stringify(S)); } catch (e) { toast('تعذر الحفظ: المساحة ممتلئة'); } }

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const proj = () => S.projects.find(p => p.id === S.cur) || S.projects[0];
const agent = (id, pid) => S.agents.find(a => a.id === id && a.pid === (pid || proj().id));
const pagents = () => S.agents.filter(a => a.pid === proj().id);
const task = id => S.tasks.find(t => t.id === id);
const ptasks = () => S.tasks.filter(t => t.pid === proj().id);

function logEvt(action, detail, ok = true, agentName = '') {
  S.log.unshift({ t: Date.now(), pid: proj().id, agent: agentName, action, detail: detail || '', ok });
  if (S.log.length > 300) S.log.length = 300;
  save();
}
function fmt(t) { return new Date(t).toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' }); }

let toastTimer;
function toast(msg) { const el = $('#toast'); el.textContent = msg; el.classList.remove('hidden'); clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.add('hidden'), 2600); }
function openSheet(html) { $('#sheet').innerHTML = html; $('#modal').classList.remove('hidden'); }
function closeSheet() { speakStop(); $('#modal').classList.add('hidden'); $('#sheet').innerHTML = ''; }

function applyTheme() {
  const r = document.documentElement, t = S.settings.theme;
  if (t === 'auto') r.removeAttribute('data-theme'); else r.setAttribute('data-theme', t);
}

/* ---------- مزود الذكاء ---------- */
async function callLLM(system, user) {
  const key = localStorage.getItem(KEY);
  if (!key) throw new Error('مفيش مفتاح API. افتح الإعدادات واربط مزود الذكاء المجاني.');
  const { provider, model, baseUrl } = S.settings;
  let res;
  try {
    if (provider === 'gemini') {
      res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents: [{ role: 'user', parts: [{ text: user }] }] })
      });
    } else {
      res = await fetch(baseUrl.replace(/\/+$/, '') + '/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + key },
        body: JSON.stringify({ model, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] })
      });
    }
  } catch (e) {
    throw new Error('تعذر الاتصال بالمزود. اتأكد من النت أو إن المزود بيسمح بالاتصال من المتصفح.');
  }
  const raw = await res.text();
  let data = null; try { data = JSON.parse(raw); } catch (e) {}
  if (!res.ok) {
    const m = (data && (data.error && (data.error.message || data.error) || data.message)) || raw.slice(0, 200);
    if (res.status === 429) throw new Error('وصلت لحد الاستخدام المجاني عند المزود. جرّب بعد شوية أو غيّر الموديل. (' + String(m).slice(0, 120) + ')');
    if (res.status === 401 || res.status === 403) throw new Error('المفتاح مرفوض (' + res.status + '). راجع المفتاح في الإعدادات.');
    throw new Error('خطأ من المزود (' + res.status + '): ' + String(m).slice(0, 200));
  }
  let out = '';
  if (provider === 'gemini') {
    const c = data && data.candidates && data.candidates[0];
    out = c && c.content && c.content.parts ? c.content.parts.map(p => p.text || '').join('') : '';
    if (!out && data && data.promptFeedback) throw new Error('المزود رفض الطلب: ' + JSON.stringify(data.promptFeedback).slice(0, 160));
  } else {
    out = data && data.choices && data.choices[0] && data.choices[0].message ? data.choices[0].message.content : '';
  }
  if (!out || !out.trim()) throw new Error('المزود رجّع رد فاضي.');
  return out.trim();
}

/* ---------- الصوت: Gemini TTS ولو فشل صوت المتصفح ---------- */
let ttsAudio = null, ttsSeq = 0, ttsId = '';

function speakLabel(id, label) {
  const b = document.querySelector('[data-act="speak"][data-id="' + id + '"]');
  if (b) b.textContent = label;
}
function speakReset() { ttsId = ''; document.querySelectorAll('[data-act="speak"]').forEach(b => { b.textContent = '🔊 اسمع'; }); }
function speakStop() {
  ttsSeq++;
  if (ttsAudio) { try { ttsAudio.pause(); } catch (e) {} ttsAudio = null; }
  if (window.speechSynthesis) { try { speechSynthesis.cancel(); } catch (e) {} }
  speakReset();
}

/* اسم موديل الصوت بيتجاب من المزود أول مرة وبعدها بيتخزن في الإعدادات، لأن أسماء موديلات جوجل بتتغير */
async function ttsModelName(key) {
  if (S.settings.ttsModel) return S.settings.ttsModel;
  const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models?key=' + encodeURIComponent(key));
  if (!res.ok) throw new Error('قائمة الموديلات رجّعت ' + res.status);
  const data = await res.json();
  const list = (data && data.models) || [];
  const canGen = m => (m.supportedGenerationMethods || []).indexOf('generateContent') !== -1;
  const hit = list.find(m => /tts/i.test(m.name || '') && canGen(m)) || list.find(m => /tts/i.test(m.name || ''));
  if (!hit) throw new Error('مفيش موديل صوت متاح للمفتاح ده');
  const name = String(hit.name || '').replace(/^models\//, '');
  S.settings.ttsModel = name; save();
  return name;
}

function b64Bytes(b64) {
  const bin = atob(b64), out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
/* جوجل بيرجّع الصوت الخام (PCM) في بعض الموديلات، فبنلفّه في هيدر WAV عشان المتصفح يشغّله */
function pcmToWav(pcm, rate) {
  rate = rate || 24000;
  const h = new ArrayBuffer(44), v = new DataView(h);
  const put = (o, str) => { for (let i = 0; i < str.length; i++) v.setUint8(o + i, str.charCodeAt(i)); };
  put(0, 'RIFF'); v.setUint32(4, 36 + pcm.length, true); put(8, 'WAVE');
  put(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  put(36, 'data'); v.setUint32(40, pcm.length, true);
  const out = new Uint8Array(44 + pcm.length);
  out.set(new Uint8Array(h), 0); out.set(pcm, 44);
  return out;
}

async function geminiAudio(text, key) {
  if (!key) throw new Error('مفيش مفتاح API');
  const model = await ttsModelName(key);
  const url = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent';
  const send = async voiceName => {
    const cfg = { responseModalities: ['AUDIO'] };
    if (voiceName) cfg.speechConfig = { voiceConfig: { prebuiltVoiceConfig: { voiceName } } };
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: text }] }], generationConfig: cfg })
    });
    const raw = await res.text();
    let data = null; try { data = JSON.parse(raw); } catch (e) {}
    return { ok: res.ok, status: res.status, data, raw };
  };
  let r = await send('Kore');
  if (!r.ok) r = await send('');   // لو الموديل مش بيقبل الصوت المحدد، جرّب الصوت الافتراضي
  if (!r.ok) {
    const m = (r.data && r.data.error && (r.data.error.message || r.data.error)) || r.raw.slice(0, 160);
    throw new Error('Gemini TTS فشل (' + r.status + '): ' + String(m).slice(0, 160));
  }
  const parts = (r.data && r.data.candidates && r.data.candidates[0] && r.data.candidates[0].content && r.data.candidates[0].content.parts) || [];
  const p = parts.find(x => (x.inlineData && x.inlineData.data) || (x.inline_data && x.inline_data.data));
  const inline = p ? (p.inlineData || p.inline_data) : null;
  if (!inline) throw new Error('Gemini رجّع رد من غير صوت');
  const bytes = b64Bytes(inline.data);
  const mime = inline.mimeType || inline.mime_type || 'audio/wav';
  const rate = (mime.match(/rate=(\d+)/) || [])[1];
  const blob = /L16|pcm/i.test(mime)
    ? new Blob([pcmToWav(bytes, rate ? +rate : 24000)], { type: 'audio/wav' })
    : new Blob([bytes], { type: mime });
  return URL.createObjectURL(blob);
}

function browserSpeak(text, my, id, why) {
  if (!('speechSynthesis' in window)) { speakReset(); toast('الصوت مش متاح على الجهاز ده'); return; }
  try {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'ar-EG';
    const v = (speechSynthesis.getVoices() || []).find(x => /^ar/i.test(x.lang));
    if (v) u.voice = v;
    u.onend = () => { if (my === ttsSeq) speakReset(); };
    u.onerror = () => { if (my === ttsSeq) speakReset(); };
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
    speakLabel(id, '⏹ إيقاف');
    if (why) toast('صوت Gemini مش متاح، بقرأ بصوت المتصفح');
  } catch (e) { speakReset(); }
}

async function speak(id) {
  const t = task(id); if (!t) return;
  const text = (t.output || '').trim();
  if (!text) return toast('مفيش رد يتقرأ');
  if (ttsId === id) { speakStop(); return; }   // دوسة تانية على نفس الرد = وقف
  speakStop();
  const my = ttsSeq;
  ttsId = id;
  speakLabel(id, '⏳ بجهّز…');
  let url = '';
  try { url = await geminiAudio(text, localStorage.getItem(KEY)); }
  catch (e) { if (my === ttsSeq) browserSpeak(text, my, id, e.message); return; }
  if (my !== ttsSeq) { URL.revokeObjectURL(url); return; }
  const a = new Audio(url);
  ttsAudio = a;
  a.onended = () => { URL.revokeObjectURL(url); if (my === ttsSeq) speakReset(); };
  a.onerror = () => { URL.revokeObjectURL(url); if (my === ttsSeq) browserSpeak(text, my, id, 'المتصفح رفض يشغّل الملف'); };
  speakLabel(id, '⏹ إيقاف');
  try { await a.play(); } catch (e) { if (my === ttsSeq) browserSpeak(text, my, id, 'التشغيل التلقائي ممنوع'); }
}

/* ---------- تشغيل المهام ---------- */
const running = new Set();
async function runTask(id) {
  const t = task(id); if (!t || running.has(id)) return false;
  const a = agent(t.agentId, t.pid);
  if (!a) { t.status = 'failed'; t.error = 'الوكيل المكلّف محذوف. عدّل المهمة واختار وكيل.'; save(); render(); return false; }
  const p = S.projects.find(x => x.id === t.pid);
  const ctx = S.tasks.filter(x => x.pid === t.pid && x.id !== t.id && x.status === 'done' && x.output).slice(-3)
    .map(x => `--- مخرج مهمة "${x.title}" ---\n${x.output.slice(0, 1500)}`).join('\n\n');
  const system = GREETING + '\n\nابدأ كل رد بالسطر الأول حرفيًا على سطر منفصل، ثم نفّذ المهمة.\n\n' + a.instructions + '\n\nقواعد ثابتة:\n- اشتغل داخل نص الرد فقط. ما تدّعيش إنك نفذت حاجة خارجه (نشر، إرسال، حجز...).\n- لو ناقصك معلومة قول كده صراحة بدل التخمين.\n- الرد بنفس لغة المهمة.\n\nبيانات المشروع "' + p.name + '":\n' + (p.brief || '(مفيش brief)');
  const user = 'المهمة: ' + t.title + '\n' + (t.details || '') + (ctx ? '\n\nسياق من مهام سابقة في نفس المشروع:\n' + ctx : '');
  running.add(id); t.status = 'running'; t.error = ''; save(); render();
  try {
    t.output = await callLLM(system, user);
    t.status = t.needsApproval ? 'approval' : 'done';
    t.ranAt = Date.now();
    logEvt('تشغيل مهمة', t.title + ' ← ' + LABEL[t.status], true, a.name);
    return true;
  } catch (e) {
    t.status = 'failed'; t.error = e.message;
    logEvt('فشل تشغيل مهمة', t.title + ' — ' + e.message, false, a.name);
    return false;
  } finally { running.delete(id); save(); render(); }
}
async function runAll() {
  const list = ptasks().filter(t => t.status === 'proposed');
  if (!list.length) return toast('مفيش مهام مقترحة');
  for (const t of list) { const ok = await runTask(t.id); if (!ok) { toast('وقفت التنفيذ عند مهمة فاشلة'); break; } }
}

/* ---------- الشاشات ---------- */
function render() {
  document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === S.tab));
  const ps = $('#projectSelect');
  ps.innerHTML = S.projects.map(p => `<option value="${p.id}" ${p.id === S.cur ? 'selected' : ''}>${esc(p.name)}</option>`).join('') + '<option value="__new">+ مشروع جديد</option>';
  const v = { home: vHome, agents: vAgents, tasks: vTasks, log: vLog, settings: vSettings }[S.tab] || vHome;
  $('#view').innerHTML = v();
}

function badge(s) { return `<span class="badge ${CLS[s]}">${LABEL[s]}</span>`; }

function vHome() {
  const p = proj(), ts = ptasks();
  const cnt = s => ts.filter(t => t.status === s).length;
  const wait = ts.filter(t => t.status === 'approval');
  const hasKey = !!localStorage.getItem(KEY);
  return `
  ${hasKey ? '' : `<div class="card"><h3>الخطوة الأولى</h3><p class="muted">لازم تربط مزود ذكاء اصطناعي مجاني (مفتاح API) عشان الوكلاء يشتغلوا. الخطوات في الإعدادات.</p><button class="primary" data-act="tab" data-v="settings">افتح الإعدادات</button></div>`}
  <div class="card">
    <div class="row between"><h3>${esc(p.name)}</h3><button data-act="editProject">تعديل</button></div>
    <p class="muted">${p.brief ? esc(p.brief).replace(/\n/g, '<br>') : 'اكتب الـbrief: المنتج، الجمهور، الهدف، النبرة. الوكلاء بيقروه قبل أي مهمة.'}</p>
  </div>
  <div class="grid">
    <div class="card stat"><b>${pagents().length}</b><span class="muted">وكيل</span></div>
    <div class="card stat"><b>${ts.length}</b><span class="muted">مهمة في المشروع</span></div>
    <div class="card stat"><b>${cnt('done')}</b><span class="muted">اكتمل</span></div>
    <div class="card stat"><b>${cnt('failed')}</b><span class="muted">فشل</span></div>
  </div>
  ${wait.length ? `<div class="card"><h3>في انتظار موافقتك (${wait.length})</h3>${wait.map(t => `<div class="row between" style="margin-top:8px"><span>${esc(t.title)}</span><button data-act="task" data-id="${t.id}">راجع</button></div>`).join('')}</div>` : ''}
  ${!pagents().length ? `<div class="card"><h3>ابدأ بوكيل</h3><p class="muted">أضف وكيل من القوالب أو اصنع واحد بنفسك.</p><button class="primary" data-act="tab" data-v="agents">الوكلاء</button></div>` : ''}`;
}

function vAgents() {
  return `
  <div class="row between"><h2>الوكلاء</h2><button class="primary" data-act="newAgent">+ وكيل</button></div>
  ${pagents().length ? pagents().map(a => `
    <div class="card">
      <div class="row between"><div><h3>${esc(a.name)}</h3><span class="muted">${esc(a.role || '')}</span></div>
      <div class="row"><button data-act="editAgent" data-id="${a.id}">تعديل</button><button data-act="newTaskFor" data-id="${a.id}">مهمة</button></div></div>
      <p class="muted">${esc((a.instructions || '').slice(0, 140))}${(a.instructions || '').length > 140 ? '…' : ''}</p>
    </div>`).join('') : '<div class="empty">لسه مفيش وكلاء.</div>'}
  <div class="card"><h3>قوالب جاهزة</h3><div class="chips">${TEMPLATES.map((t, i) => `<button class="chip" data-act="addTpl" data-i="${i}">+ ${esc(t.name)}</button>`).join('')}</div></div>`;
}

function vTasks() {
  const ts = ptasks();
  return `
  <div class="row between"><h2>المهام</h2><div class="row"><button data-act="runAll">شغّل المقترحة</button><button class="primary" data-act="newTask">+ مهمة</button></div></div>
  ${ts.length ? ts.slice().reverse().map(t => {
    const a = agent(t.agentId, t.pid);
    return `<div class="card">
      <div class="row between"><h3>${esc(t.title)}</h3>${badge(t.status)}</div>
      <div class="muted">${a ? esc(a.name) : 'وكيل محذوف'}${t.needsApproval ? ' • بموافقة قبل الاعتماد' : ''}</div>
      ${t.status === 'failed' ? `<div class="err">${esc(t.error)}</div>` : ''}
      <div class="row" style="margin-top:10px">
        <button data-act="task" data-id="${t.id}">فتح</button>
        <button class="primary" data-act="run" data-id="${t.id}" ${t.status === 'running' ? 'disabled' : ''}>${t.output ? 'إعادة التشغيل' : 'تشغيل'}</button>
      </div></div>`;
  }).join('') : `<div class="empty">${pagents().length ? 'مفيش مهام. اعمل أول مهمة.' : 'أضف وكيل الأول من تبويب الوكلاء.'}</div>`}`;
}

function vLog() {
  const items = S.log.filter(l => l.pid === proj().id);
  return `<h2>سجل التنفيذ</h2><div class="card">${items.length ? items.map(l => `
    <div class="log-item"><b>${l.ok ? '✓' : '✗'} ${esc(l.action)}</b>${l.agent ? ' — ' + esc(l.agent) : ''}<div class="muted">${esc(l.detail)}</div><div class="muted">${fmt(l.t)}</div></div>`).join('') : '<div class="empty">السجل فاضي.</div>'}</div>`;
}

function vSettings() {
  const s = S.settings, hasKey = !!localStorage.getItem(KEY);
  return `
  <h2>الإعدادات</h2>
  <div class="card">
    <h3>مزود الذكاء الاصطناعي</h3>
    <p class="muted">التطبيق بيكلم المزود مباشرة من جهازك. المفتاح بيتخزن على الجهاز ده بس، ومش بيدخل في التصدير ولا في ذاكرة الوكلاء. حدود الاستخدام المجاني بتتغير عند المزود، فراجعها عنده.</p>
    <label>المزود</label>
    <select id="sProvider"><option value="gemini" ${s.provider === 'gemini' ? 'selected' : ''}>Google Gemini (AI Studio)</option><option value="openai" ${s.provider === 'openai' ? 'selected' : ''}>متوافق مع OpenAI (Groq / OpenRouter / غيره)</option></select>
    <div id="compatBox" style="${s.provider === 'openai' ? '' : 'display:none'}">
      <label>الرابط الأساسي</label><input id="sBase" dir="ltr" value="${esc(s.baseUrl)}">
      <div class="chips" style="margin-top:8px">
        <button class="chip" data-act="preset" data-u="https://api.groq.com/openai/v1" data-m="llama-3.3-70b-versatile">Groq</button>
        <button class="chip" data-act="preset" data-u="https://openrouter.ai/api/v1" data-m="meta-llama/llama-3.3-70b-instruct:free">OpenRouter</button>
      </div>
    </div>
    <label>اسم الموديل</label><input id="sModel" dir="ltr" value="${esc(s.model)}">
    <label>مفتاح API ${hasKey ? '(محفوظ ✓)' : ''}</label><input id="sKey" type="password" dir="ltr" placeholder="${hasKey ? 'سيبه فاضي لو مش عايز تغيّره' : 'الصق المفتاح هنا'}" autocomplete="off">
    <div class="row" style="margin-top:12px"><button class="primary" data-act="saveAI">حفظ</button><button data-act="testAI">اختبار الاتصال</button>${hasKey ? '<button class="danger" data-act="delKey">مسح المفتاح</button>' : ''}</div>
    <div id="testOut" class="muted" style="margin-top:8px"></div>
    <p class="muted">للحصول على مفتاح مجاني: aistudio.google.com/apikey (Gemini) أو console.groq.com (Groq). بتحتاج حساب بس، من غير بطاقة بنكية في الغالب، لكن اتأكد من شروط المزود.</p>
  </div>
  <div class="card">
    <h3>الشكل</h3>
    <select id="sTheme"><option value="auto" ${s.theme === 'auto' ? 'selected' : ''}>تلقائي (حسب الجهاز)</option><option value="light" ${s.theme === 'light' ? 'selected' : ''}>فاتح</option><option value="dark" ${s.theme === 'dark' ? 'selected' : ''}>غامق</option></select>
  </div>
  <div class="card">
    <h3>بياناتك</h3>
    <p class="muted">كل حاجة متخزنة على جهازك. خد نسخة احتياطية بشكل دوري، لأن مسح بيانات المتصفح بيمسحها.</p>
    <div class="row"><button data-act="export">تنزيل نسخة احتياطية</button><button data-act="import">استعادة نسخة</button><button class="danger" data-act="wipe">مسح كل البيانات</button></div>
    <input id="impFile" type="file" accept="application/json" style="display:none">
  </div>`;
}

/* ---------- نماذج ---------- */
function agentForm(a) {
  a = a || { name: '', role: '', instructions: '' };
  openSheet(`<h2>${a.id ? 'تعديل وكيل' : 'وكيل جديد'}</h2>
    <label>الاسم</label><input id="fName" value="${esc(a.name)}">
    <label>التخصص</label><input id="fRole" value="${esc(a.role)}" placeholder="مثلاً: كتابة إعلانات">
    <label>التعليمات</label><textarea id="fIns" style="min-height:160px" placeholder="إنت مين، بتشتغل إزاي، إيه الممنوع، شكل المخرج...">${esc(a.instructions)}</textarea>
    <div class="row" style="margin-top:14px"><button class="primary" data-act="saveAgent" data-id="${a.id || ''}">حفظ</button><button data-act="close">إلغاء</button>${a.id ? '<button class="danger" data-act="delAgent" data-id="' + a.id + '">حذف</button>' : ''}</div>`);
}
function taskForm(t, agentId) {
  if (!pagents().length) return toast('أضف وكيل الأول');
  t = t || { title: '', details: '', agentId: agentId || pagents()[0].id, needsApproval: false, target: '', when: '' };
  openSheet(`<h2>${t.id ? 'تعديل مهمة' : 'مهمة جديدة'}</h2>
    <label>العنوان</label><input id="tTitle" value="${esc(t.title)}">
    <label>التفاصيل</label><textarea id="tDet">${esc(t.details)}</textarea>
    <label>الوكيل</label><select id="tAgent">${pagents().map(a => `<option value="${a.id}" ${a.id === t.agentId ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select>
    <label><input type="checkbox" id="tAppr" style="width:auto" ${t.needsApproval ? 'checked' : ''}> مخرج حساس (حزمة نشر): يحتاج موافقتي قبل الاعتماد</label>
    <label>الحساب المقصود (اختياري)</label><input id="tTarget" value="${esc(t.target || '')}" placeholder="مثلاً: صفحة فيسبوك سوشي أول مرة">
    <label>الموعد المقترح (اختياري)</label><input id="tWhen" value="${esc(t.when || '')}" placeholder="مثلاً: الخميس 8 مساءً">
    <div class="row" style="margin-top:14px"><button class="primary" data-act="saveTask" data-id="${t.id || ''}">حفظ</button><button data-act="close">إلغاء</button></div>`);
}
function projectForm(p) {
  p = p || { name: '', brief: '' };
  openSheet(`<h2>${p.id ? 'تعديل المشروع' : 'مشروع جديد'}</h2>
    <p class="muted">كل مشروع له مهامه وسجله ومخرجاته، والوكلاء ما بيشوفوش بيانات مشروع تاني.</p>
    <label>الاسم</label><input id="pName" value="${esc(p.name)}">
    <label>الـbrief</label><textarea id="pBrief" style="min-height:140px">${esc(p.brief)}</textarea>
    <div class="row" style="margin-top:14px"><button class="primary" data-act="saveProject" data-id="${p.id || ''}">حفظ</button><button data-act="close">إلغاء</button>${p.id && S.projects.length > 1 ? '<button class="danger" data-act="delProject" data-id="' + p.id + '">حذف المشروع</button>' : ''}</div>`);
}
function taskSheet(id) {
  const t = task(id); if (!t) return;
  const a = agent(t.agentId, t.pid);
  openSheet(`<div class="row between"><h2>${esc(t.title)}</h2>${badge(t.status)}</div>
    <div class="muted">${a ? esc(a.name) : 'وكيل محذوف'}${t.target ? ' • الحساب: ' + esc(t.target) : ''}${t.when ? ' • الموعد: ' + esc(t.when) : ''}</div>
    ${t.details ? `<p>${esc(t.details).replace(/\n/g, '<br>')}</p>` : ''}
    ${t.error ? `<div class="err">${esc(t.error)}</div>` : ''}
    ${t.output ? `<div class="row between" style="margin-top:10px"><span class="muted">رد الوكيل</span><button data-act="speak" data-id="${t.id}" style="font-size:13px;padding:4px 10px">🔊 اسمع</button></div><div class="output">${esc(t.output)}</div>` : ''}
    ${t.status === 'approval' ? `<div class="card" style="margin-top:12px"><h3>طلب موافقة</h3>
      <div class="muted">الوكيل: ${a ? esc(a.name) : '—'}<br>الفعل: اعتماد المخرج كحزمة نشر<br>الحساب المقصود: ${esc(t.target || 'غير محدد')}<br>الأثر: MONO مش بينشر حاجة بنفسه. الاعتماد بيجهّز حزمة تنزّلها وتنشرها يدوي.</div>
      <div class="row" style="margin-top:10px"><button class="ok" data-act="approve" data-id="${t.id}">موافقة</button><button class="danger" data-act="reject" data-id="${t.id}">رفض</button></div></div>` : ''}
    <div class="row" style="margin-top:14px">
      ${t.output ? `<button data-act="copy" data-id="${t.id}">نسخ</button>` : ''}
      ${t.status === 'done' && t.needsApproval ? `<button data-act="pkg" data-id="${t.id}">تنزيل حزمة النشر</button>` : ''}
      <button data-act="editTask" data-id="${t.id}">تعديل</button>
      <button class="primary" data-act="run" data-id="${t.id}" ${t.status === 'running' ? 'disabled' : ''}>${t.output ? 'إعادة' : 'تشغيل'}</button>
      <button class="danger" data-act="delTask" data-id="${t.id}">حذف</button>
      <button data-act="close">إغلاق</button>
    </div>`);
}

/* ---------- أدوات ---------- */
function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type: type || 'text/plain;charset=utf-8' }));
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
async function copyText(txt) {
  try { await navigator.clipboard.writeText(txt); toast('اتنسخ'); } catch (e) { toast('تعذر النسخ تلقائياً'); }
}
const val = id => ($('#' + id) || {}).value || '';

/* ---------- الأحداث ---------- */
document.addEventListener('click', async e => {
  const el = e.target.closest('[data-act]');
  if (!el) { if (e.target.id === 'modal') closeSheet(); return; }
  const act = el.dataset.act, id = el.dataset.id;
  switch (act) {
    case 'tab': S.tab = el.dataset.v; save(); render(); break;
    case 'close': closeSheet(); break;
    case 'editProject': projectForm(proj()); break;
    case 'saveProject': {
      const name = val('pName').trim(); if (!name) return toast('اكتب اسم المشروع');
      if (id) { const p = S.projects.find(x => x.id === id); p.name = name; p.brief = val('pBrief'); }
      else { const p = { id: uid(), name, brief: val('pBrief') }; S.projects.push(p); S.cur = p.id; logEvt('إنشاء مشروع', name); }
      save(); closeSheet(); render(); break;
    }
    case 'delProject':
      if (!confirm('حذف المشروع بكل مهامه وسجله؟ مش هينفع ترجع.')) return;
      S.tasks = S.tasks.filter(t => t.pid !== id); S.log = S.log.filter(l => l.pid !== id); S.agents = S.agents.filter(a => a.pid !== id);
      S.projects = S.projects.filter(p => p.id !== id); S.cur = S.projects[0].id; save(); closeSheet(); render(); break;
    case 'newAgent': agentForm(); break;
    case 'editAgent': agentForm(agent(id)); break;
    case 'addTpl': { const t = TEMPLATES[+el.dataset.i]; S.agents.push({ id: uid(), pid: proj().id, name: t.name, role: t.role, instructions: t.instructions }); logEvt('إنشاء وكيل', t.name); save(); render(); toast('اتضاف ' + t.name); break; }
    case 'saveAgent': {
      const name = val('fName').trim(), ins = val('fIns').trim();
      if (!name || !ins) return toast('الاسم والتعليمات مطلوبين');
      if (id) { const a = agent(id); a.name = name; a.role = val('fRole'); a.instructions = ins; logEvt('تعديل وكيل', name); }
      else { S.agents.push({ id: uid(), pid: proj().id, name, role: val('fRole'), instructions: ins }); logEvt('إنشاء وكيل', name); }
      save(); closeSheet(); render(); break;
    }
    case 'delAgent': {
      const a = agent(id); if (!confirm('حذف الوكيل "' + a.name + '"؟')) return;
      S.agents = S.agents.filter(x => x.id !== id); logEvt('حذف وكيل', a.name); save(); closeSheet(); render(); break;
    }
    case 'newTask': taskForm(); break;
    case 'newTaskFor': taskForm(null, id); break;
    case 'editTask': taskForm(task(id)); break;
    case 'saveTask': {
      const title = val('tTitle').trim(); if (!title) return toast('اكتب عنوان المهمة');
      const d = { title, details: val('tDet'), agentId: val('tAgent'), needsApproval: $('#tAppr').checked, target: val('tTarget'), when: val('tWhen') };
      if (id) Object.assign(task(id), d);
      else { S.tasks.push({ id: uid(), pid: proj().id, status: 'proposed', output: '', error: '', ...d }); logEvt('إنشاء مهمة', title); }
      save(); closeSheet(); S.tab = 'tasks'; render(); break;
    }
    case 'task': taskSheet(id); break;
    case 'run': if ($('#modal').classList.contains('hidden') === false) closeSheet(); runTask(id); break;
    case 'runAll': runAll(); break;
    case 'delTask': if (!confirm('حذف المهمة؟')) return; S.tasks = S.tasks.filter(t => t.id !== id); save(); closeSheet(); render(); break;
    case 'approve': { const t = task(id); t.status = 'done'; t.approved = true; logEvt('موافقة على مخرج', t.title + ' — بواسطة: المستخدم', true, (agent(t.agentId) || {}).name); save(); taskSheet(id); render(); break; }
    case 'reject': { const t = task(id); t.status = 'proposed'; logEvt('رفض مخرج', t.title + ' — بواسطة: المستخدم', false, (agent(t.agentId) || {}).name); save(); closeSheet(); render(); break; }
    case 'copy': copyText(task(id).output); break;
    case 'speak': speak(id); break;
    case 'pkg': {
      const t = task(id), a = agent(t.agentId) || {};
      const md = `# حزمة نشر يدوي\n\n- المشروع: ${proj().name}\n- العنوان: ${t.title}\n- الحساب المقصود: ${t.target || '—'}\n- الموعد المقترح: ${t.when || '—'}\n- الوكيل: ${a.name || '—'}\n- وافق عليه المستخدم: ${t.approved ? 'نعم' : 'لا'}\n\n---\n\n${t.output}\n`;
      download('mono-publish-package-' + t.id + '.md', md); logEvt('تنزيل حزمة نشر', t.title, true, a.name); break;
    }
    case 'preset': $('#sBase').value = el.dataset.u; $('#sModel').value = el.dataset.m; break;
    case 'saveAI': saveAI(); toast('اتحفظ'); render(); break;
    case 'testAI': {
      saveAI(); const out = $('#testOut'); out.textContent = 'بجرب...';
      try { const r = await callLLM('رد بكلمة واحدة فقط.', 'قول: تمام'); out.textContent = 'اشتغل ✓ — رد المزود: ' + r.slice(0, 60); }
      catch (err) { out.innerHTML = '<span class="err">' + esc(err.message) + '</span>'; }
      break;
    }
    case 'delKey': localStorage.removeItem(KEY); logEvt('مسح مفتاح API', ''); render(); toast('اتمسح المفتاح'); break;
    case 'export': download('mono-backup-' + new Date().toISOString().slice(0, 10) + '.json', JSON.stringify(S, null, 2), 'application/json'); break;
    case 'import': $('#impFile').click(); break;
    case 'wipe':
      if (!confirm('مسح كل البيانات والمفتاح من الجهاز؟')) return;
      localStorage.removeItem(ST); localStorage.removeItem(KEY); S = fresh(); applyTheme(); render(); toast('اتمسح كل حاجة'); break;
  }
});

function saveAI() {
  const s = S.settings;
  s.provider = val('sProvider') || s.provider; s.model = val('sModel').trim() || s.model;
  if ($('#sBase')) s.baseUrl = val('sBase').trim() || s.baseUrl;
  const k = val('sKey').trim(); if (k) { localStorage.setItem(KEY, k); logEvt('حفظ مفتاح API', 'تم الحفظ على الجهاز فقط'); }
  save();
}

document.addEventListener('change', e => {
  if (e.target.id === 'sProvider') { $('#compatBox').style.display = e.target.value === 'openai' ? '' : 'none'; }
  if (e.target.id === 'sTheme') { S.settings.theme = e.target.value; save(); applyTheme(); }
  if (e.target.id === 'impFile') {
    const f = e.target.files[0]; if (!f) return;
    const r = new FileReader();
    r.onload = () => {
      try {
        const d = JSON.parse(r.result);
        if (!d || !Array.isArray(d.agents) || !Array.isArray(d.projects) || !d.projects.length || !Array.isArray(d.tasks)) throw new Error('bad');
        if (!confirm('الاستعادة هتستبدل البيانات الحالية. كمّل؟')) return;
        S = migrate(Object.assign(fresh(), d)); save(); applyTheme(); render(); toast('اتستعادت النسخة');
      } catch (err) { toast('الملف مش نسخة MONO سليمة'); }
    };
    r.readAsText(f);
  }
});

$('#projectSelect').addEventListener('change', e => {
  if (e.target.value === '__new') { render(); projectForm(); return; }
  S.cur = e.target.value; save(); render();
});
document.querySelectorAll('.tabs button').forEach(b => b.addEventListener('click', () => { S.tab = b.dataset.tab; save(); render(); window.scrollTo(0, 0); }));
$('#themeBtn').addEventListener('click', () => {
  const order = ['auto', 'dark', 'light']; const t = S.settings.theme;
  S.settings.theme = order[(order.indexOf(t) + 1) % 3]; save(); applyTheme();
  toast({ auto: 'الوضع: تلقائي', dark: 'الوضع: غامق', light: 'الوضع: فاتح' }[S.settings.theme]);
});

// مهام كانت "قيد التنفيذ" وقت إغلاق الصفحة تتعلّم كفاشلة بدل ما تفضل عالقة
S.tasks.forEach(t => { if (t.status === 'running') { t.status = 'failed'; t.error = 'اتقطع التنفيذ (اتقفلت الصفحة). شغّلها تاني.'; } });
save(); applyTheme(); render();

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
