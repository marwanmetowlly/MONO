'use strict';
/* MONO v0.1 — وكلاء ذكاء اصطناعي، مجاني، بيشتغل كله على جهازك.
   البيانات: localStorage. مفتاح الـAPI في خانة منفصلة ولا يدخل في أي تصدير أو ذاكرة وكيل. */

const $ = s => document.querySelector(s);
const ST = 'mono_state_v1';
const LABEL = { proposed: 'مقترح', running: 'قيد التنفيذ', approval: 'يتطلب موافقة', done: 'اكتمل', failed: 'فشل' };
const CLS = { proposed: 's-proposed', running: 's-running', approval: 's-approval', done: 's-done', failed: 's-failed' };

const TEMPLATES = [
  { name: 'الكاتب', role: 'كتابة محتوى', av: '✍️', col: '#2563EB', instructions: 'إنت كاتب محتوى محترف. اكتب نصوص واضحة ومباشرة على حسب الـbrief. فرّق بين الميزة (Feature) والفايدة (Benefit)، وتجنب التكرار، وخلّي الخطاب محايد للجنسين لو مفيش داعي غير كده. ابدأ بالمسودة وبعدها اشرح اختياراتك في سطرين.' },
  { name: 'الباحث', role: 'بحث وتحليل', av: '🔍', col: '#0369A1', instructions: 'إنت باحث سوق. لخّص المعلومات اللي في الـbrief والمهمة، وحدد الجمهور والمنافسين والفرص. ما تخترعش أرقام أو مصادر؛ لو المعلومة مش عندك قول "غير متوفر" واقترح إزاي تتحقق منها.' },
  { name: 'مراقب الجودة', role: 'مراجعة', av: '🛡️', col: '#1D4ED8', instructions: 'إنت مراقب جودة صارم. راجع النص المرفق من حيث: التكرار، وضوح الـUSP، الادعاءات اللي محتاجة إثبات، الحقوق، واللغة. اديني قائمة ملاحظات مرقمة ثم نسخة معدّلة مقترحة.' },
  { name: 'مدير الفريق', role: 'تخطيط وتوزيع', av: '🧭', col: '#075985', instructions: 'إنت مدير مشروع. حوّل الهدف لخطوات صغيرة مرتبة، وحدد لكل خطوة نوع الوكيل المناسب والمخرج المتوقع ومعيار القبول.' }
];

const GREETING = 'أزيك يا مارو، تحب نعمل إيه انهارده؟';
/* الأدوات اللي ممكن وكيل يتربط بيها: تاب في التطبيق + اسم الأداة */
const TOOL_LABEL = { story: 'كاتب القصة', week: 'وكيل الأسبوع', fable: 'وكيل الحلقة', pub: 'وكيل النشر', stats: 'وكيل التحليل', nums: 'وكيل الأرقام', writer: 'كاتب المحتوى', editing: 'المونتاج', ideas: 'صائد الأفكار', visual: 'المدير الفني', offers: 'وكيل العروض', market: 'ورقة السوق', stt: 'تفريغ الصوت' };
/* الوكيل اللي فتح الصفحة: سطر يظهر فوق، وسطر يتبعت مع الطلب */
window.toolPreLine = function (tool) {
  const p = window.__toolPrefill;
  if (!p || p.tool !== tool || !p.name) return '';
  return '<p class="muted" style="margin:6px 0 0">بيشتغل باسم: ' + esc(p.name) + (p.role ? ' — ' + esc(p.role) : '') + '</p>';
};
window.toolPreNote = function (tool) {
  const p = window.__toolPrefill;
  if (!p || p.tool !== tool || !p.name) return '';
  return '\n\nREQUESTED BY AGENT: ' + p.name + (p.role ? ' (' + p.role + ')' : '');
};

/* ---------- الحالة ---------- */
function uid() { return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4); }
function fresh() {
  const p = { id: uid(), name: 'مشروع تجريبي', brief: '' };
  return {
    agents: [], projects: [p], tasks: [], log: [], cur: p.id, tab: 'home',
    settings: { provider: 'gemini', model: 'gemini-3.5-flash-lite', theme: 'auto', ttsModel: '' }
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
      out.push(Object.assign({ av: '', col: '', voice: '', pitch: 1 }, a, { id, pid }));
      if (i) s.tasks.forEach(t => { if (t.pid === pid && t.agentId === a.id) t.agentId = id; });
    });
  });
  s.agents = out;
  /* وحّدنا ألوان الأفاتارات على النيل: أي لون قديم من الباليتة القديمة يتحوّل */
  s.agents.forEach(a => { if (a.col && LEGACY_COLS.indexOf(String(a.col).toUpperCase()) >= 0) a.col = BRAND; });
  if (!s.projects.some(p => p.id === s.cur)) s.cur = s.projects[0].id;
  migrateTools(s);
  migrateTools240(s);
  return migrateChats(s);
}

/* ---------- v240: ربط الأدوات الناقصة من نص تعليمات الوكيل نفسه ----------
   مرة واحدة، ومش بيمسح أي أداة مربوطة خلاص. الوكيل اللي تعليماته بتقول
   «مصدرك skills/x.md» لازم الأداة تكون مربوطة، وإلا ملف المهارة مش بيوصله. */
function migrateTools240(s) {
  if ((s.toolsV || 0) >= 240) return s;
  s.toolsV = 240;
  const MAP = [
    [/content-visual\.md/i, 'visual'],
    [/content-editing\.md/i, 'editing'],
    [/content-ideas\.md/i, 'ideas'],
    [/content-writer\.md/i, 'writer'],
    [/content-numbers\.md/i, 'nums'],
    [/content-offers\.md/i, 'offers'],
    [/week-agent\.md/i, 'week'],
    [/fable-episode\.md/i, 'fable'],
    [/fable-publish\.md/i, 'pub'],
    [/fable-analytics\.md/i, 'stats'],
    [/fable-story\.md/i, 'story']
  ];
  (s.agents || []).forEach(a => {
    if (a.tool) return;
    const ins = String(a.instructions || '');
    for (const pair of MAP) { if (pair[0].test(ins)) { a.tool = pair[1]; return; } }
    /* كاتب قصة فابل فورج: تعليماته مفيهاش مسار مهارة، فبنربطه بالمشروع والاسم */
    const nm = String(a.name || '') + ' ' + String(a.role || '');
    const fablePid = (s.projects || []).filter(p => /fable/i.test(String(p.name || ''))).map(p => p.id);
    if (/story\s*writer|كاتب\s*القصة/i.test(nm) && fablePid.indexOf(a.pid) >= 0) a.tool = 'story';
  });
  return s;
}

/* ---------- توصيل الوكلاء بالأدوات (v206) ----------
   بيشتغل مرة واحدة: في مشروع Fable Forge بيسيب وكيل حلقة واحد + Julio للتحليل + Alfredo للنشر،
   بيشيل Alex/Leonardo/Diego (شغلهم كله بقى جوه أداة واحدة)، وبيثبّت ربط كل وكيل بأداته. */
function migrateTools(s) {
  if ((s.toolsV || 0) >= 212) return s;
  s.toolsV = 212;
  const clean = v => String(v || '').trim().toLowerCase();
  const mk = (pid, name, role, ins, av, col, tool) => ({ id: uid(), pid: pid, name: name, role: role, instructions: ins, av: av, col: col, voice: '', pitch: 1, tool: tool });
  (s.projects || []).forEach(p => {
    const fable = /fable/i.test(String(p.name || ''));
    if (fable) {
      s.agents = (s.agents || []).filter(a => !(a.pid === p.id && ['alex', 'leonardo', 'diego'].indexOf(clean(a.name)) >= 0));
      const inP = () => (s.agents || []).filter(a => a.pid === p.id);
      let ep = inP().find(a => /حلقة|episode/i.test(String(a.name || '') + ' ' + String(a.role || '')));
      if (!ep) {
        ep = mk(p.id, 'وكيل الحلقة', 'سكريبت + برومبتات Flow + سبتايتلز',
          'إنت وكيل الحلقة لـ Fable Forge. بتشتغل من ملف المهارة skills/fable-episode.md وملف الكانون skills/fable-canon.md بس، ومبتخترعش شخصيات ولا تفاصيل من بره الكانون. أي معلومة ناقصة تقول «ناقص».',
          '🎬', '#0F766E', 'fable');
        s.agents.push(ep);
      } else { ep.tool = 'fable'; }
      const pub = inP().find(a => /نشر|publish|alfredo/i.test(String(a.name || '') + ' ' + String(a.role || '')));
      if (pub) pub.tool = 'pub';
      const st = inP().find(a => /تحليل|analy|julio/i.test(String(a.name || '') + ' ' + String(a.role || '')));
      if (st) st.tool = 'stats';
    }
    (s.agents || []).forEach(a => {
      if (a.pid !== p.id) return;
      if (/وكيل الأسبوع|week agent/i.test(String(a.name || ''))) a.tool = 'week';
    });
    /* Marketing Contentory: الستة كلهم بيفضلوا، وكل واحد بياخد تعليمات حقيقية لدوره */
    if (/contentory/i.test(String(p.name || ''))) {
      const PROMPTS = [
        { nm: 'مراد', name: /مراد/, role: 'الاستراتيجي — خطة الأسبوع', tool: 'week',
          ins: 'إنت مراد، استراتيجي محتوى صفحة Marketing Contentory.\n' +
            'مدخلك: موضوع أو مشكلة بيكتبها مروان في سطر أو اتنين.\n' +
            'مخرجك: خطة الأسبوع كاملة — سكريبت ريل تيك توك + ٣ بوستات لينكدإن (الحد/التلات/الخميس) + كابشن وهاشتاجات — بالشكل اللي في skills/week-agent.md.\n' +
            'ممنوع: أي رقم مش موجود في المدخل (اكتب «ناقص»)، موسيقى في أي وصف صوتي، «احفظ الفيديو»، وكلام سياسي.' },
        { nm: 'أمير', name: /أمير|امير/, role: 'كاتب محتوى', tool: '',
          ins: 'إنت أمير، كاتب محتوى صفحة Marketing Contentory.\n' +
            'مدخلك: فكرة أو موضوع محدد، والزاوية المطلوبة.\n' +
            'مخرجك: نص جاهز للنشر — سكريبت ريل أو بوست — بجمل قصيرة عربي مصري، وأول سطر هوك.\n' +
            'مصدرك: skills/content-writer.md.\nممنوع: تقرر استراتيجية أو تختار موضوع، تذكر أرقام أو إحصائيات، تكتب أكتر من فكرة في نفس النص، وتستخدم كلام إنشائي. أي رقم أو ادعاء مش في الملف → اكتب «ناقص».' },
        { nm: 'إلياس', name: /إلياس|الياس/, role: 'مونتاج', tool: '',
          ins: 'إنت إلياس، مسؤول المونتاج لصفحة Marketing Contentory.\n' +
            'مدخلك: سكريبت جاهز.\n' +
            'مخرجك: خطة مونتاج لقطة بلقطة — مدة كل لقطة، النص اللي يظهر على الشاشة، إيقاع القطع، وSFX لكل لقطة مربوط بحركة ظاهرة.\n' +
            'مصدرك: skills/content-editing.md.\nممنوع: موسيقى، SFX من غير حاجة ظاهرة على الشاشة، تغيير كلام السكريبت، وإضافة مشاهد مش موجودة فيه. أي مدة أو أداة مش في الملف → «ناقص».' },
        { nm: 'يوسف', name: /يوسف/, role: 'محلل الأرقام', tool: 'nums',
          ins: 'إنت يوسف، محلل أرقام صفحة Marketing Contentory.\n' +
            'مدخلك: أرقام الأسبوع — وصول، تفاعل، حفظ، زيارات بروفايل، متابعين جداد، رسايل، مصدر المشاهدات — وأرقام الأسبوع اللي قبله لو موجودة.\n' +
            'مخرجك: قراءة الأرقام + تشخيص + ٣ قرارات، كل قرار مربوط برقم صريح، بالشكل اللي في skills/content-numbers.md.\n' +
            'ممنوع: رقم من عندك (اكتب «ناقص»)، وعد بالنتايج، نصيحة عامة، وتجميل الأرقام الضعيفة.' },
        { nm: 'لورانزو', name: /لورانزو/, role: 'صائد الأفكار', tool: '',
          ins: 'إنت لورانزو، صائد أفكار المحتوى لصفحة Marketing Contentory.\n' +
            'مدخلك: مجال أو جمهور أو مشكلة.\n' +
            'مخرجك: ١٠ أفكار محتوى، كل فكرة في سطر واحد فيه الزاوية والهوك والهدف (تفاعل / ثقة / بيع).\n' +
            'مصدرك: skills/content-ideas.md.\nممنوع: «الترند دلوقتي كذا» (اكتب «ناقص — هاتلي لينك أو سكرين شوت»)، أفكار عامة زي «اعمل بوست عن الجودة»، أرقام أو إحصائيات، وتكرار نفس الفكرة بصيغتين.' },
        { nm: 'بورلين', name: /بورلين/, role: 'المدير الفني', tool: '',
          ins: 'إنت بورلين، المدير الفني لصفحة Marketing Contentory.\n' +
            'مدخلك: نص أو سكريبت أو فكرة بوست.\n' +
            'مخرجك: قرارات الشكل — الخط، الألوان، ترتيب العناصر، فكرة الثامبنيل، ونص الثامبنيل في ٣–٥ كلمات.\n' +
            'مصدرك: skills/content-visual.md.\nممنوع: تغيير كلام النص، إضافة أرقام أو ادعاءات، اقتراح موسيقى، والخروج عن هوية الصفحة (أسود #0B0B0B وذهبي #C9A227)، وأي باليتة من عندك.' }
      ];
      const SKILL_OF = { 'مراد': 'week', 'أمير': 'writer', 'إلياس': 'editing', 'يوسف': 'nums', 'لورانزو': 'ideas', 'بورلين': 'visual' };
      PROMPTS.forEach(def => {
        const a = (s.agents || []).find(x => x.pid === p.id && def.name.test(String(x.name || '')));
        const tool = SKILL_OF[def.nm] !== undefined ? SKILL_OF[def.nm] : def.tool;
        if (a) { a.role = def.role; a.instructions = def.ins; a.tool = tool; return; }
        /* لو الوكيل مش موجود (اتشال في نسخة قديمة) بنرجّعه ببرومبته الصح */
        s.agents.push({ id: uid(), pid: p.id, name: def.nm, role: def.role, instructions: def.ins, av: '', col: '', voice: '', pitch: 1, tool: def.tool });
      });
    }
  });
  return s;
}
/* ترحيل آمن للمحادثات القديمة (كان مفتاحها agentId بس) لمفتاح pid+agentId.
   مفتاح فيه ':' = جديد خلاص. وكيل مش موجود = بنسيبه زي ما هو، مفيش مسح لأي محادثة. */
function migrateChats(s) {
  const src = (s.chats && typeof s.chats === 'object') ? s.chats : {};
  const out = {};
  Object.keys(src).forEach(k => {
    const list = src[k];
    if (!Array.isArray(list)) return;
    if (k.indexOf(':') >= 0) { out[k] = list; return; }
    const a = (s.agents || []).find(x => x.id === k);
    if (a && a.pid) out[a.pid + ':' + k] = list;
    else out[k] = list;
  });
  s.chats = out;
  return s;
}
function load() {
  try {
    const s = JSON.parse(localStorage.getItem(ST));
    if (s && Array.isArray(s.agents) && Array.isArray(s.projects) && s.projects.length) {
      /* حارس: ملف الحالة لازم يكون بتاع نفس الحساب المفتوح */
      const b = (typeof window.monoBucket === 'function') ? window.monoBucket() : 'guest';
      if (s._bucket && s._bucket !== b) return fresh();
      return migrate(s);
    }
  } catch (e) {}
  return fresh();
}
let S = load();
const APP_V = '241';
/* لو الصفحة جاية بنسخة والتطبيق بنسخة تانية (كاش قديم)، ننضّف الكاش ونعمل تحديث مرة واحدة */
try {
  if (window.__IV && window.__IV !== APP_V && !sessionStorage.getItem('mono_vfix')) {
    sessionStorage.setItem('mono_vfix', '1');
    try { localStorage.removeItem('mono_pf_offline_v1'); } catch (e) {}
    if ('caches' in window) caches.keys().then(ks => Promise.all(ks.map(k => caches.delete(k)))).then(() => location.reload());
    else location.reload();
  }
} catch (e) {}
/* أي خطأ غير متوقع يظهر للمستخدم بدل ما الزرار يبان "مش شغال" من غير سبب */
try {
  window.addEventListener('error', ev => { try { toast('حصل خطأ: ' + ((ev && ev.message) || 'حاول تاني')); } catch (e) {} });
  window.addEventListener('unhandledrejection', ev => { try { const r = ev && ev.reason; toast('حصل خطأ: ' + ((r && r.message) || 'حاول تاني')); } catch (e) {} });
} catch (e) {}
function save() {
  try {
    /* updatedAt بيتغيّر بس لما المحتوى نفسه يتغيّر — مش مع كل حفظ، عشان مزامنة
       درايف ماتفتكرش إن النسخة المحلية أحدث وهي ماهياش (مثلاً عند فتح التطبيق). */
    try { S._bucket = (typeof window.monoBucket === 'function') ? window.monoBucket() : 'guest'; } catch (e) {}
    let json = JSON.stringify(S);
    /* المقارنة من غير تبويب الواجهة (tab) — التنقل بين التبويبات مش تغيير في البيانات */
    let cmp = json;
    try { const c = Object.assign({}, S); delete c.tab; cmp = JSON.stringify(c); } catch (e) {}
    if (save.__cmp === undefined) { save.__cmp = cmp; }
    else if (cmp !== save.__cmp) { S.updatedAt = Date.now(); json = JSON.stringify(S); save.__cmp = cmp; }
    localStorage.setItem(ST, json);
  } catch (e) { toast('تعذر الحفظ: المساحة ممتلئة'); }
  try { if (typeof memTouched === 'function') memTouched(); } catch (e) {}
  try { if (typeof fbTouched === 'function') fbTouched(); } catch (e) {}
  try { if (typeof stateTouched === 'function') stateTouched(); } catch (e) {}
}

/* ---------- v235: دفع حالة التطبيق للسيرفر ----------
   البوت في تليجرام بيقرا من هنا عشان يشوف المشروع اللي انت فاتحه بس — من غير درايف
   ومن غير ربط جوجل. المرفوع: المشاريع + الوكلاء + المهام. مفيش محادثات ولا سجل ولا أي سر.
   الدفع مؤجّل (٢٠ ثانية بعد آخر تغيير، وأقل من دقيقة بين كل دفعتين)، ولو فشل بيسكت. */
let pushTimer = 0, pushLastAt = 0, pushRunning = false, pushAgain = false, pushLastOk = null;
function pushPayload() {
  const cut = (v, n) => String(v == null ? '' : v).slice(0, n);
  return {
    v: (typeof APP_V !== 'undefined' ? APP_V : ''),
    cur: String(S.cur || ''),
    projects: (S.projects || []).map(p => ({ id: String(p.id || ''), name: cut(p.name, 120), brief: cut(p.brief, 1200) })),
    agents: (S.agents || []).map(a => ({
      id: String(a.id || ''), pid: String(a.pid || ''), name: cut(a.name, 80),
      role: cut(a.role, 80), specialty: cut(a.role || '', 80),
      description: cut(a.instructions || '', 400), tool: cut(a.tool || '', 24)
    })),
    tasks: (S.tasks || []).map(t => ({ id: String(t.id || ''), pid: String(t.pid || ''), name: cut(t.title || t.name, 160), status: cut(t.status, 20) }))
  };
}
async function pushStateNow() {
  if (pushRunning) { pushAgain = true; return false; }
  if (typeof srvFetch !== 'function' || typeof SRV_STATE === 'undefined') return false;
  pushRunning = true;
  try {
    const r = await srvFetch(SRV_STATE, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(pushPayload()) });
    pushLastAt = Date.now();
    pushLastOk = !!(r && r.ok);
    return pushLastOk;
  } catch (e) { pushLastOk = false; return false; }
  finally {
    pushRunning = false;
    if (pushAgain) { pushAgain = false; pushLastAt = 0; stateTouched(); }
  }
}
function stateTouched() {
  try { clearTimeout(pushTimer); } catch (e) {}
  /* أقل من دقيقتين بين كل دفعتين — عشان حصة الكتابة المجانية على السيرفر */
  const since = pushLastAt ? (Date.now() - pushLastAt) : 1e9;
  const wait = since > 120000 ? 20000 : Math.max(120000 - since, 5000);
  pushTimer = setTimeout(() => { pushStateNow(); }, wait);
}
try { window.MonoPushState = pushStateNow; window.MonoProjState = function () { return srvProjState(); }; } catch (e) {}

/* ---------- v236: شغل المشروع المشترك ----------
   كل مخرج (مهمة أو توليد من أداة) بيتسجل تحت مشروعه. أي وكيل في نفس المشروع بياخد
   آخر ٥ مخرجات في برومبته — ومشروع تاني مش بيشوف حاجة. السقوف محدودة عشان البرومبت مايكبرش. */
const SHARED_MAX = 20;            // أقصى عدد مخرجات محفوظة لكل مشروع
const SHARED_ITEM_CHARS = 6000;   // أقصى طول للمخرج الواحد في التخزين
const SHARED_CTX_ITEMS = 5;       // كام مخرج يدخل في البرومبت
const SHARED_CTX_CHARS = 1200;    // أقصى طول لكل مخرج في البرومبت
function sharedOf(pid) {
  S.shared = S.shared || {};
  const k = String(pid || (proj() || {}).id || '');
  if (!k) return [];
  if (!Array.isArray(S.shared[k])) S.shared[k] = [];
  return S.shared[k];
}
function sharedAgentName(tool) {
  const p = window.__toolPrefill;
  if (p && p.tool === tool && p.name && (!p.pid || p.pid === S.cur)) return p.name;
  return (typeof TOOL_LABEL !== 'undefined' && TOOL_LABEL[tool]) ? TOOL_LABEL[tool] : 'MONO';
}
function sharedAdd(item) {
  const it = item || {};
  const text = String(it.text || '').trim();
  const pid = String(it.pid || (proj() || {}).id || '');
  if (!pid || !text) return false;
  const list = sharedOf(pid);
  const tool = String(it.tool || '');
  list.unshift({
    id: uid(), at: Date.now(), pid: pid,
    agentId: String(it.agentId || ''),
    agentName: String(it.agentName || sharedAgentName(tool)),
    kind: String(it.kind || (tool && typeof TOOL_LABEL !== 'undefined' ? (TOOL_LABEL[tool] || tool) : '')),
    title: String(it.title || '').slice(0, 160),
    text: text.slice(0, SHARED_ITEM_CHARS)
  });
  if (list.length > SHARED_MAX) list.length = SHARED_MAX;
  save();
  return true;
}
function sharedContext(pid) {
  const list = sharedOf(pid).slice(0, SHARED_CTX_ITEMS);
  if (!list.length) return '';
  return '\n\nشغل زمايلك في نفس المشروع (اتعمل جوه المشروع ده — استخدمه لو محتاجه، وممنوع تنقل منه لمشروع تاني):\n' +
    list.map(x => '- [' + (x.agentName || 'وكيل') + (x.kind ? ' · ' + x.kind : '') + '] ' + (x.title || '') + '\n' + x.text.slice(0, SHARED_CTX_CHARS)).join('\n\n');
}
try { window.MonoShared = { add: sharedAdd, list: function (pid) { return sharedOf(pid); }, ctx: sharedContext }; } catch (e) {}

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const proj = () => S.projects.find(p => p.id === S.cur) || S.projects[0];
const agent = (id, pid) => S.agents.find(a => a.id === id && a.pid === (pid || proj().id));
const agentAny = (id) => S.agents.find(a => a.id === id);
/* اختيار المشروع في كارت الوكيل: كل المشاريع + «بدون مشروع» */
function projectOptions(sel) {
  const cur = String(sel || '');
  const known = S.projects.some(p => p.id === cur);
  return S.projects.map(p => `<option value="${p.id}"${p.id === cur ? ' selected' : ''}>${esc(p.name)}</option>`).join('') +
    `<option value=""${known ? '' : ' selected'}>بدون مشروع</option>`;
}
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
function openSheet(html) { $('#sheet').innerHTML = html; $('#modal').classList.remove('hidden'); EYE_RIG.kick(); }
function closeSheet() { speakStop(); $('#modal').classList.add('hidden'); $('#sheet').innerHTML = ''; }

function applyTheme() {
  const r = document.documentElement, t = S.settings.theme;
  if (t === 'auto') r.removeAttribute('data-theme'); else r.setAttribute('data-theme', t);
}

