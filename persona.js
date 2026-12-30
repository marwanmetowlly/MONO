'use strict';
/* MONO — ملف الوكيل + المحادثة معاه (زي Cue): أفاتار كبير، صوت، تحية، وزرار مكالمة.
   المحادثة بتتخزن على جهازك جوه نفس بيانات MONO، والمكالمة بتظهر فيها كفقاعة "مكالمة صوتية 3:45". */

const GREET_DEFAULT = 'أزيك يا مارو ❤️ تحب أساعدك إزاي انهارده؟';
const CHAT_MAX = 200;
const PHONE_ICON = '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" focusable="false"><path fill="currentColor" d="M6.62 10.79a15.05 15.05 0 0 0 6.59 6.59l2.2-2.2c.27-.27.67-.36 1.02-.24 1.12.37 2.33.57 3.57.57.55 0 1 .45 1 1V20c0 .55-.45 1-1 1C10.4 21 3 13.6 3 4.5c0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.25.2 2.45.57 3.57.11.35.03.74-.25 1.02l-2.2 2.2z"/></svg>';
let CH = null;   // المحادثة المفتوحة حاليًا: { agentId, busy }

function greetOf(a) { return (a && a.greet) ? a.greet : GREET_DEFAULT; }

/* ---------- تخزين المحادثة ----------
   المفتاح بقى pid + agentId، والمحادثة مربوطة بمشروعها: مفيش قراءة ولا كتابة
   من غير وكيل موجود فعلًا في المشروع ده (agent(id, pid)). */
function chatKey(agentId, pid) { return String(pid) + ':' + String(agentId); }
function chatPidOf(agentId, pid) {
  if (pid) return pid;
  const a = (S.agents || []).find(x => x.id === agentId);
  return (a && a.pid) || '';
}
function chatOf(agentId, pid) {
  S.chats = S.chats || {};
  const p = chatPidOf(agentId, pid);
  if (!p || !agent(agentId, p)) return [];
  const k = chatKey(agentId, p);
  if (!Array.isArray(S.chats[k])) S.chats[k] = [];
  return S.chats[k];
}
function chatPush(agentId, entry, pid) {
  const p = chatPidOf(agentId, pid);
  if (!p || !agent(agentId, p)) return false;
  const list = chatOf(agentId, p);
  list.push(Object.assign({ t: Date.now() }, entry));
  if (list.length > CHAT_MAX) list.splice(0, list.length - CHAT_MAX);
  save();
  return true;
}
/* مسح محادثة وكيل واحد (بيستخدمه حذف الوكيل وحذف المشروع) */
function chatDrop(agentId, pid) {
  const p = chatPidOf(agentId, pid);
  if (!p || !S.chats) return false;
  const k = chatKey(agentId, p);
  if (!(k in S.chats)) return false;
  delete S.chats[k];
  return true;
}
function fmtDur(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}

/* ---------- فقاعات ---------- */
function bubbleHTML(m, a) {
  if (m.who === 'call') {
    return `<div class="bub callb"><span class="callb-ico">${PHONE_ICON}</span><span>مكالمة صوتية ${esc(m.dur || '')}</span></div>`;
  }
  if (m.who === 'me') return `<div class="bub me" dir="auto">${esc(m.text).replace(/\n/g, '<br>')}</div>`;
  return `<div class="bub ag" dir="auto">${replyToHTML(m.text)}</div>`;
}

