'use strict';
/* MONO — مكالمة صوتية مع وكيل (المرحلة الأولى: زرار تكلم).
   إنت بتتكلم → المتصفح بيحوّل كلامك نص (SpeechRecognition) → الوكيل يرد → الرد بيتقرا بصوت الوكيل من أصوات جهازك.
   مفيش ElevenLabs ولا أي رصيد هنا: الأصوات أصوات الجهاز، والتحويل بيحصل على خدمة الكلام في تليفونك. */

const CALL_LANG = 'ar-EG';
const CALL_AUTO = 'mono_call_auto';
const CALL_TURNS = 10;
const CALL_MIC = '<svg viewBox="0 0 24 24" width="34" height="34" aria-hidden="true" focusable="false"><path fill="currentColor" d="M12 14a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v5a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-3.08A7 7 0 0 0 19 11h-2z"/></svg>';
const CALL_STOP = '<svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true" focusable="false"><rect x="6" y="6" width="12" height="12" rx="2.5" fill="currentColor"/></svg>';      // أقصى عدد رسائل بنبعتها كسياق للموديل
let CL = null;              // { agentId, msgs, state, rec, final, interim, err, empties }

function callSupported() { return !!(window.SpeechRecognition || window.webkitSpeechRecognition); }
function callAuto() { return localStorage.getItem(CALL_AUTO) === '1'; }

function callEl() {
  let el = document.getElementById('call');
  if (!el) { el = document.createElement('div'); el.id = 'call'; el.className = 'call hidden'; document.body.appendChild(el); }
  return el;
}

function callHTML(a) {
  const auto = callAuto();
  return `<div class="call-top">
    <button class="icon-btn" data-cact="close" aria-label="اقفل المكالمة">✕</button>
    <div class="row" style="gap:10px;flex-wrap:nowrap;min-width:0">
      ${avHTML(a, 42)}
      <div style="min-width:0">
        <b style="display:block">${esc(a.name)}</b>
        <span class="muted" style="font-size:12px">${esc(a.role || '')} • 🔊 ${esc(voiceLabel(a))}</span>
      </div>
    </div>
  </div>
  <div class="call-status" id="callStatus">بنجهّز المايك…</div>
  <div class="call-body" id="callBody"></div>
  <div class="call-live hidden" id="callLive"></div>
  <div class="call-type hidden" id="callType">
    <div class="row" style="gap:8px;flex-wrap:nowrap">
      <input id="callInput" placeholder="اكتب رسالتك…" autocomplete="off" enterkeyhint="send">
      <button class="primary" data-cact="send">إرسال</button>
    </div>
  </div>
  <div class="call-bar">
    <button class="call-mic" id="callMic" data-cact="mic" aria-label="تكلم">${CALL_MIC}</button>
    <div class="row" style="gap:8px;justify-content:center">
      <button class="call-mini" data-cact="type">اكتب</button>
      <button class="call-mini${auto ? ' on' : ''}" id="callAutoBtn" data-cact="auto">كلام متواصل: ${auto ? 'شغال' : 'مقفول'}</button>
      <button class="call-mini" data-cact="save">احفظ المكالمة</button>
    </div>
  </div>`;
}