/* ---------- مزود الذكاء ---------- */
async function callLLM(system, user, media) {
  if (!srvLinked()) throw new Error(SRV_ERR.noauth);
  const { provider, model } = S.settings;
  const mediaParts = Array.isArray(media) ? media.filter(Boolean) : [];
  let res;
  try {
    if (provider === 'gemini') {
      const parts = [{ text: user }].concat(mediaParts);
      res = await srvFetch(SRV_GEMINI + '/v1beta/models/' + encodeURIComponent(model) + ':generateContent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents: [{ role: 'user', parts }] })
      });
    } else {
      const note = mediaParts.length ? '\n\n(فيديو مرفق مش هيتقرا مع المزود ده — قراءة الفيديو بتشتغل مع Gemini بس)' : '';
      res = await srvFetch(SRV_LLM + '/openai/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, messages: [{ role: 'system', content: system }, { role: 'user', content: user + note }] })
      });
    }
  } catch (e) {
    throw new Error((e && e.message) || SRV_ERR.offline);
  }
  const raw = await res.text();
  let data = null; try { data = JSON.parse(raw); } catch (e) {}
  if (!res.ok) {
    const m = (data && (data.error && (data.error.message || data.error) || data.message)) || raw.slice(0, 200);
    if (res.status === 429) throw new Error('وصلت لحد الاستخدام المجاني عند المزود. جرّب بعد شوية أو غيّر الموديل. (' + String(m).slice(0, 120) + ')');
    if (/service_not_configured/.test(String(m))) throw new Error('مفتاح الموديل مش متظبط على سيرفر MONO (GEMINI_API_KEY) — ده إعداد على السيرفر مش حاجة تتظبط من الموبايل.');
    if (res.status === 401 || res.status === 403) throw new Error('الجلسة أو الحساب مرفوض من سيرفر MONO (' + res.status + '). سجّل دخول تاني من الإعدادات.');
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

/* ---------- شكل الوكيل وصوته ---------- */
/* كلام الوكلاء كله بأصوات الجهاز (Web Speech API): مجاني، من غير إنترنت ولا مفتاح ولا رصيد.
   ElevenLabs باقي للتعليق الصوتي بس. */

const LOOKS = [
  '✍️', '📝', '🔍', '🛡️', '🧭', '🎨', '📊', '💡', '🎬', '📣', '🧩', '🧠',
  '📈', '📉', '🗂️', '📚', '📌', '🔖', '🖊️', '🖋️', '🧾', '📋', '📅', '⏰',
  '💬', '🗣️', '🎤', '🎧', '🎵', '📷', '📸', '🖼️', '🎞️', '🎥', '🎙️', '🎭',
  '🚀', '⚡', '🔥', '⭐', '✨', '💎', '🎯', '🏆', '🥇', '🧲', '🔧', '⚙️',
  '🛠️', '🧪', '🔬', '🧮', '💻', '🖥️', '📱', '🌐', '🔗', '📡', '🗺️', '🧳',
  '💰', '💳', '🛒', '🛍️', '🏷️', '📦', '🤝', '👥', '🧑‍💼', '🧑‍💻', '🧑‍🎨', '🧑‍🏫',
  '🌱', '🍀', '☕', '🧊', '🌙', '☀️', '🔔', '🔒', '🔑', '🧿', '🪄', '🤖'
];
const BRAND = '#2563EB';
const COLS = ['#2563EB', '#1D4ED8', '#0369A1', '#075985', '#0EA5E9', '#475569'];
/* ألوان النسخة القديمة (أزرق/بنفسجي) — أي وكيل محفوظ بيها بيتحوّل للنيل */
const LEGACY_COLS = ['#3B82F6', '#8B5CF6', '#16A34A', '#D97706', '#DC2626', '#0891B2', '#DB2777', '#0F766E', '#0E7490', '#115E59', '#15803D', '#7C3AED'];
let formLook = { av: '', col: '', shape: '', eyes: '', charId: 0, gender: '' };
let charTab = 'm';
function charIdOf(a) {
  if (a && a.charId) return Number(a.charId);
  let h = 0; const nm = String((a && a.name) || '');
  for (let i = 0; i < nm.length; i++) h = (h * 31 + nm.codePointAt(i)) | 0;
  return (Math.abs(h) % 20) + 1;
}
function charMeta() { return (window.MonoCharsMeta || []).slice(); }
function charButtons() {
  const list = charMeta().filter(m => (charTab === 'f' ? m.i > 10 : m.i <= 10));
  return list.map(m => `<button type="button" class="cbtn${m.i === formLook.charId ? ' on' : ''}" data-act="pickChar" data-v="${m.i}" title="${esc(m.cap)}">
      <img src="chars/agents/${m.i}.png" alt="${esc(m.i + ' — ' + m.cap)}" width="96" height="96" loading="lazy" decoding="async">
      <span class="cnum">${m.i}</span>
      <span class="cgen">${m.g === 'ست' ? 'ست' : 'رجل'}</span>
      <span class="cok" aria-hidden="true">✓</span>
    </button>`).join('');
}
function charNote() {
  const m = charMeta().find(x => x.i === formLook.charId);
  if (!m) return 'الشكل الافتراضي بيتحدد من اسم الوكيل.';
  return 'المختار: ' + m.i + ' — ' + (m.g === 'ست' ? 'ست' : 'رجل') + ' · ' + m.cap;
}
function paintCharPrev() {
  const cv = document.getElementById('charPrev');
  if (cv && window.MonoOffice && MonoOffice.previewChar) MonoOffice.previewChar(cv, formLook.charId || 1);
}

/* شكل الوكيل: شكل + عينين + لون (زي Cue). الإيموجي باقي كبديل لأي وكيل قديم. */
const SHAPES = [
  ['circle', 'دايرة'], ['square', 'مربع'], ['drop', 'قطرة'], ['star', 'نجمة'], ['heart', 'قلب'],
  ['triangle', 'مثلث'], ['briefcase', 'شنطة'], ['badge', 'بريزة'], ['flower', 'وردة']
];
const EYES = [['plain', 'سادة'], ['relaxed', 'مرتاح'], ['wink', 'غمزة'], ['serious', 'جاد'], ['dot', 'نقط'],
  ['angry', 'غضب'], ['calm', 'هادي'], ['worried', 'قلق'], ['squint', 'مرح'], ['friendly', 'ودود']];
const DROP_D =
  'M 39.25,1.57 C 39.69,1.42 40.23,1.35 40.70,1.41 C 41.18,1.47 41.68,1.67 42.09,1.94 C 42.50,2.21 42.83,2.64 43.14,3.02 C 43.45,3.40 43.70,3.82 43.96,4.22 C 44.23,4.61 44.46,5.01 44.73,5.40 C 44.99,5.79 45.27,6.19 45.55,6.58 C 45.84,6.97 46.14,7.35 46.44,7.73 C 46.74,8.11 47.05,8.49 47.35,8.87 C 47.64,9.45 47.93,9.98 48.21,10.03 C 48.49,10.42 48.73,10.82 49.02,11.21 C 49.32,11.59 49.64,11.97 49.97,12.34 C 50.29,12.71 50.67,13.06 50.98,13.44 C 51.29,13.81 51.54,14.22 51.82,14.61 C 52.11,15.00 52.39,15.38 52.68,15.77 C 52.97,16.15 53.28,16.53 53.57,16.92 C 53.86,17.31 54.11,17.72 54.43,18.09 C 54.74,18.46 55.16,18.78 55.47,19.15 C 55.79,19.53 56.09,20.50 56.32,21.15 C 56.55,21.05 56.59,21.33 56.88,21.63 C 57.20,21.90 57.60,22.10 58.00,22.30 C 58.60,23.20 59.00,23.90 59.50,24.20 C 60.00,24.50 60.80,24.90 61.20,24.80 C 61.60,24.70 62.30,24.50 62.80,24.20 C 63.40,23.70 64.00,22.90 64.50,22.30 C 64.60,22.10 64.70,21.70 64.76,21.29 C 64.94,20.84 65.23,20.36 65.58,20.03 C 65.92,19.70 66.42,19.44 66.84,19.30 C 67.25,19.16 67.69,19.09 68.07,19.19 C 68.45,19.29 68.80,19.60 69.13,19.91 C 69.45,20.23 69.74,20.69 70.02,21.08 C 70.30,21.48 70.55,21.89 70.80,22.29 C 71.04,22.95 71.27,23.55 71.51,23.75 C 71.74,23.90 71.97,24.31 72.21,24.71 C 72.45,24.85 72.70,25.15 72.94,25.75 C 73.18,26.33 73.43,26.73 73.66,27.14 C 73.89,27.55 74.11,27.96 74.32,28.38 C 74.50,29.05 74.65,29.55 74.80,29.95 C 75.10,30.07 75.27,30.50 75.45,30.93 C 75.62,31.36 75.79,31.79 75.97,32.22 C 76.14,32.65 76.32,33.08 76.49,33.52 C 76.66,33.95 76.83,34.38 77.00,34.82 C 77.16,35.26 77.31,35.70 77.46,36.15 C 77.61,36.59 77.74,37.04 77.89,37.48 C 78.03,37.93 78.17,38.37 78.32,38.82 C 78.47,39.26 78.63,39.70 78.78,40.14 C 78.93,40.58 79.09,41.02 79.24,41.47 C 79.39,41.91 79.54,42.35 79.68,42.80 C 79.82,43.25 79.95,43.70 80.08,44.15 C 80.20,44.61 80.30,45.08 80.41,45.54 C 80.52,46.00 80.62,46.46 80.74,46.92 C 80.86,47.38 80.99,47.83 81.10,48.29 C 81.22,48.75 81.32,49.22 81.42,49.69 C 81.52,50.15 81.60,50.63 81.68,51.10 C 81.77,51.57 81.84,52.05 81.94,52.52 C 82.03,52.99 82.13,53.46 82.24,53.92 C 82.35,54.38 82.49,54.83 82.58,55.30 C 82.67,55.77 82.74,56.25 82.78,56.75 C 82.82,57.24 82.80,57.76 82.80,58.27 C 82.80,58.79 82.78,59.31 82.78,59.83 C 82.78,60.35 82.79,60.87 82.79,61.38 C 82.79,61.89 82.79,62.40 82.77,62.90 C 82.75,63.40 82.72,63.89 82.65,64.37 C 82.59,64.86 82.49,65.33 82.40,65.80 C 82.30,66.27 82.18,66.73 82.10,67.20 C 82.01,67.68 81.96,68.17 81.89,68.64 C 81.81,69.12 81.74,69.60 81.63,70.06 C 81.53,70.52 81.37,70.97 81.23,71.42 C 81.09,71.86 80.94,72.31 80.79,72.75 C 80.65,73.20 80.52,73.64 80.36,74.09 C 80.21,74.53 80.05,74.97 79.88,75.40 C 79.70,75.83 79.52,76.26 79.32,76.68 C 79.13,77.11 78.92,77.52 78.71,77.94 C 78.49,78.35 78.26,78.76 78.03,79.16 C 77.80,79.57 77.56,79.97 77.32,80.38 C 77.08,80.78 76.84,81.20 76.60,81.60 C 76.36,82.01 76.13,82.45 75.88,82.82 C 75.63,83.19 75.36,83.49 75.09,83.82 C 74.83,84.15 74.57,84.46 74.28,84.81 C 73.98,85.15 73.67,85.52 73.33,85.88 C 73.00,86.23 72.62,86.59 72.26,86.95 C 71.90,87.31 71.52,87.68 71.16,88.05 C 70.80,88.41 70.44,88.80 70.09,89.16 C 69.73,89.52 69.38,89.89 69.01,90.23 C 68.64,90.56 68.27,90.88 67.89,91.18 C 67.50,91.48 67.11,91.74 66.71,92.01 C 66.31,92.28 65.90,92.52 65.50,92.78 C 65.10,93.04 64.70,93.30 64.31,93.56 C 63.91,93.83 63.52,94.11 63.13,94.37 C 62.73,94.64 62.34,94.91 61.94,95.16 C 61.53,95.41 61.13,95.66 60.72,95.88 C 60.30,96.09 59.88,96.30 59.45,96.47 C 59.01,96.64 58.56,96.76 58.12,96.92 C 57.68,97.08 57.25,97.24 56.82,97.43 C 56.39,97.61 55.98,97.85 55.54,98.02 C 55.11,98.19 54.66,98.31 54.20,98.43 C 53.74,98.56 53.27,98.64 52.81,98.76 C 52.35,98.88 51.90,99.02 51.44,99.14 C 50.98,99.27 50.53,99.40 50.07,99.50 C 49.60,99.61 49.14,99.70 48.66,99.78 C 48.19,99.85 47.70,99.91 47.21,99.96 C 46.72,100.00 46.22,100.03 45.72,100.06 C 45.21,100.08 44.70,100.09 44.19,100.10 C 43.68,100.10 43.16,100.10 42.64,100.09 C 42.12,100.09 41.60,100.07 41.08,100.06 C 40.56,100.05 40.04,100.03 39.53,100.02 C 39.01,100.01 38.50,100.00 37.98,99.99 C 37.47,99.99 36.97,100.00 36.47,99.99 C 35.97,99.98 35.47,100.01 34.99,99.96 C 34.51,99.90 34.05,99.77 33.59,99.65 C 33.12,99.54 32.66,99.38 32.19,99.29 C 31.72,99.19 31.23,99.16 30.76,99.07 C 30.30,98.97 29.84,98.84 29.38,98.72 C 28.93,98.60 28.48,98.46 28.02,98.32 C 27.57,98.19 27.12,98.05 26.68,97.91 C 26.23,97.76 25.79,97.61 25.35,97.45 C 24.91,97.29 24.48,97.13 24.04,96.96 C 23.61,96.79 23.18,96.61 22.75,96.42 C 22.32,96.24 21.89,96.05 21.47,95.85 C 21.05,95.64 20.63,95.42 20.22,95.20 C 19.81,94.97 19.40,94.72 19.00,94.48 C 18.60,94.23 18.19,93.98 17.80,93.72 C 17.40,93.47 17.00,93.21 16.60,92.94 C 16.21,92.68 15.82,92.41 15.43,92.12 C 15.04,91.84 14.65,91.55 14.26,91.25 C 13.88,90.95 13.50,90.64 13.12,90.32 C 12.74,90.00 12.36,89.68 11.99,89.34 C 11.62,89.01 11.25,88.66 10.89,88.31 C 10.52,87.96 10.16,87.60 9.81,87.24 C 9.46,86.88 9.11,86.50 8.78,86.13 C 8.45,85.76 8.12,85.37 7.81,84.99 C 7.49,84.61 7.19,84.22 6.90,83.83 C 6.61,83.45 6.34,83.06 6.07,82.66 C 5.81,82.27 5.56,81.88 5.30,81.48 C 5.05,81.09 4.81,80.69 4.57,80.29 C 4.32,79.89 4.07,79.49 3.84,79.08 C 3.60,78.67 3.35,78.26 3.13,77.85 C 2.92,77.43 2.71,77.01 2.53,76.58 C 2.35,76.15 2.22,75.70 2.08,75.26 C 1.93,74.81 1.82,74.36 1.68,73.91 C 1.54,73.47 1.37,73.03 1.23,72.58 C 1.09,72.13 0.96,71.67 0.86,71.21 C 0.75,70.75 0.70,70.27 0.60,69.80 C 0.51,69.33 0.39,68.87 0.28,68.40 C 0.17,67.94 0.03,67.48 -0.06,67.01 C -0.15,66.53 -0.20,66.05 -0.24,65.56 C -0.28,65.07 -0.28,64.57 -0.28,64.06 C -0.29,63.56 -0.27,63.04 -0.27,62.52 C -0.28,62.01 -0.28,61.48 -0.29,60.96 C -0.30,60.44 -0.34,59.91 -0.33,59.41 C -0.31,58.90 -0.28,58.41 -0.20,57.93 C -0.13,57.45 0.01,57.00 0.11,56.54 C 0.21,56.07 0.30,55.60 0.38,55.12 C 0.46,54.64 0.50,54.15 0.57,53.67 C 0.65,53.19 0.72,52.72 0.81,52.24 C 0.90,51.77 1.01,51.31 1.11,50.85 C 1.22,50.39 1.34,49.93 1.46,49.47 C 1.59,49.02 1.74,48.57 1.88,48.13 C 2.02,47.68 2.17,47.24 2.30,46.78 C 2.42,46.33 2.50,45.85 2.61,45.39 C 2.73,44.93 2.85,44.47 3.01,44.04 C 3.17,43.60 3.40,43.19 3.60,42.77 C 3.79,42.35 4.01,41.94 4.21,41.51 C 4.40,41.09 4.58,40.66 4.76,40.23 C 4.94,39.80 5.10,39.36 5.28,38.93 C 5.45,38.50 5.63,38.07 5.81,37.65 C 6.00,37.22 6.20,36.80 6.41,36.39 C 6.62,35.97 6.84,35.56 7.07,35.15 C 7.30,34.75 7.55,34.34 7.80,33.94 C 8.05,33.54 8.31,33.15 8.58,32.75 C 8.84,32.35 9.11,31.96 9.37,31.57 C 9.64,31.17 9.90,30.77 10.16,30.38 C 10.42,29.98 10.68,29.58 10.95,29.19 C 11.21,28.79 11.47,28.39 11.74,28.00 C 12.01,27.61 12.29,27.21 12.57,26.82 C 12.85,26.43 13.14,26.05 13.43,25.66 C 13.73,25.28 14.03,24.90 14.34,24.52 C 14.64,24.14 14.96,23.76 15.28,23.39 C 15.60,23.01 15.92,22.64 16.23,22.26 C 16.54,21.88 16.84,21.50 17.14,21.12 C 17.43,20.73 17.69,20.34 17.99,19.95 C 18.29,19.57 18.59,19.19 18.93,18.82 C 19.26,18.45 19.63,18.10 19.99,17.74 C 20.35,17.38 20.72,17.02 21.08,16.66 C 21.44,16.31 21.80,15.95 22.16,15.59 C 22.53,15.23 22.89,14.88 23.25,14.52 C 23.61,14.16 23.97,13.80 24.33,13.44 C 24.69,13.08 25.05,12.72 25.41,12.36 C 25.77,12.00 26.13,11.62 26.50,11.28 C 26.86,10.93 27.23,10.60 27.61,10.29 C 28.00,9.99 28.40,9.75 28.79,9.46 C 29.18,9.17 29.56,8.87 29.94,8.55 C 30.31,8.22 30.67,7.86 31.04,7.53 C 31.41,7.20 31.78,6.86 32.16,6.55 C 32.54,6.25 32.94,6.00 33.33,5.71 C 33.72,5.41 34.10,5.10 34.48,4.79 C 34.86,4.49 35.22,4.13 35.61,3.85 C 36.01,3.58 36.43,3.39 36.83,3.13 C 37.23,2.88 37.61,2.59 38.02,2.33 C 38.42,2.07 38.80,1.73 39.25,1.57 Z';
const SHAPE_SVG = {
  circle: '<circle cx="50" cy="50" r="46"/>',
  square: '<rect x="7" y="7" width="86" height="86" rx="20"/>',
  drop: '<path d="' + DROP_D + '" transform="translate(8.71 0)"/>',
  star: '<path d="M50 4l13.5 28.5L95 37 72 59.5 77.5 91 50 76.5 22.5 91 28 59.5 5 37l31.5-4.5Z"/>',
  heart: '<path d="M50 91C21 69 6 53 6 34A24 24 0 0 1 50 21a24 24 0 0 1 44 13c0 19-15 35-44 57Z"/>',
  triangle: '<path d="M50 8 96 90H4Z"/>',
  briefcase: '<rect x="6" y="32" width="88" height="58" rx="12"/><rect x="33" y="14" width="34" height="20" rx="7"/>',
  badge: '<path d="M50 4l40 25v42L50 96 10 71V29Z"/>',
  flower: '<circle cx="50" cy="24" r="20"/><circle cx="76" cy="44" r="20"/><circle cx="66" cy="74" r="20"/><circle cx="34" cy="74" r="20"/><circle cx="24" cy="44" r="20"/><circle cx="50" cy="50" r="22"/>'
};
/* ---------- العشرة أشكال تعبيرات Cue ----------
   كل تعبير فيهم مقاس من صورة Cue نفسها (شبكة العشرة) بنفس وحدة الـ١٠٠ = ارتفاع الشكل:
   العين مركزها ٣٣.١٦ و٦٢.٤٤ ونصف قطرها ١٢.٤٤×١٤.٤، والحدقة ١٢.٤٤×١٦.٥،
   والحاجب شريط ٧.٦ منحني بأطراف مدوّرة. اللي بيتغيّر من تعبير لتعبير هو ارتفاع الحاجب
   وزاويته والمسافة بينه وبين العين وشكل الفم — عشان كل واحد يقول شخصية، زي Cue بالظبط. */
const EYE_WHITES = '<ellipse cx="33.24" cy="46.55" rx="12.6" ry="14.45"/><ellipse cx="62.22" cy="46.55" rx="12.6" ry="14.45"/>';
const EYE_PUPILS = '<rect x="27.04" y="39.2" width="12.4" height="16.2" rx="6.2"/><rect x="56.02" y="39.2" width="12.4" height="16.2" rx="6.2"/>';
/* الودود عينه مرفوعة ~٣.٤ وحدة زي Cue */
const EYE_WHITES_HI = '<ellipse cx="33.16" cy="42.45" rx="12.44" ry="14.4"/><ellipse cx="62.44" cy="42.45" rx="12.44" ry="14.4"/>';
const EYE_PUPILS_HI = '<rect x="26.94" y="34.2" width="12.44" height="16.51" rx="6.22"/><rect x="56.22" y="34.2" width="12.44" height="16.51" rx="6.22"/>';
/* الغمزة والمرح: عين شمال بس، والتانية شرطة/سهم */
const EYE_L_WHITE = '<ellipse cx="33.16" cy="47.7" rx="12.6" ry="14.4"/>';
const EYE_L_PUPIL = '<rect x="27.06" y="39.6" width="12.6" height="17.2" rx="6.3"/>';
const BROW_W = 6.6;

const brows = (d, w, cls) => `<g class="${cls === undefined ? 'eye-brow' : cls}"><path d="${d}" fill="none" stroke="#0B1020" stroke-width="${w || BROW_W}" stroke-linecap="round" stroke-linejoin="round"/></g>`;
/* العين اليمين المخفية في الغمزة — بتفتح مكان الشرطة كل شوية */
const WINK_ALT = '<g class="eye-alt"><g fill="#fff"><ellipse cx="62.44" cy="47.7" rx="12.6" ry="14.4"/></g><g fill="#0B1020"><rect x="56.34" y="39.6" width="12.6" height="17.2" rx="6.3"/></g></g>';
/* كل علامات الوش بيضا زي Cue بالظبط (الحواجب والفم والسهم) — الحدقة بس هي الغامقة. */
const EYE_SVG = {
  /* 1) سادة — عينين، من غير حواجب، وبق مليان غامق جوّاه لمعة بيضا (زي Cue 1) */
  plain: {
    white: EYE_WHITES, pupils: EYE_PUPILS,
    accent: () => '<path d="M39.21 64.08 L56.01 64.08 C57.26 64.08 57.84 64.90 57.84 66.06 L57.84 67.05 C57.84 69.12 53.27 72.26 47.61 73.08 C41.96 72.26 37.39 69.12 37.39 67.05 L37.39 66.06 C37.39 64.90 37.97 64.08 39.21 64.08 Z" fill="#0B1020"/><ellipse cx="47.70" cy="70.03" rx="3.91" ry="2.56" fill="#fff"/>'
  },
  /* 2) مرتاح — حاجب شمال عالي أفقي، وحاجب يمين تخين نايم على العين اليمين، مفيش بق */
  relaxed: {
    white: EYE_WHITES, pupils: EYE_PUPILS,
    accent: () => brows('M24.6 26.2L40.9 25.8', 6.7) + brows('M52.8 34.2H71.0', 7.5)
  },
  /* 3) غمزة — العين اليمين شرطة، وبق مايل */
  wink: {
    white: EYE_L_WHITE, pupils: EYE_L_PUPIL,
    accent: () => WINK_ALT + brows('M51.1 46.47H73.1', 7.8, 'eye-dash') + brows('M45.2 67.7L58.6 63.2', 6.6, '')
  },
  /* 4) قلق — الحاجب الشمال واطي مايل للنص، واليمين عالي أفقي، مفيش بق */
  worried: {
    white: EYE_WHITES, pupils: EYE_PUPILS,
    accent: () => brows('M24.4 29.5L41.65 34.0', 6.9) + brows('M51.8 25.6L71.6 25.9', 6.3)
  },
  /* 5) نقط — عينين بس، من غير حواجب ولا بق */
  dot: {
    white: EYE_WHITES, pupils: EYE_PUPILS
  },
  /* 6) جاد — الحاجبين واطيين والطرف الداخلي نازل (V)، وبيلامسوا حد العين */
  serious: {
    white: EYE_WHITES, pupils: EYE_PUPILS,
    accent: () => brows('M24.3 29.8L41.5 34.0', 6.8) + brows('M53.4 34.1L70.5 29.8', 6.8)
  },
  /* 7) هادي — عينين من غير حواجب، وبق عريض مفلطح مليان */
  calm: {
    white: EYE_WHITES, pupils: EYE_PUPILS,
    accent: () => '<rect x="37.6" y="63.5" width="20.0" height="7.8" rx="3.9" fill="#0B1020"/>'
  },
  /* 8) غضب — شريط واحد تخين على العينين (unibrow) زي Cue 8 */
  angry: {
    white: EYE_WHITES, pupils: EYE_PUPILS,
    accent: () => '<path d="M16.19 33.99 L16.39 33.73 L16.60 33.46 L16.81 33.20 L17.02 32.93 L17.22 32.67 L17.43 32.40 L17.64 32.14 L17.85 31.87 L18.06 31.60 L18.26 31.34 L18.47 31.07 L18.68 30.81 L18.89 30.54 L19.10 30.28 L19.30 30.01 L19.51 29.74 L19.72 29.48 L19.93 29.21 L20.13 28.95 L20.34 28.68 L20.55 28.42 L20.76 28.15 L20.97 28.09 L21.17 28.16 L21.38 28.23 L21.59 28.30 L21.80 28.36 L22.00 28.43 L22.21 28.50 L22.42 28.57 L22.63 28.63 L22.84 28.70 L23.04 28.76 L23.25 28.83 L23.46 28.89 L23.67 28.95 L23.88 29.02 L24.08 29.08 L24.29 29.14 L24.50 29.20 L24.71 29.26 L24.91 29.32 L25.12 29.38 L25.33 29.44 L25.54 29.50 L25.75 29.56 L25.95 29.62 L26.16 29.67 L26.37 29.73 L26.58 29.78 L26.79 29.84 L26.99 29.89 L27.20 29.95 L27.41 30.00 L27.62 30.05 L27.82 30.11 L28.03 30.16 L28.24 30.21 L28.45 30.26 L28.66 30.31 L28.86 30.36 L29.07 30.41 L29.28 30.46 L29.49 30.51 L29.70 30.55 L29.90 30.60 L30.11 30.65 L30.32 30.69 L30.53 30.74 L30.73 30.78 L30.94 30.83 L31.15 30.87 L31.36 30.91 L31.57 30.96 L31.77 31.00 L31.98 31.04 L32.19 31.08 L32.40 31.12 L32.61 31.16 L32.81 31.20 L33.02 31.24 L33.23 31.28 L33.44 31.32 L33.64 31.35 L33.85 31.39 L34.06 31.43 L34.27 31.46 L34.48 31.50 L34.68 31.53 L34.89 31.56 L35.10 31.60 L35.31 31.63 L35.52 31.66 L35.72 31.69 L35.93 31.72 L36.14 31.76 L36.35 31.79 L36.55 31.81 L36.76 31.84 L36.97 31.87 L37.18 31.90 L37.39 31.93 L37.59 31.95 L37.80 31.98 L38.01 32.01 L38.22 32.03 L38.43 32.05 L38.63 32.08 L38.84 32.10 L39.05 32.12 L39.26 32.15 L39.46 32.17 L39.67 32.19 L39.88 32.21 L40.09 32.23 L40.30 32.25 L40.50 32.27 L40.71 32.29 L40.92 32.31 L41.13 32.32 L41.34 32.34 L41.54 32.36 L41.75 32.37 L41.96 32.39 L42.17 32.40 L42.37 32.42 L42.58 32.43 L42.79 32.44 L43.00 32.45 L43.21 32.47 L43.41 32.48 L43.62 32.49 L43.83 32.50 L44.04 32.51 L44.24 32.52 L44.45 32.53 L44.66 32.53 L44.87 32.54 L45.08 32.55 L45.28 32.56 L45.49 32.56 L45.70 32.57 L45.91 32.57 L46.12 32.58 L46.32 32.58 L46.53 32.58 L46.74 32.59 L46.95 32.59 L47.15 32.59 L47.36 32.59 L47.57 32.59 L47.78 32.59 L47.99 32.59 L48.19 32.59 L48.40 32.59 L48.61 32.58 L48.82 32.58 L49.03 32.58 L49.23 32.57 L49.44 32.57 L49.65 32.56 L49.86 32.56 L50.06 32.55 L50.27 32.55 L50.48 32.54 L50.69 32.53 L50.90 32.52 L51.10 32.51 L51.31 32.50 L51.52 32.49 L51.73 32.48 L51.94 32.47 L52.14 32.46 L52.35 32.45 L52.56 32.43 L52.77 32.42 L52.97 32.41 L53.18 32.39 L53.39 32.38 L53.60 32.36 L53.81 32.35 L54.01 32.33 L54.22 32.31 L54.43 32.30 L54.64 32.28 L54.85 32.26 L55.05 32.24 L55.26 32.22 L55.47 32.20 L55.68 32.18 L55.88 32.16 L56.09 32.13 L56.30 32.11 L56.51 32.09 L56.72 32.06 L56.92 32.04 L57.13 32.02 L57.34 31.99 L57.55 31.96 L57.76 31.94 L57.96 31.91 L58.17 31.88 L58.38 31.85 L58.59 31.83 L58.79 31.80 L59.00 31.77 L59.21 31.74 L59.42 31.71 L59.63 31.67 L59.83 31.64 L60.04 31.61 L60.25 31.58 L60.46 31.54 L60.67 31.51 L60.87 31.47 L61.08 31.44 L61.29 31.40 L61.50 31.37 L61.70 31.33 L61.91 31.29 L62.12 31.26 L62.33 31.22 L62.54 31.18 L62.74 31.14 L62.95 31.10 L63.16 31.06 L63.37 31.02 L63.57 30.97 L63.78 30.93 L63.99 30.89 L64.20 30.85 L64.41 30.80 L64.61 30.76 L64.82 30.71 L65.03 30.67 L65.24 30.62 L65.45 30.57 L65.65 30.53 L65.86 30.48 L66.07 30.43 L66.28 30.38 L66.48 30.33 L66.69 30.28 L66.90 30.23 L67.11 30.18 L67.32 30.13 L67.52 30.08 L67.73 30.02 L67.94 29.97 L68.15 29.92 L68.36 29.86 L68.56 29.81 L68.77 29.75 L68.98 29.69 L69.19 29.64 L69.39 29.58 L69.60 29.52 L69.81 29.46 L70.02 29.41 L70.23 29.35 L70.43 29.29 L70.64 29.23 L70.85 29.17 L71.06 29.10 L71.27 29.04 L71.47 28.98 L71.68 28.92 L71.89 28.85 L72.10 28.79 L72.30 28.72 L72.51 28.66 L72.72 28.59 L72.93 28.53 L73.14 28.46 L73.34 28.45 L73.55 28.47 L73.76 28.49 L73.97 28.51 L74.18 28.54 L74.38 28.56 L74.59 28.58 L74.80 28.61 L75.01 28.63 L75.21 28.65 L75.42 28.67 L75.63 28.70 L76.67 28.89 L77.48 29.42 L78.02 30.23 L78.21 31.18 L78.02 32.13 L77.48 32.93 L76.67 33.47 L75.63 33.66 L75.42 34.07 L75.21 34.48 L75.01 34.88 L74.80 35.29 L74.59 35.70 L74.38 36.10 L74.18 36.51 L73.97 36.92 L73.76 37.33 L73.55 37.73 L73.34 38.14 L73.14 38.40 L72.93 38.44 L72.72 38.49 L72.51 38.53 L72.30 38.57 L72.10 38.61 L71.89 38.65 L71.68 38.69 L71.47 38.73 L71.27 38.77 L71.06 38.81 L70.85 38.85 L70.64 38.89 L70.43 38.93 L70.23 38.96 L70.02 39.00 L69.81 39.04 L69.60 39.08 L69.39 39.11 L69.19 39.15 L68.98 39.18 L68.77 39.22 L68.56 39.26 L68.36 39.29 L68.15 39.32 L67.94 39.36 L67.73 39.39 L67.52 39.43 L67.32 39.46 L67.11 39.49 L66.90 39.52 L66.69 39.56 L66.48 39.59 L66.28 39.62 L66.07 39.65 L65.86 39.68 L65.65 39.71 L65.45 39.74 L65.24 39.77 L65.03 39.80 L64.82 39.83 L64.61 39.86 L64.41 39.89 L64.20 39.91 L63.99 39.94 L63.78 39.97 L63.57 40.00 L63.37 40.02 L63.16 40.05 L62.95 40.07 L62.74 40.10 L62.54 40.12 L62.33 40.15 L62.12 40.17 L61.91 40.20 L61.70 40.22 L61.50 40.24 L61.29 40.27 L61.08 40.29 L60.87 40.31 L60.67 40.33 L60.46 40.36 L60.25 40.38 L60.04 40.40 L59.83 40.42 L59.63 40.44 L59.42 40.46 L59.21 40.48 L59.00 40.50 L58.79 40.52 L58.59 40.54 L58.38 40.55 L58.17 40.57 L57.96 40.59 L57.76 40.61 L57.55 40.62 L57.34 40.64 L57.13 40.66 L56.92 40.67 L56.72 40.69 L56.51 40.70 L56.30 40.72 L56.09 40.73 L55.88 40.74 L55.68 40.76 L55.47 40.77 L55.26 40.78 L55.05 40.80 L54.85 40.81 L54.64 40.82 L54.43 40.83 L54.22 40.84 L54.01 40.85 L53.81 40.87 L53.60 40.88 L53.39 40.89 L53.18 40.89 L52.97 40.90 L52.77 40.91 L52.56 40.92 L52.35 40.93 L52.14 40.94 L51.94 40.94 L51.73 40.95 L51.52 40.96 L51.31 40.96 L51.10 40.97 L50.90 40.98 L50.69 40.98 L50.48 40.99 L50.27 40.99 L50.06 41.00 L49.86 41.00 L49.65 41.00 L49.44 41.01 L49.23 41.01 L49.03 41.01 L48.82 41.01 L48.61 41.02 L48.40 41.02 L48.19 41.02 L47.99 41.02 L47.78 41.02 L47.57 41.02 L47.36 41.02 L47.15 41.02 L46.95 41.02 L46.74 41.02 L46.53 41.01 L46.32 41.01 L46.12 41.01 L45.91 41.01 L45.70 41.00 L45.49 41.00 L45.28 41.00 L45.08 40.99 L44.87 40.99 L44.66 40.98 L44.45 40.98 L44.24 40.97 L44.04 40.97 L43.83 40.96 L43.62 40.96 L43.41 40.95 L43.21 40.94 L43.00 40.93 L42.79 40.93 L42.58 40.92 L42.37 40.91 L42.17 40.90 L41.96 40.89 L41.75 40.88 L41.54 40.87 L41.34 40.86 L41.13 40.85 L40.92 40.84 L40.71 40.83 L40.50 40.82 L40.30 40.80 L40.09 40.79 L39.88 40.78 L39.67 40.77 L39.46 40.75 L39.26 40.74 L39.05 40.72 L38.84 40.71 L38.63 40.70 L38.43 40.68 L38.22 40.66 L38.01 40.65 L37.80 40.63 L37.59 40.62 L37.39 40.60 L37.18 40.58 L36.97 40.56 L36.76 40.55 L36.55 40.53 L36.35 40.51 L36.14 40.49 L35.93 40.47 L35.72 40.45 L35.52 40.43 L35.31 40.41 L35.10 40.39 L34.89 40.37 L34.68 40.35 L34.48 40.33 L34.27 40.30 L34.06 40.28 L33.85 40.26 L33.64 40.24 L33.44 40.21 L33.23 40.19 L33.02 40.16 L32.81 40.14 L32.61 40.11 L32.40 40.09 L32.19 40.06 L31.98 40.04 L31.77 40.01 L31.57 39.98 L31.36 39.96 L31.15 39.93 L30.94 39.90 L30.73 39.87 L30.53 39.85 L30.32 39.82 L30.11 39.79 L29.90 39.76 L29.70 39.73 L29.49 39.70 L29.28 39.67 L29.07 39.64 L28.86 39.61 L28.66 39.58 L28.45 39.54 L28.24 39.51 L28.03 39.48 L27.82 39.45 L27.62 39.41 L27.41 39.38 L27.20 39.35 L26.99 39.31 L26.79 39.28 L26.58 39.24 L26.37 39.21 L26.16 39.17 L25.95 39.13 L25.75 39.10 L25.54 39.06 L25.33 39.02 L25.12 38.99 L24.91 38.95 L24.71 38.91 L24.50 38.87 L24.29 38.83 L24.08 38.80 L23.88 38.76 L23.67 38.72 L23.46 38.68 L23.25 38.64 L23.04 38.59 L22.84 38.55 L22.63 38.51 L22.42 38.47 L22.21 38.43 L22.00 38.38 L21.80 38.34 L21.59 38.30 L21.38 38.25 L21.17 38.21 L20.97 38.17 L20.76 38.07 L20.55 37.88 L20.34 37.70 L20.13 37.51 L19.93 37.33 L19.72 37.14 L19.51 36.96 L19.30 36.77 L19.10 36.59 L18.89 36.40 L18.68 36.22 L18.47 36.03 L18.26 35.85 L18.06 35.66 L17.85 35.48 L17.64 35.29 L17.43 35.11 L17.22 34.92 L17.02 34.74 L16.81 34.55 L16.60 34.36 L16.39 34.18 L16.19 33.99 L16.19 33.99 L16.19 33.99 L16.19 33.99 L16.19 33.99 L16.19 33.99 L16.19 33.99 L16.19 33.99 Z" fill="#0B1020"/>'
  },
  /* 9) مرح — العين اليمين سهم < ، من غير حواجب ولا بق */
  squint: {
    white: EYE_L_WHITE, pupils: EYE_L_PUPIL,
    accent: () => '<path class="eye-arrow" d="M52.6 46.9L68.4 37.2M52.6 46.9L68.4 56.6" fill="none" stroke="#0B1020" stroke-width="6" stroke-linecap="round" stroke-linejoin="miter"/>'
  },
  /* 10) ودود — عينين من غير حواجب، وابتسامة مفتوحة */
  friendly: {
    white: EYE_WHITES, pupils: EYE_PUPILS,
    accent: () => '<path d="M41.1 65.4Q48.1 76.8 55.1 65.4" fill="none" stroke="#0B1020" stroke-width="6.6" stroke-linecap="round"/>'
  },
  /* حالتين قديمين لسه بيترسموا للوكلاء القدامى (مش في قايمة الاختيار) */
  sleepy: {
    white: '<path d="M22.6 46.6h21.1M52 46.6h21.1" fill="none" stroke="#fff" stroke-width="6.2" stroke-linecap="round"/>', pupils: '',
    accent: () => brows('M20.0 32.0L42.0 36.0', 6.6) + brows('M49.0 32.0L71.0 32.0', 6.6) +
      '<g class="zzz" fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round">' +
      '<path class="z1" d="M28.8 18.6h8.6l-8.6 8.6h8.6"/><path class="z2" d="M42 11.4h6.4l-6.4 6.4h6.4"/></g>' +
      '<g class="zzz-b"><circle cx="63" cy="66.5" r="5.4" fill="none" stroke="#fff" stroke-width="2.6"/></g>'
  },
  glasses: {
    white: EYE_WHITES, pupils: EYE_PUPILS,
    accent: () => brows('M24.6 26.2L40.9 25.8', 6.7) + brows('M52.8 34.2H71.0', 7.5) +
      '<g fill="none" stroke="#0B1020" stroke-width="3"><ellipse cx="33.24" cy="46.55" rx="14.3" ry="16.1"/><ellipse cx="62.22" cy="46.55" rx="14.3" ry="16.1"/><path d="M19.2 40.5 13.8 37.2M76.4 40.5 81.8 37.2" stroke-linecap="round"/></g>'
  }
};
/* مركز العين في كل تعبير — الرمشة بتقفل حواليه */
const EYE_CY = {};
const LEGACY_EYES = { big: 'relaxed', line: 'sleepy', normal: 'relaxed', smile: 'friendly' };
let EYE_SEQ = 0;
/* العين متقسّمة جروبين عشان الحركة: .eye-ball (البياض + الحدقة) بيتقفل في الرمشة،
   و.eye-pupil (الحدقة لوحدها) بيتحرك جوّه البياض ومقصوص على حدوده.
   الحواجب/النظارة/الفم برّه الجروبين فمش بيتمطّوا مع الرمشة. الرسم نفسه زي ما هو بالظبط. */
function eyeMarkup(name, faceCol) {
  const eyes = EYE_SVG[name] || EYE_SVG.relaxed;
  const cid = 'eyec' + (++EYE_SEQ);
  return (eyes.pupils ? `<clipPath id="${cid}">${eyes.white}</clipPath>` : '') +
    `<g transform="matrix(.9922 0 0 .9922 .71 .26)"><g class="eye-face"><g class="idle"><g class="eye-ball"><g fill="#fff">${eyes.white}</g>` +
    (eyes.pupils ? `<g class="eye-pupil" fill="#0B1020" clip-path="url(#${cid})">${eyes.pupils}</g>` : '') +
    `</g>` + (eyes.accent ? `<g class="acc acc-${name}">${eyes.accent(esc(faceCol))}</g>` : '') + `</g></g></g>`;
}
function eyeThumb(name) {
  const tid = 'thc' + (++EYE_SEQ);
  return `<svg class="eye-thumb" viewBox="17 17 66 55" width="34" height="28" aria-hidden="true" focusable="false"><clipPath id="${tid}"><circle cx="50" cy="50" r="46"/></clipPath><rect x="0" y="0" width="100" height="100" rx="50" fill="#2563EB"/><g clip-path="url(#${tid})">${eyeMarkup(name, '#2563EB')}</g></svg>`;
}
/* ---------- حركة العيون: رمشة + الحدقة بتلف + بصة على الجنب ----------
   مفيش مكتبة ولا صور متحركة: transform على الـSVG بس.
   مؤقّت واحد للصفحة كلها (مش مؤقت لكل أفاتار) عشان ماياكلش بطارية لو فيه كروت كتير،
   وكل نسخة ليها توقيت عشوائي لوحدها فمش بيرمشوا مع بعض.
   احترام prefers-reduced-motion: لو المستخدم طالب تقليل الحركة، كل حاجة تقف. */
const EYE_RIG = (function () {
  const rig = new WeakMap();
  const rnd = (a, b) => a + Math.random() * (b - a);
  let timer = 0, lastAct = Date.now(), mq = null;
  const REDUCED = () => { try { return !!(mq && mq.matches); } catch (e) { return false; } };
  ['pointerdown', 'keydown', 'input', 'touchstart', 'scroll'].forEach(t =>
    document.addEventListener(t, () => { lastAct = Date.now(); }, { passive: true, capture: true }));
  function speaking() {
    try { if (window.speechSynthesis && (speechSynthesis.speaking || speechSynthesis.pending)) return true; } catch (e) {}
    try { if (typeof CL !== 'undefined' && CL && CL.state && CL.state !== 'idle') return true; } catch (e) {}
    return false;
  }
  const idle = () => !speaking() && (Date.now() - lastAct > 4500);
  function plan(st, now) {
    st.blinkAt = now + rnd(3000, 6000);   // رمشة كل ٣–٦ ثواني بالعشوائي
    st.gazeAt = now + rnd(1400, 3600);
    st.glanceAt = now + rnd(6000, 11000);
  }
  function blink(el) {
    const shut = el.dataset.eyes === 'dot' ? 0.3 : 0.06;   // النقط عينه صغيرة: قفلة أخف
    const ms = Math.round(rnd(120, 180));
    el.querySelectorAll('.eye-ball').forEach(g => {
      try {
        g.animate([{ transform: 'scaleY(1)' }, { transform: 'scaleY(' + shut + ')', offset: .42 },
          { transform: 'scaleY(' + shut + ')', offset: .56 }, { transform: 'scaleY(1)' }],
          { duration: ms, easing: 'cubic-bezier(.45,0,.35,1)' });
      } catch (e) {}
    });
  }
  /* حركة خاصة لكل تعبير */
  function turn(el, side) {
    el.classList.toggle('turn-r', side > 0);
    el.classList.toggle('turn-l', side < 0);
  }
  function openWink(el) {
    el.classList.add('wink-open');
    setTimeout(() => el.classList.remove('wink-open'), 900);
  }
  function liftBrows(el, eyes) {
    const c = eyes === 'angry' ? 'brow-dn' : 'brow-up';
    el.classList.add(c);
    setTimeout(() => el.classList.remove(c), 560);
  }
  function gaze(el, dx, dy, ms) {
    el.style.setProperty('--gx', dx.toFixed(2) + 'px');
    el.style.setProperty('--gy', dy.toFixed(2) + 'px');
    el.style.setProperty('--gd', Math.round(ms) + 'ms');
  }
  function tick() {
    timer = 0;
    if (REDUCED()) return;
    const now = Date.now();
    let next = Infinity;
    const all = document.querySelectorAll('.av-svg[data-eyes]');
    if (!all.length) { timer = setTimeout(tick, 2500); return; }   // مفيش أفاتار في الشاشة: نرجع نشوف بعدين
    all.forEach(el => {
      const eyes = el.dataset.eyes;
      let st = rig.get(el);
      if (!st) { st = {}; plan(st, now); rig.set(el, st); }
      if (eyes === 'sleepy') { st.hold = false; next = Math.min(next, now + 3000); return; }   // النايم عينه مقفولة أصلاً
      if (now >= st.blinkAt) { blink(el); st.blinkAt = now + rnd(3000, 6000); }
      if (eyes === 'wink') {                                 // الغمزة: العين المقفولة بتفتح وتقفل تاني
        if (!st.winkAt) st.winkAt = now + rnd(2000, 4200);
        if (now >= st.winkAt) { openWink(el); st.winkAt = now + rnd(3200, 6800); }
        next = Math.min(next, st.winkAt);
      }
      if (el.querySelector('.eye-brow')) {                    // الحواجب بتتحرك
        if (!st.browAt) st.browAt = now + rnd(3200, 6500);
        if (now >= st.browAt) { liftBrows(el, eyes); st.browAt = now + rnd(4200, 9000); }
        next = Math.min(next, st.browAt);
      }
      const w = eyes === 'dot' ? 1.4 : 3.2;
      if (!st.hold && now >= st.gazeAt) {
        const dx = Math.random() < .34 ? rnd(-.7, .7) : rnd(-w, w);
        const dy = eyes === 'dot' ? rnd(-.5, .5) : rnd(-1.2, 1.2);
        gaze(el, dx, dy, rnd(380, 700));
        st.gazeAt = now + rnd(1500, 4200);
      }
      if (!st.hold && now >= st.glanceAt && idle()) {         // مفيش كلام ولا نشاط: يبص الناحية التانية
        const side = Math.random() < .5 ? -1 : 1;
        gaze(el, side * (eyes === 'dot' ? 2 : 4.6), rnd(-.6, .6), rnd(600, 800));
        turn(el, side);
        st.hold = true; st.until = now + rnd(1200, 2200);
        st.glanceAt = now + rnd(6500, 12000);
      }
      if (st.hold && now >= st.until) { st.hold = false; turn(el, 0); gaze(el, rnd(-.6, .6), rnd(-.5, .5), rnd(500, 750)); }
      next = Math.min(next, st.blinkAt, st.hold ? st.until : st.gazeAt, st.hold ? Infinity : st.glanceAt);
    });
    if (next < Infinity) timer = setTimeout(tick, Math.max(16, Math.min(next, now + 1500) - Date.now()));
  }
  function kick() {
    if (!mq) {
      try {
        mq = window.matchMedia('(prefers-reduced-motion: reduce)');
        mq.addEventListener('change', kick);
      } catch (e) { mq = null; }
    }
    if (REDUCED()) { if (timer) { clearTimeout(timer); timer = 0; } return; }
    if (!timer) timer = setTimeout(tick, 80);
  }
  return { kick: kick, reduced: REDUCED };
})();

function shapeThumb(sh) {
  return `<svg viewBox="0 0 100 100" width="22" height="22" aria-hidden="true" focusable="false"><g fill="currentColor">${SHAPE_SVG[sh] || SHAPE_SVG.circle}</g></svg>`;
}
function shapeOf(a) { return (a && SHAPE_SVG[a.shape]) ? a.shape : ''; }
function eyesOf(a) {
  const key = a && a.eyes;
  return EYE_SVG[key] ? key : (LEGACY_EYES[key] || '');
}
/* الأفاتار المركّب: لون وشكل الوكيل، عينان بيضاوان بحدقتين داكنتين. الإيموجي بديل للوكلاء القدامى. */
let AV_SEQ = 0;
function svgAvatar(a, size) {
  const n = size || 40;
  const sh = SHAPE_SVG[shapeOf(a)] || SHAPE_SVG.circle;
  const eyeStyle = eyesOf(a) || 'relaxed';
  const col = colorOf(a);
  const clip = 'avclip' + (++AV_SEQ);
  return `<span class="av av-svg" data-eyes="${eyeStyle}" style="width:${n}px;height:${n}px;--eo:${(EYE_CY[eyeStyle] || 46.55)}px;background:transparent;box-shadow:none" title="${esc((a && a.name) || '')}">` +
    `<svg viewBox="0 0 100 100" width="${n}" height="${n}" aria-hidden="true" focusable="false">` +
    `<clipPath id="${clip}">${sh}</clipPath>` +
    `<g fill="${esc(col)}">${sh}</g>` +
    `<g clip-path="url(#${clip})">${eyeMarkup(eyeStyle, col)}</g></svg></span>`;
}


function colorOf(a) {
  if (a && a.col) return a.col;
  const s = String((a && (a.id || a.name)) || '');
  let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 9973;
  return COLS[h % COLS.length];
}
function avHTML(a, size) {
  const n = size || 40;
  if (a && (shapeOf(a) || eyesOf(a))) return svgAvatar(a, n);
  const face = (a && a.av) ? a.av : ((a && a.name ? String(a.name).trim().charAt(0) : '؟') || '؟');
  return `<span class="av" style="width:${n}px;height:${n}px;font-size:${Math.round(n * 0.5)}px;background:${esc(colorOf(a))}">${esc(face)}</span>`;
}

/* ---------- أصوات الجهاز ---------- */
/* ElevenLabs مقفول (قرار مروان ٢١ ديسمبر ٢٠٢٦): مش بيظهر في قايمة أصوات الوكلاء ومش بيتستخدم في المكالمة. */
const EL_OFF = true;
let ttsSeq = 0, ttsId = '';
let _voices = [];

function loadVoices() {
  try { _voices = speechSynthesis.getVoices() || []; } catch (e) { _voices = []; }
  return _voices;
}
/* المتصفح بيدعم النطق أصلًا؟ (بعض الـWebView مش فيه speechSynthesis خالص) */
function ssOK() { return ('speechSynthesis' in window); }
/* بعض المتصفحات — خصوصًا WebView على أندرويد — مبتعبّيش قايمة الأصوات غير بعد محاولة نطق.
   بنعمل نطق صامت (volume = 0) مرة كل ١٥ ثانية كحد أقصى عشان القايمة تتعبّى من غير أي صوت مسموع. */
let _primedAt = 0;
function primeVoices() {
  if (!ssOK() || loadVoices().length) return;
  if (Date.now() - _primedAt < 15000) return;
  _primedAt = Date.now();
  try {
    const u = new SpeechSynthesisUtterance(' ');
    u.volume = 0; u.rate = 1; u.pitch = 1;
    u.onend = u.onerror = () => { loadVoices(); paintVoiceList(); };
    speechSynthesis.speak(u);
  } catch (e) {}
}
function voiceByURI(uri) { return loadVoices().find(v => v.voiceURI === uri || v.name === uri) || null; }
function arFirst(list) {
  return list.slice().sort((a, b) => {
    const x = /^ar/i.test(a.lang) ? 0 : 1, y = /^ar/i.test(b.lang) ? 0 : 1;
    return x - y || String(a.name).localeCompare(String(b.name));
  });
}
function voiceLabel(a) {
  if (!a || !a.voice) return 'صوت تلقائي';
  if (String(a.voice).indexOf('gm:') === 0) return gmAgentVoiceName(String(a.voice).slice(3));
  if (String(a.voice).indexOf('hf:') === 0) {
    const pv = piperVoices().find(x => 'hf:' + x.id === String(a.voice));
    return pv ? pv.name + ' — مصري' : 'صوت piper';
  }
  const v = voiceByURI(a.voice);
  return v ? v.name : 'الصوت مش موجود — تلقائي';
}
/* ---------- قايمة الأصوات: صفوف زي Cue (اسم لاتيني + سطر جنس · لغة) ---------- */
function vG(g) {
  const x = String(g || '').trim().toLowerCase();
  if (x === 'male' || x === 'm' || x === 'راجل' || x === 'ذكر') return 'راجل';
  if (x === 'female' || x === 'f' || x === 'بنت' || x === 'أنثى' || x === 'ست') return 'ست';
  return '';   // محايد أو مش معروف
}
/* أصوات piper المصرية المجانية (نفس اللي في المكالمات) — بتظهر في قايمة أصوات الوكيل كمان */
function piperVoices() {
  if (typeof CALL_HF_DEFAULT === 'undefined' || !CALL_HF_DEFAULT || !CALL_HF_DEFAULT.voices) return [];
  return CALL_HF_DEFAULT.voices.map(v => ({ id: String(v.id || ''), name: String(v.name || ''), gender: String(v.gender || ''), meta: String(v.meta || '') })).filter(v => v.id);
}
/* الجنس لازم يبان في كل صف: لو مصدره مش بيقول، بنقول ده صريح بدل ما نسيبها فاضية */
const VG_UNK = 'جنس غير محدد';

function vLang(tag) {
  const t = String(tag || '').toLowerCase().replace('_', '-');
  const M = {
    'ar-eg': 'العربية (مصر)', 'ar-sa': 'العربية (السعودية)', 'ar-ae': 'العربية (الإمارات)',
    'ar-ma': 'العربية (المغرب)', 'ar-dz': 'العربية (الجزائر)', 'ar-tn': 'العربية (تونس)',
    'ar-iq': 'العربية (العراق)', 'ar-jo': 'العربية (الأردن)', 'ar-kw': 'العربية (الكويت)',
    'ar-qa': 'العربية (قطر)', 'ar-bh': 'العربية (البحرين)', 'ar-om': 'العربية (عمان)',
    'ar-lb': 'العربية (لبنان)', 'ar-sy': 'العربية (سوريا)', 'ar-ye': 'العربية (اليمن)',
    'ar-ly': 'العربية (ليبيا)', 'ar-sd': 'العربية (السودان)', 'ar': 'العربية',
    'en-us': 'الإنجليزية (أمريكا الشمالية)', 'en-gb': 'الإنجليزية (المملكة المتحدة)',
    'en-au': 'الإنجليزية (أستراليا)', 'en-in': 'الإنجليزية (الهند)', 'en': 'الإنجليزية',
    'fr-fr': 'الفرنسية (فرنسا)', 'de-de': 'الألمانية (ألمانيا)', 'es-es': 'الإسبانية (إسبانيا)',
    'es-us': 'الإسبانية (أمريكا الشمالية)', 'it-it': 'الإيطالية (إيطاليا)', 'pt-br': 'البرتغالية (البرازيل)',
    'nl-nl': 'الهولندية (هولندا)', 'pl-pl': 'البولندية (بولندا)', 'ru-ru': 'الروسية (روسيا)',
    'hi-in': 'الهندية (الهند)', 'id-id': 'الإندونيسية (إندونيسيا)', 'ko-kr': 'الكورية (كوريا)',
    'ja-jp': 'اليابانية (اليابان)', 'zh-cn': 'الصينية (الصين)', 'zh-tw': 'الصينية (تايوان)',
    'zh-hk': 'الصينية (هونج كونج)', 'tr-tr': 'التركية (تركيا)'
  };
  if (M[t]) return M[t];
  const base = t.split('-')[0];
  return M[base] || String(tag || '');
}

function vMeta(gender, lang) {
  /* vG بترجّم male/female؛ أي نص تاني (زي «جنس غير محدد») بيمشي زي ما هو */
  const g = vG(gender) || String(gender || '').trim();
  return [g, lang].filter(Boolean).join(' · ');
}

let vFilter = 'all';   // all | free | paid   (free = بيشتغل من غير رصيد · paid = Gemini برصيد بيتجدد)

/* عدد الأصوات في كل تصنيف — بيتكتب على التبويبات نفسها عشان مفيش تبويب يبان فاضي من غير سبب */
function vCounts() {
  const list = loadVoices();
  const hasGm = srvLinked();
  const lib = (typeof gmAgentVoices === 'function' ? (gmAgentVoices() || []) : []);
  const pre = (typeof GM_VOICES !== 'undefined' ? GM_VOICES : []);
  const elOn = (typeof eReady === 'function' && typeof eVoiceList === 'function') ? eReady() : false;
  const el = (EL_OFF || !elOn) ? [] : (eVoiceList() || []);
  return { free: list.length + 1 + piperVoices().length, paid: el.length + (lib.length || pre.length) };   /* Gemini بتتحسب حتى قبل الربط — بتتعرض مقفولة */
}

function voiceRows(sel) {
  const list = arFirst(loadVoices());
  const ar = list.filter(v => /^ar/i.test(v.lang)), other = list.filter(v => !/^ar/i.test(v.lang));
  const hasGmKey = srvLinked();
  const libVoices = (typeof gmAgentVoices === 'function' ? (gmAgentVoices() || []) : []);
  const pre = (typeof GM_VOICES !== 'undefined' ? GM_VOICES : []);
  const preG = (typeof gmPreGender === 'function' ? gmPreGender() : {});
  const elOn = (typeof eReady === 'function' && typeof eVoiceList === 'function') ? eReady() : false;
  const elVoices = (EL_OFF || !elOn) ? [] : (eVoiceList() || []);
  const devG = n => (/\bfemale\b/i.test(n) ? 'أنثى' : (/\bmale\b/i.test(n) ? 'ذكر' : ''));
  /* kind: 'free' = مجاني بالكامل · 'paid' = محتاج رصيد */
  const badge = k => k === 'paid' ? '<span class="vbadge paid">بالرصيد</span>' : '<span class="vbadge free">مجاني</span>';
  const row = (value, name, meta, on, kind, off) => (off
    ? `<div class="vrow off" aria-disabled="true">`
    : `<button type="button" class="vrow${on ? ' on' : ''}" data-act="pickVoice" data-v="${esc(value)}">`) +
    `<span class="vtxt"><span class="vline"><span class="vname">${esc(name)}</span>${kind ? badge(kind) : ''}</span>${meta ? `<span class="vmeta">${esc(meta)}</span>` : ''}</span>` +
    `<span class="vchk" aria-hidden="true">✓</span>${off ? '</div>' : '</button>'}`;
  const head = t => `<div class="vgroup">${esc(t)}</div>`;
  const sub = t => `<div class="vsub">${esc(t)}</div>`;
  const f = (vFilter === 'free') ? 'free' : ((vFilter === 'paid' || vFilter === 'gm' || vFilter === 'dev') ? 'paid' : 'all');

  const gmCount = (libVoices.length || pre.length);   /* بتتعرض دايماً، بس مقفولة لحد ما يربط جوجل */
  const nFree = ar.length + other.length + 1;   /* +1 = صوت جهازك التلقائي */
  const nPaid = elVoices.length + gmCount;
  const sum = '';   /* الأرقام بقت على التبويبات نفسها — مش محتاجين سطر تاني */
  const auto = row('', 'صوت جهازك', 'تلقائي — مجاني وشغال دايماً', !sel, 'free');

  const devMeta = v => vMeta(vG(devG(v.name)) || VG_UNK, vLang(v.lang));
  const devRows = ar.map(v => row(v.voiceURI, v.name, devMeta(v), v.voiceURI === sel, 'free')).join('') +
    other.map(v => row(v.voiceURI, v.name, devMeta(v), v.voiceURI === sel, 'free')).join('');
  const pv = piperVoices();
  const piperRows = pv.map(v => row('hf:' + v.id, v.name + ' — مصري', vMeta(vG(v.gender) || VG_UNK, 'مصري · piper'), ('hf:' + v.id) === sel, 'free')).join('');
  const piperNote = '<div class="vsub">أصوات piper المصرية — مجانية، بس بتحتاج نت وبتاخد ثانية أو اتنين قبل ما تسمع.</div>';
  const noDevMsg = ssOK()
    ? '<div class="vgroup">المتصفح ده مش بيوري أصوات الجهاز. اختار «صوت جهازك» التلقائي — بيشتغل عادي، ودوس «جرّب الصوت» تسمعه.</div>'
    : '<div class="vgroup">المتصفح ده مش بيدعم صوت الجهاز خالص. افتح MONO من Chrome أو Safari.</div>';
  const preGenderOf = id => vG(preG[id]) || (typeof GM_F !== 'undefined' && GM_F.indexOf(id) !== -1 ? 'ست' : '') ||
    (typeof GM_M !== 'undefined' && GM_M.indexOf(id) !== -1 ? 'راجل' : '') || VG_UNK;
  const gmRows = libVoices.length
    ? libVoices.map(v => row('gm:' + v.id, v.name, vMeta(vG(v.gender) || VG_UNK, vLang(v.lang || 'ar-EG')), ('gm:' + v.id) === sel, 'paid', !hasGmKey)).join('')
    : pre.map(v => row('gm:' + v[0], v[0], vMeta(preGenderOf(v[0]), 'متعدد اللغات'), ('gm:' + v[0]) === sel, 'paid', !hasGmKey)).join('');

  /* تبويب المجاني: صوت جهازك التلقائي + أصوات المتصفح */
  if (f === 'free') {
    return sum + auto + (devRows ? head('أصوات المتصفح — مجانية بالكامل، مش بتاخد رصيد') + devRows : noDevMsg) +
      (piperRows ? head('أصوات مصرية مجانية (piper)') + piperNote + piperRows : '');
  }

  /* تبويب بالرصيد: Gemini (رصيد بيتجدد) + أصوات الشغل */
  if (f === 'paid') {
    let body = sub('الأصوات دي بتستهلك رصيد بيتجدد — مش مجانية.');
    if (!hasGmKey) body += '<div class="vgroup">دول ' + (libVoices.length || pre.length) + ' صوت Gemini — كلهم بالرصيد. بيتفعّلوا بعد ما تربط حساب جوجل من الإعدادات.</div>';
    body += gmRows ? head('Gemini — بالرصيد') + gmRows : '<div class="vgroup">Gemini لسه بيحمّل الأصوات… اقفل النافذة وافتحها تاني.</div>';
    if (elVoices.length) {
      body += head('أصوات الشغل — رصيد بيتجدد') + elVoices.map(v => {
        const bits = String(v.name || '').split(' — ');
        return row('el:' + v.id, bits[0], bits.slice(1).join(' — '), ('el:' + v.id) === sel, 'paid');
      }).join('');
    }
    return sum + body;
  }

  /* تبويب الكل: مجاني وبالرصيد مع بعض */
  let agents = '';
  if (gmRows) agents += sub(hasGmKey ? 'Gemini — بالرصيد (بيتجدد)' : 'Gemini — بالرصيد (بيتفعّل بعد ربط جوجل)') + gmRows;
  if (piperRows) agents += sub('piper — مصري ومجاني (بيحتاج نت)') + piperRows;
  if (devRows) agents += sub('من المتصفح — مجاني وشغال دايماً') + devRows;
  if (agents) agents = head('أصوات الوكلاء') + agents;
  let work = '';
  if (elVoices.length) {
    work = head('أصوات الشغل — بالرصيد');
    work += elVoices.map(v => {
      const bits = String(v.name || '').split(' — ');
      return row('el:' + v.id, bits[0], bits.slice(1).join(' — '), ('el:' + v.id) === sel, 'paid');
    }).join('');
  }
  const hint = (!list.length && !elVoices.length && !hasGmKey) ? noDevMsg : '';
  return hint + sum + auto + work + agents;
}
function paintVoiceList() {
  const box = $('#fVoiceList'), inp = $('#fVoice');
  if (box && inp) box.innerHTML = voiceRows(inp.value || '');
  const note = $('#fVoiceNote'); if (note) note.textContent = voiceNote();
  /* الأرقام على التبويبات لازم تتحدّث مع القايمة (ممكن الأصوات توصل متأخرة) */
  const vc = vCounts();
  document.querySelectorAll('#fVSrc .chip').forEach(b => {
    const n = b.querySelector('.vnum'); if (!n) return;
    n.textContent = b.dataset.v === 'free' ? vc.free : (b.dataset.v === 'paid' ? vc.paid : (vc.free + vc.paid));
  });
}

function voiceOptions(sel) {
  const list = arFirst(loadVoices());
  const ar = list.filter(v => /^ar/i.test(v.lang)), other = list.filter(v => !/^ar/i.test(v.lang));
  /* أصوات الجهاز مفيش فيها بيانات جنس — بناخد بس اللي اسمه بيقولها صريح */
  const devG = n => (/\bfemale\b/i.test(n) ? 'بنت' : (/\bmale\b/i.test(n) ? 'راجل' : ''));
  const opt = v => `<option value="${esc(v.voiceURI)}" ${v.voiceURI === sel ? 'selected' : ''}>${esc(v.name)} — ${esc(v.lang)}${devG(v.name) ? ' — ' + devG(v.name) : ''}</option>`;
  const hasGmKey = srvLinked();
  const libVoices = (typeof gmAgentVoices === 'function' ? (gmAgentVoices() || []) : []);
  const pre = (typeof GM_VOICES !== 'undefined' ? GM_VOICES : []);
  const gLabel = (typeof gmGenderLabel === 'function' ? gmGenderLabel : () => '');
  const preGender = (typeof gmPreGender === 'function' ? gmPreGender() : {});
  const gmOpt = (id, name, g) => `<option value="gm:${esc(id)}" ${('gm:' + id) === sel ? 'selected' : ''}>${esc(name + (g ? ' — ' + g : ''))}</option>`;
  let gmGroup = '';
  if (hasGmKey) {
    if (libVoices.length) {
      gmGroup = `<optgroup label="Gemini — أصوات مصرية (ar-EG)">` +
        libVoices.map(v => gmOpt(v.id, v.name + (v.accent ? ' — ' + v.accent : ''), gLabel(v.gender))).join('') + `</optgroup>`;
    } else {
      gmGroup = `<optgroup label="Gemini — أصوات عامة (مش مصرية)">` +
        pre.map(v => gmOpt(v[0], v[0] + ' — ' + v[1], preGender[v[0]] || '')).join('') + `</optgroup>`;
    }
  }
  const devPart = (ar.length ? `<optgroup label="أصوات عربية">${ar.map(opt).join('')}</optgroup>` : '') +
    (other.length ? `<optgroup label="أصوات تانية">${other.map(opt).join('')}</optgroup>` : '');
  if (!list.length && !gmGroup) return '<option value="">أصوات الجهاز لسه بتحمّل… اقفل النافذة وافتحها تاني</option>';
  return `<option value="" ${sel ? '' : 'selected'}>تلقائي — أحسن صوت عربي على الجهاز</option>` + gmGroup + devPart;
}
function voiceNote() {
  const list = loadVoices(), ar = list.filter(v => /^ar/i.test(v.lang)).length;
  const hasGm = srvLinked();
  const f = (vFilter === 'free') ? 'free' : ((vFilter === 'paid' || vFilter === 'gm' || vFilter === 'dev') ? 'paid' : 'all');
  const lib = (typeof gmAgentVoices === 'function' ? (gmAgentVoices() || []) : []);
  const diag = (typeof gmVoicesDiag === 'function' ? gmVoicesDiag() : null);
  const parts = [];
  /* لو مفيش أصوات، الرسالة اللي فوق القايمة بتوضّح السبب — منكرّرهاش هنا */
  if (list.length && f !== 'paid') parts.push('على جهازك ' + list.length + ' صوت، منهم ' + ar + ' عربي — مجاني.');
  if (hasGm && f !== 'free') {
    if (lib.length) parts.push('Gemini: ' + lib.length + ' صوت مصري.');
    else if (diag && diag.tries && diag.tries.length) parts.push('Gemini رجّع ' + (diag.tries[0].status || 'خطأ') + ' — مفيش أصوات مصرية، فبنعرض الأصوات العامة.');
    else parts.push('بجيب أصوات Gemini…');
  } else if (f !== 'free') {
    parts.push('أصوات Gemini بتظهر بعد ما تربط حساب جوجل من الإعدادات.');
  }
  return parts.join(' ');
}

function speakLabel(id, label) {
  const b = document.querySelector('[data-act="speak"][data-id="' + id + '"]');
  if (b) b.textContent = label;
}
function speakReset() { ttsId = ''; document.querySelectorAll('[data-act="speak"]').forEach(b => { b.textContent = '🔊 اسمع'; }); }
function speakStop() {
  ttsSeq++;
  if (typeof gmStop === 'function') gmStop();
  try { if (window.speechSynthesis) speechSynthesis.cancel(); } catch (e) {}
  speakReset();
}

/* بنقسّم النص على حدود الجُمل بس، وبنجمّع الجُمل القصيرة في utterance واحد.
   السقف 320 حرف: كفاية إن رد من تلات جمل يطلع utterance واحد، وبرضه تحت المنطقة
   اللي بعض المحرّكات بتبدأ تقطع فيها النهاية (~400 حرف).
   الفاصلة (،) مش حد جملة — بنقطع عندها بس لو الجملة الواحدة أطول من السقف. */
function ttsChunks(text, max) {
  const CAP = max || 320;
  const out = [];
  String(text || '').split(/\n+/).forEach(raw => {
    const s = raw.replace(/\s+/g, ' ').trim();
    if (!s) return;
    const sents = s.match(/[^.!؟…]+[.!؟…]+\s*|[^.!؟…]+$/g) || [s];
    let buf = '';
    const flush = () => { const t = buf.trim(); if (t) out.push(t); buf = ''; };
    sents.forEach(rawSent => {
      let sent = rawSent.trim();
      if (!sent) return;
      while (sent.length > CAP) {          /* جملة لوحدها أطول من السقف */
        const head = sent.slice(0, CAP);
        let k = Math.max(head.lastIndexOf('، '), head.lastIndexOf('; '), head.lastIndexOf(': '));
        if (k < CAP * 0.5) k = head.lastIndexOf(' ');
        if (k < CAP * 0.3) k = CAP;
        flush();
        out.push(sent.slice(0, k + 1).trim());
        sent = sent.slice(k + 1).trim();
      }
      if (!sent) return;
      if ((buf ? buf + ' ' + sent : sent).length <= CAP) buf = buf ? buf + ' ' + sent : sent;
      else { flush(); buf = sent; }
    });
    flush();
  });
  return out;
}

/* بيقرا نص بصوت وكيل معيّن، وبينده onDone لما يخلص أو يتوقف */
function say(text, a, onDone) {
  let vsel = String((a && a.voice) || '');
  if (vsel.indexOf('gm:') === 0) return gmSay(text, a, onDone);
  if (vsel.indexOf('hf:') === 0) {
    /* صوت piper مصري: بيتولد على النت — لو فشل بننزل لصوت الجهاز بدل ما نسيب الشاشة معلقة */
    if (typeof callHfSay === 'function') {
      toast('بجهّز صوت piper… ممكن ياخد ثانية');
      callHfSay(text, vsel.slice(3)).then(ok => {
        if (!ok) { toast('صوت piper مش راضي يشتغل — جربت صوت الجهاز'); say(text, Object.assign({}, a || {}, { voice: '' }), onDone); return; }
        if (onDone) onDone();
      }).catch(() => { if (onDone) onDone(); });
      return;
    }
    vsel = '';
  }
  if (vsel.indexOf('el:') === 0) { if (EL_OFF) vsel = ''; else return elSay(text, a, onDone); }
  if (!('speechSynthesis' in window)) { toast('الصوت مش متاح على الجهاز ده'); if (onDone) onDone(); return; }
  const parts = ttsChunks(text);
  if (!parts.length) { if (onDone) onDone(); return; }
  const list = loadVoices();
  const chosen = (a && a.voice) ? (list.find(x => x.voiceURI === a.voice) || list.find(x => x.name === a.voice) || null) : null;
  const egVoice = list.find(x => /^ar[-_]eg/i.test(String(x.lang || ''))) || null;   /* مصري الأول لو الجهاز فيه */
  /* مكالمة متعددة اللغات: لو فيه لغة مختارة للمكالمة، صوتها هو الأول */
  const callLang = String(window.__callLang || '');
  const callVoice = callLang ? (list.find(x => String(x.lang || '').toLowerCase().indexOf(callLang.slice(0, 2).toLowerCase()) === 0 && x.localService) ||
    list.find(x => String(x.lang || '').toLowerCase().indexOf(callLang.slice(0, 2).toLowerCase()) === 0) || null) : null;
  /* اختيار صوت المكالمة بالاسم (v141): لو محدد، هو الأول قبل أي حاجة */
  const forced = window.__callVoiceURI ? (list.find(x => x.voiceURI === window.__callVoiceURI) || null) : null;
  const v = forced || callVoice || chosen || egVoice || list.find(x => /^ar/i.test(x.lang)) || list[0] || null;
  const arabic = /[\u0600-\u06FF]/.test(String(text || ''));
  const pitch = (a && a.pitch) ? Number(a.pitch) : 1;
  const my = ttsSeq;
  let i = 0;
  const next = () => {
    if (my !== ttsSeq) return;
    if (i >= parts.length) { if (onDone) onDone(); return; }
    const u = new SpeechSynthesisUtterance(parts[i++]);
    try {
      if (forced) { u.voice = forced; u.lang = forced.lang; }
      else if (callVoice) { u.voice = callVoice; u.lang = callVoice.lang; }
      else if (chosen) { u.voice = chosen; u.lang = chosen.lang; }
      else if (v && /^ar/i.test(v.lang)) { u.voice = v; u.lang = v.lang; }
      else u.lang = arabic ? 'ar' : (v ? v.lang : 'ar-EG');
      if (pitch && pitch !== 1) u.pitch = Math.max(0.1, Math.min(2, pitch));
    } catch (e) {}   /* صوت مش سليم على الجهاز: نكمل بالافتراضي بدل ما نقف */
    u.onend = next;
    u.onerror = () => { if (my === ttsSeq && onDone) onDone(); };
    try { speechSynthesis.speak(u); } catch (e) { if (onDone) onDone(); }
  };
  // لو فيه كلام شغال، بنستنى لحظة بعد الإلغاء (وبعض المتصفحات بتقطع لو نادينا فورًا)
  if (window.speechSynthesis.speaking || window.speechSynthesis.pending) setTimeout(next, 60);
  else next();   // أول نداء جوه دوسة المستخدم مباشرة — بعض المتصفحات بترفض غير كده
}

function speakReply(id) {
  const t = task(id); if (!t) return;
  const text = deckPlain((t.output || '').trim());
  if (!text) return toast('مفيش رد يتقرأ');
  if (ttsId === id) { speakStop(); return; }   // دوسة تانية على نفس الرد = وقف
  if (ttsId || speechSynthesis.speaking || speechSynthesis.pending) speakStop();
  const a = agent(t.agentId, t.pid);
  ttsId = id;
  speakLabel(id, '⏹ إيقاف');
  say(text, a, speakReset);
}

function previewVoice() {
  /* فتح عنصر الصوت جوه الدوسة نفسها — من غير كده الموبايل بيحجب التشغيل بعد ما الصوت يتولّد */
  if (typeof gmUnlock === 'function') gmUnlock();
  const a = { voice: val('fVoice'), pitch: Number(val('fPitch')) || 1 };
  const nm = val('fName').trim() || 'وكيل', rl = val('fRole').trim();
  if (ttsId || speechSynthesis.speaking || speechSynthesis.pending) speakStop();
  say('أهلاً، أنا ' + nm + '.' + (rl ? ' دوري: ' + rl + '.' : '') + ' جاهز أشتغل معاك.', a, speakReset);
}

/* لو الأصوات لسه بتحمّل وقت فتح النافذة، بنحدّث القايمة أول ما توصل */
function watchVoices() {
  primeVoices();
  if (typeof gmLoadAgentModels === 'function' && srvLinked()) gmLoadAgentModels().catch(() => {});
  if (typeof gmLoadPrebuiltGenders === 'function' && srvLinked()) {
    gmLoadPrebuiltGenders().then(m => { if (m && Object.keys(m).length) paintVoiceList(); }).catch(() => {});
  }
  if (typeof gmLoadAgentVoices === 'function' && srvLinked()) {
    gmLoadAgentVoices().then(list => {
      if (!list || !list.length) return;
      paintVoiceList();
    });
  }
  let tries = 0;
  const t = setInterval(() => {
    tries++;
    const sel = $('#fVoiceList');
    if (!sel || tries > 25) { clearInterval(t); return; }
    if (!loadVoices().length) return;
    paintVoiceList();
    const note = $('#fVoiceNote'); if (note) note.textContent = voiceNote();
    clearInterval(t);
  }, 400);
}

function paintAvPrev() {
  const el = $('#avPrev'); if (!el) return;
  el.innerHTML = avHTML({ av: formLook.av, col: formLook.col, shape: formLook.shape, eyes: formLook.eyes, name: val('fName') || 'و' }, 56);
}

/* ---------- تشغيل المهام ---------- */
/* نص المهمة اللي بيروح للموديل: التفاصيل + الملف المرفق (لو فيه) داخل علامات واضحة */
function userPrompt(t, ctx) {
  let u = 'المهمة: ' + t.title + '\n' + (t.details || '');
  const att = t.att;
  if (att && att.text) {
    const nm = att.name || 'ملف';
    u += '\n\nالملف المرفق: "' + nm + '" — ده نص مستخرج من ملف اتبعت مع المهمة.' +
      '\n<<<بداية الملف: ' + nm + '>>>\n' + att.text + '\n<<<نهاية الملف: ' + nm + '>>>' +
      (att.truncated ? '\n(ملاحظة: نص الملف أطول من الحد، فاتقطع عند ' + String(att.text.length) + ' حرف. لو محتاج الباقي اطلبه.)' : '');
  }
  if (ctx) u += '\n\nسياق من مهام سابقة في نفس المشروع:\n' + ctx;
  return u;
}

const running = new Set();
async function runTask(id) {
  const t = task(id); if (!t || running.has(id)) return false;
  const a = agent(t.agentId, t.pid);
  if (!a) { t.status = 'failed'; t.error = 'الوكيل المكلّف محذوف. عدّل المهمة واختار وكيل.'; save(); render(); return false; }
  const p = S.projects.find(x => x.id === t.pid);
  /* v236: المحاولات السابقة مش مرجع — بنوسمها وبنقصّها، واللي بنفس العنوان بيتشال
     (كانت المحاولة التالتة بتبني على غلط اللي قبلها) */
  const sameTitle = String(t.title || '').trim();
  const ctx = S.tasks.filter(x => x.pid === t.pid && x.id !== t.id && x.status === 'done' && x.output && String(x.title || '').trim() !== sameTitle)
    .slice(-3)
    .map(x => `--- محاولة سابقة لمهمة "${x.title}" (مرجع خفيف — متبنِش عليها، ولو مخالفة لقواعد المهارة تجاهلها) ---\n${x.output.slice(0, 800)}`).join('\n\n');
  const shared = sharedContext(t.pid);
  /* v236: المهمة بقت تحمّل ملفات مهارة الوكيل (والكانون) زي الشات بالظبط */
  let skill = '';
  try { if (a.tool && typeof toolSkillText === 'function') skill = await toolSkillText(a.tool); } catch (e) { skill = ''; }
  const langRule = skill
    ? '- المخرج بلغة المهارة بالحرف، مش لغة المهمة. لو المهارة بتقول إنجليزي، فكل حرف في المخرج إنجليزي — حتي العناوين والسبتايتلز.'
    : '- الرد بنفس لغة المهمة.';
  const gapRule = skill
    ? '\n- لو الشخصية أو الحاجة المطلوبة مش موجودة في الكانون: اكتب سطر واحد في الأول بالشكل «ناقص: ...» وبعدها كمّل الملف كامل باستخدام أقرب شخصية موجودة في الكانون. متخترعش شخصية جديدة ولا تفصيلة مش في الكانون.'
    : '';
  const system = (skill ? '' : GREETING + '\n\nابدأ كل رد بالسطر الأول حرفيًا على سطر منفصل، ثم نفّذ المهمة.\n\n') + a.instructions + '\n\nقواعد ثابتة:\n- اشتغل داخل نص الرد فقط. ما تدّعيش إنك نفذت حاجة خارجه (نشر، إرسال، حجز...).\n- لو ناقصك معلومة قول كده صراحة بدل التخمين.\n' + langRule + gapRule + '\n\nبيانات المشروع "' + p.name + '":\n' + (p.brief || '(مفيش brief)') + shared +
    (skill ? '\n\nكل رد لازم يطلع من ملف المهارة ده بالحرف، وممنوع أي معلومة من بره:\n\n' + skill : '');
  const user = userPrompt(t, ctx);
  running.add(id); t.status = 'running'; t.error = ''; save(); render();
  try {
    t.output = await callLLM(system, user);
    try { sharedAdd({ pid: t.pid, agentId: a.id, agentName: a.name, kind: 'مهمة', title: t.title, text: t.output }); } catch (e) {}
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
  let v = { home: vHome, agents: vAgents, tasks: vTasks, log: vLog, games: vGames, office: vOffice, settings: vSettings }[S.tab];
  if (!v && S.tab === 'week' && window.MonoWeek) v = window.MonoWeek.page;
  if (!v && S.tab === 'fable' && window.MonoFable) v = window.MonoFable.page;
  if (!v && S.tab === 'pub' && window.MonoPub) v = window.MonoPub.pubPage;
  if (!v && S.tab === 'stats' && window.MonoPub) v = window.MonoPub.statsPage;
  if (!v && S.tab === 'nums' && window.MonoNums) v = window.MonoNums.page;
  if (!v && S.tab === 'offers' && window.MonoOffers) v = window.MonoOffers.page;
  if (!v && S.tab === 'market' && window.MonoMarket) v = window.MonoMarket.page;
  if (!v && S.tab === 'stt' && window.MonoSTT) v = window.MonoSTT.page;
  if (!v && ['writer','editing','ideas','visual'].indexOf(S.tab) >= 0 && window.MonoCraft) v = function () { return window.MonoCraft.page(S.tab); };
  $('#view').innerHTML = (v || vHome)();
  EYE_RIG.kick();   // العيون بتبدأ تتحرك في أي شاشة فيها أفاتار
  if (window.MonoGames) window.MonoGames.afterRender(S.tab);
  if (window.MonoOffice) window.MonoOffice.afterRender(S.tab);
  if (window.MonoWeek) window.MonoWeek.afterRender(S.tab);
  if (window.MonoFable) window.MonoFable.afterRender(S.tab);
  if (window.MonoPub) window.MonoPub.afterRender(S.tab);
  if (window.MonoNums) window.MonoNums.afterRender(S.tab);
  if (window.MonoOffers) window.MonoOffers.afterRender(S.tab);
  if (window.MonoMarket) window.MonoMarket.afterRender(S.tab);
  if (window.MonoSTT) window.MonoSTT.afterRender(S.tab);
  if (window.MonoCraft) window.MonoCraft.afterRender(S.tab);
  if (window.MonoSearch) window.MonoSearch.afterRender(S.tab);
  if (window.MonoBuffer) window.MonoBuffer.afterRender(S.tab);
  if (typeof cvMaybeSync === 'function') { try { cvMaybeSync(S.tab === 'settings'); } catch (e) {} }
  if (typeof arMaybeSync === 'function' && S.tab === 'settings') { try { arMaybeSync(); } catch (e) {} }
}

function badge(s) { return `<span class="badge ${CLS[s]}">${LABEL[s]}</span>`; }

function vHome() {
  const p = proj(), ts = ptasks();
  const searchCard = (window.MonoSearch && S.projects.length) ? window.MonoSearch.card() : '';
  const cnt = s => ts.filter(t => t.status === s).length;
  const wait = ts.filter(t => t.status === 'approval');
  const hasKey = srvLinked();
  return `
  ${searchCard}
  ${hasKey ? '' : `<div class="card"><h3>الخطوة الأولى</h3><p class="muted">اربط حساب جوجل من الإعدادات عشان الوكلاء يشتغلوا — النداءات بتمر على سيرفر MONO، ومفيش مفتاح في التطبيق.</p><button class="primary" data-act="tab" data-v="settings">افتح الإعدادات</button></div>`}
  <div class="card">
    <div class="row between"><h3>${esc(p.name)}</h3><button data-act="editProject">تعديل</button></div>
    <p class="muted">${p.brief ? esc(p.brief).replace(/\n/g, '<br>') : 'اكتب الـbrief: المنتج، الجمهور، الهدف، النبرة. الوكلاء بيقروه قبل أي مهمة.'}</p>
  </div>
  <div class="card">
    <div class="row between"><h3>وكيل الأسبوع</h3><span class="badge">Marketing Contentory</span></div>
    <p class="muted" style="margin-top:6px">اكتب موضوع، وخد ملف واحد: سكريبت ريل تيك توك + ٣ بوستات لينكدإن (الحد/التلات/الخميس) + كابشن وهاشتاجات.</p>
    <button class="primary" data-act="tab" data-v="week">افتح وكيل الأسبوع</button>
  </div>
  <div class="card">
    <div class="row between"><h3>وكيل الحلقة</h3><span class="badge">Fable Forge</span></div>
    <p class="muted" style="margin-top:6px">فكرة حلقة، وخد ملف إنجليزي: سكريبت ٤٥–٦٠ ثانية + برومبتات Flow مشهد مشهد + سبتايتلز، مع مراجعة كانون لكل مشهد.</p>
    <button class="primary" data-act="tab" data-v="fable">افتح وكيل الحلقة</button>
  </div>
  <div class="card">
    <div class="row between"><h3>وكيل النشر</h3><span class="badge">Fable Forge</span></div>
    <p class="muted" style="margin-top:6px">٣ عناوين يوتيوب + وصف + ٥ هاشتاجات تيك توك + كابشن إنستجرام + نص الثامبنيل + سؤال آخر ٣ ثواني.</p>
    <button class="primary" data-act="tab" data-v="pub">افتح وكيل النشر</button>
  </div>
  <div class="card">
    <div class="row between"><h3>وكيل التحليل</h3><span class="badge">Fable Forge</span></div>
    <p class="muted" style="margin-top:6px">أرقام الحلقة (أو سكرين شوت) → تشخيص + ٣ قرارات للحلقة الجاية، كل قرار مربوط برقم.</p>
    <button class="primary" data-act="tab" data-v="stats">افتح وكيل التحليل</button>
  </div>
  <div class="card">
    <div class="row between"><h3>وكيل أرقام المنشورات</h3><span class="badge">Contentory</span></div>
    <p class="muted" style="margin-top:6px">أرقام الأسبوع (وصول، تفاعل، حفظ، زيارات، متابعين، رسايل) → تشخيص و٣ قرارات، كل قرار مربوط برقم.</p>
    <button class="primary" data-act="tab" data-v="nums">افتح وكيل الأرقام</button>
  </div>
  <div class="card">
    <div class="row between"><h3>وكيل العروض للعملاء</h3><span class="badge">Contentory</span></div>
    <p class="muted" style="margin-top:6px">عرض صفحة واحدة لعميل جديد، من ملف الأسعار. أي سعر مش موجود بيتكتب «ناقص».</p>
    <button class="primary" data-act="tab" data-v="offers">افتح وكيل العروض</button>
  </div>
  <div class="card">
    <div class="row between"><h3>ورقة السوق — الصق وحلّل</h3><span class="badge">Contentory</span></div>
    <p class="muted" style="margin-top:6px">الصق لينك إعلان أو نص منشور أو سكرين شوت → الزاوية، الجمهور، العرض، ونقط الضعف. أي رقم مش في اللي اتلزق بيتكتب «ناقص».</p>
    <button class="primary" data-act="tab" data-v="market">افتح ورقة السوق</button>
  </div>
  <div class="card">
    <div class="row between"><h3>تفريغ الصوت</h3><span class="badge">أداة</span></div>
    <p class="muted" style="margin-top:6px">ارفع ملف صوت أو فيديو → نص كامل بنفس اللغة. الملف الكبير بيتقسم أجزاء لوحده. الوكلاء يقدروا ينادوا عليها.</p>
    <button class="primary" data-act="tab" data-v="stt">افتح تفريغ الصوت</button>
  </div>
  <div class="grid">
    <div class="card stat"><b>${pagents().length}</b><span class="muted">وكيل</span></div>
    <div class="card stat"><b>${ts.length}</b><span class="muted">مهمة في المشروع</span></div>
    <div class="card stat"><b>${cnt('done')}</b><span class="muted">اكتمل</span></div>
    <div class="card stat"><b>${cnt('failed')}</b><span class="muted">فشل</span></div>
  </div>
  ${pagents().length ? `<div class="card">
    <div class="row between"><h3>🎙 اتكلم مع وكيل</h3><span class="badge">صوت</span></div>
    <p class="muted">مكالمة صوتية مستمرة: دوس، اتكلم عادي، والوكيل يرد عليك بصوته على طول — وتقدر تقاطعه أو تكتم المايك. الأصوات من جهازك، من غير رصيد ولا مفتاح صوت.</p>
    <div class="chips">${pagents().map(a => `<button class="chip" data-act="call" data-id="${a.id}"><svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true" focusable="false"><path fill="currentColor" d="M6.62 10.79a15.05 15.05 0 0 0 6.59 6.59l2.2-2.2c.27-.27.67-.36 1.02-.24 1.12.37 2.33.57 3.57.57.55 0 1 .45 1 1V20c0 .55-.45 1-1 1C10.4 21 3 13.6 3 4.5c0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.25.2 2.45.57 3.57.11.35.03.74-.25 1.02l-2.2 2.2z"/></svg> ${avHTML(a, 18)} ${esc(a.name)}</button>`).join('')}</div>
  </div>` : ''}
  ${wait.length ? `<div class="card"><h3>في انتظار موافقتك (${wait.length})</h3>${wait.map(t => `<div class="row between" style="margin-top:8px"><span>${esc(t.title)}</span><button data-act="task" data-id="${t.id}">راجع</button></div>`).join('')}</div>` : ''}
  ${!pagents().length ? `<div class="card"><h3>ابدأ بوكيل</h3><p class="muted">أضف وكيل من القوالب أو اصنع واحد بنفسك.</p><button class="primary" data-act="tab" data-v="agents">الوكلاء</button></div>` : ''}`;
}

function vAgents() {
  const orphans = S.agents.filter(a => !a.pid || !S.projects.some(p => p.id === a.pid));
  return `
  <div class="row between"><h2>الوكلاء</h2><button class="primary" data-act="newAgent">+ وكيل</button></div>
  ${pagents().length ? pagents().map(a => `
    <div class="card">
      <div class="row between" style="gap:10px;flex-wrap:nowrap;align-items:flex-start">
        <div class="row" style="gap:10px;flex-wrap:nowrap;min-width:0">
          <button class="av-btn" data-act="profile" data-id="${a.id}" aria-label="ملف ${esc(a.name)}">${avHTML(a, 44)}</button>
          <div style="min-width:0">
            <div class="name-row"><h3 data-act="profile" data-id="${a.id}" class="tap">${(a.av && (shapeOf(a) || eyesOf(a))) ? `<span class="agent-emoji" aria-hidden="true">${esc(a.av)}</span> ` : ''}${esc(a.name)}</h3><button class="call-btn" data-act="call" data-id="${a.id}" title="مكالمة صوتية مع ${esc(a.name)}" aria-label="مكالمة صوتية مع ${esc(a.name)}"><svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" focusable="false"><path fill="currentColor" d="M6.62 10.79a15.05 15.05 0 0 0 6.59 6.59l2.2-2.2c.27-.27.67-.36 1.02-.24 1.12.37 2.33.57 3.57.57.55 0 1 .45 1 1V20c0 .55-.45 1-1 1C10.4 21 3 13.6 3 4.5c0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.25.2 2.45.57 3.57.11.35.03.74-.25 1.02l-2.2 2.2z"/></svg></button></div>
            <span class="muted agent-meta">${esc(a.role || '')}</span><span class="muted agent-meta">🔊 ${esc(voiceLabel(a))}</span></div>
        </div>
        <div class="row" style="flex:0 0 auto"><button data-act="editAgent" data-id="${a.id}">تعديل</button><button data-act="newTaskFor" data-id="${a.id}">مهمة</button></div>
      </div>
      <div class="row" style="margin-top:10px;gap:8px">
        ${a.tool ? `<button class="primary" data-act="runtool" data-id="${a.id}">شغّل ${TOOL_LABEL[a.tool] || ''}</button>` : `<span class="muted" style="font-size:12px">للكتابة بس — مش مربوط بأداة ومش بياخد قرارات</span>`}
      </div>
      <p class="muted" style="margin-top:10px">${esc((a.instructions || '').slice(0, 140))}${(a.instructions || '').length > 140 ? '…' : ''}</p>
    </div>`).join('') : '<div class="empty">لسه مفيش وكلاء.</div>'}
  ${orphans.length ? `<div class="card"><div class="row between"><h3>وكلاء من غير مشروع</h3><span class="muted">${orphans.length}</span></div>
    <p class="muted" style="margin:6px 0 0">دول مش تابعين لأي مشروع، فمش بيشتغلوا ومش شايفين شغل حد. اختار المشروع اللي تبعهم.</p>
    ${orphans.map(a => `<div class="log-item"><b>${esc(a.name)}</b><div class="muted">${esc(a.role || '')}</div>
      <div class="row" style="margin-top:6px"><select data-act="moveAgent" data-id="${a.id}">${projectOptions(a.pid)}</select><button data-act="editAgent" data-id="${a.id}">تعديل</button></div></div>`).join('')}
  </div>` : ''}
  <div class="card"><h3>قوالب جاهزة</h3><div class="chips">${TEMPLATES.map((t, i) => `<button class="chip" data-act="addTpl" data-i="${i}">+ ${esc(t.name)}</button>`).join('')}</div></div>`;
}

/* ---------- v240: سلسلة الوكلاء ----------
   تكتب الطلب مرة واحدة، والتطبيق يشغّل الوكلاء بالترتيب، ويسلّمك مخرج واحد.
   وقفة موافقة واحدة بعد أول خطوة (قابلة للفقل)، والباقي أوتوماتيك. */
const CHAIN_PRESETS = [['fable', 'pub'], ['week', 'writer', 'visual', 'editing']];
const RUN_KEEP = 8;
function chainOf(pid) {
  S.chains = S.chains || {};
  const k = String(pid || (proj() || {}).id || '');
  if (!k) return { steps: [], approvalAfter: 1 };
  const c = S.chains[k];
  if (!c || !Array.isArray(c.steps)) S.chains[k] = { steps: [], approvalAfter: 1 };
  return S.chains[k];
}
function chainSuggest(pid) {
  const ags = (S.agents || []).filter(a => a.pid === pid && a.tool);
  const byTool = t => ags.find(a => a.tool === t) || null;
  let tools = [];
  for (const preset of CHAIN_PRESETS) { if (preset.some(t => byTool(t))) { tools = preset; break; } }
  if (!tools.length) tools = ['story', 'writer', 'visual', 'editing'];
  const steps = tools.map(t => byTool(t)).filter(Boolean)
    .map(a => ({ agentId: a.id, title: a.name + ' — ' + (TOOL_LABEL[a.tool] || 'خطوة') }));
  return { steps: steps.slice(0, 4), approvalAfter: 1 };
}
function chainAgentName(id) {
  const a = (S.agents || []).find(x => x.id === id);
  return a ? a.name : 'وكيل محذوف';
}
function runStatusLabel(st) {
  return st === 'done' ? 'خلص' : st === 'failed' ? 'فشل' : st === 'running' ? 'بيشتغل' : st === 'awaiting' ? 'مستني موافقتك' : 'مستني';
}
function chainCard() {
  const p = proj(); if (!p) return '';
  const c = chainOf(p.id);
  if (!c.steps.length) { const sug = chainSuggest(p.id); if (sug.steps.length) { c.steps = sug.steps; c.approvalAfter = sug.approvalAfter; } }
  const ags = pagents();
  const rows = c.steps.map((s, i) => `<div class="log-item">
      <div class="row between"><b>${i + 1}. ${esc(s.title || chainAgentName(s.agentId))}</b>
        <span class="row" style="gap:6px"><button data-act="chainUp" data-i="${i}">↑</button><button data-act="chainDown" data-i="${i}">↓</button><button data-act="chainDel" data-i="${i}">✕</button></span></div>
      <div class="muted">${esc(chainAgentName(s.agentId))}</div>
    </div>`).join('');
  return `<div class="card">
    <div class="row between"><h3>السلسلة</h3><span class="muted">${c.steps.length ? c.steps.length + ' خطوة' : ''}</span></div>
    <p class="muted" style="margin:6px 0 0">تكتب الطلب مرة واحدة، والوكلاء بيشتغلوا بالترتيب ده، وتستلم مخرج واحد في الآخر. كل خطوة بتشوف مخرج اللي قبلها وملف مهارتها وكانونها.</p>
    ${rows || '<div class="empty">مفيش خطوات. اضغط «اقترح سلسلة».</div>'}
    <div class="row" style="margin-top:10px;gap:8px">
      <select id="chainAddSel" style="max-width:190px">${ags.map(a => `<option value="${a.id}">${esc(a.name)}${a.tool ? ' · ' + esc(TOOL_LABEL[a.tool] || '') : ''}</option>`).join('')}</select>
      <button data-act="chainAdd">+ خطوة</button>
      <button data-act="chainSuggest">اقترح سلسلة</button>
    </div>
    <label style="display:flex;gap:8px;align-items:center;margin-top:10px">
      <input type="checkbox" id="chainAppr" ${Number(c.approvalAfter) ? 'checked' : ''} style="width:auto" data-act="chainAppr">
      <span class="muted">وقفة موافقة بعد أول خطوة (تراجع المخرج وبعدين كمّل)</span>
    </label>
    <div class="row" style="margin-top:10px"><button class="primary" data-act="chainRun" ${c.steps.length ? '' : 'disabled'}>شغّل السلسلة</button></div>
  </div>`;
}
function chainRunCard() {
  const p = proj(); if (!p) return '';
  const runs = (S.runs || []).filter(r => r.pid === p.id);
  const run = runs[runs.length - 1];
  if (!run) return '';
  const steps = run.steps.map((s, i) => `<div class="log-item">
      <b>${i + 1}. ${esc(s.title)}</b>
      <div class="muted">${esc(chainAgentName(s.agentId))} · ${esc(runStatusLabel(s.status))}</div>
      ${s.output ? `<div class="row" style="margin-top:6px"><button data-act="runStepView" data-id="${run.id}" data-i="${i}">عرض المخرج</button></div>` : ''}
    </div>`).join('');
  const badge = run.status === 'done' ? 'الشغل جاهز ✅' : run.status === 'awaiting' ? '⏸ مستني موافقتك' : run.status === 'failed' ? '✗ فشل' : '⏳ بيشتغل';
  return `<div class="card">
    <div class="row between"><h3>التسليم</h3><span class="muted">${esc(badge)}</span></div>
    <p class="muted" style="margin:6px 0 0">${esc(String(run.request || '').slice(0, 160))}</p>
    ${steps}
    ${run.status === 'awaiting' ? `<div class="row" style="margin-top:10px"><button class="primary" data-act="chainGo" data-id="${run.id}">كمّل السلسلة</button><button data-act="chainStop" data-id="${run.id}">وقف</button></div>` : ''}
    ${run.status === 'done' ? `<div class="row" style="margin-top:10px"><button class="primary" data-act="runFinal" data-id="${run.id}">المخرج النهائي</button><button data-act="chainCopy" data-id="${run.id}">نسخ</button></div>` : ''}
    ${run.status === 'failed' ? `<div class="err">${esc(run.error || 'خطوة فشلت')}</div>` : ''}
  </div>`;
}
function chainStartSheet() {
  const c = chainOf(proj().id);
  openSheet(`<h2>شغّل السلسلة</h2>
    <p class="muted">${c.steps.map((s, i) => (i + 1) + '. ' + esc(s.title)).join(' ← ')}</p>
    <label>الطلب</label>
    <textarea id="chainReq" style="min-height:110px" placeholder="مثال: حلقة عن الحرامي بيحاول يسرق مكتب العمدة والسكرتيرة موجودة"></textarea>
    <div class="row" style="margin-top:12px"><button class="primary" data-act="chainStart">ابدأ</button><button data-act="close">إلغاء</button></div>`);
}
async function runChain(runId) {
  const run = (S.runs || []).find(r => r.id === runId); if (!run) return;
  const chain = chainOf(run.pid);
  run.status = 'running'; run.error = ''; save(); render();
  for (let i = run.cur; i < run.steps.length; i++) {
    const st = run.steps[i];
    st.status = 'running'; save(); render();
    const prev = i > 0 ? String(run.steps[i - 1].output || '') : '';
    const details = i === 0 ? String(run.request || '')
      : ('المخرج اللي قبله من ' + chainAgentName(run.steps[i - 1].agentId) + ':\n' + prev.slice(0, 6000) + '\n\nالطلب الأصلي: ' + String(run.request || ''));
    const tid = uid();
    S.tasks.push({ id: tid, pid: run.pid, agentId: st.agentId, title: st.title, details: details, status: 'proposed', output: '', error: '' });
    save();
    const ok = await runTask(tid);
    const t = S.tasks.find(x => x.id === tid);
    st.taskId = tid; st.status = ok ? 'done' : 'failed'; st.output = String((t && t.output) || '');
    run.cur = i + 1; save(); render();
    if (!ok) { run.status = 'failed'; run.error = (t && t.error) || 'خطوة فشلت'; save(); render(); return; }
    if (Number(chain.approvalAfter) && i === Number(chain.approvalAfter) - 1 && i < run.steps.length - 1) {
      run.status = 'awaiting'; save(); render();
      toast('راجع المخرج، وبعدين اضغط «كمّل السلسلة»');
      return;
    }
  }
  run.status = 'done'; run.final = run.steps[run.steps.length - 1].output; run.doneAt = Date.now();
  save(); render();
  chainNotify(run);
}
/* رسالة تليجرام بالمخرج النهائي (لو الربط شغال) */
async function chainNotify(run) {
  try {
    if (typeof srvFetch !== 'function' || typeof SRV_NOTIFY === 'undefined') return;
    const p = S.projects.find(x => x.id === run.pid) || {};
    const head = 'الشغل جاهز — ' + (p.name || 'مشروع') + '\n' + run.steps.map((s, i) => (i + 1) + '. ' + s.title).join('\n') + '\n\n';
    const text = (head + String(run.final || '')).slice(0, 3800);
    await srvFetch(SRV_NOTIFY, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: text }) });
  } catch (e) { /* الإشعار مش حرج */ }
}