/* ---------- ملف الوكيل ---------- */
function agentProfile(id) {
  const a = agentAny(id); if (!a) return;
  const last = chatOf(id).slice(-3);
  openSheet(`<div class="prof">
    <div class="prof-top">
      <span class="prof-av">${avHTML(a, 76)}</span>
      <div style="min-width:0"><h2 style="margin:0">${esc(a.name)}</h2><span class="muted">${esc(a.role || '')}</span></div>
      <button class="call-btn" data-act="call" data-id="${a.id}" title="مكالمة صوتية" aria-label="مكالمة صوتية">${PHONE_ICON}</button>
    </div>
    <div class="prof-row"><span class="muted">المشروع</span><select data-act="moveAgent" data-id="${a.id}">${projectOptions(a.pid)}</select></div>
    <div class="prof-row"><span class="muted">الصوت</span><b>${esc(voiceLabel(a))}</b><button data-act="sayGreet" data-id="${a.id}">🔊 جرّب</button></div>
    <div class="prof-row"><span class="muted">التحية</span><span class="prof-greet">${esc(greetOf(a))}</span></div>
    <div class="row" style="margin-top:8px"><button data-act="editGreet" data-id="${a.id}">تعديل التحية</button></div>
    <div class="row" style="margin-top:14px">
      <button class="primary" data-act="chat" data-id="${a.id}">محادثة</button>
      <button data-act="call" data-id="${a.id}">${PHONE_ICON} مكالمة</button>
      <button data-act="newTaskFor" data-id="${a.id}">مهمة</button>
      <button data-act="editAgent" data-id="${a.id}">تعديل</button>
      <button data-act="close">إغلاق</button>
    </div>
    ${last.length ? `<h3 style="margin:18px 0 8px">آخر الكلام</h3><div class="prof-last">${last.map(m => bubbleHTML(m, a)).join('')}</div>` : `<p class="muted" style="margin-top:16px">لسه مفيش كلام بينكم. افتح محادثة أو كلّمه بالصوت.</p>`}
  </div>`);
}

function greetForm(id) {
  const a = agent(id); if (!a) return;
  openSheet(`<h2>تحية الوكيل</h2>
    <p class="muted">أول سطر بيقوله لما تفتح مكالمة أو محادثة. خليه قصير وبصوتك المفهوم.</p>
    <label>التحية</label><textarea id="gText" style="min-height:90px">${esc(greetOf(a))}</textarea>
    <div class="row" style="margin-top:12px"><button class="primary" data-act="saveGreet" data-id="${a.id}">حفظ</button><button data-act="profile" data-id="${a.id}">إلغاء</button></div>`);
}

function sayGreet(id) {
  const a = agent(id); if (!a) return;
  if (ttsId || speechSynthesis.speaking || speechSynthesis.pending) { speakStop(); return; }
  ttsId = 'greet';
  say(greetOf(a), a, () => { ttsId = ''; });
}

/* ---------- المحادثة ---------- */
function chatEl() {
  let el = document.getElementById('chat');
  if (!el) { el = document.createElement('div'); el.id = 'chat'; el.className = 'call hidden'; document.body.appendChild(el); }
  return el;
}

function chatHTML(a) {
  return `<div class="call-top">
    <button class="icon-btn" data-cact="chatclose" aria-label="اقفل المحادثة">✕</button>
    <div class="row" style="gap:10px;flex-wrap:nowrap;min-width:0">
      ${avHTML(a, 38)}
      <div style="min-width:0"><b style="display:block">${esc(a.name)}</b><span class="muted" style="font-size:12px">${esc(a.role || '')}</span></div>
    </div>
    <button class="call-btn" data-cact="chatcall" title="مكالمة صوتية" aria-label="مكالمة صوتية" style="margin-inline-start:auto">${PHONE_ICON}</button>
  </div>
  <div class="call-body" id="chatBody"></div>
  <div class="call-type">
    <div class="row" style="gap:8px;flex-wrap:nowrap">
      <input id="chatInput" placeholder="اكتب أو الزق لينك…" autocomplete="off" enterkeyhint="send">
      <button class="primary" data-cact="chatsend">إرسال</button>
    </div>
  </div>`;
}

function chatOpen(agentId) {
  const a = agent(agentId); if (!a) return toast('اختار وكيل الأول');
  CH = { agentId: a.id, busy: false };
  const el = chatEl();
  el.innerHTML = chatHTML(a);
  el.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  if (!chatOf(agentId).length) chatPush(agentId, { who: 'ag', text: greetOf(a) });
  chatPaint();
  setTimeout(() => { const i = document.getElementById('chatInput'); if (i) i.focus(); }, 150);
}

function chatClose() {
  CH = null;
  const el = document.getElementById('chat');
  if (el) { el.classList.add('hidden'); el.innerHTML = ''; }
  document.body.style.overflow = '';
  if ($('#modal') && !$('#modal').classList.contains('hidden')) document.body.style.overflow = 'hidden';
}