/* ---------- فتح/قفل ---------- */
function callOpen(agentId) {
  const a = agent(agentId);
  if (!a) return toast('اختار وكيل الأول');
  speakStop();
  CL = { agentId: a.id, msgs: [], state: 'idle', rec: null, final: '', interim: '', err: '', empties: 0, started: Date.now() };
  const el = callEl();
  el.innerHTML = callHTML(a);
  el.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  callSetState('idle');
  if (!callSupported()) {
    callShowType(true);
    callStatus('المتصفح ده مش بيحوّل الكلام لنص. اكتب رسالتك تحت، والوكيل هيرد عليك بصوته.');
  } else {
    callStatus('دوس على المايك واتكلم — لما تسكت الوكيل هيرد عليك.');
  }
  if (!loadVoices().length) setTimeout(loadVoices, 400);
  /* الوكيل بيسلّم عليك بصوته أول ما المكالمة تفتح */
  const greet = (typeof greetOf === 'function') ? greetOf(a) : '';
  if (greet) {
    callSetState('speaking', 'بيسلم عليك…');
    setTimeout(() => {
      if (!CL) return;
      try {
        say(greet, a, () => { if (CL) callSetState('idle', callSupported() ? 'دوس على المايك واتكلم.' : 'اكتب رسالتك تحت.'); });
      } catch (e) { if (CL) callSetState('idle'); }
    }, 380);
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

/* ---------- الشكل والحالة ---------- */
function callStatus(msg) { const el = document.getElementById('callStatus'); if (el) el.textContent = msg || ''; }

function callSetState(state, msg) {
  if (!CL) return;
  CL.state = state;
  const mic = document.getElementById('callMic');
  if (mic) {
    mic.className = 'call-mic' + (state === 'listening' ? ' on' : state === 'thinking' ? ' think' : '');
    mic.innerHTML = state === 'listening' ? CALL_STOP : CALL_MIC;
    mic.style.background = state === 'listening' ? '#DC2626' : '';
  }
  const line = { idle: 'دوس على المايك واتكلم', listening: 'بسمعك… اتكلم، ولما تسكت هبعت', thinking: 'بيفكر…', speaking: 'بيتكلم… دوس على المايك لو عايز تقاطعه' }[state];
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
  if (!callSupported()) { callShowType(true); callStatus('اكتب رسالتك هنا — المتصفح ده مش بيحوّل الكلام لنص.'); return; }
  speakStop();
  let rec = null;
  try { rec = callRec(); } catch (e) { rec = null; }
  if (!rec) { callShowType(true); callStatus('مش قادر أشغّل المايك. اكتب رسالتك.'); return; }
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
      'no-speech': 'مسمعتش حاجة — قرّب من المايك وجرّب تاني.',
      'network': 'تحويل الكلام محتاج إنترنت وخدمة كلام على تليفونك. اتأكد من الاتصال، أو اكتب رسالتك.',
      'audio-capture': 'مفيش ميكروفون متاح للصفحة.'
    }[CL.err];
    if (['not-allowed', 'service-not-allowed', 'network', 'audio-capture'].indexOf(CL.err) !== -1) callShowType(true);
    CL.empties++;
    callSetState('idle', msg || 'مسمعتش حاجة — دوس واتكلم تاني.');
    if (CL && callAuto() && CL.empties >= 3) { callAutoSet(false); toast('قفلت الكلام المتواصل: مفيش صوت واضح'); }
  };
  CL.rec = rec;
  try { rec.start(); callSetState('listening'); }
  catch (e) { CL.rec = null; callSetState('idle', 'مش قادر أشغّل المايك. جرّب تاني.'); }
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
  if (CL.state === 'speaking') { speakStop(); callSetState('idle', 'وقفت الكلام. دوس على المايك واتكلم.'); return; }
  if (CL.state === 'listening') { callHalt(true); return; }
  if (CL.state === 'thinking') return toast('استنى رد الوكيل');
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
    return callSetState('idle', 'مردش عليك — جرّب تاني');
  }
  if (!CL) return;
  CL.msgs.push({ who: 'ag', text: raw });
  callBubble('ag', raw);
  if (typeof chatPush === 'function') chatPush(CL.agentId, { who: 'ag', text: raw });
  callSetState('speaking');
  const spoken = (typeof deckPlain === 'function' ? deckPlain(raw) : raw).trim() || raw;
  const after = () => {
    if (!CL) return;
    callSetState('idle', callAuto() ? 'بسمعك تاني…' : 'دوس على المايك لو عايز تكمل.');
    if (callAuto() && CL.empties < 3) setTimeout(() => { if (CL && CL.state === 'idle' && callAuto()) callStart(); }, 400);
  };
  try { say(spoken, a, after); }
  catch (e) { toast('الصوت مش متاح على الجهاز — الرد مكتوب قدامك'); after(); }
}

/* ---------- الكلام المتواصل ---------- */
function callAutoSet(on) {
  localStorage.setItem(CALL_AUTO, on ? '1' : '0');
  const b = document.getElementById('callAutoBtn');
  if (b) { b.classList.toggle('on', on); b.textContent = '🔁 كلام متواصل: ' + (on ? 'شغال' : 'مقفول'); }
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
  if (act === 'auto') { callAutoSet(!callAuto()); if (callAuto()) toast('الكلام المتواصل شغال: هسمعك لوحدي بعد كل رد'); return; }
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
