'use strict';
/* MONO — مكالمة صوتية مستمرة مع وكيل (نسخة ١٣٩).
   تفتح المكالمة → الوكيل بيسلم بصوته → بيتسمع تلقائيًا → تسكت → يبعت النص → يرد بصوت → يرجع يسمع لوحده.
   مفيش ElevenLabs ولا رصيد: التعرف على الكلام من المتصفح (Web Speech) والصوت من أصوات الجهاز (speechSynthesis). */

const CALL_LANG = 'ar-EG';
const CALL_AUTO = 'mono_call_auto';
const CALL_TURNS = 10;
const CALL_MIC = '<svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true" focusable="false"><path fill="currentColor" d="M12 14a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v5a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-3.08A7 7 0 0 0 19 11h-2z"/></svg>';
const CALL_MUTE = '<svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true" focusable="false"><path fill="currentColor" d="M3.3 4.7 4.7 3.3l16 16-1.4 1.4-4.1-4.1A7 7 0 0 1 13 17.92V21h-2v-3.08A7 7 0 0 1 5 11h2a5 5 0 0 0 7.6 4.3l-1.5-1.5A3 3 0 0 1 9 11V9.8L3.3 4.7zM15 6v5.2L9.9 6.1A3 3 0 0 1 15 6z"/></svg>';
const CALL_END = '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M12 9c-1.6 0-3.15.25-4.6.72v3.1c0 .39-.23.74-.56.9-.98.49-1.87 1.12-2.66 1.85-.18.18-.43.28-.7.28-.28 0-.53-.11-.71-.29L.29 13.08a.956.956 0 0 1-.29-.7c0-.28.11-.53.29-.71C3.34 8.78 7.46 7 12 7s8.66 1.78 11.71 4.67c.18.18.29.43.29.71 0 .27-.11.52-.29.7l-2.48 2.48a.996.996 0 0 1-1.41 0 11.6 11.6 0 0 0-2.66-1.85.996.996 0 0 1-.56-.9v-3.1C15.15 9.25 13.6 9 12 9z"/></svg>';

let CL = null;   // { agentId, msgs, state, rec, final, interim, err, empties, muted, started }

function callSupported() { return !!(window.SpeechRecognition || window.webkitSpeechRecognition); }
function callAuto() { const v = localStorage.getItem(CALL_AUTO); return v === null ? true : v === '1'; }

function callEl() {
  let el = document.getElementById('call');
  if (!el) { el = document.createElement('div'); el.id = 'call'; el.className = 'call hidden'; document.body.appendChild(el); }
  return el;
}

function callHTML(a) {
  return `<div class="vc-top">
    <div class="vc-who">
      ${avHTML(a, 34)}
      <div class="vc-who-txt">
        <b>${esc(a.name)}</b>
        <span id="vcVoice">🔊 ${esc(voiceLabel(a))}</span>
      </div>
    </div>
    <span class="vc-badge" id="vcBadge">مكالمة</span>
  </div>

  <div class="vc-stage">
    <div class="vc-av" id="vcAv">${avHTML(a, 116)}</div>
    <div class="vc-name">${esc(a.name)}</div>
    <div class="vc-pill" id="vcPill"><i></i><span id="callStatus">بنجهّز المايك…</span></div>
  </div>

  <div class="vc-body" id="callBody"></div>

  <div class="vc-live hidden" id="callLive"></div>

  <div class="vc-type hidden" id="callType">
    <div class="row" style="gap:8px;flex-wrap:nowrap">
      <input id="callInput" placeholder="اكتب رسالتك…" autocomplete="off" enterkeyhint="send">
      <button class="primary" data-cact="send">إرسال</button>
    </div>
  </div>

  <div class="vc-bar">
    <button class="vc-btn vc-mute" id="callMic" data-cact="mic" aria-label="كتم المايك">${CALL_MIC}</button>
    <button class="vc-end" data-cact="close">${CALL_END}<span>إنهاء المكالمة</span></button>
    <button class="vc-btn vc-type-b" data-cact="type" aria-label="اكتب بدل الكلام">⌨</button>
  </div>`;
}