function chatPaint() {
  if (!CH) return;
  const a = agent(CH.agentId); const body = document.getElementById('chatBody');
  if (!body || !a) return;
  body.innerHTML = chatOf(CH.agentId).map(m => bubbleHTML(m, a)).join('');
  body.scrollTop = body.scrollHeight;
}

/* ---------- الوكلاء المرتبطين بأدوات: الرد بيتحمّل من ملف المهارة نفسه ---------- */
const TOOL_SKILLS = {
  story: ['skills/fable-story.md', 'skills/fable-canon.md'],
  fable: ['skills/fable-episode.md', 'skills/fable-canon.md'],
  pub: ['skills/fable-publish.md'],
  stats: ['skills/fable-analytics.md'],
  week: ['skills/week-agent.md'],
  nums: ['skills/content-numbers.md'],
  writer: ['skills/content-writer.md'],
  editing: ['skills/content-editing.md'],
  ideas: ['skills/content-ideas.md'],
  visual: ['skills/content-visual.md'],
  offers: ['skills/content-offers.md', 'skills/content-pricing.md']
};
const SKILL_CACHE = {};
async function toolSkillText(tool) {
  const files = TOOL_SKILLS[tool] || [];
  if (!files.length) return '';
  if (SKILL_CACHE[tool]) return SKILL_CACHE[tool];
  let out = [];
  for (const f of files) {
    try {
      const r = await fetch(f + '?v=' + (window.__IV || '0'), { cache: 'no-cache' });
      if (r.ok) { const t = await r.text(); if (t && t.trim()) out.push('=== ' + f + ' ===\n' + t); }
    } catch (e) {}
  }
  SKILL_CACHE[tool] = out.join('\n\n');
  return SKILL_CACHE[tool];
}

async function chatSystemFor(a) {
  const tool = a && a.tool;
  const p = proj();
  const common = '\n- قاعدة صارمة: أي رقم أو معلومة مش موجودة في الملف أو في كلام المستخدم، اكتب «ناقص» ومتخمّنش.';
  if (!tool || !TOOL_SKILLS[tool]) return chatSystem(a) + common;
  const t = await toolSkillText(tool);
  const label = (typeof TOOL_LABEL !== 'undefined' ? (TOOL_LABEL[tool] || tool) : tool);
  /* وضع الأداة: مفيش «ردود قصيرة» ولا «خليها مهمة» — الرد لازم يطلع بشكل المهارة كامل */
  const base = (a.instructions || '') + '\n\nإنت بتتكلم مع المستخدم في شات جوه MONO، وإنت مربوط بأداة «' + label + '».\n' +
    '- إنت في وضع الأداة: ردك لازم يطلع بنفس شكل المخرج اللي في ملف المهارة، كامل وجاهز للنسخ. مفيش اختصار ومفيش «أجهزهالك كمهمة».\n' +
    '- متسألش المستخدم عن حاجة موجودة في الملف أو في كلامه. لو معلومة ناقصة فعلًا، اكتب «ناقص» في المكان بتاعها وكمّل.\n' +
    '- اتكلم مصري في الشرح، لكن محتوى المخرج نفسه بلغة المهارة.\n\n' +
    'المشروع "' + p.name + '":\n' + (p.brief || '(مفيش brief)') +
    (typeof sharedContext === 'function' ? sharedContext(p.id) : '');
  if (!t) return base + common;
  return base + common + '\n\nكل رد لازم يطلع من ملف المهارة ده بالحرف، وممنوع أي معلومة من بره:\n\n' + t;
}

function chatSystem(a) {
  const p = proj();
  return (a.instructions || '') + '\n\nإنت بتتكلم مع المستخدم في شات جوه MONO. قواعد:\n' +
    '- ردود قصيرة وواضحة: من جملة لـ٤ جمل، من غير حشو.\n' +
    '- اتكلم مصري زي المستخدم.\n' +
    '- لو الطلب محتاج شغل طويل أو مخرج مكتوب، قول إنك تجهزه كمهمة.\n' +
    '- لو ناقصك حاجة، اسأل سؤال واحد بس.\n\n' +
    'المشروع "' + p.name + '":\n' + (p.brief || '(مفيش brief)') +
    (typeof sharedContext === 'function' ? sharedContext(p.id) : '');
}