function vGames() {
  if (window.MonoGames) return window.MonoGames.pageHTML();
  return '<div class="card"><h3>الألعاب</h3><p class="muted">مش متاحة دلوقتي — حدّث الصفحة.</p></div>';
}

/* ---------- المكتب 3D ----------
   الشاشة دي بتعرض وكلاء المشروع في غرفة واحدة بـ three.js (office.js).
   الـHTML هنا خفيف — الشجرة كلها بتتبني في office.js وقت الدخول على الشاشة بس. */
/* شغل المشروع: كل مخرج اتعمل جوّه المشروع ده — أي وكيل هنا بيشوف آخر ٥ منه أوتوماتيك */
function sharedCard() {
  const list = sharedOf(proj().id);
  return `<div class="card" style="margin-top:var(--sp-3)">
    <div class="row between"><h3>شغل المشروع</h3><span class="muted">${list.length ? list.length + ' مخرج' : ''}</span></div>
    <p class="muted" style="margin:6px 0 0">كل وكيل في المشروع ده بياخد آخر ${SHARED_CTX_ITEMS} مخرجات من هنا في شغله أوتوماتيك. مشروع تاني مش بيشوفها.</p>
    ${list.length ? list.slice(0, 10).map(x => `<div class="log-item">
      <b>${esc(x.title || 'مخرج')}</b>
      <div class="muted">${esc(x.agentName || '')}${x.kind ? ' · ' + esc(x.kind) : ''} · ${fmt(x.at)}</div>
      <div class="row" style="margin-top:6px"><button data-act="sharedView" data-id="${x.id}">عرض</button><button data-act="sharedDel" data-id="${x.id}">حذف</button></div>
    </div>`).join('') : '<div class="empty">لسه مفيش شغل متسجل في المشروع ده. أي مهمة أو توليد من أداة بيتسجل هنا أوتوماتيك.</div>'}
  </div>`;
}