/* ---------- فتح/قفل ---------- */
function callOpen(agentId) {
  const a = agent(agentId);
  if (!a) return toast('اختار وكيل الأول');
  speakStop();
  CL = { agentId: a.id, msgs: [], state: 'prep', rec: null, final: '', interim: '', err: '', empties: 0, muted: false, started: Date.now() };
  const el = callEl();
  el.innerHTML = callHTML(a);
  el.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  callSetState('prep', 'بنجهّز المايك…');

  if (!callSupported()) {
    callShowType(true);
    callSetState('muted', 'المتصفح ده مش بيحوّل الكلام لنص — اكتب رسالتك تحت والوكيل هيرد بصوته.');
  }
  if (!loadVoices().length) setTimeout(loadVoices, 400);

  /* الوكيل بيسلّم بصوته، وبعدها المكالمة بتبدأ تسمع لوحدها */
  const greet = (typeof greetOf === 'function') ? greetOf(a) : '';
  const startListening = () => {
    if (!CL || CL.muted) return;
    if (!callSupported()) return;
    callStart();
  };
  if (greet) {
    callSetState('speaking', 'بيسلم عليك…');
    setTimeout(() => {
      if (!CL) return;
      try { say(greet, a, () => { if (CL) setTimeout(startListening, 250); }); }
      catch (e) { startListening(); }
    }, 380);
  } else {
    setTimeout(startListening, 300);
  }
}

function callClose() {
  speakStop();
  if (CL && CL.rec) { try { CL.rec.onend = null; CL.rec.onerror = null; CL.rec.abort(); } catch (e) {} }
  if (CL && typeof chatPush === 'function' && (CL.msgs.length || Date.now() - (CL.started || Date.now()) > 4000)) {
    chatPush(CL.agentId, { who: 'call', dur: fmtDur(Date.now() - (CL.started || Date.now())) });
  }
  CL = null;
  const el = document.getElementById('call');
  if (el) { el.classList.add('hidden'); el.innerHTML = ''; }
  document.body.style.overflow = '';
}

/* ---------- الحالة ---------- */
function callStatus(msg) { const el = document.getElementById('callStatus'); if (el) el.textContent = msg || ''; }

function callSetState(state, msg) {
  if (!CL) return;
  CL.state = state;
  const pill = document.getElementById('vcPill');
  if (pill) pill.className = 'vc-pill ' + (state === 'prep' ? 'wait' : state);
  const av = document.getElementById('vcAv');
  if (av) av.className = 'vc-av ' + (state === 'prep' ? 'wait' : state);
  const mic = document.getElementById('callMic');
  if (mic) {
    const muted = state === 'muted';
    mic.className = 'vc-btn vc-mute' + (muted ? ' off' : state === 'listening' ? ' on' : state === 'thinking' ? ' think' : state === 'speaking' ? ' interrupt' : '');
    mic.innerHTML = muted ? CALL_MUTE : CALL_MIC;
    mic.setAttribute('aria-label', muted ? 'شغّل المايك' : 'كتم المايك');
  }
  const line = {
    prep: 'بنجهّز المايك…',
    listening: 'بيسمعك… اتكلم عادي',
    thinking: 'بيفكر…',
    speaking: 'بيتكلم… دوس على المايك لو عايز تقاطعه',
    muted: 'المايك مكتوم'
  }[state];
  callStatus(msg || line || '');
}

function callLive(text, interim) {
  const el = document.getElementById('callLive');
  if (!el) return;
  if (!text) { el.classList.add('hidden'); el.textContent = ''; return; }
  el.classList.remove('hidden');
  el.innerHTML = '<span class="muted">' + (interim ? 'بسمع: ' : 'كتبت: ') + '</span>' + esc(text);
}

function callBubble(who, text) {
  const body = document.getElementById('callBody'); if (!body) return;
  const d = document.createElement('div');
  d.className = 'bub ' + (who === 'me' ? 'me' : who === 'ag' ? 'ag' : 'bad');
  d.innerHTML = who === 'ag' ? replyToHTML(text) : esc(text).replace(/\n/g, '<br>');
  body.appendChild(d);
  body.scrollTop = body.scrollHeight;
}

function callShowType(show) {
  const box = document.getElementById('callType'); if (!box) return;
  box.classList.toggle('hidden', !show);
  if (show) setTimeout(() => { const i = document.getElementById('callInput'); if (i) i.focus(); }, 120);
}