function chatContext(agentId) {
  const list = chatOf(agentId).filter(m => m.who === 'me' || m.who === 'ag').slice(-12);
  const last = list[list.length - 1];
  if (list.length <= 1) return last ? last.text : '';
  return 'المحادثة لحد دلوقتي:\n' + list.slice(0, -1).map(m => (m.who === 'me' ? 'أنا: ' : 'إنت: ') + m.text).join('\n') +
    '\n\nأنا دلوقتي: ' + (last ? last.text : '');
}

/* ---------- لينكات في الشات: التطبيق بيقرا الصفحة أو يبعت فيديو يوتيوب للموديل ---------- */
const LINK_RE = /https?:\/\/[^\s<>"']+/gi;
function linksIn(text) {
  const out = [];
  const hits = String(text || '').match(LINK_RE) || [];
  for (const h of hits) {
    const u = h.replace(/[),.;!?،؛؟»«"'<>]+$/g, '');
    if (!out.includes(u)) out.push(u);
    if (out.length >= 3) break;
  }
  return out;
}
function isYtLink(u) { return /(?:youtube\.com\/(?:watch|shorts|live|embed)|youtu\.be\/)/i.test(String(u || '')); }

async function linkContext(text) {
  const extra = [];
  const media = [];
  for (const u of linksIn(text)) {
    if (isYtLink(u)) { media.push({ fileData: { fileUri: u } }); continue; }
    try {
      const d = await srvWebRead(u);
      if (d && d.ok) {
        extra.push('نص الصفحة ' + (d.title ? '«' + d.title + '» ' : '') + '(' + u + '):\n' + d.text + (d.truncated ? '\n[النص مقطوع عند 20 ألف حرف]' : ''));
      } else {
        extra.push('فشلت قراءة اللينك ' + u + ': ' + ((d && d.error) || 'خطأ غير معروف'));
      }
    } catch (e) {
      extra.push('فشلت قراءة اللينك ' + u + ': ' + ((e && e.message) || 'خطأ'));
    }
  }
  return { extra: extra.length ? '\n\n---\n' + extra.join('\n\n') : '', media };
}

async function chatSend(text) {
  if (!CH) return;
  text = String(text || '').trim();
  if (!text) return;
  if (CH.busy) return toast('استنى رد الوكيل');
  const a = agent(CH.agentId); if (!a) return;
  chatPush(CH.agentId, { who: 'me', text });
  chatPaint();
  CH.busy = true;
  const typing = document.createElement('div');
  typing.className = 'bub ag typing';
  typing.innerHTML = '<span></span><span></span><span></span>';
  const body = document.getElementById('chatBody');
  if (body) { body.appendChild(typing); body.scrollTop = body.scrollHeight; }
  try {
    const lc = await linkContext(text);
    const sys = await chatSystemFor(a);
    const raw = (await callLLM(sys, chatContext(CH.agentId) + lc.extra, lc.media) || '').trim();
    if (!raw) throw new Error('رد فاضي');
    chatPush(CH.agentId, { who: 'ag', text: raw });
  } catch (e) {
    if (typing.parentNode) typing.remove();
    CH.busy = false;
    if (!CH) return;
    chatPush(CH.agentId, { who: 'ag', text: 'معلش، مردش عليك: ' + (e.message || 'خطأ') });
  }
  CH.busy = false;
  chatPaint();
}

/* ---------- الأحداث ---------- */
document.addEventListener('click', e => {
  const el = e.target.closest('[data-cact]');
  if (!el) return;
  const act = el.dataset.cact;
  if (act === 'chatclose') return chatClose();
  if (act === 'chatcall') { const id = CH && CH.agentId; chatClose(); return callOpen(id); }
  if (act === 'chatsend') {
    const i = document.getElementById('chatInput');
    const v = (i && i.value || '').trim();
    if (!v) return;
    i.value = '';
    chatSend(v);
  }
});

document.addEventListener('keydown', e => {
  if (e.key !== 'Enter' || e.target.id !== 'chatInput') return;
  e.preventDefault();
  const v = (e.target.value || '').trim();
  if (!v) return;
  e.target.value = '';
  chatSend(v);
});