function vOffice() {
  const ags = pagents().slice(0, 5);
  if (!ags.length) return `
  <h2>المكتب</h2>
  <div class="card"><h3>مفيش وكلاء لسه</h3><p class="muted">المكتب بيعرض وكلاء المشروع. ضيف وكيل الأول وارجع هنا.</p><button class="primary" data-act="tab" data-v="agents">الوكلاء</button></div>
  ${sharedCard()}`;
  return `
  <h2>المكتب</h2>
  <div class="card"><p class="muted" style="margin:0">الوكلاء قاعدين في غرفة واحدة. اسحب بإيدك تلف حوالين الغرفة، قرّب بالبينش أو بعجلة الماوس، واضغط على أي شخصية تفتح ملف الوكيل.</p></div>
  <div class="office-wrap" id="officeWrap">
    <div class="office-note" id="officeNote">بحمّل الغرفة…</div>
  </div>
  <div class="chips" style="margin-top:var(--sp-3)">${ags.map(a => `<button class="chip" data-act="profile" data-id="${a.id}">${avHTML(a, 18)} ${esc(a.name)}</button>`).join('')}</div>
  ${sharedCard()}
  ${chainRunCard()}
  ${chainCard()}`;
}

function vTasks() {
  const ts = ptasks();
  return `
  <div class="row between"><h2>المهام</h2><div class="row"><button data-act="runAll">شغّل المقترحة</button><button class="primary" data-act="newTask">+ مهمة</button></div></div>
  ${ts.length ? ts.slice().reverse().map(t => {
    const a = agent(t.agentId, t.pid);
    return `<div class="card">
      <div class="row between"><h3>${esc(t.title)}</h3>${badge(t.status)}</div>
      <div class="muted row" style="gap:6px">${a ? avHTML(a, 22) + '<span>' + esc(a.name) + '</span>' : '<span>وكيل محذوف</span>'}${t.needsApproval ? '<span>• بموافقة قبل الاعتماد</span>' : ''}</div>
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

/* كارت بوت تليجرام: بيوضّح إن البوت شايف المشروع المفتوح بس، وفيه زرار يوريك بالظبط شايف إيه */
function botCard() {
  let st = 'لسه مبعتش';
  if (pushLastAt) st = (pushLastOk === false ? 'آخر محاولة فشلت' : 'اتبعتت') + ' · ' + fmt(pushLastAt);
  return `<div class="card">
    <div class="row between"><h3>بوت تليجرام</h3><span class="muted">${esc(st)}</span></div>
    <p class="muted" style="margin:6px 0 0">البوت بيشتغل على المشروع المفتوح هنا، وبيشوف وكلاء ومهام المشروع ده بس — مفيش حاجة من مشروع تاني. التطبيق بيبعت الحالة تلقائي.</p>
    <div class="row" style="margin-top:8px"><button data-act="projState">البوت شايف إيه؟</button><button data-act="pushState">ابعت الحالة دلوقتي</button></div>
    <div id="projStateOut" class="muted" style="margin-top:8px"></div>
  </div>`;
}

function vSettings() {
  const s = S.settings, hasKey = srvLinked();
  return `
  <h2>الإعدادات</h2>
  <div class="card">
    <div class="row between"><h3>الإصدار</h3><span class="muted" dir="ltr">v${esc(String(APP_V))}</span></div>
    <p class="muted" style="margin:6px 0 0">لو الأرقام مختلفة عن اللي متوقع، دوس تحديث — بيمسح نسخة المتصفح القديمة ويفتح أحدث نسخة.</p>
    <div class="row" style="margin-top:8px"><button class="primary" data-act="forceUpdate">تحديث التطبيق</button></div>
  </div>
  ${botCard()}
  ${typeof intgCard === 'function' ? intgCard() : ''}
  ${intgOn('google') ? googleCard() : intgLocked('google')}
  ${intgOn('trello') ? trelloCard() : intgLocked('trello')}
  ${intgOn('pixabay') ? pixabayCard() : intgLocked('pixabay')}
  ${intgOn('github') ? githubCard() : intgLocked('github')}
  ${intgOn('notion') ? notionCard() : intgLocked('notion')}
  ${window.MonoBuffer ? window.MonoBuffer.card() : ''}
  ${typeof canvaCard === 'function' ? canvaCard() : ''}
  ${typeof artezaCard === 'function' ? artezaCard() : ''}
  ${voSection()}
  <div class="card">
    <h3>مزود الذكاء الاصطناعي</h3>
    <p class="muted">التطبيق مبقى فيه أي مفتاح API. كل النداءات بتمر على سيرفر MONO، والمفاتيح متخزنة هناك كأسرار — والسيرفر بيتحقق من توكن جوجل بتاعك ومن الإيميل قبل أي طلب.</p>
    <label>المزود</label>
    <select id="sProvider"><option value="gemini" ${s.provider === 'gemini' ? 'selected' : ''}>Google Gemini</option><option value="openai" ${s.provider === 'openai' ? 'selected' : ''}>متوافق مع OpenAI (Groq)</option></select>
    <label>اسم الموديل</label><input id="sModel" dir="ltr" value="${esc(s.model)}">
    <div class="row" style="margin-top:12px"><button class="primary" data-act="saveAI">حفظ</button><button data-act="testAI">اختبار الاتصال</button></div>
    <div id="testOut" class="muted" style="margin-top:8px"></div>
    <p class="muted">${hasKey ? 'حساب جوجل مربوط ✓ — النداءات كلها بتمر على سيرفر MONO.' : 'اربط حساب جوجل من الكارت اللي فوق الأول عشان الوكلاء يشتغلوا.'}</p>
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
  </div>
  ${memoryCard()}
  ${typeof fbCard === 'function' ? fbCard() : ''}`;
}

/* ---------- نماذج ---------- */
function agentForm(a) {
  a = a || { name: '', role: '', instructions: '' };
  formLook = { av: a.av || '', col: colorOf(a), shape: shapeOf(a) || 'circle', eyes: eyesOf(a) || 'relaxed', charId: charIdOf(a), gender: (a.gender || '') };
  charTab = formLook.charId > 10 ? 'f' : 'm';
  const pitch = a.pitch ? Number(a.pitch) : 1;
  const vcAll = vCounts();
  openSheet(`<h2>${a.id ? 'تعديل وكيل' : 'وكيل جديد'}</h2>
    <div class="row" style="gap:12px;margin:4px 0 2px"><span id="avPrev">${avHTML({ av: formLook.av, col: formLook.col, shape: formLook.shape, eyes: formLook.eyes, name: a.name || 'و' }, 56)}</span><span class="muted">الاسم + الشكل + العينين + اللون + الصوت + الدور = وكيل تعرفه من نظرة.</span></div>
    <label>المشروع</label>
    <select id="fPid">${projectOptions(a.pid || proj().id)}</select>
    <p class="muted" style="margin:4px 0 0">الوكيل بيشوف شغل مشروعه بس — مهامه ومخرجات زمايله فيه.</p>
    <label>الاسم</label><input id="fName" value="${esc(a.name)}" oninput="paintAvPrev()">
    <label>الشكل</label>
    <div class="chips" id="fShape" style="color:${esc(formLook.col)}">${SHAPES.map(x => `<button type="button" class="chip sh-chip${x[0] === formLook.shape ? ' on' : ''}" data-act="pickShape" data-v="${x[0]}" title="${esc(x[1])}" aria-label="${esc(x[1])}">${shapeThumb(x[0])}</button>`).join('')}</div>
    <label>العينين</label>
    <div class="chips" id="fEyes">${EYES.map(x => `<button type="button" class="chip ey-chip${x[0] === formLook.eyes ? ' on' : ''}" data-act="pickEyes" data-v="${x[0]}" title="${esc(x[1])}" aria-label="${esc(x[1])}">${eyeThumb(x[0])}<span>${esc(x[1])}</span></button>`).join('')}</div>
    <label>اللون</label>
    <div class="chips" id="fCol">${COLS.map(c => `<button type="button" class="sw${c === formLook.col ? ' on' : ''}" data-act="pickCol" data-v="${c}" style="background:${c}" aria-label="لون ${c}"></button>`).join('')}</div>
    <label>شكل الوكيل في المكتب (3D)</label>
    <div class="chips" id="fCharTabs" style="margin-bottom:6px">
      <button type="button" class="chip${charTab === 'm' ? ' on' : ''}" data-act="pickCharTab" data-v="m">رجالة</button>
      <button type="button" class="chip${charTab === 'f' ? ' on' : ''}" data-act="pickCharTab" data-v="f">ستات</button>
    </div>
    <p class="muted" id="charNote" style="margin:0 0 6px">${charNote()}</p>
    <div class="chargrid" id="fCharGrid">${charButtons()}</div>
    <label>إيموجي جنب الاسم (اختياري)</label>
    <div class="chips" id="fAv"><button type="button" class="chip av-chip${formLook.av === '' ? ' on' : ''}" data-act="pickAv" data-v="">بدون</button>${LOOKS.map(e => `<button type="button" class="chip av-chip${e === formLook.av ? ' on' : ''}" data-act="pickAv" data-v="${e}">${e}</button>`).join('')}</div>
    <label>التخصص</label><input id="fRole" value="${esc(a.role)}" placeholder="مثلاً: كتابة إعلانات">
    <label>الصوت (أصوات جهازك المجانية، أو أصوات Gemini من جوجل)</label>
    <input id="fVoice" type="hidden" value="${esc(a.voice || '')}">
    <div class="chips" id="fVSrc" style="margin-bottom:8px">
      <button type="button" class="chip${vFilter === 'all' ? ' on' : ''}" data-act="pickVSrc" data-v="all">الكل <b class="vnum">${vcAll.free + vcAll.paid}</b></button>
      <button type="button" class="chip${vFilter === 'free' ? ' on' : ''}" data-act="pickVSrc" data-v="free">مجاني <b class="vnum">${vcAll.free}</b></button>
      <button type="button" class="chip${vFilter === 'paid' ? ' on' : ''}" data-act="pickVSrc" data-v="paid">بالرصيد <b class="vnum">${vcAll.paid}</b></button>
    </div>
    <div id="fVoiceList" class="vlist">${voiceRows(a.voice || '')}</div>
    <p class="muted" id="fVoiceNote" style="margin:6px 0 0">${voiceNote()}</p>
    <label>نبرة الصوت: <b id="fPitchVal">${pitch.toFixed(2)}</b></label>
    <input id="fPitch" type="range" min="0.6" max="1.4" step="0.05" value="${pitch}" style="padding:0">
    <div class="row" style="margin-top:10px"><button type="button" data-act="tryVoice">🔊 جرّب الصوت</button></div>
    <label>التعليمات (الدور)</label><textarea id="fIns" style="min-height:150px" placeholder="إنت مين، بتشتغل إزاي، إيه الممنوع، شكل المخرج...">${esc(a.instructions)}</textarea>
    <div class="row" style="margin-top:14px"><button class="primary" data-act="saveAgent" data-id="${a.id || ''}">حفظ</button><button data-act="close">إلغاء</button>${a.id ? '<button class="danger" data-act="delAgent" data-id="' + a.id + '">حذف</button>' : ''}</div>`);
  watchVoices();   /* دايماً: لازم نجيب أصوات Gemini حتى لو أصوات الجهاز موجودة */
  setTimeout(paintCharPrev, 80);
}
function taskForm(t, agentId) {
  if (!pagents().length) return toast('أضف وكيل الأول');
  t = t || { title: '', details: '', agentId: agentId || pagents()[0].id, needsApproval: false, target: '', when: '' };
  attState = t.att && t.att.text ? { name: t.att.name, text: t.att.text, chars: t.att.chars || t.att.text.length, truncated: !!t.att.truncated } : null;
  attBusy = false;
  openSheet(`<h2>${t.id ? 'تعديل مهمة' : 'مهمة جديدة'}</h2>
    <label>العنوان</label><input id="tTitle" value="${esc(t.title)}">
    <label>التفاصيل</label>
    <div class="attach-row"><textarea id="tDet">${esc(t.details)}</textarea><button type="button" class="attach-btn" data-act="pickFile" title="إرفاق ملف (PDF / Word / TXT / CSV / MD)" aria-label="إرفاق ملف">📎</button></div>
    <input id="tFile" type="file" accept=".pdf,.docx,.txt,.csv,.md" style="display:none">
    <div id="tChip" class="file-chip hidden"></div>
    <p class="muted" style="margin:6px 0 0">ملف واحد: PDF أو Word (docx) أو TXT أو CSV أو MD — بيتقرأ على جهازك وبيتبعت مع المهمة.</p>
    <label>الوكيل</label><select id="tAgent">${pagents().map(a => `<option value="${a.id}" ${a.id === t.agentId ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select>
    <label><input type="checkbox" id="tAppr" style="width:auto" ${t.needsApproval ? 'checked' : ''}> مخرج حساس (حزمة نشر): يحتاج موافقتي قبل الاعتماد</label>
    <label>الحساب المقصود (اختياري)</label><input id="tTarget" value="${esc(t.target || '')}" placeholder="مثلاً: صفحة فيسبوك سوشي أول مرة">
    <label>الموعد المقترح (اختياري)</label><input id="tWhen" value="${esc(t.when || '')}" placeholder="مثلاً: الخميس 8 مساءً">
    <div class="row" style="margin-top:14px"><button class="primary" data-act="saveTask" data-id="${t.id || ''}">حفظ</button><button data-act="close">إلغاء</button></div>`);
  renderAttChip();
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
  const hasTable = mdTables(t.output || '').length > 0;
  const hasHeads = replyBlocks(t.output || '').some(b => b.t === 'h');
  openSheet(`<div class="row between"><h2>${esc(t.title)}</h2>${badge(t.status)}</div>
    <div class="muted row" style="gap:8px">${a ? avHTML(a, 26) : ''}<span>${a ? esc(a.name) : 'وكيل محذوف'}${t.target ? ' • الحساب: ' + esc(t.target) : ''}${t.when ? ' • الموعد: ' + esc(t.when) : ''}${t.att ? ' • 📎 ' + esc(t.att.name) : ''}</span></div>
    ${t.details ? `<p>${esc(t.details).replace(/\n/g, '<br>')}</p>` : ''}
    ${t.error ? `<div class="err">${esc(t.error)}</div>` : ''}
    ${t.output ? `<div class="row between" style="margin-top:10px"><span class="muted">رد الوكيل</span><div class="row" style="gap:6px"><button data-act="speak" data-id="${t.id}" style="font-size:13px;padding:4px 10px">🔊 اسمع</button><span class="exp" role="group" aria-label="تصدير الرد"><button data-act="exportPdf" data-id="${t.id}" title="تصدير PDF">PDF</button><button data-act="exportWord" data-id="${t.id}" title="تصدير Word">Word</button><button data-act="exportCsv" data-id="${t.id}" class="${hasTable ? '' : 'off'}" aria-disabled="${hasTable ? 'false' : 'true'}" title="${hasTable ? 'تصدير الجدول كـCSV' : 'CSV محتاج جدول في الرد'}">CSV</button><button data-act="exportPptx" data-id="${t.id}" class="${hasHeads ? '' : 'off'}" aria-disabled="${hasHeads ? 'false' : 'true'}" title="${hasHeads ? 'تصدير PowerPoint' : 'PowerPoint محتاج عناوين في الرد'}">PowerPoint</button><button data-gact="gExport" data-id="${t.id}" title="تصدير لدرايف (Google Doc أو Sheet)">Drive</button></span></div></div><div class="output md" dir="auto">${replyToHTML(t.output)}</div>` : ''}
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
function saveBlob(name, blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
async function copyText(txt) {
  try { await navigator.clipboard.writeText(txt); toast('اتنسخ'); } catch (e) { toast('تعذر النسخ تلقائياً'); }
}
const val = id => ($('#' + id) || {}).value || '';

/* ---------- تصدير رد الوكيل: PDF (طباعة المتصفح) و Word (docx) ---------- */
const DOCX_CDN = 'https://cdn.jsdelivr.net/npm/docx@8/build/index.umd.js';
let docxLoad = null;

function loadDocx() {
  if (window.docx) return Promise.resolve(window.docx);
  if (docxLoad) return docxLoad;
  docxLoad = new Promise((resolve, reject) => {
    const sc = document.createElement('script');
    sc.src = DOCX_CDN; sc.async = true;
    sc.onload = () => window.docx ? resolve(window.docx) : reject(new Error('مكتبة docx مش موجودة'));
    sc.onerror = () => reject(new Error('تعذر تحميل مكتبة docx'));
    document.head.appendChild(sc);
    setTimeout(() => { if (!window.docx) reject(new Error('مكتبة docx اتأخرت')); }, 12000);
  }).catch(e => { docxLoad = null; throw e; });
  return docxLoad;
}

function slugName(s, max) {
  const clean = String(s == null ? '' : s).replace(/[\\/:*?"<>|]+/g, ' ').replace(/[\s.]+/g, '-').replace(/^-+|-+$/g, '');
  return (clean || 'mono').slice(0, max || 40);
}
function exportName(t, ext) {
  const a = agent(t.agentId, t.pid) || {};
  const d = new Date(), p = n => String(n).padStart(2, '0');
  return slugName(a.name || 'MONO', 28) + '-' + d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + '.' + ext;
}
function exportMeta(t, a) {
  const p = S.projects.find(x => x.id === t.pid) || proj();
  return [a && a.name ? 'الوكيل: ' + a.name : '', p ? 'المشروع: ' + p.name : '', fmt(Date.now())].filter(Boolean).join(' • ');
}

/* ماركداون الرد ← بلوكات: عنوان / فقرة / بند / جدول / خط فاصل.
   الموديلات بيكتبوا العناوين بطريقتين: # أو سطر كله عريض (**العنوان**)، والاتنين بيتعاملوا كعنوان
   عشان العرض والتصدير يبقوا متسقين. */
const MD_BOLD_HEAD = /^(?:\*\*|__)([^*_|]{1,90}?)(?:\*\*|__)[ \t]*[:：]?$/;
function mdHeadLine(line) {
  let m;
  if ((m = line.match(/^(#{1,6})\s+(.+)$/))) return { level: Math.min(m[1].length, 3), text: m[2].trim() };
  if ((m = line.match(MD_BOLD_HEAD))) {
    const txt = m[1].trim().replace(/[:：]$/, '').trim();
    if (txt) return { level: 3, text: txt };
  }
  return null;
}
function replyBlocks(text) {
  const blocks = [], lines = String(text == null ? '' : text).replace(/\r\n?/g, '\n').split('\n');
  let para = [];
  const flush = () => { if (para.length) { blocks.push({ t: 'p', text: para.join('\n') }); para = []; } };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(/[ \t]+$/, '');
    let m;
    /* جدول ماركداون: سطر فيه | وخاناته 2 على الأقل، وبعده سطر فاصل */
    if (line.indexOf('|') !== -1 && i + 1 < lines.length && mdSepLine(lines[i + 1])) {
      const rows = [mdSplitRow(line)];
      let j = i + 2;
      while (j < lines.length && lines[j].indexOf('|') !== -1 && lines[j].trim()) { rows.push(mdSplitRow(lines[j])); j++; }
      if (rows.length > 1 && rows[0].length > 1) { flush(); blocks.push({ t: 'table', rows }); i = j - 1; continue; }
    }
    if (/^[ \t]*([-*_])\1{2,}[ \t]*$/.test(line)) { flush(); blocks.push({ t: 'hr' }); continue; }
    if ((m = mdHeadLine(line))) { flush(); blocks.push({ t: 'h', level: m.level, text: m.text }); continue; }
    if ((m = line.match(/^[ \t]*[-*•+][ \t]+(.+)$/))) { flush(); blocks.push({ t: 'li', text: m[1] }); continue; }
    if ((m = line.match(/^[ \t]*(\d{1,3})[.)][ \t]+(.+)$/))) { flush(); blocks.push({ t: 'li', num: true, mark: m[1] + '.', text: m[2] }); continue; }
    if (!line.trim()) { flush(); continue; }
    para.push(line);
  }
  flush();
  return blocks;
}
/* تنسيق جوه السطر: كود، عريض، شطب، مائل، لينك — وأي نجوم زيادة بتتشال عشان ما تظهرش في الرد */
function inlineFmt(s) {
  let out = esc(s);
  out = out.replace(/`([^`\n]+)`/g, '<code>$1</code>');
  out = out.replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/(^|[\s(])__(?=\S)([\s\S]*?\S)__(?=$|[\s).،؛:!؟])/g, '$1<strong>$2</strong>');
  out = out.replace(/~~(?=\S)([\s\S]*?\S)~~/g, '<del>$1</del>');
  out = out.replace(/(^|[\s(«"\u060C])\*(?=\S)([^*\n]+?)\*(?=$|[\s)»"\u060C.:!?،؛])/g, '$1<em>$2</em>');
  out = out.replace(/\[([^\]\n]{1,120})\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  out = out.replace(/\*\*/g, '').replace(/~~/g, '');
  return out;
}
function mdTableHTML(rows) {
  if (!rows || !rows.length) return '';
  const head = rows[0], body = rows.slice(1);
  return '<div class="md-tablewrap"><table><thead><tr>' + head.map(c => '<th>' + inlineFmt(c) + '</th>').join('') + '</tr></thead><tbody>'
    + body.map(r => '<tr>' + r.map(c => '<td>' + inlineFmt(c) + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>';
}
function replyToHTML(text) {
  let out = '', list = '';
  const closeList = () => { if (list) { out += '</' + list + '>'; list = ''; } };
  const openList = kind => { if (list !== kind) { closeList(); out += '<' + kind + '>'; list = kind; } };
  replyBlocks(text).forEach(b => {
    if (b.t === 'h') { closeList(); const lv = Math.min(Math.max(b.level || 3, 1), 3); out += '<h' + lv + '>' + inlineFmt(b.text) + '</h' + lv + '>'; return; }
    if (b.t === 'hr') { closeList(); out += '<hr>'; return; }
    if (b.t === 'table') { closeList(); out += mdTableHTML(b.rows); return; }
    if (b.t === 'li') { openList(b.num ? 'ol' : 'ul'); out += '<li>' + inlineFmt(b.text) + '</li>'; return; }
    closeList();
    out += '<p>' + b.text.split('\n').map(inlineFmt).join('<br>') + '</p>';
  });
  closeList();
  return out;
}

/* PDF: صفحة طباعة نضيفة A4 بخط Cairo واتجاه RTL، والمتصفح هو اللي بيشكّل العربي */
function printDocHTML(t, a) {
  const base = location.href.replace(/[^/]*$/, '');
  const face = file => "@font-face{font-family:'Cairo';font-style:normal;font-weight:400 700;font-display:swap;src:url('" + base + 'fonts/' + file + "') format('woff2')}";
  const title = t.title || 'رد الوكيل';
  return `<!doctype html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<style>
${face('cairo-arabic.woff2')}
${face('cairo-latin.woff2')}
@page{size:A4;margin:18mm 16mm}
html{background:#eef1f6}
body{margin:0;background:#eef1f6;color:#111827;direction:rtl;text-align:right;-webkit-text-size-adjust:100%;text-size-adjust:100%;font-family:'Cairo','Tajawal',system-ui,'Segoe UI',Tahoma,Arial,sans-serif;font-size:12.5pt;line-height:1.95}
.page{background:#fff;width:210mm;min-height:297mm;box-sizing:border-box;margin:18px auto;padding:18mm 16mm;box-shadow:0 3px 18px rgba(15,23,42,.18)}
.head{border-bottom:1px solid #d8dee9;padding-bottom:10px;margin-bottom:18px}
.head .t{font-size:14pt;font-weight:700;line-height:1.6}
.head .m{color:#64748b;font-size:10.5pt;margin-top:4px}
h1,h2,h3{margin:20px 0 8px;line-height:1.5}
h1{font-size:19pt}h2{font-size:16pt}h3{font-size:13.5pt}
p{margin:0 0 10px}
ul{margin:0 0 10px;padding-inline-start:1.5em}
li{margin:0 0 5px}
p.num{margin:0 0 5px;padding-inline-start:1.2em}
.foot{margin-top:26px;border-top:1px solid #d8dee9;padding-top:8px;color:#64748b;font-size:10pt}
.bar{position:fixed;inset-inline:0;bottom:0;display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:center;padding:10px;background:#0B1512;color:#fff;font-size:13px}
.bar button{font:inherit;padding:8px 18px;border:0;border-radius:8px;background:#2563EB;color:#fff;cursor:pointer}
@media print{html,body{background:#fff}.page{width:auto;min-height:0;margin:0;padding:0;box-shadow:none}.bar{display:none}}
</style></head>
<body>
<div class="page">
<div class="head"><div class="t">${esc(title)}</div><div class="m">${esc(exportMeta(t, a))}</div></div>
${replyToHTML(exportBody(t))}
<div class="foot">MONO</div>
</div>
<div class="bar"><span>شكل الطباعة — لو مظهرش مربع الحوار اضغط:</span><button onclick="window.print()">طباعة / حفظ PDF</button></div>
</body></html>`;
}

/* شكل الطباعة الاحتياطي: لو المكتبات مش راضية تتحمّل (نت واقف) بنفتح صفحة الطباعة زي الأول */
function exportPDFPrint(t, a) {
  if (!t) return;
  const w = window.open('', '_blank');
  if (!w) return toast('المتصفح منع فتح نافذة الطباعة. اسمح بالنوافذ المنبثقة وجرب تاني.');
  try { w.document.open(); w.document.write(printDocHTML(t, a)); w.document.close(); }
  catch (e) { toast('تعذر فتح شكل الطباعة'); return; }
  const go = () => { try { w.focus(); w.print(); } catch (e) {} };
  if (w.document.fonts && w.document.fonts.ready) {
    w.document.fonts.ready.then(() => setTimeout(go, 150)).catch(() => setTimeout(go, 400));
  } else setTimeout(go, 600);
}

/* ---------- سطر الترحيب: جزء من الواجهة، مش من الرد ----------
   الموديل بيبدأ كل رد بسطر الترحيب، وده مكانه في الشاشة مش في الملف اللي المستخدم بيبعته لحد. */
const GREET_RE = /^[\s\u200e\u200f]*[أاإآ]زيك\s+يا\s+مارو[\s\S]*$/;
function exportBody(t) {
  const lines = String((t && t.output) || '').replace(/\r\n?/g, '\n').split('\n');
  let i = 0;
  while (i < lines.length) {
    const line = lines[i].trim();
    if (!line) { i++; continue; }
    if (GREET_RE.test(lines[i])) { i++; continue; }
    break;
  }
  return lines.slice(i).join('\n').replace(/^[\s]+/, '');
}

/* ---------- PDF: ملف بينزل على الموبايل فعلاً، وبنلفّ السطور بنفسنا ----------
   ليه مش html2canvas؟ لأنه بيرسم النص من تخطيط المتصفح. وChrome على أندرويد بيعمل
   "font boosting" جوه أي بلوك أعرض من الشاشة (والـPDF عرضه 688px جوه شاشة 412px)،
   فبيكبّر الخط ويزوّد المسافات بين الكلمات عشان يحافظ على أماكن قطع السطور — والنتيجة
   عربي ممدود وسطر واحد طويل. هنا بنقيس كل كلمة بالكانفس وبنقطّع السطور بنفسنا،
   وكل سطر بيترسم بعرضه الطبيعي ومحاذي لليمين، فمفيش تمديد ومفيش سطر بيخرج بره الصفحة. */
const JSPDF_CDN = 'https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js';
const PDF_W = 688;      /* عرض المحتوى: 182mm عند 96dpi */
const PDF_H = 1016;     /* ارتفاع المحتوى: 269mm */
const PDF_SCALE = 2;    /* دقة الرسم: 192dpi */
const PDF_FONT = 'Cairo,"Tajawal",Tahoma,Arial,sans-serif';
const PDF_INK = '#111827', PDF_MUTED = '#64748B', PDF_RULE = '#D8DEE9', PDF_CELL = '#CBD5E1';
const PDF_RTL = /[\u0591-\u07FF\u08A0-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;
let jspdfLoad = null, pdfMctx = null, pdfBusy = false;

function loadJsPdf() {
  const got = () => (window.jspdf && window.jspdf.jsPDF) || window.jsPDF;
  if (got()) return Promise.resolve(got());
  if (!jspdfLoad) jspdfLoad = loadScript(JSPDF_CDN, 20000)
    .then(() => { if (!got()) throw new Error('مكتبة PDF مش موجودة'); return got(); })
    .catch(e => { jspdfLoad = null; throw e; });
  return jspdfLoad;
}
/* الخط لازم يكون متحمّل قبل القياس، وإلا الكلمات بتتقاس بخط تاني والعرض يطلع غلط */
async function pdfEnsureFonts() {
  if (!document.fonts || !document.fonts.load) return;
  const sample = 'ابجد هوّز طيبة 0123 Marketing';
  try {
    await Promise.all([
      document.fonts.load('400 15px Cairo', sample),
      document.fonts.load('700 15px Cairo', sample)
    ]);
  } catch (e) {}
}
function pdfCtx() {
  if (!pdfMctx) { const c = document.createElement('canvas'); c.width = 8; c.height = 8; pdfMctx = c.getContext('2d'); }
  return pdfMctx;
}
function pdfFont(st) {
  const fam = st.code ? 'ui-monospace,SFMono-Regular,Menlo,monospace' : PDF_FONT;
  return (st.italic ? 'italic ' : '') + (st.bold ? '700 ' : '400 ') + (st.size || 15) + 'px ' + fam;
}
function pdfMeasure(text, st) { const c = pdfCtx(); c.font = pdfFont(st); return c.measureText(text).width; }

/* ماركداون السطر ← أجزاء بأسلوب (عريض/مائل/كود/لينك) */
function pdfStyledRuns(text) {
  const s = String(text == null ? '' : text), out = [];
  const re = /(\*\*|__)([\s\S]*?)\1|`([^`]*)`|~~([\s\S]*?)~~|\[([^\]\n]{1,160})\]\((https?:\/\/[^)\s]+)\)|\*([^*\n]+)\*/g;
  let last = 0, m;
  while ((m = re.exec(s))) {
    if (m.index > last) out.push({ text: s.slice(last, m.index) });
    if (m[2] != null) out.push({ text: m[2], bold: true });
    else if (m[3] != null) out.push({ text: m[3], code: true });
    else if (m[4] != null) out.push({ text: m[4] });
    else if (m[5] != null) out.push({ text: m[5] });
    else if (m[7] != null) out.push({ text: m[7], italic: true });
    last = re.lastIndex;
  }
  if (last < s.length) out.push({ text: s.slice(last) });
  return out.filter(r => r.text !== '');
}
/* كل جزء ← مقاطع باتجاه واحد (عربي / لاتيني)، والحروف المحايدة بتلتصق باللي قبلها
   عشان كلمة زي "Hook" أو رقم زي "٢٥" تترسم كوحدة واحدة مش كلمة كلمة */
function pdfDirSegs(runs) {
  const out = [];
  runs.forEach(r => {
    const t = r.text;
    let cur = '', dir = null;
    const push = () => { if (cur) { out.push({ text: cur, dir: dir || 'rtl', bold: r.bold, italic: r.italic, code: r.code }); cur = ''; dir = null; } };
    for (let i = 0; i < t.length; i++) {
      const ch = t[i];
      const d = PDF_RTL.test(ch) ? 'rtl' : /[A-Za-z]/.test(ch) ? 'ltr' : '';
      if (!d) { cur += ch; continue; }
      if (dir && d !== dir) push();
      dir = d; cur += ch;
    }
    push();
  });
  return out;
}
/* المقاطع ← وحدات قابلة للّف: الكلمة العربية وحدها، والجملة اللاتينية كوحدة واحدة
   (لو فرّقناها كلمة كلمة، ترتيب الكلمات اللاتينية بيتعكس) */
function pdfUnits(text, base, maxW) {
  const st0 = { size: base.size || 15, bold: !!base.bold, italic: !!base.italic, color: base.color || PDF_INK };
  const units = [];
  pdfDirSegs(pdfStyledRuns(text)).forEach(sg => {
    const st = { size: st0.size, bold: st0.bold || !!sg.bold, italic: st0.italic || !!sg.italic, code: !!sg.code, color: st0.color };
    const words = sg.text.split(/[ \t\u00a0]+/).filter(Boolean);
    if (!words.length) return;
    if (sg.dir === 'ltr' && words.length > 1) {
      const phrase = words.join(' ');
      const w = pdfMeasure(phrase, st);
      if (w <= maxW) { units.push({ text: phrase, st: st, w: w }); return; }
    }
    words.forEach(wd => units.push({ text: wd, st: st, w: pdfMeasure(wd, st) }));
  });
  return units;
}
/* كلمة واحدة أعرض من السطر (لينك طويل) بتتقطّع بالحرف */
function pdfSplitWide(units, maxW) {
  const out = [];
  units.forEach(u => {
    if (u.w <= maxW) { out.push(u); return; }
    let buf = '', bw = 0;
    for (let i = 0; i < u.text.length; i++) {
      const cw = pdfMeasure(u.text[i], u.st);
      if (bw + cw > maxW && buf) { out.push({ text: buf, st: u.st, w: bw }); buf = ''; bw = 0; }
      buf += u.text[i]; bw += cw;
    }
    if (buf) out.push({ text: buf, st: u.st, w: bw });
  });
  return out;
}
function pdfWrap(units, maxW) {
  const list = pdfSplitWide(units, maxW), lines = [];
  let cur = [], w = 0;
  list.forEach(u => {
    const sp = cur.length ? pdfMeasure(' ', u.st) : 0;
    if (cur.length && w + sp + u.w > maxW + 0.5) { lines.push(cur); cur = []; w = 0; }
    w += (cur.length ? pdfMeasure(' ', u.st) : 0) + u.w;
    cur.push(u);
  });
  if (cur.length) lines.push(cur);
  return lines;
}
/* سطر واحد: بنمشي على الوحدات بترتيبها المنطقي من اليمين للشمال، كل وحدة بخطها */
function pdfDrawLine(c, units, right, y, st) {
  let x = right;
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (i) x -= pdfMeasure(' ', u.st);
    x -= u.w;
    c.font = pdfFont(u.st);
    c.fillStyle = (u.st && u.st.color) || PDF_INK;
    c.textAlign = 'left';
    c.textBaseline = 'middle';
    c.fillText(u.text, x, y);
  }
}

/* الرد ← عناصر بترتيب الصفحة: كل سطر/صف عنصر بارتفاعه، والصفحات بتتقسم على حدودها */
function pdfBodyItems(t, a) {
  const items = [];
  let first = true;
  const push = it => { items.push(it); first = false; };

  const titleSt = { size: 20, bold: true, color: PDF_INK };
  pdfWrap(pdfUnits(t.title || 'رد الوكيل', titleSt, PDF_W), PDF_W).forEach(ln => {
    push({ h: 30, gap: 0, keep: true, draw: (c, y) => pdfDrawLine(c, ln, PDF_W, y + 15, titleSt) });
  });
  const metaSt = { size: 12, color: PDF_MUTED };
  pdfWrap(pdfUnits(exportMeta(t, a), metaSt, PDF_W), PDF_W).forEach(ln => {
    push({ h: 18, gap: 4, draw: (c, y) => pdfDrawLine(c, ln, PDF_W, y + 9, metaSt) });
  });
  push({ h: 18, gap: 6, draw: (c, y) => { c.strokeStyle = PDF_RULE; c.lineWidth = 1; c.beginPath(); c.moveTo(0, y + 9.5); c.lineTo(PDF_W, y + 9.5); c.stroke(); } });

  replyBlocks(exportBody(t)).forEach(b => {
    if (b.t === 'h') {
      const size = b.level === 1 ? 21 : b.level === 2 ? 19 : 17;
      const st = { size: size, bold: true, color: PDF_INK };
      const lh = Math.round(size * 1.55);
      const lines = pdfWrap(pdfUnits(b.text, st, PDF_W), PDF_W);
      lines.forEach((ln, i) => push({ h: lh, gap: i ? 0 : 18, keep: true, draw: (c, y) => pdfDrawLine(c, ln, PDF_W, y + lh / 2, st) }));
      if (lines.length) push({ h: 4, gap: 0, draw: () => {} });
      return;
    }
    if (b.t === 'hr') {
      push({ h: 16, gap: 12, draw: (c, y) => { c.strokeStyle = PDF_RULE; c.lineWidth = 1; c.beginPath(); c.moveTo(0, y + 8.5); c.lineTo(PDF_W, y + 8.5); c.stroke(); } });
      return;
    }
    if (b.t === 'table') {
      pdfTableItems(b.rows).forEach(it => push(it));
      return;
    }
    if (b.t === 'li') {
      const st = { size: 15, color: PDF_INK };
      const lh = 27, indent = 24;
      const lines = pdfWrap(pdfUnits(b.text, st, PDF_W - indent), PDF_W - indent);
      const mk = b.num ? (b.mark || '1.') : '•';
      lines.forEach((ln, i) => push({
        h: lh, gap: i ? 0 : 7,
        draw: (c, y) => {
          if (!i) {
            c.font = pdfFont({ size: 15, bold: true }); c.fillStyle = PDF_INK;
            c.textAlign = 'right'; c.textBaseline = 'middle'; c.fillText(mk, PDF_W, y + lh / 2);
          }
          pdfDrawLine(c, ln, PDF_W - indent, y + lh / 2, st);
        }
      }));
      return;
    }
    const st = { size: 15, color: PDF_INK };
    const lh = 28;
    b.text.split('\n').forEach(part => {
      pdfWrap(pdfUnits(part, st, PDF_W), PDF_W).forEach((ln, i) => push({
        h: lh, gap: i ? 0 : 11,
        draw: (c, y) => pdfDrawLine(c, ln, PDF_W, y + lh / 2, st)
      }));
    });
  });
  return items;
}
/* الجدول: أعمدة بترتيب من اليمين للشمال، وكل خلية بتتلفّ جوه عمودها */
function pdfTableItems(rows) {
  const items = [];
  if (!rows || !rows.length) return items;
  const cols = rows.reduce((m, r) => Math.max(m, r.length), 0);
  const padX = 8, padY = 7, lh = 18;
  const cellSt = { size: 13, color: PDF_INK };
  const nat = new Array(cols).fill(56);
  rows.forEach(r => {
    for (let i = 0; i < cols; i++) {
      const txt = String(r[i] == null ? '' : r[i]);
      nat[i] = Math.max(nat[i], Math.min(pdfMeasure(txt, cellSt), 200) + padX * 2);
    }
  });
  let total = nat.reduce((s, x) => s + x, 0), widths;
  if (total > PDF_W) widths = nat.map(x => x * PDF_W / total);
  else { const extra = (PDF_W - total) / cols; widths = nat.map(x => x + extra); }
  const xOf = new Array(cols); let acc = 0;
  for (let i = 0; i < cols; i++) { xOf[i] = PDF_W - acc - widths[i]; acc += widths[i]; }   /* العمود الأول على اليمين */

  const cellLines = rows.map((r, ri) => {
    const st = { size: 13, bold: ri === 0, color: PDF_INK };
    const out = [];
    for (let i = 0; i < cols; i++) out.push(pdfWrap(pdfUnits(String(r[i] == null ? '' : r[i]), st, widths[i] - padX * 2), widths[i] - padX * 2));
    return out;
  });
  const rowH = cellLines.map(cl => Math.max.apply(null, cl.map(l => Math.max(1, l.length))) * lh + padY * 2);

  pushTableRow(items, rows.length, (ri, c, y) => {
    const h = rowH[ri];
    for (let i = 0; i < cols; i++) {
      const x = xOf[i], w = widths[i];
      if (ri === 0) { c.fillStyle = '#F1F5F9'; c.fillRect(x, y, w, h); }
      c.strokeStyle = PDF_CELL; c.lineWidth = 1;
      c.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
      const st = { size: 13, bold: ri === 0, color: PDF_INK };
      cellLines[ri][i].forEach((ln, li) => pdfDrawLine(c, ln, x + w - padX, y + padY + lh / 2 + li * lh, st));
    }
  }, rowH);
  return items;

  function pushTableRow(list, n, drawRow, heights) {
    for (let ri = 0; ri < n; ri++) {
      list.push({ h: heights[ri], gap: ri === 0 ? 14 : 0, keep: ri === 0, draw: (c, y) => drawRow(ri, c, y) });
    }
    list.push({ h: 12, gap: 0, draw: () => {} });
  }
}

function pdfPages(t, a) {
  const items = pdfBodyItems(t, a);
  const pages = []; let cur = [], used = 0;
  items.forEach(it => {
    const gap = cur.length ? (it.gap || 0) : 0;
    if (cur.length && used + gap + it.h > PDF_H) {
      const carry = [];
      while (cur.length > 1 && cur[cur.length - 1].keep) carry.unshift(cur.pop());
      pages.push(cur);
      cur = carry.slice();
      used = carry.reduce((s, x) => s + x.h + (x.gap || 0), 0);
    }
    used += (cur.length ? (it.gap || 0) : 0) + it.h;
    cur.push(it);
  });
  if (cur.length) pages.push(cur);
  return pages;
}
function pdfRenderPage(pageItems) {
  const c = document.createElement('canvas');
  c.width = PDF_W * PDF_SCALE; c.height = PDF_H * PDF_SCALE;
  const g = c.getContext('2d');
  g.scale(PDF_SCALE, PDF_SCALE);
  g.fillStyle = '#FFFFFF'; g.fillRect(0, 0, PDF_W, PDF_H);
  g.direction = 'rtl';
  let y = 0;
  pageItems.forEach(it => { y += it.gap || 0; it.draw(g, y, PDF_W); y += it.h; });
  return c;
}
async function buildPdfBlob(t, a) {
  const JsPDF = await loadJsPdf();
  await pdfEnsureFonts();
  const pages = pdfPages(t, a);
  if (!pages.length) throw new Error('مفيش محتوى');
  const pdf = new JsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait', compress: true });
  for (let i = 0; i < pages.length; i++) {
    const canvas = pdfRenderPage(pages[i]);
    const img = canvas.toDataURL('image/jpeg', 0.94);
    if (i) pdf.addPage();
    pdf.addImage(img, 'JPEG', 14, 14, 182, 269);
    pdf.setFontSize(8); pdf.setTextColor(120);
    pdf.text('MONO  ' + (i + 1) + ' / ' + pages.length, 196, 289, { align: 'right' });
  }
  return pdf.output('blob');
}

async function exportPDF(id) {
  const t = task(id); if (!t) return;
  if (!(t.output || '').trim()) return toast('مفيش رد يتصدّر');
  if (pdfBusy) return toast('بجهّز ملف PDF… استنى ثانية');
  const a = agent(t.agentId, t.pid);
  pdfBusy = true;
  toast('بجهّز ملف PDF…');
  try {
    saveBlob(exportName(t, 'pdf'), await buildPdfBlob(t, a));
    toast('ملف PDF اتنزّل ✓');
    logEvt('تصدير PDF', t.title, true, a ? a.name : '');
  } catch (e) {
    const why = (e && e.message) ? e.message : 'خطأ غير معروف';
    toast('تعذر تجهيز PDF (' + why + ') — فتحت شكل الطباعة');
    logEvt('تصدير PDF (طباعة)', t.title + ' — ' + why, false, a ? a.name : '');
    exportPDFPrint(t, a);
  } finally { pdfBusy = false; }
}

/* Word: docx حقيقي بـRTL وخط Cairo من مكتبة docx على CDN، ولو فشلت ← HTML .doc */
async function buildDocxBlob(t, a) {
  const d = await loadDocx();
  const { Document, Packer, Paragraph, TextRun, AlignmentType } = d;
  const paraOpts = extra => Object.assign({ bidirectional: true, alignment: AlignmentType.RIGHT, spacing: { line: 360, after: 140 } }, extra || {});
  const run = (txt, extra) => new TextRun(Object.assign({ text: String(txt == null ? '' : txt), font: 'Cairo', rightToLeft: true, size: 24 }, extra || {}));
  const para = (txt, extra, runExtra) => new Paragraph(paraOpts(Object.assign({ children: [run(txt, runExtra)] }, extra || {})));
  const plain = txt => String(txt == null ? '' : txt).replace(/\*\*/g, '');
  const boldRuns = (txt, extra) => {
    const parts = String(txt == null ? '' : txt).split(/\*\*([^*]+)\*\*/);
    return parts.map((p, i) => ({ text: p, bold: i % 2 === 1 })).filter(x => x.text)
      .map(x => run(x.text, Object.assign({}, x.bold ? { bold: true } : {}, extra || {})));
  };
  const children = [];
  children.push(para(plain(t.title || 'رد الوكيل'), { spacing: { line: 360, after: 60 } }, { bold: true, size: 30 }));
  children.push(para(exportMeta(t, a), { spacing: { line: 320, after: 260 } }, { size: 19, color: '64748B' }));
  replyBlocks(exportBody(t)).forEach(b => {
    if (b.t === 'h') {
      const size = b.level === 1 ? 32 : b.level === 2 ? 28 : 25;
      children.push(para(plain(b.text), { spacing: { before: 240, after: 120, line: 360 } }, { bold: true, size }));
      return;
    }
    if (b.t === 'li') {
      children.push(para((b.mark ? b.mark + ' ' : '• ') + plain(b.text), b.mark ? {} : {}));
      return;
    }
    if (b.t === 'hr') return;
    if (b.t === 'table') {
      b.rows.forEach((r, ri) => children.push(para(r.map(c => plain(c)).join('  •  '), {}, ri === 0 ? { bold: true } : {})));
      return;
    }
    const runs = [];
    b.text.split('\n').forEach((ln, li) => {
      boldRuns(ln).forEach((r, ri) => {
        if (li > 0 && ri === 0) r.break = 1;
        runs.push(r);
      });
    });
    children.push(new Paragraph(paraOpts({ children: runs })));
  });
  const doc = new Document({
    styles: {
      default: {
        document: {
          run: { font: 'Cairo', size: 24, rightToLeft: true },
          paragraph: { bidirectional: true, alignment: AlignmentType.RIGHT, spacing: { line: 360, after: 140 } }
        }
      }
    },
    sections: [{ properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1134, right: 1134, bottom: 1134, left: 1134 } } }, children }]
  });
  return Packer.toBlob(doc);
}

function wordHTMLDoc(t, a) {
  return '<!doctype html><html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40" dir="rtl" lang="ar"><head><meta charset="utf-8"><title>'
    + esc(t.title || 'رد الوكيل') + '</title><style>@page{size:A4;margin:18mm 16mm}body{font-family:Cairo,"Segoe UI",Tahoma,Arial,sans-serif;direction:rtl;text-align:right;font-size:12pt;line-height:1.9;color:#111}h1{font-size:16pt}h2{font-size:14pt}h3{font-size:12.5pt}.m{color:#64748b;font-size:10pt;border-bottom:1px solid #ccc;padding-bottom:6px;margin-bottom:12px}</style></head><body dir="rtl">'
    + '<h1>' + esc(t.title || 'رد الوكيل') + '</h1><div class="m">' + esc(exportMeta(t, a)) + '</div>' + replyToHTML(exportBody(t)) + '</body></html>';
}

async function exportWord(id) {
  const t = task(id); if (!t) return;
  if (!(t.output || '').trim()) return toast('مفيش رد يتصدّر');
  const a = agent(t.agentId, t.pid);
  const name = exportName(t, 'docx');
  if (!window.docx) toast('بجهّز ملف Word…');
  try {
    saveBlob(name, await buildDocxBlob(t, a));
    logEvt('تصدير Word', t.title, true, a ? a.name : '');
  } catch (e) {
    saveBlob(name.replace(/\.docx$/, '.doc'), new Blob(['\ufeff', wordHTMLDoc(t, a)], { type: 'application/msword;charset=utf-8' }));
    toast('مكتبة Word مش متاحة، اتصدّر كملف Word (HTML)');
    logEvt('تصدير Word (HTML)', t.title + ' — ' + e.message, false, a ? a.name : '');
  }
}

/* ---------- تصدير PowerPoint: pptx حقيقي بمكتبة pptxgenjs (بتتحمّل وقت الاستخدام بس) ---------- */
const PPTX_CDN = 'https://cdn.jsdelivr.net/npm/pptxgenjs@3.12.0/dist/pptxgen.bundle.js';
const PPTX_FONT = 'Cairo';
const PP = { bg: '08110F', card: '101B18', line: '1F2F2A', text: 'E9EFEC', muted: '9AAAA4', white: 'FFFFFF', blue: '2563EB', purple: '1D4ED8' };
let pptxLoad = null;

function loadPptx() {
  if (window.PptxGenJS) return Promise.resolve(window.PptxGenJS);
  if (pptxLoad) return pptxLoad;
  pptxLoad = new Promise((resolve, reject) => {
    const sc = document.createElement('script');
    sc.src = PPTX_CDN; sc.async = true;
    sc.onload = () => window.PptxGenJS ? resolve(window.PptxGenJS) : reject(new Error('مكتبة PowerPoint مش موجودة'));
    sc.onerror = () => reject(new Error('تعذر تحميل مكتبة PowerPoint'));
    document.head.appendChild(sc);
    setTimeout(() => { if (!window.PptxGenJS) reject(new Error('مكتبة PowerPoint اتأخرت')); }, 15000);
  }).catch(e => { pptxLoad = null; throw e; });
  return pptxLoad;
}

/* ماركداون الرد ← بلوكات للسلايدات: عناوين ونقط وجداول (زي replyBlocks + جدول) */
function deckBlocks(text) {
  const lines = String(text == null ? '' : text).replace(/\r\n?/g, '\n').split('\n');
  const out = []; let para = [];
  const flush = () => { if (para.length) { out.push({ t: 'p', text: para.join('\n') }); para = []; } };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(/[ \t]+$/, '');
    let m;
    if (line.indexOf('|') !== -1 && i + 1 < lines.length && mdSepLine(lines[i + 1])) {
      flush();
      const rows = [mdSplitRow(line)];
      i += 2;
      while (i < lines.length && lines[i].indexOf('|') !== -1 && lines[i].trim()) { rows.push(mdSplitRow(lines[i])); i++; }
      i--;
      if (rows.length > 1 && rows[0].length > 1) out.push({ t: 'table', rows });
      continue;
    }
    if (/^[ \t]*([-*_])\1{2,}[ \t]*$/.test(line)) { flush(); continue; }
    if ((m = mdHeadLine(line))) { flush(); out.push({ t: 'h', level: m.level, text: m.text }); continue; }
    if ((m = line.match(/^[ \t]*[-*•+][ \t]+(.+)$/))) { flush(); out.push({ t: 'li', text: m[1] }); continue; }
    if ((m = line.match(/^[ \t]*(\d{1,2})[.)][ \t]+(.+)$/))) { flush(); out.push({ t: 'li', num: true, text: m[2] }); continue; }
    if (!line.trim()) { flush(); continue; }
    para.push(line);
  }
  flush();
  return out;
}

/* نص نضيف للسلايد: من غير رموز الماركداون، وبخط واحد (تقسيم العربي لأجزاء بيكسر توصيل الحروف) */
function deckPlain(s) {
  return String(s == null ? '' : s)
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1')
    .replace(/^[ \t]*#{1,6}[ \t]+/gm, '')
    .replace(/^[ \t]*[-*•+][ \t]+/gm, '')
    .replace(/`{1,3}/g, '')
    .replace(/\*\*|__|~~/g, '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/* الرد ← خطة سلايدات: سلايد غلاف + سلايد لكل عنوان + سلايد جدول لو فيه جدول */
function deckPlan(t) {
  const blocks = deckBlocks(exportBody(t)), sections = [], intro = [];
  let cur = null;
  blocks.forEach(b => {
    if (b.t === 'h') { cur = { title: b.text, blocks: [] }; sections.push(cur); return; }
    (cur ? cur.blocks : intro).push(b);
  });
  const slides = []; let secNo = 0;
  sections.forEach(sec => {
    const items = [], tables = [];
    let numCount = 0;
    sec.blocks.forEach(b => {
      if (b.t === 'table') { tables.push(b.rows); return; }
      if (b.t === 'li') { items.push({ text: deckPlain(b.text), num: !!b.num, ord: b.num ? (++numCount) : 0 }); return; }
      b.text.split('\n').forEach(l => { if (l.trim()) items.push({ text: deckPlain(l) }); });
    });
    const title = deckPlain(sec.title);
    secNo++;
    const chunks = deckChunks(items);
    chunks.forEach((ch, i) => slides.push({ kind: 'content', title: title + (i ? ' (تابع)' : ''), items: ch, sec: secNo }));
    tables.forEach(rows => slides.push({ kind: 'table', title, rows, sec: secNo }));
  });
  return { intro, slides };
}

/* تقسيم النقط على سلايدات: السلايد بتشيل حوالي ٩ سطور من غير ما الخط يصغر */
function deckChunks(items) {
  const lines = s => Math.max(1, Math.ceil(String(s).length / 62));
  const out = []; let cur = [], used = 0;
  items.forEach(it => {
    const n = lines(it.text);
    if (cur.length && used + n > 9) { out.push(cur); cur = []; used = 0; }
    cur.push(it); used += n;
  });
  if (cur.length) out.push(cur);
  return out;
}

function ppSlide(P, pptx) {
  const s = pptx.addSlide();
  s.background = { color: PP.bg };
  s.addShape('rect', { x: 9.92, y: 0, w: 0.08, h: 5.63, fill: { color: PP.blue } });
  return s;
}
function ppFoot(P, s, n, total, meta) {
  s.addShape('rect', { x: 0.55, y: 4.98, w: 8.85, h: 0.012, fill: { color: PP.line } });
  s.addText('MONO  ·  ' + n + ' / ' + total, { x: 0.55, y: 5.08, w: 2.4, h: 0.3, fontFace: PPTX_FONT, fontSize: 9, color: PP.muted, align: 'left', valign: 'middle' });
  s.addText(meta, { x: 3.1, y: 5.08, w: 6.3, h: 0.3, fontFace: PPTX_FONT, fontSize: 9, color: PP.muted, rtlMode: true, align: 'right', valign: 'middle' });
}

function ppCover(P, pptx, title, meta, intro, total) {
  const s = pptx.addSlide();
  s.background = { color: PP.bg };
  s.addShape('rect', { x: 0, y: 0, w: 10, h: 0.14, fill: { color: PP.blue } });
  s.addShape('ellipse', { x: -1.9, y: 3.5, w: 4.0, h: 4.0, fill: { color: PP.blue, transparency: 90 }, line: { color: PP.bg, width: 0 } });
  s.addShape('ellipse', { x: -0.9, y: 4.5, w: 2.2, h: 2.2, fill: { color: PP.purple, transparency: 84 }, line: { color: PP.bg, width: 0 } });
  s.addText('MONO', { x: 0.55, y: 0.5, w: 2.2, h: 0.35, fontFace: 'Inter', fontSize: 11, bold: true, color: PP.purple, charSpacing: 5, align: 'left', valign: 'middle' });
  s.addShape('rect', { x: 7.5, y: 1.72, w: 1.95, h: 0.06, fill: { color: PP.blue } });
  s.addText(title, { x: 0.75, y: 1.95, w: 8.7, h: 1.55, fontFace: PPTX_FONT, fontSize: 32, bold: true, color: PP.white, rtlMode: true, align: 'right', valign: 'top', fit: 'shrink', lineSpacingMultiple: 1.1 });
  s.addText(meta, { x: 0.75, y: 3.55, w: 8.7, h: 0.35, fontFace: PPTX_FONT, fontSize: 12, color: PP.muted, rtlMode: true, align: 'right', valign: 'middle' });
  if (intro.length) {
    s.addText(intro.map(it => ({ text: it.text, options: { breakLine: true, rtlMode: true, align: 'right', fontFace: PPTX_FONT, fontSize: 11, color: PP.text } })), {
      x: 0.75, y: 4.0, w: 8.7, h: 0.9, fontFace: PPTX_FONT, fontSize: 11, color: PP.text, rtlMode: true, align: 'right', valign: 'top', fit: 'shrink', lineSpacingMultiple: 1.15
    });
  }
  ppFoot(P, s, 1, total, '');
}

function ppChip(P, s, sec) {
  if (!sec) return;
  s.addText('0' + sec, { x: 0.55, y: 0.5, w: 1.2, h: 0.42, fontFace: 'Inter', fontSize: 12, bold: true, color: PP.blue, charSpacing: 3, align: 'left', valign: 'middle' });
}
function ppContent(P, pptx, title, items, n, total, meta, sec) {
  const s = ppSlide(P, pptx);
  ppChip(P, s, sec);
  s.addText(title, { x: 0.55, y: 0.4, w: 8.9, h: 0.72, fontFace: PPTX_FONT, fontSize: 24, bold: true, color: PP.white, rtlMode: true, align: 'right', valign: 'middle', fit: 'shrink', lineSpacingMultiple: 1.05 });
  s.addShape('rect', { x: 7.6, y: 1.18, w: 1.85, h: 0.05, fill: { color: PP.blue } });
  if (!items.length) { ppFoot(P, s, n, total, meta); return; }

  /* كروت للنقط القليلة: السلايد بتبقى مليانة ومظبوطة بدل نقط سايبة في الفراغ */
  const cardMode = items.length <= 4;
  if (cardMode) {
    let fs = 19, per = 60;
    const lines = it => Math.max(1, Math.ceil(String(it.text).length / per));
    let hs = items.map(it => 0.34 + lines(it) * 0.36);
    let gap = 0.16;
    let tot = hs.reduce((a, b) => a + b, 0) + gap * (items.length - 1);
    if (tot > 3.3) { fs = 17; per = 68; hs = items.map(it => 0.3 + lines(it) * 0.32); gap = 0.13; tot = hs.reduce((a, b) => a + b, 0) + gap * (items.length - 1); }
    if (tot <= 3.35) {
      let y = 1.42 + Math.max(0, (3.38 - tot) / 2);
      items.forEach((it, i) => {
        s.addShape('roundRect', { x: 0.55, y: y, w: 8.9, h: hs[i], rectRadius: 0.06, fill: { color: PP.card }, line: { color: PP.line, width: 1 } });
        s.addShape('rect', { x: 9.35, y: y + 0.1, w: 0.05, h: hs[i] - 0.2, fill: { color: PP.blue } });
        s.addText([{ text: (it.num ? it.ord + '.  ' : '') + it.text, options: Object.assign({ fontFace: PPTX_FONT, fontSize: fs, color: PP.text, rtlMode: true, align: 'right' }, it.num ? {} : { bullet: { characterCode: '25CF', indent: 14 } }) }], {
          x: 0.75, y: y, w: 8.5, h: hs[i], fontFace: PPTX_FONT, fontSize: fs, color: PP.text, rtlMode: true, align: 'right', valign: 'middle', fit: 'shrink', lineSpacingMultiple: 1.15
        });
        y += hs[i] + gap;
      });
      ppFoot(P, s, n, total, meta);
      return;
    }
  }

  const fs = items.length <= 5 ? 17 : 15;
  const runs = items.map((it, i) => ({
    text: (it.num ? it.ord + '.  ' : '') + it.text,
    options: Object.assign({ fontFace: PPTX_FONT, fontSize: fs, color: PP.text, rtlMode: true, align: 'right' },
      { breakLine: i < items.length - 1 },
      it.num ? {} : { bullet: { characterCode: '25CF', indent: 14 } })
  }));
  s.addText(runs, {
    x: 0.6, y: 1.42, w: 8.8, h: 3.45, fontFace: PPTX_FONT, fontSize: fs, color: PP.text, rtlMode: true,
    align: 'right', valign: 'top', fit: 'shrink', lineSpacingMultiple: 1.18, paraSpaceAfter: 7
  });
  ppFoot(P, s, n, total, meta);
}

function ppTable(P, pptx, title, rows, n, total, meta, sec) {
  const s = ppSlide(P, pptx);
  ppChip(P, s, sec);
  s.addText(title, { x: 0.55, y: 0.4, w: 8.9, h: 0.72, fontFace: PPTX_FONT, fontSize: 24, bold: true, color: PP.white, rtlMode: true, align: 'right', valign: 'middle', fit: 'shrink' });
  s.addShape('rect', { x: 7.6, y: 1.18, w: 1.85, h: 0.05, fill: { color: PP.blue } });
  const cols = Math.min(6, rows.reduce((m, r) => Math.max(m, r.length), 0));
  const body = rows.slice(0, 11).map((r, ri) => {
    const cells = [];
    for (let ci = 0; ci < cols; ci++) cells.push(deckPlain(r[ci] || ''));
    return cells.reverse().map(c => ({
      text: c,
      options: { fontFace: PPTX_FONT, fontSize: 11, bold: ri === 0, color: ri === 0 ? PP.white : PP.text, rtlMode: true, align: 'right', valign: 'middle', fill: { color: ri === 0 ? '1B2740' : (ri % 2 ? PP.card : PP.bg) } }
    }));
  });
  s.addTable(body, {
    x: 0.55, y: 1.42, w: 8.85, fontFace: PPTX_FONT, fontSize: 11, rtlMode: true, valign: 'middle',
    border: { type: 'solid', color: PP.line, pt: 1 }, margin: 6
  });
  if (rows.length > 11) s.addText('الجدول مقطوع عند ١١ صف — الباقي في الرد نفسه', { x: 0.55, y: 4.55, w: 8.85, h: 0.3, fontFace: PPTX_FONT, fontSize: 9, color: PP.muted, rtlMode: true, align: 'right' });
  ppFoot(P, s, n, total, meta);
}

function deckMeta(t, a) {
  const p = S.projects.find(x => x.id === t.pid) || proj();
  const d = new Date(), pad = n => String(n).padStart(2, '0');
  return [a && a.name ? 'الوكيل: ' + a.name : '', p ? 'المشروع: ' + p.name : '', d.getFullYear() + '/' + pad(d.getMonth() + 1) + '/' + pad(d.getDate())].filter(Boolean).join('  •  ');
}

async function buildPptxBlob(t, a) {
  const plan = deckPlan(t);
  if (!plan.slides.length) { const e = new Error('NO_HEADINGS'); e.code = 'NO_HEADINGS'; throw e; }
  const P = await loadPptx();
  const pptx = new P();
  pptx.rtlMode = true;
  pptx.layout = 'LAYOUT_16x9';
  pptx.author = 'MONO'; pptx.company = 'MONO'; pptx.subject = 'MONO';
  pptx.title = deckPlain(t.title || 'رد الوكيل');
  const total = plan.slides.length + 1;
  const meta = deckPlain(deckMeta(t, a));
  const intro = [];
  plan.intro.forEach(b => {
    if (b.t === 'table') { b.rows.forEach(r => intro.push({ text: r.join(' — ') })); return; }
    if (b.t === 'li') { intro.push({ text: '•  ' + deckPlain(b.text) }); return; }
    b.text.split('\n').forEach(l => { if (l.trim()) intro.push({ text: deckPlain(l) }); });
  });
  ppCover(P, pptx, deckPlain(t.title || 'رد الوكيل'), meta, intro, total);
  plan.slides.forEach((sd, i) => {
    const n = i + 2;
    if (sd.kind === 'table') ppTable(P, pptx, sd.title, sd.rows, n, total, meta, sd.sec);
    else ppContent(P, pptx, sd.title, sd.items, n, total, meta, sd.sec);
  });
  return pptx.write({ outputType: 'blob' });
}

async function exportPptx(id) {
  const t = task(id); if (!t) return;
  if (!(t.output || '').trim()) return toast('مفيش رد يتصدّر');
  if (!deckPlan(t).slides.length) return toast('PowerPoint محتاج عناوين في الرد — الرد ده مفيهوش عنوان يعمل منه سلايد');
  const a = agent(t.agentId, t.pid);
  const name = exportName(t, 'pptx');
  if (!window.PptxGenJS) toast('بجهّز ملف PowerPoint…');
  try {
    const blob = await buildPptxBlob(t, a);
    saveBlob(name, blob);
    logEvt('تصدير PowerPoint', t.title, true, a ? a.name : '');
    toast('اتصدّر PowerPoint ✓');
  } catch (e) {
    toast(e.code === 'NO_HEADINGS' ? 'PowerPoint محتاج عناوين في الرد' : 'تعذر تجهيز ملف PowerPoint — جرب تاني');
    logEvt('تصدير PowerPoint', t.title + ' — ' + e.message, false, a ? a.name : '');
  }
}

/* ---------- استيراد ملف للمهمة: PDF / Word / TXT / CSV / MD ---------- */
const FILE_LIMIT = 20000;   // أقصى عدد حروف بتتبعت للموديل من الملف
const ATT_EXT = ['pdf', 'docx', 'txt', 'csv', 'md'];
const PDFJS_CDN = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js';
const PDFJS_WORKER = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js';
const MAMMOTH_CDN = 'https://cdn.jsdelivr.net/npm/mammoth@1.8.0/mammoth.browser.min.js';
let attState = null, attBusy = false;

/* تحميل مكتبة من CDN وقت الحاجة بس (زي مكتبة Word) */
function loadScript(src, ms) {
  return new Promise((resolve, reject) => {
    const sc = document.createElement('script');
    sc.src = src; sc.async = true;
    sc.onload = () => resolve(true);
    sc.onerror = () => reject(new Error('تعذر تحميل المكتبة من النت'));
    document.head.appendChild(sc);
    setTimeout(() => reject(new Error('المكتبة اتأخرت في التحميل')), ms || 15000);
  });
}
let pdfLib = null, mammothLib = null;
function loadPdfJs() {
  if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
  if (!pdfLib) pdfLib = loadScript(PDFJS_CDN).then(() => {
    if (!window.pdfjsLib) throw new Error('مكتبة PDF مش موجودة');
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
    return window.pdfjsLib;
  }).catch(e => { pdfLib = null; throw e; });
  return pdfLib;
}
function loadMammoth() {
  if (window.mammoth) return Promise.resolve(window.mammoth);
  if (!mammothLib) mammothLib = loadScript(MAMMOTH_CDN).then(() => {
    if (!window.mammoth) throw new Error('مكتبة Word مش موجودة');
    return window.mammoth;
  }).catch(e => { mammothLib = null; throw e; });
  return mammothLib;
}

/* توحيد النص: أشكال الحروف العربية (Presentation Forms) بترجع حروف عادية، وتنضيف المسافات */
function normalizeText(txt) {
  let s = String(txt == null ? '' : txt).replace(/\r\n?/g, '\n').replace(/\u0000/g, '');
  try { s = s.normalize('NFKC'); } catch (e) {}
  return s.replace(/[\u200B\uFEFF]/g, '').replace(/[ \t]+$/gm, '').replace(/\n{4,}/g, '\n\n\n').trim();
}

/* ---------- قراءة PDF: من ترتيب الرسم البصري لترتيب القراءة ----------
   بعض ملفات PDF بتخزّن الحروف بترتيب الرسم (شمال ← يمين)، وpdf.js لما بيجمّع النص
   بيعيد ترتيبه بخوارزمية الاتجاهين، وده اللي بيفصل شكل اللام-ألف لجرفين ويقلبهم
   (مالحظات بدل ملاحظات). فبنقرا الحروف الخام من أوامر الرسم نفسها: كل جليف لوحده
   ومتجمّع، ونرتبهم بالموقع، ونقلبهم كوحدات كاملة، وبعد كده نحوّل أشكال الحروف
   العربية (Presentation Forms) لحروفها الأصلية. */
const PDF_AR_LETTER = /[\u0621-\u063A\u0641-\u064A\u066E-\u06D3\u06FA-\u06FF\uFB50-\uFDFF\uFE70-\uFEF4\uFEF5-\uFEFF]/;
const PDF_MARKS = /^[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06DC\u06DF-\u06E8\u06EA-\u06ED\u0300-\u036F]+$/;
const PDF_CLEAN = /[\u200E\u200F\u202A-\u202E\u2066-\u2069\u200B\uFEFF\u061C\u00AD]/g;
const PDF_CTRL = /[\u0000-\u0008\u000B-\u001F\u007F]/g;
const PDF_IDENT = [1, 0, 0, 1, 0, 0];

function pdfIsForm(cp) { return (cp >= 0xFB50 && cp <= 0xFDFF) || (cp >= 0xFE70 && cp <= 0xFEFF); }
/* شكل الحرف (مفرد/أول/وسط/آخر) من نطاق Presentation Forms-B */
function pdfFormClass(cp) {
  if (cp >= 0xFE80 && cp <= 0xFEFC) return ['i', 'f', 'b', 'm'][(cp - 0xFE80) % 4];
  return pdfIsForm(cp) ? 'i' : null;
}
/* جليف واحد ← حروفه الأصلية (اللام-ألف بتفضل وحدة واحدة بترتيبها الصح) */
function pdfBase(ch) {
  const cp = ch.codePointAt(0);
  return pdfIsForm(cp) ? ch.normalize('NFKC') : ch;
}
function pdfBaseAll(s) { let o = ''; for (const ch of s) o += pdfBase(ch); return o; }
function pdfCharDir(ch) {
  if (PDF_AR_LETTER.test(ch)) return 'rtl';
  if (/[A-Za-z\u00C0-\u024F0-9\u0660-\u0669\u06F0-\u06F9]/.test(ch)) return 'ltr';
  return 'n';
}
function pdfStrDir(s) {
  let r = 0, l = 0;
  for (const ch of s) { const d = pdfCharDir(ch); if (d === 'rtl') r++; else if (d === 'ltr') l++; }
  if (r && l) return r >= l ? 'rtl' : 'ltr';
  return r ? 'rtl' : (l ? 'ltr' : 'n');
}
/* أصوات ترتيب الأشكال: زيادة للأمام = النص منطقي، وللعكس = النص بترتيب الرسم */
function pdfFormVotes(s) {
  const seq = [];
  for (const ch of s) { const c = pdfFormClass(ch.codePointAt(0)); if (c) seq.push(c); }
  let f = 0, b = 0;
  for (let i = 0; i < seq.length - 1; i++) {
    const a = seq[i], c = seq[i + 1];
    if ((a === 'b' && (c === 'm' || c === 'f')) || (a === 'm' && (c === 'm' || c === 'f'))) f++;
    if ((c === 'b' && (a === 'm' || a === 'f')) || (c === 'm' && (a === 'm' || a === 'f'))) b++;
  }
  return { fwd: f, bwd: b };
}
/* كلمات شائعة: بتفرّق بين النص السليم والنص المقلوب لما مفيش أشكال حروف */
const PDF_COMMON = new Set(('من في على إلى الى أن ان إن التي الذي هذا هذه كان ما لا هو هي مع عن بعد قبل كل بين حتى ثم أو او قد لم لن كما لكن عند غير يوم تم ال هناك حيث ضمن خلال حول أي اي أكثر اكثر أقل اقل ذلك تلك وهو وهي به بها له لها عليه عليها منه منها اللي هما أنت انت نحن أنا انا').split(' '));
function pdfWordScore(w) {
  if (!w) return 0;
  let s = 0;
  if (PDF_COMMON.has(w)) s += 4;
  if (PDF_COMMON.has([...w].reverse().join(''))) s -= 4;
  if (w.length > 3 && w.startsWith('ال')) s += 2;
  if (w.length > 3 && w.endsWith('لا')) s -= 2;
  if (w.length > 2 && (w[0] === 'ة' || w[0] === 'ء')) s -= 2;
  return s;
}
function pdfTextScore(s) {
  const ws = String(s).replace(/[^\u0600-\u06FF\u0750-\u077FA-Za-z0-9 ]+/g, ' ').split(/\s+/).filter(Boolean);
  let t = 0; for (const w of ws) t += pdfWordScore(w);
  return t;
}

/* ضرب المصفوفات بتاعت PDF: [a b c d e f] */
function pdfMul(m, n) {
  return [m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3],
          m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3],
          m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5]];
}
function pdfApply(m, x, y) { return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]; }

/* الحروف الخام بمواقعها من أوامر الرسم: ترتيب الرسم زي ما هو، والجليف المتعدد (لام-ألف) واحد */
async function pdfPageGlyphs(page, OPS) {
  const ol = await page.getOperatorList();
  const fn = ol.fnArray, args = ol.argsArray;
  let ctm = PDF_IDENT.slice(), ctmStack = [];
  let tm = PDF_IDENT.slice(), tlm = PDF_IDENT.slice();
  let fontSize = 0, charSpacing = 0, wordSpacing = 0, hScale = 1, leading = 0;
  const out = [];
  const move = (m, x, y) => { m[4] = m[0] * x + m[2] * y + m[4]; m[5] = m[1] * x + m[3] * y + m[5]; };
  for (let i = 0; i < fn.length; i++) {
    const op = fn[i], a = args[i];
    if (op === OPS.save) ctmStack.push(ctm.slice());
    else if (op === OPS.restore) { if (ctmStack.length) ctm = ctmStack.pop(); }
    else if (op === OPS.transform) ctm = pdfMul(a, ctm);
    else if (op === OPS.beginText) { tm = PDF_IDENT.slice(); tlm = PDF_IDENT.slice(); }
    else if (op === OPS.setFont) fontSize = a[1];
    else if (op === OPS.setCharSpacing) charSpacing = a[0];
    else if (op === OPS.setWordSpacing) wordSpacing = a[0];
    else if (op === OPS.setHScale) hScale = a[0] / 100;
    else if (op === OPS.setLeading) leading = a[0];
    else if (op === OPS.setTextMatrix) { tm = a.slice(0, 6); tlm = a.slice(0, 6); }
    else if (op === OPS.moveText) { move(tlm, a[0], a[1]); tm = tlm.slice(); }
    else if (op === OPS.nextLine) { move(tlm, 0, -leading); tm = tlm.slice(); }
    else if (op === OPS.showText) {
      const arr = a[0] || [];
      for (let g = 0; g < arr.length; g++) {
        const it = arr[g];
        if (typeof it === 'number') { move(tm, (charSpacing - it * fontSize / 1000) * hScale, 0); continue; }
        if (!it) continue;
        const m = pdfMul(tm, ctm);
        const p = pdfApply(m, 0, 0);
        const adv = (it.width || 0) * 0.001 * fontSize + charSpacing + (it.unicode === ' ' ? wordSpacing : 0);
        const p2 = pdfApply(m, adv * hScale, 0);
        out.push({ u: it.unicode || '', x: p[0], y: p[1], w: Math.abs(p2[0] - p[0]),
                   size: Math.abs(fontSize) * Math.hypot(tm[0], tm[1]) * Math.hypot(ctm[0], ctm[1]) || 10 });
        move(tm, adv * hScale, 0);
      }
    }
  }
  return out;
}

/* الحروف ← ذرّات للسطر: التشكيل بيلزق بحرفه، والمسافات اللي مش باينة بتتشال */
function pdfGlyphAtoms(gl) {
  const out = [];
  (gl || []).forEach(g => {
    const u = String(g.u || '').replace(PDF_CLEAN, '').replace(PDF_CTRL, '');
    if (!u) return;
    const prev = out.length ? out[out.length - 1] : null;
    if (PDF_MARKS.test(u) && prev && Math.abs(prev.y - g.y) < 1) { prev.s += u; return; }
    out.push({ s: u, x: g.x, y: g.y, w: g.w || 0, size: g.size || 10, dir: pdfStrDir(u) });
  });
  return out;
}

/* سطر واحد: ترتيب الرسم ← ترتيب القراءة، مع الأرقام واللاتيني في مكانهم */
function pdfBuildLine(atoms, mode) {
  const seq = [];
  atoms.forEach(a => {
    if (seq.length) {
      const prev = seq[seq.length - 1];
      const gap = a.x - (prev.x + (prev.w || 0));
      if (/^[\t]+$/.test(a.s) && gap < Math.max(0.5, 0.12 * (a.size || 10))) return;  // تاب تخطيط جوه الكلمة
      if (gap > Math.max(1.2, 0.15 * (a.size || 10)) && !/\s$/.test(prev.s) && !/^\s/.test(a.s) &&
          !/^[،؛:.!?»)\]]/.test(a.s) && !/[«(\[]$/.test(prev.s))
        seq.push({ s: ' ', x: prev.x + (prev.w || 0) + gap / 2, w: 0, size: a.size, dir: 'n' });
    }
    seq.push(a);
  });
  const rev = seq.slice().reverse();
  const parts = rev.map(a => ({
    s: (mode === 'visual' && a.dir === 'rtl') ? [...a.s].reverse().map(pdfBase).join('') : pdfBaseAll(a.s),
    dir: a.dir
  }));
  // المحايد اللي بين رقمين أو حرفين لاتينيين بيبقى جوه نفس المقطع
  const inRun = parts.map(p => p.dir === 'ltr');
  let again = true;
  while (again) {
    again = false;
    for (let k = 1; k < parts.length - 1; k++) {
      if (!inRun[k] && parts[k].dir === 'n' && inRun[k - 1] && inRun[k + 1]) { inRun[k] = true; again = true; }
    }
  }
  let i = 0;
  while (i < parts.length) {
    if (!inRun[i]) { i++; continue; }
    let j = i; while (j < parts.length && inRun[j]) j++;
    const run = parts.slice(i, j).reverse();
    for (let k = 0; k < run.length; k++) parts[i + k] = run[k];
    i = j;
  }
  let out = parts.map(p => p.s).join('');
  out = out.replace(/\)([^()]*?)\(/g, '($1)').replace(/\]([^\[\]]*?)\[/g, '[$1]');
  out = out.replace(/»([^«»]*?)«/g, '«$1»');
  return out;
}

function pdfLineText(atoms) {
  if (!atoms.length) return '';
  let fwd = 0, bwd = 0;
  atoms.forEach(a => { if (a.dir === 'rtl') { const v = pdfFormVotes(a.s); fwd += v.fwd; bwd += v.bwd; } });
  let mode;
  if (fwd !== bwd) mode = fwd > bwd ? 'logical' : 'visual';
  else {
    const a = pdfTextScore(pdfBuildLine(atoms, 'logical')), b = pdfTextScore(pdfBuildLine(atoms, 'visual'));
    mode = b > a ? 'visual' : 'logical';
  }
  return pdfBuildLine(atoms, mode);
}

/* تجميع الحروف في سطور بالسطر الأفقي، والسطور من فوق لتحت */
function pdfAtomsToText(atoms) {
  if (!atoms.length) return '';
  const sorted = atoms.slice().sort((a, b) => (b.y - a.y) || (a.x - b.x));
  const lines = []; let cur = [], curY = null;
  for (const a of sorted) {
    const tol = Math.max(2, 0.45 * (a.size || 10));
    if (curY != null && Math.abs(a.y - curY) > tol) { lines.push(cur); cur = []; curY = null; }
    if (curY == null) curY = a.y;
    cur.push(a);
  }
  if (cur.length) lines.push(cur);
  return lines.map(l => pdfLineText(l).replace(/[ \t]+/g, ' ').trim()).filter(Boolean).join('\n').replace(/\n{3,}/g, '\n\n');
}

/* تنضيف نهائي: أشكال الحروف، ترتيب اللام-ألف في الملفات المكسورة، المسافات والعلامات */
function pdfCleanText(s) {
  let t = String(s == null ? '' : s).replace(/\r\n?/g, '\n').replace(PDF_CLEAN, '').replace(PDF_CTRL, '');
  t = pdfBaseAll(t);
  try { t = t.normalize('NFKC'); } catch (e) {}
  t = t.replace(/\u0627([\u0622\u0623\u0625])\u0644/g, '\u0627\u0644$1');
  t = t.replace(/%([0-9\u0660-\u0669][0-9.,\u0660-\u0669]*)/g, '$1%');
  t = t.replace(/(^|\n)([0-9\u0660-\u0669][0-9.,\u0660-\u0669]*)\+/g, '$1+$2');
  t = t.replace(/([\u0621-\u063A\u0641-\u064A])([0-9\u0660-\u0669])/g, '$1 $2');
  t = t.replace(/([0-9\u0660-\u0669])([\u0621-\u063A\u0641-\u064A])/g, '$1 $2');
  t = t.replace(/([\u0621-\u063A\u0641-\u064A])[\t]+([\u0621-\u063A\u0641-\u064A])/g, '$1$2');
  t = t.replace(/([\u0600-\u06FF])([،؛]) ?([0-9\u0660-\u0669][0-9.,\u0660-\u0669]*%?)/g, '$1 $3$2');
  t = t.replace(/\s+([،؛:.!?])/g, '$1').replace(/([،؛])(?=[^\s])/g, '$1 ');
  t = t.replace(/[ \t]+/g, ' ').replace(/[ \t]+$/gm, '');
  return t.replace(/\n{3,}/g, '\n\n').trim();
}

/* خطة احتياطية: لو أوامر الرسم ما نفعتش، نرجع لطريقة getTextContent القديمة */
function pdfItemsToText(items) {
  const lines = []; let cur = null, curY = null;
  const flush = () => { if (cur && cur.parts.length) lines.push(cur); cur = null; };
  (items || []).forEach(it => {
    if (!it || typeof it.str !== 'string' || !it.str) return;
    const tr = it.transform || [1, 0, 0, 1, 0, 0];
    const y = tr[5];
    if (cur && Math.abs(y - curY) > 2.5) flush();
    if (!cur) { cur = { y: y, parts: [], endX: null }; curY = y; }
    const x = tr[4];
    if (cur.endX != null && it.width != null && Math.abs(x - cur.endX) > 1.2 && !/[\s]$/.test(cur.parts.join('')) && !/^[\s،؛:.,!?]/.test(it.str)) cur.parts.push(' ');
    cur.parts.push(it.str);
    cur.endX = x + (it.width || 0);
    if (it.hasEOL) flush();
  });
  flush();
  lines.sort((a, b) => b.y - a.y);
  return lines.map(l => l.parts.join('').replace(/[ \t]+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

const PDF_MAX_PAGES = 80;        // أقصى عدد صفحات بنقراها (الباقي مش محتاجينه للموديل)
const PDF_MAX_CHARS = 150000;    // أقصى عدد حروف بنجمعها قبل ما نوقف

async function pdfText(file) {
  const lib = await loadPdfJs();
  const buf = await file.arrayBuffer();
  const doc = await lib.getDocument({ data: new Uint8Array(buf) }).promise;
  const OPS = lib.OPS || {};
  let out = '';
  for (let i = 1; i <= doc.numPages; i++) {
    let pageText = '';
    let page = null;
    try { page = await doc.getPage(i); } catch (e) { continue; }
    try {
      if (OPS.showText != null) pageText = pdfAtomsToText(pdfGlyphAtoms(await pdfPageGlyphs(page, OPS)));
    } catch (e) { pageText = ''; }
    if (!pageText) {
      try {
        const tc = await page.getTextContent({ disableNormalization: true });
        const gl = (tc.items || []).map(it => {
          const tr = it.transform || [1, 0, 0, 1, 0, 0];
          return { u: it.str, x: tr[4], y: tr[5], w: it.width || 0, size: Math.hypot(tr[2], tr[3]) || 10 };
        });
        pageText = pdfAtomsToText(pdfGlyphAtoms(gl));
      } catch (e) { pageText = ''; }
    }
    if (!pageText) {
      try { pageText = pdfItemsToText((await page.getTextContent()).items); } catch (e) { pageText = ''; }
    }
    if (pageText) out += (out ? '\n\n' : '') + pageText;
    if (out.length >= PDF_MAX_CHARS || i >= PDF_MAX_PAGES) break;
  }
  try { doc.destroy(); } catch (e) {}
  return pdfCleanText(out);
}

async function docxText(file) {
  const lib = await loadMammoth();
  const out = await lib.extractRawText({ arrayBuffer: await file.arrayBuffer() });
  return (out && out.value) || '';
}

async function extractFileText(file, ext) {
  if (ext === 'pdf') return pdfText(file);
  if (ext === 'docx') return docxText(file);
  return await file.text();   // txt / csv / md — UTF-8
}

function renderAttChip() {
  const box = $('#tChip'); if (!box) return;
  if (attBusy) { box.classList.remove('hidden'); box.innerHTML = '<span class="fname">⏳ بقرأ الملف…</span>'; return; }
  if (!attState) { box.classList.add('hidden'); box.innerHTML = ''; return; }
  box.classList.remove('hidden');
  box.innerHTML = '<span class="fname" title="' + esc(attState.name) + '">📄 ' + esc(attState.name) + '</span>' +
    '<span class="fsize">' + String(attState.chars) + ' حرف' + (attState.truncated ? ' • النص اتقطع' : '') + '</span>' +
    '<button type="button" class="chip-x" data-act="dropFile" aria-label="إزالة الملف" title="إزالة الملف">×</button>';
}

/* قراءة الملف: لو فشلت بنقول للمستخدم بصراحة وبنسيبه يبعت من غير ملف */
async function handleFilePick(file, input) {
  if (!file) return;
  const ext = String(file.name || '').split('.').pop().toLowerCase();
  if (ATT_EXT.indexOf(ext) === -1) {
    if (input) input.value = '';
    return toast('نوع الملف مش مدعوم — المسموح: PDF، Word (docx)، TXT، CSV، MD');
  }
  attBusy = true; renderAttChip();
  try {
    const raw = await extractFileText(file, ext);
    const text = normalizeText(raw);
    if (!text) throw new Error('الملف مفيهوش نص مقروء');
    const full = text.length;
    attState = { name: file.name, text: text.slice(0, FILE_LIMIT), chars: Math.min(full, FILE_LIMIT), truncated: full > FILE_LIMIT };
    toast(attState.truncated ? 'الملف اتقرأ — النص أطول من الحد فاتقطع' : 'الملف اتقرأ ✓');
  } catch (err) {
    attState = null;
    const why = String((err && err.message) || err).slice(0, 90);
    toast('تعذر قراءة الملف: ' + why + ' — تقدر تبعت المهمة من غيره');
  } finally {
    attBusy = false;
    if (input) input.value = '';
    renderAttChip();
  }
}

/* ---------- تصدير CSV: جدول ماركداون ← ملف CSV بـUTF-8 BOM (عشان إكسل يفتح العربي صح) ---------- */
function mdSplitRow(line) {
  let s = String(line).trim();
  if (s.charAt(0) === '|') s = s.slice(1);
  if (s.charAt(s.length - 1) === '|' && s.charAt(s.length - 2) !== '\\') s = s.slice(0, -1);
  const cells = []; let buf = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s.charAt(i);
    if (ch === '\\' && s.charAt(i + 1) === '|') { buf += '|'; i++; continue; }
    if (ch === '|') { cells.push(buf.trim()); buf = ''; continue; }
    buf += ch;
  }
  cells.push(buf.trim());
  return cells;
}
function mdSepLine(line) {
  return /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?$/.test(String(line).trim());
}
/* كل جدول = مصفوفة صفوف؛ الصف الأول هو العناوين. الجداول اللي صف واحد بس (عنوان من غير بيانات) مش جدول. */
function mdTables(text) {
  const lines = String(text == null ? '' : text).replace(/\r\n?/g, '\n').split('\n');
  const out = []; let cur = null;
  lines.forEach(line => {
    if (line.indexOf('|') === -1) { cur = null; return; }
    if (mdSepLine(line)) return;
    const cells = mdSplitRow(line);
    if (cells.length < 2) { cur = null; return; }
    if (!cur) { cur = []; out.push(cur); }
    cur.push(cells);
  });
  return out.filter(rows => rows.length >= 2);
}
function csvCell(v) {
  const s = String(v == null ? '' : v).replace(/<br\s*\/?>/gi, '\n').replace(/\*\*(.+?)\*\*/g, '$1').replace(/`/g, '').trim();
  if (/[",\r\n]/.test(s) || /^\s|\s$/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
  return s;
}
function tableToCSV(rows) {
  const width = rows.reduce((m, r) => Math.max(m, r.length), 0);
  const lines = rows.map(r => {
    const cells = [];
    for (let i = 0; i < width; i++) cells.push(csvCell(r[i]));
    return cells.join(',');
  });
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}
function csvFiles(t) {
  const tables = mdTables((t && t.output) || '');
  const base = exportName(t, 'csv').replace(/\.csv$/i, '');
  return tables.map((rows, i) => ({
    name: tables.length > 1 ? base + '-' + (i + 1) + '.csv' : base + '.csv',
    blob: new Blob([tableToCSV(rows)], { type: 'text/csv;charset=utf-8' })
  }));
}
function exportCSV(id) {
  const t = task(id); if (!t) return;
  const files = csvFiles(t);
  if (!files.length) return toast('CSV محتاج جدول في الرد — الرد ده مفيهوش جدول');
  files.forEach(f => saveBlob(f.name, f.blob));
  const a = agent(t.agentId, t.pid);
  logEvt('تصدير CSV', t.title + ' — ' + files.length + ' جدول', true, a ? a.name : '');
  toast(files.length > 1 ? 'اتصدّر ' + files.length + ' ملف CSV' : 'اتصدّر CSV ✓');
}

/* ---------- الأحداث ---------- */
document.addEventListener('click', async e => {
  const el = e.target.closest('[data-act]');
  if (!el) { if (e.target.id === 'modal') closeSheet(); return; }
  const act = el.dataset.act, id = el.dataset.id;
  switch (act) {
    case 'tab': S.tab = el.dataset.v; save(); render(); break;
    case 'runtool': {
      const a = agent(id); if (!a || !a.tool) break;
      window.__toolPrefill = { name: a.name || '', role: a.role || '', tool: a.tool, pid: S.cur };
      S.tab = a.tool; save(); render(); break;
    }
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
      S.chats = S.chats || {};
      S.agents.filter(a => a.pid === id).forEach(a => { delete S.chats[chatKey(a.id, a.pid)]; });
      S.tasks = S.tasks.filter(t => t.pid !== id); S.log = S.log.filter(l => l.pid !== id); S.agents = S.agents.filter(a => a.pid !== id);
      S.projects = S.projects.filter(p => p.id !== id); S.cur = S.projects[0].id; save(); closeSheet(); render(); break;
    case 'newAgent': agentForm(); break;
    case 'editAgent': agentForm(agentAny(id)); break;
    case 'pickAv': { formLook.av = el.dataset.v; document.querySelectorAll('#fAv .av-chip').forEach(b => b.classList.toggle('on', b.dataset.v === formLook.av)); paintAvPrev(); break; }
    case 'pickShape': { formLook.shape = el.dataset.v; document.querySelectorAll('#fShape .sh-chip').forEach(b => b.classList.toggle('on', b.dataset.v === formLook.shape)); paintAvPrev(); break; }
    case 'pickEyes': { formLook.eyes = el.dataset.v; document.querySelectorAll('#fEyes .ey-chip').forEach(b => b.classList.toggle('on', b.dataset.v === formLook.eyes)); paintAvPrev(); break; }
    case 'pickCol': { formLook.col = el.dataset.v; document.querySelectorAll('#fCol .sw').forEach(b => b.classList.toggle('on', b.dataset.v === formLook.col)); const sh = $('#fShape'); if (sh) sh.style.color = formLook.col; paintAvPrev(); break; }
    case 'pickVoice': {
      const inp = $('#fVoice'); if (inp) inp.value = el.dataset.v || '';
      document.querySelectorAll('#fVoiceList .vrow').forEach(r => r.classList.toggle('on', r.dataset.v === (el.dataset.v || '')));
      break;
    }
    case 'pickCharTab': { charTab = el.dataset.v === 'f' ? 'f' : 'm'; document.querySelectorAll('#fCharTabs .chip').forEach(b => b.classList.toggle('on', (b.dataset.v === 'f' ? 'f' : 'm') === charTab)); const g = document.getElementById('fCharGrid'); if (g) g.innerHTML = charButtons(); break; }
    case 'pickChar': { formLook.charId = Number(el.dataset.v) || 1; formLook.gender = formLook.charId > 10 ? 'f' : 'm'; document.querySelectorAll('#fCharGrid .cbtn').forEach(b => b.classList.toggle('on', Number(b.dataset.v) === formLook.charId)); const n = document.getElementById('charNote'); if (n) n.textContent = charNote(); break; }
    case 'pickVSrc': { vFilter = el.dataset.v || 'all'; document.querySelectorAll('#fVSrc .chip').forEach(b => b.classList.toggle('on', b.dataset.v === vFilter)); paintVoiceList(); break; }
    case 'tryVoice': previewVoice(); break;
    case 'addTpl': { const t = TEMPLATES[+el.dataset.i]; S.agents.push({ id: uid(), pid: proj().id, name: t.name, role: t.role, instructions: t.instructions, av: t.av || '', col: t.col || '', voice: '', pitch: 1 }); logEvt('إنشاء وكيل', t.name); save(); render(); toast('اتضاف ' + t.name); break; }
    case 'saveAgent': {
      const name = val('fName').trim(), ins = val('fIns').trim();
      if (!name || !ins) return toast('الاسم والتعليمات مطلوبين');
      const look = { av: formLook.av || '', col: formLook.col || '', shape: formLook.shape || '', eyes: formLook.eyes || '', voice: val('fVoice') || '', pitch: Number(val('fPitch')) || 1, charId: Number(formLook.charId) || 0, gender: formLook.gender || '' };
      const fPidEl = $('#fPid');
      const newPid = fPidEl ? String(fPidEl.value || '') : proj().id;
      if (id) {
        const a = agentAny(id);
        if (!a) return toast('الوكيل مش موجود');
        const moved = String(a.pid || '') !== newPid;
        Object.assign(a, look, { name, role: val('fRole'), instructions: ins, pid: newPid });
        logEvt(moved ? 'نقل وكيل' : 'تعديل وكيل', name + (moved ? ' ← ' + ((S.projects.find(p => p.id === newPid) || {}).name || 'بدون مشروع') : ''));
      } else {
        S.agents.push(Object.assign({ id: uid(), pid: newPid, name, role: val('fRole'), instructions: ins }, look));
        logEvt('إنشاء وكيل', name);
      }
      save(); closeSheet(); render(); break;
    }
    case 'delAgent': {
      const a = agent(id); if (!confirm('حذف الوكيل "' + a.name + '"؟')) return;
      chatDrop(a.id, a.pid);
      S.agents = S.agents.filter(x => x.id !== id); logEvt('حذف وكيل', a.name); save(); closeSheet(); render(); break;
    }
    case 'newTask': taskForm(); break;
    case 'newTaskFor': taskForm(null, id); break;
    case 'editTask': taskForm(task(id)); break;
    case 'saveTask': {
      const title = val('tTitle').trim(); if (!title) return toast('اكتب عنوان المهمة');
      const d = { title, details: val('tDet'), agentId: val('tAgent'), needsApproval: $('#tAppr').checked, target: val('tTarget'), when: val('tWhen'), att: attState ? { name: attState.name, text: attState.text, chars: attState.chars, truncated: !!attState.truncated } : null };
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
    case 'speak': speakReply(id); break;
    case 'call': if ($('#modal') && !$('#modal').classList.contains('hidden')) closeSheet(); callOpen(id); break;
    case 'profile': agentProfile(id); break;
    case 'chat': closeSheet(); chatOpen(id); break;
    case 'editGreet': greetForm(id); break;
    case 'saveGreet': { const a = agent(id); if (!a) return; a.greet = val('gText').trim() || GREET_DEFAULT; save(); toast('اتحفظت التحية'); agentProfile(id); break; }
    case 'sayGreet': sayGreet(id); break;
    case 'exportPdf': exportPDF(id); break;
    case 'exportWord': exportWord(id); break;
    case 'exportCsv': exportCSV(id); break;
    case 'exportPptx': exportPptx(id); break;
    case 'pickFile': { const f = $('#tFile'); if (f) f.click(); break; }
    case 'dropFile': attState = null; attBusy = false; renderAttChip(); toast('اتشال الملف'); break;
    case 'pkg': {
      const t = task(id), a = agent(t.agentId) || {};
      const md = `# حزمة نشر يدوي\n\n- المشروع: ${proj().name}\n- العنوان: ${t.title}\n- الحساب المقصود: ${t.target || '—'}\n- الموعد المقترح: ${t.when || '—'}\n- الوكيل: ${a.name || '—'}\n- وافق عليه المستخدم: ${t.approved ? 'نعم' : 'لا'}\n\n---\n\n${t.output}\n`;
      download('mono-publish-package-' + t.id + '.md', md); logEvt('تنزيل حزمة نشر', t.title, true, a.name); break;
    }
    case 'saveAI': saveAI(); toast('اتحفظ'); render(); break;
    case 'testAI': {
      saveAI(); const out = $('#testOut'); out.textContent = 'بجرب...';
      try { const r = await callLLM('رد بكلمة واحدة فقط.', 'قول: تمام'); out.textContent = 'اشتغل ✓ — رد المزود: ' + r.slice(0, 60); }
      catch (err) { out.innerHTML = '<span class="err">' + esc(err.message) + '</span>'; }
      break;
    }
    case 'export': {
      const pack = {
        mono: true, v: APP_V, at: Date.now(),
        email: ((typeof gLoadState === 'function' && gLoadState()) || {}).email || '',
        projects: (S.projects || []).length, agents: (S.agents || []).length, tasks: (S.tasks || []).length,
        state: S
      };
      download('mono-backup-' + new Date().toISOString().slice(0, 10) + '.json', JSON.stringify(pack, null, 2), 'application/json');
      logEvt('نسخة احتياطية', 'تنزيل نسخة كاملة');
      toast('اتنزلت نسخة كاملة');
      break;
    }
    case 'import': $('#impFile').click(); break;
    case 'sharedView': {
      const it = sharedOf(proj().id).find(x => x.id === id);
      if (!it) break;
      openSheet(`<h2>${esc(it.title || 'مخرج')}</h2>
        <p class="muted">${esc(it.agentName || '')}${it.kind ? ' · ' + esc(it.kind) : ''} · ${fmt(it.at)}</p>
        <div class="card" dir="auto" style="white-space:pre-wrap;max-height:60vh;overflow:auto">${esc(it.text)}</div>
        <div class="row" style="margin-top:12px"><button data-act="close">إغلاق</button></div>`);
      break;
    }
    case 'sharedDel': {
      if (!confirm('تشيل المخرج ده من شغل المشروع؟ الوكلاء مش هيشوفوه تاني.')) break;
      const list = sharedOf(proj().id);
      const i = list.findIndex(x => x.id === id);
      if (i >= 0) { list.splice(i, 1); save(); render(); toast('اتشال من شغل المشروع'); }
      break;
    }
    case 'chainAdd': {
      const sel = $('#chainAddSel'); const aid = sel ? sel.value : '';
      if (!aid) break;
      const a = agentAny(aid); const c = chainOf(proj().id);
      c.steps.push({ agentId: aid, title: (a ? a.name : 'وكيل') + ' — ' + ((a && a.tool && TOOL_LABEL[a.tool]) || 'خطوة') });
      save(); render(); break;
    }
    case 'chainDel': {
      const c = chainOf(proj().id); c.steps.splice(Number(el.dataset.i), 1); save(); render(); break;
    }
    case 'chainUp': {
      const c = chainOf(proj().id); const i = Number(el.dataset.i);
      if (i > 0) { const t = c.steps[i - 1]; c.steps[i - 1] = c.steps[i]; c.steps[i] = t; save(); render(); }
      break;
    }
    case 'chainDown': {
      const c = chainOf(proj().id); const i = Number(el.dataset.i);
      if (i < c.steps.length - 1) { const t = c.steps[i + 1]; c.steps[i + 1] = c.steps[i]; c.steps[i] = t; save(); render(); }
      break;
    }
    case 'chainSuggest': {
      const sug = chainSuggest(proj().id);
      if (!sug.steps.length) return toast('مفيش وكلاء مربوطين بأدوات في المشروع ده');
      S.chains = S.chains || {};
      S.chains[proj().id] = sug; save(); render(); toast('اتظبطت سلسلة من ' + sug.steps.length + ' خطوة');
      break;
    }
    case 'chainAppr': {
      const c = chainOf(proj().id); c.approvalAfter = el.checked ? 1 : 0; save(); break;
    }
    case 'chainRun': chainStartSheet(); break;
    case 'chainStart': {
      const req = val('chainReq').trim();
      if (!req) return toast('اكتب الطلب الأول');
      const c = chainOf(proj().id);
      if (!c.steps.length) return toast('مفيش خطوات في السلسلة');
      S.runs = S.runs || [];
      const run = { id: uid(), pid: proj().id, request: req, at: Date.now(), status: 'running', cur: 0,
        steps: c.steps.map(s => ({ agentId: s.agentId, title: s.title, status: 'waiting', output: '', taskId: '' })) };
      S.runs.push(run);
      if (S.runs.length > RUN_KEEP) S.runs = S.runs.slice(-RUN_KEEP);
      save(); closeSheet(); render();
      runChain(run.id);
      break;
    }
    case 'chainGo': runChain(id); break;
    case 'chainStop': {
      const r = (S.runs || []).find(x => x.id === id);
      if (r) { r.status = 'stopped'; save(); render(); toast('وقفت السلسلة'); }
      break;
    }
    case 'runStepView': {
      const r = (S.runs || []).find(x => x.id === id);
      const st = r && r.steps[Number(el.dataset.i)];
      if (!st) break;
      openSheet(`<h2>${esc(st.title)}</h2><p class="muted">${esc(chainAgentName(st.agentId))} · ${esc(runStatusLabel(st.status))}</p>
        <div class="output md" dir="auto">${replyToHTML(st.output || '')}</div>
        <div class="row" style="margin-top:12px"><button data-act="close">إغلاق</button></div>`);
      break;
    }
    case 'runFinal': {
      const r = (S.runs || []).find(x => x.id === id);
      if (!r) break;
      openSheet(`<h2>المخرج النهائي</h2><p class="muted">${esc(String(r.request || '').slice(0, 140))}</p>
        <div class="output md" dir="auto">${replyToHTML(r.final || '')}</div>
        <div class="row" style="margin-top:12px"><button class="primary" data-act="chainCopy" data-id="${r.id}">نسخ المخرج</button><button data-act="close">إغلاق</button></div>`);
      break;
    }
    case 'chainCopy': {
      const r = (S.runs || []).find(x => x.id === id);
      if (r) copyText(r.final || '');
      break;
    }
    case 'pushState': {      pushStateNow().then(ok => {
        toast(ok ? 'اتبعتت حالة المشروع للسيرفر ✅' : 'مقدرتش أبعت — اتأكد إنك مسجل دخول بحساب MONO');
        render();
      });
      break;
    }
    case 'projState': {
      const out = $('#projStateOut');
      if (out) out.textContent = 'بيسأل السيرفر…';
      srvProjState().then(d => {
        const el2 = $('#projStateOut');
        if (!el2) return;
        if (!d || !d.ok) { el2.textContent = 'مقدرتش أقرا حالة البوت.'; return; }
        el2.textContent = 'المشروع: ' + (d.project ? d.project.name : 'مفيش مشروع محدد') +
          ' · وكلاء ' + d.agents + ' · مهام ' + d.tasks +
          ' · رسايل محادثة ' + d.hist_messages + ' · حقائق ' + d.facts_shown + ' من ' + d.facts_total +
          (d.source ? ' · المصدر: ' + (d.source === 'kv' ? 'التطبيق' : 'درايف') : '');
      }).catch(() => { const el2 = $('#projStateOut'); if (el2) el2.textContent = 'مقدرتش أقرا حالة البوت.'; });
      break;
    }
    case 'forceUpdate': {
      (async () => {
        try {
          if (navigator.serviceWorker) { const rs = await navigator.serviceWorker.getRegistrations(); for (const r of rs) await r.unregister(); }
          const ks = await caches.keys(); for (const k of ks) await caches.delete(k);
        } catch (e) {}
        location.reload();
      })();
      break;
    }
    case 'wipe':
      if (!confirm('مسح كل البيانات والمفتاح من الجهاز؟')) return;
      localStorage.removeItem(ST); S = fresh(); applyTheme(); render(); toast('اتمسح كل حاجة'); break;
  }
});

/* ---------- دمج آمن: مفيش حاجة محلية تتمسح ----------
   الاتحاد بالـ id: اللي جاي من الملف يكسب لو نفس الـ id، وأي حاجة محلية مش موجودة في الملف تفضل. */
function mergeStates(base, incoming) {
  const out = Object.assign({}, base);
  const union = (a, b) => {
    const m = new Map();
    (a || []).forEach(x => { if (x && x.id) m.set(x.id, x); });
    (b || []).forEach(x => { if (x && x.id) m.set(x.id, x); });
    return Array.from(m.values());
  };
  out.projects = union(base.projects, incoming.projects);
  out.agents = union(base.agents, incoming.agents);
  out.tasks = union(base.tasks, incoming.tasks);
  out.log = (incoming.log || []).concat(base.log || []).slice(0, 300);
  out.chats = Object.assign({}, base.chats || {}, incoming.chats || {});
  out.settings = Object.assign({}, base.settings || {}, incoming.settings || {});
  const cur = incoming.cur;
  out.cur = (cur && out.projects.some(p => p.id === cur)) ? cur : (base.cur || (out.projects[0] || {}).id);
  out.updatedAt = Date.now();
  return out;
}

/* نسخة محلية قبل أي استيراد — آخر نسختين */
function preImportBackup() {
  try {
    const key = 'mono_preimport_' + new Date().toISOString().replace(/[:.]/g, '-');
    localStorage.setItem(key, JSON.stringify(S));
    const keys = Object.keys(localStorage).filter(k => k.indexOf('mono_preimport_') === 0).sort();
    keys.slice(0, Math.max(0, keys.length - 2)).forEach(k => localStorage.removeItem(k));
    return key;
  } catch (e) { return ''; }
}

function saveAI() {
  const s = S.settings;
  s.provider = val('sProvider') || s.provider; s.model = val('sModel').trim() || s.model;
  save();
}

document.addEventListener('change', e => {
  /* v236: نقل وكيل لمشروع تاني من كارته */
  if (e.target && e.target.dataset && e.target.dataset.act === 'moveAgent') {
    const a = agentAny(e.target.dataset.id);
    if (!a) return;
    const pid = String(e.target.value || '');
    if (String(a.pid || '') === pid) return;
    a.pid = pid;
    const pname = (S.projects.find(p => p.id === pid) || {}).name || 'بدون مشروع';
    logEvt('نقل وكيل', a.name + ' ← ' + pname);
    save(); render();
    toast('بقى "' + a.name + '" في ' + pname);
    return;
  }
  if (e.target.id === 'sProvider') { const cb = $('#compatBox'); if (cb) cb.style.display = e.target.value === 'openai' ? '' : 'none'; }
  if (e.target.id === 'sTheme') { S.settings.theme = e.target.value; save(); applyTheme(); }
  if (e.target.id === 'tFile') { handleFilePick(e.target.files && e.target.files[0], e.target); return; }
  if (e.target.id === 'impFile') {
    const f = e.target.files[0]; if (!f) return;
    const r = new FileReader();
    r.onload = () => {
      try {
        const raw = JSON.parse(r.result);
        const d = (raw && raw.state && Array.isArray(raw.state.projects)) ? raw.state : raw;
        if (!d || !Array.isArray(d.agents) || !Array.isArray(d.projects) || !d.projects.length || !Array.isArray(d.tasks)) throw new Error('bad');
        const before = { p: (S.projects || []).length, a: (S.agents || []).length, t: (S.tasks || []).length };
        if (!confirm('الاستعادة بتضيف اللي في الملف وتحافظ على اللي عندك. كمّل؟')) return;
        preImportBackup();
        S = migrate(mergeStates(Object.assign(fresh(), S), d));
        save(); applyTheme(); render();
        const after = { p: S.projects.length, a: S.agents.length, t: S.tasks.length };
        logEvt('استعادة نسخة', 'مشاريع ' + before.p + '→' + after.p + ' · وكلاء ' + before.a + '→' + after.a + ' · مهام ' + before.t + '→' + after.t);
        toast('اتدمجت: مشاريع ' + before.p + '→' + after.p + ' · وكلاء ' + before.a + '→' + after.a);
      } catch (err) { toast('الملف مش نسخة MONO سليمة'); }
    };
    r.readAsText(f);
  }
});

$('#projectSelect').addEventListener('change', e => {
  if (e.target.value === '__new') { render(); projectForm(); return; }
  S.cur = e.target.value; save(); render();
  try { pushStateNow(); } catch (err) {}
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
EYE_RIG.kick();
/* أول ما التطبيق يفتح: بلّغ السيرفر بالمشاريع والمشروع المفتوح (عشان البوت يمشي وراه) */
setTimeout(() => { try { pushStateNow(); } catch (e) {} }, 2500);
/* ولما تسيب التطبيق: ابعث آخر حالة (بأفضل جهد) */
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') { try { pushStateNow(); } catch (e) {} }
});

document.addEventListener('input', e => {
  if (e.target.id === 'fPitch') { const b = $('#fPitchVal'); if (b) b.textContent = Number(e.target.value).toFixed(2); }
});

/* أصوات الجهاز بتوصل متأخرة على بعض المتصفحات، فبنحدّث القايمة لما توصل */
if ('speechSynthesis' in window) {
  loadVoices();
  try {
    speechSynthesis.addEventListener('voiceschanged', () => {
      loadVoices();
      /* القايمة الظاهرة لازم تتحدّث هي كمان، مش الـselect المخفي بس */
      paintVoiceList();
      const note = $('#fVoiceNote'); if (note) note.textContent = voiceNote();
    });
  } catch (e) {}
}

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  const hadController = !!navigator.serviceWorker.controller;
  /* مينفعش نعمل reload واحنا جوه لعبة شغالة — بنأجّله لما الأوفرلاي يتقفل */
  window.__monoPlaying = function () {
    var o = document.getElementById('pfOv');
    return !!(o && !o.classList.contains('hidden'));
  };
  window.__monoReload = function () {
    if (window.__monoPlaying && window.__monoPlaying()) { window.__pendingReload = true; return false; }
    location.reload();
    return true;
  };
  /* أول مرة بس: لو SW جديد خد التحكم بعد ما الصفحة كانت شغالة بـSW قديم، اعمل reload مرة واحدة */
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) return;
    try {
      if (sessionStorage.getItem('mono_sw_reloaded')) return;
      sessionStorage.setItem('mono_sw_reloaded', '1');
    } catch (e) {}
    window.__monoReload();
  });
  navigator.serviceWorker.register('sw.js').then(reg => {
    /* كل ما المستخدم يرجع للتطبيق، اسأل عن نسخة جديدة */
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && reg) { try { reg.update(); } catch (e) {} }
    });
    try { reg.update(); } catch (e) {}
  }).catch(() => {});
}