/* ---------- الاستماع ---------- */
function callStart() {
  if (!CL) return;
  if (CL.muted) return;
  if (!callSupported()) { callShowType(true); callSetState('muted', 'اكتب رسالتك هنا — المتصفح ده مش بيحوّل الكلام لنص.'); return; }
  speakStop();
  let rec = null;
  try { rec = callRec(); } catch (e) { rec = null; }
  if (!rec) { callShowType(true); callSetState('muted', 'مش قادر أشغّل المايك — اكتب رسالتك.'); return; }
  CL.final = ''; CL.interim = ''; CL.err = '';
  rec.lang = CALL_LANG;
  rec.continuous = false;          // المتصفح بيوقف لوحده لما تسكت
  rec.interimResults = true;
  rec.maxAlternatives = 1;
  rec.onresult = ev => {
    if (!CL) return;
    let interim = '';
    for (let i = ev.resultIndex; i < ev.results.length; i++) {
      const r = ev.results[i];
      const txt = r[0] ? r[0].transcript : '';
      if (r.isFinal) CL.final = (CL.final ? CL.final + ' ' : '') + txt.trim();
      else interim += txt;
    }
    CL.interim = interim;
    callLive((CL.final + ' ' + interim).trim(), !CL.final);
  };
  rec.onerror = ev => { CL.err = (ev && ev.error) || 'error'; };
  rec.onend = () => {
    if (!CL) return;
    CL.rec = null;
    const txt = (CL.final || CL.interim || '').trim();
    if (txt) { callLive('', false); callSend(txt); return; }
    const msg = {
      'not-allowed': 'لازم تسمح للمتصفح بالميكروفون من إعدادات الموقع، وبعدها جرّب تاني.',
      'service-not-allowed': 'خدمة الكلام مقفولة للموقع ده. افتح الصفحة في Chrome أو اكتب رسالتك.',
      'no-speech': 'مسمعتش حاجة — قرّب من المايك، والمكالمة لسه شغالة.',
      'network': 'تحويل الكلام محتاج إنترنت وخدمة كلام على تليفونك. اتأكد من الاتصال، أو اكتب رسالتك.',
      'audio-capture': 'مفيش ميكروفون متاح للصفحة.'
    }[CL.err];
    if (['not-allowed', 'service-not-allowed', 'network', 'audio-capture'].indexOf(CL.err) !== -1) callShowType(true);
    CL.empties++;
    /* مفيش صوت: بيفضل سامع لوحده (مكالمة) لحد ٣ مرات، وبعدها يقف ويقول السبب */
    if (CL.empties >= 3) { callSetState('muted', msg || 'مفيش صوت واضح — دوس على المايك تاني.'); return; }
    callSetState('listening', msg || 'مسمعتش حاجة — لسه بسمعك.');
    if (CL.err !== 'not-allowed' && CL.err !== 'service-not-allowed' && CL.err !== 'audio-capture') {
      setTimeout(() => { if (CL && CL.state === 'listening' && !CL.muted) callStart(); }, 900);
    }
  };
  CL.rec = rec;
  try { rec.start(); callSetState('listening'); }
  catch (e) { CL.rec = null; callSetState('listening', 'مش قادر أشغّل المايك — جرّب تاني.'); }
}

function callRec() {
  const R = window.SpeechRecognition || window.webkitSpeechRecognition;
  return R ? new R() : null;
}

/* وقف الاستماع، وابعت اللي اتسمع */
function callHalt(send) {
  if (!CL || !CL.rec) return;
  if (!send) { CL.final = ''; CL.interim = ''; }
  else if (!CL.final && CL.interim) CL.final = CL.interim;
  try { CL.rec.stop(); } catch (e) {}
}

function callMicTap() {
  if (!CL) return;
  /* بيتكلم؟ المايك بيقاطعه ويسمعك */
  if (CL.state === 'speaking') { speakStop(); CL.muted = false; callStart(); return; }
  if (CL.state === 'listening') { CL.muted = true; callHalt(false); callLive('', false); callSetState('muted', 'المايك مكتوم — دوس تاني عشان يرجع يسمعك.'); return; }
  if (CL.state === 'thinking') return toast('استنى رد الوكيل');
  CL.muted = false;
  callStart();
}

/* ---------- الإرسال والرد ---------- */
function callSystem(a) {
  const p = proj();
  return (a.instructions || '') + '\n\nإنت دلوقتي في مكالمة صوتية مباشرة مع المستخدم. قواعد المكالمة:\n' +
    '- ردودك بتتقرا بصوت عالي، فخلّيها قصيرة وطبيعية: جملة أو جملتين، وبحد أقصى ٤ جمل.\n' +
    '- مفيش ماركداون ولا عناوين ولا جداول ولا رموز — كلام عادي بس.\n' +
    '- اتكلم مصري زي المستخدم، وبنبرة هادية.\n' +
    '- لو الطلب محتاج تفاصيل طويلة أو مخرج مكتوب، قول إنك تجهزه كمهمة في MONO بدل ما تقرا كل حاجة في المكالمة.\n' +
    '- لو ناقصك حاجة، اسأل سؤال واحد بس في المرة.\n\n' +
    'المشروع "' + p.name + '":\n' + (p.brief || '(مفيش brief)');
}

function callUserText() {
  const m = CL.msgs.slice(-CALL_TURNS);
  const last = m[m.length - 1];
  if (m.length === 1) return last.text;
  return 'المكالمة لحد دلوقتي:\n' + m.slice(0, -1).map(x => (x.who === 'me' ? 'أنا: ' : 'إنت: ') + x.text).join('\n') +
    '\n\nأنا دلوقتي: ' + last.text;
}

async function callSend(text) {
  if (!CL) return;
  text = String(text || '').trim();
  if (!text) return;
  const a = agent(CL.agentId);
  if (!a) { callClose(); return toast('الوكيل ده مش موجود'); }
  CL.empties = 0;
  CL.msgs.push({ who: 'me', text });
  callBubble('me', text);
  if (typeof chatPush === 'function') chatPush(CL.agentId, { who: 'me', text });
  callSetState('thinking');
  const sys = callSystem(a), user = callUserText();
  let raw = '';
  try {
    raw = (await callLLM(sys, user) || '').trim();
    if (!raw) throw new Error('رد فاضي');
  } catch (e) {
    if (!CL) return;
    CL.msgs.pop();
    callBubble('bad', e.message || 'حصل خطأ');
    callSetState('listening', 'مردش عليك — لسه بسمعك، جرّب تاني');
    setTimeout(() => { if (CL && CL.state === 'listening' && !CL.muted) callStart(); }, 1200);
    return;
  }
  if (!CL) return;
  CL.msgs.push({ who: 'ag', text: raw });
  callBubble('ag', raw);
  if (typeof chatPush === 'function') chatPush(CL.agentId, { who: 'ag', text: raw });
  callSetState('speaking');
  const spoken = (typeof deckPlain === 'function' ? deckPlain(raw) : raw).trim() || raw;
  const after = () => {
    if (!CL) return;
    callSetState('listening', 'بيسمعك… اتكلم عادي');
    if (callAuto() && !CL.muted && callSupported()) setTimeout(() => { if (CL && CL.state === 'listening' && !CL.muted) callStart(); }, 350);
  };
  try { say(spoken, a, after); }
  catch (e) { toast('الصوت مش متاح على الجهاز — الرد مكتوب قدامك'); after(); }
}

/* ---------- الكلام المتواصل (تجهيز/إيقاف) ---------- */
function callAutoSet(on) {
  localStorage.setItem(CALL_AUTO, on ? '1' : '0');
  if (on && CL && !CL.muted) callStart();
  if (!on && CL && CL.state === 'listening') { CL.muted = true; callHalt(false); callSetState('muted'); }
}

/* ---------- حفظ المكالمة كمهمة ---------- */
function callSave() {
  if (!CL || !CL.msgs.length) return toast('مفيش كلام يتحفظ');
  const a = agent(CL.agentId);
  const md = CL.msgs.map(m => (m.who === 'me' ? '**أنا:** ' : '**' + (a ? a.name : 'الوكيل') + ':** ') + m.text).join('\n\n');
  const title = 'مكالمة صوتية مع ' + (a ? a.name : 'وكيل') + ' — ' + new Date().toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' });
  S.tasks.push({
    id: uid(), pid: proj().id, title, details: 'نص المكالمة الصوتية.', agentId: CL.agentId,
    status: 'done', output: md, error: '', needsApproval: false, target: '', when: '', att: null, ranAt: Date.now()
  });
  logEvt('حفظ مكالمة صوتية', title, true, a ? a.name : '');
  save(); render();
  toast('اتحفظت في المهام — تقدر تصدّرها PDF أو Word');
}

/* ---------- الأحداث ---------- */
document.addEventListener('click', e => {
  const el = e.target.closest('[data-cact]');
  if (!el) return;
  if (!CL && el.dataset.cact !== 'close') return;
  const act = el.dataset.cact;
  if (act === 'mic') return callMicTap();
  if (act === 'close') return callClose();
  if (act === 'type') { const box = document.getElementById('callType'); callShowType(box.classList.contains('hidden')); return; }
  if (act === 'save') return callSave();
  if (act === 'send') {
    const i = document.getElementById('callInput');
    const v = (i && i.value || '').trim();
    if (!v) return;
    i.value = '';
    callSend(v);
    return;
  }
});

document.addEventListener('keydown', e => {
  if (e.key !== 'Enter' || e.target.id !== 'callInput') return;
  e.preventDefault();
  const v = (e.target.value || '').trim();
  if (!v) return;
  e.target.value = '';
  callSend(v);
});
