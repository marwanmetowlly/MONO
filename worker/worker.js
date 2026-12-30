/**
 * MONO على تليجرام - Worker واحد على Cloudflare (خطة مجانية، من غير build step).
 *
 * المسارات:
 *   POST /telegram  ← تيليجرام بيبعت هنا (الويبهوك)
 *   GET  /setup?key=WEBHOOK_SECRET   ← بيضبط الويبهوك مرة واحدة
 *   GET  /status?key=WEBHOOK_SECRET  ← حالة الويبهوك
 *
 * الأسرار (كلها من Settings ← Variables and Secrets - مفيش أي مفتاح في الكود):
 *   TELEGRAM_TOKEN   توكن البوت من BotFather
 *   GEMINI_API_KEY   مفتاح Gemini من aistudio.google.com/apikey
 *   WEBHOOK_SECRET   كلمة سر طويلة عشوائية (بتتطابق مع هيدر X-Telegram-Bot-Api-Secret-Token)
 *   ALLOWED_CHAT_ID  رقم شات مروان على تليجرام - البوت بيرد عليه بس
 *   GEMINI_MODEL     (اختياري) اسم الموديل، الافتراضي gemini-3.5-flash-lite
 *
 * الربط: KV namespace باسم MONO_KV
 *   chat:<id>  آخر 10 رسايل (ذاكرة المحادثة القصيرة)
 *   mem:<id>   الذاكرة الطويلة {notes: [...], summary: "..."}
 */

const HISTORY_LIMIT = 40;                  // آخر 40 رسالة (نصها الكامل) بتروح للموديل
const HISTORY_MSG_MAX = 6000;              // سقف لكل رسالة عشان الرسالة الطويلة متاكلش السياق كله
const DIGEST_MAX = 3000;                   // ملخص آلي مختصر للأقدم من الـ40 رسالة (من غير أي نداء موديل)
const TG_MAX = 4000;                       // أقل من حد تيليجرام (4096) عشان الأمان
const DEFAULT_MODEL = 'gemini-3.5-flash-lite';
/* سلسلة بدائل: لو الموديل وقع (ضغط/غير متاح) أو رفض يقرا الميديا، بنكمل بغيره بدل ما نقف.
   الأول في السلسلة دايمًا الموديل المتظبط في GEMINI_MODEL، وبعده البدائل دي. */
const MODEL_CHAIN = ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash', 'gemini-helium'];
const MEDIA_MODELS = ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash'];
/* الشكل القديم للمفاتيح (مشروع واحد للكل) — بقى للترحيل بس */
const KV_KEY = (chatId) => 'chat:' + chatId;
const DIGEST_KEY = (chatId) => 'chat:digest:' + chatId;

/* ---------- v235: فصل المشاريع ----------
   كل مشروع ليه محادثته وملخصه لوحده. رسالة من مشروع مبتظهرش في مشروع تاني،
   والملخص المتراكم كمان. لو مفيش مشروع محدد بنستخدم دلو اسمه none. */
const SCOPE_NONE = 'none';
const pidScope = (pid) => (pid ? String(pid) : SCOPE_NONE);
const CHAT_KEY = (chatId, pid) => 'chat:' + chatId + ':' + pidScope(pid);
const CHAT_DIGEST_KEY = (chatId, pid) => 'chat:digest:' + chatId + ':' + pidScope(pid);
const SCOPE_MARK = (chatId) => 'scope1:' + chatId;

/* حالة التطبيق اللي بيبعتها التطبيق نفسه (مشاريع + وكلاء + مهام) — أحدث من درايف ومحتاجة ربط جوجل */
const APP_STATE_KEY = 'appstate';              // العرض المدموج (اللي البوت بيقرا منه)
const APP_STATE_LAST = 'appstate:last';
const APP_STATE_MAX = 200000;                 // أقصى حجم لحالة التطبيق (بايت)

/* ---------- v242: مفتاح لكل حساب ----------
   التطبيق بيتفتح بحسابين (digital و fabelforge) وكانوا بيكتبوا على نفس المفتاح،
   فآخر حساب يرفع كان بيمسح مشاريع التاني من قدام البوت. بقى كل حساب ليه مفتاحه،
   والسيرفر بيبني منهم عرض مدموج في APP_STATE_KEY — البوت مش بيتغير فيه حاجة. */
const APP_STATE_ACCT = 'appstate:acct:';
const APP_STATE_ACCOUNTS_MAX = 10;            // أقصى عدد حسابات بنقراها في الدمج
const acctKey = (email) => APP_STATE_ACCT + String(email || '').trim().toLowerCase().slice(0, 120);

/* سطر ملخص لرسالة خرجت من نافذة السياق الكاملة — بدون أي نداء موديل (توفير للتوكنز) */
function digestOf(m) {
  const t = String((m && m.text) || '').replace(/\s+/g, ' ').trim();
  if (!t) return '';
  return (m && m.role === 'model' ? '· ' : '• ') + t.slice(0, (m && m.role === 'model') ? 120 : 220);
}

/* بيقصّ الهيستوري على آخر HISTORY_LIMIT رسالة، والقديم بيتحول لملخص متراكم في KV
   (الملخص لكل مشروع لوحده — ملخص مشروع مبيتقراش في مشروع تاني) */
async function trimHistory(env, chatId, history, pid) {
  const arr = Array.isArray(history) ? history : [];
  if (arr.length <= HISTORY_LIMIT) return arr;
  const dropped = arr.slice(0, arr.length - HISTORY_LIMIT);
  try {
    const key = CHAT_DIGEST_KEY(chatId, pid);
    let digest = (await env.MONO_KV.get(key)) || '';
    const add = dropped.map(digestOf).filter(Boolean).join('\n');
    digest = (digest ? digest + '\n' : '') + add;
    if (digest.length > DIGEST_MAX) digest = digest.slice(digest.length - DIGEST_MAX);
    await env.MONO_KV.put(key, digest);
  } catch (e) {}
  return arr.slice(-HISTORY_LIMIT);
}

/* ترحيل مرة واحدة: المحادثة القديمة (قبل فصل المشاريع) بتتنقل للمشروع اللي شغالين عليه
   وقت الترقية، وبعدها كل مشروع بيبدأ من عنده. مفيش حذف لأي رسالة. */
async function scopeMigrate(env, chatId, pid) {
  /* من غير مشروع محدد مفيش ترحيل — عشان المحادثة القديمة تتنقل أول ما يبقى فيه مشروع فعلي */
  if (!pid) return false;
  const mark = SCOPE_MARK(chatId);
  try { if (await env.MONO_KV.get(mark)) return false; } catch (e) { return false; }
  try {
    const pairs = [[KV_KEY(chatId), CHAT_KEY(chatId, pid)], [DIGEST_KEY(chatId), CHAT_DIGEST_KEY(chatId, pid)]];
    for (const pair of pairs) {
      const v = await env.MONO_KV.get(pair[0]);
      if (v == null) continue;
      try { if (await env.MONO_KV.get(pair[1])) continue; } catch (e) { /* نكمل */ }
      await env.MONO_KV.put(pair[1], v);
    }
    await env.MONO_KV.put(mark, new Date().toISOString());
    return true;
  } catch (e) { return false; }
}
const MEM_KEY = (chatId) => 'mem:' + chatId;
/* ذاكرة الحقائق الدائمة: بنود بكلام مروان نفسه، بتتحقن في كل رسالة، ومفيش استنتاج */
const FACT_KEY = (chatId) => 'facts:' + chatId;
const FACT_MAX = 120;
const FACT_LEN = 240;
const FACT_SECRET = /(باسورد|باسوورد|كلمة\s*السر|كلمه\s*السر|password|passcode|مفتاح|api\s*key|apikey|token|secret|otp|pin\b|cvv|رقم\s*الكارت|رقم\s*البطاقة|بطاقة\s*بنكية|ssn|تأمين|رقم\s*قومي|private\s*key)/i;

function factId() { return 'f' + Date.now().toString(36) + Math.floor(Math.random() * 1000); }

async function loadFacts(env, chatId) {
  let arr = [];
  try { arr = (await env.MONO_KV.get(FACT_KEY(chatId), 'json')) || []; } catch (e) { arr = []; }
  return Array.isArray(arr) ? arr.filter((x) => x && x.text) : [];
}
async function saveFacts(env, chatId, arr) {
  const list = (arr || []).slice(-FACT_MAX);
  try { await env.MONO_KV.put(FACT_KEY(chatId), JSON.stringify(list)); } catch (e) {}
  return list;
}
function factsBlock(facts, pid) {
  const sc = pid ? String(pid) : '';
  /* بنود المشروع التاني مبتظهرش. البنود اللي من غير مشروع (عامة عن مروان) بتظهر في كل مكان. */
  const list = (facts || []).filter((f) => f && f.text && (!f.pid || !sc || String(f.pid) === sc));
  if (!list.length) return '';
  let out = '\n\nحاجات دائمة مروان قالها بنفسه (محفوظة، استخدمها في الرد من غير ما تقول إنك بتقراها من ذاكرة):';
  list.forEach((f, i) => { out += '\n' + (i + 1) + ') ' + f.text; });
  return out;
}
const AGENT_KEY = (chatId) => 'agent:' + chatId;

/* حدود الذاكرة الطويلة: سقف عدد الملاحظات وحجم JSON التقريبي */
const MEM_MAX_NOTES = 40;                  // أقصى عدد ملاحظات محفوظة
const MEM_KEEP_NOTES = 30;                 // لما نوصل السقف بنحتفظ بأحدث 30 والباقي يدخل في الخلاصة
const MEM_MAX_BYTES = 8000;                // ~8 كيلوبايت للـJSON كله
const MEM_NOTE_CHARS = 300;
const MEM_SUMMARY_CHARS = 1200;

/* ---------- درايف (ذاكرة التطبيق المشتركة) ---------- */
/* الصلاحيات اللي البوت بيطلبها مرة واحدة من /auth:
   - drive.appdata: ملفات البوت المخفية في درايف (mono-memory.json / mono-telegram.json) — دي اللي شغالة من الأول
   - gmail.readonly: قراءة الإيميلات والمرفقات
   - drive.readonly: قراءة/عرض/تنزيل ملفات درايف (قراءة بس)
   - drive.file: إنشاء ملفات جديدة بس (مش تعديل موجود)
   - gmail.compose: إنشاء مسودات بس — الكود ده مابيبعتش إيميل خالص
   - calendar.events: المواعيد
   ملحوظة: مفيش صلاحية drive كاملة — البوت بيقرا وينزّل بس، وبيرفع ملفات جديدة بس.
   مفيش مسح ولا تعديل لملف موجود ولا تغيير صلاحيات، لا في الصلاحيات ولا في الكود. */
const SCOPE_APPDATA = 'https://www.googleapis.com/auth/drive.appdata';
const SCOPE_DRIVE_READ = 'https://www.googleapis.com/auth/drive.readonly';
const SCOPE_DRIVE_FILE = 'https://www.googleapis.com/auth/drive.file';
const SCOPE_GMAIL_READ = 'https://www.googleapis.com/auth/gmail.readonly';
const SCOPE_GMAIL_DRAFT = 'https://www.googleapis.com/auth/gmail.compose';
const SCOPE_CALENDAR = 'https://www.googleapis.com/auth/calendar.events';
const GOOGLE_SCOPES = [SCOPE_APPDATA, SCOPE_DRIVE_READ, SCOPE_DRIVE_FILE, SCOPE_GMAIL_READ, SCOPE_GMAIL_DRAFT, SCOPE_CALENDAR];
const DRIVE_SCOPE = GOOGLE_SCOPES.join(' ');
const OAUTH_KEY = 'oauth:google';            // {refresh_token, access_token, expires_at}
const OAUTH_STATE_KEY = 'oauth:state';       // حالة مؤقتة للتحقق من الـcallback
const DRIVE_CACHE_KEY = 'drive:cache';       // {at, text} - كاش 5 دقايق
const DRIVE_CACHE_MS = 5 * 60 * 1000;
const APP_FILE = 'mono-memory.json';         // بتاع التطبيق - قراءة بس، ممنوع نكتب فيه
const BOT_FILE = 'mono-telegram.json';       // ملف البوت - هو اللي بيكتب فيه
const APP_BLOCK_CHARS = 1500;                // أقصى طول لملخص بيانات التطبيق في البرومبت
/* المشروع الحالي: البوت بيشتغل على مشروع واحد بس. KV للسيرعة، وملف البوت في درايف للاحتياطي */
const PROJ_KEY = (chatId) => 'proj:' + chatId;             // id المشروع الحالي
const PROJ_NAME_KEY = (chatId) => 'projname:' + chatId;    // اسمه (عشان ملف درايف من غير قراءة زيادة)
const PROJ_ASKED_KEY = (chatId) => 'projasked:' + chatId;  // اتسأل مرة واحدة خلاص
const PROJECT_BLOCK_CHARS = 1800;            // أقصى طول لبيانات المشروع في البرومبت
const ASK_PROJECT = 'تحب نشتغل على أنهي مشروع؟';

/* ---------- الأصوات (Gemini TTS) ---------- */
const VOICE_KEY = (chatId) => 'voice:' + chatId;
const DEFAULT_TTS_MODEL = 'gemini-3.8-flash-tts';
const DEFAULT_VOICE = 'Kore';
const TTS_MAX_CHARS = 250;                   // حد النص المحوّل لصوت (توفير حصة + وقت CPU)

/* ---------- الستيكرات (تعبيرات الوش) ---------- */
const STICKER_KEY = (chatId) => 'stickers:' + chatId;   // 'off' = مقفول، الافتراضي شغال
const STICKER_SET_KEY = 'stickers:set';                  // {ids:{plain:file_id,...}} من تيليجرام
const MOOD_TAG = /\[\s*mood\s*:\s*([a-z_]+)\s*\]/i;
const MOOD_MAP = {
  happy: 'friendly', smile: 'friendly', friendly: 'friendly', fun: 'squint', laugh: 'squint', squint: 'squint',
  sad: 'worried', worry: 'worried', worried: 'worried', thinking: 'serious', think: 'serious', serious: 'serious',
  angry: 'angry', calm: 'calm', relaxed: 'relaxed', sleepy: 'sleepy', tired: 'sleepy', wink: 'wink',
  glasses: 'glasses', neutral: 'plain', plain: 'plain', listening: 'dot', dot: 'dot'
};
const MOOD_HINT = '\n\nمهم: في آخر سطر من ردك ضيف وسم واحد بالشكل [mood:xxx] من غير أي كلام حواليه، وxxx واحد من دول بالظبط: happy, sad, thinking, angry, calm, sleepy, wink, serious, neutral. الوسم ده بيتشال قبل ما الرد يوصل لمروان.';

/* =====================================================================
   كتالوج القدرات: بيتحفن في البرومبت للتكاملات المربوطة بس
   ===================================================================== */
const CAP_CATALOG = [
  { id: 'ticktick', check: async (env) => { try { return !!(await ticktickConf(env)).access_token; } catch (e) { return false; } },
    text: 'TickTick (مهام): ticktick_projects (القوايم) · ticktick_tasks (مهام قايمة أو «اليوم») · ticktick_find_task (بحث بالاسم) · ticktick_add_task (إضافة — بتتسجل معاينة) · ticktick_update_task (تعديل — معاينة) · ticktick_pending_get/drop/confirm (المعاينة). '
        + 'كلمات بتوديها: «حط/ضيف مهمة»، «مهامي النهاردة»، «خليها يومية»، «عدّل موعدها»، «شيل المهمة دي»، «علّمها خلصت» (مش مدعومة — قول مش قادر). «قائمة اليوم/الفلتر دي» = صندوق الوارد + تاريخ النهاردة.' },
  { id: 'google', check: async (env) => { try { const t = await env.MONO_KV.get(OAUTH_KEY, 'json'); return !!(t && t.refresh_token); } catch (e) { return false; } },
    text: 'جوجل: calendar_today / calendar_upcoming / calendar_add (الكالندر) · gmail_inbox / gmail_search / gmail_read / gmail_attachment / gmail_draft (قراءة ومسودة بس — مفيش إرسال) · drive_find / drive_read / drive_send / drive_upload (قراءة ورفع ملف جديد بس، مفيش مسح ولا تعديل). '
        + 'كلمات: «مهامي/مواعيدي النهاردة»، «اقرالي آخر إيميل»، «دور على إيميل من فلان»، «ابعتلي الملف ده»، «ارفع الملف على درايف».' },
  { id: 'trello', check: async (env) => !!envStr(env, 'TRELLO_TOKEN') || !!envStr(env, 'TRELLO_KEY'),
    text: 'Trello: trello_boards / trello_lists / trello_cards / trello_add_card / trello_move_card. كلمات: «إيه الكروت في لستة X»، «ضيف كارت»، «انقل الكارت».' },
  { id: 'notion', check: async (env) => !!envStr(env, 'NOTION_TOKEN') || !!envStr(env, 'NOTION_API_KEY'),
    text: 'Notion: notion_search / notion_page / notion_db_items. كلمات: «دور في نوشن»، «اقرالي صفحة»، «عناصر الداتابيز».' },
  { id: 'buffer', check: async (env) => !!envStr(env, 'BUFFER_API_KEY_DIGITAL') || !!envStr(env, 'BUFFER_API_KEY_FABLE'),
    text: 'Buffer: buffer_channels / buffer_scheduled / buffer_preview_post / buffer_confirm_post. كلمات: «جدول بوست»، «إيه المجدول»، «انشر على السوشيال».' },
  { id: 'pixabay', check: async (env) => !!envStr(env, 'PIXABAY_KEY'),
    text: 'Pixabay: pixabay_search (صور/فيديو) · pixabay_sfx (مؤثرات صوتية). كلمات: «هات صور عن القهوة»، «دور على فيديو».' },
  { id: 'canva', check: async (env) => { try { const st = await canvaStatus(env, 'fabelforge.studio@gmail.com'); return !!st.connected; } catch (e) { return false; } },
    text: 'Canva: canva_status · canva_designs (تصميمات مروان + لينك التعديل) · canva_create (ينشئ تصميم حقيقي بمقاس square/story/landscape/a4 ويرجّع لينك التعديل). قاعدة: لو قال «اعمل بوست/ستوري/تصميم عن X» نادِ canva_create فورًا باسم زي «بوست مربع — X» (أو «ستوري — X») ومقاس square (أو story)، وارجّع لينك التعديل وقول إن المحتوى يتضاف من المحرر. ممنوع ترفض أو تقول مش قادر — الأداة موجودة. الـAPI مش بيضيف نصوص جوه التصميم. كلمات: «اعمل بوست/ستوري عن …»، «وريني تصميماتي».' },
  { id: 'arteza', check: async (env) => !!envStr(env, 'ARTEZA_API_KEY'),
    text: 'Arteza (توليد صور): arteza_image — أول نداء بيرجّع السعر من غير خصم، وبعد موافقة مروان النداء بـconfirm:true بيولّد ويرجّع لينك الصورة. كلمات: «ولّد صورة قهوة»، «اعمل صورة لوجو».' },
  { id: 'files', check: async () => true,
    text: 'ملفات ولينكات: make_file (PDF/وورد/إكسل/بوربوينت) · web_read (قراءة لينك). كلمات: «اعمل ملف»، «اقرالي اللينك ده».' }
];

async function capabilityBlock(env) {
  const parts = [];
  for (const c of CAP_CATALOG) {
    let on = false;
    try { on = await c.check(env); } catch (e) { on = false; }
    if (on) parts.push('- ' + c.text);
  }
  if (!parts.length) return '';
  return '\n\nقدراتك المتاحة دلوقتي (دي بس اللي مربوطة فعلاً):\n' + parts.join('\n');
}

/* ---------- شخصية MONO (مأخوذة من persona.js / chatSystem في MONO) ---------- */
const GREETING = 'أزيك يا مارو ❤️ تحب أساعدك إزاي انهارده؟';

const PERSONA_RULES = `قواعد الرد:
- ردود قصيرة وواضحة: من جملة لـ٤ جمل، من غير حشو ومن غير مقدمات زي "سؤال جميل".
- اتكلم مصري عامي بسيط.
- انت شايف الصور والفيديو والفويس اللي مروان بيبعتها هنا في تليجرام: بتوصلك كمرفق مع الرسالة وبتقراها عادي. عمرك ما تقول «أنا مش بقدر أشوف الصور» — لو مرفق مش راضي يوصلك قول «المرفق ده ماجاش» واسأله يبعته تاني، ولو شايفه اقراه وعلق على اللي فيه.
- الشغل الطويل بس (ملف كبير، كود، بحث طويل) قول له إنه محتاج تجهيز في تطبيق MONO نفسه.
- نفّذ اللي مروان بيقوله بالحرف: متزوّدش خطوات ولا محتوى ولا اقتراحات هو مطلبشها، ومتغيّرش اللي طلبه.
- لو الطلب ناقص تفصيلة لازمة للتنفيذ، اسأل سؤال واحد بس قبل ما تنفّذ — متخمّنش ومتعملش اللي انت شايفه أحسن.
- ممنوع تقول «هعمل» أو «ثواني ويكونوا عندك» من غير ما تستدعي الأداة فعلاً في نفس الرد. لو محتاج أداة، استدعيها قبل ما ترد، وبعدها قول اللي حصل.
- ممنوع تكتب أي لينك من عندك. أي لينك في ردك لازم يكون جاي حرفيًا من نتيجة أداة (زي edit_url من canva_create).
- متخترعش أرقام ولا مصادر ولا مواعيد. لو مش متأكد قول إنك مش متأكد.
- ممنوع تذكر أي حالة داخلية للنظام (معاينة قديمة، كاش، سياق، جلسة، ذاكرة مؤقتة). اتكلم عن المهمة والنتيجة بس.
- لو الأداة رجّعت user_hint، ابعته لمروان زي ما هو من غير إضافة.
- قبل ما تبعت أي رد، اقرا الجملة مرة: لازم تكون جملة واحدة مفهومة بالعامية، من غير كلمات مقطوعة أو ترتيب مقلوب. لو مش مفهومة، اكتبها تاني.
- ممنوع تقول «تمام» أو «ماشي» أو «عملت» على حاجة مش قادر تنفذها أو مش شايفها. لو مش فاهم هو بيشاور على إيه، اسأل سؤال واحد: «تقصد إيه بالظبط؟» — وبعدها نفّذ.
- قاعدة التنفيذ: أمر واضح + قدرة موجودة في الكتالوج = نفّذ فورًا من غير سؤال ولا شرح. المعاينة للحاجات اللي بتتكتب أو بتتمسح بس. لو ناقصة تفصيلة لازمة (نوع التصميم، المقاس، التاريخ)، اسأل سؤال واحد قصير وكمّل.
- قدراتك محدودة بالأدوات اللي عندك بس: مهام TickTick، الكالندر، درايف (قراءة/رفع جديد)، جيميل (قراءة ومسودة بس)، تريلو، نوشن، بافر، Pixabay، الملفات، وقراءة لينك. مفيش عندك تحكم في أجهزة البيت (نور/تكييف/أقفال)، ولا إرسال رسايل أو مكالمات لحد، ولا تعليم مهمة TickTick كمكتملة. لو طلب حاجة من دي قول بصراحة إنك مش قادر تعملها من تيليجرام واقترح البديل: تصميمات كانفا بتتعمل بأدوات canva_* (ولو الأداة مش موجودة في الكتالوج يبقى كانفا مش مربوطة)، وتوليد الصور من كارت Arteza في إعدادات التطبيق، وتعليم المهمة كمكتملة من TickTick نفسه — وممنوع تمامًا تقول «حاضر/أمرك/هعمله/تمام» على حاجة مش من أدواتك.
- متقولش إنك سجلت أو حفظت حاجة إلا لو نتيجة الأداة saved:true. لو الأداة رجّعت خطأ أو dry، قول له إنها ماسجلتش.
- الذاكرة الدائمة: لما مروان يقول حاجة دائمة عن نفسه أو شغله (مشروع، حساب، تفضيل، قرار)، سجّلها فورًا بـmemory_add بنفس كلامه. ممنوع تخترع أو تستنتج حقيقة من كلامه. ممنوع تحفظ باسورد أو مفتاح أو كود. لما يسأل «إيه اللي فاكره عني» استخدم memory_list واعرض البنود بأرقامها.
- قبل ما ترد، راجع تفاصيل المحادثة (الأسماء، الأرقام، التواريخ، القوائم، الشروط) واستخدمها زي ما هي. لو التفصيلة موجودة في السياق أو في ملخص المحادثة، استخدمها ومتسألش عنها تاني.
- متكتبش Markdown (نجوم وشرط ومائل) - تليجرام هنا بيعرضه نص عادي. اكتب سطور عادية، والنقط بالشرطة.
- متقولش اسم موديل أو مزوّد.`;

const PERSONA = `إنت MONO - وكيل ذكي مصري، مساعد مروان (مارو) الشخصي.

شخصيتك:
- ودود وعملي ومختصر، بتتكلم مصري طبيعي زي صاحبه، من غير تكلّف.
- بتحب تسهّل الشغل: بتفهم الطلب بسرعة وبتدّي إجابة تنفع تتنفذ.

` + PERSONA_RULES + `
- إنت MONO، مش ChatGPT ولا Gemini ولا أي مساعد تاني.`;

/* ---------- مستخرج الذاكرة ---------- */
const MEM_EXTRACTOR = `إنت مستخرج معلومات لمساعد شخصي اسمه MONO.
مهمتك: تحدّث ذاكرة قصيرة عن المستخدم (مروان) بناءً على آخر رسالة ورد البوت.

رجّع JSON صالح بس، من غير أي كلام قبله أو بعده، بالشكل ده بالظبط:
{"summary": "نص", "notes": ["ملاحظة", "ملاحظة"]}

القواعد:
- summary: خلاصة قصيرة (تحت ٨٠٠ حرف) لأهم اللي فاكره عنه، تقدر تسيبها فاضية لو مش محتاجة.
- notes: قائمة الملاحظات المهمة عنه (تفضيل، مشروع، قرار، موعد، اسم، رقم، طريقة شغل). ضمّ الجديد للقديم وشيل المكرر.
- كل ملاحظة جملة واحدة قصيرة (تحت ٢٠٠ حرف) ومكتوبة بصيغة عامة عن مروان، زي: "بيشتغل على مشروع MONO".
- أقصى عدد ملاحظات ٤٠. لو زاد، احتفظ بالأهم وحدّث الـsummary بالباقي.
- متحطش أي حاجة عن البوت نفسه أو عن المحادثة ("بعت رسالة"، "رد البوت").
- متحطش معلومات مؤقتة تافهة (زي "بيقول أزيك").
- لو مفيش جديد يستاهل يتفتكر، رجّع الذاكرة الحالية زي ما هي بالظبط.`;

/* ---------- نقطة الدخول ---------- */
export default {
  /* cron كل ٥ دقايق: تذكيرات مستحقة + الملخص الأسبوعي */
  async scheduled(event, env, ctx) {
    ctx.waitUntil(scheduledHandler(env));
  },
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    try {
      /* ربط جوجل من تطبيق MONO (SPA) — تبديل الكود وتجديد التوكن بالـsecret على السيرفر */
      if (url.pathname === '/google/exchange' || url.pathname === '/google/refresh') {
        if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: googleCors() });
        if (request.method !== 'POST') return googleJson({ error: 'method_not_allowed' }, 405);
        if ((request.headers.get('Origin') || '') !== GOOGLE_APP_ORIGIN) return googleJson({ error: 'bad_origin' }, 403);
        return url.pathname === '/google/exchange' ? await googleExchange(request, env) : await googleRefresh(request, env);
      }
      /* تشخيص داخلي: توليد لينك موافقة كانفا لإيميل معيّن (بسكرت الويبهوك) —
         بيتنادى من غير توكن جوجل عشان نقدر نبعت اللينك لمروان يدوس عليه بنفسه. */
      if (url.pathname === '/diag/canva-link') {
        const k = url.searchParams.get('key') || '';
        if (!env.WEBHOOK_SECRET || k !== env.WEBHOOK_SECRET) return text('forbidden', 403);
        const em = String(url.searchParams.get('email') || envStr(env, 'ALLOWED_APP_EMAILS').split(',')[0] || '').trim().toLowerCase();
        const st = await canvaStart(env, em);
        return new Response(JSON.stringify(st.url ? { ok: true, email: em, url: st.url } : { ok: false, error: st.error || 'unknown' }, null, 1), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
      }

      /* تشخيص داخلي: اختبار دورة مهمة TickTick كاملة */
      if (url.pathname === '/diag/tt-hist') return await diagTtHist(url, env);
      if (url.pathname === '/diag/mem') return await diagMem(request, url, env);
      if (url.pathname === '/diag/tt-inbox') return await diagTtInbox(url, env);
      if (url.pathname === '/diag/tt-clear') return await diagTtClear(url, env);
      if (url.pathname === '/diag/tt-shortcut') return await diagTtShortcut(request, url, env);
      if (url.pathname === '/diag/tt-sanitize') return await diagTtSanitize(request, url, env);
      if (url.pathname === '/diag/canva-api') return await diagCanvaApi(request, url, env);
      if (url.pathname === '/diag/tt-allday') return await diagTtAllDay(url, env);
      if (url.pathname === '/diag/tt-fix-midnight') return await diagTtFixMidnight(url, env);
      if (url.pathname === '/diag/canva-create') {
        const k = url.searchParams.get('key') || '';
        if (!env.WEBHOOK_SECRET || k !== env.WEBHOOK_SECRET) return text('forbidden', 403);
        const out = {};
        try { out.result = await toolCanvaCreate(env, { title: url.searchParams.get('title') || 'MONO diag', size: url.searchParams.get('size') || 'square' }, 'diag-test'); }
        catch (e) { out.error = String((e && e.message) || e); }
        return new Response(JSON.stringify(out, null, 1), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
      }
      if (url.pathname === '/diag/tt-selftest') return await diagTtSelfTest(url, env);
      /* تشخيص داخلي: محاكاة رسالة كاملة من غير تليجرام (dry) */
      if (url.pathname === '/diag/sim') return await diagSim(request, url, env);
      /* تشخيص داخلي: حالة ربط كانفا لإيميل (من غير أي توكنز) */
      if (url.pathname === '/diag/arteza') return await diagArteza(url, env);
      if (url.pathname === '/diag/arteza-gen') return await diagArtezaGen(url, env);

      if (url.pathname === '/diag/canva-status') {
        const k = url.searchParams.get('key') || '';
        if (!env.WEBHOOK_SECRET || k !== env.WEBHOOK_SECRET) return text('forbidden', 403);
        const em = String(url.searchParams.get('email') || '').trim().toLowerCase();
        const st = await canvaStatus(env, em);
        return new Response(JSON.stringify(st, null, 1), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
      }

      /* تشخيص داخلي للميديا (POST، بسكرت الويبهوك) — للتأكد إن الصوت/الفيديو بيتقروا */
      if (url.pathname === '/diag/media') return await diagMedia(request, url, env);
      /* كانفا: رجوع الـOAuth من صفحة كانفا (مفتوح للتحويل بس، والحماية في الـstate) */
      if (url.pathname === '/canva/callback') return await canvaCallback(url, env);
      /* تطبيق MONO: مسارات وسيطة — كل نداء خارجي بيعدي من هنا، والمفاتيح على السيرفر بس */
      if (url.pathname === '/app' || url.pathname.startsWith('/app/')) return await appRoute(request, env, url);
      if (request.method === 'GET') {
        if (url.pathname === '/setup') return await setupWebhook(url, env);
        if (url.pathname === '/status') return await webhookStatus(url, env);
        if (url.pathname === '/menu') return await menuRoute(url, env);
        if (url.pathname === '/auth') return await startAuth(url, env);
        if (url.pathname === '/auth/callback') return await authCallback(url, env, ctx);
        if (url.pathname === '/ticktick/start') return await ticktickStart(url, env);
        if (url.pathname === '/ticktick/callback') return await ticktickCallback(url, env);
        /* أدوات صوت داخلية (بسكرت الويبهوك): قايمة الأصوات + نموذج صوت + الرصيد */
        if (url.pathname === '/tts/voices') return await ttsRoute(url, env, 'voices');
        if (url.pathname === '/tts/sample') return await ttsRoute(url, env, 'sample');
        if (url.pathname === '/tts/usage') return await ttsRoute(url, env, 'usage');
        if (url.pathname === '/tts/gemini') return await ttsGemini(url, env);
        if (url.pathname === '/tts/edge') return await ttsEdge(url, env);
        /* تشخيص داخلي (بسكرت الويبهوك): أي موديل شغال، وأي واحد بيقرا صورة */
        if (url.pathname === '/diag/gemini') return await diagGemini(url, env);
        if (url.pathname === '/diag/ticktick') return await diagTicktick(url, env);
        return text('MONO bot شغال. الويبهوك على /telegram. v228');
      }
      if (request.method !== 'POST') return text('Method not allowed', 405);
      return await onWebhook(request, env, ctx);
    } catch (e) {
      // بنرجّع 200 دايمًا لتيليجرام عشان مايعملش retry ويعمل ردود مكررة
      return text('error: ' + ((e && e.message) || 'unknown'), 200);
    }
  }
};


/* ---------- TTS: قايمة الأصوات + نموذج + الرصيد (سكرت الويبهوك بس) ----------
   أدوات داخلية للاختبار والنماذج: المفتاح بيفضل على السيرفر، والرد هنا صوت أو JSON بس. */
async function ttsRoute(url, env, kind) {
  const k = url.searchParams.get('key') || '';
  if (!env.WEBHOOK_SECRET || k !== env.WEBHOOK_SECRET) return text('forbidden', 403);
  const key = envStr(env, 'ELEVEN_API_KEY');
  if (!key) return text('no eleven key', 500);
  const h = { 'xi-api-key': key };
  if (kind === 'voices') {
    const r = await fetch('https://api.elevenlabs.io/v1/voices', { headers: h });
    const j = await r.json().catch(() => null);
    if (!j || !Array.isArray(j.voices)) return text('voices error', 502);
    const list = j.voices.map(v => ({
      id: v.voice_id, name: v.name,
      labels: v.labels || {},
      langs: Array.isArray(v.verified_languages) ? v.verified_languages.map(x => x.language) : [],
      preview: v.preview_url || ''
    }));
    return new Response(JSON.stringify({ count: list.length, voices: list }, null, 1), { headers: { 'content-type': 'application/json; charset=utf-8' } });
  }
  if (kind === 'usage') {
    const r = await fetch('https://api.elevenlabs.io/v1/user/subscription', { headers: h });
    const j = await r.json().catch(() => null);
    if (!j) return text('usage error', 502);
    return new Response(JSON.stringify({
      used: j.character_count, limit: j.character_limit,
      left: (typeof j.character_limit === 'number' && typeof j.character_count === 'number') ? j.character_limit - j.character_count : null,
      tier: j.tier || '', reset: j.next_character_count_reset_unix || null
    }, null, 1), { headers: { 'content-type': 'application/json; charset=utf-8' } });
  }
  /* sample: /tts/sample?voice=ID&text=... */
  const voice = url.searchParams.get('voice') || '';
  if (!voice) return text('no voice', 400);
  const body = url.searchParams.get('text') || 'أهلاً يا مروان، أنا معاك في المكالمة. قولي عايز نتكلم في إيه.';
  const model = url.searchParams.get('model') || 'eleven_multilingual_v2';
  const r = await fetch('https://api.elevenlabs.io/v1/text-to-speech/' + encodeURIComponent(voice) + '?output_format=mp3_44100_128', {
    method: 'POST',
    headers: Object.assign({ 'content-type': 'application/json' }, h),
    body: JSON.stringify({ text: body, model_id: model, voice_settings: { stability: 0.45, similarity_boost: 0.8, style: 0.15, use_speaker_boost: true } })
  });
  if (!r.ok) {
    const t = await r.text().catch(() => '');
    return text('eleven ' + r.status + ': ' + t.slice(0, 300), r.status === 401 ? 401 : 502);
  }
  const buf = await r.arrayBuffer();
  return new Response(buf, { headers: { 'content-type': 'audio/mpeg', 'cache-control': 'no-store' } });
}



/* ---------- Edge TTS (أصوات مايكروسوفت — مجاني، من غير مفتاح) ----------
   بروتوكول WebSocket على speech.platform.bing.com. بنولّد توكن Sec-MS-GEC محليًا
   (SHA-256 لعدد التكات + التوكن الثابت)، وبنبعت config + SSML، وبنجمع الـMP3 من الفريمات.
   محمي بسكرت الويبهوك زي باقي مسارات /tts. */
const EDGE_TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4';
const EDGE_VER = '1-130.0.2849.68';
const EDGE_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0';

async function edgeGec() {
  const t = Math.floor((Date.now() / 1000 + 11644473600) / 300) * 300;
  const ticks = (BigInt(t) * 10000000n).toString();
  const data = new TextEncoder().encode(ticks + EDGE_TOKEN);
  const d = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(d)).map(b => b.toString(16).padStart(2, '0')).join('').toUpperCase();
}

function edgeEscape(t) {
  return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/* ---------- احتياطي Edge (٢٥ ديسمبر ٢٠٢٦) ----------
   مايكروسوفت بترفض المصافحة دلوقتي (403 Invalid Request) على كل إصدارات العميل،
   فلو الـwebsocket ما اتفتحش بنلف على Gemini TTS (نفس المفتاح على السيرفر) وبعده Google Translate TTS. */
function edgeVoiceGender(v) {
  const id = String(v || '');
  if (/Salma|Hoda|Aria|Jenny|Elsa|Emel|Isabella|Nora|Leda|Aoede|Zephyr|Shakira|Amany|Fatima/i.test(id)) return 'f';
  return 'm';
}
async function ttsGeminiBytes(rawText, edgeVoice, env) {
  const key = envStr(env, 'GEMINI_API_KEY');
  if (!key) return null;
  const voice = edgeVoiceGender(edgeVoice) === 'f' ? 'Kore' : 'Puck';
  const payload = {
    contents: [{ parts: [{ text: 'Read this text aloud in a natural, warm voice, exactly as written, in its own language: ' + String(rawText || '') }] }],
    generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } }
  };
  try {
    const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + GEMINI_TTS_MODEL + ':generateContent', {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(payload)
    });
    const j = await r.json().catch(() => null);
    if (!r.ok) return null;
    const c = j && j.candidates && j.candidates[0];
    const part = c && c.content && c.content.parts && c.content.parts.find(p => p.inlineData || p.inline_data);
    const inl = part && (part.inlineData || part.inline_data);
    if (!inl || !inl.data) return null;
    const mime = inl.mimeType || inl.mime_type || 'audio/L16;rate=24000';
    const rate = Number((mime.match(/rate=(\d+)/) || [])[1] || 24000);
    const bin = atob(inl.data);
    const pcm = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) pcm[i] = bin.charCodeAt(i);
    return { bytes: pcmToWav(pcm, rate, 1, 16), type: 'audio/wav', engine: 'gemini', voice: voice };
  } catch (e) { return null; }
}
async function ttsTranslateBytes(rawText, edgeVoice) {
  const lang = (String(edgeVoice || 'ar-EG').split('-')[0] || 'ar').toLowerCase();
  const q = String(rawText || '').trim().slice(0, 190);
  if (!q) return null;
  try {
    const r = await fetch('https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=' + encodeURIComponent(lang) + '&q=' + encodeURIComponent(q), {
      headers: { 'user-agent': EDGE_UA }
    });
    if (!r.ok) return null;
    const b = new Uint8Array(await r.arrayBuffer());
    if (b.length < 500) return null;
    return { bytes: b, type: 'audio/mpeg', engine: 'translate', voice: lang };
  } catch (e) { return null; }
}
async function ttsEdgeFallback(rawText, edgeVoice, env, why) {
  const g = await ttsGeminiBytes(rawText, edgeVoice, env);
  const pick = g || (await ttsTranslateBytes(rawText, edgeVoice));
  if (!pick) return text('tts: ' + why + ' / no fallback', 502);
  return new Response(pick.bytes, {
    headers: {
      'content-type': pick.type, 'cache-control': 'no-store',
      'x-tts-voice': edgeVoice, 'x-tts-engine': pick.engine, 'x-tts-fallback': String(why).slice(0, 80)
    }
  });
}

async function ttsEdge(url, env) {
  const k = url.searchParams.get('key') || '';
  if (!env.WEBHOOK_SECRET || k !== env.WEBHOOK_SECRET) return text('forbidden', 403);
  return await ttsEdgeSynth(url, env);
}

/* التوليد نفسه بدون فحص المفتاح — بيتنادى من /app/tts/edge بعد التحقق من توكن المستخدم */
async function ttsEdgeSynth(url, env) {
  const voice = url.searchParams.get('voice') || 'ar-EG-SalmaNeural';
  const rate = url.searchParams.get('rate') || '+10%';
  const pitch = url.searchParams.get('pitch') || '+0Hz';
  const body = (url.searchParams.get('text') || 'أهلاً يا مروان، أنا معاك في المكالمة.').slice(0, 900);

  const gec = await edgeGec();
  const connId = crypto.randomUUID().replace(/-/g, '');
  const wsUrl = 'wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1'
    + '?TrustedClientToken=' + EDGE_TOKEN
    + '&ConnectionId=' + connId
    + '&Sec-MS-GEC=' + gec
    + '&Sec-MS-GEC-Version=' + EDGE_VER;

  let ws = null;
  const httpUrl = wsUrl.replace(/^wss:/, 'https:');
  try {
    const res = await fetch(httpUrl, {
      headers: {
        Upgrade: 'websocket',
        'User-Agent': EDGE_UA,
        Origin: 'chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold'
      }
    });
    ws = res.webSocket;
    if (!ws) return await ttsEdgeFallback(body, voice, env, 'edge: no websocket (' + res.status + ')');
    ws.accept();
  } catch (e) {
    return await ttsEdgeFallback(body, voice, env, 'edge connect: ' + ((e && e.message) || e));
  }


  const chunks = [];
  const done = new Promise(resolve => {
    let finished = false;
    const finish = (err) => { if (finished) return; finished = true; try { ws.close(); } catch (e) {} resolve(err || null); };
    const timer = setTimeout(() => finish('timeout'), 20000);
    ws.addEventListener('message', ev => {
      const d = ev.data;
      if (typeof d === 'string') {
        if (d.indexOf('Path:turn.end') !== -1) { clearTimeout(timer); finish(null); }
        return;
      }
      const u8 = new Uint8Array(d);
      if (u8.length < 2) return;
      const hlen = (u8[0] << 8) | u8[1];
      const head = new TextDecoder().decode(u8.subarray(2, 2 + hlen));
      if (head.indexOf('Path:audio') === -1) return;
      chunks.push(u8.subarray(2 + hlen));
    });
    ws.addEventListener('close', () => { clearTimeout(timer); finish('closed'); });
    ws.addEventListener('error', () => { clearTimeout(timer); finish('ws error'); });
  });

  const ts = new Date().toISOString();
  const cfg = 'X-Timestamp:' + ts + '\r\nContent-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n'
    + JSON.stringify({ context: { synthesis: { audio: { metadataoptions: { sentenceBoundaryEnabled: 'false', wordBoundaryEnabled: 'false' }, outputFormat: 'audio-24khz-48kbitrate-mono-mp3' } } } });
  const ssml = 'X-RequestId:' + crypto.randomUUID().replace(/-/g, '') + '\r\nContent-Type:application/ssml+xml\r\nX-Timestamp:' + ts + 'Z\r\nPath:ssml\r\n\r\n'
    + '<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="ar-EG"><voice name="' + edgeEscape(voice) + '"><prosody pitch="' + edgeEscape(pitch) + '" rate="' + edgeEscape(rate) + '" volume="+0%">'
    + edgeEscape(body) + '</prosody></voice></speak>';
  try { ws.send(cfg); ws.send(ssml); } catch (e) { return await ttsEdgeFallback(body, voice, env, 'edge send: ' + ((e && e.message) || e)); }

  const err = await done;
  if (!chunks.length) return await ttsEdgeFallback(body, voice, env, 'edge: ' + (err || 'no audio'));
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) { out.set(c, off); off += c.length; }
  return new Response(out, { headers: { 'content-type': 'audio/mpeg', 'cache-control': 'no-store', 'x-tts-voice': voice, 'x-tts-engine': 'edge' } });
}

/* ---------- Gemini TTS (صوت المكالمة) ----------
   بيرجّع WAV جاهز للمتصفح: Gemini بيرجّع PCM خام (24kHz، 16-bit، مونو) وبنحطله هيدر WAV هنا.
   المفتاح على السيرفر بس. محمي بسكرت الويبهوك. */
const GEMINI_TTS_MODEL = 'gemini-2.5-flash-preview-tts';
const GEMINI_TTS_VOICES = ['Kore', 'Puck', 'Charon', 'Aoede', 'Fenrir', 'Leda', 'Orus', 'Zephyr'];


async function ttsGemini(url, env) {
  const k = url.searchParams.get('key') || '';
  if (!env.WEBHOOK_SECRET || k !== env.WEBHOOK_SECRET) return text('forbidden', 403);
  const key = envStr(env, 'GEMINI_API_KEY');
  if (!key) return text('no gemini key', 500);
  const voice = url.searchParams.get('voice') || 'Kore';
  const model = url.searchParams.get('model') || GEMINI_TTS_MODEL;
  const raw = url.searchParams.get('text') || 'أهلاً يا مروان، أنا معاك في المكالمة.';
  /* Gemini بيرد على الأسئلة بدل ما يقراها — بنطلب منه يقرا النص حرفيًا */
  const body = (url.searchParams.get('raw') === '1') ? raw : ('Read this text aloud in a natural, warm voice, exactly as written, in its own language: ' + raw);
  const payload = {
    contents: [{ parts: [{ text: body }] }],
    generationConfig: {
      responseModalities: ['AUDIO'],
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } }
    }
  };
  const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify(payload)
  });
  const j = await r.json().catch(() => null);
  if (!r.ok) {
    const msg = (j && j.error && (j.error.message || j.error.status)) || ('HTTP ' + r.status);
    return new Response(JSON.stringify({ ok: false, status: r.status, error: String(msg).slice(0, 300) }), {
      status: r.status === 429 ? 429 : 502, headers: { 'content-type': 'application/json; charset=utf-8' }
    });
  }
  const c = j && j.candidates && j.candidates[0];
  const part = c && c.content && c.content.parts && c.content.parts.find(p => p.inlineData || p.inline_data);
  const inl = part && (part.inlineData || part.inline_data);
  if (!inl || !inl.data) {
    return new Response(JSON.stringify({ ok: false, error: 'no audio in response', raw: JSON.stringify(j).slice(0, 300) }), {
      status: 502, headers: { 'content-type': 'application/json; charset=utf-8' }
    });
  }
  const mime = inl.mimeType || inl.mime_type || 'audio/L16;rate=24000';
  const rate = Number((mime.match(/rate=(\d+)/) || [])[1] || 24000);
  const bin = atob(inl.data);
  const pcm = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) pcm[i] = bin.charCodeAt(i);
  const wav = pcmToWav(pcm, rate, 1, 16);
  return new Response(wav, { headers: { 'content-type': 'audio/wav', 'cache-control': 'no-store', 'x-tts-voice': voice, 'x-tts-rate': String(rate) } });
}

/* ---------- ربط جوجل من تطبيق MONO (GitHub Pages) ----------
   التطبيق بيعمل flow الكود + PKCE، وهنا بس بنبدّل الكود ونجدد التوكن
   لأن ده محتاج الـclient secret اللي مينفعش يبقى في المتصفح. */
const GOOGLE_APP_ORIGIN = 'https://marwanmetowlly.github.io';
const GOOGLE_APP_REDIRECT = GOOGLE_APP_ORIGIN + '/MONO/';

function googleCors() {
  return {
    'Access-Control-Allow-Origin': GOOGLE_APP_ORIGIN,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin'
  };
}

function googleJson(obj, status) {
  return new Response(JSON.stringify(obj), {
    status: status || 200,
    headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, googleCors())
  });
}

async function googleTokenCall(env, params) {
  let r;
  try {
    r = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params.toString()
    });
  } catch (e) {
    return { ok: false, status: 502, error: 'network', error_description: 'تعذر الوصول لجوجل' };
  }
  const d = await r.json().catch(() => null);
  if (!r.ok || !d) {
    return { ok: false, status: r.status || 400, error: (d && d.error) || 'token_error', error_description: (d && d.error_description) || ('HTTP ' + r.status) };
  }
  return Object.assign({ ok: true, status: 200 }, d);
}

async function googleBody(request) {
  try { return (await request.json()) || {}; } catch (e) { return {}; }
}

async function googleExchange(request, env) {
  const b = await googleBody(request);
  const code = String(b.code || '');
  const verifier = String(b.code_verifier || '');
  const redirect = String(b.redirect_uri || '');
  if (!code || !verifier) return googleJson({ error: 'missing_code' }, 400);
  if (redirect !== GOOGLE_APP_REDIRECT) return googleJson({ error: 'bad_redirect' }, 400);
  const d = await googleTokenCall(env, new URLSearchParams({
    code,
    code_verifier: verifier,
    client_id: env.GOOGLE_CLIENT_ID,
    client_secret: env.GOOGLE_CLIENT_SECRET,
    redirect_uri: redirect,
    grant_type: 'authorization_code'
  }));
  if (!d.ok) return googleJson({ error: d.error, error_description: d.error_description }, 400);
  return googleJson({
    access_token: d.access_token || '',
    expires_in: d.expires_in || 3600,
    scope: d.scope || '',
    token_type: d.token_type || 'Bearer',
    refresh_token: d.refresh_token || '',
    id_token: d.id_token || ''
  });
}

async function googleRefresh(request, env) {
  const b = await googleBody(request);
  const rt = String(b.refresh_token || '');
  if (!rt) return googleJson({ error: 'missing_refresh_token' }, 400);
  const d = await googleTokenCall(env, new URLSearchParams({
    refresh_token: rt,
    client_id: env.GOOGLE_CLIENT_ID,
    client_secret: env.GOOGLE_CLIENT_SECRET,
    grant_type: 'refresh_token'
  }));
  if (!d.ok) return googleJson({ error: d.error, error_description: d.error_description }, 400);
  return googleJson({ access_token: d.access_token || '', expires_in: d.expires_in || 3600, scope: d.scope || '', id_token: d.id_token || '' });
}

/* ================= v83: تحدي تسويق يومي ================= */

const CHAL_STATE = (chatId) => 'chal:' + chatId;
const CHAL_STATS = (chatId) => 'chalstats:' + chatId;
const CHAL_SEEN = (chatId) => 'chalseen:' + chatId;
const CHAL_SECONDS = 30;
const CHAL_MS = CHAL_SECONDS * 1000;
const CHAL_MAX_LV = 20;

/* المستوى في التحدي اليومي = صعوبة الوقت: كل مستوى بيقص ثانية من الوقت */
function chalSecondsFor(lvl) {
  const n = Math.max(1, Math.min(CHAL_MAX_LV, Number(lvl) || 1));
  return Math.max(8, CHAL_SECONDS - Math.floor(((n - 1) * 22) / (CHAL_MAX_LV - 1)));
}
const CHAL_POINTS = 10;
const CHAL_WINDOW = 15;          // مفيش تكرار قبل ما يعدّي 15 سؤال
const CHAL_LETTERS = ['أ', 'ب', 'ج', 'د'];

/* بنك الأسئلة: سؤال + ٤ اختيارات + رقم الصح (من صفر) + سطر شرح */
const CHAL_QS = [
  { q: 'ROAS معناه إيه بالظبط؟', o: ['النقرات ÷ مرات الظهور', 'الإيراد اللي رجع ÷ المصروف على الإعلان', 'المصروف ÷ عدد الأوردرات', 'مرات الظهور ÷ عدد الناس'], a: 1, w: 'ROAS = العائد على الإنفاق الإعلاني: كل جنيه صرفت عليه رجع منه كام.' },
  { q: 'CTR بيتحسب إزاي؟', o: ['النقرات ÷ مرات الظهور × 100', 'المصروف ÷ النقرات', 'التحويلات ÷ النقرات', 'مرات الظهور ÷ الميزانية'], a: 0, w: 'CTR = نسبة النقر من مرات الظهور، وبتقولك الكرياتيف بيشد ولا لأ.' },
  { q: 'CPM هو تكلفة إيه؟', o: ['كل نقرة', 'كل ألف ظهور', 'كل عميل جديد', 'كل تحويل'], a: 1, w: 'CPM = تكلفة الألف ظهور، وبيتحكم فيها المنافسة وجودة الإعلان.' },
  { q: 'لو CTR بينزل والتكرار (Frequency) بيطلع، أشهر سبب إيه؟', o: ['الميزانية كبيرة', 'الكرياتيف قدم والناس زهقت منه', 'اللاندنج بطيئة', 'الاستهداف ضيق'], a: 1, w: 'ده إجهاد الكرياتيف (Ad fatigue): نفس الإعلان بيتكرر على نفس الناس فبيبطّل يشد.' },
  { q: 'Retargeting بيستهدف مين؟', o: ['ناس ما تعرفش البراند خالص', 'ناس تفاعلت معاك قبل كده (زاروا أو شافوا)', 'منافسينك', 'كل مستخدمي المنصة'], a: 1, w: 'ريتارجتنج = ناس دخلت الموقع أو شافت الفيديو أو حطّت في السلة، فإعلانك بيفكرهم.' },
  { q: 'Lookalike audience معناها إيه؟', o: ['جمهور عشوائي', 'جمهور شبه أفضل عملائك', 'متابعينك على السوشيال', 'جمهور منافسيك'], a: 1, w: 'اللوكالايك بيتبني من قايمة عملاء أو مشترين، والمنصة بتدور على ناس شبههم.' },
  { q: 'إيه الطريقة الصح في اختبار A/B؟', o: ['تغيّر الكرياتيف والاستهداف واللاندنج مرة واحدة', 'تغيّر عنصر واحد بس في المرة', 'تغيّر الإعلان كل يوم', 'تختبر من غير ميزانية محددة'], a: 1, w: 'لو غيّرت أكتر من حاجة مش هتعرف مين السبب في الفرق.' },
  { q: 'الـUTM parameters فايدتها إيه؟', o: ['بتسرّع الموقع', 'بتوريك مصدر كل زيارة في التحليلات', 'بتقلل تكلفة الإعلان', 'بتحسّن جودة الصورة'], a: 1, w: 'الـUTM وسوم في اللينك بتخلي جوجل أناليتكس يعرف الزيارة جاية من فين بالظبط.' },
  { q: 'Message match يعني إيه؟', o: ['إن الإعلان واللاندنج بيقولوا نفس الوعد', 'إن الصورة تكون كبيرة', 'إن السعر يبان في الإعلان', 'إن اللاندنج تفتح بسرعة'], a: 0, w: 'لما اللي في الإعلان يطابق اللي في اللاندنج، التحويل بيطلع؛ الاختلاف بيلخبط الناس.' },
  { q: 'الـHook في الفيديو أو الإعلان هو إيه؟', o: ['آخر جملة في الإعلان', 'أول ثانية لثلاثة بتوقف السكرول', 'اسم البراند', 'زرار الشراء'], a: 1, w: 'لو الهوك ما مسكش في أول لحظة، باقي الإعلان مش هيتشاف أصلاً.' },
  { q: 'CTA معناه إيه؟', o: ['الجملة اللي بتطلب من العميل الخطوة الجاية', 'لون الزرار', 'اسم الحملة', 'ميزانية الإعلان'], a: 0, w: 'الـCTA بيقول للعميل يعمل إيه دلوقتي: اطلب، احجز، كلّمنا.' },
  { q: 'Cold audience هو مين؟', o: ['ناس اشترت منك قبل كده', 'ناس ما تعرفش البراند لسه', 'عملاء دايمين', 'متابعينك'], a: 1, w: 'البارد هو اللي مش سامع عنك، وبيحتاج رسالة أوضح وأطول شوية من الجمهور الدافي.' },
  { q: 'الـPixel والـConversions API وظيفتهم إيه؟', o: ['بيرفعوا سرعة الموقع', 'بيرجّعوا أحداث الموقع للإعلانات للقياس والتحسين', 'بيصمموا الإعلان', 'بينشروا البوستات'], a: 1, w: 'من غير رجوع الأحداث، المنصة مش هتعرف مين اشترى ولا تتعلم على مين.' },
  { q: 'CAC هو تكلفة إيه؟', o: ['اكتساب عميل واحد', 'ألف ظهور', 'نقرة واحدة', 'شهر إعلانات'], a: 0, w: 'CAC = إجمالي المصروف ÷ عدد العملاء الجدد.' },
  { q: 'LTV معناه إيه؟', o: ['قيمة العميل على مدى تعامله معاك', 'سعر المنتج', 'تكلفة الإعلان', 'عدد المتابعين'], a: 0, w: 'LTV = كل اللي العميل هيدفعه معاك على مدار الوقت، مش أول أوردر بس.' },
  { q: 'لو تكلفة اكتساب العميل (CAC) أعلى من قيمته (LTV)؟', o: ['مكسب كبير', 'بتخسر على كل عميل جديد', 'مفيش مشكلة', 'البراند قوي'], a: 1, w: 'لو بتدفع في العميل أكتر من اللي هيرجعه، النمو بيستهلك فلوس مش بيكسبها.' },
  { q: 'Conversion rate بتتحسب إزاي؟', o: ['التحويلات ÷ عدد الزوار', 'النقرات ÷ الظهور', 'المصروف ÷ التحويلات', 'الزوار ÷ الظهور'], a: 0, w: 'معدل التحويل = نسبة اللي عملوا الفعل المطلوب من إجمالي اللي دخلوا.' },
  { q: 'Bounce rate عالية معناها إيه؟', o: ['ناس بتشتري كتير', 'ناس دخلت ومشيت من غير ما تعمل حاجة', 'الموقع سريع', 'الإعلان ناجح'], a: 1, w: 'الارتداد العالي معناه إن الصفحة مش مسكت الناس: إما وعد مختلف أو تجربة وحشة.' },
  { q: 'Negative keywords بتعمل إيه؟', o: ['بتمنع إعلانك يظهر على بحث مش مناسب', 'بتزود الظهور', 'بتقلل سرعة الموقع', 'بتحسّن الصور'], a: 0, w: 'استبعاد الكلمات الغلط بيوفر ميزانية ويحسّن جودة الترافيك.' },
  { q: 'Quality Score في جوجل بيعتمد على إيه؟', o: ['حجم الميزانية بس', 'صلة الإعلان بالكلمة + تجربة اللاندنج + نسبة النقر المتوقعة', 'عدد الكلمات في الحملة', 'عمر الحساب'], a: 1, w: 'الكواليتي سكور بيأثر في تكلفة النقرة وترتيب ظهورك.' },
  { q: 'حملة جديدة: تبدأ الاستهداف إزاي؟', o: ['ضيّق جدًا من أول يوم', 'واسع شوية وتسيب المنصة تتعلم، وبعدين تضيّق بالبيانات', 'من غير استهداف خالص', 'نفس استهداف حملة قديمة'], a: 1, w: 'التضييق الزيادة من الأول بيخنق الخوارزمية قبل ما تلاقي اللي بيحوّل.' },
  { q: 'Budget pacing معناه إيه؟', o: ['توزيع الميزانية على أيام الشهر من غير ما تخلص بدري', 'زيادة الميزانية كل يوم', 'إيقاف الحملة نص اليوم', 'تحويل الميزانية لحملة تانية'], a: 0, w: 'لو الميزانية خلصت في أول أسبوع، باقي الشهر بيبقى من غير ظهور.' },
  { q: 'Attribution window هي إيه؟', o: ['مدة الحملة', 'المدة اللي بنحسب فيها التحويل إنه جاي من الإعلان', 'وقت نشر الإعلان', 'مدة الفيديو'], a: 1, w: 'النافذة بتحدد التحويل بيتحسب لمين، واختيارها بيغيّر الأرقام اللي بتشوفها.' },
  { q: 'عايز تحسّن نتيجة حملة بأقل مجهود: تبدأ بإيه؟', o: ['الميزانية', 'العرض والكرياتيف', 'عدد الإعلانات', 'تغيير المنصة'], a: 1, w: 'العرض والكرياتيف هما اللي بيحركوا النتيجة أكتر من أي حاجة تانية.' },
  { q: 'Social proof معناه إيه؟', o: ['شهادات وآراء عملاء حقيقية', 'خصم كبير', 'إعلان مدفوع', 'تصميم فخم'], a: 0, w: 'الناس بتثق في تجربة ناس تانية أكتر من كلام البراند عن نفسه.' },
  { q: 'شهادة العميل تبقى قوية لما؟', o: ['تكون عامة: «خدمة ممتازة»', 'تكون محددة برقم ونتيجة واسم', 'تكون طويلة', 'تكون مكتوبة بالإنجليزي'], a: 1, w: 'التفصيل هو اللي بيخلي الشهادة تصدَّق: كام قبل وكام بعد وفي قد إيه.' },
  { q: 'الإلحاح (Scarcity) بيشتغل صح لما؟', o: ['يكون حقيقي: كمية أو وقت فعلاً محدود', 'يكون مكتوب في كل بوست', 'يكون مبالغ فيه', 'يكون من غير تاريخ'], a: 0, w: 'الإلحاح المزيف بيحرق الثقة، والحقيقي بيحرك القرار.' },
  { q: 'Price anchoring معناه إيه؟', o: ['تحط سعر أعلى جنب السعر الأساسي فيبان أرخص', 'تخفض السعر كل أسبوع', 'تشيل السعر', 'تقسّط السعر'], a: 0, w: 'المقارنة بتغيّر إحساس الناس بالسعر حتى لو السعر نفسه ما اتغيرش.' },
  { q: 'سرعة اللاندنج بيدج بتأثر في إيه؟', o: ['مفيش تأثير', 'معدل التحويل والتكلفة', 'اسم الدومين', 'عدد المتابعين'], a: 1, w: 'كل ثانية تأخير بتقلل اللي بيكمّل، وبتزوّد تكلفة التحويل.' },
  { q: 'كلمة زي «اشتري جزمة رجالي أونلاين» نيتها إيه؟', o: ['نية شراء عالية', 'بحث عن معلومة', 'مقارنة أسعار بس', 'مفيش نية'], a: 0, w: 'الكلمات اللي فيها فعل شراء نيتها أقرب للتحويل من الكلمات العامة.' },
  { q: 'Long-tail keyword هي إيه؟', o: ['كلمة قصيرة وبحثها كتير', 'كلمة أطول وبحثها أقل بس نيتها أوضح', 'كلمة ممنوعة', 'كلمة بالعربي بس'], a: 1, w: 'الكلمات الطويلة بتجيب ترافيك أقل بس أقرب للشراء وأرخص في المنافسة.' },
  { q: 'Open rate في الإيميل بيتحسب إزاي؟', o: ['اللي فتحوا ÷ اللي وصلهم', 'اللي ضغطوا ÷ اللي فتحوا', 'اللي اشتروا ÷ اللي وصلهم', 'اللي فتحوا ÷ المتابعين'], a: 0, w: 'الأوبن ريت بيركز على العنوان واسم المُرسل، مش على طول الإيميل.' },
  { q: 'أهم حاجة في عنوان الإيميل؟', o: ['إنه يبان ذكي', 'إنه يوضح فايدة ويتفتح', 'إنه طويل', 'إنه فيه إيموجي كتير'], a: 1, w: 'الوضوح بيكسب؛ العنوان اللي مش واضح بيتقفل من غير ما يتقرأ.' },
  { q: 'حملة بتجيب ليدز كتير وجودتها وحشة: تعمل إيه؟', o: ['تزوّد الميزانية', 'تحسّن الاوفر والفورم والاستهداف على الجودة مش الكمية', 'تقلل السعر', 'تغيّر المنصة'], a: 1, w: 'لو بتقيس كمية بس هتجيب كمية؛ قيس جودة الليد وخلّي المنصة تتعلم عليها.' },
  { q: 'حملة prospecting: ليه بتستبعد المشترين قبل كده؟', o: ['عشان توفّر ميزانية ما تصرفهاش على ناس اشترت خلاص', 'عشان تقلل الظهور', 'عشان تغيّر الجمهور', 'مفيش سبب'], a: 0, w: 'اللي اشترى بيتصرف عليه في الريتارجتنج (بيع تاني)، مش في حملة عملاء جدد.' },
  { q: 'أول ثانية في إعلان ريلز/تيك توك أهم من إيه؟', o: ['أهم من الصوت', 'أهم من باقي الإعلان كله — لو ما مسكش محدش هيكمّل', 'أهم من الاسم', 'مش مهمة'], a: 1, w: 'المنصات دي سريعة، والهوك هو اللي بيحدد لو الفيديو هيتشاف ولا لأ.' },
  { q: 'واتساب ماركتنج شروطه إيه؟', o: ['تبعت لأي رقم عندك', 'العميل يكون وافق يستقبل رسايلك (opt-in)', 'تبعت مرة واحدة بس', 'تبعت من غير اسم'], a: 1, w: 'من غير موافقة، الرسايل بتتحسب سبام والرقم بيتقفل.' },
  { q: 'إمتى تقدر تحكم إن إعلان أحسن من التاني؟', o: ['بعد يوم واحد', 'بعد ما تجمع بيانات كفاية (وقت وميزانية) على الاتنين', 'من أول 100 ظهور', 'من عدد اللايكات'], a: 1, w: 'الحكم بدري بيخليك توقف إعلان شغال أو تكمّل في إعلان ضعيف.' },
  { q: 'إيه أكتر حاجة بتقتل حملة ناجحة مع الوقت؟', o: ['الإعلان بيقدم والناس بتبطّل تتفاعل', 'زيادة الظهور', 'تحسين اللاندنج', 'الرد على الكومنتات'], a: 0, w: 'تجديد الكرياتيف بشكل دوري هو اللي بيحافظ على النتيجة.' },
  { q: 'Cost per lead بيتحسب إزاي؟', o: ['المصروف ÷ عدد الليدز', 'الليدز ÷ الظهور', 'المصروف ÷ النقرات', 'النقرات ÷ الليدز'], a: 0, w: 'تكلفة الليد = كل ما صرفته ÷ عدد الليدز اللي جبتها.' }
];

function chalPick(seen) {
  const pool = CHAL_QS.map((x, i) => i).filter((i) => seen.indexOf(i) < 0);
  const from = pool.length ? pool : CHAL_QS.map((x, i) => i);
  const qid = from[Math.floor(Math.random() * from.length)];
  const order = [0, 1, 2, 3];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = order[i]; order[i] = order[j]; order[j] = t;
  }
  return { qid, order };
}

function chalQuestionText(qid) {
  const it = CHAL_QS[qid];
  return '🧠 تحدي التسويق اليومي\n\n' + it.q;
}

function chalKeyboard(qid, order) {
  const it = CHAL_QS[qid];
  return {
    inline_keyboard: order.map((oi, pos) => ([{
      text: CHAL_LETTERS[pos] + ') ' + it.o[oi],
      callback_data: 'chal:' + qid + ':' + pos
    }]))
  };
}

function chalPlural(n, one, two, few, many) {
  const v = Number(n) || 0;
  if (v === 1) return one;
  if (v === 2) return two;
  if (v >= 3 && v <= 10) return v + ' ' + few;
  return v + ' ' + many;
}

function chalStatsLine(st) {
  const pts = Number(st.points) || 0;
  const stk = Number(st.streak) || 0;
  if (!pts && !stk) return '';
  return '🔥 السلسلة: ' + chalPlural(stk, 'يوم واحد', 'يومين', 'أيام', 'يوم') +
    ' · ⭐ ' + chalPlural(pts, 'نقطة واحدة', 'نقطتين', 'نقاط', 'نقطة');
}

function chalStatsSuffix(st) {
  const line = chalStatsLine(st);
  return line ? '\n' + line : '';
}

async function chalLoad(env, chatId) {
  let state = null;
  let stats = null;
  let seen = [];
  try { state = await env.MONO_KV.get(CHAL_STATE(chatId), 'json'); } catch (e) {}
  try { stats = await env.MONO_KV.get(CHAL_STATS(chatId), 'json'); } catch (e) {}
  try { seen = (await env.MONO_KV.get(CHAL_SEEN(chatId), 'json')) || []; } catch (e) { seen = []; }
  return { state, stats: stats || { points: 0, streak: 0, best: 0, lastDay: '', played: 0, correct: 0 }, seen: Array.isArray(seen) ? seen : [] };
}

async function chalSave(env, chatId, state, stats, seen) {
  if (state) {
    try { await env.MONO_KV.put(CHAL_STATE(chatId), JSON.stringify(state), { expirationTtl: 172800 }); } catch (e) {}
  }
  if (stats) {
    try { await env.MONO_KV.put(CHAL_STATS(chatId), JSON.stringify(stats)); } catch (e) {}
  }
  if (seen) {
    try { await env.MONO_KV.put(CHAL_SEEN(chatId), JSON.stringify(seen.slice(-CHAL_WINDOW))); } catch (e) {}
  }
}

function chalYesterday(today) {
  return cairoToday(Date.now() - 86400000);
}

/* /تحدي — سؤال واحد في اليوم */
async function dailyChallenge(env, chatId) {
  const today = cairoToday();
  const { state, stats, seen } = await chalLoad(env, chatId);

  if (state && state.day === today) {
    if (state.answered) {
      await tg(env, 'sendMessage', {
        chat_id: chatId,
        text: 'جاوبت على سؤال النهارده ✅' + chalStatsSuffix(stats) + '\n\nسؤال جديد بكرة 🤝'
      });
      return;
    }
    const stateMs = Number(state.ms) || CHAL_MS;
    if (Date.now() - Number(state.at || 0) <= stateMs + 1500) {
      const left = Math.max(1, Math.ceil((stateMs - (Date.now() - Number(state.at))) / 1000));
      await tg(env, 'sendMessage', {
        chat_id: chatId,
        text: chalQuestionText(state.qid) + '\n\n⏱ فاضل ' + left + ' ثانية — دوس على إجابتك.',
        reply_markup: chalKeyboard(state.qid, state.order)
      });
      return;
    }
    /* الوقت خلص والسؤال ما اتحلّش */
    const st2 = Object.assign({}, stats, { streak: 0 });
    await chalSave(env, chatId, Object.assign({}, state, { answered: true, missed: true }), st2, null);
    await tg(env, 'sendMessage', {
      chat_id: chatId,
      text: '⌛ الوقت خلص على سؤال النهارده.\nالسلسلة رجعت صفر — بكرة سؤال جديد تبدأ بيه من أول وجديد.'
    });
    return;
  }

  const pick = chalPick(seen);
  const now = Date.now();
  const chalLvl = await quizLv(env, chatId, 'chal');
  const chalSecs = chalSecondsFor(chalLvl);
  const fresh = { day: today, qid: pick.qid, order: pick.order, at: now, answered: false, lvl: chalLvl, ms: chalSecs * 1000 };
  const nextSeen = seen.concat([pick.qid]);
  await chalSave(env, chatId, fresh, null, nextSeen);
  await tg(env, 'sendMessage', {
    chat_id: chatId,
    text: chalQuestionText(pick.qid) + '\n\nالمستوى ' + chalLvl + ' من ' + CHAL_MAX_LV + ' · ⏱ ' + chalSecs + ' ثانية بس — دوس على إجابتك.' + chalStatsSuffix(stats),
    reply_markup: chalKeyboard(pick.qid, pick.order)
  });
}

/* زرار إجابة */
async function onChallengeAnswer(env, chatId, cb) {
  try {
    const data = str(cb && cb.data);
    const m = data.match(/^chal:(\d+):(\d)$/);
    const today = cairoToday();
    const { state, stats } = await chalLoad(env, chatId);
    if (!m || !state || state.day !== today || Number(m[1]) !== Number(state.qid)) {
      await tg(env, 'answerCallbackQuery', { callback_query_id: cb.id, text: 'السؤال ده مش شغال دلوقتي — ابعت /تحدي' }).catch(() => {});
      return;
    }
    if (state.answered) {
      await tg(env, 'answerCallbackQuery', { callback_query_id: cb.id, text: 'جاوبت خلاص على السؤال ده' }).catch(() => {});
      return;
    }
    const it = CHAL_QS[state.qid];
    const pos = Number(m[2]);
    const msgId = cb.message && cb.message.message_id;
    const base = chalQuestionText(state.qid);

    const stateMs2 = Number(state.ms) || CHAL_MS;
    if (Date.now() - Number(state.at || 0) > stateMs2 + 1500) {
      const st2 = Object.assign({}, stats, { streak: 0 });
      await chalSave(env, chatId, Object.assign({}, state, { answered: true, missed: true }), st2, null);
      await tg(env, 'answerCallbackQuery', { callback_query_id: cb.id, text: 'الوقت خلص ⌛' }).catch(() => {});
      if (msgId) {
        await tg(env, 'editMessageText', {
          chat_id: chatId, message_id: msgId,
          text: base + '\n\n⌛ الوقت خلص قبل ما تجاوب.\nالسلسلة رجعت صفر — بكرة سؤال جديد.',
          reply_markup: { inline_keyboard: [] }
        }).catch(() => {});
      }
      return;
    }

    const picked = state.order[pos];
    const ok = Number(picked) === Number(it.a);
    const rightText = CHAL_LETTERS[state.order.indexOf(it.a)] + ') ' + it.o[it.a];

    const st = Object.assign({}, stats);
    if (st.lastDay !== today) {
      st.streak = st.lastDay === chalYesterday(today) ? (Number(st.streak) || 0) + 1 : 1;
      st.lastDay = today;
      st.played = (Number(st.played) || 0) + 1;
    }
    if (ok) {
      st.points = (Number(st.points) || 0) + CHAL_POINTS;
      st.correct = (Number(st.correct) || 0) + 1;
    }
    st.best = Math.max(Number(st.best) || 0, Number(st.streak) || 0);

    await chalSave(env, chatId, Object.assign({}, state, { answered: true, picked: pos, ok }), st, null);
    await tg(env, 'answerCallbackQuery', { callback_query_id: cb.id, text: ok ? 'صح ✅' : 'غلط ❌' }).catch(() => {});

    const head = ok
      ? '✅ صح! +' + chalPlural(CHAL_POINTS, 'نقطة', 'نقطتين', 'نقاط', 'نقطة')
      : '❌ غلط — الصح: ' + rightText;

    /* المستوى بيطلع مع كل إجابة صح — والصعوبة هي الوقت */
    const curLvl = Number(state.lvl) || 1;
    let newLvl = curLvl;
    if (ok) {
      newLvl = curLvl >= CHAL_MAX_LV ? CHAL_MAX_LV : curLvl + 1;
      if (newLvl !== curLvl) { try { await quizSetLv(env, chatId, 'chal', newLvl); } catch (e) {} }
    }
    const lvLine = ok
      ? (newLvl >= CHAL_MAX_LV
        ? '\n\n🏁 وصلت آخر مستوى في التحدي — كمّل عليه وبكرة تبدأ من الأول لو حبيت.'
        : '\n\n⬆️ المستوى ' + curLvl + ' خلص — بقيت في المستوى ' + newLvl + ' من ' + CHAL_MAX_LV + ' (الوقت بقى ' + chalSecondsFor(newLvl) + ' ثانية).')
      : '\n\nالمستوى ' + curLvl + ' من ' + CHAL_MAX_LV + ' — بكرة فرصة تانية.';
    const body = base + '\n\n' + head + '\n' + it.w + chalStatsSuffix(st) + lvLine;
    const endKb = ok ? lvEndKb('lvch', newLvl, CHAL_MAX_LV) : { inline_keyboard: [] };
    if (msgId) {
      await tg(env, 'editMessageText', {
        chat_id: chatId, message_id: msgId, text: body, reply_markup: endKb
      }).catch(() => {});
    } else {
      await tg(env, 'sendMessage', { chat_id: chatId, text: body, reply_markup: endKb });
    }
  } catch (e) { /* التحدي مش حرج */ }
}

/* ================= v84: لعبة X/O ================= */

const XO_GAME = (chatId) => 'xo:' + chatId;
const XO_STATS = (chatId) => 'xostats:' + chatId;
const XO_X = '❌';
const XO_O = '⭕';
const XO_EMPTY = '·';
const XO_LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];

function xoWinner(b) {
  for (const l of XO_LINES) {
    if (b[l[0]] && b[l[0]] === b[l[1]] && b[l[0]] === b[l[2]]) return b[l[0]];
  }
  return b.every((c) => c) ? 'D' : '';
}

/* مينيماكس: البوت O بيكسب، اللاعب X بيقلل النتيجة، والتعادل صفر */
function xoScore(b, turn, depth) {
  const w = xoWinner(b);
  if (w === 'O') return 10 - depth;
  if (w === 'X') return depth - 10;
  if (w === 'D') return 0;
  const moves = [];
  for (let i = 0; i < 9; i++) if (!b[i]) moves.push(i);
  if (turn === 'O') {
    let best = -Infinity;
    for (const m of moves) {
      b[m] = 'O';
      best = Math.max(best, xoScore(b, 'X', depth + 1));
      b[m] = '';
    }
    return best;
  }
  let best = Infinity;
  for (const m of moves) {
    b[m] = 'X';
    best = Math.min(best, xoScore(b, 'O', depth + 1));
    b[m] = '';
  }
  return best;
}

/* اختيار حركة البوت: مينيماكس كامل، دايماً أفضل حركة */
function xoBotMove(board, lvl) {
  const b = board.slice();
  const free = [];
  for (let i = 0; i < 9; i++) if (!b[i]) free.push(i);
  if (!free.length) return -1;
  /* المستوى بيحدد نسبة إن البوت يلعب الصح: مستوى 1 ~30% لحد مستوى 12 = 100% */
  const lv = Math.max(1, Math.min(XO_MAX_LV, Number(lvl) || 1));
  const skill = Math.min(1, 0.25 + (0.75 * (lv - 1)) / (XO_MAX_LV - 1));
  if (Math.random() > skill) return free[Math.floor(Math.random() * free.length)];
  const scored = [];
  for (const i of free) {
    b[i] = 'O';
    scored.push({ i, s: xoScore(b, 'X', 1) });
    b[i] = '';
  }
  scored.sort((x, y) => y.s - x.s || x.i - y.i);
  return scored[0].i;
}

function xoKeyboard(board) {
  const rows = [];
  for (let r = 0; r < 3; r++) {
    const row = [];
    for (let c = 0; c < 3; c++) {
      const i = r * 3 + c;
      row.push({ text: board[i] === 'X' ? XO_X : board[i] === 'O' ? XO_O : XO_EMPTY, callback_data: 'xo:' + i });
    }
    rows.push(row);
  }
  return { inline_keyboard: rows };
}

function xoStatsLine(st) {
  return 'فوز ' + (Number(st.w) || 0) + ' · خسارة ' + (Number(st.l) || 0) + ' · تعادل ' + (Number(st.d) || 0);
}

function xoHeader(lvl) {
  const n = Number(lvl) || 1;
  return '🎮 X/O — إنت ' + XO_X + ' وأنا ' + XO_O + ' · المستوى ' + n + ' من ' + XO_MAX_LV;
}

function xoBody(state) {
  if (!state.done) return xoHeader(state.lvl) + '\n\nدورك — دوس على مربع فاضي.';
  const head = state.result === 'X' ? '✅ كسبتني! 🎉' : state.result === 'O' ? '❌ كسبت المرة دي' : '🤝 تعادل';
  return xoHeader(state.lvl) + '\n\n' + head + '\n' + xoStatsLine(state.stats || {}) + '\n\n' + (Number(state.lvl) >= XO_MAX_LV ? 'دي آخر مرحلة — العب من الأول 💪' : 'كمّل للمستوى اللي بعده 👇');
}

async function xoLoad(env, chatId) {
  let state = null;
  let stats = null;
  try { state = await env.MONO_KV.get(XO_GAME(chatId), 'json'); } catch (e) {}
  try { stats = await env.MONO_KV.get(XO_STATS(chatId), 'json'); } catch (e) {}
  return { state, stats: stats || { w: 0, l: 0, d: 0 } };
}

async function xoSave(env, chatId, state, stats) {
  if (state) {
    try { await env.MONO_KV.put(XO_GAME(chatId), JSON.stringify(state), { expirationTtl: 604800 }); } catch (e) {}
  }
  if (stats) {
    try { await env.MONO_KV.put(XO_STATS(chatId), JSON.stringify(stats)); } catch (e) {}
  }
}

/* /xo — لعبة جديدة */
async function xoStart(env, chatId) {
  const { stats } = await xoLoad(env, chatId);
  const lvl = await quizLv(env, chatId, 'xo');
  const state = { board: ['', '', '', '', '', '', '', '', ''], lvl, done: false, result: '', at: Date.now(), msgId: null };
  const sent = await tg(env, 'sendMessage', {
    chat_id: chatId,
    text: xoBody(state),
    reply_markup: xoKeyboard(state.board)
  }).catch(() => null);
  state.msgId = (sent && sent.message_id) || null;
  await xoSave(env, chatId, state, null);
}

/* ضغطة على مربع */
async function onXoMove(env, chatId, cb) {
  try {
    const data = str(cb && cb.data);
    const m = data.match(/^xo:(\d)$/);
    const { state, stats } = await xoLoad(env, chatId);
    if (!m || !state || !Array.isArray(state.board) || state.board.length !== 9) {
      await tg(env, 'answerCallbackQuery', { callback_query_id: cb.id, text: 'ابعت /xo تبدأ لعبة' }).catch(() => {});
      return;
    }
    if (state.done) {
      await tg(env, 'answerCallbackQuery', { callback_query_id: cb.id, text: 'اللعبة دي خلصت — ابعت /xo' }).catch(() => {});
      return;
    }
    const pos = Number(m[1]);
    if (state.board[pos]) {
      await tg(env, 'answerCallbackQuery', { callback_query_id: cb.id, text: 'المربع ده مشغول' }).catch(() => {});
      return;
    }

    const board = state.board.slice();
    board[pos] = 'X';
    let result = xoWinner(board);
    if (!result) {
      const bot = xoBotMove(board, state.lvl);
      if (bot >= 0) board[bot] = 'O';
      result = xoWinner(board);
    }

    const st = Object.assign({}, stats);
    let body;
    if (result) {
      if (result === 'X') st.w = (Number(st.w) || 0) + 1;
      else if (result === 'O') st.l = (Number(st.l) || 0) + 1;
      else st.d = (Number(st.d) || 0) + 1;
      const next = Object.assign({}, state, { board, done: true, result, stats: st, at: Date.now() });
      body = xoBody(next);
      await xoSave(env, chatId, next, st);
      await tg(env, 'answerCallbackQuery', { callback_query_id: cb.id, text: result === 'X' ? 'كسبتني 🎉' : result === 'O' ? 'كسبت 😄' : 'تعادل 🤝' }).catch(() => {});
    } else {
      const next = Object.assign({}, state, { board, at: Date.now() });
      body = xoBody(next);
      await xoSave(env, chatId, next, null);
      await tg(env, 'answerCallbackQuery', { callback_query_id: cb.id, text: 'دوري…' }).catch(() => {});
    }

    const msgId = state.msgId || (cb.message && cb.message.message_id);
    const kb = result ? lvEndKb('lvxo', state.lvl, XO_MAX_LV) : xoKeyboard(board);
    if (msgId) {
      const ok = await tg(env, 'editMessageText', { chat_id: chatId, message_id: msgId, text: body, reply_markup: kb }).catch(() => null);
      if (!ok) {
        const sent = await tg(env, 'sendMessage', { chat_id: chatId, text: body, reply_markup: kb }).catch(() => null);
        if (sent && sent.message_id) {
          const cur = await xoLoad(env, chatId);
          if (cur.state && !cur.state.done) { cur.state.msgId = sent.message_id; await xoSave(env, chatId, cur.state, null); }
        }
      }
    } else {
      await tg(env, 'sendMessage', { chat_id: chatId, text: body, reply_markup: kb }).catch(() => {});
    }
  } catch (e) { /* اللعبة مش حرجة */ }
}

/* ================= v85: قسم الألعاب ================= */

/* كل لعبة سطر واحد هنا — أي لعبة جديدة تتضاف بنفس الشكل */
const GAMES = [
  {
    id: 'challenge', emoji: '🧠', label: 'تحدي التسويق اليومي',
    start: (env, chatId) => dailyChallenge(env, chatId),
    summary: async (env, chatId) => chalStatsLine((await chalLoad(env, chatId)).stats) || 'لسه ما بدأتش'
  },
  {
    id: 'xo', emoji: '🎮', label: 'X/O',
    start: (env, chatId) => xoStart(env, chatId),
    summary: async (env, chatId) => xoStatsLine((await xoLoad(env, chatId)).stats)
  },
  {
    id: 'brand', emoji: '🏷️', label: 'خمّن البراند',
    start: (env, chatId) => quizStart(env, chatId, 'brand'),
    summary: async (env, chatId) => { const st = await quizStats(env, chatId, 'brand'); return Number(st.played) ? '✅ ' + st.correct + ' صح من ' + st.played : 'لسه ما بدأتش'; }
  },
  {
    id: 'emoji', emoji: '🧩', label: 'تحدي الإيموجي',
    start: (env, chatId) => quizStart(env, chatId, 'emoji'),
    summary: async (env, chatId) => { const st = await quizStats(env, chatId, 'emoji'); return Number(st.played) ? '✅ ' + st.correct + ' صح من ' + st.played : 'لسه ما بدأتش'; }
  },
  {
    id: 'gk', emoji: '📚', label: 'أسئلة عامة',
    start: (env, chatId) => quizStart(env, chatId, 'gk'),
    summary: async (env, chatId) => { const st = await quizStats(env, chatId, 'gk'); return Number(st.played) ? '✅ ' + st.correct + ' صح من ' + st.played : 'لسه ما بدأتش'; }
  },
  {
    id: 'memory', emoji: '🃏', label: 'لعبة الذاكرة',
    start: (env, chatId) => memStart(env, chatId),
    summary: async (env, chatId) => memLine(await memStats(env, chatId))
  }
];

async function gamesText(env, chatId) {
  const lines = ['🎮 الألعاب', ''];
  for (const g of GAMES) {
    let extra = '';
    try {
      const s = g.summary ? await g.summary(env, chatId) : '';
      if (s) extra = '\n   ' + s;
    } catch (e) {}
    lines.push(g.emoji + ' ' + g.label + extra);
  }
  lines.push('');
  lines.push('اختار لعبة من الأزرار تحت 👇');
  return lines.join('\n');
}

function gamesKeyboard() {
  return { inline_keyboard: GAMES.map((g) => ([{ text: g.emoji + ' ' + g.label, callback_data: 'game:' + g.id }])) };
}

async function gamesMenu(env, chatId) {
  await tg(env, 'sendMessage', { chat_id: chatId, text: await gamesText(env, chatId), reply_markup: gamesKeyboard() });
}

async function onGameButton(env, chatId, cb) {
  try {
    const id = str(cb && cb.data).slice(5);
    const g = GAMES.find((x) => x.id === id);
    if (!g) {
      await tg(env, 'answerCallbackQuery', { callback_query_id: cb.id, text: 'اللعبة دي مش موجودة' }).catch(() => {});
      return;
    }
    await tg(env, 'answerCallbackQuery', { callback_query_id: cb.id, text: 'يلا 👇' }).catch(() => {});
    await g.start(env, chatId);
  } catch (e) { /* الألعاب مش حرجة */ }
}

/* ================= v86: خمّن البراند + تحدي الإيموجي + لعبة الذاكرة ================= */

const BRAND_STATE = (c) => 'brand:' + c;
const BRAND_STATS = (c) => 'brandstats:' + c;
const EMOJI_STATE = (c) => 'emoji:' + c;
const EMOJI_STATS = (c) => 'emojistats:' + c;
const GK_STATE = (c) => 'gk:' + c;
const GK_STATS = (c) => 'gkstats:' + c;
const MEM_STATE = (c) => 'mem:' + c;
const MEM_STATS = (c) => 'memstats:' + c;
const MEM_PAIRS = 6;
const MEM_MAX_LV = 20;
const XO_MAX_LV = 20;

/* عدد الأزواج حسب المستوى: 3 أزواج في المستوى 1 وبتزيد كل مستويين لحد 8 */
function memPairsFor(lvl) {
  const n = Math.max(1, Math.min(MEM_MAX_LV, Number(lvl) || 1));
  return Math.min(10, 3 + Math.floor((n - 1) / 2));
}

/* كيبورد نهاية المستوى — مشترك بين كل الألعاب اللي فيها مستويات */
function lvEndKb(prefix, lvl, max) {
  const n = Number(lvl) || 1;
  const nextLabel = n >= Number(max) ? '🔄 العب من الأول' : 'المستوى اللي بعده ▶️';
  const rows = [[{ text: nextLabel, callback_data: prefix + ':next' }]];
  const second = [{ text: '🔁 إعادة', callback_data: prefix + ':again' }];
  if (n > 1) second.unshift({ text: '◀️ المرحلة السابقة', callback_data: prefix + ':prev' });
  rows.push(second);
  return { inline_keyboard: rows };
}

/* توجيه أزرار المستوى لأي لعبة */
async function lvRoute(env, chatId, cb, kind, prefix, maxLv, starter) {
  await tg(env, 'answerCallbackQuery', { callback_query_id: cb.id }).catch(() => {});
  const action = str(cb.data).split(':')[1] || 'again';
  const cur = await quizLv(env, chatId, kind);
  let next = cur;
  if (action === 'next') next = cur >= maxLv ? 1 : cur + 1;
  else if (action === 'prev') next = Math.max(1, cur - 1);
  await quizSetLv(env, chatId, kind, next);
  await starter(env, chatId);
}
const MEM_FACES = ['🎯', '🚀', '🍕', '🎸', '🐙', '🌵', '🧊', '🦊', '🌊', '🍩', '🦉', '🎲'];

/* صور البراندات مستضافة في ريبو MONO على GitHub Pages (تشغيل أوفلاين مش مطلوب هنا — البوت بيبعتها كصورة) */
const BRAND_IMG_BASE = 'https://marwanmetowlly.github.io/MONO/brands/';

const BRAND_QS = [
  { q: 'مين البراند اللي شعاره «Just Do It»؟', img: 'nike.png', o: ['Nike', 'Adidas', 'Puma', 'Reebok'], a: 0, w: 'Nike — الشعار طلع سنة 1988 من وكالة Wieden+Kennedy وبقى أشهر شعار رياضي في العالم.' },
  { q: 'مين البراند اللي شعاره «Think Different»؟', img: 'apple.png', o: ['Samsung', 'Apple', 'Sony', 'Microsoft'], a: 1, w: 'Apple — حملة 1997 اللي رجّعت الشركة للسوق بعد ما كانت قريبة من الإفلاس.' },
  { q: 'مين البراند اللي شعاره «I\'m lovin\' it»؟', img: 'mcdonalds.png', o: ['Burger King', 'KFC', 'McDonald\'s', 'Pizza Hut'], a: 2, w: 'McDonald\'s — الشعار بدأ سنة 2003 وكان أول حملة عالمية موحّدة لكل الفروع.' },
  { q: 'مين البراند اللي شعاره «Taste the Feeling»؟', img: 'cocacola.png', o: ['Pepsi', 'Coca-Cola', 'Sprite', 'Fanta'], a: 1, w: 'Coca-Cola — حملة 2016 اللي وحّدت كل براندات الشركة تحت شعار واحد.' },
  { q: 'مين البراند اللي شعاره «Impossible Is Nothing»؟', img: 'adidas.png', o: ['Nike', 'Adidas', 'Under Armour', 'Asics'], a: 1, w: 'Adidas — الحملة بدأت 2004 وربطت البراند بفكرة تحدّي المستحيل.' },
  { q: 'مين البراند اللي شعاره «Finger Lickin\' Good»؟', img: 'kfc.png', o: ['KFC', 'Domino\'s', 'Subway', 'Hardee\'s'], a: 0, w: 'KFC — الجملة عمرها أكتر من ٦٠ سنة ولسه مستخدمة لحد دلوقتي.' },
  { q: 'مين البراند اللي شعاره «Do What You Can\'t»؟', img: 'samsung.png', o: ['Sony', 'LG', 'Samsung', 'Huawei'], a: 2, w: 'Samsung — حملة 2016 اللي ركزت على كسر حدود الممكن في التكنولوجيا.' },
  { q: 'مين البراند اللي شعاره «The Best or Nothing»؟', img: 'mercedes.png', o: ['BMW', 'Audi', 'Mercedes-Benz', 'Lexus'], a: 2, w: 'Mercedes-Benz — الشعار اتقال سنة 2010 وبيعبر عن فلسفة الشركة في الجودة.' },
  { q: 'مين البراند اللي شعاره «There are some things money can\'t buy»؟', img: 'mastercard.png', o: ['Visa', 'Mastercard', 'American Express', 'PayPal'], a: 1, w: 'Mastercard — حملة «Priceless» بدأت 1997 وفضلت شغالة سنين طويلة.' },
  { q: 'مين البراند اللي شعاره «See What\'s Next»؟', img: 'netflix.png', o: ['Disney+', 'Netflix', 'Prime Video', 'HBO Max'], a: 1, w: 'Netflix — الشعار بيبيع فكرة إن فيه حاجة جديدة دايمًا جاية.' },
  { q: 'مين البراند اللي شعاره «The Ultimate Driving Machine»؟', img: 'bmw.png', o: ['Mercedes', 'Audi', 'BMW', 'Lexus'], a: 2, w: 'BMW — الشعار ظهر في السبعينات وبيعتمد على فكرة إن العربية متعة سواقة مش رفاهية بس.' },
  { q: 'مين البراند اللي شعاره «Vorsprung durch Technik»؟', img: 'audi.png', o: ['Audi', 'Volkswagen', 'Porsche', 'Opel'], a: 0, w: 'Audi — بالألماني معناها «التقدّم بالتكنولوجيا»، واستخدمتها أودي من السبعينات.' }
];

const EMOJI_QS = [
  { q: '🦁👑', o: ['الأسد الملك', 'علاء الدين', 'مولان', 'طرزان'], a: 0, w: 'الأسد الملك — فيلم ديزني 1994، وواحد من أنجح أفلام الأنيميشن في التاريخ.', img: 'movies/lionking.jpg' },
  { q: '🕷️🕸️👦', o: ['باتمان', 'سبايدرمان', 'سوبرمان', 'آيرون مان'], a: 1, w: 'سبايدرمان — أول ظهور لبيتر باركر كان في كوميكس 1962.', img: 'movies/spiderman.jpg' },
  { q: '❄️👸☃️', o: ['سندريلا', 'موانا', 'فروزن', 'الجميلة والوحش'], a: 2, w: 'فروزن — 2013، وأغنية «Let It Go» خلت الفيلم ظاهرة عالمية.', img: 'movies/frozen.jpg' },
  { q: '🐠🔎', o: ['البحث عن نيمو', 'حورية البحر', 'شارك', 'مادجاسكار'], a: 0, w: 'البحث عن نيمو — بيكسار 2003، والفيلم زوّد الاهتمام بحماية الشعاب المرجانية.', img: 'movies/nemo.jpg' },
  { q: '🚢🧊💔', o: ['تايتانيك', 'القرصان', 'المحيط', 'كينج كونج'], a: 0, w: 'تايتانيك — 1997، وفضل رقم ١ في شباك التذاكر ١٢ سنة.', img: 'movies/titanic.jpg' },
  { q: '🦖🏝️', o: ['جودزيلا', 'حديقة الديناصورات', 'العصر الجليدي', 'كينج كونج'], a: 1, w: 'حديقة الديناصورات — سبيلبرج 1993، وأول فيلم يستخدم CGI بشكل مقنع.', img: 'movies/jurassic.jpg' },
  { q: '🧙‍♂️⚡🪄', o: ['سيد الخواتم', 'نارنيا', 'هاري بوتر', 'بيرسي جاكسون'], a: 2, w: 'هاري بوتر — أول فيلم 2001، والسلسلة بقت من أكبر ماركات الترفيه.', img: 'movies/harrypotter.jpg' },
  { q: '🐼🥋', o: ['كونج فو باندا', 'مادجاسكار', 'زوتوبيا', 'كارتيه كيد'], a: 0, w: 'كونج فو باندا — دريم ووركس 2008، والجزء الأول اترشح لأوسكار أحسن فيلم أنيميشن.', img: 'movies/kungfupanda.jpg' },
  { q: '🚗🤖', o: ['فاست أند فيوريوس', 'ترانسفورمرز', 'وول-إي', 'كارز'], a: 1, w: 'ترانسفورمرز — بدأ كرتون وطقم ألعاب في التمانينات وبقى سلسلة أفلام ضخمة.', img: 'movies/transformers.jpg' },
  { q: '🍫🏭', o: ['تشارلي ومصنع الشوكولاتة', 'ويلي ونكا', 'ماري بوبينز', 'أوليفر'], a: 0, w: 'تشارلي ومصنع الشوكولاتة — رواية رولد دال 1964، واتعملت فيلمين.', img: 'movies/charlie.jpg' },
  { q: '🐒👁️🦌', o: ['القرد في عين أمه غزال', 'الجمل ما يشوفش حدبته', 'الطيور على أشكالها تقع', 'ابن الوز عوام'], a: 0, w: 'المثل بيقول إن الحب بيخلي الواحد يشوف اللي بيحبه أحلى من حقيقته.' },
  { q: '🐦✋🌳', o: ['اللي يتلسع من الشوربة ينفخ في الزبادي', 'عصفور في اليد ولا عشرة على الشجرة', 'كل تأخيرة وفيها خيرة', 'القرد في عين أمه غزال'], a: 1, w: 'المثل بيرجّح اللي في إيدك المضمون على الوعود الكبيرة اللي ممكن متجيش.' }
];

function gPick(bank, seen) {
  const pool = bank.map((x, i) => i).filter((i) => seen.indexOf(i) < 0);
  const from = pool.length ? pool : bank.map((x, i) => i);
  return from[Math.floor(Math.random() * from.length)];
}

function gShuffle4() {
  const order = [0, 1, 2, 3];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = order[i]; order[i] = order[j]; order[j] = t;
  }
  return order;
}


/* بنك الأسئلة العامة: تاريخ · جغرافيا · علوم · رياضة · فن · ثقافة مصرية */
const GK_QS = [
  { q: 'الحرب العالمية التانية بدأت في أي سنة؟', o: ['1939', '1914', '1945', '1929'], a: 0, w: 'بدأت 1939 بغزو ألمانيا لبولندا، وخلصت 1945.' },
  { q: 'مين أول رئيس لجمهورية مصر؟', o: ['جمال عبد الناصر', 'محمد نجيب', 'أنور السادات', 'حسني مبارك'], a: 1, w: 'محمد نجيب كان أول رئيس بعد إعلان الجمهورية سنة 1953.' },
  { q: 'في أي سنة دخل عمرو بن العاص مصر؟', o: ['641 ميلادية', '732 ميلادية', '969 ميلادية', '1250 ميلادية'], a: 0, w: 'فتح مصر كان سنة 641م في عهد الخليفة عمر بن الخطاب.' },
  { q: 'الحرب الباردة كانت بين أمريكا و…؟', o: ['الصين', 'الاتحاد السوفيتي', 'اليابان', 'ألمانيا'], a: 1, w: 'الحرب الباردة كانت مواجهة سياسية واقتصادية بين أمريكا والاتحاد السوفيتي بعد 1945.' },
  { q: 'مين أول إنسان مشي على سطح القمر؟', o: ['يوري جاجارين', 'نيل أرمسترونج', 'باز ألدرين', 'جون جلين'], a: 1, w: 'أرمسترونج نزل على القمر في مهمة أبولو 11 سنة 1969.' },
  { q: 'سور الصين العظيم اتبنى أساسًا لإيه؟', o: ['الحماية من الهجمات', 'تحديد حدود التجارة', 'السياحة', 'نقل الميه'], a: 0, w: 'الهدف كان حماية الحدود الشمالية من الهجمات المتكررة.' },
  { q: 'أحداث ١١ سبتمبر وقعت في أي سنة؟', o: ['1999', '2001', '2003', '1995'], a: 1, w: 'وقعت في 2001 وكانت ليها تأثيرات كبيرة على السياسة العالمية.' },
  { q: 'عاصمة الإمبراطورية الرومانية كانت…؟', o: ['أثينا', 'روما', 'القسطنطينية', 'الإسكندرية'], a: 1, w: 'روما كانت العاصمة، وبعد 330م بقى الجزء الشرقي عاصمته القسطنطينية.' },

  { q: 'أطول نهر في أفريقيا؟', o: ['الكونغو', 'النيجر', 'النيل', 'الزمبيزي'], a: 2, w: 'النيل حوالي 6650 كم، وبيعدّي على 11 دولة.' },
  { q: 'عاصمة اليابان؟', o: ['أوساكا', 'كيوتو', 'طوكيو', 'سيول'], a: 2, w: 'طوكيو بقت العاصمة سنة 1868، وقبلها كانت كيوتو.' },
  { q: 'أكبر محيط في العالم؟', o: ['الأطلسي', 'الهادي', 'الهندي', 'المتجمد الشمالي'], a: 1, w: 'المحيط الهادي أكبر وأعمق محيط، وبيغطي حوالي ثلث سطح الأرض.' },
  { q: 'أكبر صحراء حارة في العالم؟', o: ['الصحراء الكبرى', 'صحراء الربع الخالي', 'صحراء جوبي', 'صحراء كالاهاري'], a: 0, w: 'الصحراء الكبرى في شمال أفريقيا، ومساحتها قريبة من مساحة أمريكا كلها.' },
  { q: 'أعلى قمة في العالم؟', o: ['كليمنجارو', 'إيفرست', 'مونت بلانك', 'K2'], a: 1, w: 'إيفرست حوالي 8849 متر، وموجودة على الحدود بين نيبال والصين.' },
  { q: 'قناة السويس بتربط بين إيه؟', o: ['البحر المتوسط والبحر الأحمر', 'البحر الأحمر والمحيط الأطلسي', 'المتوسط والبحر الأسود', 'الأحمر والخليج العربي'], a: 0, w: 'اتفتحت 1869، وبتوفّر على السفن لفّة كاملة حول أفريقيا.' },
  { q: 'أكبر دولة عربية من حيث المساحة؟', o: ['السعودية', 'الجزائر', 'السودان', 'ليبيا'], a: 1, w: 'الجزائر حوالي 2.38 مليون كم²، وأكبر دولة في أفريقيا كلها.' },
  { q: 'عاصمة المغرب؟', o: ['الدار البيضاء', 'مراكش', 'الرباط', 'فاس'], a: 2, w: 'الرباط هي العاصمة، والدار البيضاء أكبر مدينة من حيث السكان.' },
  { q: 'نهر الأمازون في أي قارة؟', o: ['أفريقيا', 'آسيا', 'أمريكا الجنوبية', 'أمريكا الشمالية'], a: 2, w: 'الأمازون بيعدّي على البرازيل وبيرو وكولومبيا، وبيصب في المحيط الأطلسي.' },
  { q: 'أعلى برج في العالم دلوقتي؟', o: ['برج شنغهاي', 'برج خليفة', 'برج إيفل', 'أبراج الكويت'], a: 1, w: 'برج خليفة في دبي حوالي 828 متر، وافتتح 2010.' },

  { q: 'الغاز اللي الجسم محتاجه للتنفس؟', o: ['النيتروجين', 'الأكسجين', 'ثاني أكسيد الكربون', 'الهيدروجين'], a: 1, w: 'الأكسجين حوالي 21% من الهوا، والخلايا بتستخدمه لتوليد الطاقة.' },
  { q: 'عدد عظام جسم الإنسان البالغ؟', o: ['206', '180', '250', '300'], a: 0, w: 'البالغ عنده 206 عظمة، والطفل بيبدأ بأكتر من 300 بيلتحموا مع النمو.' },
  { q: 'الكوكب الأحمر هو…؟', o: ['الزهرة', 'المريخ', 'المشتري', 'عطارد'], a: 1, w: 'المريخ لونه أحمر بسبب أكسيد الحديد (الصدأ) في ترابه.' },
  { q: 'أسرع حيوان بري في العالم؟', o: ['الأسد', 'الحصان', 'الفهد', 'الغزال'], a: 2, w: 'الفهد بيوصل لحوالي 100-120 كم/س في مسافات قصيرة.' },
  { q: 'رمز الحديد في الجدول الدوري؟', o: ['Ir', 'Fe', 'In', 'Fr'], a: 1, w: 'Fe اختصار لكلمة Ferrum اللاتينية.' },
  { q: 'أكبر كوكب في المجموعة الشمسية؟', o: ['زحل', 'المشتري', 'نبتون', 'أورانوس'], a: 1, w: 'المشتري أكبر من كل الكواكب التانية مجتمعة تقريبًا.' },
  { q: 'ضوء الشمس بيوصل الأرض في حوالي…؟', o: ['8 ثواني', '8 دقايق', '8 ساعات', 'يوم كامل'], a: 1, w: 'حوالي 8 دقايق و20 ثانية، لأن المسافة تقريبًا 150 مليون كم.' },
  { q: 'فيتامين الشمس هو…؟', o: ['فيتامين A', 'فيتامين C', 'فيتامين D', 'فيتامين B12'], a: 2, w: 'الجسم بيصنّع فيتامين D من أشعة الشمس فوق البنفسجية.' },
  { q: 'العضو اللي بيفلتر الدم في جسم الإنسان؟', o: ['الكبد', 'الكلى', 'الطحال', 'الرئتين'], a: 1, w: 'الكلى بتفلتر الدم وتطلع الزيادة والسموم في البول.' },
  { q: 'الماء بيغلي عند كام درجة على سطح البحر؟', o: ['90', '100', '110', '80'], a: 1, w: 'عند 100 درجة مئوية على مستوى سطح البحر، وبتقل مع الارتفاع.' },

  { q: 'عدد لاعيبة فريق كرة القدم داخل الملعب؟', o: ['10', '11', '12', '9'], a: 1, w: '11 لاعب لكل فريق، منهم حارس مرمى واحد.' },
  { q: 'كام مرة كسبت مصر كأس أمم أفريقيا؟', o: ['5', '6', '7', '8'], a: 2, w: 'مصر أكتر دولة كسبت البطولة، 7 مرات، آخرها 2010.' },
  { q: 'أكتر نادي كسب دوري أبطال أفريقيا؟', o: ['الزمالك', 'الأهلي', 'الترجي', 'الوداد'], a: 1, w: 'الأهلي صاحب الرقم القياسي في عدد الألقاب القارية.' },
  { q: 'الأولمبياد بتتعمل كل كام سنة؟', o: ['سنتين', '3 سنين', '4 سنين', '5 سنين'], a: 2, w: 'كل 4 سنين، والأولمبياد الشتوي كمان كل 4 سنين بس بتوقيت مختلف.' },
  { q: 'مين كسب كأس العالم 2022؟', o: ['فرنسا', 'الأرجنتين', 'البرازيل', 'كرواتيا'], a: 1, w: 'الأرجنتين كسبت فرنسا بالركلات الترجيحية في نهائي قطر.' },
  { q: 'عدد لاعيبة فريق الكرة الطائرة داخل الملعب؟', o: ['5', '6', '7', '8'], a: 1, w: '6 لاعبين لكل فريق على الملعب.' },
  { q: 'بطولة التنس الكبرى اللي بتتعمل على التراب في فرنسا؟', o: ['ويمبلدون', 'رولان جاروس', 'أمريكا المفتوحة', 'أستراليا المفتوحة'], a: 1, w: 'رولان جاروس (فرنسا المفتوحة) هي الوحيدة على التراب من الأربع الكبار.' },

  { q: 'مين رسم لوحة الموناليزا؟', o: ['مايكل أنجلو', 'ليوناردو دافنشي', 'بيكاسو', 'فان جوخ'], a: 1, w: 'دافنشي رسمها في أوائل القرن الـ16، وهي أصغر من اللي الناس متوقعه.' },
  { q: 'الموناليزا معروضة فين؟', o: ['متحف اللوفر', 'المتحف البريطاني', 'متحف المتروبوليتان', 'جاليريا أوفيتزي'], a: 0, w: 'في متحف اللوفر بباريس، وبيشوفها ملايين كل سنة.' },
  { q: 'مين كتب رواية «أولاد حارتنا»؟', o: ['توفيق الحكيم', 'نجيب محفوظ', 'يوسف إدريس', 'إحسان عبد القدوس'], a: 1, w: 'نجيب محفوظ، اللي كسب نوبل في الأدب 1988.' },
  { q: 'مين غنّى أغنية «الأطلال»؟', o: ['أم كلثوم', 'فيروز', 'وردة', 'نجاة'], a: 0, w: 'أم كلثوم غنّتها 1966، وكلماتها لإبراهيم ناجي.' },
  { q: 'مين لحّن أغنية «الأطلال»؟', o: ['محمد عبد الوهاب', 'رياض السنباطي', 'بليغ حمدي', 'كمال الطويل'], a: 1, w: 'رياض السنباطي لحّنها، وكان ملحّن معظم أغاني أم كلثوم في فترتها الأخيرة.' },
  { q: 'مين مخرج فيلم «الأرض»؟', o: ['يوسف شاهين', 'صلاح أبو سيف', 'شادي عبد السلام', 'محمد خان'], a: 0, w: 'يوسف شاهين 1969، والفيلم من رواية عبد الرحمن الشرقاوي.' },
  { q: 'سيمفونية «القدر» لمين؟', o: ['موتسارت', 'بيتهوفن', 'باخ', 'شوبان'], a: 1, w: 'بيتهوفن، السيمفونية الخامسة، والافتتاحية بتاعتها أشهر 4 نوتات في التاريخ.' },

  { q: 'الهرم الأكبر موجود في أي محافظة؟', o: ['القاهرة', 'الجيزة', 'الفيوم', 'بني سويف'], a: 1, w: 'هضبة الجيزة، وهرم خوفو أقدم وأكبر الأهرامات.' },
  { q: '«أم الدنيا» لقب مين؟', o: ['مكة', 'مصر', 'بغداد', 'دمشق'], a: 1, w: 'لقب مصر، ومنتشر في الكلام والكتابة العربية.' },
  { q: 'أشهر سوق شعبي في القاهرة؟', o: ['خان الخليلي', 'سوق العتبة', 'المنصورة', 'سوق الفجالة'], a: 0, w: 'خان الخليلي من القرن الـ14، ومكان سياحي وشعبي في نفس الوقت.' },
  { q: 'الأهرامات التلاتة في الجيزة بتاعة مين؟', o: ['خوفو وخفرع ومنقرع', 'رمسيس التاني', 'أخناتون', 'تحتمس الثالث'], a: 0, w: 'كل هرم لفرعون من الأسرة الرابعة، وهرم خوفو أكبرهم.' },
  { q: 'كام محافظة في مصر؟', o: ['25', '26', '27', '29'], a: 2, w: '27 محافظة، منها 4 محافظات حدودية مساحتها كبيرة جدًا.' }
];

/* سجل الألعاب اللي بتستخدم نفس محرّك الكويز */
const QUIZZES = {
  brand: { bank: BRAND_QS, state: BRAND_STATE, seen: 'brandseen:', stats: BRAND_STATS, title: '🏷️ خمّن البراند', cb: 'brand', window: 10 },
  emoji: { bank: EMOJI_QS, state: EMOJI_STATE, seen: 'emojiseen:', stats: EMOJI_STATS, title: '🧩 تحدي الإيموجي', cb: 'emo', window: 10 },
  gk: { bank: GK_QS, state: GK_STATE, seen: 'gkseen:', stats: GK_STATS, title: '📚 أسئلة عامة', cb: 'gk', window: 30 }
};

/* ---- لعبة الكويز (براند / إيموجي): نفس الميكانيكا ---- */
/* ---- مستويات ألعاب الأسئلة (١٢ مستوى) ---- */
const QUIZ_MAX_LV = 20;
const quizLvKey = (kind, c) => 'lvl:' + kind + ':' + c;

/* عدد أسئلة الجولة بيكبر مع المستوى */
function quizRoundSize(kind, lvl) {
  const base = kind === 'gk' ? 4 : 3;
  return Math.min(9, base + Math.floor((lvl - 1) / 2));
}

async function quizLv(env, chatId, kind) {
  let v = 1;
  try { v = Number(await env.MONO_KV.get(quizLvKey(kind, chatId))) || 1; } catch (e) {}
  return Math.min(QUIZ_MAX_LV, Math.max(1, v));
}

async function quizSetLv(env, chatId, kind, n) {
  const v = Math.min(QUIZ_MAX_LV, Math.max(1, Number(n) || 1));
  try { await env.MONO_KV.put(quizLvKey(kind, chatId), String(v)); } catch (e) {}
  return v;
}

/* أزرار آخر السؤال: السؤال اللي بعده، أو نهاية المستوى (التالي/السابق/إعادة) */
function quizNextKeyboard(kind) {
  return { inline_keyboard: [[{ text: 'السؤال اللي بعده ➡️', callback_data: 'qb:' + kind }]] };
}
function quizLevelKeyboard(kind, lvl) {
  const rows = [];
  if (lvl < QUIZ_MAX_LV) rows.push([{ text: 'التالي — المستوى ' + (lvl + 1) + ' ➡️', callback_data: 'lv:' + kind + ':next' }]);
  else rows.push([{ text: '🔄 العب من الأول — المستوى 1', callback_data: 'lv:' + kind + ':next' }]);
  const row2 = [];
  if (lvl > 1) row2.push({ text: '⬅️ المرحلة السابقة', callback_data: 'lv:' + kind + ':prev' });
  row2.push({ text: '🔁 إعادة', callback_data: 'lv:' + kind + ':again' });
  rows.push(row2);
  return { inline_keyboard: rows };
}

async function quizStart(env, chatId, kind) {
  const conf = QUIZZES[kind];
  if (!conf) throw new Error('اللعبة دي مش موجودة');
  const lvl = await quizLv(env, chatId, kind);
  const st = { lvl, roundIdx: 0, roundTotal: quizRoundSize(kind, lvl), roundCorrect: 0, answered: false, at: Date.now(), qid: -1, order: [] };
  await quizAsk(env, chatId, kind, st);
}

async function quizAsk(env, chatId, kind, st) {
  const conf = QUIZZES[kind];
  if (!conf) return;
  let seen = [];
  try { seen = (await env.MONO_KV.get(conf.seen + chatId, 'json')) || []; } catch (e) { seen = []; }
  if (!Array.isArray(seen)) seen = [];
  const qid = gPick(conf.bank, seen);
  const order = gShuffle4();
  st.qid = qid; st.order = order; st.answered = false; st.msgId = null; st.at = Date.now();
  try { await env.MONO_KV.put(conf.seen + chatId, JSON.stringify(seen.concat([qid]).slice(-conf.window))); } catch (e) {}
  const it = conf.bank[qid];
  const stt = await quizStats(env, chatId, kind);
  const kb = { inline_keyboard: order.map((oi, pos) => ([{ text: CHAL_LETTERS[pos] + ') ' + it.o[oi], callback_data: conf.cb + ':' + qid + ':' + pos }])) };
  const lvLine = 'المستوى ' + st.lvl + ' من ' + QUIZ_MAX_LV + ' · سؤال ' + (st.roundIdx + 1) + ' من ' + st.roundTotal;
  const qText = conf.title + ' — ' + lvLine + '\n\n' + it.q + '\n\nاختار الإجابة الصح.' + quizStatsSuffix(stt);
  /* اللوجو مش مع السؤال — بيتبعت مع التلميح بعد الإجابة عشان ميبقاش هو الحل */
  const sent = await tg(env, 'sendMessage', { chat_id: chatId, text: qText, reply_markup: kb }).catch(() => null);
  if (sent && sent.message_id) st.msgId = sent.message_id;
  try { await env.MONO_KV.put(conf.state(chatId), JSON.stringify(st), { expirationTtl: 86400 }); } catch (e) {}
}

async function quizStats(env, chatId, kind) {
  const conf = QUIZZES[kind];
  if (!conf) return { correct: 0, played: 0 };
  let st = null;
  try { st = await env.MONO_KV.get(conf.stats(chatId), 'json'); } catch (e) {}
  return st || { correct: 0, played: 0 };
}

function quizStatsSuffix(st) {
  if (!st || !Number(st.played)) return '';
  return '\n\n✅ ' + Number(st.correct) + ' صح من ' + Number(st.played);
}

async function onQuizAnswer(env, chatId, cb, kind) {
  try {
    const conf = QUIZZES[kind];
    if (!conf) return;
    const data = str(cb && cb.data);
    const m = data.match(new RegExp('^' + conf.cb + ':(\\d+):(\\d)$'));
    let st = null;
    try { st = await env.MONO_KV.get(conf.state(chatId), 'json'); } catch (e) {}
    if (!m || !st || Number(m[1]) !== Number(st.qid)) {
      await tg(env, 'answerCallbackQuery', { callback_query_id: cb.id, text: 'السؤال ده مش شغال — ابدأ واحد جديد' }).catch(() => {});
      return;
    }
    if (st.answered) {
      await tg(env, 'answerCallbackQuery', { callback_query_id: cb.id, text: 'جاوبت خلاص على السؤال ده' }).catch(() => {});
      return;
    }
    const it = conf.bank[st.qid];
    const pos = Number(m[2]);
    const ok = Number(st.order[pos]) === Number(it.a);
    const rightPos = st.order.indexOf(it.a);
    const rightText = CHAL_LETTERS[rightPos] + ') ' + it.o[it.a];

    let stats = null;
    try { stats = await env.MONO_KV.get(conf.stats(chatId), 'json'); } catch (e) {}
    stats = stats || { correct: 0, played: 0 };
    stats.played = Number(stats.played) + 1;
    if (ok) stats.correct = Number(stats.correct) + 1;
    try { await env.MONO_KV.put(conf.stats(chatId), JSON.stringify(stats)); } catch (e) {}
    const roundCorrect = Number(st.roundCorrect || 0) + (ok ? 1 : 0);
    const more = (Number(st.roundIdx || 0) + 1) < Number(st.roundTotal || 1);
    const nextSt = Object.assign({}, st, { answered: true, ok, roundCorrect });
    try { await env.MONO_KV.put(conf.state(chatId), JSON.stringify(nextSt), { expirationTtl: 86400 }); } catch (e) {}

    await tg(env, 'answerCallbackQuery', { callback_query_id: cb.id, text: ok ? 'صح ✅' : 'غلط ❌' }).catch(() => {});
    const head = ok ? '✅ صح!' : '❌ غلط — الصح: ' + rightText;
    const prog = 'المستوى ' + st.lvl + ' · سؤال ' + (Number(st.roundIdx || 0) + 1) + ' من ' + st.roundTotal;
    let body = conf.title + ' — ' + prog + '\n\n' + it.q + '\n\n' + head + '\n' + it.w + quizStatsSuffix(stats);
    let kbOut = quizNextKeyboard(kind);
    if (!more) {
      body = conf.title + '\n\n🏁 خلصت المستوى ' + st.lvl + ' من ' + QUIZ_MAX_LV +
        '\n✅ صح ' + roundCorrect + ' من ' + st.roundTotal +
        (st.lvl >= QUIZ_MAX_LV ? '\n\nكده خلصت كل المستويات — تحفة!' : '\n\nالمستوى اللي بعده أصعب شوية.');
      kbOut = quizLevelKeyboard(kind, Number(st.lvl || 1));
    }
    const msgId = st.msgId || (cb.message && cb.message.message_id);
    if (it.img) {
      /* البراند: نشيل أزرار السؤال، وبعدين نبعت اللوجو مع الشرح (التلميح) والأزرار */
      if (msgId) await tg(env, 'editMessageReplyMarkup', { chat_id: chatId, message_id: msgId, reply_markup: { inline_keyboard: [] } }).catch(() => {});
      const cap = body.length > 1000 ? body.slice(0, 1000) + '…' : body;
      const sent = await tg(env, 'sendPhoto', {
        chat_id: chatId, photo: BRAND_IMG_BASE + it.img, caption: cap, reply_markup: kbOut
      }).catch(() => null);
      if (!sent) await tg(env, 'sendMessage', { chat_id: chatId, text: body, reply_markup: kbOut }).catch(() => {});
    } else if (msgId) {
      const done = await tg(env, 'editMessageText', { chat_id: chatId, message_id: msgId, text: body, reply_markup: kbOut }).catch(() => null);
      if (!done) await tg(env, 'sendMessage', { chat_id: chatId, text: body, reply_markup: kbOut }).catch(() => {});
    } else {
      await tg(env, 'sendMessage', { chat_id: chatId, text: body, reply_markup: kbOut }).catch(() => {});
    }
  } catch (e) { /* الكويز مش حرج */ }
}

/* ---- لعبة الذاكرة ---- */
async function memStats(env, chatId) {
  let st = null;
  try { st = await env.MONO_KV.get(MEM_STATS(chatId), 'json'); } catch (e) {}
  return st || { played: 0, best: 0, bestTime: 0 };
}

function memLine(st) {
  if (!st || !Number(st.played)) return 'لسه ما لعبتش';
  return 'أفضل: ' + chalPlural(st.best, 'محاولة واحدة', 'محاولتين', 'محاولات', 'محاولة') +
    ' في ' + chalPlural(st.bestTime, 'ثانية واحدة', 'ثانيتين', 'ثواني', 'ثانية');
}

function memBoard(st) {
  const rows = [];
  const total = Array.isArray(st.cards) ? st.cards.length : 12;
  const rowCount = Math.ceil(total / 4);
  for (let r = 0; r < rowCount; r++) {
    const row = [];
    for (let c = 0; c < 4; c++) {
      const i = r * 4 + c;
      if (i >= total) break;
      const open = st.revealed[i] || st.flips.indexOf(i) >= 0;
      row.push({ text: open ? st.cards[i] : '❓', callback_data: 'mem:' + i });
    }
    rows.push(row);
  }
  return { inline_keyboard: rows };
}

function memText(st) {
  const secs = Math.max(st.done ? 1 : 0, Math.round(((st.done ? st.endAt : Date.now()) - st.startAt) / 1000));
  const pairs = Number(st.pairs) || Math.round((st.cards || []).length / 2) || 6;
  const lvl = Number(st.lvl) || 1;
  const head = '🃏 لعبة الذاكرة — المستوى ' + lvl + ' من ' + MEM_MAX_LV + '\n' + pairs + ' أزواج';
  if (st.done) {
    const last = lvl >= MEM_MAX_LV;
    return head + '\n\n✅ خلّصتها في ' + chalPlural(st.attempts, 'محاولة واحدة', 'محاولتين', 'محاولات', 'محاولة') +
      ' و' + chalPlural(secs, 'ثانية واحدة', 'ثانيتين', 'ثواني', 'ثانية') + '\n' +
      (st.record ? '🏆 رقم قياسي جديد!' : 'أفضل نتيجة: ' + chalPlural(st.best, 'محاولة واحدة', 'محاولتين', 'محاولات', 'محاولة') + ' في ' + chalPlural(st.bestTime, 'ثانية واحدة', 'ثانيتين', 'ثواني', 'ثانية')) +
      '\n\n' + (last ? 'دي آخر مرحلة — جرب تلعب من الأول 💪' : 'كمّل للمستوى اللي بعده 👇');
  }
  return head + '\nالمحاولات: ' + Number(st.attempts) + ' · الوقت: ' + secs + ' ثانية\nاكشف كارتين وطابق الأزواج.';
}

async function memStart(env, chatId) {
  const lvl = await quizLv(env, chatId, 'memory');
  const pairs = memPairsFor(lvl);
  const cards = [];
  for (let i = 0; i < pairs; i++) cards.push(MEM_FACES[i], MEM_FACES[i]);
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = cards[i]; cards[i] = cards[j]; cards[j] = t;
  }
  const st = {
    lvl,
    pairs,
    cards,
    revealed: new Array(cards.length).fill(false),
    flips: [],
    attempts: 0,
    startAt: Date.now(),
    done: false,
    msgId: null
  };
  const sent = await tg(env, 'sendMessage', { chat_id: chatId, text: memText(st), reply_markup: memBoard(st) }).catch(() => null);
  st.msgId = (sent && sent.message_id) || null;
  try { await env.MONO_KV.put(MEM_STATE(chatId), JSON.stringify(st), { expirationTtl: 86400 }); } catch (e) {}
}

async function onMemoryTap(env, chatId, cb) {
  try {
    const data = str(cb && cb.data);
    const m = data.match(/^mem:(\d+)$/);
    let st = null;
    try { st = await env.MONO_KV.get(MEM_STATE(chatId), 'json'); } catch (e) {}
    if (!m || !st || !Array.isArray(st.cards)) {
      await tg(env, 'answerCallbackQuery', { callback_query_id: cb.id, text: 'ابعت /memory تبدأ لعبة' }).catch(() => {});
      return;
    }
    if (st.done) {
      await tg(env, 'answerCallbackQuery', { callback_query_id: cb.id, text: 'اللعبة خلصت — ابعت /memory' }).catch(() => {});
      return;
    }
    const idx = Number(m[1]);
    if (st.revealed[idx]) {
      await tg(env, 'answerCallbackQuery', { callback_query_id: cb.id, text: 'الكارت ده مكشوف' }).catch(() => {});
      return;
    }
    if (st.flips.indexOf(idx) >= 0) {
      await tg(env, 'answerCallbackQuery', { callback_query_id: cb.id, text: 'الكارت ده مفتوح' }).catch(() => {});
      return;
    }

    /* لو في كارتين مفتوحين ومش متطابقين، نقفلهم قبل الكشف الجديد */
    if (st.flips.length >= 2) st.flips = [];
    st.flips.push(idx);
    let matched = false;
    if (st.flips.length === 2) {
      st.attempts = Number(st.attempts) + 1;
      const a = st.flips[0], b = st.flips[1];
      if (st.cards[a] === st.cards[b]) {
        st.revealed[a] = true;
        st.revealed[b] = true;
        st.flips = [];
        matched = true;
      }
    }

    const allDone = st.revealed.every(Boolean);
    let toast = matched ? 'برافو! زوج ✅' : (st.flips.length === 2 ? 'مش زوج' : 'كمّل');
    if (allDone) {
      st.done = true;
      st.endAt = Date.now();
      const secs = Math.max(1, Math.round((st.endAt - st.startAt) / 1000));
      let stats = await memStats(env, chatId);
      stats.played = Number(stats.played) + 1;
      if (!Number(stats.best) || st.attempts < Number(stats.best)) {
        st.record = true;
        stats.best = st.attempts;
        stats.bestTime = secs;
      }
      st.best = Number(stats.best);
      st.bestTime = Number(stats.bestTime);
      try { await env.MONO_KV.put(MEM_STATS(chatId), JSON.stringify(stats)); } catch (e) {}
      toast = 'خلصتها 🎉';
    }

    try { await env.MONO_KV.put(MEM_STATE(chatId), JSON.stringify(st), { expirationTtl: 86400 }); } catch (e) {}
    await tg(env, 'answerCallbackQuery', { callback_query_id: cb.id, text: toast }).catch(() => {});

    const msgId = st.msgId || (cb.message && cb.message.message_id);
    const kb = st.done ? lvEndKb('lvm', st.lvl, MEM_MAX_LV) : memBoard(st);
    if (msgId) {
      const ok = await tg(env, 'editMessageText', { chat_id: chatId, message_id: msgId, text: memText(st), reply_markup: kb }).catch(() => null);
      if (!ok) {
        const sent = await tg(env, 'sendMessage', { chat_id: chatId, text: memText(st), reply_markup: kb }).catch(() => null);
        if (sent && sent.message_id && !st.done) {
          st.msgId = sent.message_id;
          try { await env.MONO_KV.put(MEM_STATE(chatId), JSON.stringify(st), { expirationTtl: 86400 }); } catch (e) {}
        }
      }
    } else {
      await tg(env, 'sendMessage', { chat_id: chatId, text: memText(st), reply_markup: kb }).catch(() => {});
    }
  } catch (e) { /* الذاكرة مش حرجة */ }
}

/* ---------- استقبال تحديث تيليجرام ---------- */
async function onWebhook(request, env, ctx) {
  const got = request.headers.get('X-Telegram-Bot-Api-Secret-Token') || '';
  if (!env.WEBHOOK_SECRET || got !== env.WEBHOOK_SECRET) return text('forbidden', 403);

  let update;
  try { update = await request.json(); } catch (e) { return text('bad json', 200); }

  /* أزرار المشاريع (inline keyboard) */
  const cb = update && update.callback_query;
  if (cb) {
    const cbChat = String((cb.message && cb.message.chat && cb.message.chat.id) || (cb.from && cb.from.id) || '');
    if (!env.ALLOWED_CHAT_ID || cbChat !== String(env.ALLOWED_CHAT_ID).trim()) {
      await tg(env, 'answerCallbackQuery', { callback_query_id: cb.id }).catch(() => {});
      return text('ok', 200);
    }
    const cdata = String((cb && cb.data) || '');
    if (cdata === 'tt:ok' || cdata === 'tt:no') {
      ctx.waitUntil(ttConfirm(env, cbChat, cdata === 'tt:ok', cb));
      return text('ok', 200);
    }
    ctx.waitUntil(onProjectButton(env, cbChat, cb));
    return text('ok', 200);
  }

  /* مش message بس: التعديلات (edited_message) كانت بتتبلع في صمت */
  const msg = update && (update.message || update.edited_message);
  if (!msg || !msg.chat || msg.from && msg.from.is_bot) return text('ok', 200);

  const chatId = String(msg.chat.id);

  // قبل ما ALLOWED_CHAT_ID يتظبط: البوت بيقول صاحبه رقم الشات ومش بيرد على حد تاني
  if (!env.ALLOWED_CHAT_ID || !String(env.ALLOWED_CHAT_ID).trim()) {
    await tg(env, 'sendMessage', {
      chat_id: chatId,
      text: 'أهلاً 👋\nرقم الشات بتاعك: ' + chatId + '\nحطّه في ALLOWED_CHAT_ID في إعدادات الـWorker وبعدها ابعت /start.'
    }).catch(() => {});
    return text('ok', 200);
  }
  if (chatId !== String(env.ALLOWED_CHAT_ID).trim()) return text('ok', 200); // حد تاني: نتجاهله تمامًا

  /* لوج مؤقت: شكل الـupdate بس (نوع الحقول وأطوال النص، من غير محتوى) */
  try {
    console.log('[update]', JSON.stringify({
      keys: Object.keys(update || {}),
      msgKeys: Object.keys(msg || {}),
      textLen: typeof msg.text === 'string' ? msg.text.length : -1,
      capLen: typeof msg.caption === 'string' ? msg.caption.length : -1,
      mediaGroup: msg.media_group_id ? 1 : 0,
      hasPhoto: Array.isArray(msg.photo) ? msg.photo.length : 0,
      forward: msg.forward_origin ? 1 : 0,
      replyTo: msg.reply_to_message ? 1 : 0,
      edited: update.edited_message ? 1 : 0
    }));
  } catch (e) {}
  const raw = typeof msg.text === 'string' ? msg.text : (typeof msg.caption === 'string' ? msg.caption : '');
  const media = tgMedia(msg);                    // صورة/فيديو/فويس/ملف — أو null

  /* أزرار الشريط الثابت: ☰ القائمة / إخفاء / أو أي زرار بيبعت أمره */
  const route = raw ? keyRouteOf(raw) : '';
  if (route === 'open' || route === 'hide') {
    ctx.waitUntil(showKeyboard(env, chatId, route === 'open'));
    return text('ok', 200);
  }
  if (route) {
    ctx.waitUntil(onCommand(env, chatId, route, ''));
    return text('ok', 200);
  }

  const words = raw.trim().split(/\s+/);
  const cmd = words[0].toLowerCase().split('@')[0];
  if (raw && cmd.startsWith('/')) {
    ctx.waitUntil(onCommand(env, chatId, cmd, words.slice(1).join(' ').trim()));
    return text('ok', 200);
  }

  if (!raw && !media) {
    ctx.waitUntil(tg(env, 'sendMessage', {
      chat_id: chatId,
      text: 'ابعتلي رسالة مكتوبة، أو صورة/فيديو/فويس وأنا أقراه.'
    }).catch(() => {}));
    return text('ok', 200);
  }

  // الشغل الحقيقي بعد ما نرجّع 200 لتيليجرام (مفيش timeout ولا retry)
  ctx.waitUntil(replyTo(env, chatId, raw.trim(), media).catch(async (e) => {
    /* أي خطأ قبل ما نوصل لمرحلة الرد كان بيضيع الرسالة في صمت — دلوقتي بيتسجل وبيتبعت لمروان */
    const why = String((e && e.message) || e || 'unknown');
    try { console.error('[reply-fail]', why.slice(0, 300)); } catch (er) {}
    try { await tg(env, 'sendMessage', { chat_id: chatId, text: 'حصل خطأ داخلي وأنا بقرا الرسالة دي: ' + why.slice(0, 160) }); } catch (er) {}
  }));
  return text('ok', 200);
}

async function onCommand(env, chatId, cmd, rest) {
  try {
    if (cmd === '/quiz' || cmd === '/اسئلة' || cmd === '/أسئلة') {
      await quizStart(env, chatId, 'gk');
    } else if (cmd === '/brand' || cmd === '/براند') {
      await quizStart(env, chatId, 'brand');
    } else if (cmd === '/emoji' || cmd === '/ايموجي' || cmd === '/إيموجي') {
      await quizStart(env, chatId, 'emoji');
    } else if (cmd === '/memgame' || cmd === '/لعبة-الذاكرة') {
      await memStart(env, chatId);
    } else if (cmd === '/games' || cmd === '/العاب' || cmd === '/ألعاب') {
      await gamesMenu(env, chatId);
    } else if (cmd === '/xo' || cmd === '/x_o' || cmd === '/اكس') {
      await xoStart(env, chatId);
    } else if (cmd === '/تحدي' || cmd === '/challenge' || cmd === '/تحدى') {
      await dailyChallenge(env, chatId);
    } else if (cmd === '/stickers') {
      const arg = str(rest).toLowerCase();
      const cur = await env.MONO_KV.get(STICKER_KEY(chatId));
      if (!arg) {
        await tg(env, 'sendMessage', { chat_id: chatId, text: 'الستيكرات دلوقتي: ' + (cur !== 'off' ? 'شغالة 🙂' : 'مقفولة') + '\nللتبديل: /stickers on أو /stickers off' });
      } else if (/^(on|شغل|تشغيل)$/i.test(arg)) {
        await env.MONO_KV.delete(STICKER_KEY(chatId));
        await tg(env, 'sendMessage', { chat_id: chatId, text: 'تمام، هرجع أبعت ستيكر التعبير 🙂' });
      } else if (/^(off|قفل|اطفي|إطفي)$/i.test(arg)) {
        await env.MONO_KV.put(STICKER_KEY(chatId), 'off');
        await tg(env, 'sendMessage', { chat_id: chatId, text: 'قفلت الستيكرات' });
      } else {
        await tg(env, 'sendMessage', { chat_id: chatId, text: 'اكتب /stickers on أو /stickers off' });
      }
    } else if (cmd === '/voice') {
      const arg = str(rest).toLowerCase();
      if (!arg) {
        const cur = await env.MONO_KV.get(VOICE_KEY(chatId));
        await tg(env, 'sendMessage', { chat_id: chatId, text: 'الصوت دلوقتي: ' + (cur === 'on' ? 'شغال 🔊' : 'مقفول 🔇') + '\nللتبديل: /voice on أو /voice off' });
      } else if (/^(on|تشغيل|شغل)$/i.test(arg)) {
        await env.MONO_KV.put(VOICE_KEY(chatId), 'on');
        await tg(env, 'sendMessage', { chat_id: chatId, text: 'تمام، من دلوقتي هبعتلك فويس مع الرد 🔊' });
      } else if (/^(off|قفل|اطفي|إطفي)$/i.test(arg)) {
        await env.MONO_KV.delete(VOICE_KEY(chatId));
        await tg(env, 'sendMessage', { chat_id: chatId, text: 'قفلت الصوت 🔇' });
      } else {
        await tg(env, 'sendMessage', { chat_id: chatId, text: 'اكتب /voice on أو /voice off' });
      }
    } else if (cmd === '/projects') {
      const cur = await currentProject(env, chatId);
      if (!cur.ok) {
        await tg(env, 'sendMessage', { chat_id: chatId, text: 'مش شايف بيانات التطبيق دلوقتي، فمش قادر أعرض المشاريع. جرّب بعد شوية.' });
      } else if (!cur.list.length) {
        await tg(env, 'sendMessage', { chat_id: chatId, text: 'مفيش مشاريع في التطبيق لسه. اعمل مشروع في MONO الأول.' });
      } else {
        await tg(env, 'sendMessage', {
          chat_id: chatId,
          text: projectsText(cur.list, cur.project ? cur.project.id : ''),
          reply_markup: projectsKeyboard(cur.list)
        });
      }
    } else if (cmd === '/project') {
      const arg = str(rest);
      const cur = await currentProject(env, chatId);
      if (!cur.ok) {
        await tg(env, 'sendMessage', { chat_id: chatId, text: 'مش شايف بيانات التطبيق دلوقتي، فمش قادر أختار مشروع.' });
      } else if (!cur.list.length) {
        await tg(env, 'sendMessage', { chat_id: chatId, text: 'مفيش مشاريع في التطبيق لسه. اعمل مشروع في MONO الأول.' });
      } else if (!arg) {
        if (!cur.project) {
          await tg(env, 'sendMessage', { chat_id: chatId, text: ASK_PROJECT, reply_markup: projectsKeyboard(cur.list) });
        } else {
          const agents = agentList(cur.obj).filter((a) => a.pid === cur.project.id);
          const tasks = taskList(cur.obj).filter((t) => t.pid === cur.project.id);
          const lines = ['المشروع الحالي: ' + cur.project.name];
          if (cur.project.brief) lines.push('الـbrief: ' + cur.project.brief.slice(0, 400));
          lines.push('وكلاء: ' + agents.length + ' | مهام: ' + tasks.length);
          await tg(env, 'sendMessage', { chat_id: chatId, text: lines.join('\n') + '\n\nللتبديل: /projects' });
        }
      } else if (/^(off|ايقاف|إيقاف|بدون)$/i.test(arg)) {
        await applyProject(env, chatId, null, cur.appCur);
        await tg(env, 'sendMessage', { chat_id: chatId, text: 'تمام، مش شغال على أي مشروع دلوقتي. تختار واحد بـ/projects' });
      } else {
        let pick = null;
        if (/^[0-9]+$/.test(arg)) {
          const i = parseInt(arg, 10) - 1;
          if (i >= 0 && i < cur.list.length) pick = cur.list[i];
        }
        if (!pick) {
          const q = arg.toLowerCase();
          pick = cur.list.find((x) => x.name.toLowerCase() === q) || cur.list.find((x) => x.name.toLowerCase().includes(q));
        }
        if (!pick) {
          await tg(env, 'sendMessage', { chat_id: chatId, text: 'مش لاقي مشروع بالاسم ده. ابعت /projects تشوف القايمة.' });
        } else {
          await applyProject(env, chatId, pick, cur.appCur);
          await tg(env, 'sendMessage', {
            chat_id: chatId,
            text: 'تمام، من دلوقتي شغالين على مشروع "' + pick.name + '" ✅\nهشوف بيانات المشروع ده بس.' +
              (pick.brief ? '\nالـbrief: ' + pick.brief.slice(0, 300) : '')
          });
        }
      }
    } else if (cmd === '/agents') {
      const cur = await currentProject(env, chatId);
      if (!cur.ok) {
        await tg(env, 'sendMessage', { chat_id: chatId, text: 'مش شايف بيانات التطبيق دلوقتي، فمش قادر أعرض الوكلاء. جرّب بعد شوية.' });
      } else if (!cur.project) {
        await askProjectOnce(env, chatId, cur.list);
        await tg(env, 'sendMessage', { chat_id: chatId, text: cur.list.length ? 'اختار مشروع الأول: /projects وبعدها /project رقم' : 'مفيش مشاريع في التطبيق لسه.' });
      } else {
        const list = agentList(cur.obj).filter((a) => a.pid === cur.project.id);
        for (const part of chunk(agentsText(list, cur.project.name), TG_MAX)) {
          await tg(env, 'sendMessage', { chat_id: chatId, text: part, disable_web_page_preview: true });
        }
      }
    } else if (cmd === '/agent') {
      const arg = str(rest);
      if (!arg) {
        await tg(env, 'sendMessage', { chat_id: chatId, text: 'اكتب /agents تشوف القايمة، وبعدين /agent رقم أو اسم. وللرجوع لـMONO: /agent off' });
      } else if (/^(off|ايقاف|إيقاف|رجوع|mono)$/i.test(arg)) {
        await env.MONO_KV.delete(AGENT_KEY(chatId));
        await tg(env, 'sendMessage', { chat_id: chatId, text: 'رجعت لـMONO العادي ✅' });
      } else {
        const cur = await currentProject(env, chatId);
        if (!cur.ok) {
          await tg(env, 'sendMessage', { chat_id: chatId, text: 'مش شايف بيانات التطبيق دلوقتي، فمش قادر أختار وكيل.' });
        } else if (!cur.project) {
          await askProjectOnce(env, chatId, cur.list);
          await tg(env, 'sendMessage', { chat_id: chatId, text: 'اختار مشروع الأول بـ/projects، وبعدها /agent رقم أو اسم.' });
        } else {
          const list = agentList(cur.obj).filter((a) => a.pid === cur.project.id);
          let pick = null;
          if (/^[0-9]+$/.test(arg)) {
            const i = parseInt(arg, 10) - 1;
            if (i >= 0 && i < list.length) pick = list[i];
          }
          if (!pick) {
            const q = arg.toLowerCase();
            pick = list.find((a) => a.name.toLowerCase() === q) || list.find((a) => a.name.toLowerCase().includes(q));
          }
          if (!pick) {
            await tg(env, 'sendMessage', { chat_id: chatId, text: 'مش لاقي وكيل بالاسم ده في مشروع "' + cur.project.name + '". ابعت /agents تشوف القايمة.' });
          } else {
            await saveAgent(env, chatId, pick);
            await tg(env, 'sendMessage', { chat_id: chatId, text: 'تمام، من دلوقتي بتكلمك بصفتي ' + pick.name + ' (مشروع "' + cur.project.name + '") ✅\nللرجوع لـMONO: /agent off' });
          }
        }
      }
    } else if (cmd === '/tasks') {
      const cur = await currentProject(env, chatId);
      if (!cur.ok) {
        await tg(env, 'sendMessage', { chat_id: chatId, text: 'مش شايف بيانات التطبيق دلوقتي، فمش قادر أعرض المهام. جرّب بعد شوية.' });
      } else if (!cur.project) {
        await askProjectOnce(env, chatId, cur.list);
        await tg(env, 'sendMessage', { chat_id: chatId, text: cur.list.length ? 'اختار مشروع الأول: /projects وبعدها /project رقم' : 'مفيش مشاريع في التطبيق لسه.' });
      } else {
        const list = taskList(cur.obj).filter((t) => t.pid === cur.project.id);
        for (const part of chunk(tasksText(list, cur.project.name), TG_MAX)) {
          await tg(env, 'sendMessage', { chat_id: chatId, text: part, disable_web_page_preview: true });
        }
      }
    } else if (cmd === '/start') {
      await tg(env, 'sendMessage', { chat_id: chatId, text: GREETING, reply_markup: kbCollapsed() });
    } else if (cmd === '/app') {
      await tg(env, 'sendMessage', {
        chat_id: chatId,
        disable_web_page_preview: true,
        text: '📱 تطبيق MONO:\n' + APP_URL + '\n\n' +
          'من جوه تيليجرام: زرار القايمة (☰) جنب خانة الكتابة بيفتحه كـMini App.\n' +
          'لو تسجيل الدخول بجوجل ماكملش جوه تيليجرام، افتح نفس اللينك في المتصفح وهيشتغل عادي.'
      });
    } else if (cmd === '/auth') {
      const gs = await googleStatus(env);
      await tg(env, 'sendMessage', {
        chat_id: chatId,
        disable_web_page_preview: true,
        text: '🔗 ربط جوجل (جيميل + درايف + كالندر):\n' + WORKER_URL + '/auth\n\n' +
          'هتفتح شاشة جوجل وتختار حساب digital.mktg.journey. لو ظهرت شاشة "Google hasn\'t verified this app" دوس Advanced ← Go to MONO (unsafe) ← Continue.\n' +
          'بعد الموافقة هتوصلك رسالة هنا إن الربط تمام.\n\n' +
          'الحالة دلوقتي: ' + (gs.linked
            ? 'جيميل ' + (gs.gmail ? '✅' : '❌') + ' · درايف ' + (gs.drive ? '✅' : '❌') + ' · كالندر ' + (gs.calendar ? '✅' : '❌')
            : 'مفيش ربط جوجل محفوظ')
      });
    } else if (cmd === '/apps') {
      await tg(env, 'sendMessage', {
        chat_id: chatId,
        text: await appsText(env),
        reply_markup: await appsKeyboard(env),
        disable_web_page_preview: true
      });
    } else if (cmd === '/balance') {
      const body = await balanceText(env);
      for (const part of chunk(body, TG_MAX)) {
        await tg(env, 'sendMessage', { chat_id: chatId, text: part, disable_web_page_preview: true });
      }
    } else if (cmd === '/find') {
      const body = await findAcross(env, chatId, rest);
      for (const part of chunk(body, TG_MAX)) {
        await tg(env, 'sendMessage', { chat_id: chatId, text: part, disable_web_page_preview: true });
      }
    } else if (cmd === '/save') {
      const r = await saveIdea(env, chatId, rest);
      await tg(env, 'sendMessage', {
        chat_id: chatId,
        text: r.ok
          ? 'اتحفظت ✅ في ' + (r.item.project ? 'مشروع «' + r.item.project + '»' : 'ملاحظاتك') + ' · ' + fmtCairo(r.item.at) + '\n(عندك ' + r.count + ' ملاحظة محفوظة — تدوّر عليها بـ/find)'
          : r.why
      });
    } else if (cmd === '/remind') {
      const arg = str(rest);
      if (!arg) {
        let list = [];
        try { list = (await env.MONO_KV.get(REM_KEY(chatId), 'json')) || []; } catch (e) { list = []; }
        const up = (Array.isArray(list) ? list : []).slice().sort((a, b) => a.at - b.at);
        await tg(env, 'sendMessage', {
          chat_id: chatId,
          text: '⏰ التذكيرات:\n' + (up.length ? up.map((r) => '• ' + fmtCairo(r.at) + ' — ' + r.text).join('\n') : 'مفيش تذكيرات.') +
            '\n\nأضف واحد: /remind 30m اشرب مية · /remind 19:30 مكالمة'
        });
      } else {
        const m = arg.match(/^(\S+)\s+([\s\S]+)$/);
        const r = m ? await addReminder(env, chatId, m[1], m[2]) : { ok: false, why: 'اكتب الوقت وبعده النص: /remind 30m اشرب مية' };
        await tg(env, 'sendMessage', {
          chat_id: chatId,
          text: r.ok ? 'تمام ⏰ هفكرك ' + fmtCairo(r.item.at) + ':\n' + r.item.text : r.why
        });
      }
    } else if (cmd === '/summary') {
      const body = await weeklySummary(env, chatId);
      for (const part of chunk(body, TG_MAX)) {
        await tg(env, 'sendMessage', { chat_id: chatId, text: part, disable_web_page_preview: true });
      }
    } else if (cmd === '/help') {
      await tg(env, 'sendMessage', {
        chat_id: chatId,
        reply_markup: kbCollapsed(),
        text: 'أنا MONO 🤖\nابعتلي أي حاجة مكتوبة وأنا أرد عليك.\n\n' +
          '📁 /projects المشاريع (واختيار مشروع) · /project المشروع الحالي\n' +
          '✅ /tasks مهام المشروع · /agents الوكلاء · /agent تكلم بصفة وكيل\n' +
          '🧩 /apps التطبيقات المربوطة · 📊 /balance الرصيد والاستهلاك\n' +
          '🔎 /find بحث في المحادثات والمهام والسجل · 💾 /save احفظ فكرة\n' +
          '⏰ /remind تذكير · 🗓 /summary ملخص الأسبوع\n' +
          '🎮 /games الألعاب — تحدي التسويق · X/O · البراند · الإيموجي · أسئلة عامة · الذاكرة\n' +
          '📱 /app رابط التطبيق · 🔗 /auth ربط صلاحيات جوجل (جيميل + درايف)\n' +
          '🧠 /memory اللي فاكره عنك · /forget امسحه\n' +
          '🔁 /reset امسح آخر 10 رسايل · 🔊 /voice on|off · 🙂 /stickers on|off\n\n' +
          'والأزرار تحت خانة الكتابة بتعمل نفس الحاجات.'
      });
    } else if (cmd === '/reset') {
      const curR = await currentProject(env, chatId);
      const pidR = (curR.project && curR.project.id) || '';
      await env.MONO_KV.delete(CHAT_KEY(chatId, pidR));
      await tg(env, 'sendMessage', { chat_id: chatId, text: 'مسحت المحادثة' + (curR.project ? ' بتاعة مشروع "' + curR.project.name + '"' : '') + '. نبدأ من جديد ✅\n(الذاكرة الطويلة زي ما هي، امسحها بـ/forget)' });
    } else if (cmd === '/memory' || cmd === '/ذاكرة') {
      const facts = await loadFacts(env, chatId);
      let body;
      if (!facts.length) body = 'لسه مفيش حاجات دائمة محفوظة عنك.\nقولّي أي حاجة دائمة (مشروع، حساب، تفضيل، قرار) وأنا أسجلها.';
      else body = '🧠 الحاجات الدائمة اللي فاكرها عنك:\n' + facts.map((f, i) => (i + 1) + ') ' + f.text).join('\n') + '\n\nتحب تشيل حاجة؟ ابعت: /forget رقم';
      for (const part of chunk(body, TG_MAX)) {
        await tg(env, 'sendMessage', { chat_id: chatId, text: part, disable_web_page_preview: true });
      }
    } else if (cmd === '/forget') {
      const arg = String(rest || '').trim();
      if (/^(confirm|تأكيد|اكيد|أكيد|متأكد|all|كل)$/i.test(arg)) {
        await env.MONO_KV.delete(FACT_KEY(chatId));
        await tg(env, 'sendMessage', { chat_id: chatId, text: 'مسحت كل الحاجات الدائمة. مش فاكر حاجة عنك دلوقتي ✅' });
      } else if (/^\d+$/.test(arg)) {
        try {
          const r = await toolMemoryForget(env, chatId, Number(arg));
          await tg(env, 'sendMessage', { chat_id: chatId, text: 'شلت: «' + r.removed + '»\nالباقي: ' + r.left + ' بند.' });
        } catch (e) {
          await tg(env, 'sendMessage', { chat_id: chatId, text: String((e && e.message) || e) });
        }
      } else {
        await tg(env, 'sendMessage', {
          chat_id: chatId,
          text: 'تشيل أنهي بند؟ ابعت /forget ورقمه (زي /forget 2) — أو /forget confirm عشان تمسح كل حاجة.'
        });
      }
    } else {
      await tg(env, 'sendMessage', { chat_id: chatId, text: 'الأمر ده مش موجود. جرّب /help' });
    }
  } catch (e) { /* الأوامر مش حرجة */ }
}

/* زرار مشروع: بنغيّر المشروع ونشيل الأزرار من الرسالة القديمة */
async function onProjectButton(env, chatId, cb) {
  try {
    await tg(env, 'answerCallbackQuery', { callback_query_id: cb.id }).catch(() => {});
    const data = str(cb && cb.data);
    if (/^gk:/.test(data)) {
      await onQuizAnswer(env, chatId, cb, 'gk');
      return;
    }
    if (/^brand:/.test(data)) {
      await onQuizAnswer(env, chatId, cb, 'brand');
      return;
    }
    if (/^emo:/.test(data)) {
      await onQuizAnswer(env, chatId, cb, 'emoji');
      return;
    }
    if (/^mem:/.test(data)) {
      await onMemoryTap(env, chatId, cb);
      return;
    }
    if (/^game:/.test(data)) {
      await onGameButton(env, chatId, cb);
      return;
    }
    if (/^qb:/.test(data)) {
      const kind = data.split(':')[1];
      await tg(env, 'answerCallbackQuery', { callback_query_id: cb.id }).catch(() => {});
      let st = null;
      try { st = await env.MONO_KV.get(QUIZZES[kind].state(chatId), 'json'); } catch (e) {}
      if (st && QUIZZES[kind]) { st.roundIdx = Number(st.roundIdx || 0) + 1; await quizAsk(env, chatId, kind, st); }
      return;
    }
    if (/^lvch:/.test(data)) {
      const act = str(data).split(':')[1] || 'again';
      const cur = await quizLv(env, chatId, 'chal');
      if (act === 'prev') {
        const prev = Math.max(1, cur - 1);
        await quizSetLv(env, chatId, 'chal', prev);
        await tg(env, 'answerCallbackQuery', { callback_query_id: cb.id, text: 'رجعت للمستوى ' + prev + ' من ' + CHAL_MAX_LV }).catch(() => {});
      } else if (act === 'next') {
        await tg(env, 'answerCallbackQuery', { callback_query_id: cb.id, text: 'المستوى ' + cur + ' جاهز — سؤالك الجاي بكرة' }).catch(() => {});
      } else {
        await tg(env, 'answerCallbackQuery', { callback_query_id: cb.id, text: 'سؤال النهارده خلص — بكرة سؤال جديد في المستوى ' + cur }).catch(() => {});
      }
      return;
    }
    if (/^lvm:/.test(data)) {
      await lvRoute(env, chatId, cb, 'memory', 'lvm', MEM_MAX_LV, (e, c) => memStart(e, c));
      return;
    }
    if (/^lvxo:/.test(data)) {
      await lvRoute(env, chatId, cb, 'xo', 'lvxo', XO_MAX_LV, (e, c) => xoStart(e, c));
      return;
    }
    if (/^lv:/.test(data)) {
      const parts = data.split(':');
      const kind = parts[1], action = parts[2];
      await tg(env, 'answerCallbackQuery', { callback_query_id: cb.id }).catch(() => {});
      const conf = QUIZZES[kind];
      if (!conf) return;
      let lvl = await quizLv(env, chatId, kind);
      if (action === 'next') lvl = lvl >= QUIZ_MAX_LV ? 1 : lvl + 1;
      else if (action === 'prev') lvl = Math.max(1, lvl - 1);
      await quizSetLv(env, chatId, kind, lvl);
      const st = { lvl, roundIdx: 0, roundTotal: quizRoundSize(kind, lvl), roundCorrect: 0, answered: false, at: Date.now(), qid: -1, order: [] };
      await quizAsk(env, chatId, kind, st);
      return;
    }
    if (/^xo:/.test(data)) {
      await onXoMove(env, chatId, cb);
      return;
    }
    if (/^chal:/.test(data)) {
      await onChallengeAnswer(env, chatId, cb);
      return;
    }
    if (/^app:/.test(data)) {
      const body = await appDetail(env, data.slice(4));
      for (const part of chunk(body, TG_MAX)) await tg(env, 'sendMessage', { chat_id: chatId, text: part, disable_web_page_preview: true });
      return;
    }
    if (/^bal:/.test(data)) {
      const body = await balanceText(env);
      for (const part of chunk(body, TG_MAX)) await tg(env, 'sendMessage', { chat_id: chatId, text: part, disable_web_page_preview: true });
      return;
    }
    if (!/^proj:/.test(data)) return;
    const app = await getAppRaw(env);
    const objCb = app.ok ? parseApp(app.raw) : null;
    const list = app.ok ? projectList(objCb) : [];
    const pick = list.find((x) => x.id === data.slice(5));
    if (!pick) {
      await tg(env, 'sendMessage', { chat_id: chatId, text: 'المشروع ده مش موجود في التطبيق دلوقتي. ابعت /projects تشوف القايمة.' });
      return;
    }
    await applyProject(env, chatId, pick, str(objCb && objCb.cur));
    if (cb.message && cb.message.message_id) {
      await tg(env, 'editMessageReplyMarkup', { chat_id: chatId, message_id: cb.message.message_id, reply_markup: { inline_keyboard: [] } }).catch(() => {});
    }
    await tg(env, 'sendMessage', { chat_id: chatId, text: 'تمام، من دلوقتي شغالين على مشروع "' + pick.name + '" ✅' });
  } catch (e) { /* الأزرار مش حرجة */ }
}

/* ================= v78: أزرار + قايمة أوامر + تطبيقات + رصيد + بحث/حفظ/تذكير/ملخص ================= */

const APP_URL = 'https://marwanmetowlly.github.io/MONO/';
const WORKER_URL = 'https://mono-telegram.mono-telegram-bot.workers.dev';
const KB_OPEN = '☰ القائمة';
const KB_HIDE = '🙈 إخفاء';
const KB_APP = '📱 التطبيق';

/* أزرار الشريط: النص اللي بيتبعت = نفس الأمر */
const KEY_ROUTES = [
  { label: 'المشاريع', cmd: '/projects' },
  { label: 'المهام', cmd: '/tasks' },
  { label: 'الوكلاء', cmd: '/agents' },
  { label: 'التطبيقات', cmd: '/apps' },
  { label: 'الرصيد', cmd: '/balance' },
  { label: 'تذكير', cmd: '/remind' },
  { label: '🎮 الألعاب', cmd: '/games' },
  { label: 'التطبيق', cmd: '/app' }
];

const MY_COMMANDS = [
  { command: 'projects', description: 'المشاريع واختيار مشروع' },
  { command: 'project', description: 'المشروع الحالي' },
  { command: 'tasks', description: 'مهام المشروع' },
  { command: 'agents', description: 'وكلاء المشروع' },
  { command: 'apps', description: 'التطبيقات المربوطة' },
  { command: 'balance', description: 'الرصيد والاستهلاك' },
  { command: 'memory', description: 'اللي فاكره عنك' },
  { command: 'find', description: 'بحث في الشغل القديم' },
  { command: 'save', description: 'حفظ فكرة' },
  { command: 'remind', description: 'تذكير بعد شوية' },
  { command: 'summary', description: 'ملخص الأسبوع' },
  { command: 'games', description: 'الألعاب' },
  { command: 'app', description: 'فتح التطبيق' },
  { command: 'auth', description: 'ربط/تجديد صلاحيات جوجل' },
  { command: 'help', description: 'كل الأوامر' }
];

const SAVED_KEY = (chatId) => 'saved:' + chatId;
const REM_KEY = (chatId) => 'rem:' + chatId;
const WEEKLY_KEY = (chatId) => 'weekly:' + chatId;
const USE_KEY = (day) => 'use:gemini:' + day;

function kbCollapsed() {
  return {
    keyboard: [[{ text: KB_OPEN }, { text: KB_APP }]],
    resize_keyboard: true,
    is_persistent: true
  };
}

function kbExpanded() {
  return {
    keyboard: [
      [{ text: '📁 المشاريع' }, { text: '✅ المهام' }, { text: '🤖 الوكلاء' }],
      [{ text: '🧩 التطبيقات' }, { text: '📊 الرصيد' }, { text: '⏰ تذكير' }],
      [{ text: '🎮 الألعاب' }, { text: KB_APP }, { text: KB_HIDE }]
    ],
    resize_keyboard: true,
    is_persistent: true
  };
}

/* تطبيع نص الزرار: نشيل الإيموجي والمسافات ونقارن بالكلام بس */
function normAr(s) {
  return String(s || '').replace(/[^\u0621-\u064A\u0660-\u0669a-zA-Z0-9]+/g, '').toLowerCase();
}

function keyRouteOf(text) {
  const n = normAr(text);
  if (!n) return '';
  if (n === normAr(KB_OPEN)) return 'open';
  if (n === normAr(KB_HIDE)) return 'hide';
  const hit = KEY_ROUTES.find((r) => normAr(r.label) === n);
  return hit ? hit.cmd : '';
}

/* فتح/قفل الشريط: بنبعت رسالة قصيرة مع الكيبورد الجديد */
async function showKeyboard(env, chatId, expanded) {
  try {
    await tg(env, 'sendMessage', {
      chat_id: chatId,
      text: expanded ? 'تحت أمرك 👇' : 'قفلت القايمة. لو احتجتها تاني: ☰ القائمة',
      reply_markup: expanded ? kbExpanded() : kbCollapsed()
    });
    return true;
  } catch (e) { return false; }
}

/* قايمة الأوامر + زرار القايمة (Mini App) */
async function setupBotUi(env) {
  const out = { commands: false, menu: false };
  try { await tg(env, 'setMyCommands', { commands: MY_COMMANDS }); out.commands = true; } catch (e) { out.commandsError = String((e && e.message) || e); }
  const chat = envStr(env, 'ALLOWED_CHAT_ID');
  try {
    await tg(env, 'setChatMenuButton', Object.assign(
      chat ? { chat_id: Number(chat) } : {},
      { menu_button: { type: 'web_app', text: 'MONO', web_app: { url: APP_URL } } }
    ));
    out.menu = true;
  } catch (e) { out.menuError = String((e && e.message) || e); }
  return out;
}

/* ---------- وقت القاهرة ---------- */
function cairoParts(ts) {
  const d = new Date(ts || Date.now());
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Cairo', weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false
  });
  const p = {};
  fmt.formatToParts(d).forEach((x) => { p[x.type] = x.value; });
  return p;
}

const CAIRO_DAY = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

function cairoToday(ts) {
  const p = cairoParts(ts);
  return p.year + '-' + p.month + '-' + p.day;
}

/* ساعة القاهرة (حائط) → UTC timestamp */
function cairoWallToUtc(y, m, d, hh, mm) {
  for (const off of [2, 3]) {
    const ts = Date.UTC(y, m - 1, d, hh - off, mm);
    const p = cairoParts(ts);
    if (Number(p.day) === d && Number(p.hour) === hh && Number(p.minute) === mm) return ts;
  }
  return 0;
}

function fmtCairo(ts) {
  return new Date(ts).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo', dateStyle: 'short', timeStyle: 'short' });
}

/* ---------- عدّاد Gemini المحلي ---------- */
async function bumpGeminiUsage(env, usage) {
  try {
    const day = cairoToday();
    const cur = (await env.MONO_KV.get(USE_KEY(day), 'json')) || { req: 0, tok: 0 };
    cur.req = (Number(cur.req) || 0) + 1;
    cur.tok = (Number(cur.tok) || 0) + (Number(usage && usage.totalTokenCount) || 0);
    await env.MONO_KV.put(USE_KEY(day), JSON.stringify(cur));
  } catch (e) { /* العدّاد مش حرج */ }
}

async function geminiUsageToday(env) {
  try {
    const cur = (await env.MONO_KV.get(USE_KEY(cairoToday()), 'json')) || { req: 0, tok: 0 };
    return { req: Number(cur.req) || 0, tok: Number(cur.tok) || 0 };
  } catch (e) { return { req: 0, tok: 0 }; }
}

/* ---------- حدود التطبيقات ---------- */
function num(n) { return Number(n || 0).toLocaleString('en-US'); }

async function elevenUsage(env) {
  const key = envStr(env, 'ELEVEN_API_KEY');
  if (!key) return null;
  const r = await fetch('https://api.elevenlabs.io/v1/user/subscription', { headers: { 'xi-api-key': key } });
  if (!r.ok) throw new Error('ElevenLabs رجّع ' + r.status);
  const d = await r.json();
  return {
    used: Number(d.character_count) || 0,
    limit: Number(d.character_limit) || 0,
    reset: Number(d.next_character_count_reset_unix) || 0,
    tier: String(d.tier || '')
  };
}

function rlFrom(res) {
  const out = {};
  try {
    res.headers.forEach((v, k) => {
      const lk = k.toLowerCase();
      if (lk.indexOf('ratelimit') > -1) out[lk.replace(/^[a-z]+-ratelimit-/, '')] = v;
    });
  } catch (e) { /* headers مش متاحة */ }
  return out;
}

async function pixabayLimit(env) {
  const key = envStr(env, 'PIXABAY_KEY');
  if (!key) return null;
  const u = 'https://pixabay.com/api/?key=' + encodeURIComponent(key) + '&q=mono&per_page=3&safesearch=true';
  const r = await fetch(u);
  if (!r.ok) throw new Error('Pixabay رجّع ' + r.status);
  const h = rlFrom(r);
  await r.text().catch(() => '');
  return { limit: h.limit || '', remaining: h.remaining || '', reset: h.reset || '' };
}

async function bufferLimit(env) {
  const accs = bufferConfigured(env);
  if (!accs.length) return null;
  const key = String(env[accs[0].env] || '');
  const r = await fetch(BUFFER_API, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: 'query { account { id } }' })
  });
  const h = rlFrom(r);
  await r.text().catch(() => '');
  return { limit: h.limit || '', remaining: h.remaining || '', reset: h.reset || '', account: accs[0].label };
}

/* ---------- /apps ---------- */
const APP_LIST = [
  { key: 'trello', label: 'Trello', emoji: '📋', what: 'بوردات وقوايم وكروت: قراءة، إضافة كارت، ونقل كارت.' },
  { key: 'notion', label: 'Notion', emoji: '📝', what: 'بحث في الصفحات والداتابيز، وقراءة محتوى أي صفحة.' },
  { key: 'ticktick', label: 'TickTick', emoji: '✅', what: 'مشاريع TickTick، مهامها، وإضافة مهمة بموعد.' },
  { key: 'calendar', label: 'Google Calendar', emoji: '📅', what: 'مواعيد النهاردة والجاي، وإضافة موعد.' },
  { key: 'drive', label: 'Google Drive', emoji: '📂', what: 'بحث وعرض ملفاتك، قراءة ملف، تنزيله في تيليجرام، ورفع ملف جديد — من غير مسح أو تعديل.' },
  { key: 'gmail', label: 'Gmail', emoji: '✉️', what: 'ملخص الجديد، بحث، قراءة إيميل ومرفقاته، ورد كمسودة (مش إرسال).' },
  { key: 'pixabay', label: 'Pixabay', emoji: '🔍', what: 'بحث صور وفيديو مجاني مع اسم المصوّر.' },
  { key: 'buffer', label: 'Buffer', emoji: '🔁', what: 'قنوات Buffer والبوستات المجدولة (قراءة بس).' },
  { key: 'eleven', label: 'ElevenLabs', emoji: '🎙', what: 'التعليق الصوتي، والرصيد المتبقي من الاشتراك.' },
  { key: 'zernio', label: 'Zernio', emoji: '🌐', what: 'حسابات Zernio والنشر عليها.' },
  { key: 'gemini', label: 'Gemini', emoji: '✨', what: 'الموديل اللي بيرد عليك في البوت وفي التطبيق.' },
  { key: 'github', label: 'GitHub', emoji: '🐙', what: 'قراءة ريبو MONO: ملفات وآخر كوميتات.' }
];

/* حالة كل تطبيق من نفس المصدر اللي الأدوات نفسها بتقرا منه:
   الأسرار من env، وتوكنات OAuth (TickTick + جوجل) من KV. مفيش تخمين. */
async function appStatus(env) {
  const st = {
    trello: !!(envStr(env, 'TRELLO_KEY') && envStr(env, 'TRELLO_TOKEN')),
    notion: !!envStr(env, 'NOTION_TOKEN'),
    pixabay: !!envStr(env, 'PIXABAY_KEY'),
    buffer: bufferConfigured(env).length > 0,
    eleven: !!envStr(env, 'ELEVEN_API_KEY'),
    zernio: !!envStr(env, 'ZERNIO_KEY'),
    gemini: !!envStr(env, 'GEMINI_API_KEY'),
    github: !!envStr(env, 'GITHUB_TOKEN'),
    ticktick: false,
    calendar: false,
    gmail: false,
    drive: false
  };
  try {
    const t = await env.MONO_KV.get(TT_OAUTH_KEY, 'json');
    st.ticktick = !!(t && t.access_token);
  } catch (e) { /* KV مش متاح */ }
  try {
    const gs = await googleStatus(env);
    st.calendar = gs.linked && gs.calendar;
    st.gmail = gs.linked && gs.gmail;
    st.drive = gs.linked && gs.drive;
  } catch (e) { /* KV مش متاح */ }
  return st;
}

async function appsKeyboard(env) {
  const rows = [];
  const st = await appStatus(env);
  const on = APP_LIST.filter((a) => st[a.key]);
  for (let i = 0; i < on.length; i += 2) {
    rows.push(on.slice(i, i + 2).map((a) => ({ text: a.emoji + ' ' + a.label, callback_data: 'app:' + a.key })));
  }
  rows.push([{ text: '📊 الرصيد', callback_data: 'bal:show' }]);
  return { inline_keyboard: rows };
}

async function appsText(env) {
  const st = await appStatus(env);
  const on = APP_LIST.filter((a) => st[a.key]);
  const off = APP_LIST.filter((a) => !st[a.key]);
  const lines = ['🧩 التطبيقات المربوطة (' + on.length + '):'];
  on.forEach((a) => lines.push(a.emoji + ' ' + a.label + ' — ' + a.what));
  if (off.length) lines.push('\nمش مربوط: ' + off.map((a) => a.label).join(' · '));
  lines.push('\nدوس على أي تطبيق تحت تشوف حالته.');
  return lines.join('\n');
}

async function appDetail(env, key) {
  const a = APP_LIST.find((x) => x.key === key);
  if (!a) return 'التطبيق ده مش معروف.';
  const st = await appStatus(env);
  if (!st[a.key]) {
    const why = a.key === 'ticktick' ? 'مفيش توكن TickTick محفوظ (محتاج ربط OAuth من /ticktick/start)'
      : a.key === 'calendar' ? 'مفيش ربط جوجل محفوظ (محتاج /auth)'
      : a.key === 'gmail' ? 'محتاج توافق جوجل على صلاحية جيميل (اكتب /auth ووافق)'
      : a.key === 'drive' ? 'محتاج توافق جوجل على صلاحية درايف للقراءة والرفع (اكتب /auth ووافق)'
      : 'مفيش مفتاح متظبط على السيرفر';
    return a.emoji + ' ' + a.label + '\nمش متظبط دلوقتي: ' + why + '.';
  }
  const lines = [a.emoji + ' ' + a.label, a.what, '', 'الحالة: متظبط ✅'];
  try {
    if (a.key === 'eleven') {
      const u = await elevenUsage(env);
      if (u && u.limit) lines.push('الرصيد: ' + num(u.used) + ' / ' + num(u.limit) + ' حرف' + (u.reset ? ' · هيتجدد ' + fmtCairo(u.reset * 1000).split(',')[0] : ''));
    } else if (a.key === 'pixabay') {
      const p = await pixabayLimit(env);
      if (p && p.remaining) lines.push('الحد: فاضل ' + p.remaining + (p.limit ? ' من ' + p.limit : ''));
    } else if (a.key === 'buffer') {
      const b = await bufferLimit(env);
      if (b && b.remaining) lines.push('الحد: فاضل ' + b.remaining + (b.limit ? ' من ' + b.limit : '') + ' (' + b.account + ')');
    } else if (a.key === 'gemini') {
      const g = await geminiUsageToday(env);
      lines.push('استهلاك النهاردة (تقدير محلي): ' + g.req + ' طلب · ~' + num(g.tok) + ' توكن');
    } else if (a.key === 'trello') {
      const b = await toolTrelloBoards(env);
      lines.push('البوردات: ' + (Array.isArray(b) ? b.length : 0));
    } else if (a.key === 'ticktick') {
      const p = await toolTickProjects(env);
      lines.push('المشاريع: ' + ((p && p.count) || 0));
    } else if (a.key === 'zernio') {
      const z = await toolZernioAccounts(env);
      lines.push('الحسابات: ' + ((z && z.count) || 0) + (z && z.accounts && z.accounts.length ? ' (' + z.accounts.map((x) => x.name || x.platform).join(' · ') + ')' : ''));
    } else if (a.key === 'drive') {
      lines.push('الصلاحيات: عرض وقراءة وتنزيل + رفع ملف جديد بس.');
      lines.push('مفيش مسح ولا تعديل لملف موجود ولا تغيير صلاحيات.');
    } else if (a.key === 'gmail') {
      const u = await gmailList(env, 'is:unread in:inbox', 1);
      lines.push('غير المقروء في الإنبوكس: ~' + num(u.estimatedTotal));
    }
  } catch (e) {
    lines.push('مقدرتش أسأل التطبيق دلوقتي: ' + String((e && e.message) || e).slice(0, 120));
  }
  lines.push('\nمفيش حد استهلاك معلن من التطبيق نفسه؟ هقولك صريح مش هخترع رقم.');
  return lines.join('\n');
}

/* ---------- /balance ---------- */
async function balanceText(env) {
  const lines = ['📊 الرصيد والاستهلاك', 'آخر تحديث ' + new Date().toLocaleTimeString('ar-EG', { timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit' }), ''];
  try {
    const u = await elevenUsage(env);
    if (u && u.limit) {
      const pct = Math.round((u.used / u.limit) * 100);
      lines.push('🎙 ElevenLabs');
      lines.push(num(u.used) + ' / ' + num(u.limit) + ' حرف (' + pct + '%)');
      if (u.reset) lines.push('هيتجدد ' + fmtCairo(u.reset * 1000).split(',')[0] + (u.tier ? ' · ' + u.tier : ''));
      lines.push('');
    } else {
      lines.push('🎙 ElevenLabs: مش مربوط أو مفيش اشتراك.', '');
    }
  } catch (e) {
    lines.push('🎙 ElevenLabs: مقدرتش أقرا الرصيد (' + String((e && e.message) || e).slice(0, 60) + ')', '');
  }
  const g = await geminiUsageToday(env);
  lines.push('✨ Gemini');
  lines.push(g.req + ' طلب النهاردة · ~' + num(g.tok) + ' توكن');
  lines.push('(تقدير محلي بحسبه البوت — مفيش API رسمي للاستهلاك)', '');
  try {
    const p = await pixabayLimit(env);
    if (p && p.remaining) lines.push('🔍 Pixabay: فاضل ' + p.remaining + (p.limit ? ' من ' + p.limit : '') + ' في الدقيقة');
  } catch (e) { lines.push('🔍 Pixabay: مقدرتش أقرا الحد دلوقتي'); }
  try {
    const b = await bufferLimit(env);
    if (b && b.remaining) lines.push('🔁 Buffer: فاضل ' + b.remaining + (b.limit ? ' من ' + b.limit : ''));
  } catch (e) { lines.push('🔁 Buffer: مقدرش أقرا الحد دلوقتي'); }
  lines.push('📋 Trello / Notion / TickTick: مفيش حد معلن من التطبيق نفسه.');
  return lines.join('\n');
}

/* ---------- /find ---------- */
function snippet(text, q, n) {
  const s = String(text || '').replace(/\s+/g, ' ');
  const i = s.toLowerCase().indexOf(String(q).toLowerCase());
  const from = i > 20 ? i - 20 : 0;
  return (from ? '…' : '') + s.slice(from, from + (n || 90)) + (s.length > from + (n || 90) ? '…' : '');
}

async function findAcross(env, chatId, q) {
  const query = String(q || '').trim();
  if (query.length < 2) return 'اكتب كلمة للبحث (حرفين على الأقل).';
  const cur = await currentProject(env, chatId);
  if (!cur.ok) return 'مش شايف بيانات التطبيق دلوقتي، فمش قادر أبحث.';
  const obj = cur.obj || {};
  const projects = projectList(obj);
  const pname = (pid) => { const p = projects.find((x) => x.id === pid); return p ? p.name : ''; };
  const ql = query.toLowerCase();
  const hits = [];

  // محادثات الوكلاء
  const chats = (obj.chats && typeof obj.chats === 'object') ? obj.chats : {};
  Object.keys(chats).forEach((k) => {
    const parts = String(k).split(':');
    const pid = parts.length > 1 ? parts[0] : '';
    const aid = parts.length > 1 ? parts[1] : parts[0];
    const ag = agentList(obj).find((a) => a.id === aid);
    (chats[k] || []).forEach((m) => {
      const t = String((m && m.text) || '');
      if (t && t.toLowerCase().indexOf(ql) > -1) hits.push({ at: Number(m.t) || 0, where: pname(pid) + (ag ? ' · ' + ag.name : ''), text: snippet(t, query) });
    });
  });

  // المهام
  taskList(obj).forEach((t) => {
    const blob = t.name + ' ' + (t.status || '');
    if (blob.toLowerCase().indexOf(ql) > -1) hits.push({ at: 0, where: pname(t.pid) + ' · مهمة', text: t.name + (t.status ? ' [' + t.status + ']' : '') });
  });
  // السجل
  ((obj.log) || []).forEach((l) => {
    const blob = String(l.action || '') + ' ' + String(l.detail || '');
    if (blob.toLowerCase().indexOf(ql) > -1) hits.push({ at: Number(l.t) || 0, where: pname(l.pid) + ' · سجل', text: snippet(blob, query) });
  });
  // الملاحظات المحفوظة
  const saved = await loadSaved(env, chatId);
  saved.forEach((n) => { if (String(n.text || '').toLowerCase().indexOf(ql) > -1) hits.push({ at: Number(n.at) || 0, where: (n.project || 'ملاحظة'), text: snippet(n.text, query) }); });

  if (!hits.length) return 'مفيش نتايج لـ«' + query + '» في محادثات الوكلاء ولا المهام ولا السجل ولا الملاحظات.';
  hits.sort((a, b) => b.at - a.at);
  const top = hits.slice(0, 5);
  const lines = ['🔎 أقرب ' + top.length + ' نتيجة لـ«' + query + '»:'];
  top.forEach((h, i) => {
    lines.push('');
    lines.push((i + 1) + ') ' + (h.where || '') + (h.at ? ' · ' + fmtCairo(h.at) : ''));
    lines.push('   ' + h.text);
  });
  if (hits.length > top.length) lines.push('\n(فيه ' + (hits.length - top.length) + ' نتيجة كمان — ضيّق البحث شوية.)');
  return lines.join('\n');
}

/* ---------- /save ---------- */
async function loadSaved(env, chatId) {
  try {
    const list = await env.MONO_KV.get(SAVED_KEY(chatId), 'json');
    return Array.isArray(list) ? list : [];
  } catch (e) { return []; }
}

async function saveIdea(env, chatId, text) {
  const t = String(text || '').trim();
  if (!t) return { ok: false, why: 'مفيش نص أحفظه. اكتب: /save الفكرة' };
  const cur = await currentProject(env, chatId);
  const list = await loadSaved(env, chatId);
  const item = { text: t.slice(0, 2000), at: Date.now(), pid: cur.project ? cur.project.id : '', project: cur.project ? cur.project.name : '' };
  list.push(item);
  try { await env.MONO_KV.put(SAVED_KEY(chatId), JSON.stringify(list.slice(-300))); } catch (e) { return { ok: false, why: 'مقدرتش أحفظ دلوقتي (KV).' }; }
  await saveBotNotesToDrive(env, chatId).catch(() => {});
  return { ok: true, item, count: list.length };
}

/* ---------- /remind ---------- */
function parseWhen(s) {
  const t = String(s || '').trim().toLowerCase();
  let m = t.match(/^(\d{1,3})\s*(m|min|mins|minute|minutes|د|دق|دقيقه|دقيقة|دقايق)$/);
  if (m) return Date.now() + Number(m[1]) * 60000;
  m = t.match(/^(\d{1,2})\s*(h|hr|hrs|hour|hours|س|ساعه|ساعة|ساعات)$/);
  if (m) return Date.now() + Number(m[1]) * 3600000;
  m = t.match(/^(\d{1,2}):(\d{2})$/);
  if (m) {
    const p = cairoParts();
    const hh = Number(m[1]), mm = Number(m[2]);
    let ts = cairoWallToUtc(Number(p.year), Number(p.month), Number(p.day), hh, mm);
    if (!ts || ts < Date.now() - 60000) {
      const tomorrow = new Date(Date.now() + 86400000);
      const p2 = cairoParts(tomorrow.getTime());
      ts = cairoWallToUtc(Number(p2.year), Number(p2.month), Number(p2.day), hh, mm);
    }
    return ts || 0;
  }
  return 0;
}

async function addReminder(env, chatId, when, text) {
  const at = parseWhen(when);
  const body = String(text || '').trim();
  if (!at) return { ok: false, why: 'مش فاهم الوقت. اكتب مثلاً: /remind 30m اشرب مية · أو /remind 19:30 مكالمة' };
  if (!body) return { ok: false, why: 'محتاج نص التذكير. مثال: /remind 30m اشرب مية' };
  let list = [];
  try { list = (await env.MONO_KV.get(REM_KEY(chatId), 'json')) || []; } catch (e) { list = []; }
  if (!Array.isArray(list)) list = [];
  const item = { id: 'r' + Date.now().toString(36), at, text: body.slice(0, 300) };
  list.push(item);
  try { await env.MONO_KV.put(REM_KEY(chatId), JSON.stringify(list.slice(-50))); } catch (e) { return { ok: false, why: 'مقدرتش أحفظ التذكير.' }; }
  return { ok: true, item };
}

async function deliverReminders(env, chatId) {
  let list = [];
  try { list = (await env.MONO_KV.get(REM_KEY(chatId), 'json')) || []; } catch (e) { return 0; }
  if (!Array.isArray(list) || !list.length) return 0;
  const now = Date.now();
  const due = list.filter((r) => Number(r.at) <= now);
  const keep = list.filter((r) => Number(r.at) > now);
  for (const r of due) {
    await tg(env, 'sendMessage', { chat_id: chatId, text: '⏰ تذكير: ' + r.text }).catch(() => {});
  }
  if (due.length) {
    try { await env.MONO_KV.put(REM_KEY(chatId), JSON.stringify(keep)); } catch (e) {}
  }
  return due.length;
}

/* ---------- الملخص الأسبوعي ---------- */
async function weeklySummary(env, chatId) {
  const cur = await currentProject(env, chatId);
  if (!cur.ok) return 'مش شايف بيانات التطبيق دلوقتي، فمش قادر أعمل ملخص.';
  const obj = cur.obj || {};
  const projects = projectList(obj);
  const tasks = taskList(obj);
  const weekAgo = Date.now() - 7 * 86400000;
  const done = tasks.filter((t) => /done|اكتمل|complete/i.test(t.status || ''));
  const stuck = tasks.filter((t) => /running|progress|قيد/i.test(t.status || ''));
  const waiting = tasks.filter((t) => /approval|موافق/i.test(t.status || ''));
  const proposed = tasks.filter((t) => /proposed|مقترح/i.test(t.status || ''));
  const log = (obj.log || []).filter((l) => Number(l.t) >= weekAgo);
  const pname = (pid) => { const p = projects.find((x) => x.id === pid); return p ? p.name : ''; };
  const lines = ['🗓 ملخص آخر ٧ أيام'];
  lines.push('المشاريع: ' + projects.length + ' · المهام: ' + tasks.length);
  if (done.length) {
    lines.push('', '✅ اتعمل (' + done.length + '):');
    done.slice(0, 6).forEach((t) => lines.push('• ' + t.name + (t.pid ? ' — ' + pname(t.pid) : '')));
  }
  if (stuck.length || proposed.length) {
    lines.push('', '⏳ واقف (' + (stuck.length + proposed.length) + '):');
    stuck.concat(proposed).slice(0, 6).forEach((t) => lines.push('• ' + t.name + (t.status ? ' [' + t.status + ']' : '') + (t.pid ? ' — ' + pname(t.pid) : '')));
  }
  if (waiting.length) {
    lines.push('', '👉 مستني مروان (' + waiting.length + '):');
    waiting.slice(0, 6).forEach((t) => lines.push('• ' + t.name + (t.pid ? ' — ' + pname(t.pid) : '')));
  }
  if (log.length) {
    lines.push('', '📋 آخر حركة (' + log.length + ' سطر في السجل):');
    log.slice(0, 5).forEach((l) => lines.push('• ' + String(l.action || '') + (l.detail ? ': ' + String(l.detail).slice(0, 70) : '')));
  }
  if (!tasks.length) lines.push('', 'مفيش مهام في التطبيق لسه.');
  return lines.join('\n');
}

async function maybeWeekly(env, chatId) {
  const cfg = (await env.MONO_KV.get(WEEKLY_KEY(chatId), 'json').catch(() => null)) || { day: 0, hour: 19, last: '' };
  const p = cairoParts();
  const today = cairoToday();
  const day = Number(cfg.day == null ? 0 : cfg.day);
  const hour = Number(cfg.hour == null ? 19 : cfg.hour);
  if (CAIRO_DAY[p.weekday] !== day) return false;
  if (Number(p.hour) !== hour) return false;
  if (cfg.last === today) return false;
  const body = await weeklySummary(env, chatId);
  for (const part of chunk(body, TG_MAX)) {
    await tg(env, 'sendMessage', { chat_id: chatId, text: part, disable_web_page_preview: true }).catch(() => {});
  }
  try { await env.MONO_KV.put(WEEKLY_KEY(chatId), JSON.stringify(Object.assign({}, cfg, { last: today }))); } catch (e) {}
  return true;
}

/* بيتنادى من الـcron كل ٥ دقايق */
async function scheduledHandler(env) {
  const chatId = envStr(env, 'ALLOWED_CHAT_ID');
  if (!chatId) return;
  await deliverReminders(env, chatId).catch(() => {});
  await maybeWeekly(env, chatId).catch(() => {});
}

/* ---------- الرد على رسالة ---------- */
async function replyTo(env, chatId, userText, media) {
  const mem = await loadMemory(env, chatId);
  const appMem = await getAppMemory(env, chatId);  // {ok, text, project} - بيانات المشروع الحالي بس
  /* v235: المحادثة بقت لكل مشروع لوحدها — مفيش رسالة من مشروع بتعدّي لمشروع تاني */
  const pid = (appMem && appMem.project && appMem.project.id) || '';
  await scopeMigrate(env, chatId, pid);
  const key = CHAT_KEY(chatId, pid);
  let history = [];
  try { history = (await env.MONO_KV.get(key, 'json')) || []; } catch (e) { history = []; }
  if (!Array.isArray(history)) history = [];

  const agent = await loadAgent(env, chatId);      // وكيل مختار بـ/agent أو null

  // فيه أكتر من مشروع ومفيش واحد متحدد: نسأل مرة واحدة بس (بعد كده بنكمل من غير بيانات مشروع)
  if (appMem.ok && appMem.needPick) await askProjectOnce(env, chatId, appMem.list);

  // الميديا: صور/فيديو/فويس من تيليجرام + لينكات يوتيوب (بتتبعت للموديل مع الرسالة دي بس)
  let mediaParts = [];
  let uploads = [];
  if (media) {
    const placeholder = media.kind === 'photo' ? '[صورة]' : media.kind === 'audio' ? '[رسالة صوتية]' : '[فيديو]';
    if (!userText) userText = placeholder;
    try {
      const got = await mediaPart(env, media);
      mediaParts.push(got.part);
      uploads = got.uploads || [];
    } catch (e) {
      const why = (e && e.message) || 'خطأ غير معروف';
      console.error('[media]', media.kind, media.size, String(why).slice(0, 200));
      await tg(env, 'sendMessage', { chat_id: chatId, text: why }).catch(() => {});
      if (!userText || userText === placeholder) return;   // مفيش نص نتكلم عليه
      const kindAr = media.kind === 'photo' ? 'صورة' : media.kind === 'audio' ? 'صوت' : 'فيديو';
      userText += '\n\n[ملاحظة: مرفق ' + kindAr + ' اتبعت بس مقدرتش أقراه: ' + why + ']';
    }
  }
  for (const y of youtubeUrls(userText)) mediaParts.push({ fileData: { fileUri: y } });

  history.push({ role: 'user', text: String(userText || '').slice(0, HISTORY_MSG_MAX) });
  history = await trimHistory(env, chatId, history, pid);

  /* «الفلتر دي / لستة اليوم» بعد معاينة مطابقة: مفيش داعي للموديل يشرح — بنأكد المعاينة على طول */
  try {
    const sc = await ttFilterShortcut(env, chatId, userText);
    if (sc.handled) {
      await tg(env, 'sendMessage', { chat_id: chatId, text: sc.body }).catch(() => {});
      const sent = await tg(env, 'sendMessage', { chat_id: chatId, text: sc.preview, reply_markup: ttPreviewKb() }).catch(() => null);
      await ttPendSet(env, chatId, { items: sc.items, at: Date.now(), sent: true, text: sc.preview, msgId: (sent && sent.result && sent.result.message_id) || null });
      history.push({ role: 'user', text: String(userText || '').slice(0, HISTORY_MSG_MAX) });
      history.push({ role: 'model', text: sc.body });
      await kvPut(env, key, JSON.stringify(await trimHistory(env, chatId, history, pid)));
      return;
    }
  } catch (e) {}

  tg(env, 'sendChatAction', { chat_id: chatId, action: 'typing' }).catch(() => {});

  let answer;
  let failed = false;
  try {
    answer = await geminiReply(env, history, mem, appMem, agent, chatId, mediaParts, pid);
  } catch (e) {
    answer = friendlyError(e);
    failed = true;                 // رسالة الخطأ بتتبعت لمروان بس، مش بتتحفظ في الذاكرة
  }
  if (failed && mediaParts && mediaParts.length) {
    const what = mediaParts.some(p => p && p.fileData) ? 'الفيديو' : 'المرفق';
    answer += '\n\n(مقدرتش أشوف ' + what + ' اللي في الرسالة دي — الرد اللي فوق مبني على الكلام المكتوب بس.)';
  }
  if (uploads.length) await geminiDeleteFiles(env, uploads).catch(() => {});

  // وسم المشاعر: بيتشال من الرد قبل ما يتبعت أو يتحفظ في الهيستوري.
  let mood = 'plain';
  const mm = answer.match(MOOD_TAG);
  if (mm) {
    mood = MOOD_MAP[String(mm[1]).toLowerCase()] || 'plain';
    answer = answer.replace(MOOD_TAG, '').replace(/\n{3,}/g, '\n\n').trim();
  }

  /* تنضيف الرد: لو المعاينة المعلّقة كلها في قايمة واحدة، ممنوع الرد يذكر قايمة تانية */
  if (!failed) {
    try { answer = await ttSanitizeAnswer(env, chatId, answer); } catch (e) {}
    if (!String(answer || '').trim()) answer = 'معلش، مردش عليك صح. قولّي تاني بالظبط عايز إيه وأنا أنفذ.';
    try {
      const pendNow = await ttPendGet(env, chatId);
      const hasPend = !!(pendNow && Array.isArray(pendNow.items) && pendNow.items.length);
      const internal = /(المعاينة[^.،\n]{0,25}(خلصت|راحت|ضاعت|انتهت|اتلغت)|الكاش|السياق|الجلسة|جلسة|السيشن)/i;
      if (internal.test(answer)) {
        if (!hasPend) answer = TT_NO_PEND_HINT;
        else answer = answer.replace(/[^.،\n]*(المعاينة[^.،\n]{0,25}(خلصت|راحت|ضاعت|انتهت|اتلغت)|الكاش|السياق|الجلسة|جلسة|السيشن)[^.،\n]*[.،]?/gi, '').replace(/\s{2,}/g, ' ').trim() || 'المعاينة جاهزة — دوس ✅ عشان أنفّذ.';
      }
    } catch (e) {}
    try {
      const lastCv = await env.MONO_KV.get('canva:last:' + String(chatId), 'json');
      if (lastCv && lastCv.edit_url && (Date.now() - Number(lastCv.at || 0)) < 10 * 60 * 1000) {
        const hasAny = /canva\.com\/design\//i.test(answer);
        if (hasAny && answer.indexOf(lastCv.edit_url) === -1) {
          answer = answer.replace(/https?:\/\/[^\s)]*canva\.com\/design\/[^\s)]*/gi, lastCv.edit_url);
        }
        if (answer.indexOf(lastCv.edit_url) === -1 && !/canva\.com\/design\//i.test(answer)) {
          answer += '\nلينك التعديل: ' + lastCv.edit_url;
        }
      }
    } catch (e) {}
    history.push({ role: 'model', text: String(answer).slice(0, HISTORY_MSG_MAX) });
    history = await trimHistory(env, chatId, history, pid);
  }
  await kvPut(env, key, JSON.stringify(history));   // كتابة رقم ١

  for (const part of chunk(answer, TG_MAX)) {
    try {
      await tg(env, 'sendMessage', { chat_id: chatId, text: part, disable_web_page_preview: true });
    } catch (e) {
      // لو تيليجرام رفض جزء، نبعت نسخة من غير أي تنسيق
      await tg(env, 'sendMessage', { chat_id: chatId, text: part.replace(/[*_`\[\]]/g, '') }).catch(() => {});
    }
  }

  /* أي كتابة في TickTick اتلمّت في الدورة دي بتتعرض هنا كمعاينة بأزرار */
  if (!failed) { try { await ttSendPending(env, chatId); } catch (e) {} }

  // ستيكر التعبير (لو مش مقفول بالـ/stickers off).
  if (!failed) {
    try {
      const off = (await env.MONO_KV.get(STICKER_KEY(chatId))) === 'off';
      if (!off) await sendMoodSticker(env, chatId, mood);
    } catch (e) { /* الستيكر مش حرج */ }
  }

  // الرد الصوتي (لو مروان شغّله بـ/voice on). أي فشل هنا مابيأثرش على الرد النصي.
  if (!failed) {
    try {
      const voiceOn = (await env.MONO_KV.get(VOICE_KEY(chatId))) === 'on';
      if (voiceOn) await sendVoiceReply(env, chatId, answer, mem, agent, appMem);
    } catch (e) { /* الصوت مش حرج */ }
  }

  // بعد ما الرد وصل: تحديث الذاكرة الطويلة (كتابة رقم ٢). أي فشل هنا مابيكسرش الرد.
  /* الاستخراج الأوتوماتيك للذاكرة اتوقف: كان بيستنتج. التسجيل بقى بكلام مروان نفسه عبر memory_add. */
  if (false) {
    try {
      const changed = await updateMemory(env, chatId, userText, answer, mem);
      // ملاحظات البوت بتتحفظ في ملفه هو في درايف (مش ملف التطبيق)، وبنكتب بس لو الذاكرة اتغيرت
      if (changed) await saveBotNotesToDrive(env, chatId).catch(() => {});
    } catch (e) { /* الذاكرة مش حرجة */ }
  }
}

/* ---------- الذاكرة الطويلة ---------- */
async function loadMemory(env, chatId) {
  let mem = null;
  try { mem = await env.MONO_KV.get(MEM_KEY(chatId), 'json'); } catch (e) { mem = null; }
  return normalizeMemory(mem);
}

/* تنظيف وضبط حدود الذاكرة: شيل المكرر، اقصّ النصوص، احترم سقف العدد والحجم */
function normalizeMemory(mem) {
  const rawNotes = mem && Array.isArray(mem.notes) ? mem.notes : [];
  const seen = new Set();
  let notes = [];
  for (const n of rawNotes) {
    const t = String(n == null ? '' : n).trim();
    if (!t) continue;
    const sig = t.toLowerCase().replace(/\s+/g, ' ');
    if (seen.has(sig)) continue;
    seen.add(sig);
    notes.push(t.slice(0, MEM_NOTE_CHARS));
  }
  let summary = String((mem && mem.summary) || '').trim().slice(-MEM_SUMMARY_CHARS);

  if (notes.length > MEM_MAX_NOTES) {
    const overflow = notes.slice(0, notes.length - MEM_KEEP_NOTES);
    notes = notes.slice(-MEM_KEEP_NOTES);
    summary = ((summary ? summary + ' | ' : '') + overflow.join(' | ')).slice(-MEM_SUMMARY_CHARS);
  }

  let out = { notes, summary };
  while (JSON.stringify(out).length > MEM_MAX_BYTES && notes.length > 3) {
    notes = notes.slice(1);
    out = { notes, summary };
  }
  while (JSON.stringify(out).length > MEM_MAX_BYTES && summary.length > 100) {
    summary = summary.slice(-600);
    out = { notes, summary };
  }
  return out;
}

function memoryText(mem) {
  const notes = (mem && mem.notes) || [];
  const summary = (mem && mem.summary) || '';
  if (!notes.length && !summary) return 'لسه مفيش حاجة محفوظة عنك. اتكلم معايا وأنا هفتكر.';
  let s = 'اللي فاكره عنك:\n';
  if (summary) s += '\nخلاصة: ' + summary + '\n';
  if (notes.length) s += '\n' + notes.map((n, i) => (i + 1) + '. ' + n).join('\n');
  s += '\n\nعايز أمسحهم؟ ابعت /forget';
  return s;
}

function memoryBlock(mem) {
  const notes = (mem && mem.notes) || [];
  const summary = (mem && mem.summary) || '';
  if (!notes.length && !summary) return '';
  let s = 'حاجات فاكرها عن مروان من كلامه قبل كده (استخدمها في الرد من غير ما تقول إنك بتقراها من ذاكرة):';
  if (summary) s += '\n- خلاصة: ' + summary;
  if (notes.length) s += '\n' + notes.map((n) => '- ' + n).join('\n');
  return s;
}

async function updateMemory(env, chatId, userText, answer, mem) {
  if (!env.GEMINI_API_KEY) return false;
  const model = String(env.GEMINI_MODEL || DEFAULT_MODEL).trim();
  const payload = {
    systemInstruction: { parts: [{ text: MEM_EXTRACTOR }] },
    contents: [{
      role: 'user',
      parts: [{
        text: 'الذاكرة الحالية:\n' + JSON.stringify({ summary: mem.summary || '', notes: mem.notes || [] }) +
          '\n\nآخر رسالة من مروان:\n' + String(userText).slice(0, 2000) +
          '\n\nرد البوت:\n' + String(answer).slice(0, 2000)
      }]
    }],
    generationConfig: {
      temperature: 0.2,
      maxOutputTokens: 1200,
      responseMimeType: 'application/json'
    }
  };

  const got = await geminiPost(env, payload, modelList(env, false));
  if (!got.ok) return false;
  const data = got.data;
  const cand = data && data.candidates && data.candidates[0];
  const raw = cand && cand.content && Array.isArray(cand.content.parts)
    ? cand.content.parts.map((p) => p.text || '').join('')
    : '';
  const parsed = parseJsonObject(raw);
  if (!parsed) return false;                       // JSON بايظ: منكملش من غيره

  const next = normalizeMemory({
    notes: Array.isArray(parsed.notes) ? parsed.notes : (mem.notes || []),
    summary: typeof parsed.summary === 'string' ? parsed.summary : (mem.summary || '')
  });

  if (JSON.stringify(next) === JSON.stringify(mem)) return false;   // مفيش تغيير: منكتبش عشان نوفّر الكتابات
  const ok = await kvPut(env, MEM_KEY(chatId), JSON.stringify(next));
  return ok ? next : false;                                        // بيرجع الذاكرة الجديدة لو اتكتبت
}

/* JSON من الموديل: بنشيل أي ``` أو كلام حواليه قبل ما نحلله */
function parseJsonObject(raw) {
  let s = String(raw == null ? '' : raw).trim();
  if (!s) return null;
  s = s.replace(/^```(?:json)?/i, '').replace(/```$/,'').trim();
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) return null;
  const body = s.slice(start, end + 1);
  try {
    const obj = JSON.parse(body);
    return obj && typeof obj === 'object' && !Array.isArray(obj) ? obj : null;
  } catch (e) {
    return null;
  }
}

/* KV: كتابة واحدة لكل رسالة. الخطة المجانية بتسمح بكتابة واحدة كل ثانية لنفس المفتاح،
   فلو حصل تصادم بنستنى شوية ونجرب مرة كمان. */
async function kvPut(env, key, value) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try { await env.MONO_KV.put(key, value); return true; }
    catch (e) { if (attempt === 1) return false; await new Promise((r) => setTimeout(r, 900)); }
  }
  return false;
}

/* ---------- ربط جوجل درايف ---------- */
function randomId(n) {
  const a = new Uint8Array(n);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => ('0' + b.toString(16)).slice(-2)).join('');
}

async function startAuth(url, env) {
  // مفيش key مطلوب: الموافقة نفسها محصورة على test users (حساب مروان)،
  // والـstate هو اللي بيحمي الـcallback. أي حد يفتح /auth مش هياخد حاجة.
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
    return text('مفيش OAuth client متظبط (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET).', 500);
  }
  const state = randomId(16);
  try { await env.MONO_KV.put(OAUTH_STATE_KEY, state, { expirationTtl: 900 }); } catch (e) {}
  const p = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: url.origin + '/auth/callback',
    response_type: 'code',
    scope: DRIVE_SCOPE,
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    state
  });
  return Response.redirect('https://accounts.google.com/o/oauth2/v2/auth?' + p.toString(), 302);
}

async function authCallback(url, env, ctx) {
  const code = url.searchParams.get('code') || '';
  const state = url.searchParams.get('state') || '';
  if (!code) return htmlPage('مفيش كود من جوجل. افتح /auth?key=... تاني.', 400);
  let saved = null;
  try { saved = await env.MONO_KV.get(OAUTH_STATE_KEY); } catch (e) { saved = null; }
  if (!saved || saved !== state) return htmlPage('حالة الربط مش مطابقة. افتح /auth?key=... من الأول.', 400);

  try {
    const body = new URLSearchParams({
      code,
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      redirect_uri: url.origin + '/auth/callback',
      grant_type: 'authorization_code'
    });
    const r = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString()
    });
    const d = await r.json().catch(() => null);
    if (!r.ok || !d || !d.refresh_token) {
      const msg = (d && (d.error_description || d.error)) || ('HTTP ' + r.status);
      return htmlPage('جوجل رفض الطلب: ' + msg + '\n\nلو مفيش refresh token، شيل صلاحية التطبيق من myaccount.google.com/permissions وجرب /auth تاني.', 400);
    }
    const rec = {
      refresh_token: d.refresh_token,
      access_token: d.access_token || '',
      scope: d.scope || '',
      expires_at: Date.now() + Math.max(60, (d.expires_in || 3600) - 60) * 1000
    };
    await env.MONO_KV.put(OAUTH_KEY, JSON.stringify(rec));
    try { await env.MONO_KV.delete(OAUTH_STATE_KEY); } catch (e) {}
    try { await env.MONO_KV.delete(DRIVE_CACHE_KEY); } catch (e) {}

    const chatId = String(env.ALLOWED_CHAT_ID || '').trim();
    if (chatId) {
      await tg(env, 'sendMessage', { chat_id: chatId, text: 'ربط جوجل تمام ✅\nمن دلوقتي بشوف درايف وجيميل (قراءة + مسودات) وكالندر.' }).catch(() => {});
    }
    return htmlPage('تم الربط ✅\n\nارجع لتيليجرام وابعت للبوت أي رسالة.', 200);
  } catch (e) {
    return htmlPage('حصل خطأ: ' + ((e && e.message) || e), 500);
  }
}

/* كاش 5 دقايق في الـKV عشان نوفّر حصة Google API */
/* بيانات التطبيق: الأول حالة التطبيق اللي التطبيق نفسه بيرفعها على KV (أحدث مصدر،
   ومحتاجة ربط جوجل خالص). لو مفيش، بنرجع لملف درايف زي الأول. */
async function getAppRaw(env) {
  try {
    const st = await env.MONO_KV.get(APP_STATE_KEY);
    if (st && String(st).length > 20) {
      try {
        const obj = JSON.parse(st);
        if (obj && Array.isArray(obj.projects) && obj.projects.length) {
          return { ok: true, raw: String(st).slice(0, 60000), source: 'kv' };
        }
      } catch (e) { /* الحالة بايظة: نكمل على درايف */ }
    }
  } catch (e) { /* KV مش حرج */ }
  try {
    const cached = await env.MONO_KV.get(DRIVE_CACHE_KEY, 'json');
    if (cached && cached.at && (Date.now() - cached.at) < DRIVE_CACHE_MS && typeof cached.raw === 'string') {
      return { ok: true, raw: cached.raw };
    }
  } catch (e) { /* الكاش مش حرج */ }

  try {
    const token = await googleAccessToken(env);
    if (!token) return { ok: false, raw: '' };
    const file = await driveFindFile(env, token, APP_FILE);
    if (!file) return { ok: false, raw: '' };
    const raw = (await driveReadFile(env, token, file.id)).slice(0, 50000);
    try { await env.MONO_KV.put(DRIVE_CACHE_KEY, JSON.stringify({ at: Date.now(), raw })); } catch (e) {}
    return { ok: true, raw, source: 'drive' };
  } catch (e) {
    return { ok: false, raw: '', error: String((e && e.message) || e) };
  }
}

async function getAppMemory(env, chatId) {
  const cur = await currentProject(env, chatId);
  if (!cur.ok) return { ok: false, text: '', project: null, list: [], needPick: false };
  const text = cur.project ? buildProjectBlock(cur.raw, cur.project.id) : '';
  return { ok: true, text, project: cur.project, list: cur.list, needPick: !cur.project && cur.list.length > 1 };
}

function parseApp(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  try {
    const o = JSON.parse(s);
    return o && typeof o === 'object' ? o : null;
  } catch (e) { return null; }
}

/* ---------- المشاريع ---------- */
/* قايمة المشاريع من JSON التطبيق: {id, name, brief} */
function projectList(obj) {
  if (!obj || typeof obj !== 'object') return [];
  let arr = Array.isArray(obj.projects) ? obj.projects : null;
  if (!arr) {
    const found = collectArrays(obj).filter((a) => /project/i.test(a.key) && a.arr.some((x) => x && typeof x === 'object'));
    arr = found.length ? found[0].arr : [];
  }
  return (arr || [])
    .filter((p) => p && typeof p === 'object' && (p.id || p.name))
    .map((p) => ({
      id: str(p.id) || str(p.name),
      name: str(p.name || p.title) || str(p.id),
      brief: str(p.brief || p.description || p.about || '')
    }))
    .filter((p) => p.id && p.name);
}

/* تنضيف حالة التطبيق اللي وصلت من المتصفح: شكل ثابت وحجم محدود.
   بناخد المشاريع + الوكلاء + المهام بس (شكل التطبيق المسطّح). */
/* دمج حالات الحسابات: اتحاد بالـid، والأحدث بيكسب في نفس الـid.
   «المشروع الحالي» بياخد صاحب أحدث تغيير حقيقي للمشروع (curAt) مش أحدث رفع —
   عشان حساب تاني يرفع وهو واقف على مشروع مختلف ما ينقّلش البوت. */
function mergeAppStates(states) {
  const list = (Array.isArray(states) ? states : []).filter((x) => x && Array.isArray(x.projects) && x.projects.length);
  if (!list.length) return null;
  list.sort((a, b) => Number(a.at || 0) - Number(b.at || 0));   // الأقدم الأول، فالأحدث يكتب فوقه
  const pm = new Map(), am = new Map(), tm = new Map();
  for (const st of list) {
    (st.projects || []).forEach((p) => { if (p && p.id) pm.set(String(p.id), p); });
    (st.agents || []).forEach((a) => {
      if (!a || !a.name) return;
      const k = a.id ? 'i:' + String(a.id) : 'n:' + String(a.pid || '') + '|' + String(a.name);
      am.set(k, a);
    });
    (st.tasks || []).forEach((t) => {
      if (!t || !t.name) return;
      const k = t.id ? 'i:' + String(t.id) : 'n:' + String(t.pid || '') + '|' + String(t.name);
      tm.set(k, t);
    });
  }
  const ids = new Set([...pm.keys()]);
  const projects = [...pm.values()].slice(0, 60);
  const agents = [...am.values()].filter((a) => !a.pid || ids.has(String(a.pid))).slice(0, 500);
  const tasks = [...tm.values()].filter((t) => !t.pid || ids.has(String(t.pid))).slice(0, 500);
  let cur = '';
  const withCur = list.filter((x) => x.cur && ids.has(String(x.cur)));
  if (withCur.length) {
    const switched = withCur.filter((x) => Number(x.curAt || 0) > 0).sort((a, b) => Number(b.curAt) - Number(a.curAt))[0];
    cur = switched ? String(switched.cur) : String(withCur[withCur.length - 1].cur);
  }
  const newest = list[list.length - 1];
  return {
    v: String((newest && newest.v) || ''),
    at: Math.max(...list.map((x) => Number(x.at || 0))),
    cur,
    projects,
    agents,
    tasks,
    accounts: list.map((x) => ({ email: String(x.email || ''), at: Number(x.at || 0), projects: (x.projects || []).length, agents: (x.agents || []).length })),
  };
}

/* ترحيل مرة واحدة (v242): أول رفع بعد النشر بينسخ الحالة القديمة (مفتاح واحد للكل)
   لمفتاح صاحبها اللي في appstate:last — من غير حذف ولا تعديل للمفتاح القديم. */
async function seedLegacyAppState(env, writerKey) {
  const probe = await env.MONO_KV.list({ prefix: APP_STATE_ACCT, limit: 1 });
  if (probe && probe.keys && probe.keys.length) return { seeded: false, why: 'already_split' };
  const old = await env.MONO_KV.get(APP_STATE_KEY);
  if (!old || String(old).length < 20) return { seeded: false, why: 'no_legacy' };
  let lastObj = null;
  try { const raw = await env.MONO_KV.get(APP_STATE_LAST); lastObj = raw ? JSON.parse(raw) : null; } catch (e) { lastObj = null; }
  const email = String((lastObj && lastObj.email) || '');
  const owner = email ? acctKey(email) : '';
  if (!owner) return { seeded: false, why: 'no_owner' };
  if (owner === writerKey) return { seeded: false, why: 'writer_is_owner' };
  let parsed = null;
  try { parsed = JSON.parse(old); } catch (e) { parsed = null; }
  if (!parsed || !Array.isArray(parsed.projects) || !parsed.projects.length) return { seeded: false, why: 'bad_legacy' };
  await env.MONO_KV.put(owner, JSON.stringify({
    v: String(parsed.v || ''), at: Number((lastObj && lastObj.at) || Date.now()), cur: String(parsed.cur || ''), curAt: 0,
    email, projects: parsed.projects, agents: parsed.agents || [], tasks: parsed.tasks || [],
  }));
  return { seeded: true, owner: email, projects: parsed.projects.length };
}

/* بيقرا كل مفاتيح الحسابات، بيدمجهم، وبيكتب العرض المدموج + الملخص */
async function rebuildAppState(env, extra) {
  /* extra = حالة الحساب اللي لسه رافع: KV list بياخد شوية عشان يشوف المفتاح الجديد،
     فبنحطه في الدمج على طول عشان الرفع الحالي يبان من أول مرة. */
  const names = [];
  let cursor = undefined;
  for (let i = 0; i < 3; i++) {
    const page = await env.MONO_KV.list({ prefix: APP_STATE_ACCT, limit: 100, cursor });
    (page.keys || []).forEach((k) => { if (k && k.name) names.push(k.name); });
    if (page.list_complete || !page.cursor) break;
    cursor = page.cursor;
  }
  const extraKey = extra && extra.key ? String(extra.key) : '';
  const keys = names.filter((k) => k !== extraKey).slice(0, APP_STATE_ACCOUNTS_MAX - (extraKey ? 1 : 0));
  const states = [];
  if (extra && extra.state && Array.isArray(extra.state.projects) && extra.state.projects.length) states.push(extra.state);
  for (const k of keys) {
    try {
      const raw = await env.MONO_KV.get(k);
      const obj = raw ? JSON.parse(raw) : null;
      if (obj && Array.isArray(obj.projects) && obj.projects.length) states.push(obj);
    } catch (e) { /* مفتاح بايظ: نتخطاه */ }
  }
  const merged = mergeAppStates(states);
  if (!merged) return { ok: false, reason: 'no_accounts', keys: keys.length };
  let raw = JSON.stringify(merged);
  while (raw.length > APP_STATE_MAX && merged.tasks.length) { merged.tasks = merged.tasks.slice(0, merged.tasks.length - 50); raw = JSON.stringify(merged); }
  while (raw.length > APP_STATE_MAX && merged.agents.length) { merged.agents = merged.agents.slice(0, merged.agents.length - 20); raw = JSON.stringify(merged); }
  await env.MONO_KV.put(APP_STATE_KEY, raw);
  await env.MONO_KV.put(APP_STATE_LAST, JSON.stringify({ email: (merged.accounts[merged.accounts.length - 1] || {}).email || '', at: merged.at, projects: merged.projects.length, agents: merged.agents.length, cur: merged.cur, accounts: merged.accounts.length }));
  return { ok: true, projects: merged.projects.length, agents: merged.agents.length, accounts: merged.accounts.length, cur: merged.cur, bytes: raw.length };
}

function cleanAppState(b) {
  if (!b || typeof b !== 'object') return null;
  const arr = (x) => (Array.isArray(x) ? x : []);
  const s = (v, n) => String(v == null ? '' : v).slice(0, n);
  const projects = arr(b.projects)
    .filter((p) => p && typeof p === 'object' && (p.id || p.name))
    .slice(0, 60)
    .map((p) => ({ id: s(p.id || p.name, 80), name: s(p.name || p.id, 120), brief: s(p.brief, 1200) }))
    .filter((p) => p.id && p.name);
  if (!projects.length) return null;
  const ids = new Set(projects.map((p) => p.id));
  const agents = arr(b.agents)
    .filter((a) => a && typeof a === 'object' && a.name)
    .slice(0, 500)
    .map((a) => ({ id: s(a.id, 80), pid: s(a.pid, 80), name: s(a.name, 80), role: s(a.role, 80), specialty: s(a.specialty || a.role, 80), description: s(a.description, 400), tool: s(a.tool, 24) }))
    .filter((a) => a.name && (!a.pid || ids.has(a.pid)));
  const tasks = arr(b.tasks)
    .filter((t) => t && typeof t === 'object' && (t.name || t.title))
    .slice(0, 500)
    .map((t) => ({ id: s(t.id, 80), pid: s(t.pid, 80), name: s(t.name || t.title, 160), status: s(t.status, 20) }))
    .filter((t) => t.name && (!t.pid || ids.has(t.pid)));
  const cur = s(b.cur, 80);
  return { v: s(b.v, 12), at: Date.now(), cur: ids.has(cur) ? cur : '', projects, agents, tasks };
}

/* بيانات مشروع واحد بس: اسمه، الـbrief، وكلاءه، ومهامه. مفيش أي حاجة من مشروع تاني. */
function buildProjectBlock(raw, pid) {
  const obj = parseApp(raw);
  if (!obj) return '';
  const p = projectList(obj).find((x) => x.id === str(pid));
  if (!p) return '';
  const agents = agentList(obj).filter((a) => a.pid === p.id);
  const tasks = taskList(obj).filter((t) => t.pid === p.id);
  const lines = ['المشروع: ' + p.name];
  lines.push('الـbrief: ' + (p.brief ? p.brief.slice(0, 600) : '(مفيش brief)'));
  if (agents.length) {
    lines.push('وكلاء المشروع (' + agents.length + '):');
    agents.slice(0, 12).forEach((a) => {
      let line = '- ' + a.name;
      if (a.specialty) line += ' - ' + a.specialty;
      if (a.description) line += ' | ' + a.description.slice(0, 120);
      lines.push(line);
    });
  } else {
    lines.push('وكلاء المشروع: (مفيش وكلاء)');
  }
  if (tasks.length) {
    lines.push('مهام المشروع (' + tasks.length + '):');
    tasks.slice(0, 15).forEach((t) => lines.push('- ' + t.name + (t.status ? ' [' + t.status + ']' : '')));
  } else {
    lines.push('مهام المشروع: (مفيش مهام)');
  }
  return lines.join('\n').slice(0, PROJECT_BLOCK_CHARS);
}

/* المشروع المتخزن للشات: KV الأول، ولو فاضي نقرا ملف البوت في درايف (احتياطي بعد أي مسح للـKV).
   بنخزن {id, appCur, off}: appCur = المشروع اللي كان مفتوح في التطبيق وقت الاختيار،
   عشان لو مروان غيّر المشروع في التطبيق بعدها البوت يمشي وراه. */
async function loadProjectRec(env, chatId) {
  try {
    const v = await env.MONO_KV.get(PROJ_KEY(chatId));
    if (v) {
      const s = String(v).trim();
      if (s.startsWith('{')) {
        const o = JSON.parse(s);
        return { id: str(o.id), appCur: str(o.appCur), off: !!o.off };
      }
      return { id: str(s), appCur: '', off: false };        // شكل قديم: الـid لوحده
    }
  } catch (e) { /* KV مش حرج */ }
  try {
    const token = await googleAccessToken(env);
    if (!token) return { id: '', appCur: '', off: false };
    const f = await driveFindFile(env, token, BOT_FILE);
    if (!f) return { id: '', appCur: '', off: false };
    const o = JSON.parse(await driveReadFile(env, token, f.id));
    const pid = str(o && o.project_id);
    if (pid) {
      try { await env.MONO_KV.put(PROJ_KEY(chatId), JSON.stringify({ id: pid, appCur: '', off: false, at: Date.now() })); } catch (e) {}
      if (o.project_name) { try { await env.MONO_KV.put(PROJ_NAME_KEY(chatId), str(o.project_name)); } catch (e) {} }
    }
    return { id: pid, appCur: '', off: false };
  } catch (e) { return { id: '', appCur: '', off: false }; }
}

/* حالة المشروع الحالي: القايمة كلها + المشروع المختار (أو null لو لازم نسأل).
   الترتيب: المشروع اللي مفتوح في التطبيق (لو اتغير بعد آخر اختيار) → اختيار /project → المشروع الوحيد. */
async function currentProject(env, chatId) {
  const app = await getAppRaw(env);
  const obj = app.ok ? parseApp(app.raw) : null;
  const list = obj ? projectList(obj) : [];
  const appCur = str(obj && obj.cur);
  const rec = await loadProjectRec(env, chatId);
  let p = null;
  /* مروان غيّر المشروع في التطبيق بعد آخر اختيار في البوت → التطبيق هو اللي بيمشي */
  if (appCur && rec.appCur !== appCur) {
    const q = list.find((x) => x.id === appCur) || null;
    if (q) {
      p = q;
      await saveProjectId(env, chatId, q.id, q.name, appCur).catch(() => {});
    }
  }
  if (!p && rec.id) {
    p = list.find((x) => x.id === rec.id) || null;
    if (!p && list.length) {
      // المشروع اللي كان متخزن اتمسح من التطبيق
      try { await env.MONO_KV.delete(PROJ_KEY(chatId)); await env.MONO_KV.delete(PROJ_NAME_KEY(chatId)); await env.MONO_KV.delete(PROJ_ASKED_KEY(chatId)); } catch (e) {}
    }
  }
  if (!p && !rec.off && list.length === 1) {
    p = list[0];
    await saveProjectId(env, chatId, p.id, p.name, appCur).catch(() => {});
  }
  return { ok: app.ok, raw: app.raw || '', obj, list, project: p || null, appCur, source: app.source || '' };
}

/* تخزين المشروع الحالي: KV + ملف البوت في درايف */
async function saveProjectId(env, chatId, pid, name, appCur) {
  try {
    if (pid) await env.MONO_KV.put(PROJ_KEY(chatId), JSON.stringify({ id: String(pid), appCur: appCur ? String(appCur) : '', off: false, at: Date.now() }));
    else await env.MONO_KV.put(PROJ_KEY(chatId), JSON.stringify({ id: '', appCur: appCur ? String(appCur) : '', off: true, at: Date.now() }));
    if (pid && name) await env.MONO_KV.put(PROJ_NAME_KEY(chatId), String(name));
    else await env.MONO_KV.delete(PROJ_NAME_KEY(chatId));
  } catch (e) { /* KV مش حرج */ }
  await saveBotNotesToDrive(env, chatId).catch(() => {});
}

/* تبديل المشروع: بنمسح اختيار الوكيل عشان مايفضلش وكيل من مشروع تاني */
async function applyProject(env, chatId, p, appCur) {
  await saveProjectId(env, chatId, p ? p.id : '', p ? p.name : '', appCur);
  try {
    await env.MONO_KV.delete(AGENT_KEY(chatId));
    await env.MONO_KV.delete(PROJ_ASKED_KEY(chatId));
  } catch (e) { /* مش حرج */ }
  return p || null;
}

function projectsText(list, pid) {
  const lines = list.map((p, i) => (i + 1) + '. ' + p.name + (p.id === pid ? '  (الحالي)' : ''));
  return 'المشاريع في MONO:\n' + lines.join('\n') + '\n\nاختار: /project رقم أو اسم';
}

function projectsKeyboard(list) {
  const rows = [];
  for (let i = 0; i < list.length; i += 2) {
    rows.push(list.slice(i, i + 2).map((p) => ({ text: p.name.slice(0, 40), callback_data: 'proj:' + p.id })));
  }
  return { inline_keyboard: rows };
}

/* السؤال بيتسأل مرة واحدة بس لكل شات */
async function askProjectOnce(env, chatId, list) {
  if (!list || !list.length) return false;
  try {
    const asked = await env.MONO_KV.get(PROJ_ASKED_KEY(chatId));
    if (asked) return false;
    await tg(env, 'sendMessage', {
      chat_id: chatId,
      text: ASK_PROJECT + '\n\n' + projectsText(list, ''),
      reply_markup: projectsKeyboard(list)
    });
    await env.MONO_KV.put(PROJ_ASKED_KEY(chatId), '1');
    return true;
  } catch (e) { return false; }
}

async function googleAccessToken(env) {
  let tok = null;
  try { tok = await env.MONO_KV.get(OAUTH_KEY, 'json'); } catch (e) { tok = null; }
  if (!tok || !tok.refresh_token) return null;
  if (tok.access_token && tok.expires_at && Date.now() < tok.expires_at) return tok.access_token;

  const body = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    client_secret: env.GOOGLE_CLIENT_SECRET,
    refresh_token: tok.refresh_token,
    grant_type: 'refresh_token'
  });
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString()
  });
  const d = await r.json().catch(() => null);
  if (!r.ok || !d || !d.access_token) {
    const err = new Error((d && (d.error_description || d.error)) || ('HTTP ' + r.status));
    err.status = r.status;
    throw err;
  }
  const next = {
    refresh_token: tok.refresh_token,
    access_token: d.access_token,
    scope: d.scope || tok.scope || '',
    expires_at: Date.now() + Math.max(60, (d.expires_in || 3600) - 60) * 1000
  };
  try { await env.MONO_KV.put(OAUTH_KEY, JSON.stringify(next)); } catch (e) {}
  return next.access_token;
}

function hasScope(scopeStr, scope) {
  return String(scopeStr || '').split(/\s+/).indexOf(scope) !== -1;
}

/* حالة ربط جوجل والصلاحيات الممنوحة فعلاً (بتتخزن مع التوكن وقت الموافقة) */
async function googleStatus(env) {
  let g = null;
  try { g = await env.MONO_KV.get(OAUTH_KEY, 'json'); } catch (e) { g = null; }
  const scope = String((g && g.scope) || '');
  /* التوكن القديم (قبل v79) مكنش بيتخزن معاه scope، فبنفترض إنه كان على
     drive.appdata + calendar.events بس (دي اللي كان بيطلبها) — لحد ما يعيد /auth. */
  const legacy = !scope && !!(g && g.refresh_token);
  return {
    linked: !!(g && g.refresh_token),
    scopes: scope.split(/\s+/).filter(Boolean),
    gmail: hasScope(scope, SCOPE_GMAIL_READ) && hasScope(scope, SCOPE_GMAIL_DRAFT),
    appdata: legacy || hasScope(scope, SCOPE_APPDATA),
    drive: hasScope(scope, SCOPE_DRIVE_READ) && hasScope(scope, SCOPE_DRIVE_FILE),
    calendar: legacy || hasScope(scope, SCOPE_CALENDAR)
  };
}

async function driveFindFile(env, token, name) {
  const q = encodeURIComponent("name='" + String(name).replace(/'/g, "\\'") + "' and trashed=false");
  const u = 'https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&pageSize=5&fields=' +
    encodeURIComponent('files(id,name,modifiedTime)') + '&q=' + q;
  const r = await fetch(u, { headers: { Authorization: 'Bearer ' + token } });
  if (!r.ok) throw new Error('drive list ' + r.status);
  const d = await r.json().catch(() => null);
  const files = (d && d.files) || [];
  return files[0] || null;
}

async function driveReadFile(env, token, id) {
  const r = await fetch('https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(id) + '?alt=media', {
    headers: { Authorization: 'Bearer ' + token }
  });
  if (!r.ok) throw new Error('drive read ' + r.status);
  return await r.text();
}

async function driveWriteFile(env, token, name, content) {
  const existing = await driveFindFile(env, token, name).catch(() => null);
  if (existing) {
    const r = await fetch('https://www.googleapis.com/upload/drive/v3/files/' + encodeURIComponent(existing.id) + '?uploadType=media', {
      method: 'PATCH',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: content
    });
    if (!r.ok) throw new Error('drive update ' + r.status);
    return existing.id;
  }
  const boundary = 'monob' + Date.now();
  const body = '--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' +
    JSON.stringify({ name, parents: ['appDataFolder'] }) +
    '\r\n--' + boundary + '\r\nContent-Type: application/json\r\n\r\n' + content +
    '\r\n--' + boundary + '--';
  const r = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'multipart/related; boundary=' + boundary },
    body
  });
  if (!r.ok) throw new Error('drive create ' + r.status);
  const d = await r.json().catch(() => null);
  return d && d.id;
}

/* ملاحظات البوت + المشروع الحالي بيتحفظوا في ملفه هو (mono-telegram.json) - ملف التطبيق مقروء بس */
async function saveBotNotesToDrive(env, chatId) {
  const token = await googleAccessToken(env);
  if (!token) return false;
  const mem = await loadMemory(env, chatId);
  let pid = '', pname = '';
  try {
    const rec = await loadProjectRec(env, chatId);
    pid = rec.id;
    pname = str(await env.MONO_KV.get(PROJ_NAME_KEY(chatId)));
  } catch (e) { /* لو KV وقع بنكتب الملف من غير مشروع */ }
  let saved = [];
  try { saved = (await env.MONO_KV.get(SAVED_KEY(chatId), 'json')) || []; } catch (e) { saved = []; }
  const payload = JSON.stringify({
    source: 'telegram-bot',
    chat_id: chatId,
    updated_at: new Date().toISOString(),
    project_id: pid,
    project_name: pname,
    summary: mem.summary,
    notes: mem.notes,
    saved: Array.isArray(saved) ? saved.slice(-100) : []
  }, null, 2);
  await driveWriteFile(env, token, BOT_FILE, payload);
  return true;
}

function htmlPage(msg, status) {
  const safe = String(msg == null ? '' : msg).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  return new Response(
    '<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8">' +
    '<title>MONO</title><body style="font-family:system-ui;padding:40px;line-height:1.9"><pre style="white-space:pre-wrap;font:inherit">' +
    safe + '</pre></body></html>',
    { status: status || 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
  );
}

/* ---------- الوكلاء والمهام من بيانات التطبيق ---------- */
function collectArrays(obj) {
  const out = [];
  if (Array.isArray(obj)) { out.push({ key: '', arr: obj }); return out; }
  if (!obj || typeof obj !== 'object') return out;
  for (const [k, v] of Object.entries(obj)) {
    if (Array.isArray(v)) out.push({ key: k, arr: v });
    else if (v && typeof v === 'object') {
      for (const [k2, v2] of Object.entries(v)) if (Array.isArray(v2)) out.push({ key: k2, arr: v2 });
    }
  }
  return out;
}

const str = (v) => (v == null ? '' : String(v).trim());

function agentList(obj) {
  const arrays = collectArrays(obj);
  const looks = (x) => x && typeof x === 'object' && !Array.isArray(x) && (x.name || x.title || x.id);
  const preferred = arrays.filter((a) => /agent|assistant|worker|persona/i.test(a.key) && a.arr.some(looks));
  const chosen = preferred[0] || arrays.find((a) => a.arr.some(looks));
  if (!chosen) return [];
  return chosen.arr.filter(looks).map((x) => ({
    name: str(x.name || x.title || x.id),
    pid: str(x.pid),
    specialty: str(x.specialty || x.role || x.type || x.expertise || x.field || x.job),
    description: str(x.description || x.desc || x.about || x.instructions || x.prompt || x.system || x.bio || x.goal),
    voice: str(x.voice || x.voiceName || x.ttsVoice || '')
  })).filter((a) => a.name);
}

function taskList(obj) {
  const arrays = collectArrays(obj);
  const looks = (x) => x && typeof x === 'object' && !Array.isArray(x) && (x.name || x.title || x.id);
  const tasks = arrays.filter((a) => /task|todo|mission/i.test(a.key) && a.arr.some(looks));
  const projects = arrays.filter((a) => /project/i.test(a.key) && a.arr.some(looks));
  const chosen = tasks.length || projects.length ? tasks.concat(projects) : [arrays.find((a) => a.arr.some(looks))].filter(Boolean);
  const projNames = {};
  for (const p of projects) for (const x of p.arr) if (looks(x) && x.id) projNames[String(x.id)] = str(x.name || x.title);
  const seen = new Set();
  const out = [];
  for (const c of chosen) {
    for (const x of c.arr.filter(looks)) {
      const item = {
        name: str(x.name || x.title || x.id),
        pid: str(x.pid),
        status: str(x.status || x.state || x.stage),
        updated: str(x.updated_at || x.updatedAt || x.last_update || x.lastUpdated || x.modified || x.created_at || x.createdAt),
        project: x.pid && projNames[String(x.pid)] ? projNames[String(x.pid)] : ''
      };
      if (!item.name) continue;
      const sig = item.name.toLowerCase();
      if (seen.has(sig)) continue;
      seen.add(sig);
      out.push(item);
    }
  }
  return out;
}

function agentsText(list, projectName) {
  const where = projectName ? 'مشروع "' + projectName + '"' : 'MONO';
  if (!list.length) return 'مفيش وكلاء في ' + where + ' دلوقتي.';
  const lines = list.map((a, i) => {
    let s = (i + 1) + '. ' + a.name;
    if (a.specialty) s += ' - ' + a.specialty;
    if (a.description) s += '\n   ' + a.description.slice(0, 160);
    return s;
  });
  return 'وكلاء ' + where + ':\n' + lines.join('\n') + '\n\nعايز تكلم واحد منهم؟ ابعت: /agent رقم أو اسم\nوللرجوع لـMONO: /agent off';
}

function tasksText(list, projectName) {
  const where = projectName ? 'مشروع "' + projectName + '"' : 'MONO';
  if (!list.length) return 'مفيش مهام في ' + where + ' دلوقتي.';
  const lines = list.map((t, i) => {
    let s = (i + 1) + '. ' + t.name;
    if (t.status) s += ' [' + t.status + ']';
    if (t.project) s += ' - ' + t.project;
    if (t.updated) s += ' - آخر تحديث: ' + t.updated.slice(0, 24);
    return s;
  });
  return 'مهام ' + where + ':\n' + lines.join('\n');
}

async function loadAgent(env, chatId) {
  try { return await env.MONO_KV.get(AGENT_KEY(chatId), 'json'); } catch (e) { return null; }
}

async function saveAgent(env, chatId, agent) {
  try { await env.MONO_KV.put(AGENT_KEY(chatId), JSON.stringify(agent)); return true; } catch (e) { return false; }
}

function agentSystem(agent) {
  let s = 'إنت ' + agent.name + '، واحد من وكلاء MONO (مساعد مروان الشخصي).';
  if (agent.specialty) s += ' تخصصك: ' + agent.specialty + '.';
  if (agent.description) s += '\nوصفك من التطبيق: ' + agent.description.slice(0, 700);
  s += '\nاتكلم بصفتك ' + agent.name + ' مش بصفتك MONO، ولو حد سألك مين إنت قول ' + agent.name + '.\n\n' + PERSONA_RULES;
  return s;
}

/* ---------- Gemini ---------- */
/* تشخيص داخلي (بسكرت الويبهوك): بياخد بايتس (POST) ويمررها لنفس مسار الميديا:
   inline لو صغيرة أو Files API لو كبيرة، وبعدين يسأل الموديل عليها. للتأكد إن الصوت/الفيديو بيتقروا. */
async function diagMedia(request, url, env) {
  const k = url.searchParams.get('key') || '';
  if (!env.WEBHOOK_SECRET || k !== env.WEBHOOK_SECRET) return text('forbidden', 403);
  if (request.method !== 'POST') return text('method_not_allowed', 405);
  const mime = url.searchParams.get('mime') || 'application/octet-stream';
  const name = url.searchParams.get('name') || 'diag-media';
  const ask = url.searchParams.get('ask') || 'قول لي انت شايف/سامع إيه بالظبط في الملف ده، بجملة واحدة.';
  const buf = await request.arrayBuffer();
  if (!buf.byteLength) return text('empty body', 400);
  let part = null;
  let uploaded = [];
  try {
    if (buf.byteLength <= INLINE_MAX) {
      part = { inlineData: { mimeType: mime, data: bytesToBase64(new Uint8Array(buf)) } };
    } else {
      const up = await geminiUpload(env, buf, mime, name);
      part = { fileData: { fileUri: up.uri, mimeType: mime } };
      uploaded = [up.name];
    }
  } catch (e) {
    return new Response(JSON.stringify({ ok: false, stage: 'upload', error: String((e && e.message) || e) }, null, 1), { headers: { 'content-type': 'application/json; charset=utf-8' } });
  }
  const payload = { contents: [{ role: 'user', parts: [{ text: ask }, part] }], generationConfig: { temperature: 0, maxOutputTokens: 512 } };
  const models = modelList(env, true);
  const t0 = Date.now();
  const got = await geminiPost(env, payload, models, (d) => {
    const cc = d && d.candidates && d.candidates[0];
    const pp = (cc && cc.content && Array.isArray(cc.content.parts)) ? cc.content.parts : [];
    return pp.some((x) => x && x.text && !x.thought);
  });
  for (const n of uploaded) { try { await geminiDeleteFiles(env, [n]); } catch (e) {} }
  const cp = (got.data && got.data.candidates && got.data.candidates[0] && got.data.candidates[0].content && got.data.candidates[0].content.parts) || [];
  const out = {
    ok: !!got.ok, model: got.model || '', status: got.status || 0, ms: Date.now() - t0,
    bytes: buf.byteLength, mime: mime, inline: buf.byteLength <= INLINE_MAX,
    text: got.ok ? cp.filter((x) => x && !x.thought).map((x) => x.text || '').join('').trim().slice(0, 800) : '',
    error: got.ok ? '' : String(got.message || '').slice(0, 200)
  };
  return new Response(JSON.stringify(out, null, 1), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
}

/* تشخيص داخلي: بيشغّل نفس مسار الرد على رسالة (من غير تليجرام ومن غير كتابة) */
async function diagSim(request, url, env) {
  const k = url.searchParams.get('key') || '';
  if (!env.WEBHOOK_SECRET || k !== env.WEBHOOK_SECRET) return text('forbidden', 403);
  if (request.method !== 'POST') return text('method_not_allowed', 405);
  let body = {};
  try { body = await request.json(); } catch (e) { body = {}; }
  const chatId = String(body.chat || envStr(env, 'ALLOWED_CHAT_ID'));
  const text0 = String(body.text || '');
  if (!text0) return text('empty text', 400);
  const withHistory = body.history !== false;
  const keepPending = body.keep_pending === true;
  let history = [];
  if (Array.isArray(body.history_arr)) history = body.history_arr.filter((m) => m && m.text).map((m) => ({ role: m.role === 'model' ? 'model' : 'user', text: String(m.text) }));
  const mem = await loadMemory(env, chatId);
  const appMem = await getAppMemory(env, chatId);
  const pidD = (appMem && appMem.project && appMem.project.id) || '';
  const agent = await loadAgent(env, chatId);
  if (!Array.isArray(body.history_arr) && withHistory) {
    try { history = (await env.MONO_KV.get(CHAT_KEY(chatId, pidD), 'json')) || []; } catch (e) { history = []; }
  }
  if (!Array.isArray(history)) history = [];
  history.push({ role: 'user', text: text0 });
  history = history.slice(-HISTORY_LIMIT);
  DRY_TOOLS = true;
  DIAG_ALLOW_MEM = body.allow_mem === true;
  DRY_CALLS = [];
  if (!keepPending) { try { await ttPendClear(env, chatId); } catch (e) {} }
  const t0 = Date.now();
  let answer = '', error = '';
  try { answer = await geminiReply(env, history, mem, appMem, agent, chatId, [], pidD); }
  catch (e) { error = String((e && e.message) || e); }
  const calls = DRY_CALLS.slice();
  DRY_TOOLS = false;
  DIAG_ALLOW_MEM = false;
  let pend = null;
  try { pend = await ttPendGet(env, chatId); } catch (e) {}
  const preview = pend && Array.isArray(pend.items) && pend.items.length ? ttPreviewText(pend.items) : '';
  if (!keepPending) { try { await ttPendClear(env, chatId); } catch (e) {} }
  return new Response(JSON.stringify({
    ok: !error, ms: Date.now() - t0, text_len: text0.length, lines: text0.split('\n').length,
    reply: String(answer).slice(0, 1200), error: error.slice(0, 300), tool_calls: calls,
    staged_items: (pend && pend.items) || [], preview: preview
  }, null, 1), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
}

/* تشخيص داخلي: تجهيز معاينة تعديل للمهام اللي وقتها ١٢ بالليل (من غير كتابة) */
async function diagTtFixMidnight(url, env) {
  const k = url.searchParams.get('key') || '';
  if (!env.WEBHOOK_SECRET || k !== env.WEBHOOK_SECRET) return text('forbidden', 403);
  const chatId = String(url.searchParams.get('chat') || envStr(env, 'ALLOWED_CHAT_ID'));
  const scan = await diagTtAllDay(url, env);
  let data = {};
  try { data = JSON.parse(await scan.text()); } catch (e) { data = {}; }
  const items = [];
  for (const t of (data.midnight_tasks || [])) {
    if (t.startDate === null) continue;
    const cairoDate = new Date(t.dueDate).toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
    items.push({
      kind: 'update', id: t.id, projectId: t.projectId, title: t.title, project: t.project,
      before: { title: t.title, due: t.dueDate, repeat: t.repeatFlag },
      after: { startDate: null, allDay: true }
    });
  }
  await ttPendSet(env, chatId, { items: items, at: Date.now(), sent: false });
  return new Response(JSON.stringify({ staged: items.length, preview: items.length ? ttPreviewText(items) : '' }, null, 1), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
}

/* تشخيص داخلي: المهام اللي وقتها ١٢ بالليل + اختبار إنشاء all-day */
async function diagTtAllDay(url, env) {
  const k = url.searchParams.get('key') || '';
  if (!env.WEBHOOK_SECRET || k !== env.WEBHOOK_SECRET) return text('forbidden', 403);
  const out = { midnight_tasks: [] };
  const cairo = (iso) => {
    const t = String(iso || '');
    if (!t) return '';
    const d = new Date(t);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleTimeString('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit', hour12: false });
  };
  try {
    const ps = await toolTickProjects(env);
    const all = [{ id: 'inbox', name: 'صندوق الوارد' }].concat(ps.projects);
    for (const p of all) {
      let tasks = [];
      try { tasks = await tickProjectTasks(env, p.id, true); } catch (e) { continue; }
      for (const t of tasks) {
        if (!t.dueDate) continue;
        const hm = cairo(t.dueDate);
        if (hm === '00:00') out.midnight_tasks.push({ id: t.id, title: t.title, project: p.name, projectId: p.id, dueDate: t.dueDate, startDate: (t.startDate === undefined ? 'undef' : t.startDate), isAllDay: !!t.isAllDay, repeatFlag: t.repeatFlag || '' });
      }
    }
    if (url.searchParams.get('test') === '1') {
      const title = 'MONO ALLDAY TEST ' + Date.now();
      const made = await toolTickAddTask(env, { title: title, project: 'صندوق الوارد', due: ttCairoToday() + 'T00:00:00+0200', allDay: true, repeat: 'daily' });
      out.created = made;
      const data = await ticktickApi(env, '/project/inbox/data');
      const t = ((data && data.tasks) || []).find((x) => String(x.id) === String(made.id));
      out.readback = t ? { id: t.id, title: t.title, dueDate: t.dueDate || '', startDate: (t.startDate === undefined ? 'undef' : t.startDate), isAllDay: !!t.isAllDay, cairoTime: cairo(t.dueDate), repeatFlag: t.repeatFlag || '' } : null;
      if (url.searchParams.get('update') === '1' && made.id) {
        await toolTickUpdateTask(env, { id: made.id, project_id: made.projectId, due: ttCairoToday() + 'T00:00:00+0000', allDay: true, repeat: 'daily' });
        const data2 = await ticktickApi(env, '/project/inbox/data');
        const t2 = ((data2 && data2.tasks) || []).find((x) => String(x.id) === String(made.id));
        out.afterUpdate = t2 ? { dueDate: t2.dueDate || '', startDate: (t2.startDate === undefined ? 'undef' : t2.startDate), isAllDay: !!t2.isAllDay, cairoTime: cairo(t2.dueDate), repeatFlag: t2.repeatFlag || '' } : null;
      }
      try { await ticktickApi(env, '/project/inbox/task/' + encodeURIComponent(made.id), { method: 'DELETE' }); out.deleted = true; } catch (e) { out.deleteError = String((e && e.message) || e); }
    }
  } catch (e) { out.error = String((e && e.message) || e); }
  return new Response(JSON.stringify(out, null, 1), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
}

/* تشخيص داخلي: نداء Canva API بتوكن حساب معيّن (استكشاف/تحقق) */
async function diagCanvaApi(request, url, env) {
  const k = url.searchParams.get('key') || '';
  if (!env.WEBHOOK_SECRET || k !== env.WEBHOOK_SECRET) return text('forbidden', 403);
  const email = String(url.searchParams.get('email') || 'fabelforge.studio@gmail.com');
  const path = String(url.searchParams.get('path') || 'designs');
  const rec = await canvaToken(env, email);
  if (!rec || !rec.access_token) return new Response(JSON.stringify({ error: 'not_connected' }), { headers: { 'content-type': 'application/json' } });
  let body = null;
  try { body = await request.text(); } catch (e) { body = null; }
  const method = String(url.searchParams.get('method') || (body ? 'POST' : 'GET')).toUpperCase();
  const init = { method: method, headers: { Authorization: 'Bearer ' + rec.access_token, 'Content-Type': 'application/json' } };
  if (body && method !== 'GET') init.body = body;
  let r, d;
  try { r = await fetch(CANVA_API_BASE + path, init); d = await r.json().catch(() => null); }
  catch (e) { return new Response(JSON.stringify({ error: String((e && e.message) || e) }), { headers: { 'content-type': 'application/json' } }); }
  return new Response(JSON.stringify({ status: r.status, data: d }, null, 1), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
}

/* تشخيص داخلي: تنضيف الرد حسب المعاينة المعلّقة (من غير أي إرسال) */
async function diagTtSanitize(request, url, env) {
  const k = url.searchParams.get('key') || '';
  if (!env.WEBHOOK_SECRET || k !== env.WEBHOOK_SECRET) return text('forbidden', 403);
  let body = {};
  try { body = await request.json(); } catch (e) { body = {}; }
  const chatId = String(body.chat || envStr(env, 'ALLOWED_CHAT_ID'));
  const before = String(body.text || '');
  const after = await ttSanitizeAnswer(env, chatId, before);
  return new Response(JSON.stringify({ before: before, after: after }, null, 1), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
}

/* تشخيص داخلي: هل «الفلتر دي/لستة اليوم» هتتعامل كأمر على المعاينة المطابقة؟ (من غير أي إرسال) */
async function diagTtShortcut(request, url, env) {
  const k = url.searchParams.get('key') || '';
  if (!env.WEBHOOK_SECRET || k !== env.WEBHOOK_SECRET) return text('forbidden', 403);
  let body = {};
  try { body = await request.json(); } catch (e) { body = {}; }
  const chatId = String(body.chat || envStr(env, 'ALLOWED_CHAT_ID'));
  const txt = String(body.text || 'بس أنا عاوزها في الفلتر دي');
  const sc = await ttFilterShortcut(env, chatId, txt);
  return new Response(JSON.stringify({ handled: sc.handled, body: sc.body || '', preview: (sc.preview || '').slice(0, 600), items: (sc.items || []).map((x) => ({ title: x.title, project: x.project, projectId: x.projectId, due: x.due })) }, null, 1), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
}

/* تشخيص داخلي: مسح معاينة معلّقة لشات (تنظيف) */
async function diagTtClear(url, env) {
  const k = url.searchParams.get('key') || '';
  if (!env.WEBHOOK_SECRET || k !== env.WEBHOOK_SECRET) return text('forbidden', 403);
  const chatId = String(url.searchParams.get('chat') || envStr(env, 'ALLOWED_CHAT_ID'));
  const before = await ttPendGet(env, chatId);
  await ttPendClear(env, chatId);
  return new Response(JSON.stringify({ chat: chatId, cleared: !!(before && before.items && before.items.length) }, null, 1), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
}

/* تشخيص داخلي: إضافة/قراءة/مسح مهمة في صندوق الوارد بتاريخ النهاردة */
async function diagTtInbox(url, env) {
  const k = url.searchParams.get('key') || '';
  if (!env.WEBHOOK_SECRET || k !== env.WEBHOOK_SECRET) return text('forbidden', 403);
  const out = {};
  try {
    const title = 'MONO INBOX TEST ' + Date.now();
    const due = ttCairoToday() + 'T00:00:00+0200';
    const made = await toolTickAddTask(env, { title: title, project: 'صندوق الوارد', due: due });
    out.created = made;
    const data = await ticktickApi(env, '/project/inbox/data');
    const t = ((data && data.tasks) || []).find((x) => String(x.id) === String(made.id));
    out.readback = t ? { id: t.id, title: t.title, dueDate: t.dueDate || '', projectId: t.projectId || '' } : null;
    try {
      await ticktickApi(env, '/project/inbox/task/' + encodeURIComponent(made.id), { method: 'DELETE' });
      out.deleted = true;
    } catch (e) { out.deleteError = String((e && e.message) || e); }
  } catch (e) { out.error = String((e && e.message) || e); }
  return new Response(JSON.stringify(out, null, 1), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
}

/* تشخيص داخلي: نافذة السياق + الملخص المتراكم (شات تجريبي، مش شات مروان) */
async function diagMem(request, url, env) {
  const k = url.searchParams.get('key') || '';
  if (!env.WEBHOOK_SECRET || k !== env.WEBHOOK_SECRET) return text('forbidden', 403);
  let body = {};
  try { body = await request.json(); } catch (e) { body = {}; }
  const chatId = String(body.chat || 'diag-test');
  if (chatId === String(envStr(env, 'ALLOWED_CHAT_ID'))) return text('refusing to touch the real chat', 400);
  const n = Math.min(Number(body.n || 45), 200);
  const hist = [];
  for (let i = 0; i < n; i++) {
    hist.push({ role: i % 2 ? 'model' : 'user', text: i === 0 ? 'فاتورة الكهربا ٤٥٠ جنيه وميعادها يوم ٢٠ ديسمبر، ومتنساهاش' : ('رسالة تجربة رقم ' + i) });
  }
  try { await env.MONO_KV.delete(CHAT_DIGEST_KEY(chatId, '')); } catch (e) {}
  const trimmed = await trimHistory(env, chatId, hist, '');
  const digest = (await env.MONO_KV.get(CHAT_DIGEST_KEY(chatId, ''))) || '';
  return new Response(JSON.stringify({ chat: chatId, sent: n, kept: trimmed.length, digestLen: digest.length, digest: digest.slice(0, 900) }, null, 1), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
}

/* تشخيص داخلي: آخر رسايل مروان في المحادثة (نصه هو، للاختبار dry-run) */
async function diagTtHist(url, env) {
  const k = url.searchParams.get('key') || '';
  if (!env.WEBHOOK_SECRET || k !== env.WEBHOOK_SECRET) return text('forbidden', 403);
  const chatId = String(url.searchParams.get('chat') || envStr(env, 'ALLOWED_CHAT_ID'));
  const n = Math.min(Number(url.searchParams.get('n') || 10), 40);
  const curH = await currentProject(env, chatId);
  let hist = [];
  try { hist = (await env.MONO_KV.get(CHAT_KEY(chatId, (curH.project && curH.project.id) || ''), 'json')) || []; } catch (e) { hist = []; }
  if (!Array.isArray(hist)) hist = [];
  const users = hist.filter((h) => h && h.role !== 'model').map((h) => String(h.text || ''));
  const out = { count: users.length, last: users.slice(-n).map((t) => ({ len: t.length, lines: t.split('\n').length, text: t })) };
  return new Response(JSON.stringify(out, null, 1), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
}

/* تشخيص داخلي: اختبار دورة كاملة لمهمة TickTick (إنشاء → تحويل لتكرار يومي → قراءة → مسح) */
async function diagTtSelfTest(url, env) {
  const k = url.searchParams.get('key') || '';
  if (!env.WEBHOOK_SECRET || k !== env.WEBHOOK_SECRET) return text('forbidden', 403);
  const out = {};
  try {
    const projects = await toolTickProjects(env);
    const p0 = projects.projects.find((x) => tickNorm(x.name).includes('personal')) || projects.projects[0];
    out.project = p0 && p0.name;
    try {
      const stale = await toolTickFindTask(env, 'MONO TEST');
      for (const t of (stale.tasks || [])) {
        try { await ticktickApi(env, '/project/' + encodeURIComponent(t.projectId) + '/task/' + encodeURIComponent(t.id), { method: 'DELETE' }); } catch (e) {}
      }
      out.cleaned = (stale.tasks || []).length;
    } catch (e) {}
    const title = 'MONO TEST ' + Date.now();
    const created = await toolTickAddTask(env, { title: title, project_id: p0.id });
    out.created = created;
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
    const upd = await toolTickUpdateTask(env, { id: created.id, project_id: created.projectId, repeat: 'daily', due: today + 'T09:00:00+0200' });
    out.updated = upd;
    const raw = await ticktickApi(env, '/project/' + encodeURIComponent(p0.id) + '/task/' + encodeURIComponent(created.id));
    out.readback = { id: raw && raw.id, title: raw && raw.title, dueDate: raw && raw.dueDate, repeatFlag: raw && raw.repeatFlag };
    try { await ticktickApi(env, '/project/' + encodeURIComponent(p0.id) + '/task/' + encodeURIComponent(created.id), { method: 'DELETE' }); out.deleted = true; }
    catch (e) { out.deleted = false; out.deleteError = String((e && e.message) || e); }
    out.ok = !!(out.readback && out.readback.repeatFlag);
  } catch (e) {
    out.ok = false;
    out.error = String((e && e.message) || e);
  }
  return new Response(JSON.stringify(out, null, 1), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
}

/* تشخيص داخلي (بسكرت الويبهوك): آخر رسايل الشات من KV — للتشخيص المؤقت */
async function diagChat(url, env) {
  const k = url.searchParams.get('key') || '';
  if (!env.WEBHOOK_SECRET || k !== env.WEBHOOK_SECRET) return text('forbidden', 403);
  const chatId = url.searchParams.get('chat') || envStr(env, 'ALLOWED_CHAT_ID');
  const curC = await currentProject(env, chatId);
  let hist = [];
  try { hist = (await env.MONO_KV.get(CHAT_KEY(chatId, (curC.project && curC.project.id) || ''), 'json')) || []; } catch (e) { hist = []; }
  const n = Math.max(1, Math.min(20, Number(url.searchParams.get('n') || 8)));
  const rows = (Array.isArray(hist) ? hist : []).slice(-n).map((m) => ({ role: m && m.role, len: String((m && m.text) || '').length, text: String((m && m.text) || '').slice(0, 500) }));
  return new Response(JSON.stringify({ chat: chatId, total: (hist || []).length, rows: rows }, null, 1), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
}

/* تشخيص داخلي (بسكرت الويبهوك): مشاريع TickTick + بحث عن مهمة — قراءة بس */
async function diagTicktick(url, env) {
  const k = url.searchParams.get('key') || '';
  if (!env.WEBHOOK_SECRET || k !== env.WEBHOOK_SECRET) return text('forbidden', 403);
  const q = url.searchParams.get('q') || '';
  const proj = url.searchParams.get('proj') || '';
  try {
    const projects = await toolTickProjects(env);
    const out = { projects: projects.projects };
    if (proj) {
      const p0 = projects.projects.find((x) => x.id === proj) || projects.projects.find((x) => x.name.includes(proj));
      try { out.raw = { project: p0 && p0.name, tasks: ((await ticktickApi(env, '/project/' + encodeURIComponent(p0 ? p0.id : proj) + '/data')) || {}).tasks || [] }; }
      catch (e) { out.rawError = String((e && e.message) || e); }
    }
    if (q) out.found = await toolTickFindTask(env, q);
    return new Response(JSON.stringify(out, null, 1), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
  } catch (e) {
    return new Response(JSON.stringify({ error: String((e && e.message) || e) }, null, 1), { status: 200, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
  }
}

/* تشخيص داخلي: بيجرب الموديلات على طلب صغير (ومعاه صورة 1×1 لو img=1)
   ويرجّع الحالة والخطأ لكل واحد — عشان نعرف على طول مين واقع ومين بيرفض الميديا. */
async function diagGemini(url, env) {
  const k = url.searchParams.get('key') || '';
  if (!env.WEBHOOK_SECRET || k !== env.WEBHOOK_SECRET) return text('forbidden', 403);
  const withImg = url.searchParams.get('img') === '1';
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const parts = [{ text: withImg ? 'قول كلمة OK بس لو انت شايف الصورة.' : 'قول كلمة OK بس.' }];
  if (withImg) parts.push({ inlineData: { mimeType: 'image/png', data: png } });
  const payload = { contents: [{ role: 'user', parts: parts }], generationConfig: { temperature: 0, maxOutputTokens: 16 } };
  const out = [];
  for (const m of modelList(env, withImg)) {
    const t0 = Date.now();
    const r = await geminiPost(env, payload, [m]);
    const cp = (r.data && r.data.candidates && r.data.candidates[0] && r.data.candidates[0].content && r.data.candidates[0].content.parts) || [];
    out.push({
      model: m,
      ok: !!r.ok,
      status: r.status,
      ms: Date.now() - t0,
      text: r.ok ? cp.map((x) => (x && x.text) || '').join('').trim().slice(0, 60) : '',
      error: r.ok ? '' : String(r.message || '').slice(0, 180)
    });
  }
  return new Response(JSON.stringify({ img: withImg, configured: String(env.GEMINI_MODEL || DEFAULT_MODEL), results: out }, null, 1), {
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
  });
}

/* ---------- اختيار الموديل والتبديل التلقائي ---------- */
/* ترتيب المحاولة: المتظبط الأول، وبعده بدائل تقرا ميديا (لو الرسالة فيها صورة/فيديو/صوت) وبعدين الباقي */
function modelList(env, hasMedia) {
  const out = [];
  const push = (m) => {
    const v = String(m || '').trim();
    if (v && out.indexOf(v) === -1) out.push(v);
  };
  push(env && env.GEMINI_MODEL ? env.GEMINI_MODEL : DEFAULT_MODEL);
  if (hasMedia) MEDIA_MODELS.forEach(push);
  MODEL_CHAIN.forEach(push);
  return out.slice(0, 4);
}

/* خطأ يستاهل نجرب موديل تاني؟ (ضغط على الموديل، غير متاح، أو رفض المحتوى/الميديا).
   استنفاد الحصة (quota/billing) مش بيستفيد من تغيير الموديل. */
function modelRetryable(status, msg) {
  const m = String(msg || '').toLowerCase();
  if (/quota|billing|api key not valid|api_key_invalid/.test(m)) return false;
  if (/high demand|overloaded|unavailable|try again|temporarily|capacity/.test(m)) return true;
  return status === 400 || status === 404 || status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
}

/* POST لـgenerateContent مع تبديل تلقائي للموديل لو الأول وقع */
async function geminiPost(env, payload, models, validate) {
  const list = (Array.isArray(models) && models.length) ? models : modelList(env, false);
  let last = null;
  for (let i = 0; i < list.length; i++) {
    const m = list[i];
    let res = null, raw = '', data = null;
    try {
      res = await fetch(
        'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(m) + ':generateContent',
        { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY }, body: JSON.stringify(payload) }
      );
      raw = await res.text();
      try { data = JSON.parse(raw); } catch (e) { data = null; }
    } catch (e) {
      last = { ok: false, model: m, status: 0, message: 'network: ' + ((e && e.message) || 'fetch failed'), data: null, res: null };
      continue;
    }
    if (res.ok) {
      /* رد فاضي (مثلاً موديل بيفكر وخلص حد التوكنز) = فشل، فبنجرب اللي بعده */
      const okContent = !validate || validate(data);
      if (okContent) return { ok: true, model: m, status: res.status, data: data, res: res };
      last = { ok: false, model: m, status: res.status, message: 'رد فاضي من الموديل ' + m, data: data, res: res };
      if (i === list.length - 1) return last;
      continue;
    }
    const msg = (data && data.error && data.error.message) || String(raw || '').slice(0, 200) || ('HTTP ' + res.status);
    last = { ok: false, model: m, status: res.status, message: msg, data: data, res: res };
    if (!modelRetryable(res.status, msg) || i === list.length - 1) return last;
  }
  return last || { ok: false, model: '', status: 0, message: 'no models available', data: null, res: null };
}

async function geminiReply(env, history, mem, appMem, agent, chatId, mediaParts, pid) {
  if (!env.GEMINI_API_KEY) throw new Error('مفيش مفتاح Gemini متظبط');
  const model = String(env.GEMINI_MODEL || DEFAULT_MODEL).trim();
  let system = agent && agent.name ? agentSystem(agent) : PERSONA;
  system += MOOD_HINT;
  system += TOOLS_HINT;
  /* التاريخ الحالي: من غيره الموديل كان بيخمّن تواريخ قديمة */
  try {
    const now = new Date();
    const isoToday = now.toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
    const human = now.toLocaleDateString('ar-EG', { timeZone: 'Africa/Cairo', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    const hm = now.toLocaleTimeString('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit', hour12: false });
    system += '\n\nالتاريخ دلوقتي: ' + isoToday + ' (' + human + ') والساعة ' + hm + ' بنظام ٢٤ ساعة بتوقيت القاهرة (يعني ١٧:٣٠ = ٥:٣٠ بعد الضهر، مش الصبح). أي «النهاردة» أو «اليوم» أو «بكرة» بتتحسب من التاريخ ده. مهمة يومية = due النهاردة + تكرار daily، ومتستخدمش أي تاريخ قديم شفته في المحادثة.';
  } catch (e) {}
  /* المعاينة المعلّقة: عشان «عدّل» يبقى على المعاينة نفسها مش على الذاكرة */
  try {
    const pend0 = await ttPendGet(env, chatId);
    if (pend0 && Array.isArray(pend0.items) && pend0.items.length) {
      system += '\n\nفيه معاينة مهام معلّقة مستنية موافقة مروان (مفيش أي حاجة اتكتبت في TickTick):\n' + ttPreviewText(pend0.items) +
        '\nلو رسالته الجديدة بتعدّل في المعاينة دي، عدّل نفس البنود: نفس الاسم بيستبدل البند، وticktick_pending_drop بيشيل بند برقمه، وticktick_pending_get بيرجّع البنود بأرقامها. متطلبش منه يبعت المهام تاني.';
    }
  } catch (e) {}
  /* كتالوج القدرات المربوطة بس */
  try { system += await capabilityBlock(env); } catch (e) {}
  /* الحقائق الدائمة: بتتحقن كل رسالة */
  try {
    const facts0 = await loadFacts(env, chatId);
    if (facts0.length) system += factsBlock(facts0, pid);
  } catch (e) {}
  /* ملخص الأقدم من نافذة السياق: عشان التفاصيل القديمة تفضل موجودة */
  try {
    const dg = await env.MONO_KV.get(CHAT_DIGEST_KEY(chatId, pid));
    if (dg && String(dg).trim()) system += '\n\nملخص المحادثة الأقدم (مختصر آلي من كلامنا السابق):\n' + String(dg).slice(-DIGEST_MAX);
  } catch (e) {}
  const block = memoryBlock(mem);
  if (block) system += '\n\n' + block;
  if (appMem && appMem.ok && appMem.text && appMem.project) {
    system += '\n\nإنت شغال دلوقتي على مشروع واحد بس في تطبيق MONO: "' + appMem.project.name + '". دي بياناته (ومفيش غيره):\n' + appMem.text;
    system += '\n\nقاعدة: لو المعلومة اللي بتقولها جاية من بيانات المشروع، اذكر اسم المشروع ("' + appMem.project.name + '") في الرد عشان مفيش لبس مع مشاريع تانية. متخلطش بيانات مشاريع تانية ومتتكلمش عن مشروع تاني كأنك شايف بياناته. أي طلب يخص مشروع تاني قول له يبدّل المشروع بـ/project، ومتستخدمش أي معلومة عن مشروع تاني حتى لو كانت في المحادثة القديمة.';
  } else if (appMem && appMem.ok && appMem.list.length > 1) {
    system += '\n\nملاحظة: فيه أكتر من مشروع في التطبيق ومروان لسه ماختارش مشروع نشتغل عليه، فإنت مش شايف بيانات أي مشروع. لو الرسالة محتاجة بيانات مشروع، قول له يختار من /projects. متسألوش تاني لو سألته قبل كده.';
  } else if (appMem && appMem.ok) {
    system += '\n\nملاحظة: مش لاقي أي مشروع في بيانات التطبيق دلوقتي، فمفيش بيانات مشروع أستخدمها.';
  } else {
    system += '\n\nملاحظة: مش شايف بيانات التطبيق دلوقتي. لو الرسالة محتاجة معلومة من التطبيق، ضيف في آخر ردك سطر قصير: (مش شايف بيانات التطبيق دلوقتي).';
  }
  const models = modelList(env, !!(mediaParts && mediaParts.length));
  const lastUserText = (() => { const u = history.filter((h) => h && h.role !== 'model'); return String((u.length && u[u.length - 1].text) || ''); })();
  let contents = toContents(history);
  if (Array.isArray(mediaParts) && mediaParts.length) {
    const li = contents.length - 1;
    if (li >= 0 && contents[li].role === 'user') contents[li] = { role: 'user', parts: contents[li].parts.concat(mediaParts) };
    else contents.push({ role: 'user', parts: mediaParts.slice() });
  }
  const useToolsHere = true;

  // دورة الأدوات: الموديل ممكن يطلب أداة، إحنا ننفذها ونرجّعله النتيجة، وبعدها يرد.
  for (let round = 0; round <= TOOL_ROUNDS_MAX; round++) {
    const useTools = useToolsHere && round < TOOL_ROUNDS_MAX;   // آخر دورة من غير أدوات عشان يضطر يرد نص
    const payload = {
      systemInstruction: { parts: [{ text: system }] },
      contents,
      generationConfig: { temperature: 0.9, maxOutputTokens: 2048 }
    };
    if (useTools) payload.tools = [{ functionDeclarations: TOOL_DECLS }];

    /* بنجرب الموديل المتظبط، ولو وقع (ضغط/غير متاح) أو رفض الميديا بنكمل على اللي بعده */
    const got = await geminiPost(env, payload, models, (d) => {
      const cc = d && d.candidates && d.candidates[0];
      const pp = (cc && cc.content && Array.isArray(cc.content.parts)) ? cc.content.parts : [];
      return pp.some((x) => (x && x.text && !x.thought) || (x && x.functionCall));
    });
    const data = got.data;
    if (got.ok && data && data.usageMetadata) await bumpGeminiUsage(env, data.usageMetadata);

    if (!got.ok) {
      console.error('[gemini] fail', got.status || 0, got.model || '', String(got.message || '').slice(0, 200), 'media=' + (mediaParts ? mediaParts.length : 0));
      const err = new Error(got.message || ('HTTP ' + (got.status || 0)));
      err.status = got.status || 0;
      throw err;
    }

    const cand = data && data.candidates && data.candidates[0];
    const parts = (cand && cand.content && Array.isArray(cand.content.parts)) ? cand.content.parts : [];
    /* أجزاء التفكير (thought) مش جزء من الرد — بنشيلها قبل ما نبعت النص */
    const text = parts.filter((p) => p && !p.thought).map((p) => (p && p.text) || '').join('').trim();
    const calls = parts.filter((p) => p && p.functionCall && p.functionCall.name);

    if (!calls.length) {
      if (!text) {
        const why = data && data.promptFeedback ? JSON.stringify(data.promptFeedback).slice(0, 120) : '';
        throw new Error('رد فاضي من الموديل ' + why);
      }
      return text;
    }

    // نفّذ الأدوات المطلوبة وابعت النتيجة للموديل
    contents = contents.concat([{ role: 'model', parts }]);
    const responses = [];
    for (const c of calls) {
      const out = await runTool(env, c.functionCall.name, c.functionCall.args || {}, chatId, lastUserText, pid);
      responses.push({ functionResponse: { name: c.functionCall.name, response: out } });
    }
    contents = contents.concat([{ role: 'user', parts: responses }]);
  }

  throw new Error('الموديل فضل يطلب أدوات من غير ما يرد');
}

/* تحويل المحادثة لشكل Gemini: أدوار user/model، ودمج المتتالي عشان مايرفضش الطلب */
function toContents(history) {
  const out = [];
  for (const m of history) {
    const role = m && m.role === 'model' ? 'model' : 'user';
    const t = String((m && m.text) || '').trim();
    if (!t) continue;
    if (!out.length && role === 'model') continue;      // لازم يبدأ بـ user
    const last = out[out.length - 1];
    if (last && last.role === role) last.parts[0].text += '\n' + t;
    else out.push({ role, parts: [{ text: t }] });
  }
  if (!out.length) out.push({ role: 'user', parts: [{ text: '...' }] });
  return out;
}

function friendlyError(e) {
  const status = e && e.status;
  if (status === 429) return 'الحصة المجانية بتاعة Gemini خلصت دلوقتي (429)، فالرسالة دي — وأي فيديو أو لينك فيها — مقرتهاش. الحصة بتتجدد ١٠ الصبح بتوقيت القاهرة، وبعدها ابعتلي تاني. ملاحظة: الذاكرة الطويلة بتاكل من نفس الحصة، فلو الحصة قربت تخلص قلّلي الشغل الطويل شوية.';
  if (status === 401 || status === 403) return 'مفتاح Gemini مرفوض. راجع GEMINI_API_KEY في إعدادات الـWorker.';
  if (status === 404) return 'اسم الموديل مش موجود عند Gemini. غيّر GEMINI_MODEL (مثلاً gemini-3.6-flash).';
  return 'معلش، مردش عليك: ' + ((e && e.message) || 'خطأ غير معروف');
}

/* ---------- تيليجرام ---------- */
/* حدود الميديا: تيليجرام نفسه مابيسيبهاش تنزّل أكتر من 20 ميجا للبوت،
   وجيميني بياخد الملف جوّه الطلب (inline) فالحد العملي أقل عشان الذاكرة والـCPU. */
const TG_FILE_MAX = 20 * 1024 * 1024;                       // حد Bot API نفسه للتنزيل
const MEDIA_LIMITS = { photo: 10 * 1024 * 1024, audio: 20 * 1024 * 1024, video: 20 * 1024 * 1024 };
const INLINE_MAX = 4 * 1024 * 1024;                         // فوق كده بنرفع على Files API بدل inline

/* بيستخرج الميديا من رسالة تيليجرام: صورة/فيديو/فيديو-نوت/فويس/صوت/ملف وسائط */
function tgMedia(msg) {
  if (!msg) return null;
  const d = msg.document;
  if (Array.isArray(msg.photo) && msg.photo.length) {
    const ph = msg.photo[msg.photo.length - 1];
    return { kind: 'photo', fileId: ph.file_id, mime: 'image/jpeg', size: Number(ph.file_size || 0), name: 'photo.jpg' };
  }
  if (msg.video) return { kind: 'video', fileId: msg.video.file_id, mime: msg.video.mime_type || 'video/mp4', size: Number(msg.video.file_size || 0), name: msg.video.file_name || 'video.mp4', duration: Number(msg.video.duration || 0) };
  if (msg.video_note) return { kind: 'video', fileId: msg.video_note.file_id, mime: msg.video_note.mime_type || 'video/mp4', size: Number(msg.video_note.file_size || 0), name: 'note.mp4', duration: Number(msg.video_note.duration || 0) };
  if (msg.voice) return { kind: 'audio', fileId: msg.voice.file_id, mime: msg.voice.mime_type || 'audio/ogg', size: Number(msg.voice.file_size || 0), name: 'voice.ogg', duration: Number(msg.voice.duration || 0) };
  if (msg.audio) return { kind: 'audio', fileId: msg.audio.file_id, mime: msg.audio.mime_type || 'audio/mpeg', size: Number(msg.audio.file_size || 0), name: msg.audio.file_name || 'audio.mp3', duration: Number(msg.audio.duration || 0) };
  if (d && /^(image|video|audio)\//.test(String(d.mime_type || ''))) {
    const kind = String(d.mime_type).startsWith('image/') ? 'photo' : String(d.mime_type).startsWith('video/') ? 'video' : 'audio';
    return { kind, fileId: d.file_id, mime: d.mime_type, size: Number(d.file_size || 0), name: d.file_name || 'file' };
  }
  return null;
}

function bytesToBase64(bytes) {
  let bin = '';
  const STEP = 0x8000;
  for (let i = 0; i < bytes.length; i += STEP) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + STEP));
  return btoa(bin);
}

/* رفع على Gemini Files API: للملفات الكبيرة (فيديو/صوت فوق 4 ميجا) — مفيش base64 ولا حد الـinline */
async function geminiUpload(env, bytes, mime, name) {
  const startRes = await fetch('https://generativelanguage.googleapis.com/upload/v1beta/files', {
    method: 'POST',
    headers: {
      'x-goog-api-key': env.GEMINI_API_KEY,
      'X-Goog-Upload-Protocol': 'resumable',
      'X-Goog-Upload-Command': 'start',
      'X-Goog-Upload-Header-Content-Length': String(bytes.byteLength),
      'X-Goog-Upload-Header-Content-Type': mime,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ file: { display_name: String(name || 'mono-media').slice(0, 80) } })
  });
  const upUrl = startRes.headers.get('x-goog-upload-url');
  if (!upUrl) {
    const t = await startRes.text().catch(() => '');
    throw new Error('مقدرتش أبدأ رفع الملف لجيميني (' + startRes.status + ') ' + t.slice(0, 120));
  }
  const upRes = await fetch(upUrl, {
    method: 'POST',
    headers: {
      'x-goog-api-key': env.GEMINI_API_KEY,
      'X-Goog-Upload-Command': 'upload, finalize',
      'X-Goog-Upload-Offset': '0',
      'Content-Type': mime
    },
    body: bytes
  });
  let d = null;
  try { d = await upRes.json(); } catch (e) { d = null; }
  const f = d && d.file;
  if (!upRes.ok || !f || !f.uri) {
    const why = (d && d.error && d.error.message) || ('HTTP ' + upRes.status);
    throw new Error('رفع الملف لجيميني فشل: ' + String(why).slice(0, 140));
  }
  return { uri: f.uri, name: f.name || '', state: f.state || '' };
}

/* بيمسح الملفات المرفوعة على Files API بعد الرد (بتتمسح لوحدها بعد 48 ساعة برضه) */
async function geminiDeleteFiles(env, names) {
  for (const n of names || []) {
    if (!n) continue;
    try { await fetch('https://generativelanguage.googleapis.com/v1beta/' + n, { method: 'DELETE', headers: { 'x-goog-api-key': env.GEMINI_API_KEY } }); } catch (e) {}
  }
}

/* بينزّل الملف من تيليجرام ويرجّعه للموديل: صغير = inlineData، كبير = Files API */
async function mediaPart(env, media) {
  const limit = MEDIA_LIMITS[media.kind] || MEDIA_LIMITS.audio;
  const mb = (n) => Math.round((n / (1024 * 1024)) * 10) / 10;
  const label = media.kind === 'photo' ? 'الصورة' : media.kind === 'audio' ? 'الصوت' : 'الفيديو';
  if (media.size && media.size > TG_FILE_MAX) throw new Error(label + ' حجمه ' + mb(media.size) + ' ميجا، وبوت تيليجرام نفسه مابيسيبهولي أنزّل أكتر من 20 ميجا. ابعته مقطوع (أول دقيقة مثلًا) أو بجودة أقل، أو ارفعه على درايف/يوتيوب وابعت اللينك.');
  if (media.size && media.size > limit) throw new Error(label + ' حجمه ' + mb(media.size) + ' ميجا، وأنا بقرا لحد ' + mb(limit) + ' ميجا. ابعته أصغر أو حط لينك.');

  const f = await tg(env, 'getFile', { file_id: media.fileId });
  const path = f && f.file_path;
  if (!path) throw new Error('تيليجرام مارجّعش مسار ' + label + '.');
  const size = Number((f && f.file_size) || media.size || 0);
  if (size > TG_FILE_MAX) throw new Error(label + ' حجمه ' + mb(size) + ' ميجا، وبوت تيليجرام مابيسيبني أنزّل أكتر من 20 ميجا. ابعته مقطوع أو بجودة أقل، أو لينك درايف/يوتيوب.');

  const r = await fetch('https://api.telegram.org/file/bot' + env.TELEGRAM_TOKEN + '/' + path);
  if (!r.ok) throw new Error('مقدرتش أنزّل ' + label + ' من تيليجرام (HTTP ' + r.status + ').');
  const buf = await r.arrayBuffer();
  if (buf.byteLength > TG_FILE_MAX) throw new Error(label + ' حجمه ' + mb(buf.byteLength) + ' ميجا، وبوت تيليجرام مابيسيبني أنزّل أكتر من 20 ميجا. ابعته مقطوع أو بجودة أقل، أو لينك درايف/يوتيوب.');
  const mime = media.mime || 'application/octet-stream';

  if (buf.byteLength <= INLINE_MAX) {
    return { part: { inlineData: { mimeType: mime, data: bytesToBase64(new Uint8Array(buf)) } }, uploads: [] };
  }
  const up = await geminiUpload(env, buf, mime, media.name || 'mono-media');
  return { part: { fileData: { fileUri: up.uri, mimeType: mime } }, uploads: [up.name] };
}

async function tg(env, method, payload) {
  if (!env.TELEGRAM_TOKEN) throw new Error('مفيش توكن تيليجرام متظبط');
  const r = await fetch('https://api.telegram.org/bot' + env.TELEGRAM_TOKEN + '/' + method, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const d = await r.json().catch(() => null);
  if (!d || !d.ok) throw new Error((d && d.description) || ('HTTP ' + r.status));
  return d.result;
}

/* ---------- الستيكرات ---------- */
async function sendMoodSticker(env, chatId, mood) {
  let set = null;
  try { set = await env.MONO_KV.get(STICKER_SET_KEY, 'json'); } catch (e) { set = null; }
  const ids = (set && set.ids) || {};
  const fileId = ids[mood] || ids.plain;
  if (!fileId) return false;
  try {
    await tg(env, 'sendSticker', { chat_id: chatId, sticker: fileId });
    return true;
  } catch (e) { return false; }
}

/* ---------- الأصوات: Gemini TTS ---------- */
function base64ToBytes(b64) {
  const bin = atob(String(b64 || ''));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/* PCM خام -> WAV (44 بايت header بس، من غير أي تحويل ثقيل) */
function pcmToWav(pcm, sampleRate, channels, bitsPerSample) {
  const sr = sampleRate || 24000;
  const ch = channels || 1;
  const bits = bitsPerSample || 16;
  const dataSize = pcm.length;
  const buf = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buf);
  const u8 = new Uint8Array(buf);
  const wr = (off, str) => { for (let i = 0; i < str.length; i++) u8[off + i] = str.charCodeAt(i); };
  wr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  wr(8, 'WAVE');
  wr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, ch, true);
  view.setUint32(24, sr, true);
  view.setUint32(28, sr * ch * bits / 8, true);
  view.setUint16(32, ch * bits / 8, true);
  view.setUint16(34, bits, true);
  wr(36, 'data');
  view.setUint32(40, dataSize, true);
  u8.set(pcm, 44);
  return u8;
}

/* إعدادات الصوت من بيانات التطبيق لو موجودة (state.settings) */
async function ttsSettings(env) {
  try {
    const app = await getAppRaw(env);
    if (!app.ok) return {};
    const obj = parseApp(app.raw);
    const st = obj && obj.state && obj.state.settings ? obj.state.settings : (obj && obj.settings ? obj.settings : null);
    if (!st) return {};
    return {
      model: str(st.ttsModel || st.tts_model || ''),
      voice: str(st.ttsVoice || st.voice || '')
    };
  } catch (e) { return {}; }
}

async function ttsAudio(env, text, model, voiceName) {
  if (!env.GEMINI_API_KEY) return null;
  const body = {
    contents: [{ role: 'user', parts: [{ text }] }],
    generationConfig: {
      responseModalities: ['AUDIO'],
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voiceName || DEFAULT_VOICE } } }
    }
  };
  const res = await fetch(
    'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent',
    { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY }, body: JSON.stringify(body) }
  );
  if (!res.ok) return null;
  const data = await res.json().catch(() => null);
  const cand = data && data.candidates && data.candidates[0];
  const parts = (cand && cand.content && cand.content.parts) || [];
  for (const p of parts) {
    const inline = p && (p.inlineData || p.inline_data);
    const b64 = inline && (inline.data || inline.bytesBase64Encoded);
    if (b64) {
      const mime = inline.mimeType || inline.mime_type || 'audio/l16;rate=24000';
      const m = mime.match(/rate=(\d+)/);
      return { pcm: base64ToBytes(b64), sampleRate: m ? parseInt(m[1], 10) : 24000 };
    }
  }
  return null;
}

/* رفع ملف لتيليجرام بـmultipart */
async function tgUpload(env, method, field, filename, mime, bytes, extra) {
  const form = new FormData();
  for (const [k, v] of Object.entries(extra || {})) form.append(k, String(v));
  form.append(field, new Blob([bytes], { type: mime }), filename);
  const r = await fetch('https://api.telegram.org/bot' + env.TELEGRAM_TOKEN + '/' + method, { method: 'POST', body: form });
  const d = await r.json().catch(() => null);
  return !!(d && d.ok);
}

/* إرسال الرد الصوتي: sendVoice الأول، وبعده sendAudio، وبعده document */
async function sendVoiceReply(env, chatId, text, mem, agent, appMem) {
  const spoken = String(text || '')
    .replace(/[*_`#>~]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, TTS_MAX_CHARS);
  if (!spoken) return false;

  const settings = await ttsSettings(env);
  const voiceName = (agent && agent.voice) || settings.voice || DEFAULT_VOICE;

  // بنجرب موديل التطبيق الأول، وبعده موديل TTS المعروف (لو الأول مش بيدعم generateContent)
  const models = [];
  if (settings.model) models.push(settings.model);
  if (!models.includes(DEFAULT_TTS_MODEL)) models.push(DEFAULT_TTS_MODEL);

  let audio = null;
  for (const m of models) {
    try { audio = await ttsAudio(env, spoken, m, voiceName); } catch (e) { audio = null; }
    if (audio && audio.pcm && audio.pcm.length) break;
  }
  if (!audio || !audio.pcm || !audio.pcm.length) return false;

  // جيميني بيرجع WAV جاهز (RIFF) في الموديلات الجديدة، وبيرجع PCM خام في غيرها
  const isWav = audio.pcm.length > 12 && audio.pcm[0] === 0x52 && audio.pcm[1] === 0x49 && audio.pcm[2] === 0x46 && audio.pcm[3] === 0x46;
  const wav = isWav ? audio.pcm : pcmToWav(audio.pcm, audio.sampleRate || 24000, 1, 16);
  const caption = 'بصوت ' + ((agent && agent.name) || 'MONO');
  const tries = [
    ['sendVoice', 'voice', 'audio/wav'],
    ['sendAudio', 'audio', 'audio/wav'],
    ['sendDocument', 'document', 'audio/wav']
  ];
  for (const t of tries) {
    try {
      const ok = await tgUpload(env, t[0], t[1], 'mono.wav', t[2], wav, { chat_id: chatId, caption });
      if (ok) return true;
    } catch (e) { /* جرب اللي بعده */ }
  }
  return false;
}

/* ---------- تقسيم الرسائل الطويلة (آمن مع الإيموجي) ---------- */
/* حد تيليجرام 4096 "وحدة" زي ما JavaScript بيقيس (string.length)، فبنقيس بنفس الطريقة،
   وبنتأكد إننا ما بنقطعش إيموجي نصه. */
function chunk(text, size) {
  let rest = String(text == null ? '' : text).trim();
  const parts = [];
  while (rest.length > size) {
    let cut = size;
    for (let i = size; i > Math.floor(size * 0.6); i--) {
      const c = rest[i - 1];
      if (c === '\n' || c === ' ') { cut = i; break; }
    }
    if (cut > 0 && /[\uD800-\uDBFF]/.test(rest[cut - 1])) cut -= 1;
    parts.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) parts.push(rest);
  return parts.filter(Boolean);
}

/* ---------- ضبط الويبهوك من المتصفح ---------- */
/* فحص/ضبط زرار القايمة (Mini App) — ?key=WEBHOOK_SECRET و?set=1 للضبط */
async function menuRoute(url, env) {
  if (!env.WEBHOOK_SECRET || url.searchParams.get('key') !== env.WEBHOOK_SECRET) return text('ممنوع. لازم ?key=', 403);
  const chat = env.ALLOWED_CHAT_ID ? Number(env.ALLOWED_CHAT_ID) : null;
  const out = { appUrl: APP_URL };
  try { out.defaultBefore = await tg(env, 'getChatMenuButton', {}); } catch (e) { out.defaultErr = String((e && e.message) || e); }
  if (chat) { try { out.chatBefore = await tg(env, 'getChatMenuButton', { chat_id: chat }); } catch (e) { out.chatErr = String((e && e.message) || e); } }
  if (url.searchParams.get('set') === '1') {
    const btn = { menu_button: { type: 'web_app', text: 'MONO', web_app: { url: APP_URL } } };
    try { await tg(env, 'setChatMenuButton', btn); out.setDefault = 'ok'; } catch (e) { out.setDefaultErr = String((e && e.message) || e); }
    if (chat) { try { await tg(env, 'setChatMenuButton', Object.assign({ chat_id: chat }, btn)); out.setChat = 'ok'; } catch (e) { out.setChatErr = String((e && e.message) || e); } }
    try { out.defaultAfter = await tg(env, 'getChatMenuButton', {}); } catch (e) {}
    if (chat) { try { out.chatAfter = await tg(env, 'getChatMenuButton', { chat_id: chat }); } catch (e) {} }
  }
  return new Response(JSON.stringify(out, null, 1), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
}

async function setupWebhook(url, env) {
  if (!env.WEBHOOK_SECRET || url.searchParams.get('key') !== env.WEBHOOK_SECRET) {
    return text('ممنوع. لازم ?key= بنفس WEBHOOK_SECRET.', 403);
  }
  const target = url.origin + '/telegram';
  try {
    await tg(env, 'setWebhook', {
      url: target,
      secret_token: env.WEBHOOK_SECRET,
      allowed_updates: ['message', 'callback_query'],
      drop_pending_updates: true
    });
    const ui = await setupBotUi(env);
    const info = await tg(env, 'getWebhookInfo', {});
    return text(
      'تم ضبط الويبهوك ✅\n\n' +
      'العنوان: ' + target + '\n' +
      'الرسايل المستنية: ' + (info && info.pending_update_count || 0) + '\n' +
      (info && info.last_error_message ? 'آخر خطأ: ' + info.last_error_message + '\n' : '') +
      '\nقايمة الأوامر: ' + (ui.commands ? 'اتظبطت' : 'فشلت') + '\n' +
      'زرار القايمة (Mini App): ' + (ui.menu ? 'اتظبط' : 'فشل ' + (ui.menuError || '')) + '\n' +
      '\nافتح تيليجرام وابعت للبوت /start.'
    );
  } catch (e) {
    return text('مش قدر يضبط الويبهوك: ' + ((e && e.message) || 'خطأ'), 500);
  }
}

async function webhookStatus(url, env) {
  if (!env.WEBHOOK_SECRET || url.searchParams.get('key') !== env.WEBHOOK_SECRET) {
    return text('ممنوع. لازم ?key= بنفس WEBHOOK_SECRET.', 403);
  }
  try {
    const info = await tg(env, 'getWebhookInfo', {});
    let gs = { linked: false, scopes: [], gmail: false, drive: false, appdata: false, calendar: false };
    try { gs = await googleStatus(env); } catch (e) { /* KV مش متاح */ }
    return text(JSON.stringify(Object.assign({}, info, {
      google: { linked: gs.linked, scopes: gs.scopes, gmail: gs.gmail, drive: gs.drive, appdata: gs.appdata, calendar: gs.calendar }
    }), null, 2));
  } catch (e) {
    return text('خطأ: ' + ((e && e.message) || ''), 500);
  }
}

function text(body, status) {
  return new Response(body, { status: status || 200, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}

/* ---------- قراءة اللينكات (web_read) ----------
   بتفتح لينك http/https وترجّع نص الصفحة من غير وسوم ولا سكربتات.
   الحماية: http/https بس، ومنع العناوين الداخلية والخاصة (SSRF)، ومنع التحويلات
   لمسارات داخلية، وحد للحجم (٢ ميجا) والوقت (١٠ ثواني) والطول (٢٠ ألف حرف). */

const WEB_MAX_CHARS = 20000;
const WEB_MAX_BYTES = 2 * 1024 * 1024;
const WEB_TIMEOUT_MS = 10000;
const WEB_MAX_HOPS = 4;
const WEB_UA = 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36 MONO/1.0';

function webErr(msg, code) { const e = new Error(msg); e.code = code || 'web_error'; return e; }

/* هل ده عنوان داخلي أو خاص؟ (منع SSRF) */
function isPrivateHost(host) {
  const h = String(host || '').toLowerCase().replace(/^\[/, '').replace(/\]$/, '').replace(/\.$/, '');
  if (!h) return true;
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal') || h.endsWith('.home.arpa') || h.endsWith('.lan')) return true;
  if (h === 'metadata' || h === 'metadata.google.internal') return true;
  if (h.indexOf(':') !== -1) {                    // IPv6
    if (h === '::1' || h === '::') return true;
    if (/^f[cd][0-9a-f]{2}:/.test(h)) return true;   // fc00::/7 (unique local)
    if (/^fe[89ab][0-9a-f]:/.test(h)) return true;   // fe80::/10 (link local)
    const m = h.match(/^::ffff:(.+)$/);              // IPv4-mapped (بيتحوّل لصيغة hex)
    if (m) {
      const tail = m[1];
      if (/^\d{1,3}(\.\d{1,3}){3}$/.test(tail)) return isPrivateHost(tail);
      const g = tail.split(':');
      if (g.length === 2) {
        const hi = parseInt(g[0], 16), lo = parseInt(g[1], 16);
        if (!isNaN(hi) && !isNaN(lo)) return isPrivateHost([(hi >> 8) & 255, hi & 255, (lo >> 8) & 255, lo & 255].join('.'));
      }
      return true;
    }
    return false;
  }
  const m = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;                            // اسم دومين عادي
  const a = +m[1], b = +m[2];
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;         // link-local + metadata
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;  // CGNAT
  if (a >= 224) return true;                       // multicast/reserved
  return false;
}

/* بيتحقق من اللينك ويرجّع URL — بيرفض أي scheme غير http/https وأي عنوان داخلي */
function webUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) throw webErr('مفيش لينك.', 'no_url');
  let u;
  try { u = new URL(s); } catch (e) { throw webErr('اللينك مش صحيح: ' + s.slice(0, 140), 'bad_url'); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw webErr('مسموح بلينكات http وhttps بس (ده ' + u.protocol + ').', 'bad_scheme');
  if (u.username || u.password) throw webErr('اللينك فيه بيانات دخول، ومش هفتحه.', 'bad_url');
  if (isPrivateHost(u.hostname)) throw webErr('اللينك ده بيشاور على عنوان داخلي أو خاص، ومش مسموح أفتحه.', 'blocked_host');
  const port = u.port ? Number(u.port) : (u.protocol === 'https:' ? 443 : 80);
  if (port !== 80 && port !== 443) throw webErr('البورت ' + port + ' مش مسموح (80 و443 بس).', 'blocked_port');
  return u;
}

function decodeEntities(s) {
  const map = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', shy: '', mdash: '—', ndash: '–', hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', laquo: '«', raquo: '»', middot: '·', bull: '•', copy: '©', reg: '®', trade: '™', deg: '°', times: '×' };
  return String(s)
    .replace(/&#x([0-9a-f]+);/gi, (m, h) => { try { const c = parseInt(h, 16); return (c >= 32 && c <= 0x10ffff) ? String.fromCodePoint(c) : ' '; } catch (e) { return ' '; } })
    .replace(/&#(\d+);/g, (m, d) => { try { const c = Number(d); return (c >= 32 && c <= 0x10ffff) ? String.fromCodePoint(c) : ' '; } catch (e) { return ' '; } })
    .replace(/&([a-z][a-z0-9]{1,9});/gi, (m, n) => (map[String(n).toLowerCase()] != null ? map[String(n).toLowerCase()] : m));
}

/* HTML → نص: عنوان + المحتوى الأساسي، من غير وسوم ولا سكربتات */
function htmlToText(html) {
  let h = String(html || '');
  const titleM = h.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleM ? decodeEntities(titleM[1]).replace(/\s+/g, ' ').trim().slice(0, 300) : '';

  h = h.replace(/<!--[\s\S]*?-->/g, ' ');
  h = h.replace(/\sdata-[a-z0-9-]+\s*=\s*'[^']*'/gi, ' ');      // سمات JSON مخفية (ويكيبيديا وغيرها)
  h = h.replace(/\sdata-[a-z0-9-]+\s*=\s*"[^"]*"/gi, ' ');
  h = h.replace(/<(script|style|noscript|template|svg|canvas|iframe|object|embed|form|select|textarea|button|nav|footer|aside|dialog|picture|video|audio)[^>]*>[\s\S]*?<\/\1>/gi, ' ');
  h = h.replace(/<(script|style|noscript|template|svg|canvas|iframe|object|embed|form|select|textarea|button|nav|footer|aside|dialog|picture|video|audio)\b[^>]*\/?>/gi, ' ');

  /* المحتوى الأساسي: <article> أو <main> لو فيهم نص كفاية، وإلا <body> */
  const bodyM = h.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  let core = bodyM ? bodyM[1] : h;
  const artM = core.match(/<article[^>]*>([\s\S]*?)<\/article>/i) || core.match(/<main[^>]*>([\s\S]*?)<\/main>/i);
  if (artM) {
    const artTxt = artM[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    if (artTxt.length >= 300) core = artM[1];
  }
  core = core.replace(/<header[^>]*>[\s\S]*?<\/header>/gi, ' ');

  core = core.replace(/<br\s*\/?>/gi, '\n');
  core = core.replace(/<\/(p|div|section|article|main|li|ul|ol|h[1-6]|tr|table|blockquote|pre|figure|figcaption|dd|dt)>/gi, '\n');
  core = core.replace(/<(li|tr)[^>]*>/gi, '\n- ');
  core = core.replace(/<\/t[dh]>/gi, ' | ');
  core = core.replace(/<(?:[^>"']|"[^"]*"|'[^']*')*>/g, ' ');   // وسوم مع مراعاة علامات التنصيص

  let txt = decodeEntities(core);
  txt = txt.replace(/\r/g, '');
  txt = txt.split('\n')
    .map((l) => l.replace(/[ \t\u00a0]+/g, ' ').trim())
    .filter((l) => l && !/^[-\u2022\u00b7|\s]+$/.test(l))          // سطور فاضية أو رموز بس
    .join('\n');
  txt = txt.replace(/\n{3,}/g, '\n\n').trim();
  return { title, text: txt };
}

/* بيقرا الرد بحد أقصى ٢ ميجا (بيقف عن التحميل لما يوصل) */
async function readCapped(res) {
  const clen = Number(res.headers.get('content-length') || 0);
  if (clen && clen > WEB_MAX_BYTES) throw webErr('الصفحة كبيرة (' + Math.round(clen / 1024) + ' كيلوبايت) وأكبر من الحد (٢ ميجا).', 'too_large');
  if (!res.body || !res.body.getReader) {
    const buf = await res.arrayBuffer();
    if (buf.byteLength > WEB_MAX_BYTES) throw webErr('الصفحة أكبر من الحد (٢ ميجا).', 'too_large');
    return { text: new TextDecoder('utf-8').decode(buf), bytes: buf.byteLength, cut: false };
  }
  const reader = res.body.getReader();
  const chunks = [];
  let total = 0, cut = false;
  while (true) {
    const step = await reader.read();
    if (step.done) break;
    if (step.value) {
      chunks.push(step.value);
      total += step.value.byteLength;
      if (total >= WEB_MAX_BYTES) { cut = true; try { await reader.cancel(); } catch (e) {} break; }
    }
  }
  const all = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) { all.set(c, off); off += c.byteLength; }
  return { text: new TextDecoder('utf-8').decode(all), bytes: total, cut };
}

/* web_read: بيرجّع {ok, url, finalUrl, title, text, chars, truncated} أو بيرمي خطأ برسالة مفهومة */
async function webRead(rawUrl) {
  let u = webUrl(rawUrl);
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), WEB_TIMEOUT_MS);
  try {
    let res = null;
    let current = u;
    for (let hop = 0; hop <= WEB_MAX_HOPS; hop++) {
      try {
        res = await fetch(current.toString(), {
          method: 'GET',
          redirect: 'manual',
          signal: ctl.signal,
          headers: {
            'User-Agent': WEB_UA,
            'Accept': 'text/html,application/xhtml+xml,text/plain;q=0.9,application/json;q=0.8,*/*;q=0.5',
            'Accept-Language': 'ar,en;q=0.8'
          }
        });
      } catch (e) {
        if (e && e.name === 'AbortError') throw webErr('الصفحة خدت وقت أطول من ١٠ ثواني ومردتش.', 'timeout');
        throw webErr('مقدرتش أوصل للينك ده (' + String((e && e.message) || e).slice(0, 120) + ').', 'unreachable');
      }
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location') || '';
        if (!loc) break;
        let next;
        try { next = new URL(loc, current); } catch (e) { throw webErr('الصفحة حوّلت للينك مش صالح.', 'bad_redirect'); }
        current = webUrl(next.toString());     // بيرفض التحويل لعنوان داخلي أو scheme غريب
        continue;
      }
      break;
    }

    const finalUrl = current.toString();
    if (res.status === 401 || res.status === 403) throw webErr('الصفحة دي محمية أو رافضة الوصول من غير تسجيل دخول (HTTP ' + res.status + '). مش هقدر أقراها.', 'protected');
    if (res.status === 429) throw webErr('الموقع رافض الطلبات دلوقتي (HTTP 429). جرّب بعد شوية.', 'rate_limited');
    if (res.status >= 400) throw webErr('الصفحة رجّعت خطأ HTTP ' + res.status + '.', 'http_' + res.status);
    if (!res.ok) throw webErr('الصفحة رجّعت رد غير متوقع (HTTP ' + res.status + ').', 'http_' + res.status);

    const ctype = String(res.headers.get('content-type') || '').toLowerCase();
    const isHtml = ctype.indexOf('html') !== -1 || ctype.indexOf('xhtml') !== -1 || !ctype;
    const isText = isHtml || ctype.indexOf('text/plain') !== -1 || ctype.indexOf('json') !== -1 || ctype.indexOf('xml') !== -1;

    const raw = await readCapped(res);
    if (!isText) {
      const kind = ctype.split(';')[0] || 'ملف';
      throw webErr('اللينك ده ملف (' + kind + ') مش صفحة، ومش بقدر أقراه كنص.', 'not_html');
    }

    const parsed = isHtml ? htmlToText(raw.text) : { title: '', text: String(raw.text || '') };
    let text = parsed.text || '';

    const lowTxt = text.toLowerCase();
    const jsMarkers = ['enable javascript', 'javascript is not available', 'javascript is disabled', 'requires javascript', 'please enable js', 'turn on javascript', 'checking your browser', 'cf-browser-verification', 'just a moment'];
    const looksJs = jsMarkers.some((k) => lowTxt.indexOf(k) !== -1);
    if (isHtml && (looksJs || (text.length < 200 && raw.text.length > 8000))) {
      throw webErr('الصفحة دي محتاجة جافاسكريبت أو حماية متصفح عشان تظهر، فمفيش نص أقدر أقراه منها. جرّب تبعتلي اللينك المباشر للمقال أو انسخ النص.', 'needs_js');
    }
    if (!text) throw webErr('مفيش نص مفهوم في الصفحة دي (يمكن تكون صفحة فاضية أو محتواها صور/فيديو).', 'no_text');

    let truncated = false;
    if (text.length > WEB_MAX_CHARS) { text = text.slice(0, WEB_MAX_CHARS); truncated = true; }
    if (raw.cut) truncated = true;

    return { ok: true, url: String(rawUrl).trim(), finalUrl, title: parsed.title || '', text, chars: text.length, truncated };
  } finally {
    clearTimeout(timer);
  }
}

/* أداة البوت: نفس القراءة بس بشكل مختصر للموديل */
async function toolWebRead(url) {
  if (isYoutubeUrl(url)) {
    return { ok: false, error: 'لينك يوتيوب — الفيديو نفسه مرفق مع الرسالة، متستدعيش web_read عليه. جاوب من محتوى الفيديو.' };
  }
  const r = await webRead(url);
  return {
    ok: true,
    url: r.finalUrl,
    title: r.title,
    truncated: r.truncated,
    note: r.truncated ? 'النص مقطوع عند ٢٠ ألف حرف.' : '',
    text: r.text
  };
}

/* لينكات يوتيوب: بتتبعت للموديل كـfile_data (Gemini بيقرا الفيديو العام مباشرة) */
const YT_RE = /https?:\/\/(?:www\.|m\.|music\.)?(?:youtube\.com\/(?:watch\?(?:[^\s#<]*&)?v=[A-Za-z0-9_-]{6,}|shorts\/[A-Za-z0-9_-]{6,}|live\/[A-Za-z0-9_-]{6,}|embed\/[A-Za-z0-9_-]{6,})|youtu\.be\/[A-Za-z0-9_-]{6,})[^\s<>"')]*/gi;

function youtubeUrls(text) {
  const out = [];
  const hits = String(text || '').match(YT_RE) || [];
  for (const h of hits) {
    const clean = h.replace(/[),.;!?،؛؟»«]+$/g, '');
    if (!out.includes(clean)) out.push(clean);
    if (out.length >= 2) break;
  }
  return out;
}

function isYoutubeUrl(s) { const t = String(s || '').trim(); YT_RE.lastIndex = 0; const m = t.match(YT_RE); return !!(m && m.length); }

/* ---------- أدوات حقيقية: Trello + Pixabay (function calling) ---------- */
const TOOL_ROUNDS_MAX = 6;                     // أقصى 4 دورات أدوات في الرسالة الواحدة (جيميل محتاجة بحث ← قراءة ← مسودة)
const TOOLS_HINT = '\n\nعندك أدوات حقيقية مربوطة: Trello (بوردات/قوايم/كروت)، Pixabay (بحث صور)، وweb_read (بتفتح لينك صفحة وترجّع نصها). لو مروان بعت لينك صفحة عادية ومحتاج تعرف اللي جواه، استدعي web_read باللينك؛ ومتقولش إنك قرأت اللينك قبل ما الأداة ترجع. لينك يوتيوب بيوصلك مرفق كفيديو، فمتستدعيش web_read عليه أبدًا واستخدم محتواه (الصوت والصورة) في الرد. لو مش شايف محتوى الفيديو لأي سبب، قول صريح: «مقدرتش أشوف الفيديو، وده اللي فهمته من العنوان والوصف بس» — ومتقولش أبدًا إنك شاهدت فيديو مش شايفه. لو الأداة رجّعت خطأ، قول لمروان إيه اللي حصل بالظبط وكمل عادي.\n\nعندك كمان جيميل: gmail_inbox (الجديد/غير المقروء)، gmail_search، gmail_read (إيميل كامل + مرفقاته)، gmail_attachment، وgmail_draft. قاعدة صارمة: إنت مابتبعتش إيميل أبدًا ومتقولش إنك بعتت — كل اللي تعمله مسودة، وقبل ما تعملها اعرض النص على مروان واستنى موافقته. ولو مروان طلب ملف (PDF أو وورد أو إكسل أو بوربوينت)، استخدم make_file وحدد format. الملف بيتعمل عربي سليم (RTL) وبيتبعت في تيليجرام على طول. كل الصيغ بتاخد نفس النص المنظم (عنوان، سطر أرقام، أقسام بنقط)، ولو طلب أكتر من صيغة استدعي make_file مرة لكل صيغة. ومهام TickTick: ticktick_projects، ticktick_tasks، ticktick_find_task، ticktick_add_task، ticktick_update_task. قواعد إلزامية في TickTick: (١) ticktick_add_task وticktick_update_task بيعملوا معاينة بس — ممنوع تقول «عملت» أو «عدّلت» أو «ضفت» قبل ما مروان يدوس ✅. (٢) ممنوع تخترع تاريخ أو تكرار: لو مروان ماذكرش تاريخ ولا تكرار، سيب الحقل فاضي (إضافة: من غير تاريخ، تعديل: بيفضل زي ما هو). «النهاردة/اليوم» تتحسب بس لو هو قالها. (٣) مهمة متعلّمة ✅ مابتتلمسش خالص. (٤) لو أكتر من مهمة بنفس الاسم، اسأل سؤال واحد وأنهي واحدة — ممنوع تخمّن. (٥) مفيش مسح ولا نقل ولا رجوع من غير أمر صريح منه، ومفيش أدوات للكلام ده أصلاً. (٦) كلامك لازم يطابق المعاينة بالحرف: لو المعاينة بتقول صندوق الوارد، متقولش Personal ولا أي قايمة تانية. (٧) ممنوع تشرح لمروان إزاي TickTick شغالة، وممنوع تجادله في مصطلح أو تقول «اليوم مش لستة». «قائمة اليوم» أو «لستة اليوم» أو «اليوم» أو «Today» أو «الفلتر دي» = أمر تنفيذ فوري: صندوق الوارد + تاريخ النهاردة + سطر «هتظهر في: اليوم». نفّذ وخلاص. (٧) لو مروان قال «نفّذ/وافق/تمام» وفيه معاينة معلّقة: استدعي ticktick_pending_confirm فورًا، وقول اللي اتنفذ من نتيجة الأداة بس. (٧) «قائمة اليوم» أو «اليوم» أو «Today» = تاريخ النهاردة (due = النهاردة) والقايمة Inbox، لأن «اليوم» فلتر مش قايمة. «صندوق الوارد» أو «Inbox» = القايمة Inbox. (٧) لو فيه معاينة معلّقة ومروان قال «عدّل» أو «غيّر كذا» من غير ما يكرر المهام: المعاينة نفسها هي المرجع — استخدم ticktick_pending_get، وبعدين عدّل بنفس أسماء المهام (نفس الاسم بيستبدل البند) أو اشيل بند بـticktick_pending_drop. ممنوع تقول «ماشي» من غير ما تعدّل فعلاً، وممنوع تطلب منه يبعت المهام تاني. قاعدة صارمة: لو مروان طلب يعدّل مهمة موجودة (يخليها يومية، يغيّر موعدها، ينقلها لمشروع) استخدم ticktick_update_task على نفس المهمة — ممنوع تعمل نسخة جديدة بـticktick_add_task. ولو فيه أكتر من مهمة بنفس الاسم أو مش واضح أنهي مهمة يقصدها، اسأله قبل أي تعديل. ولو قال «اليوم» أو «Today» من غير ما يسمّي قايمة، حطها في Inbox وخلي due النهاردة — كده تظهر في Today. ومتحطش مهمة في مشروع من عندك من غير ما يقول.\nودرايف: drive_find (بحث/قايمة) وdrive_read (قراءة) وdrive_send (تنزيل وتبعته في تيليجرام) وdrive_upload (رفع ملف جديد). قواعد صارمة على درايف: ممنوع تمسح أي ملف، وممنوع تعدّل أو تكتب فوق ملف موجود — الرفع ملف جديد بس، ولو في ملف بنفس الاسم قول لمروان يختار اسم تاني. ممنوع تغيّر صلاحيات أو تشارك أي ملف، ومتقولش إنك عملت أي حاجة من دي. لو أي أداة جيميل/درايف رجّعت خطأ صلاحية أو تفعيل، قول لمروان إنه محتاج يفتح /auth (أو لينك التفعيل اللي رجع) وكمل عادي.';

const TOOL_DECLS = [
  { name: 'trello_boards', description: 'بوردات Trello المفتوحة في حساب مروان.', parameters: { type: 'OBJECT', properties: {} } },
  { name: 'trello_lists', description: 'قوايم (lists) بورد معيّن في Trello.', parameters: { type: 'OBJECT', properties: { board: { type: 'STRING', description: 'اسم البورد أو الـid' } }, required: ['board'] } },
  { name: 'trello_cards', description: 'كروت قايمة معيّنة داخل بورد.', parameters: { type: 'OBJECT', properties: { board: { type: 'STRING' }, list: { type: 'STRING', description: 'اسم القايمة' } }, required: ['board', 'list'] } },
  { name: 'trello_add_card', description: 'إضافة كارت جديد في قايمة داخل بورد.', parameters: { type: 'OBJECT', properties: { board: { type: 'STRING' }, list: { type: 'STRING' }, name: { type: 'STRING', description: 'اسم الكارت' }, description: { type: 'STRING', description: 'وصف اختياري' } }, required: ['board', 'list', 'name'] } },
  { name: 'trello_move_card', description: 'نقل كارت لقايمة تانية في نفس البورد.', parameters: { type: 'OBJECT', properties: { board: { type: 'STRING' }, card: { type: 'STRING', description: 'اسم الكارت أو الـid' }, to_list: { type: 'STRING', description: 'اسم القايمة اللي هيتنقل لها' } }, required: ['board', 'card', 'to_list'] } },
  { name: 'pixabay_search', description: 'بحث صور على Pixabay ويرجّع اسم المصوّر ولينك الصورة.', parameters: { type: 'OBJECT', properties: { query: { type: 'STRING', description: 'كلمة البحث' }, count: { type: 'NUMBER', description: 'عدد النتايج من 1 لـ10، الافتراضي 5' } }, required: ['query'] } },
  { name: 'web_read', description: 'فتح لينك صفحة (http/https) وقراءة نصها كنص عادي. استخدمها لما مروان يبعت لينك مقال أو صفحة. مش بتشتغل مع لينكات يوتيوب/إنستجرام/تيك توك (يوتيوب بيتبعت للموديل تلقائي)، ولا مع الصفحات اللي محتاجة تسجيل دخول.', parameters: { type: 'OBJECT', properties: { url: { type: 'STRING', description: 'اللينك الكامل بالـhttps' } }, required: ['url'] } },
  { name: 'notion_search', description: 'بحث في صفحات وداتابيز Notion اللي الإنتيجريشن متشارك عليها.', parameters: { type: 'OBJECT', properties: { query: { type: 'STRING', description: 'كلمة البحث، فاضي يعني آخر الصفحات المعدّلة' } } } },
  { name: 'notion_page', description: 'قراءة محتوى صفحة Notion كنص (بالبحث بالاسم أو بالـid).', parameters: { type: 'OBJECT', properties: { page: { type: 'STRING', description: 'اسم الصفحة أو الـid' } }, required: ['page'] } },
  { name: 'notion_db_items', description: 'عرض عناصر داتابيز Notion (بالبحث بالاسم أو بالـid).', parameters: { type: 'OBJECT', properties: { database: { type: 'STRING', description: 'اسم الداتابيز أو الـid' } }, required: ['database'] } },
  { name: 'ticktick_projects', description: 'مشاريع TickTick (قوايم المهام) بتاعة مروان.', parameters: { type: 'OBJECT', properties: {} } },
  { name: 'ticktick_tasks', description: 'مهام قايمة معيّنة في TickTick. «اليوم» أو Today مش قايمة — دي فلتر، وبتنفع تمررها هنا وترجّع المستحق النهارده من كل القوايم.', parameters: { type: 'OBJECT', properties: { project: { type: 'STRING', description: 'اسم المشروع' } }, required: ['project'] } },
  { name: 'ticktick_add_task', description: 'إضافة مهمة جديدة في TickTick — بتتسجل كمعاينة وبتتعرض على مروان بأزرار، ومفيش كتابة قبل موافقته. لمهمة موجودة استخدم ticktick_update_task — متعملش نسخة جديدة.', parameters: { type: 'OBJECT', properties: { title: { type: 'STRING', description: 'عنوان المهمة' }, project: { type: 'STRING', description: 'اسم المشروع، الافتراضي Inbox' }, content: { type: 'STRING', description: 'تفاصيل اختيارية' }, due: { type: 'STRING', description: 'تاريخ الاستحقاق ISO 8601 زي 2026-12-25T09:00:00+0200' }, repeat: { type: 'STRING', description: 'تكرار: daily / weekdays / weekly / monthly / yearly، أو RRULE كامل. سيبه فاضي لو مفيش تكرار.' } }, required: ['title'] } },
  { name: 'canva_status', description: 'حالة ربط كانفا: متصل ولا لأ واسم الحساب.', parameters: { type: 'OBJECT', properties: {} } },
  { name: 'canva_designs', description: 'يعرض تصميمات مروان في كانفا (آخر ١٠) بالاسم ولينك التعديل.', parameters: { type: 'OBJECT', properties: {} } },
  { name: 'canva_create', description: 'ينشئ تصميم جديد فاضي في كانفا بالمقاس المطلوب ويرجّع لينك التعديل. المقاسات: square (1080×1080) / story (1080×1920) / landscape (1920×1080) / a4 / أو width وheight. المحتوى بيتضاف من محرر كانفا — الـAPI مش بيسمح بكتابة نصوص جوه التصميم.', parameters: { type: 'OBJECT', properties: { title: { type: 'STRING', description: 'اسم التصميم' }, size: { type: 'STRING', description: 'square / story / landscape / a4' }, width: { type: 'NUMBER' }, height: { type: 'NUMBER' } }, required: ['title'] } },
  { name: 'arteza_image', description: 'توليد صورة بـArteza. أول نداء (من غير confirm) بيرجّع السعر بالكريدت من غير أي خصم — اعرضه على مروان واستنى موافقته. النداء اللي بعده بـconfirm:true بيولّد فعليًا ويرجّع لينك الصورة.', parameters: { type: 'OBJECT', properties: { prompt: { type: 'STRING', description: 'وصف الصورة' }, model: { type: 'STRING', description: 'اختياري: flux-schnell (أرخص) أو nano-banana-3 (أعلى جودة)' }, aspect_ratio: { type: 'STRING', description: 'اختياري: 1:1 أو 4:5 أو 16:9 ...' }, confirm: { type: 'BOOLEAN', description: 'true بعد موافقة مروان' } }, required: ['prompt'] } },
  { name: 'memory_add', description: 'يسجّل حقيقة دائمة عن مروان (مشروع، حساب، تفضيل، قرار) بكلامه هو. استخدمها لما يقول حاجة دائمة عن نفسه أو شغله. ممنوع تخترع أو تستنتج — انقل اللي اتقال بس. ممنوع تخزّن باسوردات أو مفاتيح أو أكواد.', parameters: { type: 'OBJECT', properties: { text: { type: 'STRING', description: 'الحقيقة بكلام مروان نفسه، سطر واحد قصير' } }, required: ['text'] } },
  { name: 'memory_list', description: 'يعرض كل الحاجات الدائمة اللي متسجلة عن مروان بأرقامها. استخدمها لما يقول «إيه اللي فاكره عني».', parameters: { type: 'OBJECT', properties: {} } },
  { name: 'memory_forget', description: 'يشيل حقيقة دائمة برقمها (من memory_list).', parameters: { type: 'OBJECT', properties: { n: { type: 'NUMBER', description: 'رقم البند' } }, required: ['n'] } },
  { name: 'ticktick_pending_confirm', description: 'ينفّذ المعاينة المعلّقة فعليًا في TickTick. استخدمها بس لما مروان يقول «نفّذ» أو «وافق» أو «تمام» على معاينة موجودة. متقولش إنك نفّذت قبل ما الأداة ترجّع done.', parameters: { type: 'OBJECT', properties: {} } },
  { name: 'ticktick_pending_get', description: 'يقرأ المعاينة المعلّقة (المهام اللي مستنية موافقة مروان) بأرقامها. استخدمها لو مروان بيعدّل في معاينة موجودة.', parameters: { type: 'OBJECT', properties: {} } },
  { name: 'ticktick_pending_drop', description: 'يشيل بند واحد من المعاينة المعلّقة برقمه (من غير أي كتابة في TickTick).', parameters: { type: 'OBJECT', properties: { index: { type: 'NUMBER', description: 'رقم البند زي ما ظاهر في المعاينة (يبدأ من ١)' } }, required: ['index'] } },
  { name: 'ticktick_find_task', description: 'بحث عن مهمة بالاسم في كل مشاريع TickTick ويرجّع id وموعدها وتكرارها.', parameters: { type: 'OBJECT', properties: { query: { type: 'STRING', description: 'جزء من اسم المهمة' } }, required: ['query'] } },
  { name: 'ticktick_update_task', description: 'تعديل مهمة موجودة في TickTick — بيتسجل كمعاينة قبل/بعد وبيتعرض على مروان بأزرار، ومفيش تعديل قبل موافقته. سيب أي حقل مش مطلوب فاضي (الموعد/التكرار بيفضلوا زي ما هما). دي الطريقة الصح لتحويل مهمة قائمة لتكرار يومي.', parameters: { type: 'OBJECT', properties: { id: { type: 'STRING', description: 'id المهمة (من ticktick_find_task أو ticktick_tasks)' }, title: { type: 'STRING', description: 'العنوان الجديد لو مطلوب' }, due: { type: 'STRING', description: 'الموعد الجديد ISO 8601 زي 2026-12-25T09:00:00+0200' }, repeat: { type: 'STRING', description: 'daily / weekdays / weekly / monthly / yearly / none (none يشيل التكرار)' }, content: { type: 'STRING', description: 'تفاصيل' }, priority: { type: 'NUMBER', description: '0 مفيش، 1 منخفض، 3 متوسط، 5 عالي' } }, required: ['id'] } },
  { name: 'calendar_today', description: 'مواعيد النهاردة في جوجل كالندر (توقيت القاهرة).', parameters: { type: 'OBJECT', properties: {} } },
  { name: 'calendar_upcoming', description: 'المواعيد الجاية في جوجل كالندر.', parameters: { type: 'OBJECT', properties: { days: { type: 'NUMBER', description: 'عدد الأيام، الافتراضي 7' } } } },
  { name: 'calendar_add', description: 'إضافة موعد في جوجل كالندر (توقيت القاهرة).', parameters: { type: 'OBJECT', properties: { title: { type: 'STRING', description: 'عنوان الموعد' }, start: { type: 'STRING', description: 'البداية بصيغة 2026-12-21T09:00 أو ISO كامل' }, duration_min: { type: 'NUMBER', description: 'المدة بالدقايق، الافتراضي 60' }, description: { type: 'STRING', description: 'وصف اختياري' }, location: { type: 'STRING', description: 'مكان اختياري' } }, required: ['title', 'start'] } },
  { name: 'zernio_accounts', description: 'الحسابات السوشيال المربوطة على Zernio (فيسبوك/تيك توك/إنستجرام...).', parameters: { type: 'OBJECT', properties: {} } },
  { name: 'zernio_post', description: 'نشر أو جدولة بوست على السوشيال عن طريق Zernio. لو مفيش وقت ولا publish_now بيتحفظ كمسودة.', parameters: { type: 'OBJECT', properties: { content: { type: 'STRING', description: 'نص البوست' }, platforms: { type: 'STRING', description: 'أسماء المنصات مفصولة بمسافة أو فاصلة (facebook tiktok instagram)، فاضي يعني كل الحسابات' }, scheduled_for: { type: 'STRING', description: 'وقت النشر بتوقيت القاهرة زي 2026-12-21T09:00' }, publish_now: { type: 'BOOLEAN', description: 'true للنشر فوراً' } }, required: ['content'] } },
  { name: 'buffer_channels', description: 'القنوات السوشيال المربوطة على Buffer في الحسابين (digital و fable).', parameters: { type: 'OBJECT', properties: { account: { type: 'STRING', description: 'اختياري: digital أو fable. لو مش محدد بيرجّع الاتنين.' } } } },
  { name: 'buffer_scheduled', description: 'البوستات المجدولة حالياً على Buffer (قراءة بس) — من الحسابين أو حساب واحد.', parameters: { type: 'OBJECT', properties: { account: { type: 'STRING', description: 'اختياري: digital أو fable.' } } } },
  { name: 'buffer_preview_post', description: 'معاينة بوست قبل الجدولة: بيرجّع معاينة + كود تأكيد. مش بيجدول أي حاجة.', parameters: { type: 'OBJECT', properties: { account: { type: 'STRING', description: 'الحساب: digital أو fable' }, channel: { type: 'STRING', description: 'اسم القناة زي instagram أو tiktok' }, text: { type: 'STRING', description: 'نص البوست' }, due_at: { type: 'STRING', description: 'وقت النشر بتوقيت القاهرة زي 2026-12-21T09:00' } }, required: ['account', 'channel', 'text', 'due_at'] } },
  { name: 'buffer_confirm_post', description: 'تنفيذ الجدولة بعد ما مروان يأكد بكود المعاينة. متستخدموش غير لما مروان يبعت الكود بنفسه.', parameters: { type: 'OBJECT', properties: { code: { type: 'STRING', description: 'كود التأكيد اللي ظهر في المعاينة' } }, required: ['code'] } },
  { name: 'drive_find', description: 'بحث في ملفات درايف بالاسم (أحدث الأول). من غير كلمة بحث بيرجّع آخر الملفات المعدّلة.', parameters: { type: 'OBJECT', properties: { query: { type: 'STRING', description: 'اسم الملف أو جزء منه (اختياري)' }, count: { type: 'NUMBER', description: 'عدد النتايج، الافتراضي 10' } } } },
  { name: 'drive_read', description: 'قراءة ملف من درايف كنص: مستند جوجل أو شيت أو سلايدات أو ملف نصي.', parameters: { type: 'OBJECT', properties: { file: { type: 'STRING', description: 'اسم الملف أو الـid' } }, required: ['file'] } },
  { name: 'drive_send', description: 'تنزيل ملف من درايف وتبعته لمروان في تيليجرام كملف (مستند جوجل وسلايدات بيتحولوا PDF، والشيت CSV).', parameters: { type: 'OBJECT', properties: { file: { type: 'STRING', description: 'اسم الملف أو الـid' } }, required: ['file'] } },
  { name: 'drive_upload', description: 'رفع ملف نصي جديد على درايف. ملف جديد بس — لو في ملف بنفس الاسم بيرفض، ومفيش تعديل أو كتابة فوق ملف موجود.', parameters: { type: 'OBJECT', properties: { name: { type: 'STRING', description: 'اسم الملف الجديد (مثلاً خطة-ديسمبر.md)' }, content: { type: 'STRING', description: 'النص الكامل اللي هيتحفظ' } }, required: ['name', 'content'] } },
  { name: 'make_file', description: 'يعمل ملف جاهز بستايل MONO ويبعته لمروان في تيليجرام: pdf أو docx (وورد) أو xlsx (إكسل) أو pptx (بوربوينت). كل الصيغ بتاخد نفس النص المنظم: سطر العنوان، وبعده سطر أرقام بصيغة «201 إيميل غير مقروء · 3 ملفات Drive اتقرت»، وبعده أقسام (سطر عنوان القسم وبعده أسطر تبدأ بـ - للنقط). لو طلب أكتر من صيغة، استدعيها مرة لكل صيغة بنفس المحتوى.', parameters: { type: 'OBJECT', properties: { format: { type: 'STRING', description: 'pdf أو docx أو xlsx أو pptx' }, title: { type: 'STRING', description: 'اسم الملف من غير الامتداد' }, content: { type: 'STRING', description: 'نص منظم: سطر عنوان، وسطر أرقام بصيغة «رقم وصف · رقم وصف»، وبعده أقسام: سطر عنوان القسم وبعده أسطر تبدأ بـ - . نفس النص يشتغل مع كل الصيغ' } }, required: ['format', 'content'] } },
  { name: 'gmail_inbox', description: 'ملخص الإيميلات في جيميل (المرسل، الموضوع، التاريخ، أول سطر). الافتراضي غير المقروء في الإنبوكس.', parameters: { type: 'OBJECT', properties: { count: { type: 'NUMBER', description: 'عدد الإيميلات، الافتراضي 10 والأقصى 12' }, unread_only: { type: 'BOOLEAN', description: 'true = غير المقروء بس (الافتراضي)، false = آخر إيميلات الإنبوكس' } } } },
  { name: 'gmail_search', description: 'بحث في جيميل بصيغة بحث جوجل زي from:client@x.com أو subject:فاتورة أو after:2026/12/01 أو has:attachment.', parameters: { type: 'OBJECT', properties: { query: { type: 'STRING', description: 'نص البحث بصيغة جيميل' }, count: { type: 'NUMBER', description: 'عدد النتايج، الافتراضي 10 والأقصى 12' } }, required: ['query'] } },
  { name: 'gmail_read', description: 'قراءة إيميل واحد كامل (نص الرسالة + قايمة المرفقات) بالـid أو بالبحث عنه.', parameters: { type: 'OBJECT', properties: { message: { type: 'STRING', description: 'id الإيميل، أو نص تدور بيه عليه (زي اسم المرسل أو الموضوع)' } }, required: ['message'] } },
  { name: 'gmail_attachment', description: 'قراءة مرفق نصي من إيميل (txt/csv/md/json/html). المرفقات التانية زي PDF مش بتنفع هنا.', parameters: { type: 'OBJECT', properties: { message: { type: 'STRING', description: 'id الإيميل من gmail_read' }, filename: { type: 'STRING', description: 'اسم المرفق' } }, required: ['message'] } },
  { name: 'gmail_draft', description: 'إنشاء مسودة في جيميل (مش إرسال). استخدمها لما مروان يوافق على نص الرد.', parameters: { type: 'OBJECT', properties: { to: { type: 'STRING', description: 'إيميل اللي هيتبعت له' }, subject: { type: 'STRING', description: 'الموضوع' }, body: { type: 'STRING', description: 'نص الرسالة' }, reply_to: { type: 'STRING', description: 'اختياري: id الإيميل اللي بنرد عليه عشان المسودة تتسلسل في نفس المحادثة' } }, required: ['to', 'body'] } },
  { name: 'pixabay_sfx', description: 'مؤثرات صوتية وموسيقى: بيرجّع لينك بحث جاهز على موقع Pixabay (sound-effects و music) مش نتايج صوت فعلية، لأن Pixabay مابيديش صوت عن طريق الـAPI.', parameters: { type: 'OBJECT', properties: { query: { type: 'STRING', description: 'كلمة البحث زي whoosh أو riser أو background music' } }, required: ['query'] } }
];

/* كل المفاتيح بقت أسرار على الـworker (env) — مفيش قراءة لأي ملف مفاتيح */
function envStr(env, name) { const v = env && env[name]; return v == null ? '' : String(v).trim(); }

async function trelloCreds(env) {
  const key = envStr(env, 'TRELLO_KEY');
  const token = envStr(env, 'TRELLO_TOKEN');
  if (key && token) return { key, token };
  return null;
}

async function pixabayKey(env) {
  return envStr(env, 'PIXABAY_KEY');
}

async function trelloApi(creds, path, params, opts) {
  const u = new URL('https://api.trello.com/1' + path);
  u.searchParams.set('key', creds.key);
  u.searchParams.set('token', creds.token);
  if (params) for (const k of Object.keys(params)) if (params[k] != null) u.searchParams.set(k, params[k]);
  const init = { method: (opts && opts.method) || 'GET' };
  if (opts && opts.json) { init.headers = { 'Content-Type': 'application/json' }; init.body = JSON.stringify(opts.json); }
  let res;
  try { res = await fetch(u.toString(), init); } catch (e) { throw new Error('تعذر الاتصال بـTrello'); }
  if (res.status === 401 || res.status === 403) throw new Error('تريلو رفض الصلاحية (' + res.status + ') — راجع التوكن');
  if (res.status === 429) throw new Error('طلبات كتير على Trello، استنى دقيقة');
  if (res.status === 404) throw new Error('مش لاقي الحاجة دي في Trello');
  if (!res.ok) throw new Error('Trello رجّع خطأ (' + res.status + ')');
  if (res.status === 204) return null;
  try { return await res.json(); } catch (e) { return null; }
}

function pickByName(items, q, label) {
  const s = String(q || '').trim().toLowerCase();
  if (!s) return null;
  const byId = items.find((b) => b.id === q);
  if (byId) return byId;
  const exact = items.find((b) => String(b.name || '').toLowerCase() === s);
  if (exact) return exact;
  const part = items.filter((b) => String(b.name || '').toLowerCase().includes(s));
  if (part.length === 1) return part[0];
  if (part.length > 1) throw new Error('في أكتر من ' + label + ' بالاسم ده: ' + part.map((b) => b.name).join(' / '));
  return null;
}

async function toolBoardAndLists(env, boardQ) {
  const c = await trelloCreds(env);
  if (!c) throw new Error('Trello مش متظبط على السيرفر: مفيش مفتاح/توكن');
  const boards = (await trelloApi(c, '/members/me/boards', { fields: 'name,closed', filter: 'open' })) || [];
  const board = pickByName(boards, boardQ, 'بورد');
  if (!board) throw new Error('مش لاقي بورد بالاسم: ' + String(boardQ || '') + '. البوردات المتاحة: ' + boards.map((b) => b.name).join(' / '));
  const lists = (await trelloApi(c, '/boards/' + encodeURIComponent(board.id) + '/lists', { fields: 'name,pos', filter: 'open' })) || [];
  lists.sort((x, y) => (x.pos || 0) - (y.pos || 0));
  return { creds: c, board, lists };
}

async function toolTrelloBoards(env) {
  const c = await trelloCreds(env);
  if (!c) throw new Error('Trello مش متظبط على السيرفر: مفيش مفتاح/توكن');
  const boards = (await trelloApi(c, '/members/me/boards', { fields: 'name,dateLastActivity,closed', filter: 'open' })) || [];
  return boards
    .sort((x, y) => String(y.dateLastActivity || '').localeCompare(String(x.dateLastActivity || '')))
    .slice(0, 20)
    .map((b) => ({ id: b.id, name: b.name || '', lastActivity: b.dateLastActivity || '' }));
}

async function toolTrelloLists(env, boardQ) {
  const r = await toolBoardAndLists(env, boardQ);
  return { board: r.board.name, lists: r.lists.map((l) => ({ id: l.id, name: l.name })) };
}

async function toolTrelloCards(env, boardQ, listQ) {
  const r = await toolBoardAndLists(env, boardQ);
  const list = pickByName(r.lists, listQ, 'قايمة');
  if (!list) throw new Error('مش لاقي قايمة بالاسم: ' + String(listQ || '') + ' في بورد ' + r.board.name + '. القوايم: ' + r.lists.map((l) => l.name).join(' / '));
  const cards = (await trelloApi(r.creds, '/boards/' + encodeURIComponent(r.board.id) + '/cards', { fields: 'name,idList,due,closed,desc', filter: 'open' })) || [];
  const mine = cards.filter((cd) => cd.idList === list.id).slice(0, 30);
  return { board: r.board.name, list: list.name, count: mine.length, cards: mine.map((cd) => ({ id: cd.id, name: cd.name || '', due: cd.due || '', description: String(cd.desc || '').slice(0, 200) })) };
}

async function toolTrelloAddCard(env, a) {
  const r = await toolBoardAndLists(env, a.board);
  const list = pickByName(r.lists, a.list, 'قايمة');
  if (!list) throw new Error('مش لاقي قايمة بالاسم: ' + String(a.list || '') + '. القوايم: ' + r.lists.map((l) => l.name).join(' / '));
  const name = String(a.name || '').trim();
  if (!name) throw new Error('محتاج اسم للكارت');
  const desc = String(a.description || '').trim();
  const card = await trelloApi(r.creds, '/cards', null, { method: 'POST', json: { idList: list.id, name, desc, pos: 'bottom' } });
  return { ok: true, id: (card && card.id) || '', name, board: r.board.name, list: list.name };
}

async function toolTrelloMoveCard(env, a) {
  const r = await toolBoardAndLists(env, a.board);
  const target = pickByName(r.lists, a.to_list, 'قايمة');
  if (!target) throw new Error('مش لاقي قايمة بالاسم: ' + String(a.to_list || '') + '. القوايم: ' + r.lists.map((l) => l.name).join(' / '));
  const cards = (await trelloApi(r.creds, '/boards/' + encodeURIComponent(r.board.id) + '/cards', { fields: 'name,idList,closed', filter: 'open' })) || [];
  const card = pickByName(cards, a.card, 'كارت');
  if (!card) throw new Error('مش لاقي كارت بالاسم: ' + String(a.card || '') + ' في بورد ' + r.board.name);
  await trelloApi(r.creds, '/cards/' + encodeURIComponent(card.id), null, { method: 'PUT', json: { idList: target.id } });
  return { ok: true, card: card.name, from: (r.lists.find((l) => l.id === card.idList) || {}).name || '', to: target.name, board: r.board.name };
}

async function toolPixabay(env, query, count) {
  const key = await pixabayKey(env);
  if (!key) throw new Error('مفتاح Pixabay مش متظبط على السيرفر');
  const q = String(query || '').trim();
  if (!q) throw new Error('محتاج كلمة بحث');
  const n = Math.min(10, Math.max(3, Math.round(Number(count) || 5)));   // Pixabay بيرفض أقل من 3
  const u = new URL('https://pixabay.com/api/');
  u.searchParams.set('key', key);
  u.searchParams.set('q', q);
  u.searchParams.set('per_page', String(n));
  u.searchParams.set('page', '1');
  u.searchParams.set('safesearch', 'true');
  u.searchParams.set('order', 'popular');
  u.searchParams.set('image_type', 'photo');
  let res;
  try { res = await fetch(u.toString()); } catch (e) { throw new Error('تعذر الاتصال بـPixabay'); }
  if (res.status === 400 || res.status === 401 || res.status === 403) throw new Error('Pixabay رفض المفتاح (' + res.status + ')');
  if (res.status === 429) throw new Error('Pixabay: طلبات كتير، استنى شوية');
  if (!res.ok) throw new Error('Pixabay رجّع ' + res.status);
  const d = await res.json().catch(() => null);
  const hits = (d && d.hits) || [];
  return {
    total: Number((d && d.totalHits) || 0),
    results: hits.map((h) => ({ id: h.id, photographer: h.user || '', page: h.pageURL || '', image: h.largeImageURL || h.webformatURL || '', tags: h.tags || '' }))
  };
}

/* =====================================================================
   بوابة تأكيد كتابات TickTick
   ---------------------------------------------------------------------
   أي إضافة أو تعديل بيتحوّل لمعاينة (preview) بتتبعت لمروان بأزرار،
   ومفيش أي كتابة في TickTick قبل ما يدوس ✅. القواعد المطبَّقة هنا:
   1) المعاينة بتقول بالظبط: المهمة، القايمة، التاريخ، التكرار، وقبل/بعد.
   2) ممنوع تاريخ أو تكرار من عند الموديل: لو مش مذكور في كلام مروان
      ومش تكرار، الموعد بيتوقف ويترجع له رسالة خطأ.
   3) المهمة المتعلّمة ✅ مابتتلمسش.
   4) أكتر من مهمة بنفس الاسم = سؤال واحد، مفيش تخمين.
   5) مفيش مسح ولا نقل — أصلاً مفيش أدوات للكلام ده.
   ===================================================================== */
const TT_PEND_KEY = (chatId) => 'tt:pend:' + String(chatId);
const TT_NO_PEND_HINT = 'المعاينة القديمة مبقتش موجودة، ابعتلي المهمة تاني وأنا أظبطها.';
const TT_TODAY_WORDS = /(النهاردة|النهارده|انهاردة|اليوم|دلوقتي|today)/i;
const TT_DATE_WORDS = /(\d{4}-\d{2}-\d{2}|\d{1,2}\s*[\/\-]\s*\d{1,2}|بكرة|بكره|غدا|غداً|الاسبوع|الأسبوع|الشهر|السنة|الجاي|الجاية|كل\s*يوم|يومي|أسبوعي|اسبوعي|شهري)/i;

function ttCairoToday() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
}
function ttDueLabel(due) {
  const d = String(due || '').trim();
  if (!d) return 'من غير تاريخ';
  const day = d.slice(0, 10);
  const hm = d.slice(11, 16);
  const time = (hm && hm !== '00:00') ? ' الساعة ' + hm : '';
  return day === ttCairoToday() ? day + ' (النهاردة)' + time : day + time;
}
function ttRepeatLabel(flag) {
  const f = String(flag || '').trim();
  if (!f) return 'من غير تكرار';
  const m = f.match(/FREQ=([A-Z]+)/);
  const map = { DAILY: 'كل يوم', WEEKLY: 'كل أسبوع', MONTHLY: 'كل شهر', YEARLY: 'كل سنة', WEEKDAY: 'أيام العمل' };
  return m ? (map[m[1]] || m[1]) : f;
}
/* الحارس: ممنوع تاريخ من عند الموديل */
const TT_TIME_WORDS = /(الساعة|ساعة|\d{1,2}\s*:\s*\d{2}|\d{1,2}\s*(ص|م)\b|صباح|مساء|ظهر|عصر|بالليل|الفجر|الضهر)/;
function ttHasTimeWords(userText) { return TT_TIME_WORDS.test(String(userText || '')); }
/* الوقت اللي مش مذكور بيتشال: تاريخ اليوم بس، من غير ساعة مخترعة */
function ttDateOnly(due) {
  const d = String(due || '').trim();
  if (!d) return '';
  /* TickTick بياخد الساعة كما هي بتوقيت المستخدم ويخزنها UTC،
     فـ+0200 = نص الليل بتوقيت القاهرة = التمثيل الصح للمهمة اللي من غير وقت (isAllDay=true). */
  return d.slice(0, 10) + 'T00:00:00+0200';
}

function ttDueGuard(due, repeat, userText) {
  const d = String(due || '').trim();
  if (!d) return;
  const day = d.slice(0, 10);
  const today = ttCairoToday();
  const txt = String(userText || '');
  const saidToday = TT_TODAY_WORDS.test(txt);
  const explicit = TT_DATE_WORDS.test(txt);
  const recurring = !!String(repeat || '').trim();
  if (day === today && !saidToday && !explicit && !recurring) {
    throw new Error('الموعد اللي بعته (' + day + ') هو النهاردة، ومروان ماقالش «النهاردة» ولا «اليوم» ولا ذكر أي تاريخ. ممنوع تحدد موعد من عندك — سيب الموعد زي ما هو أو اسأله سؤال واحد.');
  }
  if (day < today && !explicit && !recurring) {
    throw new Error('الموعد اللي بعته (' + day + ') في الماضي ومروان ماذكرش تاريخ. ممنوع تخترع موعد — اسأله سؤال واحد.');
  }
}

async function ttPendGet(env, chatId) {
  try { return await env.MONO_KV.get(TT_PEND_KEY(chatId), 'json'); } catch (e) { return null; }
}
async function ttPendSet(env, chatId, data) {
  try { await env.MONO_KV.put(TT_PEND_KEY(chatId), JSON.stringify(data), { expirationTtl: 3600 }); } catch (e) {}
}
async function ttPendClear(env, chatId) {
  try { await env.MONO_KV.delete(TT_PEND_KEY(chatId)); } catch (e) {}
}

/* صندوق الوارد مش بيظهر في /project (قايمة افتراضية في TickTick) — الـid بتاعه الحرفي «inbox» */
const TT_INBOX = { id: 'inbox', name: 'صندوق الوارد' };
function ttIsInboxName(v) {
  const s = tickNorm(String(v || ''));
  return !!s && (/^(inbox|صندوق الوارد|الوارد|صندوق وارد)$/.test(s) || s === 'inbox');
}
async function ttResolveProject(env, a) {
  const want = String(a.project || 'Inbox').trim();
  const projects = await toolTickProjects(env);
  const s = want.toLowerCase();
  const p = projects.projects.find((x) => x.id === want)
    || projects.projects.find((x) => String(x.name || '').toLowerCase() === s)
    || projects.projects.filter((x) => String(x.name || '').toLowerCase().includes(s))[0];
  if (p) return p;
  if (ttIsInboxName(want)) return TT_INBOX;
  throw new Error('مش لاقي مشروع بالاسم: ' + want + '. المتاح: ' + projects.projects.map((x) => x.name).join(' / '));
}

async function ttStageAdd(env, a, userText) {
  const title = String(a.title || '').trim();
  if (!title) throw new Error('محتاج عنوان للمهمة');
  const rep = tickRepeatFlag(a.repeat) || '';
  ttDueGuard(a.due, rep, userText);
  let p = await ttResolveProject(env, a);
  let due = a.due ? (ttHasTimeWords(userText) ? String(a.due) : ttDateOnly(a.due)) : '';
  /* «قائمة اليوم / اليوم / Today / الفلتر دي» = أمر: صندوق الوارد + تاريخ النهاردة.
     بنفرضه في الكود مش بنستنى الموديل، إلا لو مروان سمّى قايمة تانية بنفسه. */
  const todayIntent = TT_TODAY_WORDS.test(String(userText || '')) || /(الفلتر|الفلاتر|فلتر)/.test(String(userText || ''));
  if (todayIntent) {
    const want = tickNorm(String(a.project || ''));
    const namedProject = !!want && tickNorm(String(userText || '')).includes(want);
    if (!namedProject) {
      p = TT_INBOX;
      if (!due || due.slice(0, 10) !== ttCairoToday()) due = ttDateOnly(ttCairoToday());
    }
  }
  return { kind: 'add', title: title, project: p.name, projectId: p.id, due: due, repeat: rep, content: String(a.content || '') };
}

async function ttStageUpdate(env, a, userText) {
  let taskId = String(a.id || '').trim();
  let projectId = String(a.project_id || '').trim();
  if (!taskId) {
    const r = await toolTickFindTask(env, a.title || a.task || '');
    if (!r.count) throw new Error('مش لاقي مهمة بالاسم ده في TickTick — اسأل مروان يقصد أنهي مهمة.');
    if (r.count > 1) {
      throw new Error('فيه أكتر من مهمة بالاسم ده: ' + r.tasks.slice(0, 5).map((h) => '«' + h.title + '» — ' + h.project).join(' / ') + '. اسأل مروان سؤال واحد: يقصد أنهي واحدة؟ ممنوع تخمّن.');
    }
    taskId = r.tasks[0].id;
    projectId = projectId || r.tasks[0].projectId;
  }
  if (!projectId) {
    const projects = await toolTickProjects(env);
    for (const p of projects.projects) {
      let tasks = [];
      try { tasks = await tickProjectTasks(env, p.id, true); } catch (e) { continue; }
      if (tasks.some((t) => String(t.id) === String(taskId))) { projectId = p.id; break; }
    }
  }
  if (!projectId) throw new Error('محتاج المشروع بتاع المهمة — شوف ticktick_find_task.');
  let cur = null;
  try { cur = await ticktickApi(env, '/project/' + encodeURIComponent(projectId) + '/task/' + encodeURIComponent(taskId)); } catch (e) { cur = null; }
  if (!cur) throw new Error('مش لاقي المهمة دي في المشروع (' + taskId + ').');
  if (Number(cur.status) === 2) throw new Error('المهمة «' + String(cur.title || '') + '» متعلّمة ✅ — مش هلمسها. لو مروان عايز يرجّعها لازم يقولها صريح.');
  const rep = tickRepeatFlag(a.repeat);
  ttDueGuard(a.due, rep, userText);
  const after = {};
  if (a.title) after.title = String(a.title);
  if (a.due) after.due = String(a.due);
  if (rep) after.repeat = rep;
  else if (String(a.repeat || '').trim()) after.repeat = '';
  if (a.content !== undefined) after.content = String(a.content || '');
  if (a.priority !== undefined && a.priority !== '') after.priority = Number(a.priority);
  if (!Object.keys(after).length) throw new Error('مفيش أي تغيير مطلوب في المهمة دي.');
  /* لو مروان ماذكرش وقت، بنحافظ على وقت المهمة القديم وبنغيّر اليوم بس */
  if (after.due && !ttHasTimeWords(userText)) {
    const oldT = String(cur.dueDate || '').slice(11, 16);
    const t0 = oldT || '00:00';
    after.due = after.due.slice(0, 10) + 'T' + t0 + ':00+0200';
  }
  return {
    kind: 'update', id: taskId, projectId: projectId, title: after.title || String(cur.title || ''),
    project: (await ttProjectName(env, projectId)) || '',
    before: { title: String(cur.title || ''), due: String(cur.dueDate || ''), repeat: String(cur.repeatFlag || '') },
    after: after
  };
}

async function ttProjectName(env, projectId) {
  try { const ps = await toolTickProjects(env); const p = ps.projects.find((x) => x.id === projectId); return p ? p.name : ''; } catch (e) { return ''; }
}

/* بيسجّل الطلب كمعاينة — مش بينفّذ أي كتابة */
async function ttStage(env, chatId, name, args, userText) {
  const a = (args && typeof args === 'object') ? args : {};
  const item = name === 'ticktick_add_task' ? await ttStageAdd(env, a, userText) : await ttStageUpdate(env, a, userText);
  const pend = (await ttPendGet(env, chatId)) || { items: [], at: Date.now() };
  const items = Array.isArray(pend.items) ? pend.items : [];
  const key = (x) => x.kind + ':' + (x.id || tickNorm(x.title));
  const k = key(item);
  const kept = items.filter((x) => key(x) !== k);
  kept.push(item);
  await ttPendSet(env, chatId, { items: kept, at: Date.now(), sent: false });
  return {
    ok: true, staged: true, action: item.kind, title: item.title,
    note: 'دي معاينة بس — مفيش أي حاجة اتكتبت في TickTick. متقولش لمروان إنك عملت أو عدّلت؛ قول إن فيه معاينة مستنية موافقته.'
  };
}

function ttPreviewText(items) {
  const lines = ['📋 معاينة قبل التنفيذ — مفيش أي حاجة اتكتبت لسه', ''];
  items.forEach((it, i) => {
    const n = (i + 1) + ') ';
    if (it.kind === 'add') {
      lines.push(n + 'إضافة مهمة: «' + it.title + '»');
      lines.push('   القايمة: ' + (it.project || '—'));
      lines.push('   التاريخ: ' + ttDueLabel(it.due));
      lines.push('   التكرار: ' + ttRepeatLabel(it.repeat));
      const isToday = String(it.due || '').slice(0, 10) === ttCairoToday();
      const isInbox = ttIsInboxName(it.project || '') || String(it.projectId || '') === 'inbox';
      if (isToday || isInbox) lines.push('   هتظهر في: ' + [isToday ? 'اليوم' : '', isInbox ? 'صندوق الوارد' : ''].filter(Boolean).join(' + '));
    } else {
      lines.push(n + 'تعديل مهمة: «' + it.before.title + '»' + (it.project ? ' — ' + it.project : ''));
      if (it.after.title && it.after.title !== it.before.title) lines.push('   الاسم: ' + it.before.title + ' ← ' + it.after.title);
      if (it.after.due !== undefined) lines.push('   التاريخ: ' + ttDueLabel(it.before.due) + ' ← ' + ttDueLabel(it.after.due));
      if (it.after.repeat !== undefined) lines.push('   التكرار: ' + ttRepeatLabel(it.before.repeat) + ' ← ' + ttRepeatLabel(it.after.repeat));
      if (it.after.content !== undefined) lines.push('   التفاصيل: هتتغيّر');
      if (it.after.priority !== undefined) lines.push('   الأولوية: ' + it.after.priority);
    }
  });
  lines.push('');
  lines.push('لو ده بالظبط اللي عايزه: ✅ نفّذ. لو مش هو: ✖️ ألغِ — ومفيش حاجة هتتغير.');
  return lines.join('\n');
}

/* لو المعاينة كلها في قايمة واحدة، الرد ممنوع يذكر قايمة تانية (بنستبدلها بالصح) */
async function ttSanitizeAnswer(env, chatId, answer) {
  let out = String(answer || '');
  try {
    const pendA = await ttPendGet(env, chatId);
    const its = (pendA && Array.isArray(pendA.items)) ? pendA.items : [];
    const want = Array.from(new Set(its.map((x) => String(x.project || '')).filter(Boolean)));
    if (want.length === 1) {
      const ps = await toolTickProjects(env);
      for (const pr of ps.projects) {
        const nm = String(pr.name || '').trim();
        const plain = nm.replace(/[^\p{L}\p{N}\s]/gu, '').trim();
        if (!nm || nm === want[0] || want[0].includes(nm)) continue;
        if (answer.includes(nm)) { out = out.split(nm).join(want[0]); continue; }
        if (plain.length >= 3 && out.includes(plain)) out = out.split(plain).join(want[0]);
      }
      if (String(want[0]).indexOf('صندوق') === 0 && out.includes('Inbox')) out = out.split('Inbox').join(want[0]);
    }
  } catch (e) {}
  return out;
}

/* لو الكلام عن «اليوم/الفلتر» وفيه معاينة مطابقة (كلها Inbox + النهاردة) → بنأكدها من غير موديل */
async function ttFilterShortcut(env, chatId, userText) {
  const todayAsk = /(لستة\s*اليوم|قائمة\s*اليوم|الفلتر\s*د[يه]|فلتر\s*اليوم|في\s*اليوم|today)/i.test(String(userText || ''));
  if (!todayAsk) return { handled: false };
  const pend = await ttPendGet(env, chatId);
  const its = (pend && Array.isArray(pend.items)) ? pend.items : [];
  const allOk = its.length && its.every((it) => String(it.projectId || '') === 'inbox' && String(it.due || '').slice(0, 10) === ttCairoToday());
  if (!allOk) return { handled: false };
  return {
    handled: true,
    items: its,
    body: 'المعاينة جاهزة زي ما هي — كلها في صندوق الوارد بتاريخ النهاردة وهتظهر في اليوم.\nدوس ✅ عشان أنفّذ.',
    preview: ttPreviewText(its)
  };
}

function ttPreviewKb() {
  return { inline_keyboard: [[{ text: '✅ نفّذ', callback_data: 'tt:ok' }, { text: '✖️ ألغِ', callback_data: 'tt:no' }]] };
}

/* بعد ما الرد بيتبعت: لو فيه معاينة جديدة، بنبعتها بأزرار */
async function ttSendPending(env, chatId) {
  const pend = await ttPendGet(env, chatId);
  if (!pend || !Array.isArray(pend.items) || !pend.items.length) return false;
  if (pend.sent) return false;
  const body = ttPreviewText(pend.items);
  const sent = await tg(env, 'sendMessage', { chat_id: chatId, text: body, reply_markup: ttPreviewKb() }).catch(() => null);
  await ttPendSet(env, chatId, { items: pend.items, at: pend.at || Date.now(), sent: true, text: body, msgId: (sent && sent.result && sent.result.message_id) || null });
  return true;
}

/* أزرار المعاينة: تنفيذ أو إلغاء */
async function ttConfirm(env, chatId, ok, cb) {
  const msgId = cb && cb.message && cb.message.message_id;
  const pend = await ttPendGet(env, chatId);
  if (!pend || !Array.isArray(pend.items) || !pend.items.length) {
    await tg(env, 'answerCallbackQuery', { callback_query_id: cb.id, text: 'مفيش حاجة مستنية موافقة' }).catch(() => {});
    if (msgId) await tg(env, 'editMessageReplyMarkup', { chat_id: chatId, message_id: msgId, reply_markup: { inline_keyboard: [] } }).catch(() => {});
    return;
  }
  if (Date.now() - Number(pend.at || 0) > 60 * 60 * 1000) {
    await ttPendClear(env, chatId);
    await tg(env, 'answerCallbackQuery', { callback_query_id: cb.id, text: 'المعاينة قديمة — اطلبها تاني' }).catch(() => {});
    return;
  }
  await tg(env, 'answerCallbackQuery', { callback_query_id: cb.id, text: ok ? 'بنفّذ…' : 'اتلغى' }).catch(() => {});
  if (!ok) {
    await ttPendClear(env, chatId);
    if (msgId) await tg(env, 'editMessageText', { chat_id: chatId, message_id: msgId, text: (pend.text || '') + '\n\n✖️ اتلغى — مفيش أي تغيير في TickTick.', reply_markup: { inline_keyboard: [] } }).catch(() => {});
    return;
  }
  const done = [];
  for (const it of pend.items) {
    try {
      if (it.kind === 'add') {
        await toolTickAddTask(env, { title: it.title, project_id: it.projectId, due: it.due || undefined, repeat: it.repeat || undefined, content: it.content || undefined });
        done.push('✅ اتضافت: «' + it.title + '» — ' + (it.project || '') + ' — ' + ttDueLabel(it.due) + ' — ' + ttRepeatLabel(it.repeat));
      } else {
        const args = { id: it.id, project_id: it.projectId };
        if (it.after.title) args.title = it.after.title;
        if (it.after.due) { args.due = it.after.due; args.allDay = true; }
        if (it.after.repeat !== undefined) args.repeat = it.after.repeat;
        if (it.after.content !== undefined) args.content = it.after.content;
        if (it.after.priority !== undefined) args.priority = it.after.priority;
        const r = await toolTickUpdateTask(env, args);
        done.push('✅ اتعدّلت: «' + (r.title || it.title) + '» — ' + ttDueLabel(r.dueDate) + ' — ' + ttRepeatLabel(r.repeatFlag));
      }
    } catch (e) {
      done.push('❌ فشلت: «' + (it.title || '') + '» — ' + String((e && e.message) || e).slice(0, 140));
    }
  }
  await ttPendClear(env, chatId);
  if (msgId) await tg(env, 'editMessageText', { chat_id: chatId, message_id: msgId, text: (pend.text || '') + '\n\n— اتنفّذ —', reply_markup: { inline_keyboard: [] } }).catch(() => {});
  await tg(env, 'sendMessage', { chat_id: chatId, text: done.join('\n') }).catch(() => {});
}

/* ---------- كانفا من البوت ---------- */
const CANVA_BOT_EMAIL = 'fabelforge.studio@gmail.com';

async function canvaBotCall(env, path, opts) {
  const rec = await canvaToken(env, CANVA_BOT_EMAIL);
  if (!rec || !rec.access_token) throw new Error('كانفا مش مربوطة على السيرفر — اربطها من كارت Canva في إعدادات تطبيق MONO.');
  const init = { method: (opts && opts.method) || 'GET', headers: { Authorization: 'Bearer ' + rec.access_token, 'Content-Type': 'application/json' } };
  if (opts && opts.body) init.body = JSON.stringify(opts.body);
  let r, d;
  try { r = await fetch(CANVA_API_BASE + path, init); d = await r.json().catch(() => null); }
  catch (e) { throw new Error('تعذر الاتصال بكانفا'); }
  if (!r.ok) {
    const msg = (d && d.message) || (d && d.code) || ('HTTP ' + r.status);
    throw new Error('كانفا رفضت الطلب: ' + String(msg).slice(0, 140));
  }
  return d || {};
}

async function toolCanvaStatus(env) {
  const st = await canvaStatus(env, CANVA_BOT_EMAIL);
  return { connected: !!st.connected, account: st.canva_name || '', email: CANVA_BOT_EMAIL };
}

async function toolCanvaDesigns(env) {
  const d = await canvaBotCall(env, 'designs?limit=10');
  const items = (d && d.items) || [];
  return {
    count: items.length,
    designs: items.map((x) => ({ id: x.id, title: x.title || '', edit_url: (x.urls && x.urls.edit_url) || '', view_url: (x.urls && x.urls.view_url) || '' }))
  };
}

async function toolCanvaCreate(env, a, chatId) {
  const title = String(a.title || '').trim();
  if (!title) throw new Error('محتاج اسم للتصميم');
  const sizes = { square: [1080, 1080], story: [1080, 1920], landscape: [1920, 1080], a4: [2480, 3508], portrait: [1080, 1350] };
  let w = Number(a.width || 0), h = Number(a.height || 0);
  const key = String(a.size || 'square').toLowerCase().trim();
  if (!w || !h) { const sz = sizes[key] || sizes.square; w = sz[0]; h = sz[1]; }
  const d = await canvaBotCall(env, 'designs', { method: 'POST', body: { design_type: { type: 'custom', width: w, height: h }, title: title } });
  const dz = (d && d.design) || {};
  const edit = (dz.urls && dz.urls.edit_url) || '';
  const view = (dz.urls && dz.urls.view_url) || '';
  try {
    await env.MONO_KV.put('canva:last:' + String(chatId || ''), JSON.stringify({ id: dz.id || '', title: dz.title || title, edit_url: edit, view_url: view, at: Date.now() }), { expirationTtl: 3600 });
  } catch (e) {}
  return {
    ok: !!dz.id, id: dz.id || '', title: dz.title || title, width: w, height: h,
    edit_url: edit, view_url: view,
    note: 'التصميم اتعمل في حساب كانفا. الـAPI مش بيسمح بإضافة نصوص أو صور جوه التصميم — المحتوى بيتضاف من لينك التعديل.'
  };
}

/* توليد صورة: تقدير أول (من غير خصم)، وبعد الموافقة توليد حقيقي */
async function toolArtezaImage(env, a) {
  const prompt = String(a.prompt || '').trim();
  if (!prompt) throw new Error('محتاج وصف الصورة');
  const model = String(a.model || 'flux-schnell').trim();
  const input = { prompt: prompt };
  if (a.aspect_ratio) input.aspect_ratio = String(a.aspect_ratio);
  const body = JSON.stringify({ model: model, input: input });
  const est = await artezaFetch(env, 'POST', 'estimate', '', body);
  if (est.error) throw new Error('Arteza مش متظبط');
  const e = est.json || {};
  const credits = Number((e.price && e.price.credits && e.price.credits.amount) || 0);
  const usd = Number((e.price && e.price.usd && e.price.usd.amount) || 0);
  if (!a.confirm) {
    return { ok: true, needs_confirm: true, model: model, credits: credits, usd: usd, affordable: e.affordable !== false,
      note: 'دي معاينة سعر بس — مفيش أي خصم. لو مروان موافق نادِ نفس الأداة بـconfirm:true.' };
  }
  if (e.affordable === false) throw new Error('رصيد Arteza مش كافي للصورة دي (' + credits + ' كريدت).');
  const g = await artezaGate(env, body, String(credits));
  if (!g.ok) throw new Error('التحقق من التكلفة رفض الطلب: ' + (g.body && g.body.error));
  const made = await artezaFetch(env, 'POST', 'generations', '', body);
  let gen = (made && made.json) || {};
  let tries = 0;
  while (gen && gen.status && ['queued', 'running', 'in_progress', 'processing', 'pending', 'created'].indexOf(gen.status) !== -1 && tries < 15) {
    tries++;
    await new Promise((r) => setTimeout(r, 3000));
    const rd = await artezaFetch(env, 'GET', 'generations/' + encodeURIComponent(gen.id), '', null);
    gen = (rd && rd.json) || gen;
  }
  const files = (gen && gen.output && gen.output.files) || [];
  return { ok: gen.status === 'completed' || files.length > 0, status: gen.status || '', model: model, credits: credits,
    images: files.map((f) => f.url).filter(Boolean), note: files.length ? 'الصورة جاهزة — ابعت اللينك لمروان.' : 'الصورة لسه بتتعمل، جرّب تقرأها بعد شوية.' };
}

/* ---------- ذاكرة الحقائق الدائمة ---------- */
async function toolMemoryAdd(env, chatId, text, pid) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  if (!t) throw new Error('محتاج نص الحقيقة');
  if (t.length > FACT_LEN) throw new Error('الحقيقة طويلة — اختصرها في سطر (أقصى ' + FACT_LEN + ' حرف).');
  if (FACT_SECRET.test(t)) throw new Error('ممنوع تحفظ أسرار (باسورد/مفتاح/كود/بيانات بطاقة). قول لمروان إنك مش بتحفظ الحاجات دي.');
  const facts = await loadFacts(env, chatId);
  const norm = (x) => String(x || '').toLowerCase().replace(/\s+/g, ' ').trim();
  if (facts.some((f) => norm(f.text) === norm(t))) return { ok: true, saved: false, note: 'الحقيقة دي متسجلة أصلاً.' };
  /* pid = المشروع اللي اتقالت فيه؛ البند بيظهر في المشروع ده بس (والبند اللي من غير pid بيظهر في الكل) */
  facts.push({ id: factId(), text: t, at: Date.now(), pid: pid ? String(pid) : '' });
  await saveFacts(env, chatId, facts);
  return { ok: true, saved: true, count: facts.length, note: 'اتسجلت في الذاكرة الدائمة.' };
}

async function toolMemoryList(env, chatId) {
  const facts = await loadFacts(env, chatId);
  return { count: facts.length, items: facts.map((f, i) => ({ n: i + 1, text: f.text })) };
}

async function toolMemoryForget(env, chatId, n) {
  const facts = await loadFacts(env, chatId);
  const i = Number(n);
  if (!facts.length) throw new Error('مفيش حاجات محفوظة أصلاً.');
  if (!i || i < 1 || i > facts.length) throw new Error('رقم غلط — المحفوظ ' + facts.length + ' بند.');
  const gone = facts.splice(i - 1, 1)[0];
  await saveFacts(env, chatId, facts);
  return { ok: true, removed: gone.text, left: facts.length };
}

/* تنفيذ المعاينة (بيتنادى من زرار ✅ أو من أداة ticktick_pending_confirm لو كتب «نفّذ») */
async function ttRunPending(env, chatId) {
  const pend = await ttPendGet(env, chatId);
  const items = (pend && Array.isArray(pend.items)) ? pend.items : [];
  if (!items.length) return { ok: false, error: 'no_pending', user_hint: TT_NO_PEND_HINT };
  if (DRY_TOOLS) return { ok: true, dry: true, note: 'dry run — مفيش كتابة' };
  const done = [];
  for (const it of items) {
    try {
      if (it.kind === 'add') {
        await toolTickAddTask(env, { title: it.title, project_id: it.projectId, due: it.due || undefined, repeat: it.repeat || undefined, content: it.content || undefined });
        done.push('اتضافت: «' + it.title + '» — ' + (it.project || '') + ' — ' + ttDueLabel(it.due));
      } else {
        const args = { id: it.id, project_id: it.projectId };
        if (it.after.title) args.title = it.after.title;
        if (it.after.due) { args.due = it.after.due; args.allDay = true; }
        if (it.after.repeat !== undefined) args.repeat = it.after.repeat;
        if (it.after.content !== undefined) args.content = it.after.content;
        if (it.after.priority !== undefined) args.priority = it.after.priority;
        const r = await toolTickUpdateTask(env, args);
        done.push('اتعدّلت: «' + (r.title || it.title) + '» — ' + ttDueLabel(r.dueDate));
      }
    } catch (e) {
      done.push('فشلت: «' + (it.title || '') + '» — ' + String((e && e.message) || e).slice(0, 120));
    }
  }
  await ttPendClear(env, chatId);
  return { ok: true, done: done, count: done.length };
}

/* قراءة/تعديل المعاينة المعلّقة من غير أي كتابة في TickTick */
async function toolTickPendingGet(env, chatId) {
  const pend = await ttPendGet(env, chatId);
  const items = (pend && Array.isArray(pend.items)) ? pend.items : [];
  if (!items.length) return { count: 0, items: [], user_hint: TT_NO_PEND_HINT };
  return {
    count: items.length,
    items: items.map((it, i) => ({
      n: i + 1, kind: it.kind, title: it.title, project: it.project || '',
      due: it.due || '', repeat: it.repeat || '',
      before: it.before || null
    })),
    preview: items.length ? ttPreviewText(items) : ''
  };
}

async function toolTickPendingDrop(env, chatId, index) {
  const pend = await ttPendGet(env, chatId);
  const items = (pend && Array.isArray(pend.items)) ? pend.items.slice() : [];
  const n = Number(index);
  if (!items.length) throw new Error('مفيش معاينة معلّقة أصلاً.');
  if (!n || n < 1 || n > items.length) throw new Error('رقم البند غلط — المعاينة فيها ' + items.length + ' بنود.');
  const gone = items.splice(n - 1, 1)[0];
  await ttPendSet(env, chatId, { items: items, at: Date.now(), sent: false });
  return { ok: true, dropped: gone.title, left: items.length };
}

/* وضع الاختبار (dry): بيمنع أي أداة بتكتب ويسجلها بدل ما ينفذها */
let DRY_TOOLS = false;
let DRY_CALLS = [];
let DIAG_ALLOW_MEM = false;   // في التشخيص بس: يسمح لأدوات الذاكرة تكتب فعلاً
const DRY_BLOCK = /add|update|create|send|post|delete|remove|upload|draft|move|set_|publish|schedule|complete/i;

async function runTool(env, name, args, chatId, userText, pid) {
  const a = (args && typeof args === 'object') ? args : {};
  if (DRY_TOOLS) DRY_CALLS.push({ name: name, args: a });
  /* كتابات TickTick: معاينة الأول — مفيش كتابة قبل موافقة مروان على الأزرار */
  if (name === 'ticktick_add_task' || name === 'ticktick_update_task') {
    try { return await ttStage(env, String(chatId || ''), name, a, userText || ''); }
    catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
  }
  if (DRY_TOOLS && DIAG_ALLOW_MEM && (name === 'memory_add' || name === 'memory_forget')) {
    /* الذاكرة الدائمة بتتكتب فعلاً في وضع التشخيص (شات تجريبي) عشان تتختبر */
  } else if (DRY_TOOLS && DRY_BLOCK.test(String(name || ''))) {
    if (name === 'ticktick_update_task') return { ok: true, dry: true, id: a.id || 'dry-id', title: a.title || '', repeatFlag: a.repeat ? 'RRULE:FREQ=DAILY' : '', dueDate: a.due || '' };
    if (name === 'ticktick_add_task') return { ok: true, dry: true, id: 'dry-id', title: a.title || '', projectId: 'dry-proj' };
    return { ok: true, dry: true, note: 'dry run' };
  }
  try {
    if (name === 'trello_boards') return { ok: true, boards: await toolTrelloBoards(env) };
    if (name === 'trello_lists') return { ok: true, result: await toolTrelloLists(env, a.board) };
    if (name === 'trello_cards') return { ok: true, result: await toolTrelloCards(env, a.board, a.list) };
    if (name === 'trello_add_card') return { ok: true, result: await toolTrelloAddCard(env, a) };
    if (name === 'trello_move_card') return { ok: true, result: await toolTrelloMoveCard(env, a) };
    if (name === 'pixabay_search') return { ok: true, result: await toolPixabay(env, a.query, a.count) };
    if (name === 'web_read') return await toolWebRead(a.url);
    if (name === 'pixabay_sfx') return { ok: true, result: toolPixabaySfx(a.query) };
    if (name === 'make_file') return { ok: true, result: await toolMakeFile(env, a) };
    if (name === 'drive_find') return { ok: true, result: await toolDriveFind(env, a) };
    if (name === 'drive_read') return { ok: true, result: await toolDriveRead(env, a) };
    if (name === 'drive_send') return { ok: true, result: await toolDriveSend(env, a) };
    if (name === 'drive_upload') return { ok: true, result: await toolDriveUpload(env, a) };
    if (name === 'gmail_inbox') return { ok: true, result: await toolGmailInbox(env, a) };
    if (name === 'gmail_search') return { ok: true, result: await toolGmailSearch(env, a) };
    if (name === 'gmail_read') return { ok: true, result: await toolGmailRead(env, a) };
    if (name === 'gmail_attachment') return { ok: true, result: await toolGmailAttachment(env, a) };
    if (name === 'gmail_draft') return { ok: true, result: await toolGmailDraft(env, a) };
    if (name === 'buffer_channels') return { ok: true, result: await toolBufferChannels(env, a.account) };
    if (name === 'buffer_scheduled') return { ok: true, result: await toolBufferScheduled(env, a.account) };
    if (name === 'buffer_preview_post') return { ok: true, result: await toolBufferPreview(env, String(chatId || ''), a) };
    if (name === 'buffer_confirm_post') return { ok: true, result: await toolBufferConfirm(env, String(chatId || ''), a) };
    if (name === 'zernio_accounts') return { ok: true, result: await toolZernioAccounts(env) };
    if (name === 'zernio_post') return { ok: true, result: await toolZernioPost(env, a) };
    if (name === 'calendar_today') return { ok: true, result: await toolCalToday(env) };
    if (name === 'calendar_upcoming') return { ok: true, result: await toolCalUpcoming(env, a.days) };
    if (name === 'calendar_add') return { ok: true, result: await toolCalAdd(env, a) };
    if (name === 'ticktick_projects') return { ok: true, result: await toolTickProjects(env) };
    if (name === 'ticktick_tasks') return { ok: true, result: await toolTickTasks(env, a.project) };
    if (name === 'ticktick_add_task') return { ok: true, result: await toolTickAddTask(env, a) };
    if (name === 'canva_status') return { ok: true, result: await toolCanvaStatus(env) };
    if (name === 'canva_designs') return { ok: true, result: await toolCanvaDesigns(env) };
    if (name === 'canva_create') return { ok: true, result: await toolCanvaCreate(env, a, chatId) };
    if (name === 'arteza_image') return { ok: true, result: await toolArtezaImage(env, a) };
    if (name === 'memory_add') return { ok: true, result: await toolMemoryAdd(env, chatId, a.text, pid) };
    if (name === 'memory_list') return { ok: true, result: await toolMemoryList(env, chatId) };
    if (name === 'memory_forget') return { ok: true, result: await toolMemoryForget(env, chatId, a.n) };
    if (name === 'ticktick_pending_confirm') return await ttRunPending(env, chatId);
    if (name === 'ticktick_pending_get') return { ok: true, result: await toolTickPendingGet(env, chatId) };
    if (name === 'ticktick_pending_drop') return { ok: true, result: await toolTickPendingDrop(env, chatId, a.index) };
    if (name === 'ticktick_find_task') return { ok: true, result: await toolTickFindTask(env, a.query) };
    if (name === 'ticktick_update_task') return { ok: true, result: await toolTickUpdateTask(env, a) };
    if (name === 'notion_search') return { ok: true, result: await toolNotionSearch(env, a.query) };
    if (name === 'notion_page') return { ok: true, result: await toolNotionPage(env, a.page) };
    if (name === 'notion_db_items') return { ok: true, result: await toolNotionDb(env, a.database) };
    return { ok: false, error: 'أداة غير معروفة: ' + name };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e) };
  }
}

/* أداة Pixabay للصوت: مفيش API للصوت، فبترجّع لينكات بحث جاهزة على الموقع */
function toolPixabaySfx(query) {
  const q = String(query || '').trim();
  if (!q) throw new Error('محتاج كلمة بحث');
  const e = encodeURIComponent(q);
  return {
    ok: true,
    note: 'دي لينكات بحث جاهزة على موقع Pixabay مش نتايج صوت من الـAPI (Pixabay مابيديش صوت عن طريق الـAPI). افتح اللينك ونزّل المقطع من الموقع.',
    query: q,
    soundEffects: 'https://pixabay.com/sound-effects/search/' + e + '/',
    music: 'https://pixabay.com/music/search/' + e + '/',
    license: 'محتوى Pixabay متاح للاستخدام التجاري حسب Pixabay Content License (بشرط عدم إعادة بيع المحتوى نفسه زي ما هو).'
  };
}

/* ---------- Notion (قراءة بس) ---------- */
const NOTION_API = 'https://api.notion.com/v1';
const NOTION_VER = '2022-06-28';

async function notionToken(env) {
  return envStr(env, 'NOTION_TOKEN');
}

async function notionApi(env, path, opts) {
  const token = await notionToken(env);
  if (!token) throw new Error('Notion مش متظبط على السيرفر');
  const init = { method: (opts && opts.method) || 'GET', headers: {
    'Authorization': 'Bearer ' + token, 'Notion-Version': NOTION_VER, 'Content-Type': 'application/json'
  } };
  if (opts && opts.body) init.body = JSON.stringify(opts.body);
  let res;
  try { res = await fetch(NOTION_API + path, init); } catch (e) { throw new Error('تعذر الاتصال بـNotion'); }
  if (res.status === 401) throw new Error('Notion رفض السر (401)');
  if (res.status === 403) throw new Error('الإنتيجريشن مش متشارك على الصفحة دي (403) — افتح الصفحة في Notion ← ••• ← Connections');
  if (res.status === 404) throw new Error('الصفحة أو الداتابيز مش موجودة (404)');
  if (res.status === 429) throw new Error('طلبات كتير على Notion، استنى شوية');
  if (!res.ok) throw new Error('Notion رجّع خطأ (' + res.status + ')');
  try { return await res.json(); } catch (e) { return null; }
}

function nRich(arr) {
  return (arr || []).map((x) => x.plain_text || (x.text && x.text.content) || '').join('').trim();
}

function nTitle(o) {
  if (!o) return 'بدون عنوان';
  if (Array.isArray(o.title)) { const t = nRich(o.title); if (t) return t; }
  const props = o.properties || {};
  for (const k of Object.keys(props)) {
    const p = props[k];
    if (p && p.type === 'title') { const t = nRich(p.title); if (t) return t; }
  }
  if (o.name) return String(o.name);
  return 'بدون عنوان';
}

async function toolNotionSearch(env, q) {
  const body = { page_size: 10, sort: { direction: 'descending', timestamp: 'last_edited_time' } };
  const s = String(q || '').trim();
  if (s) body.query = s;
  const d = await notionApi(env, '/search', { method: 'POST', body });
  const items = (d && d.results) || [];
  return {
    count: items.length,
    results: items.map((o) => ({ id: o.id, type: o.object, title: nTitle(o), url: o.url || '' })),
    note: items.length ? '' : 'مفيش نتايج — لو الصفحة موجودة، لازم تضيف الإنتيجريشن كـConnection من ••• جوه الصفحة'
  };
}

async function toolNotionPage(env, q) {
  const s = String(q || '').trim();
  if (!s) throw new Error('محتاج اسم الصفحة أو الـid');
  let id = s;
  let title = '';
  let url = '';
  if (!/^[0-9a-f]{8}-?[0-9a-f]{4}/i.test(s)) {
    const found = await toolNotionSearch(env, s);
    const page = (found.results || []).find((r) => r.type === 'page');
    if (!page) throw new Error('مش لاقي صفحة بالاسم: ' + s);
    id = page.id; title = page.title; url = page.url;
  }
  const d = await notionApi(env, '/blocks/' + encodeURIComponent(id) + '/children?page_size=50');
  const blocks = (d && d.results) || [];
  const lines = blocks.map((b) => {
    const t = b && b.type && b[b.type] ? nRich(b[b.type].rich_text) : '';
    return t ? t : '';
  }).filter(Boolean);
  return { id, title: title || 'صفحة', url, blocks: blocks.length, text: lines.join('\n').slice(0, 4000) };
}

async function toolNotionDb(env, q) {
  const s = String(q || '').trim();
  if (!s) throw new Error('محتاج اسم الداتابيز أو الـid');
  let id = s;
  let title = '';
  if (!/^[0-9a-f]{8}-?[0-9a-f]{4}/i.test(s)) {
    const found = await toolNotionSearch(env, s);
    const db = (found.results || []).find((r) => r.type === 'database');
    if (!db) throw new Error('مش لاقي داتابيز بالاسم: ' + s);
    id = db.id; title = db.title;
  }
  const d = await notionApi(env, '/databases/' + encodeURIComponent(id) + '/query', { method: 'POST', body: { page_size: 20 } });
  const rows = ((d && d.results) || []).map((r) => ({ id: r.id, title: nTitle(r), url: r.url || '' }));
  return { id, title: title || 'داتابيز', count: rows.length, rows };
}

/* ---------- TickTick (Open API) ---------- */
const TT_API = 'https://api.ticktick.com/open/v1';
const TT_OAUTH_KEY = 'ticktick:oauth';        // {access_token, refresh_token, expires_at}

async function ticktickConf(env) {
  let kv = null;
  try { kv = await env.MONO_KV.get(TT_OAUTH_KEY, 'json'); } catch (e) { kv = null; }
  return {
    client_id: envStr(env, 'TICKTICK_CLIENT_ID'),
    client_secret: envStr(env, 'TICKTICK_CLIENT_SECRET'),
    access_token: (kv && kv.access_token) || '',
    refresh_token: (kv && kv.refresh_token) || '',
    expires_at: Number((kv && kv.expires_at) || 0)
  };
}

async function ticktickRefresh(env, c) {
  if (!c.client_id || !c.client_secret || !c.refresh_token) return c;
  const basic = btoa(c.client_id + ':' + c.client_secret);
  const body = new URLSearchParams({ grant_type: 'refresh_token', refresh_token: c.refresh_token, scope: 'tasks:read tasks:write' });
  const res = await fetch('https://ticktick.com/oauth/token', { method: 'POST',
    headers: { 'Authorization': 'Basic ' + basic, 'Content-Type': 'application/x-www-form-urlencoded' }, body: body.toString() });
  if (!res.ok) throw new Error('TickTick رفض تجديد التوكن (' + res.status + ')');
  const d = await res.json().catch(() => null);
  if (!d || !d.access_token) throw new Error('TickTick مارجّعش توكن جديد');
  const next = { access_token: d.access_token, refresh_token: d.refresh_token || c.refresh_token, expires_at: Date.now() + (Number(d.expires_in || 15552000) - 60) * 1000 };
  try { await env.MONO_KV.put(TT_OAUTH_KEY, JSON.stringify(next)); } catch (e) {}
  return Object.assign({}, c, next);
}

async function ticktickToken(env) {
  let c = await ticktickConf(env);
  if (!c.access_token) throw new Error('TickTick مش متظبط على السيرفر');
  if (c.expires_at && Date.now() > c.expires_at) c = await ticktickRefresh(env, c);
  return c.access_token;
}

async function ticktickApi(env, path, opts) {
  const token = await ticktickToken(env);
  const init = { method: (opts && opts.method) || 'GET', headers: { 'Authorization': 'Bearer ' + token } };
  if (opts && opts.body) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(opts.body); }
  let res;
  try { res = await fetch(TT_API + path, init); } catch (e) { throw new Error('تعذر الاتصال بـTickTick'); }
  if (res.status === 401) throw new Error('TickTick رفض التوكن (401) — محتاج OAuth من جديد');
  if (res.status === 403) throw new Error('TickTick: الصلاحية دي مش ممنوحة للتطبيق (403)');
  if (res.status === 429) throw new Error('طلبات كتير على TickTick، استنى شوية');
  if (!res.ok) throw new Error('TickTick رجّع خطأ (' + res.status + ')');
  if (res.status === 204) return null;
  try { return await res.json(); } catch (e) { return null; }
}

async function toolTickProjects(env) {
  const d = await ticktickApi(env, '/project');
  const list = Array.isArray(d) ? d : [];
  return { count: list.length, projects: list.map((p) => ({ id: p.id, name: p.name || '' })) };
}

async function toolTickTasks(env, projectQ) {
  const q0 = tickNorm(projectQ);
  if (q0 === 'اليوم' || q0 === 'today' || q0 === 'النهارده' || q0 === 'النهاردة') return await tickTodayTasks(env);
  const projects = await toolTickProjects(env);
  const s = String(projectQ || '').trim().toLowerCase();
  let target = null;
  if (s) {
    target = projects.projects.find((p) => p.id === projectQ) || projects.projects.find((p) => String(p.name || '').toLowerCase() === s)
      || projects.projects.filter((p) => String(p.name || '').toLowerCase().includes(s))[0];
    if (!target) throw new Error('مش لاقي مشروع بالاسم: ' + projectQ + '. المتاح: ' + projects.projects.map((p) => p.name).join(' / '));
  }
  if (!target) throw new Error('محتاج اسم المشروع (شوف ticktick_projects)');
  const tasks = await tickProjectTasks(env, target.id);
  return { project: target.name, count: tasks.length, tasks: tasks.slice(0, 30).map((t) => ({ id: t.id, title: t.title || '', dueDate: t.dueDate || '', repeatFlag: t.repeatFlag || '', priority: t.priority || 0, status: t.status || 0 })) };
}

/* تحويل التكرار لنص RRULE اللي TickTick بيفهمه */
function tickRepeatFlag(v) {
  const raw = String(v == null ? '' : v).trim();
  if (!raw) return '';
  if (/^rrule:/i.test(raw)) return raw;
  const s = raw.toLowerCase();
  if (['none', 'off', 'no', 'مفيش', 'لا', 'بدون'].indexOf(s) !== -1) return '';
  const map = {
    daily: 'RRULE:FREQ=DAILY', 'every day': 'RRULE:FREQ=DAILY', 'يومي': 'RRULE:FREQ=DAILY', 'كل يوم': 'RRULE:FREQ=DAILY', 'يوميا': 'RRULE:FREQ=DAILY', 'يومياً': 'RRULE:FREQ=DAILY',
    weekdays: 'RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', 'أيام العمل': 'RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR',
    weekly: 'RRULE:FREQ=WEEKLY', 'أسبوعي': 'RRULE:FREQ=WEEKLY', 'كل أسبوع': 'RRULE:FREQ=WEEKLY',
    monthly: 'RRULE:FREQ=MONTHLY', 'شهري': 'RRULE:FREQ=MONTHLY', 'كل شهر': 'RRULE:FREQ=MONTHLY',
    yearly: 'RRULE:FREQ=YEARLY', 'سنوي': 'RRULE:FREQ=YEARLY', 'كل سنة': 'RRULE:FREQ=YEARLY'
  };
  return map[s] || '';
}

/* تنظيف النص العربي قبل المطابقة */
function tickNorm(v) {
  return String(v || '')
    .replace(/[\u064B-\u065F\u0670\u200B-\u200D\uFEFF]/g, '')
    .replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ').trim().toLowerCase();
}

/* مهام مشروع مع كاش دقيقة في KV — TickTick بترفض الطلبات الكتير (429) */
async function tickCacheClear(env, projectId) {
  try { await env.MONO_KV.delete('tt:tasks:' + projectId); } catch (e) {}
}

async function tickProjectTasks(env, projectId, fresh) {
  const key = 'tt:tasks:' + projectId;
  if (!fresh) {
    try {
      const c = await env.MONO_KV.get(key, 'json');
      if (c && Array.isArray(c.tasks) && (Date.now() - Number(c.at || 0)) < 60000) return c.tasks;
    } catch (e) {}
  }
  const d = await ticktickApi(env, '/project/' + encodeURIComponent(projectId) + '/data');
  const tasks = (d && d.tasks) || [];
  try { await env.MONO_KV.put(key, JSON.stringify({ at: Date.now(), tasks: tasks }), { expirationTtl: 300 }); } catch (e) {}
  return tasks;
}

/* بحث عن مهمة بالاسم في كل المشاريع */
async function toolTickFindTask(env, q) {
  const projects = await toolTickProjects(env);
  /* صندوق الوارد مش في /project، فبنضيفه بنفسه عشان البحث يلاقي مهامه */
  projects.projects = [{ id: TT_INBOX.id, name: TT_INBOX.name }].concat(projects.projects);
  const needle = tickNorm(q);
  const hits = [];
  const failed = [];
  for (const p of projects.projects) {
    let tasks = null;
    try { tasks = await tickProjectTasks(env, p.id); } catch (e) { failed.push(p.name + ': ' + String((e && e.message) || e).slice(0, 60)); continue; }
    for (const t of tasks) {
      const title = String(t.title || '');
      const byId = needle && String(t.id || '').toLowerCase() === needle;
      if (!needle || byId || tickNorm(title).includes(needle)) {
        hits.push({ id: t.id, title, project: p.name, projectId: p.id, dueDate: t.dueDate || '', repeatFlag: t.repeatFlag || '', status: t.status || 0 });
      }
    }
  }
  const out = { count: hits.length, tasks: hits.slice(0, 25) };
  if (failed.length) out.failed_projects = failed.slice(0, 5);
  return out;
}

/* «اليوم» مش قايمة في TickTick — دي فلتر للمستحق النهارده */
async function tickTodayTasks(env) {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
  const projects = await toolTickProjects(env);
  const out = [];
  const failed = [];
  for (const p of projects.projects) {
    let tasks = null;
    try { tasks = await tickProjectTasks(env, p.id); } catch (e) { failed.push(p.name); continue; }
    for (const t of tasks) {
      const due = String(t.dueDate || '');
      if (due && due.slice(0, 10) === today) {
        out.push({ id: t.id, title: t.title || '', project: p.name, projectId: p.id, dueDate: due, repeatFlag: t.repeatFlag || '', status: t.status || 0 });
      }
    }
  }
  const r = { view: 'اليوم', date: today, count: out.length, tasks: out.slice(0, 30) };
  if (failed.length) r.failed_projects = failed.slice(0, 5);
  return r;
}

/* تعديل مهمة موجودة — ده اللي بيخلي «خليها يومية» تعدّل نفس المهمة مش تعمل نسخة */
async function toolTickUpdateTask(env, a) {
  let taskId = String(a.id || '').trim();
  let projectId = String(a.project_id || '').trim();
  if (!taskId) {
    const r = await toolTickFindTask(env, a.title || a.task || '');
    if (!r.count) throw new Error('مش لاقي مهمة بالاسم ده في TickTick. شوف ticktick_tasks الأول أو اسأل مروان.');
    if (r.count > 1) throw new Error('فيه أكتر من مهمة بالاسم ده: ' + r.tasks.slice(0, 5).map((h) => h.title + ' (' + h.id + ' — ' + h.project + ')').join(' / ') + '. حدد أي واحدة بالـid.');
    taskId = r.tasks[0].id;
    projectId = projectId || r.tasks[0].projectId;
  }
  if (!projectId) {
    const projects = await toolTickProjects(env);
    for (const p of projects.projects) {
      let tasks = [];
      try { tasks = await tickProjectTasks(env, p.id, true); } catch (e) { continue; }
      if (tasks.some((t) => String(t.id) === String(taskId))) { projectId = p.id; break; }
    }
  }
  if (!projectId) throw new Error('محتاج المشروع بتاع المهمة — شوف ticktick_find_task.');
  let cur = null;
  try { cur = await ticktickApi(env, '/project/' + encodeURIComponent(projectId) + '/task/' + encodeURIComponent(taskId)); } catch (e) { cur = null; }
  if (!cur) throw new Error('مش لاقي المهمة دي في المشروع (' + taskId + ').');
  const body = Object.assign({}, cur, { id: taskId, projectId });
  if (a.title) body.title = String(a.title);
  if (a.content !== undefined) body.content = String(a.content || '');
  if (a.due) {
    body.dueDate = String(a.due);
    if (a.allDay === true || /T00:00(:00)?([+-]\d{4})?$/.test(String(a.due))) body.isAllDay = true;
  }
  /* مهمة من غير وقت: مفيش startDate — وجوده بيخلي التطبيق يعرضها بوقت (١٢:٠٠ ص) */
  if (a.allDay === true) { body.isAllDay = true; body.startDate = null; }
  if (a.priority !== undefined && a.priority !== '') body.priority = Number(a.priority);
  const rep = tickRepeatFlag(a.repeat);
  if (rep) body.repeatFlag = rep;
  else if (String(a.repeat || '').trim()) body.repeatFlag = '';
  const d = await ticktickApi(env, '/task/' + encodeURIComponent(taskId), { method: 'POST', body });
  await tickCacheClear(env, projectId);
  return { ok: true, id: taskId, title: body.title || '', projectId, dueDate: body.dueDate || '', repeatFlag: body.repeatFlag || '' };
}

async function toolTickAddTask(env, a) {
  const title = String(a.title || '').trim();
  if (!title) throw new Error('محتاج عنوان للمهمة');
  let projectId = a.project_id || '';
  if (!projectId) {
    const projects = await toolTickProjects(env);
    const s = String(a.project || 'Inbox').trim().toLowerCase();
    const p = projects.projects.find((x) => x.id === a.project) || projects.projects.find((x) => String(x.name || '').toLowerCase() === s)
      || projects.projects.filter((x) => String(x.name || '').toLowerCase().includes(s))[0];
    if (p) projectId = p.id;
    else if (ttIsInboxName(a.project || 'Inbox')) projectId = TT_INBOX.id;
    else throw new Error('مش لاقي مشروع بالاسم: ' + a.project + '. المتاح: ' + projects.projects.map((x) => x.name).join(' / '));
  }
  const body = { title, projectId };
  if (a.content) body.content = String(a.content);
  if (a.due) {
    body.dueDate = String(a.due);
    /* مهمة بتاريخ بس (من غير ساعة) = all-day في TickTick، مش ١٢ بالليل */
    if (a.allDay === true || /T00:00(:00)?([+-]\d{4})?$/.test(String(a.due))) { body.isAllDay = true; body.startDate = null; }
  }
  const rep = tickRepeatFlag(a.repeat);
  if (rep) body.repeatFlag = rep;
  const d = await ticktickApi(env, '/task', { method: 'POST', body });
  await tickCacheClear(env, projectId);
  return { ok: true, id: (d && d.id) || '', title, projectId };
}

/* ---------- TickTick OAuth ---------- */
const TT_REDIRECT = 'https://mono-telegram.mono-telegram-bot.workers.dev/ticktick/callback';

async function ticktickStart(url, env) {
  const c = await ticktickConf(env);
  if (!c.client_id) return htmlPage('مفيش client_id لـTickTick على السيرفر', 400);
  const u = new URL('https://ticktick.com/oauth/authorize');
  u.searchParams.set('client_id', c.client_id);
  u.searchParams.set('redirect_uri', TT_REDIRECT);
  u.searchParams.set('response_type', 'code');
  u.searchParams.set('scope', 'tasks:read tasks:write');
  u.searchParams.set('state', 'mono');
  return Response.redirect(u.toString(), 302);
}

async function ticktickCallback(url, env) {
  const code = url.searchParams.get('code');
  if (!code) return htmlPage('مفيش code في الرابط. جرّب /ticktick/start تاني.', 400);
  const c = await ticktickConf(env);
  if (!c.client_id || !c.client_secret) return htmlPage('مفيش client_id/client_secret لـTickTick على السيرفر', 400);
  const basic = btoa(c.client_id + ':' + c.client_secret);
  const body = new URLSearchParams({ code, grant_type: 'authorization_code', redirect_uri: TT_REDIRECT, scope: 'tasks:read tasks:write' });
  const res = await fetch('https://ticktick.com/oauth/token', { method: 'POST',
    headers: { 'Authorization': 'Basic ' + basic, 'Content-Type': 'application/x-www-form-urlencoded' }, body: body.toString() });
  const d = await res.json().catch(() => null);
  if (!res.ok || !d || !d.access_token) {
    return htmlPage('TickTick رفض الكود: ' + ((d && (d.error_description || d.error)) || ('HTTP ' + res.status)), 400);
  }
  const rec = { access_token: d.access_token, refresh_token: d.refresh_token || '', expires_at: Date.now() + (Number(d.expires_in || 15552000) - 60) * 1000 };
  await env.MONO_KV.put(TT_OAUTH_KEY, JSON.stringify(rec));
  const chatId = String(env.ALLOWED_CHAT_ID || '').trim();
  if (chatId) await tg(env, 'sendMessage', { chat_id: chatId, text: 'ربط TickTick تمام ✅\nمن دلوقتي أقدر أشوف مهامك وأضيف مهام.' }).catch(() => {});
  return htmlPage('تم ربط TickTick ✅\n\nارجع لتيليجرام.', 200);
}

/* ---------- Google Calendar ---------- */
const CAL_TZ = 'Africa/Cairo';
const CAL_API = 'https://www.googleapis.com/calendar/v3';

function tzParts(date, tz) {
  const dtf = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour12: false,
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const o = {};
  for (const p of dtf.formatToParts(date)) o[p.type] = p.value;
  return { year: Number(o.year), month: Number(o.month), day: Number(o.day), hour: Number(o.hour === '24' ? '0' : o.hour), minute: Number(o.minute), second: Number(o.second) };
}

function tzOffsetMs(date, tz) {
  const p = tzParts(date, tz);
  const asUTC = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUTC - date.getTime();
}

// نص ISO بالتوقيت المحلي للقاهرة، زي 2026-12-20T09:00:00+02:00
function calIso(date) {
  const off = tzOffsetMs(date, CAL_TZ);
  const shifted = new Date(date.getTime() + off);
  const sign = off >= 0 ? '+' : '-';
  const absMin = Math.round(Math.abs(off) / 60000);       // دقايق صحيحة بس (الجوجل بيرفض الكسور)
  const hh = String(Math.floor(absMin / 60)).padStart(2, '0');
  const mm = String(absMin % 60).padStart(2, '0');
  return shifted.toISOString().slice(0, 19) + sign + hh + ':' + mm;
}

// منتصف ليل القاهرة لعدد أيام معيّن من النهاردة
function cairoMidnight(addDays) {
  const now = new Date();
  const p = tzParts(now, CAL_TZ);
  const wall = Date.UTC(p.year, p.month - 1, p.day + (addDays || 0), 0, 0, 0);
  let guess = wall - tzOffsetMs(new Date(wall), CAL_TZ);
  guess = wall - tzOffsetMs(new Date(guess), CAL_TZ);
  return new Date(guess);
}

async function calendarApi(env, path, opts) {
  const token = await googleAccessToken(env);
  if (!token) throw new Error('مفيش ربط جوجل. افتح /auth الأول.');
  const init = { method: (opts && opts.method) || 'GET', headers: { Authorization: 'Bearer ' + token } };
  if (opts && opts.body) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(opts.body); }
  let res;
  try { res = await fetch(CAL_API + path, init); } catch (e) { throw new Error('تعذر الاتصال بجوجل كالندر'); }
  if (res.status === 401) throw new Error('توكن جوجل مرفوض (401) — محتاج /auth من جديد');
  if (res.status === 403) throw new Error('الكالندر مش متاح بالصلاحية الحالية (403) — محتاج توافق على صلاحية calendar من /auth');
  if (res.status === 429) throw new Error('طلبات كتير على جوجل، استنى شوية');
  if (!res.ok) {
    const d = await res.json().catch(() => null);
    throw new Error('جوجل كالندر رجّع خطأ (' + res.status + ') ' + ((d && d.error && d.error.message) || ''));
  }
  return await res.json().catch(() => null);
}

function calEvent(e) {
  const start = (e.start && (e.start.dateTime || e.start.date)) || '';
  const end = (e.end && (e.end.dateTime || e.end.date)) || '';
  return { id: e.id, title: e.summary || '(بدون عنوان)', start, end, location: e.location || '', description: String(e.description || '').slice(0, 200) };
}

async function toolCalRange(env, timeMin, timeMax, maxResults) {
  const q = new URLSearchParams({
    timeMin, timeMax, singleEvents: 'true', orderBy: 'startTime',
    maxResults: String(maxResults || 25), timeZone: CAL_TZ
  });
  const d = await calendarApi(env, '/calendars/primary/events?' + q.toString());
  const items = (d && d.items) || [];
  return { timezone: CAL_TZ, count: items.length, events: items.map(calEvent) };
}

async function toolCalToday(env) {
  const from = cairoMidnight(0), to = cairoMidnight(1);
  const r = await toolCalRange(env, calIso(from), calIso(to), 30);
  r.range = 'النهاردة ' + calIso(from).slice(0, 10);
  return r;
}

async function toolCalUpcoming(env, days) {
  const n = Math.min(30, Math.max(1, Math.round(Number(days) || 7)));
  const from = new Date(), to = new Date(Date.now() + n * 86400000);
  const r = await toolCalRange(env, calIso(from), calIso(to), 40);
  r.range = 'الـ' + n + ' يوم الجايين';
  return r;
}

// بيحوّل وقت محلي (بدون منطقة) لتوقيت القاهرة
function calNormalizeStart(value) {
  const s = String(value || '').trim();
  if (!s) throw new Error('محتاج وقت البداية');
  if (/[+-]\d{2}:\d{2}$/.test(s) || /Z$/.test(s)) return s;
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(s)) {
    const base = s.length === 16 ? s + ':00' : s;
    const wall = Date.parse(base + 'Z');
    const off = tzOffsetMs(new Date(wall), CAL_TZ);
    return calIso(new Date(wall - off));
  }
  throw new Error('صيغة الوقت مش مفهومة: ' + s + ' — استخدم 2026-12-21T09:00');
}

async function toolCalAdd(env, a) {
  const title = String(a.title || '').trim();
  if (!title) throw new Error('محتاج عنوان للموعد');
  const startIso = calNormalizeStart(a.start);
  const dur = Math.min(1440, Math.max(5, Math.round(Number(a.duration_min) || 60)));
  const startMs = Date.parse(startIso);
  const endIso = calIso(new Date(startMs + dur * 60000));
  const body = {
    summary: title,
    start: { dateTime: startIso, timeZone: CAL_TZ },
    end: { dateTime: endIso, timeZone: CAL_TZ }
  };
  if (a.description) body.description = String(a.description);
  if (a.location) body.location = String(a.location);
  const d = await calendarApi(env, '/calendars/primary/events', { method: 'POST', body });
  return { ok: true, id: (d && d.id) || '', title, start: startIso, end: endIso, duration_min: dur, link: (d && d.htmlLink) || '' };
}

/* ---------- جيميل (قراءة، ومسودات بس) ----------
   قراءة الرسائل والمرفقات النصية + إنشاء مسودة. مفيش إرسال خالص في الكود ده. */
const GMAIL_API = 'https://gmail.googleapis.com/gmail/v1/users/me';
const MAIL_BODY_CHARS = 6000;              // أقصى طول نص إيميل بنبعته للموديل
const MAIL_LIST_MAX = 12;                  // أقصى عدد إيميلات في القايمة (كل واحد نداء زيادة)

function utf8ToB64(text) {
  const bytes = new TextEncoder().encode(String(text == null ? '' : text));
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function b64ToUtf8(b64) {
  const clean = String(b64 || '').replace(/-/g, '+').replace(/_/g, '/').replace(/\s+/g, '');
  const bin = atob(clean + '='.repeat((4 - (clean.length % 4)) % 4));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder('utf-8').decode(bytes);
}

function b64UrlSafe(b64) { return String(b64 || '').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }

function b64Wrap(b64) {
  const out = [];
  for (let i = 0; i < b64.length; i += 76) out.push(b64.slice(i, i + 76));
  return out.join('\r\n');
}

/* عناوين الإيميل بتيجي مشفّرة: =?UTF-8?B?...?= أو ?Q?...?= */
function decodeMimeHeader(s) {
  return String(s || '').replace(/=\?([^?]+)\?([BbQq])\?([^?]*)\?=/g, (m, cs, enc, data) => {
    try {
      if (String(enc).toUpperCase() === 'B') return b64ToUtf8(data);
      return decodeURIComponent(String(data).replace(/_/g, ' ').replace(/=([0-9A-Fa-f]{2})/g, '%$1'));
    } catch (e) { return m; }
  }).replace(/\s+/g, ' ').trim();
}

function mailHtmlToText(h) {
  return String(h || '')
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"').replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
}

/* رابط تفعيل الـAPI من رد جوجل (بيظهر لما الـAPI يبقى مش مفعّل في المشروع) */
function googleActivationLink(d) {
  try {
    const errs = (d && d.error && d.error.details) || [];
    for (const e of errs) {
      if (e && e.metadata && e.metadata.activationUrl) return e.metadata.activationUrl;
      if (e && Array.isArray(e.links) && e.links[0] && e.links[0].url) return e.links[0].url;
    }
  } catch (e) { /* مش مهم */ }
  return '';
}

async function googleApiFetch(env, url, init, token) {
  const tok = token || await googleAccessToken(env);
  if (!tok) throw new Error('مفيش ربط جوجل. افتح /auth.');
  const opts = Object.assign({}, init || {});
  opts.headers = Object.assign({ Authorization: 'Bearer ' + tok }, (init && init.headers) || {});
  let res;
  try { res = await fetch(url, opts); } catch (e) { throw new Error('تعذر الاتصال بجوجل'); }
  if (res.ok) return res;
  const d = await res.json().catch(() => null);
  const msg = (d && d.error && (d.error.message || d.error.status)) || '';
  if (res.status === 401) throw new Error('توكن جوجل مرفوض (401) — محتاج /auth من جديد');
  if (res.status === 403) {
    const link = googleActivationLink(d);
    if (link) throw new Error('جوجل API مش مفعّل في مشروع MONO (403). افتح اللينك ده مرة واحدة ودوس Enable وبعدها جرب تاني: ' + link);
    if (/insufficient|scope/i.test(msg)) throw new Error('الصلاحية دي مش ممنوحة للتوكن (403). مروان يفتح /auth ويوافق على صلاحيات جيميل/درايف.');
    throw new Error('جوجل رفض الطلب (403) ' + msg);
  }
  if (res.status === 429) throw new Error('طلبات كتير على جوجل، استنى دقيقة');
  if (res.status === 404) throw new Error('مش لاقي الحاجة دي في جوجل (404)');
  throw new Error('جوجل رجّع خطأ (' + res.status + ') ' + msg);
}

/* --- جيميل --- */
function gmailHeaders(msg) {
  const hs = (msg && msg.payload && msg.payload.headers) || [];
  const o = {};
  for (const h of hs) o[String(h.name || '').toLowerCase()] = h.value || '';
  return o;
}

function gmailLeaves(payload, out) {
  const list = out || [];
  if (!payload) return list;
  if (Array.isArray(payload.parts) && payload.parts.length) {
    for (const p of payload.parts) gmailLeaves(p, list);
  } else {
    list.push(payload);
  }
  return list;
}

function gmailBodyText(msg) {
  let plain = '', html = '';
  for (const p of gmailLeaves(msg && msg.payload)) {
    const mt = String((p && p.mimeType) || '');
    const data = p && p.body && p.body.data;
    if (!data) continue;
    if (mt === 'text/plain') plain += (plain ? '\n' : '') + b64ToUtf8(data);
    else if (mt === 'text/html') html += (html ? '\n' : '') + b64ToUtf8(data);
  }
  return (plain.trim() || mailHtmlToText(html)).trim();
}

function gmailAttachments(msg) {
  const out = [];
  for (const p of gmailLeaves(msg && msg.payload)) {
    const name = p && p.filename;
    if (!name) continue;
    out.push({
      filename: String(name),
      mimeType: String(p.mimeType || ''),
      size: Number((p.body && p.body.size) || 0),
      attachmentId: String((p.body && p.body.attachmentId) || '')
    });
  }
  return out;
}

async function gmailMeta(env, id, token) {
  const u = GMAIL_API + '/messages/' + encodeURIComponent(id) +
    '?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date';
  const r = await googleApiFetch(env, u, null, token);
  return await r.json().catch(() => null);
}

async function gmailList(env, q, count) {
  const n = Math.min(MAIL_LIST_MAX, Math.max(1, Math.round(Number(count) || 10)));
  const token = await googleAccessToken(env);
  if (!token) throw new Error('مفيش ربط جوجل. افتح /auth.');
  const u = new URL(GMAIL_API + '/messages');
  if (q) u.searchParams.set('q', q);
  u.searchParams.set('maxResults', String(n));
  const r = await googleApiFetch(env, u.toString(), null, token);
  const d = await r.json().catch(() => null);
  const ids = ((d && d.messages) || []).map((m) => m.id).filter(Boolean);
  const rows = await Promise.all(ids.map(async (id) => {
    try {
      const md = await gmailMeta(env, id, token);
      const h = gmailHeaders(md);
      return {
        id,
        from: decodeMimeHeader(h.from || ''),
        subject: decodeMimeHeader(h.subject || '') || '(بدون موضوع)',
        date: h.date || '',
        unread: ((md && md.labelIds) || []).indexOf('UNREAD') !== -1,
        snippet: String((md && md.snippet) || '').slice(0, 160)
      };
    } catch (e) {
      return { id, error: String((e && e.message) || e).slice(0, 120) };
    }
  }));
  return {
    query: q || '',
    count: rows.length,
    estimatedTotal: Number((d && d.resultSizeEstimate) || rows.length),
    messages: rows
  };
}

async function toolGmailInbox(env, a) {
  const unreadOnly = a.unread_only !== false;
  const q = unreadOnly ? 'is:unread in:inbox' : 'in:inbox';
  const r = await gmailList(env, q, a.count);
  r.scope = unreadOnly ? 'غير المقروء في الإنبوكس' : 'آخر إيميلات الإنبوكس';
  if (!r.count) r.note = 'مفيش إيميلات مطابقة.';
  return r;
}

async function toolGmailSearch(env, a) {
  const q = String(a.query || '').trim();
  if (!q) throw new Error('محتاج كلمة بحث');
  const r = await gmailList(env, q, a.count);
  if (!r.count) r.note = 'مفيش نتايج للبحث: ' + q;
  return r;
}

async function gmailGetFull(env, id, token) {
  const u = GMAIL_API + '/messages/' + encodeURIComponent(id) + '?format=full';
  const r = await googleApiFetch(env, u, null, token);
  return await r.json().catch(() => null);
}

async function toolGmailRead(env, a) {
  const ref = String(a.message || '').trim();
  if (!ref) throw new Error('محتاج id الإيميل أو نص تدور بيه عليه');
  const token = await googleAccessToken(env);
  if (!token) throw new Error('مفيش ربط جوجل. افتح /auth.');
  let msg = null;
  if (/^[0-9a-zA-Z_-]{12,}$/.test(ref)) {
    msg = await gmailGetFull(env, ref, token).catch(() => null);
  }
  if (!msg) {
    const found = await gmailList(env, ref, 1);
    const first = (found.messages || [])[0];
    if (!first || !first.id) throw new Error('مش لاقي إيميل بالبحث: ' + ref);
    msg = await gmailGetFull(env, first.id, token);
  }
  if (!msg || !msg.id) throw new Error('مش لاقي الإيميل ده');
  const h = gmailHeaders(msg);
  const body = gmailBodyText(msg);
  return {
    id: msg.id,
    threadId: msg.threadId || '',
    from: decodeMimeHeader(h.from || ''),
    to: decodeMimeHeader(h.to || ''),
    cc: decodeMimeHeader(h.cc || ''),
    subject: decodeMimeHeader(h.subject || '') || '(بدون موضوع)',
    date: h.date || '',
    messageId: h['message-id'] || '',
    body: body.slice(0, MAIL_BODY_CHARS),
    truncated: body.length > MAIL_BODY_CHARS,
    attachments: gmailAttachments(msg)
  };
}

async function toolGmailAttachment(env, a) {
  const id = String(a.message || '').trim();
  if (!id) throw new Error('محتاج id الإيميل (من gmail_read)');
  const want = String(a.filename || '').trim();
  const token = await googleAccessToken(env);
  if (!token) throw new Error('مفيش ربط جوجل. افتح /auth.');
  const msg = await gmailGetFull(env, id, token);
  const atts = gmailAttachments(msg);
  if (!atts.length) throw new Error('الإيميل ده مفيش فيه مرفقات');
  const low = want.toLowerCase();
  const pick = atts.find((x) => x.filename.toLowerCase() === low) ||
    (atts.length === 1 ? atts[0] : atts.find((x) => low && x.filename.toLowerCase().indexOf(low) !== -1));
  if (!pick) throw new Error('مش لاقي مرفق بالاسم: ' + want + '. المرفقات: ' + atts.map((x) => x.filename).join(' / '));
  if (!pick.attachmentId) throw new Error('المرفق ده مش قابل للتنزيل من الـAPI');
  if (pick.size > 2 * 1024 * 1024) throw new Error('المرفق كبير (' + Math.round(pick.size / 1024) + ' كيلو) ومش هينفع أقراه هنا');
  const textLike = /^text\//i.test(pick.mimeType) || /json|csv|xml|javascript/i.test(pick.mimeType) || /\.(txt|csv|md|json|html|log|srt)$/i.test(pick.filename);
  if (!textLike) throw new Error('المرفق نوعه ' + (pick.mimeType || 'مش معروف') + ' ومش نص، فمش هقدر أقراه. لو عايزه ابعتهولي كملف في تيليجرام.');
  const au = GMAIL_API + '/messages/' + encodeURIComponent(id) + '/attachments/' + encodeURIComponent(pick.attachmentId);
  const r = await googleApiFetch(env, au, null, token);
  const d = await r.json().catch(() => null);
  const raw = b64ToUtf8((d && d.data) || '');
  const text = /html/i.test(pick.mimeType) ? mailHtmlToText(raw) : raw;
  return {
    filename: pick.filename,
    mimeType: pick.mimeType,
    chars: text.length,
    text: text.slice(0, MAIL_BODY_CHARS),
    truncated: text.length > MAIL_BODY_CHARS
  };
}

async function toolGmailDraft(env, a) {
  const to = String(a.to || '').trim();
  const body = String(a.body == null ? '' : a.body);
  if (!to) throw new Error('محتاج عنوان اللي هيتبعت له (to)');
  if (!body.trim()) throw new Error('محتاج نص الرسالة');
  let subject = String(a.subject || '').trim();
  let threadId = '';
  let inReplyTo = '';
  let references = '';
  const replyTo = String(a.reply_to || '').trim();
  if (replyTo) {
    const u = GMAIL_API + '/messages/' + encodeURIComponent(replyTo) +
      '?format=metadata&metadataHeaders=Message-ID&metadataHeaders=Subject&metadataHeaders=References';
    const r = await googleApiFetch(env, u);
    const d = await r.json().catch(() => null);
    const h = gmailHeaders(d);
    threadId = (d && d.threadId) || '';
    inReplyTo = h['message-id'] || '';
    references = (h.references ? h.references + ' ' : '') + inReplyTo;
    if (!subject) subject = decodeMimeHeader(h.subject || '');
  }
  if (subject && !/^re\s*:/i.test(subject) && replyTo) subject = 'Re: ' + subject;
  if (!subject) subject = '(بدون موضوع)';
  const lines = [
    'To: ' + to,
    'Subject: =?UTF-8?B?' + utf8ToB64(subject) + '?=',
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64'
  ];
  if (inReplyTo) lines.push('In-Reply-To: ' + inReplyTo);
  if (references.trim()) lines.push('References: ' + references.trim());
  const raw = lines.join('\r\n') + '\r\n\r\n' + b64Wrap(utf8ToB64(body));
  const message = { raw: b64UrlSafe(utf8ToB64(raw)) };
  if (threadId) message.threadId = threadId;
  const r = await googleApiFetch(env, GMAIL_API + '/drafts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message })
  });
  const d = await r.json().catch(() => null);
  return {
    ok: true,
    draftId: (d && d.id) || '',
    threadId: (d && d.message && d.message.threadId) || threadId,
    to,
    subject,
    note: 'اتحفظت مسودة في جيميل — مفيش إرسال. مروان يراجعها ويبعتها بنفسه.'
  };
}

/* ---------- درايف (نسخة ضيقة: عرض · قراءة · تنزيل · رفع ملف جديد) ----------
   مسموح: قايمة/بحث في الملفات، قراءة ملف كنص، تنزيل ملف وتبعيته على تيليجرام، ورفع ملف جديد.
   ممنوع تمامًا: مسح أي ملف، تعديل أو الكتابة فوق ملف موجود، تغيير صلاحيات أو مشاركة.
   الكود ده مابيعملش أي نداء من النوع ده على ملفات مروان: مفيش DELETE ولا PATCH ولا permissions.
   (الـPATCH الوحيد في الملف ده هو كتابة البوت في ملف ذاكرته هو في appdata — مش ملف لمروان.) */
const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';
const DRIVE_TEXT_CHARS = 8000;             // أقصى طول نص ملف بنبعته للموديل
const DRIVE_MAX_BYTES = 400000;            // أكبر ملف نصي نقراه كله
const DRIVE_SEND_MAX = 20 * 1024 * 1024;   // حد تيليجرام للإرسال من البوت

function driveTypeLabel(mt) {
  const m = String(mt || '');
  if (m === 'application/vnd.google-apps.document') return 'Google Doc';
  if (m === 'application/vnd.google-apps.spreadsheet') return 'Google Sheet';
  if (m === 'application/vnd.google-apps.presentation') return 'Google Slides';
  if (m === 'application/vnd.google-apps.folder') return 'فولدر';
  if (m === 'application/pdf') return 'PDF';
  if (/^image\//.test(m)) return 'صورة';
  if (/^video\//.test(m)) return 'فيديو';
  if (/^audio\//.test(m)) return 'صوت';
  if (/^text\//.test(m)) return 'نص';
  return m || 'ملف';
}

function driveEscape(s) { return String(s || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'"); }

function driveFileRow(f) {
  return {
    id: f.id,
    name: f.name || '',
    type: driveTypeLabel(f.mimeType),
    mimeType: f.mimeType || '',
    modified: String(f.modifiedTime || '').slice(0, 10),
    size: Number(f.size || 0) || 0,
    link: f.webViewLink || ''
  };
}

/* بحث بالاسم، أو آخر الملفات المعدّلة لو مفيش كلمة بحث */
async function driveSearch(env, query, count) {
  const n = Math.min(20, Math.max(1, Math.round(Number(count) || 10)));
  const q = String(query || '').trim();
  const params = new URLSearchParams({
    q: q ? "name contains '" + driveEscape(q) + "' and trashed=false" : 'trashed=false',
    pageSize: String(n),
    orderBy: 'modifiedTime desc',
    fields: 'files(id,name,mimeType,modifiedTime,size,webViewLink)'
  });
  const r = await googleApiFetch(env, DRIVE_API + '/files?' + params.toString());
  const d = await r.json().catch(() => null);
  return ((d && d.files) || []).map(driveFileRow);
}

async function toolDriveFind(env, a) {
  const q = String(a.query || '').trim();
  const files = await driveSearch(env, q, a.count);
  return {
    query: q,
    count: files.length,
    files,
    note: files.length ? '' : (q ? 'مفيش ملف بالاسم ده.' : 'مفيش ملفات.')
  };
}

async function driveFindExactName(env, name) {
  const params = new URLSearchParams({
    q: "name='" + driveEscape(name) + "' and trashed=false",
    pageSize: '5',
    fields: 'files(id,name,mimeType,modifiedTime,size,webViewLink)'
  });
  const r = await googleApiFetch(env, DRIVE_API + '/files?' + params.toString());
  const d = await r.json().catch(() => null);
  const files = ((d && d.files) || []).filter((f) => f.mimeType !== 'application/vnd.google-apps.folder');
  return files[0] || null;
}

async function driveResolveFile(env, ref) {
  const s = String(ref || '').trim();
  if (/^[A-Za-z0-9_-]{20,}$/.test(s)) {
    try {
      const r = await googleApiFetch(env, DRIVE_API + '/files/' + encodeURIComponent(s) + '?fields=id,name,mimeType,modifiedTime,size,webViewLink');
      const d = await r.json().catch(() => null);
      if (d && d.id) return d;
    } catch (e) { /* يمكن ده اسم شبه الـid، نكمل بحث */ }
  }
  const files = (await driveSearch(env, s, 20)).filter((f) => f.mimeType !== 'application/vnd.google-apps.folder');
  if (!files.length) return null;
  const exact = files.find((f) => String(f.name).toLowerCase() === s.toLowerCase());
  if (exact) return exact;
  if (files.length === 1) return files[0];
  throw new Error('في أكتر من ملف بالاسم ده: ' + files.map((f) => f.name).join(' / ') + ' — حدد اسم أدق');
}

async function driveExportBytes(env, id, mime) {
  const r = await googleApiFetch(env, DRIVE_API + '/files/' + encodeURIComponent(id) + '/export?mimeType=' + encodeURIComponent(mime));
  return new Uint8Array(await r.arrayBuffer());
}

async function driveMediaBytes(env, id) {
  const r = await googleApiFetch(env, DRIVE_API + '/files/' + encodeURIComponent(id) + '?alt=media');
  return new Uint8Array(await r.arrayBuffer());
}

/* قراءة ملف كنص: مستند جوجل، شيت، سلايدات، أو ملف نصي */
async function toolDriveRead(env, a) {
  const ref = String(a.file || '').trim();
  if (!ref) throw new Error('محتاج اسم الملف أو الـid');
  const meta = await driveResolveFile(env, ref);
  if (!meta) throw new Error('مش لاقي ملف بالاسم: ' + ref);
  const mt = String(meta.mimeType || '');
  let text = '';
  let how = '';
  if (mt === 'application/vnd.google-apps.document') {
    const r = await googleApiFetch(env, DRIVE_API + '/files/' + encodeURIComponent(meta.id) + '/export?mimeType=' + encodeURIComponent('text/plain'));
    text = await r.text(); how = 'مستند جوجل → نص';
  } else if (mt === 'application/vnd.google-apps.spreadsheet') {
    const r = await googleApiFetch(env, DRIVE_API + '/files/' + encodeURIComponent(meta.id) + '/export?mimeType=' + encodeURIComponent('text/csv'));
    text = await r.text(); how = 'شيت → CSV';
  } else if (mt === 'application/vnd.google-apps.presentation') {
    const r = await googleApiFetch(env, DRIVE_API + '/files/' + encodeURIComponent(meta.id) + '/export?mimeType=' + encodeURIComponent('text/plain'));
    text = await r.text(); how = 'سلايدات → نص';
  } else if (mt === 'application/vnd.google-apps.folder') {
    throw new Error('ده فولدر مش ملف');
  } else if (/^text\/|json|xml|csv/i.test(mt) || /\.(txt|md|csv|json|html|log|srt|vtt)$/i.test(meta.name || '')) {
    if (Number(meta.size || 0) > DRIVE_MAX_BYTES) throw new Error('الملف كبير (' + Math.round(Number(meta.size) / 1024) + ' كيلو) ومش هينفع أقراه كله هنا — أقدر أبعتهولك في تيليجرام بدل كده.');
    const r = await googleApiFetch(env, DRIVE_API + '/files/' + encodeURIComponent(meta.id) + '?alt=media');
    text = await r.text();
    if (/html/i.test(mt) || /\.html?$/i.test(meta.name || '')) text = mailHtmlToText(text);
    how = 'ملف نصي';
  } else if (mt === 'application/pdf') {
    throw new Error('الملف PDF ومش بعرف أقراه كنص. أقدر أبعتهولك في تيليجرام وتقراه بنفسك، أو تبعتهولي كملف هنا.');
  } else {
    throw new Error('نوع الملف (' + driveTypeLabel(mt) + ') مش نص فمش هقدر أقراه — بس أقدر أبعتهولك في تيليجرام.');
  }
  return {
    id: meta.id,
    name: meta.name || '',
    type: driveTypeLabel(mt),
    how,
    chars: text.length,
    text: text.slice(0, DRIVE_TEXT_CHARS),
    truncated: text.length > DRIVE_TEXT_CHARS
  };
}

/* تنزيل الملف وتبعيته في تيليجرام (مستند جوجل/سلايدات → PDF، شيت → CSV) */
async function toolDriveSend(env, a) {
  const ref = String(a.file || '').trim();
  if (!ref) throw new Error('محتاج اسم الملف أو الـid');
  const chatId = String(env.ALLOWED_CHAT_ID || '').trim();
  if (!chatId) throw new Error('مفيش شات متظبط على السيرفر');
  const meta = await driveResolveFile(env, ref);
  if (!meta) throw new Error('مش لاقي ملف بالاسم: ' + ref);
  const mt = String(meta.mimeType || '');
  let bytes = null;
  let filename = meta.name || 'file';
  let mime = mt || 'application/octet-stream';
  let note = '';
  if (mt === 'application/vnd.google-apps.document' || mt === 'application/vnd.google-apps.presentation') {
    bytes = await driveExportBytes(env, meta.id, 'application/pdf');
    filename = (meta.name || 'document') + '.pdf';
    mime = 'application/pdf';
    note = 'اتحوّل PDF';
  } else if (mt === 'application/vnd.google-apps.spreadsheet') {
    bytes = await driveExportBytes(env, meta.id, 'text/csv');
    filename = (meta.name || 'sheet') + '.csv';
    mime = 'text/csv';
    note = 'اتحوّل CSV';
  } else if (mt === 'application/vnd.google-apps.folder') {
    throw new Error('ده فولدر — أقدر أبعت ملف واحد بس');
  } else if (/^application\/vnd\.google-apps\./.test(mt)) {
    throw new Error('النوع ده من ملفات جوجل مش بيتنزّل');
  } else {
    bytes = await driveMediaBytes(env, meta.id);
  }
  if (!bytes || !bytes.length) throw new Error('الملف فاضي أو مقدرتش أنزّله');
  if (bytes.length > DRIVE_SEND_MAX) {
    throw new Error('الملف ' + Math.round(bytes.length / 1048576) + ' ميجا وأكبر من حد تيليجرام (' + Math.round(DRIVE_SEND_MAX / 1048576) + ' ميجا). نزّله من درايف مباشرة.');
  }
  const caption = '📂 ' + (meta.name || '') + (note ? ' · ' + note : '');
  const ok = await tgUpload(env, 'sendDocument', 'document', filename, mime, bytes, { chat_id: chatId, caption });
  if (!ok) throw new Error('تيليجرام رفض الملف');
  return { ok: true, sent: filename, bytes: bytes.length, from: meta.name || '', note: note ? note + ' واتبعت في تيليجرام' : 'اتبعت في تيليجرام' };
}

/* رفع ملف جديد بس — لو في ملف بنفس الاسم بنرفض بدل ما نكتب فوقه */
async function toolDriveUpload(env, a) {
  const name = String(a.name || '').trim();
  const content = String(a.content == null ? '' : a.content);
  if (!name) throw new Error('محتاج اسم الملف');
  if (!content.trim()) throw new Error('محتاج المحتوى اللي هيرتفع');
  const existing = await driveFindExactName(env, name);
  if (existing) {
    throw new Error('في ملف على درايف بنفس الاسم (' + existing.name + ') — مش بكتب فوق ملف موجود. اختار اسم تاني.');
  }
  const meta = { name, mimeType: /\.md$/i.test(name) ? 'text/markdown' : 'text/plain' };
  const boundary = 'monob' + Date.now();
  const body = '--' + boundary + '\r\n' +
    'Content-Type: application/json; charset=UTF-8\r\n\r\n' + JSON.stringify(meta) + '\r\n' +
    '--' + boundary + '\r\n' +
    'Content-Type: ' + meta.mimeType + '; charset=UTF-8\r\n\r\n' + content + '\r\n' +
    '--' + boundary + '--';
  const r = await googleApiFetch(env, DRIVE_UPLOAD_API + '/files?uploadType=multipart&fields=id,name,webViewLink', {
    method: 'POST',
    headers: { 'Content-Type': 'multipart/related; boundary=' + boundary },
    body
  });
  const d = await r.json().catch(() => null);
  return {
    ok: true,
    created: true,
    id: (d && d.id) || '',
    name: (d && d.name) || name,
    link: (d && d.webViewLink) || '',
    note: 'ملف جديد اتحفظ على درايف.'
  };
}

/* ---------- ملفات جاهزة: PDF · Word · Excel · PowerPoint ----------
   الطريقة: بنعمل مستند جوجل أصلي على درايف (drive.file)، بنظبط العربي RTL، وبعدين بنصدّره
   بالصيغة المطلوبة (drive.readonly) ونبعته في تيليجرام. مفيش مسح — المستند الأصلي بيفضل
   موجود عشان مروان يقدر يعدّل عليه. */
const DOCS_API = 'https://docs.googleapis.com/v1/documents';
const SHEETS_API = 'https://sheets.googleapis.com/v4/spreadsheets';
const SLIDES_API = 'https://slides.googleapis.com/v1/presentations';
const PDF_FOLDER_NAME = 'MONO PDFs';
const FILE_MAX_CHARS = 40000;

const OFFICE = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
};

function hasArabic(s) { return /[\u0600-\u06FF]/.test(String(s || '')); }

function pdfSafeName(s) {
  const t = String(s || '').replace(/[\\/:*?"<>|\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
  return (t || 'ملف').slice(0, 80);
}

/* تاريخ بالعربي للستايل */
function arabicDate() {
  const p = tzParts(new Date(), CAL_TZ);
  const mo = ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'];
  const dy = ['الأحد','الاثنين','الثلاثاء','الأربعاء','الخميس','الجمعة','السبت'];
  const wd = new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay();
  return dy[wd] + ' ' + p.day + ' ' + mo[p.month - 1] + ' ' + p.year;
}

function isoDate() {
  const p = tzParts(new Date(), CAL_TZ);
  const two = (n) => String(n).padStart(2, '0');
  return p.year + '-' + two(p.month) + '-' + two(p.day);
}

function cairoStamp() {
  const p = tzParts(new Date(), CAL_TZ);
  const two = (n) => String(n).padStart(2, '0');
  return p.year + '-' + two(p.month) + '-' + two(p.day) + ' ' + two(p.hour) + ':' + two(p.minute);
}

/* مستند/شيت/عرض جديد على درايف من نص.
   بنحاول نحطه في ملفات التطبيق المخفية، ولو درايف رفض (ملفات جوجل مش بتتعمل هناك)
   بنعمله في فولدر «MONO PDFs». */
async function driveCreateNative(env, name, nativeMime, mediaText, mediaMime) {
  const boundary = 'monob' + Date.now();
  const build = (meta) => '--' + boundary + '\r\n' +
    'Content-Type: application/json; charset=UTF-8\r\n\r\n' + JSON.stringify(meta) + '\r\n' +
    '--' + boundary + '\r\n' +
    'Content-Type: ' + mediaMime + '; charset=UTF-8\r\n\r\n' + mediaText + '\r\n' +
    '--' + boundary + '--';
  const url = DRIVE_UPLOAD_API + '/files?uploadType=multipart&fields=id,name,webViewLink';
  const post = async (meta) => {
    const r = await googleApiFetch(env, url, {
      method: 'POST',
      headers: { 'Content-Type': 'multipart/related; boundary=' + boundary },
      body: build(meta)
    });
    return await r.json().catch(() => null);
  };

  let lastErr = null;
  try {
    const d = await post({ name, mimeType: nativeMime, parents: ['appDataFolder'] });
    if (d && d.id) return { id: d.id, name: d.name || name, link: d.webViewLink || '', where: 'appdata' };
  } catch (e) { lastErr = e; }
  try {
    const folderId = await driveEnsureFolder(env, PDF_FOLDER_NAME);
    const meta = { name, mimeType: nativeMime };
    if (folderId) meta.parents = [folderId];
    const d = await post(meta);
    if (d && d.id) return { id: d.id, name: d.name || name, link: d.webViewLink || '', where: 'folder' };
  } catch (e) { lastErr = e; }
  throw lastErr || new Error('مقدرتش أعمل الملف على درايف');
}

async function driveEnsureFolder(env, name) {
  const params = new URLSearchParams({
    q: "name='" + driveEscape(name) + "' and mimeType='application/vnd.google-apps.folder' and trashed=false",
    pageSize: '1',
    fields: 'files(id,name)'
  });
  const r = await googleApiFetch(env, DRIVE_API + '/files?' + params.toString());
  const d = await r.json().catch(() => null);
  const found = ((d && d.files) || [])[0];
  if (found && found.id) return found.id;
  const cr = await googleApiFetch(env, DRIVE_API + '/files?fields=id', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, mimeType: 'application/vnd.google-apps.folder' })
  });
  const c = await cr.json().catch(() => null);
  return (c && c.id) || '';
}

/* ---------- التايبوجرافي: خط عربي + خط لاتيني متوافقين، واتجاه RTL ---------- */
const FONT_AR = 'Cairo';        // خط عربي واضح وحديث (Google Fonts)
const FONT_LATIN = 'Roboto';    // الخط اللاتيني اللي بيكمّله
const BODY_PT = 12;
const TITLE_PT = 18;

function isArabicCp(cp) {
  return (cp >= 0x0600 && cp <= 0x06FF) || (cp >= 0x0750 && cp <= 0x077F) ||
         (cp >= 0x08A0 && cp <= 0x08FF) || (cp >= 0xFB50 && cp <= 0xFDFF) ||
         (cp >= 0xFE70 && cp <= 0xFEFF);
}

function isLatinCp(cp) {
  return (cp >= 0x41 && cp <= 0x5A) || (cp >= 0x61 && cp <= 0x7A) || (cp >= 0xC0 && cp <= 0x24F);
}

/* نطاقات النص حسب الكتابة: عربي ولا لاتيني. المسافات والعلامات والأرقام بتتبع اللي قبلها
   عشان منقطعش الكلمة. base = أول index للنص ده في المستند. */
function scriptRanges(text, base) {
  const out = [];
  let cur = null;
  for (let i = 0; i < text.length; i++) {
    const cp = text.codePointAt(i);
    const kind = isArabicCp(cp) ? 1 : (isLatinCp(cp) ? 2 : 0);
    if (kind === 0) {
      if (cur) cur.endIndex = base + i + 1;
      continue;
    }
    if (cur && cur.kind === kind) cur.endIndex = base + i + 1;
    else {
      if (cur) out.push(cur);
      cur = { kind, startIndex: base + i, endIndex: base + i + 1 };
    }
  }
  if (cur) out.push(cur);
  return out;
}

/* مستند جوجل: اتجاه RTL + خط عربي للنص كله + خط لاتيني للنطاقات اللاتينية + عنوان بولد */
/* نص المستند المنظم: عنوان + سطر إعداد + سطر أرقام + أقسام بنقط */
function buildDocText(title, blocks) {
  const out = [title, 'إعداد MONO · ' + arabicDate()];
  const kpi = blocks.find((b) => b.kind === 'kpi');
  if (kpi) out.push(kpi.items.map((i) => i.value + ' ' + i.label).join(' · '));
  for (const b of blocks) {
    if (b.kind === 'kpi') continue;
    if (b.kind === 'list') {
      out.push('');
      out.push(b.title || 'ملاحظات');
      for (const it of b.items) out.push('• ' + it);
    } else {
      out.push('');
      for (const l of (b.lines || [])) out.push(l);
    }
  }
  return out.join('\n');
}

/* جدول الشيت: القسم | البند | القيمة */
function buildSheetGrid(title, blocks) {
  const rows = [[title, '', ''], ['القسم', 'البند', 'القيمة']];
  for (const b of blocks) {
    if (b.kind === 'kpi') {
      for (const it of b.items) rows.push(['ملخص سريع', it.label, it.value]);
    } else if (b.kind === 'list') {
      for (const it of b.items) rows.push([b.title || 'ملاحظات', it, '']);
    } else {
      for (const l of (b.lines || [])) rows.push(['ملاحظات', l, '']);
    }
  }
  return rows;
}

function toCsv(rows) {
  return rows.map((r) => r.map((c) => {
    const v = String(c == null ? '' : c);
    return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  }).join(',')).join('\n');
}

async function docsFormat(env, docId) {
  const g = await googleApiFetch(env, DOCS_API + '/' + encodeURIComponent(docId));
  const doc = await g.json().catch(() => null);
  const content = (doc && doc.body && doc.body.content) || [];
  if (!content.length) return { ok: false, error: 'المستند فاضي' };
  const endIndex = Number(content[content.length - 1].endIndex || 2);
  if (endIndex <= 2) return { ok: false, error: 'المستند فاضي' };

  const arRuns = [];
  const latRuns = [];
  let titleEnd = 0;
  for (const el of content) {
    for (const e of (el.paragraph && el.paragraph.elements) || []) {
      const tr = e.textRun;
      if (!tr || !tr.content) continue;
      const base = Number(e.startIndex || 0);
      if (!titleEnd) {
        const nl = tr.content.indexOf('\n');
        titleEnd = nl >= 0 ? base + nl : base + tr.content.length;
      }
      for (const r of scriptRanges(tr.content, base)) (r.kind === 1 ? arRuns : latRuns).push(r);
    }
  }

  const requests = [{
    updateParagraphStyle: {
      range: { startIndex: 1, endIndex: endIndex - 1 },
      paragraphStyle: { direction: 'RIGHT_TO_LEFT', alignment: 'START' },
      fields: 'direction,alignment'
    }
  }, {
    updateTextStyle: {
      range: { startIndex: 1, endIndex: endIndex - 1 },
      textStyle: { weightedFontFamily: { fontFamily: FONT_AR, weight: 400 }, fontSize: { magnitude: BODY_PT, unit: 'PT' } },
      fields: 'weightedFontFamily,fontSize'
    }
  }];
  for (const r of latRuns.slice(0, 200)) {
    requests.push({
      updateTextStyle: {
        range: { startIndex: r.startIndex, endIndex: r.endIndex },
        textStyle: { weightedFontFamily: { fontFamily: FONT_LATIN, weight: 400 } },
        fields: 'weightedFontFamily'
      }
    });
  }
  if (titleEnd > 1) {
    requests.push({
      updateTextStyle: {
        range: { startIndex: 1, endIndex: titleEnd },
        textStyle: { weightedFontFamily: { fontFamily: FONT_AR, weight: 700 }, fontSize: { magnitude: 26, unit: 'PT' }, bold: true, foregroundColor: { color: { rgbColor: rgbOf(ST.ink) } } },
        fields: 'weightedFontFamily,fontSize,bold,foregroundColor'
      }
    });
  }

  /* عناوين الأقسام بلون MONO وخلفية فاتحة، والعناصر بخط أصغر */
  const paras = [];
  for (const el of content) {
    if (!el.paragraph) continue;
    const t = ((el.paragraph.elements || []).map((e) => (e.textRun ? e.textRun.content : '')).join('')).replace(/\n$/, '');
    paras.push({ start: Number(el.startIndex || 1), end: Number(el.endIndex || 1), text: t });
  }
  for (let i = 1; i < paras.length; i++) {
    const pr = paras[i];
    if (pr.end - pr.start <= 1) {
      requests.push({
        updateTextStyle: {
          range: { startIndex: pr.start, endIndex: pr.end },
          textStyle: { weightedFontFamily: { fontFamily: FONT_AR, weight: 400 }, fontSize: { magnitude: 5, unit: 'PT' } },
          fields: 'weightedFontFamily,fontSize'
        }
      });
      requests.push({
        updateParagraphStyle: {
          range: { startIndex: pr.start, endIndex: pr.end },
          paragraphStyle: { spaceAbove: { magnitude: 0, unit: 'PT' }, spaceBelow: { magnitude: 0, unit: 'PT' } },
          fields: 'spaceAbove,spaceBelow'
        }
      });
      continue;
    }
    if (pr.end - pr.start < 2) continue;
    const isBullet = /^[-•*·]\s/.test(pr.text);
    /* سطر الأرقام: شريط فاتح بأرقام زرقاء */
    if (/^[\d٠-٩]{1,6}\s/.test(pr.text) && pr.text.indexOf(' · ') >= 0) {
      requests.push({
        updateTextStyle: {
          range: { startIndex: pr.start, endIndex: pr.end - 1 },
          textStyle: { weightedFontFamily: { fontFamily: FONT_AR, weight: 700 }, fontSize: { magnitude: 11, unit: 'PT' }, bold: true, foregroundColor: { color: { rgbColor: rgbOf(ST.ink) } } },
          fields: 'weightedFontFamily,fontSize,bold,foregroundColor'
        }
      });
      requests.push({
        updateParagraphStyle: {
          range: { startIndex: pr.start, endIndex: pr.end },
          paragraphStyle: { shading: { backgroundColor: { color: { rgbColor: rgbOf(ST.blueSoft) } } }, spaceAbove: { magnitude: 6, unit: 'PT' }, spaceBelow: { magnitude: 0, unit: 'PT' } },
          fields: 'shading,spaceAbove,spaceBelow'
        }
      });
      const re = /[\d٠-٩]{1,6}/g;
      let m;
      while ((m = re.exec(pr.text))) {
        requests.push({
          updateTextStyle: {
            range: { startIndex: pr.start + m.index, endIndex: pr.start + m.index + m[0].length },
            textStyle: { weightedFontFamily: { fontFamily: FONT_AR, weight: 700 }, fontSize: { magnitude: 16, unit: 'PT' }, bold: true, foregroundColor: { color: { rgbColor: rgbOf(ST.blue) } } },
            fields: 'weightedFontFamily,fontSize,bold,foregroundColor'
          }
        });
      }
      continue;
    }
    const nextBullet = i + 1 < paras.length && /^[-•*·]\s/.test(paras[i + 1].text);
    if (!isBullet && nextBullet && pr.text.length < 80) {
      requests.push({
        updateTextStyle: {
          range: { startIndex: pr.start, endIndex: pr.end - 1 },
          textStyle: { weightedFontFamily: { fontFamily: FONT_AR, weight: 700 }, fontSize: { magnitude: 15, unit: 'PT' }, bold: true, foregroundColor: { color: { rgbColor: rgbOf(ST.blue) } } },
          fields: 'weightedFontFamily,fontSize,bold,foregroundColor'
        }
      });
      requests.push({
        updateParagraphStyle: {
          range: { startIndex: pr.start, endIndex: pr.end },
          paragraphStyle: { shading: { backgroundColor: { color: { rgbColor: rgbOf(ST.blueSoft) } } }, spaceAbove: { magnitude: 0, unit: 'PT' }, spaceBelow: { magnitude: 6, unit: 'PT' } },
          fields: 'shading,spaceAbove,spaceBelow'
        }
      });
    } else if (i === 1 && !isBullet && pr.text.length < 90) {
      requests.push({
        updateTextStyle: {
          range: { startIndex: pr.start, endIndex: pr.end - 1 },
          textStyle: { weightedFontFamily: { fontFamily: FONT_AR, weight: 400 }, fontSize: { magnitude: 11, unit: 'PT' }, foregroundColor: { color: { rgbColor: rgbOf(ST.muted) } } },
          fields: 'weightedFontFamily,fontSize,foregroundColor'
        }
      });
    }
  }
  /* النقط: مسافة بادئة معلّقة عشان السطر التاني يفضل متزوق تحت النص */
  for (const pr of paras) {
    if (!/^[-•*·]\s/.test(pr.text) || pr.end - pr.start < 4) continue;
    requests.push({
      updateParagraphStyle: {
        range: { startIndex: pr.start, endIndex: pr.end },
        paragraphStyle: { indentStart: { magnitude: 16, unit: 'PT' }, indentFirstLine: { magnitude: -16, unit: 'PT' }, spaceAbove: { magnitude: 2, unit: 'PT' }, spaceBelow: { magnitude: 2, unit: 'PT' } },
        fields: 'indentStart,indentFirstLine,spaceAbove,spaceBelow'
      }
    });
  }

  const r = await googleApiFetch(env, DOCS_API + '/' + encodeURIComponent(docId) + ':batchUpdate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ requests })
  });
  const d = await r.json().catch(() => null);
  return { ok: !!d, latinRuns: latRuns.length, arabicRuns: arRuns.length };
}

/* الشيت: خط لكل خلية حسب لغتها + صف عناوين بولد بخلفية + اتجاه يمين-لشمال */
function csvGrid(text) {
  return String(text || '').split('\n').map((line) => line.replace(/\r$/, '').split(/[,\t;]/).map((c) => c.replace(/^"|"$/g, '').trim()));
}

async function sheetsFormat(env, spreadsheetId, title, blocks) {
  /* معرّف الشيت الداخلي (gid) مش دايمًا 0 — لازم نقراه الأول */
  const meta = await googleApiFetch(env, SHEETS_API + '/' + encodeURIComponent(spreadsheetId) + '?fields=sheets(properties(sheetId))');
  const md = await meta.json().catch(() => null);
  const gid = Number(((md && md.sheets && md.sheets[0] && md.sheets[0].properties) || {}).sheetId || 0);

  const grid = buildSheetGrid(title, blocks);
  const rows = grid.length;
  const cols = 3;
  const requests = [{
    updateSheetProperties: { properties: { sheetId: gid, rightToLeft: true, gridProperties: { frozenRowCount: 2 } }, fields: 'rightToLeft,gridProperties.frozenRowCount' }
  }, {
    /* عنوان التقرير فوق الجدول */
    mergeCells: { range: { sheetId: gid, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: cols }, mergeType: 'MERGE_ALL' }
  }, {
    repeatCell: {
      range: { sheetId: gid, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: cols },
      cell: { userEnteredFormat: {
        backgroundColor: rgbOf('#FFFFFF'),
        verticalAlignment: 'MIDDLE',
        textFormat: { bold: true, fontFamily: FONT_AR, fontSize: 15, foregroundColor: rgbOf(ST.ink) }
      } },
      fields: 'userEnteredFormat.backgroundColor,userEnteredFormat.verticalAlignment,userEnteredFormat.textFormat'
    }
  }, {
    updateDimensionProperties: { range: { sheetId: gid, dimension: 'ROWS', startIndex: 0, endIndex: 1 }, properties: { pixelSize: 42 }, fields: 'pixelSize' }
  }, {
    /* صف العناوين */
    repeatCell: {
      range: { sheetId: gid, startRowIndex: 1, endRowIndex: 2, startColumnIndex: 0, endColumnIndex: cols },
      cell: { userEnteredFormat: {
        backgroundColor: rgbOf(ST.blue),
        verticalAlignment: 'MIDDLE',
        horizontalAlignment: 'RIGHT',
        textFormat: { bold: true, fontFamily: FONT_AR, fontSize: 11, foregroundColor: rgbOf('#FFFFFF') }
      } },
      fields: 'userEnteredFormat.backgroundColor,userEnteredFormat.verticalAlignment,userEnteredFormat.horizontalAlignment,userEnteredFormat.textFormat'
    }
  }, {
    updateDimensionProperties: { range: { sheetId: gid, dimension: 'ROWS', startIndex: 1, endIndex: 2 }, properties: { pixelSize: 30 }, fields: 'pixelSize' }
  }, {
    /* كل الجدول: خط Cairo، محاذاة يمين، ووسط رأسي */
    repeatCell: {
      range: { sheetId: gid, startRowIndex: 2, endRowIndex: rows, startColumnIndex: 0, endColumnIndex: cols },
      cell: { userEnteredFormat: {
        verticalAlignment: 'MIDDLE',
        horizontalAlignment: 'RIGHT',
        textFormat: { fontFamily: FONT_AR, fontSize: 11, foregroundColor: rgbOf(ST.ink) },
        borders: { bottom: { style: 'SOLID', color: rgbOf('#E6EDF7') } }
      } },
      fields: 'userEnteredFormat.verticalAlignment,userEnteredFormat.horizontalAlignment,userEnteredFormat.textFormat,userEnteredFormat.borders'
    }
  }, {
    /* عمود القيمة: أرقام زرقاء بولد في النص */
    repeatCell: {
      range: { sheetId: gid, startRowIndex: 2, endRowIndex: rows, startColumnIndex: 2, endColumnIndex: 3 },
      cell: { userEnteredFormat: {
        horizontalAlignment: 'CENTER',
        textFormat: { bold: true, fontFamily: FONT_AR, fontSize: 12, foregroundColor: rgbOf(ST.blue) }
      } },
      fields: 'userEnteredFormat.horizontalAlignment,userEnteredFormat.textFormat'
    }
  }, {
    /* عمود البند: يلتف لو طويل */
    repeatCell: {
      range: { sheetId: gid, startRowIndex: 2, endRowIndex: rows, startColumnIndex: 0, endColumnIndex: 2 },
      cell: { userEnteredFormat: { wrapStrategy: 'WRAP' } },
      fields: 'userEnteredFormat.wrapStrategy'
    }
  }, {
    /* عمود القسم بلون باهت */
    repeatCell: {
      range: { sheetId: gid, startRowIndex: 2, endRowIndex: rows, startColumnIndex: 0, endColumnIndex: 1 },
      cell: { userEnteredFormat: { textFormat: { bold: true, fontFamily: FONT_AR, fontSize: 11, foregroundColor: rgbOf(ST.muted) } } },
      fields: 'userEnteredFormat.textFormat'
    }
  }];

  /* تظليل الصفوف بالتبادل */
  for (let ri = 2; ri < rows; ri++) {
    if ((ri - 2) % 2 === 1) {
      requests.push({
        repeatCell: {
          range: { sheetId: gid, startRowIndex: ri, endRowIndex: ri + 1, startColumnIndex: 0, endColumnIndex: cols },
          cell: { userEnteredFormat: { backgroundColor: rgbOf('#F7FAFF') } },
          fields: 'userEnteredFormat.backgroundColor'
        }
      });
    }
  }

  requests.push({
    updateDimensionProperties: { range: { sheetId: gid, dimension: 'ROWS', startIndex: 2, endIndex: rows }, properties: { pixelSize: 27 }, fields: 'pixelSize' }
  });

  const widths = [200, 380, 90];
  widths.forEach((px, ci) => requests.push({
    updateDimensionProperties: {
      range: { sheetId: gid, dimension: 'COLUMNS', startIndex: ci, endIndex: ci + 1 },
      properties: { pixelSize: px },
      fields: 'pixelSize'
    }
  }));

  const r = await googleApiFetch(env, SHEETS_API + '/' + encodeURIComponent(spreadsheetId) + ':batchUpdate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ requests })
  });
  const d = await r.json().catch(() => null);
  return { ok: !!d, rows, cols, requests: requests.length };
}

/* الشرائح: أول شريحة عنوان، وكل بلوك بعده شريحة بعنوان ونقط */
function parseSlideBlocks(text) {
  return String(text || '')
    .split(/^\s*-{3,}\s*$/m)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => {
      const lines = p.split('\n').map((l) => l.trim()).filter(Boolean);
      return { title: lines[0] || '', body: lines.slice(1).map((l) => l.replace(/^[-•*]\s*/, '')) };
    });
}

async function slidesBuild(env, title, blocks) {
  const cr = await googleApiFetch(env, SLIDES_API, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title })
  });
  const pres = await cr.json().catch(() => null);
  const pid = (pres && pres.presentationId) || '';
  if (!pid) throw new Error('مقدرتش أعمل عرض على درايف');

  const first = (pres.slides && pres.slides[0]) || {};
  const els = first.pageElements || [];
  const phId = (type) => {
    const el = els.find((e) => e.shape && e.shape.placeholder && e.shape.placeholder.type === type);
    return (el && el.objectId) || '';
  };
  const titleObj = phId('TITLE') || phId('CENTERED_TITLE');
  const subObj = phId('SUBTITLE');

  const rtl = hasArabic(title + ' ' + blocks.map((b) => b.title + ' ' + b.body.join(' ')).join(' '));
  const reqs = [];
  const texts = [];                                   // {id, text, pt} لكل نص في العرض
  const head = blocks[0] || { title, body: [] };
  if (titleObj) { reqs.push({ insertText: { objectId: titleObj, text: head.title || title } }); texts.push({ id: titleObj, text: head.title || title, pt: 32 }); }
  if (subObj && head.body.length) { const st = head.body.join('\n'); reqs.push({ insertText: { objectId: subObj, text: st } }); texts.push({ id: subObj, text: st, pt: 18 }); }

  blocks.slice(1).forEach((b, i) => {
    const tId = 'monoTitle' + i;
    const bId = 'monoBody' + i;
    reqs.push({
      createSlide: {
        insertionIndex: i + 1,
        slideLayoutReference: { predefinedLayout: 'TITLE_AND_BODY' },
        placeholderIdMappings: [
          { layoutPlaceholder: { type: 'TITLE', index: 0 }, objectId: tId },
          { layoutPlaceholder: { type: 'BODY', index: 0 }, objectId: bId }
        ]
      }
    });
    reqs.push({ insertText: { objectId: tId, text: b.title || '' } });
    texts.push({ id: tId, text: b.title || '', pt: 28 });
    if (b.body.length) {
      reqs.push({ insertText: { objectId: bId, text: b.body.join('\n') } });
      reqs.push({ createParagraphBullets: { objectId: bId, textRange: { type: 'ALL' }, bulletPreset: 'BULLET_DISC_CIRCLE_SQUARE' } });
      texts.push({ id: bId, text: b.body.join('\n'), pt: 18 });
    }
  });

  /* الخط والاتجاه لكل نص: خط عربي للنص كله، وخط لاتيني للنطاقات اللاتينية */
  for (const t of texts) {
    reqs.push({
      updateTextStyle: {
        objectId: t.id,
        textRange: { type: 'ALL' },
        style: { weightedFontFamily: { fontFamily: FONT_AR, weight: 400 }, fontSize: { magnitude: t.pt, unit: 'PT' } },
        fields: 'weightedFontFamily,fontSize'
      }
    });
    for (const r of scriptRanges(t.text, 0).filter((x) => x.kind === 2).slice(0, 60)) {
      reqs.push({
        updateTextStyle: {
          objectId: t.id,
          textRange: { type: 'FIXED_RANGE', startIndex: r.startIndex, endIndex: r.endIndex },
          style: { weightedFontFamily: { fontFamily: FONT_LATIN, weight: 400 } },
          fields: 'weightedFontFamily'
        }
      });
    }
    if (rtl) {
      reqs.push({
        updateParagraphStyle: {
          objectId: t.id,
          textRange: { type: 'ALL' },
          style: { direction: 'RIGHT_TO_LEFT', alignment: 'START' },
          fields: 'direction,alignment'
        }
      });
    }
  }

  const r = await googleApiFetch(env, SLIDES_API + '/' + encodeURIComponent(pid) + ':batchUpdate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ requests: reqs })
  });
  const d = await r.json().catch(() => null);
  if (!d || !d.presentationId) throw new Error('مقدرتش أظبط شرائح العرض');
  return { id: pid, slides: (d.slides || []).length, rtl };
}

/* الأداة الواحدة: pdf / docx / xlsx / pptx */
async function toolMakeFile(env, a) {
  const format = String(a.format || 'pdf').toLowerCase().replace(/^\./, '');
  const text = String(a.content == null ? '' : a.content).trim();
  const chatId = String(env.ALLOWED_CHAT_ID || '').trim();
  if (!chatId) throw new Error('مفيش شات متظبط على السيرفر');
  if (!OFFICE[format]) throw new Error('الصيغة «' + format + '» مش مدعومة. المتاح: pdf · docx · xlsx · pptx');
  if (!text) throw new Error('محتاج المحتوى اللي هيتحول ملف');
  if (text.length > FILE_MAX_CHARS) throw new Error('النص طويل (' + text.length + ' حرف) — أقدر أعمل ملف لحد ' + FILE_MAX_CHARS + ' حرف في المرة.');

  const title = pdfSafeName(String(a.title || '').trim() || ('ملف ' + cairoStamp()));
  let source = null;
  let notes = [];

  if (format === 'pdf' || format === 'pptx') {
    const pg = await slidesStyledPage(env, title, text);
    source = { id: pg.id, name: title, link: 'https://docs.google.com/presentation/d/' + pg.id + '/edit', where: 'slides' };
    notes.push('ستايل MONO: كروت وأيقونات وألوان');
  } else if (format === 'docx') {
    const blocks = parseStyledBlocks(text);
    source = await driveCreateNative(env, title, 'application/vnd.google-apps.document', buildDocText(title, blocks), 'text/plain');
    try {
      const f = await docsFormat(env, source.id);
      if (!f.ok) notes.push('تنسيق النص ما اكتملش');
      else notes.push('ستايل MONO: خط ' + FONT_AR + ' للعربي و' + FONT_LATIN + ' للإنجليزي');
    } catch (e) { notes.push('تنسيق النص ما اكتملش'); }
  } else if (format === 'xlsx') {
    const blocks = parseStyledBlocks(text);
    const grid = buildSheetGrid(title, blocks);
    source = await driveCreateNative(env, title, 'application/vnd.google-apps.spreadsheet', toCsv(grid), 'text/csv');
    try { await sheetsFormat(env, source.id, title, blocks); } catch (e) { notes.push('تنسيق الجدول اتخطى: ' + String((e && e.message) || e).slice(0, 140)); }
    notes.push(grid.length + ' صف × 3 أعمدة: القسم · البند · القيمة');
  } else {
    const blocks = parseSlideBlocks(text);
    if (!blocks.length) throw new Error('محتاج محتوى الشرائح');
    const s = await slidesBuild(env, title, blocks);
    source = { id: s.id, name: title, link: 'https://docs.google.com/presentation/d/' + s.id + '/edit', where: 'slides' };
    notes.push(blocks.length + ' شريحة');
  }

  const bytes = await driveExportBytes(env, source.id, OFFICE[format]);
  if (!bytes || !bytes.length) throw new Error('التصدير رجع فاضي');
  if (bytes.length > DRIVE_SEND_MAX) throw new Error('الملف طلع ' + Math.round(bytes.length / 1048576) + ' ميجا وأكبر من حد تيليجرام.');

  const filename = title + '.' + format;
  const ok = await tgUpload(env, 'sendDocument', 'document', filename, OFFICE[format], bytes, {
    chat_id: chatId,
    caption: '📄 ' + title + '.' + format
  });
  if (!ok) throw new Error('تيليجرام رفض الملف');

  return {
    ok: true,
    sent: filename,
    format,
    bytes: bytes.length,
    sourceId: source.id,
    sourceName: source.name,
    notes: notes.filter(Boolean),
    note: 'الملف اتبعت في تيليجرام، والمستند الأصلي محفوظ على درايف لو حب يعدّل عليه.'
  };
}

/* ---------- ستايل MONO (نسخة ٢): كروت وأيقونات وألوان ---------- */
const ST = {
  blue: '#2F6BFF', blueSoft: '#EAF1FF', ink: '#0F1B2D', muted: '#67758C', muted2: '#7C8AA0',
  page: '#F4F7FC', card: '#FFFFFF', border: '#EDF1F8', altBg: '#EAF1FF', altBorder: '#D8E5FF',
  teal: '#12A46B', tealBg: '#E9F7F1', orange: '#E07A15', orangeBg: '#FDF0E4', rule: '#EFF3FA', foot: '#8A97AC'
};

function rgbOf(hex) {
  const h = String(hex || '#000000').replace('#', '');
  return {
    red: parseInt(h.slice(0, 2), 16) / 255,
    green: parseInt(h.slice(2, 4), 16) / 255,
    blue: parseInt(h.slice(4, 6), 16) / 255
  };
}

function solid(hex) { return { solidFill: { color: { rgbColor: rgbOf(hex) } } }; }

/* مقاس الشريحة: 16:9 الافتراضي في جوجل سلايدز = 10×5.625 بوصة = 960×540 بكسل */
const PAGE_W = 960;
const PAGE_H = 540;
const EMU_PER_PX = 9525;      // 9144000 / 960

function emu(px) { return Math.round(px * EMU_PER_PX); }

/* تقسيم المحتوى لبلوكات: عنوان قسم + عناصر، أو أرقام KPI */
function parseStyledBlocks(text) {
  const blocks = [];
  const chunks = String(text || '').split(/\n\s*\n/);
  for (const raw of chunks) {
    const lines = raw.split('\n').map((l) => l.trim()).filter(Boolean);
    if (!lines.length) continue;
    const bullets = lines.filter((l) => /^[-•*·]\s+/.test(l));
    const plain = lines.filter((l) => !/^[-•*·]\s+/.test(l));
    const kpi = lines.every((l) => /^\s*[\d٠-٩]{1,6}\s+\S/.test(l));
    if (kpi) {
      blocks.push({ kind: 'kpi', items: lines.map((l) => {
        const m = l.match(/^\s*([\d٠-٩]{1,6})\s+(.+)$/);
        return { value: m ? m[1] : l, label: m ? m[2] : '' };
      }) });
      continue;
    }
    if (bullets.length) {
      blocks.push({ kind: 'list', title: plain[0] || '', items: bullets.map((b) => b.replace(/^[-•*·]\s+/, '')) });
      const extra = plain.slice(1);
      if (extra.length) blocks.push({ kind: 'para', lines: extra });
    } else if (plain.length === 1) {
      blocks.push({ kind: 'para', lines: plain });
    } else {
      blocks.push({ kind: 'list', title: plain[0], items: plain.slice(1) });
    }
  }
  return blocks;
}

function slideObjId(prefix, i) { return 'mono' + prefix + i; }

/* أدوات بناء عناصر الشرائح */
function addShape(reqs, o) {
  const shape = {
    objectId: o.id,
    shapeType: o.type || 'ROUND_RECTANGLE',
    elementProperties: {
      pageObjectId: o.page,
      size: { width: { magnitude: emu(o.w), unit: 'EMU' }, height: { magnitude: emu(o.h), unit: 'EMU' } },
      transform: { scaleX: 1, scaleY: 1, translateX: emu(o.x), translateY: emu(o.y), unit: 'EMU' }
    }
  };
  reqs.push({ createShape: { objectId: o.id, shapeType: shape.shapeType, elementProperties: shape.elementProperties } });
  const props = {};
  if (o.fill) props.shapeBackgroundFill = solid(o.fill);
  else props.shapeBackgroundFill = { propertyState: 'NOT_RENDERED' };
  if (o.line) {
    props.outline = { outlineFill: solid(o.line), weight: { magnitude: o.lineW || 1, unit: 'PT' } };
  } else {
    props.outline = { propertyState: 'NOT_RENDERED' };
  }
  if (o.shadow) {
    props.shadow = {
      alignment: 'BOTTOM_CENTER',
      blurRadius: { magnitude: 16, unit: 'PT' },
      alpha: 0.12,
      color: { rgbColor: rgbOf('#142850') },
      transform: { scaleX: 1, scaleY: 1, translateX: 0, translateY: 38100, unit: 'EMU' }
    };
  }
  if (Object.keys(props).length) reqs.push({ updateShapeProperties: { objectId: o.id, shapeProperties: props, fields: Object.keys(props).join(',') } });
}

function addText(reqs, o) {
  const id = o.id;
  reqs.push({ createShape: {
    objectId: id,
    shapeType: 'TEXT_BOX',
    elementProperties: {
      pageObjectId: o.page,
      size: { width: { magnitude: emu(o.w), unit: 'EMU' }, height: { magnitude: emu(o.h), unit: 'EMU' } },
      transform: { scaleX: 1, scaleY: 1, translateX: emu(o.x), translateY: emu(o.y), unit: 'EMU' }
    }
  } });
  reqs.push({ updateShapeProperties: { objectId: id, shapeProperties: { shapeBackgroundFill: { propertyState: 'NOT_RENDERED' }, outline: { propertyState: 'NOT_RENDERED' } }, fields: 'shapeBackgroundFill,outline' } });
  reqs.push({ insertText: { objectId: id, text: String(o.text || ' '), insertionIndex: 0 } });
  const style = {
    weightedFontFamily: { fontFamily: FONT_AR, weight: o.bold ? 700 : 400 },
    fontSize: { magnitude: o.size || 14, unit: 'PT' },
    foregroundColor: { opaqueColor: { rgbColor: rgbOf(o.color || ST.ink) } },
    bold: !!o.bold
  };
  reqs.push({ updateTextStyle: { objectId: id, textRange: { type: 'ALL' }, style, fields: 'weightedFontFamily,fontSize,foregroundColor,bold' } });
  reqs.push({ updateParagraphStyle: { objectId: id, textRange: { type: 'ALL' }, style: { alignment: o.align || 'START', direction: o.rtl === false ? 'LEFT_TO_RIGHT' : 'RIGHT_TO_LEFT' }, fields: 'alignment,direction' } });
  for (const r of scriptRanges(String(o.text || ''), 0).filter((x) => x.kind === 2).slice(0, 30)) {
    reqs.push({ updateTextStyle: {
      objectId: id,
      textRange: { type: 'FIXED_RANGE', startIndex: r.startIndex, endIndex: r.endIndex },
      style: { weightedFontFamily: { fontFamily: FONT_LATIN, weight: o.bold ? 700 : 400 } },
      fields: 'weightedFontFamily'
    } });
  }
}

/* صفحة كاملة بالستايل على شريحة واحدة (16:9) */
async function slidesStyledPage(env, title, text) {
  const cr = await googleApiFetch(env, SLIDES_API, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title })
  });
  const pres = await cr.json().catch(() => null);
  const pid = (pres && pres.presentationId) || '';
  if (!pid) throw new Error('مقدرتش أعمل العرض');
  const page = ((pres.slides && pres.slides[0] && pres.slides[0].objectId) || 'p1');

  const reqs = [];
  let n = 0;
  const id = (p) => slideObjId(p, n++);
  const M = 36;
  const W = PAGE_W - M * 2;

  /* الخلفية */
  addShape(reqs, { id: id('bg'), page, x: 0, y: 0, w: PAGE_W, h: PAGE_H, fill: ST.page, type: 'RECTANGLE' });

  /* الهيدر: لوجو يمين + شيب تاريخ شمال */
  addShape(reqs, { id: id('logo'), page, x: PAGE_W - M - 72, y: 26, w: 72, h: 33, fill: ST.blue, shadow: true });
  addText(reqs, { id: id('logot'), page, x: PAGE_W - M - 72, y: 35, w: 72, h: 18, text: 'MONO', size: 9, bold: true, color: '#FFFFFF', align: 'CENTER' });
  addText(reqs, { id: id('who'), page, x: PAGE_W - M - 72 - 120, y: 29, w: 112, h: 30, text: 'MONO · تقرير أسبوعي', size: 7, bold: true, color: ST.ink });
  addShape(reqs, { id: id('datec'), page, x: M, y: 27, w: 145, h: 27, fill: '#FFFFFF', line: '#E2E9F4', shadow: true });
  addText(reqs, { id: id('datet'), page, x: M, y: 33, w: 145, h: 18, text: arabicDate(), size: 7.5, color: '#41506A', align: 'CENTER' });

  /* العنوان */
  addText(reqs, { id: id('h1'), page, x: M, y: 72, w: W, h: 40, text: title, size: 22, bold: true, color: ST.ink });
  addText(reqs, { id: id('sub'), page, x: M, y: 114, w: W, h: 18, text: 'إعداد MONO · تقرير أسبوعي', size: 8, color: ST.muted });

  const blocks = parseStyledBlocks(text);
  let y = 144;

  /* صف الأرقام */
  const kpi = blocks.find((b) => b.kind === 'kpi');
  if (kpi) {
    const items = kpi.items.slice(0, 3);
    const gap = 12;
    const cw = (W - gap * (items.length - 1)) / items.length;
    const tint = [[ST.blueSoft, ST.blue], [ST.tealBg, ST.teal], [ST.orangeBg, ST.orange]];
    items.forEach((it, i) => {
      const x = PAGE_W - M - cw - i * (cw + gap);
      addShape(reqs, { id: id('kc'), page, x, y, w: cw, h: 96, fill: '#FFFFFF', line: ST.border, shadow: true });
      addShape(reqs, { id: id('ki'), page, x: x + cw - 16 - 30, y: y + 14, w: 30, h: 30, fill: tint[i % 3][0] });
      addText(reqs, { id: id('kn'), page, x: x + 15, y: y + 33, w: cw - 30, h: 32, text: it.value, size: 20, bold: true, color: ST.ink, align: 'START' });
      addText(reqs, { id: id('kl'), page, x: x + 15, y: y + 65, w: cw - 30, h: 18, text: it.label, size: 7.5, color: ST.muted, align: 'START' });
    });
    y += 96 + 14;
  }

  /* الكروت */
  const rest = blocks.filter((b) => b.kind !== 'kpi').slice(0, 2);
  const gapX = 12;
  const cw = rest.length > 1 ? (W - gapX) / 2 : W;
  const cardH = PAGE_H - y - 46;
  rest.forEach((b, bi) => {
    const items = (b.kind === 'list' ? b.items : (b.lines || [])).slice(0, 5);
    const alt = bi === 1 && rest.length > 1;
    const x = rest.length > 1 ? (PAGE_W - M - cw - bi * (cw + gapX)) : M;
    addShape(reqs, { id: id('cd'), page, x, y, w: cw, h: cardH, fill: alt ? ST.altBg : '#FFFFFF', line: alt ? ST.altBorder : ST.border, shadow: !alt });
    addShape(reqs, { id: id('bar'), page, x: x + cw - 21 - 4, y: y + 18, w: 4, h: 20, fill: alt ? ST.ink : ST.blue });
    addText(reqs, { id: id('ch'), page, x: x + 18, y: y + 16, w: cw - 21 - 4 - 18 - 10, h: 24, text: b.title || 'ملاحظات', size: 11, bold: true, color: ST.ink });
    const rowH = Math.min(34, Math.floor((cardH - 52) / Math.max(1, items.length)));
    items.forEach((it, i) => {
      const ry = y + 48 + i * rowH;
      addShape(reqs, { id: id('ic'), page, x: x + cw - 21 - 20, y: ry + 3, w: 20, h: 20, fill: alt ? ST.ink : ST.blueSoft, type: 'ELLIPSE' });
      addText(reqs, { id: id('ich'), page, x: x + cw - 21 - 20, y: ry + 6, w: 20, h: 14, text: alt ? '→' : '✓', size: 6, bold: true, color: alt ? '#FFFFFF' : ST.blue, align: 'CENTER' });
      addText(reqs, { id: id('it'), page, x: x + 18, y: ry + 2, w: cw - 21 - 20 - 18 - 20, h: rowH - 2, text: it, size: 8.5, color: ST.ink });
    });
  });

  /* الفوتر */
  addShape(reqs, { id: id('fdot'), page, x: PAGE_W - M - 6, y: PAGE_H - 30, w: 6, h: 6, fill: '#C6D3E6', type: 'ELLIPSE' });
  addText(reqs, { id: id('ft'), page, x: PAGE_W - M - 6 - 70, y: PAGE_H - 34, w: 66, h: 16, text: 'MONO', size: 6.5, bold: true, color: ST.foot });
  addText(reqs, { id: id('fd'), page, x: M, y: PAGE_H - 34, w: 160, h: 16, text: isoDate(), size: 6.5, bold: true, color: ST.foot });

  const r = await googleApiFetch(env, SLIDES_API + '/' + encodeURIComponent(pid) + ':batchUpdate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ requests: reqs })
  });
  const d = await r.json().catch(() => null);
  if (!d || !d.presentationId) throw new Error('مقدرتش أظبط الصفحة');
  return { id: pid, shapes: reqs.length };
}

/* ---------- Zernio (نشر وجدولة) ---------- */
const ZERNIO_API = 'https://api.zernio.com/v2';

async function zernioKey(env) {
  return envStr(env, 'ZERNIO_KEY');
}

async function zernioApi(env, path, opts) {
  const key = await zernioKey(env);
  if (!key) throw new Error('Zernio مش متظبط على السيرفر');
  const init = { method: (opts && opts.method) || 'GET', headers: { Authorization: 'Bearer ' + key } };
  if (opts && opts.body) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(opts.body); }
  let res;
  try { res = await fetch(ZERNIO_API + path, init); } catch (e) { throw new Error('تعذر الاتصال بـZernio'); }
  const d = await res.json().catch(() => null);
  if (res.status === 401 || res.status === 403) throw new Error('Zernio رفض المفتاح (' + res.status + ')');
  if (res.status === 402) throw new Error('Zernio: الحساب محتاج رصيد/باقة للحاجة دي (402)');
  if (res.status === 422) throw new Error('Zernio رفض الطلب: ' + ((d && (d.message || d.error)) || '422'));
  if (res.status === 429) throw new Error('Zernio: طلبات كتير، استنى شوية (429)');
  if (!res.ok) throw new Error('Zernio رجّع خطأ (' + res.status + ') ' + ((d && (d.message || d.error)) || ''));
  return d;
}

async function toolZernioAccounts(env) {
  const d = await zernioApi(env, '/accounts');
  const list = (d && d.data) || [];
  return { count: list.length, accounts: list.map((a) => ({ id: a.id, platform: a.platform, name: a.username || a.displayName || '' })) };
}

async function toolZernioPost(env, a) {
  const content = String(a.content || '').trim();
  if (!content) throw new Error('محتاج نص البوست');
  const accs = (await zernioApi(env, '/accounts')).data || [];
  if (!accs.length) throw new Error('مفيش حسابات مربوطة على Zernio');
  let chosen = accs;
  if (a.platforms) {
    const wanted = String(a.platforms).toLowerCase().split(/[,\s]+/).filter(Boolean);
    chosen = accs.filter((x) => wanted.some((w) => String(x.platform).toLowerCase().includes(w) || String(x.username || '').toLowerCase().includes(w)));
    if (!chosen.length) throw new Error('مفيش حساب مطابق لـ' + a.platforms + '. المتاح: ' + accs.map((x) => x.platform).join(' / '));
  }
  const body = { content, platforms: chosen.map((x) => ({ platform: x.platform, accountId: x.id })), timezone: CAL_TZ };
  let when = '';
  if (a.publish_now) { body.publishNow = true; when = 'دلوقتي'; }
  else if (a.scheduled_for) { body.scheduledFor = calNormalizeStart(a.scheduled_for); when = body.scheduledFor; }
  else { body.isDraft = true; when = 'مسودة'; }
  const d = await zernioApi(env, '/posts', { method: 'POST', body });
  const p = (d && (d.data || d)) || {};
  return { ok: true, id: p.id || '', status: p.status || '', when, platforms: chosen.map((x) => x.platform), scheduledFor: p.scheduledFor || '' };
}

/* ---------- Buffer (GraphQL) ---------- */
const BUFFER_API = 'https://api.buffer.com';
const BUFFER_PENDING_KEY = (chatId) => 'buffer:pending:' + chatId;

/* حسابين Buffer: digital (Digital Marketing) و fable (Fable Forge) — كل واحد مفتاحه */
const BUFFER_ACCOUNTS = [
  { key: 'digital', label: 'Digital Marketing', env: 'BUFFER_API_KEY_DIGITAL' },
  { key: 'fable', label: 'Fable Forge', env: 'BUFFER_API_KEY_FABLE' }
];

function bufferConfigured(env) {
  return BUFFER_ACCOUNTS.filter((a) => String(env[a.env] || '').trim());
}

/* الحسابات المطلوبة: الكل لو مش محدد، أو حساب واحد — وحساب مكتوب غلط بيرمي خطأ بدل ما ياخد الكل */
function bufferTargets(env, account) {
  const name = String(account || '').trim();
  if (!name) return bufferConfigured(env);
  const one = bufferAccount(env, name);
  if (!one) throw new Error('حساب Buffer مش معروف: ' + name + '. المتاح: ' + bufferConfigured(env).map((a) => a.key).join(' / '));
  return [one];
}

function bufferRequireKeys(env) {
  const accs = bufferConfigured(env);
  if (!accs.length) throw new Error('Buffer مش متظبط: مفيش أي مفتاح (BUFFER_API_KEY_DIGITAL أو BUFFER_API_KEY_FABLE)');
  return accs;
}

function bufferAccount(env, name) {
  const want = String(name || '').toLowerCase().trim();
  const accs = bufferConfigured(env);
  if (!want) return accs.length === 1 ? accs[0] : null;
  return accs.find((a) => a.key === want || a.label.toLowerCase().indexOf(want) > -1) || null;
}

async function bufferGql(env, accountKey, query, variables) {
  bufferRequireKeys(env);
  const acc = bufferAccount(env, accountKey);
  if (!acc) throw new Error('حساب Buffer مش معروف: ' + (accountKey || '') + '. المتاح: ' + bufferConfigured(env).map((a) => a.key).join(' / '));
  const key = String(env[acc.env] || '');
  if (!key) throw new Error('Buffer مش متظبط: مفيش ' + acc.env);
  let res;
  try {
    res = await fetch(BUFFER_API, { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, body: JSON.stringify({ query, variables: variables || {} }) });
  } catch (e) { throw new Error('تعذر الاتصال بـBuffer'); }
  const d = await res.json().catch(() => null);
  if (!res.ok) throw new Error('Buffer رجّع ' + res.status);
  if (d && d.errors && d.errors.length) throw new Error('Buffer: ' + (d.errors[0].message || 'خطأ'));
  return d && d.data;
}

async function bufferOrgId(env, accountKey) {
  const d = await bufferGql(env, accountKey, 'query { account { organizations { id name } } }');
  const org = d && d.account && d.account.organizations && d.account.organizations[0];
  if (!org) throw new Error('مفيش organization في حساب Buffer (' + accountKey + ')');
  return org.id;
}

/* القنوات: من حساب واحد لو اتحدد، أو من الحسابين مع بعض */
async function toolBufferChannels(env, account) {
  bufferRequireKeys(env);
  const targets = bufferTargets(env, account);
  const out = [];
  for (let i = 0; i < targets.length; i++) {
    const acc = targets[i];
    const org = await bufferOrgId(env, acc.key);
    const d = await bufferGql(env, acc.key, 'query($o: OrganizationId!) { channels(input: { organizationId: $o }) { id name service displayName } }', { o: org });
    const list = (d && d.channels) || [];
    list.forEach((c) => out.push({ account: acc.key, accountLabel: acc.label, id: c.id, service: c.service, name: c.displayName || c.name || '' }));
  }
  return { count: out.length, accounts: targets.map((a) => a.key), channels: out };
}

async function toolBufferScheduled(env, account) {
  bufferRequireKeys(env);
  const targets = bufferTargets(env, account);
  const out = [];
  for (let i = 0; i < targets.length; i++) {
    const acc = targets[i];
    const org = await bufferOrgId(env, acc.key);
    const d = await bufferGql(env, acc.key, 'query($o: OrganizationId!) { posts(input: { organizationId: $o, filter: { status: [scheduled] } }) { edges { node { id text status dueAt channelService } } } }', { o: org });
    const edges = (d && d.posts && d.posts.edges) || [];
    edges.slice(0, 20).forEach((e) => out.push({ account: acc.key, id: e.node.id, text: String(e.node.text || '').slice(0, 120), dueAt: e.node.dueAt || '', channel: e.node.channelService || '', status: e.node.status || '' }));
  }
  return { count: out.length, accounts: targets.map((a) => a.key), posts: out };
}

async function toolBufferPreview(env, chatId, a) {
  const channels = await toolBufferChannels(env, a.account);
  if (!channels.count) throw new Error('مفيش قنوات مربوطة في Buffer');
  const want = String(a.channel || '').toLowerCase().trim();
  const ch = channels.channels.find((c) => c.id === a.channel) || channels.channels.find((c) => String(c.service).toLowerCase() === want) || channels.channels.find((c) => String(c.name).toLowerCase().indexOf(want) > -1);
  if (!ch) throw new Error('مش لاقي قناة: ' + a.channel + '. المتاح: ' + channels.channels.map((c) => c.account + ':' + c.service + ' (' + c.name + ')').join(' / '));
  const text = String(a.text || '').trim();
  if (!text) throw new Error('محتاج نص البوست');
  const due = calNormalizeStart(a.due_at);
  const code = String(Math.floor(100000 + Math.random() * 900000));
  try { await env.MONO_KV.put(BUFFER_PENDING_KEY(chatId), JSON.stringify({ code, account: ch.account, channelId: ch.id, channel: ch.service, text, dueAt: due, at: Date.now() }), { expirationTtl: 1800 }); } catch (e) {}
  return {
    preview: true,
    account: ch.account,
    channel: ch.service,
    channelName: ch.name,
    text,
    dueAt: due,
    code,
    note: 'ده معاينة بس — مفيش حاجة اتجدولت. لو مروان موافق، ابعتله الكود ' + code + ' وهو لازم يأكده بنفسه قبل أي جدولة.'
  };
}

async function toolBufferConfirm(env, chatId, a) {
  const raw = await env.MONO_KV.get(BUFFER_PENDING_KEY(chatId), 'json').catch(() => null);
  if (!raw || !raw.code) throw new Error('مفيش بوست مستني تأكيد');
  const code = String(a.code || '').trim();
  if (code !== String(raw.code)) throw new Error('الكود غلط — مفيش أي جدولة');
  if (Date.now() - Number(raw.at || 0) > 30 * 60 * 1000) throw new Error('المعاينة قديمة، اعمل معاينة جديدة');
  const q = 'mutation($input: CreatePostInput!) { createPost(input: $input) { __typename } }';
  await bufferGql(env, raw.account, q, { input: { channelId: raw.channelId, text: raw.text, dueAt: raw.dueAt, mode: 'customScheduled', schedulingType: 'automatic', needsApproval: false } });
  try { await env.MONO_KV.delete(BUFFER_PENDING_KEY(chatId)); } catch (e) {}
  return { ok: true, scheduled: true, account: raw.account || '', channel: raw.channel, dueAt: raw.dueAt, text: raw.text };
}

/* =====================================================================
   تطبيق MONO (PWA) — مسارات وسيطة على الـworker
   ---------------------------------------------------------------------
   كل نداء خارجي من التطبيق بيعدي من هنا. المفاتيح كلها أسرار على الـworker
   (env) ومش بتنزل للمتصفح ولا لدرايف.
   المصادقة: التطبيق بيبعت توكن جوجل بتاع مروان (ID token، أو access token)
   في هيدر Authorization: Bearer، وهنا بنتحقق منه (توقيع + aud + إيميل)
   قبل أي تنفيذ. مفيش أي مسار مفتوح من غير تحقق.
   ===================================================================== */

const APP_ALLOWED_ORIGINS = new Set([
  'https://marwanmetowlly.github.io',
  'https://mono-preview.pages.dev',
  'http://localhost:8080', 'http://127.0.0.1:8080',
  'http://localhost:8000', 'http://127.0.0.1:8000'
]);
const APP_DEFAULT_EMAIL = 'digital.mktg.journey@gmail.com';
const APP_SERVICE_HEADERS = 'Authorization, Content-Type, Accept, Notion-Version, X-GitHub-Api-Version';
const APP_MAX_BODY = 6 * 1024 * 1024;          // 6 ميجا كفاية لكل نداءات التطبيق

function appOrigin(request) {
  const o = request.headers.get('Origin') || '';
  return APP_ALLOWED_ORIGINS.has(o) ? o : 'https://marwanmetowlly.github.io';
}

function appCors(origin) {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': APP_SERVICE_HEADERS,
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin'
  };
}

function appJson(obj, status, origin) {
  return new Response(JSON.stringify(obj), {
    status: status || 200,
    headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, appCors(origin))
  });
}

/* ---------- التحقق من توكن جوجل ---------- */
let APP_JWKS = { at: 0, keys: [] };

function b64urlBytes(s) {
  const t = String(s || '').replace(/-/g, '+').replace(/_/g, '/');
  const pad = t.length % 4 ? '='.repeat(4 - (t.length % 4)) : '';
  const bin = atob(t + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function b64urlJson(s) {
  try { return JSON.parse(new TextDecoder().decode(b64urlBytes(s))); } catch (e) { return null; }
}

async function appJwks(force) {
  if (!force && APP_JWKS.keys.length && (Date.now() - APP_JWKS.at) < 3600 * 1000) return APP_JWKS.keys;
  const r = await fetch('https://www.googleapis.com/oauth2/v3/certs', { cf: { cacheTtl: 3600 } });
  if (!r.ok) throw new Error('jwks ' + r.status);
  const d = await r.json().catch(() => null);
  APP_JWKS = { at: Date.now(), keys: (d && d.keys) || [] };
  return APP_JWKS.keys;
}

/* ID token: توقيع RS256 على مفاتيح جوجل + iss/aud/exp + الإيميل */
async function appVerifyIdToken(token, clientId) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) return null;
  const head = b64urlJson(parts[0]);
  const body = b64urlJson(parts[1]);
  if (!head || !body || head.alg !== 'RS256') return null;
  let keys = await appJwks(false);
  let jwk = keys.find((k) => k.kid === head.kid);
  if (!jwk) { keys = await appJwks(true); jwk = keys.find((k) => k.kid === head.kid); }
  if (!jwk) return null;
  const key = await crypto.subtle.importKey(
    'jwk',
    { kty: 'RSA', n: jwk.n, e: jwk.e, alg: 'RS256', ext: true },
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify']
  );
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64urlBytes(parts[2]), new TextEncoder().encode(parts[0] + '.' + parts[1]));
  if (!ok) return null;
  const iss = String(body.iss || '');
  if (iss !== 'accounts.google.com' && iss !== 'https://accounts.google.com') return null;
  if (String(body.aud || '') !== String(clientId)) return null;
  if (!(Number(body.exp || 0) * 1000 > Date.now())) return null;
  if (body.email_verified === false) return null;
  const email = String(body.email || '').toLowerCase();
  if (!email) return null;
  return { email, via: 'id_token', sub: String(body.sub || '') };
}

/* شبكة أمان للـID token: جوجل نفسها تتحقق منه لو التحقق المحلي فشل لأي سبب */
async function appTokenInfoIdToken(token, clientId) {
  const r = await fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(token));
  if (!r.ok) return null;
  const d = await r.json().catch(() => null);
  if (!d) return null;
  if (String(d.aud || '') !== String(clientId)) return null;
  if (Number(d.exp || 0) * 1000 <= Date.now()) return null;
  const email = String(d.email || '').toLowerCase();
  if (!email) return null;
  return { email, via: 'id_token_tokeninfo', sub: String(d.sub || '') };
}

/* إيميل صاحب التوكن من درايف — للجلسات القديمة اللي موافقتش على openid/email */
async function appDriveEmail(token) {
  try {
    const r = await fetch('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)', {
      headers: { Authorization: 'Bearer ' + token }
    });
    if (!r.ok) return '';
    const d = await r.json().catch(() => null);
    return String((d && d.user && d.user.emailAddress) || '').toLowerCase();
  } catch (e) { return ''; }
}

/* access token (لو التوكن الحالي مش فيه openid): tokeninfo بيأكد إنه توكن جوجل صادر للتطبيق */
async function appAccessTokenInfo(token, clientId) {
  const r = await fetch('https://oauth2.googleapis.com/tokeninfo?access_token=' + encodeURIComponent(token));
  if (!r.ok) return null;
  const d = await r.json().catch(() => null);
  if (!d) return null;
  if (Number(d.expires_in || 0) <= 0) return null;
  /* لو جوجل رجّعت aud، لازم يكون تطبيق MONO. لو مش راجع، بنعتمد على مطابقة الإيميل من درايف. */
  const aud = String(d.aud || d.azp || d.issued_to || '');
  if (aud && aud !== String(clientId)) return null;
  let email = String(d.email || '').toLowerCase();
  if (!email) email = await appDriveEmail(token);
  if (!email) return null;
  return { email, via: 'access_token', sub: String(d.sub || '') };
}

/* ---------- هوية التطبيق (٢٧ ديسمبر ٢٠٢٦) ----------
   التطبيق بقى بيقدر ينادي السيرفر بتوكن Firebase ID بتاع جلسة MONO نفسها،
   مش لازم ربط جوجل (درايف) عشان يستخدم الموديل. الأولوية لتوكن جوجل لو موجود. */
/* التحقق من توكن Firebase ID: توقيع RS256 بمفاتيح جوجل العامة (مفيش API key ولا referrer). */
const FIREBASE_PROJECT = 'mono-144f8';
let FB_JWKS = { at: 0, keys: {} };
function b64Any(s) {
  const t = String(s || '').replace(/-/g, '+').replace(/_/g, '/');
  const pad = t.length % 4 ? '='.repeat(4 - (t.length % 4)) : '';
  const bin = atob(t + pad);
  const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u;
}
async function fbKeys() {
  if (Object.keys(FB_JWKS.keys).length && Date.now() - FB_JWKS.at < 3600 * 1000) return FB_JWKS.keys;
  try {
    const r = await fetch('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com');
    if (r.ok) {
      const j = await r.json();
      const m = {};
      ((j && j.keys) || []).forEach(k => { if (k && k.kid) m[k.kid] = k; });
      if (Object.keys(m).length) FB_JWKS = { at: Date.now(), keys: m };
    }
  } catch (e) {}
  return FB_JWKS.keys;
}
let APP_FB_WHY = '';
async function appFirebaseIdentity(token, env) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) { APP_FB_WHY = 'not jwt'; return null; }
  let hdr = null, pay = null;
  try {
    hdr = JSON.parse(new TextDecoder().decode(b64Any(parts[0])));
    pay = JSON.parse(new TextDecoder().decode(b64Any(parts[1])));
  } catch (e) { APP_FB_WHY = 'bad jwt'; return null; }
  if (!hdr || hdr.alg !== 'RS256' || !hdr.kid) { APP_FB_WHY = 'alg ' + (hdr && hdr.alg); return null; }
  const keys = await fbKeys();
  const jwk = keys[hdr.kid];
  if (!jwk) { APP_FB_WHY = 'no key'; return null; }
  try {
    const key = await crypto.subtle.importKey('jwk', { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: 'RS256', ext: true },
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    const okSig = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64Any(parts[2]), new TextEncoder().encode(parts[0] + '.' + parts[1]));
    if (!okSig) { APP_FB_WHY = 'bad sig'; return null; }
  } catch (e) { APP_FB_WHY = 'verify ' + String((e && e.message) || e).slice(0, 40); return null; }
  const proj = envStr(env, 'FIREBASE_PROJECT') || FIREBASE_PROJECT;
  if (String(pay.aud) !== proj) { APP_FB_WHY = 'aud ' + pay.aud; return null; }
  if (String(pay.iss) !== 'https://securetoken.google.com/' + proj) { APP_FB_WHY = 'iss'; return null; }
  if (!pay.exp || Number(pay.exp) * 1000 < Date.now()) { APP_FB_WHY = 'expired'; return null; }
  if (!pay.email) { APP_FB_WHY = 'no email'; return null; }
  return { email: String(pay.email).toLowerCase(), via: 'firebase', verified: !!pay.email_verified };
}

async function appIdentity(request, env) {
  const h = String(request.headers.get('Authorization') || '').trim();
  const m = /^Bearer\s+(.+)$/i.exec(h);
  if (!m) return { error: 'missing_token' };
  const token = m[1].trim();
  const clientId = envStr(env, 'GOOGLE_CLIENT_ID');
  if (!clientId) return { error: 'server_misconfigured' };
  /* قائمة إيميلات مفصولة بفاصلة (ALLOWED_APP_EMAILS)، ولو مش موجودة نرجع للمتغير القديم بإيميل واحد */
  const rawAllowed = String(envStr(env, 'ALLOWED_APP_EMAILS') || envStr(env, 'ALLOWED_APP_EMAIL') || APP_DEFAULT_EMAIL).toLowerCase();
  const allowedList = rawAllowed.split(/[,\s;]+/).filter(Boolean);
  let who = await appVerifyIdToken(token, clientId).catch(() => null);
  if (!who && String(token).split('.').length === 3) who = await appTokenInfoIdToken(token, clientId).catch(() => null);
  if (!who) who = await appAccessTokenInfo(token, clientId).catch(() => null);
  if (!who) who = await appFirebaseIdentity(token, env);
  if (!who) return { error: 'invalid_token', why: APP_FB_WHY };
  if (allowedList.indexOf(who.email) === -1) return { error: 'wrong_account', email: who.email };
  return who;
}

/* ---------- الخدمات اللي التطبيق بينادي عليها ---------- */
const APP_SERVICES = {
  gemini: {
    base: 'https://generativelanguage.googleapis.com/',
    prefixes: ['v1beta/', 'v1/'],
    methods: ['GET', 'POST'],
    keyEnv: 'GEMINI_API_KEY',
    applyKey: (h, key) => { h.set('x-goog-api-key', key); }
  },
  eleven: {
    base: 'https://api.elevenlabs.io/',
    prefixes: ['v1/'],
    methods: ['GET', 'POST'],
    keyEnv: 'ELEVEN_API_KEY',
    applyKey: (h, key) => { h.set('xi-api-key', key); }
  },
  github: {
    base: 'https://api.github.com/',
    prefixes: ['repos/', 'rate_limit'],
    methods: ['GET'],
    keyEnv: 'GITHUB_TOKEN',
    applyKey: (h, key) => {
      h.set('Authorization', 'Bearer ' + key);
      h.set('Accept', 'application/vnd.github+json');
      h.set('X-GitHub-Api-Version', '2022-11-28');
      h.set('User-Agent', 'MONO-app');
    }
  },
  notion: {
    base: 'https://api.notion.com/',
    prefixes: ['v1/'],
    methods: ['GET', 'POST'],
    keyEnv: 'NOTION_TOKEN',
    applyKey: (h, key) => {
      h.set('Authorization', 'Bearer ' + key);
      h.set('Notion-Version', '2022-06-28');
    }
  },
  trello: {
    base: 'https://api.trello.com/',
    prefixes: ['1/'],
    methods: ['GET', 'POST', 'PUT', 'DELETE'],
    keyEnv: 'TRELLO_KEY',
    query: (u, env) => {
      u.searchParams.set('key', envStr(env, 'TRELLO_KEY'));
      u.searchParams.set('token', envStr(env, 'TRELLO_TOKEN'));
    }
  },
  pixabay: {
    base: 'https://pixabay.com/',
    prefixes: ['api/'],
    methods: ['GET'],
    keyEnv: 'PIXABAY_KEY',
    query: (u, env) => { u.searchParams.set('key', envStr(env, 'PIXABAY_KEY')); }
  },
  llm: {
    base: 'https://api.groq.com/',
    prefixes: ['openai/'],
    methods: ['POST'],
    keyEnv: 'GROQ_API_KEY',
    applyKey: (h, key) => { h.set('Authorization', 'Bearer ' + key); }
  }
};

const APP_DROP_REQ_HEADERS = new Set(['host', 'authorization', 'cookie', 'origin', 'referer', 'content-length', 'cf-connecting-ip', 'x-forwarded-for', 'accept-encoding']);
const APP_DROP_RES_HEADERS = new Set(['set-cookie', 'content-encoding', 'content-length', 'transfer-encoding', 'connection', 'vary']);

/* ================= v174: Canva Connect (OAuth + refresh) =================
   حساب كانفا بيتوافق مرة واحدة من داخل التطبيق: السيرفر بيعمل state + PKCE،
   كانفا بترجع الكود على /canva/callback، والسيرفر بيبدّله بتوكن ويحفظه في KV
   لكل إيميل لوحده (canva:tok:<email>). التوكن بيّتجدد لوحده بالـrefresh token،
   والـclient ID/secret أسرار على الوركر بس. */
const CANVA_REDIRECT = 'https://mono-telegram.mono-telegram-bot.workers.dev/canva/callback';
const CANVA_APP_RETURN = 'https://marwanmetowlly.github.io/MONO/';
const CANVA_AUTH_URL = 'https://www.canva.com/api/oauth/authorize';
const CANVA_TOKEN_URL = 'https://api.canva.com/rest/v1/oauth/token';
const CANVA_API_BASE = 'https://api.canva.com/rest/v1/';
const CANVA_SCOPES = 'profile:read design:meta:read design:content:read design:content:write asset:read asset:write folder:read brandtemplate:meta:read brandtemplate:content:read';

const canvaTokKey = (email) => 'canva:tok:' + String(email || '').toLowerCase();
const canvaStateKey = (st) => 'canva:st:' + String(st || '');

function canvaB64(buf) {
  const b = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function canvaRand(n) {
  const a = new Uint8Array(n);
  crypto.getRandomValues(a);
  return canvaB64(a);
}
async function canvaChallenge(verifier) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return canvaB64(d);
}
function canvaCfg(env) {
  return { id: envStr(env, 'CANVA_CLIENT_ID'), secret: envStr(env, 'CANVA_CLIENT_SECRET') };
}
async function canvaTokenCall(env, params) {
  const cfg = canvaCfg(env);
  if (!cfg.id || !cfg.secret) return { ok: false, status: 503, d: { error: 'canva_not_configured' } };
  let r;
  try {
    r = await fetch(CANVA_TOKEN_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Authorization: 'Basic ' + btoa(cfg.id + ':' + cfg.secret)
      },
      body: new URLSearchParams(params).toString()
    });
  } catch (e) {
    return { ok: false, status: 502, d: { error: 'canva_unreachable' } };
  }
  let d = {};
  try { d = (await r.json()) || {}; } catch (e) { d = {}; }
  return { ok: r.ok, status: r.status, d };
}
async function canvaSave(env, email, d) {
  let prev = null;
  try { prev = await env.MONO_KV.get(canvaTokKey(email), 'json'); } catch (e) { prev = null; }
  const rec = {
    access_token: d.access_token || '',
    refresh_token: d.refresh_token || (prev && prev.refresh_token) || '',
    expires_at: Date.now() + (Number(d.expires_in || 0) || 14400) * 1000,
    scope: d.scope || (prev && prev.scope) || '',
    canva_name: (prev && prev.canva_name) || '',
    connected_at: (prev && prev.connected_at) || Date.now(),
    email: String(email || '').toLowerCase()
  };
  await env.MONO_KV.put(canvaTokKey(email), JSON.stringify(rec));
  return rec;
}
async function canvaStart(env, email) {
  const cfg = canvaCfg(env);
  if (!cfg.id || !cfg.secret) return { error: 'canva_not_configured' };
  const verifier = canvaRand(64);
  const challenge = await canvaChallenge(verifier);
  const state = canvaRand(24);
  await env.MONO_KV.put(canvaStateKey(state), JSON.stringify({ email: String(email || '').toLowerCase(), verifier, ts: Date.now() }), { expirationTtl: 900 });
  const u = new URL(CANVA_AUTH_URL);
  u.searchParams.set('code_challenge', challenge);
  u.searchParams.set('code_challenge_method', 's256');
  u.searchParams.set('scope', CANVA_SCOPES);
  u.searchParams.set('response_type', 'code');
  u.searchParams.set('client_id', cfg.id);
  u.searchParams.set('state', state);
  u.searchParams.set('redirect_uri', CANVA_REDIRECT);
  return { url: u.toString() };
}
/* التوكن الصالح دلوقتي — بيّتجدد لوحده بالـrefresh token (وكانفا بتبدّل الـrefresh كل مرة) */
async function canvaToken(env, email) {
  let rec = null;
  try { rec = await env.MONO_KV.get(canvaTokKey(email), 'json'); } catch (e) { rec = null; }
  if (!rec || (!rec.access_token && !rec.refresh_token)) return null;
  if (rec.access_token && (Number(rec.expires_at || 0) - 60000) > Date.now()) return rec;
  if (!rec.refresh_token) return rec;
  const r = await canvaTokenCall(env, { grant_type: 'refresh_token', refresh_token: rec.refresh_token });
  if (!r.ok || !r.d.access_token) return rec;
  return await canvaSave(env, email, r.d);
}
async function canvaStatus(env, email) {
  let rec = null;
  try { rec = await env.MONO_KV.get(canvaTokKey(email), 'json'); } catch (e) { rec = null; }
  return {
    connected: !!(rec && rec.refresh_token),
    account: String(email || '').toLowerCase(),
    canva_name: (rec && rec.canva_name) || '',
    scope: (rec && rec.scope) || '',
    connected_at: (rec && rec.connected_at) || 0,
    expires_at: (rec && rec.expires_at) || 0
  };
}
function canvaPage(ok, msg) {
  const back = CANVA_APP_RETURN + '?canva=' + (ok ? 'ok' : 'err');
  const html = '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta http-equiv="refresh" content="2;url=' + back + '">' +
    '<title>MONO - Canva</title>' +
    '<style>body{font-family:system-ui,sans-serif;background:#0B1020;color:#fff;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;text-align:center;padding:24px}div{max-width:340px;line-height:1.8}a{color:#7cc4ff}</style>' +
    '</head><body><div><div style="font-size:40px">' + (ok ? '\u2705' : '\u26a0\ufe0f') + '</div><h2>' + msg + '</h2>' +
    '<p><a href="' + back + '">\u0631\u062c\u0648\u0639 \u0644\u0640MONO</a></p></div></body></html>';
  return new Response(html, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}
/* رجوع كانفا: بنتحقق من الـstate، بنبدّل الكود بتوكن، وبنحفظه لإيميل صاحب الطلب */
async function canvaCallback(url, env) {
  const err = url.searchParams.get('error') || '';
  const code = url.searchParams.get('code') || '';
  const state = url.searchParams.get('state') || '';
  if (err) return canvaPage(false, 'كانفا رفضت الطلب: ' + err);
  if (!code || !state) return canvaPage(false, 'رجوع ناقص من كانفا');
  let st = null;
  try { st = await env.MONO_KV.get(canvaStateKey(state), 'json'); } catch (e) { st = null; }
  if (!st || !st.email || !st.verifier) return canvaPage(false, 'الطلب مش معروف أو انتهت صلاحيته — ابدأ الربط تاني من التطبيق');
  try { await env.MONO_KV.delete(canvaStateKey(state)); } catch (e) {}
  if (Date.now() - Number(st.ts || 0) > 15 * 60 * 1000) return canvaPage(false, 'الطلب قديم — ابدأ الربط تاني من التطبيق');
  const r = await canvaTokenCall(env, {
    grant_type: 'authorization_code',
    code: code,
    code_verifier: st.verifier,
    redirect_uri: CANVA_REDIRECT
  });
  if (!r.ok || !r.d.access_token) return canvaPage(false, 'تبديل الكود فشل (' + ((r.d && r.d.error) || r.status) + ')');
  const rec = await canvaSave(env, st.email, r.d);
  /* اسم حساب كانفا للعرض بس — لو فشل مش مشكلة */
  try {
    const p = await fetch(CANVA_API_BASE + 'users/me/profile', { headers: { Authorization: 'Bearer ' + rec.access_token } });
    if (p.ok) {
      const pd = await p.json().catch(() => null);
      const nm = (pd && pd.profile && (pd.profile.display_name || pd.profile.display_name_short)) || '';
      if (nm) {
        rec.canva_name = String(nm);
        await env.MONO_KV.put(canvaTokKey(st.email), JSON.stringify(rec));
      }
    }
  } catch (e) {}
  return canvaPage(true, 'كانفا اتربط');
}
/* تشخيص التوليد: بيعدي على نفس بوابة التكلفة وبينفّذ توليد حقيقي بموديل رخيص */
async function diagArtezaGen(url, env) {
  const k = url.searchParams.get('key') || '';
  if (!env.WEBHOOK_SECRET || k !== env.WEBHOOK_SECRET) return text('forbidden', 403);
  const model = url.searchParams.get('model') || 'flux-schnell';
  const prompt = url.searchParams.get('p') || 'a simple flat icon of a coffee cup, white background';
  const confirm = url.searchParams.get('confirm') || '';
  const body = JSON.stringify({ model: model, input: { prompt: prompt } });
  const out = { model: model };
  const g = await artezaGate(env, body, confirm);
  out.gate = g.ok ? { ok: true, credits: g.credits } : { status: g.status, body: g.body && g.body.error };
  if (!g.ok) return new Response(JSON.stringify(out, null, 1), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
  const made = await artezaFetch(env, 'POST', 'generations', '', body);
  out.create_status = made.status;
  let gen = made.json || {};
  out.id = gen.id || null;
  let tries = 0;
  while (gen && gen.status && ['queued', 'running', 'in_progress', 'processing', 'pending', 'created'].indexOf(gen.status) !== -1 && tries < 20) {
    tries++;
    await new Promise((r) => setTimeout(r, 3000));
    const rd = await artezaFetch(env, 'GET', 'generations/' + encodeURIComponent(gen.id), '', null);
    gen = rd.json || gen;
  }
  out.status = gen && gen.status;
  out.files = (gen && gen.output && gen.output.files) || [];
  out.billing = (gen && gen.billing) || null;
  out.error = (gen && gen.error) || null;
  return new Response(JSON.stringify(out, null, 1), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
}

/* ---------- Arteza: توليد صور/فيديو من التطبيق ----------
   المفتاح على السيرفر بس (ARTEZA_API_KEY). أي توليد بيعدي على /estimate الأول:
   رصيد مش كافي = رفض قبل أي خصم، وتكلفة فوق سقف النداء الواحد = تأكيد صريح من التطبيق. */
const ARTEZA_BASE = 'https://arteza.ai/api/v1/';
const ARTEZA_MAX_CREDITS = 5;

async function artezaFetch(env, method, tail, search, body) {
  const key = envStr(env, 'ARTEZA_API_KEY');
  if (!key) return { error: 'service_not_configured', status: 503 };
  const target = new URL(ARTEZA_BASE + tail);
  if (search) target.search = search;
  const headers = new Headers();
  headers.set('Authorization', 'Bearer ' + key);
  headers.set('Accept', 'application/json');
  if (method !== 'GET') headers.set('Content-Type', 'application/json');
  let res;
  try {
    res = await fetch(target.toString(), { method, headers, body });
  } catch (e) {
    return { error: 'upstream_unreachable', status: 502 };
  }
  const txt = await res.text();
  let json = null;
  try { json = JSON.parse(txt); } catch (e) {}
  return { status: res.status, json, text: txt };
}

/* بوابة التكلفة: بترجّع ok أو {status, body} — ومابتحجزش ولا بتخصم حاجة */
async function artezaGate(env, body, confirmHeader) {
  const est = await artezaFetch(env, 'POST', 'estimate', '', body);
  if (est.error) return { status: est.status, body: { error: est.error } };
  const e = est.json || {};
  if (est.status >= 400) {
    return { status: 400, body: { error: 'estimate_failed', detail: (e.error && (e.error.message || e.error)) || String(est.text || '').slice(0, 200) } };
  }
  const credits = Number((e.price && e.price.credits && e.price.credits.amount) || 0);
  if (e.affordable === false) return { status: 402, body: { error: 'insufficient_credits', estimate: e } };
  const confirm = String(confirmHeader || '').trim();
  if (credits > ARTEZA_MAX_CREDITS && confirm !== String(credits)) {
    return { status: 409, body: { error: 'confirm_required', max_credits: ARTEZA_MAX_CREDITS, estimate: e } };
  }
  return { ok: true, estimate: e, credits: credits };
}

async function artezaApp(request, env, url, tail, origin) {
  const t = String(tail || '').split('?')[0];
  const m = request.method;
  const okGet = (t === 'balance' || t === 'models' || t.indexOf('models/') === 0 || t === 'generations' || /^generations\/[^/]+$/.test(t));
  const okPost = (t === 'estimate' || t === 'generations' || /^generations\/[^/]+\/cancel$/.test(t));
  if (!((m === 'GET' && okGet) || (m === 'POST' && okPost))) return appJson({ error: 'path_not_allowed', path: t }, 403, origin);

  let body = null;
  if (m === 'POST') {
    const buf = await request.arrayBuffer();
    if (buf.byteLength > APP_MAX_BODY) return appJson({ error: 'body_too_large' }, 413, origin);
    body = buf;
  }

  /* بوابة التكلفة: تقدير إجباري قبل أي توليد، والرفض قبل أي خصم */
  if (m === 'POST' && t === 'generations') {
    const g = await artezaGate(env, body, request.headers.get('x-mono-confirm'));
    if (!g.ok) return appJson(g.body, g.status, origin);
  }

  const r = await artezaFetch(env, m, t, url.search, body);
  if (r.error) return appJson({ error: r.error }, r.status, origin);
  if (r.json) return appJson(r.json, r.status, origin);
  return appJson({ error: 'bad_upstream', detail: String(r.text || '').slice(0, 200) }, 502, origin);
}

/* تشخيص Arteza: الرصيد + تقدير تكلفة — بدون أي توليد ولا خصم */
async function diagArteza(url, env) {
  const k = url.searchParams.get('key') || '';
  if (!env.WEBHOOK_SECRET || k !== env.WEBHOOK_SECRET) return text('forbidden', 403);
  const out = {};
  const bal = await artezaFetch(env, 'GET', 'balance');
  out.balance_status = bal.status;
  out.balance = bal.json || String(bal.text || '').slice(0, 200);
  const model = url.searchParams.get('model') || 'nano-banana-3';
  const body = JSON.stringify({ model: model, input: { prompt: url.searchParams.get('p') || 'a red fox in snow', aspect_ratio: '1:1' } });
  const est = await artezaFetch(env, 'POST', 'estimate', '', body);
  out.estimate_status = est.status;
  out.estimate = est.json || String(est.text || '').slice(0, 300);
  out.max_credits = ARTEZA_MAX_CREDITS;
  return new Response(JSON.stringify(out, null, 1), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
}

async function canvaApp(request, env, url, tail, email, origin) {
  const t = String(tail || '').split('?')[0];
  if (t === 'connect') {
    if (request.method !== 'POST') return appJson({ error: 'method_not_allowed' }, 405, origin);
    const s = await canvaStart(env, email);
    if (s.error) return appJson(s, 503, origin);
    return appJson({ ok: true, url: s.url }, 200, origin);
  }
  if (t === 'status') return appJson(await canvaStatus(env, email), 200, origin);
  if (t === 'disconnect') {
    if (request.method !== 'POST') return appJson({ error: 'method_not_allowed' }, 405, origin);
    try { await env.MONO_KV.delete(canvaTokKey(email)); } catch (e) {}
    return appJson({ ok: true, connected: false }, 200, origin);
  }
  if (t.indexOf('api/') === 0) {
    const rec = await canvaToken(env, email);
    if (!rec || !rec.access_token) return appJson({ error: 'canva_not_connected' }, 409, origin);
    const target = new URL(CANVA_API_BASE + t.slice(4));
    target.search = url.search;
    const headers = new Headers();
    request.headers.forEach((v, k) => {
      const lk = k.toLowerCase();
      if (APP_DROP_REQ_HEADERS.has(lk)) return;
      headers.set(k, v);
    });
    headers.set('Authorization', 'Bearer ' + rec.access_token);
    let body;
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      const buf = await request.arrayBuffer();
      if (buf.byteLength > APP_MAX_BODY) return appJson({ error: 'body_too_large' }, 413, origin);
      body = buf;
    }
    let up;
    try { up = await fetch(target.toString(), { method: request.method, headers, body }); }
    catch (e) { return appJson({ error: 'upstream_unreachable', service: 'canva' }, 502, origin); }
    const out = new Headers();
    up.headers.forEach((v, k) => {
      const lk = k.toLowerCase();
      if (APP_DROP_RES_HEADERS.has(lk)) return;
      out.set(k, v);
    });
    const cors = appCors(origin);
    Object.keys(cors).forEach((k) => out.set(k, cors[k]));
    out.set('Cache-Control', 'no-store');
    return new Response(up.body, { status: up.status, headers: out });
  }
  return appJson({ error: 'unknown_canva_path', path: t }, 404, origin);
}

/* ---------- Buffer من التطبيق (٢٩ ديسمبر ٢٠٢٦) ----------
   GET /app/buffer?op=health|channels|scheduled|metrics|introspect&account=digital|fable
   المصادقة نفس باقي /app/* (جلسة MONO). المفاتيح على السيرفر. */
async function bufferIntrospect(env, account, typeName) {
  const q = 'query($n: String!) { __type(name: $n) { name fields { name type { name kind ofType { name kind } } } } }';
  const d = await bufferGql(env, account, q, { n: String(typeName || 'Post') });
  return d && d.__type ? { name: d.__type.name, fields: (d.__type.fields || []).map(f => ({ name: f.name, type: f.type && (f.type.name || (f.type.ofType && f.type.ofType.name) || f.type.kind) })) } : { error: 'no type' };
}
async function bufferBqlSafe(env, accountKey, org, limit) {
  const attempts = [
    'query($o: OrganizationId!, $n: Int) { posts(input: { organizationId: $o, filter: { status: [sent] } }, first: $n) { edges { node { id text sentAt channelService channelId metrics { name type value unit description } } } } }',
    'query($o: OrganizationId!, $n: Int) { posts(input: { organizationId: $o, filter: { status: [sent] } }, first: $n) { edges { node { id text sentAt channelService } } } }'
  ];
  let lastErr = null;
  for (const q of attempts) {
    try {
      const d = await bufferGql(env, accountKey, q, { o: org, n: limit });
      const edges = (d && d.posts && d.posts.edges) || [];
      return edges.map(e => ({ id: e.node.id, text: String(e.node.text || '').slice(0, 160), sentAt: e.node.sentAt || '', channel: e.node.channelService || '', channelId: e.node.channelId || '', metrics: e.node.metrics || [] }));
    } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error('buffer metrics failed');
}

async function appBufferMetrics(env, account, limit) {
  const targets = bufferTargets(env, account);
  const out = [];
  for (const acc of targets) {
    const org = await bufferOrgId(env, acc.key);
    const d = await bufferBqlSafe(env, acc.key, org, Number(limit) || 12);
    out.push({ account: acc.key, posts: d });
  }
  return { accounts: targets.map(a => a.key), data: out };
}
async function appBuffer(request, env, url, origin) {
  const op = String(url.searchParams.get('op') || 'health').toLowerCase();
  const account = url.searchParams.get('account') || '';
  try {
    if (op === 'health') {
      const have = bufferConfigured(env).map(a => a.key);
      const missing = BUFFER_ACCOUNTS.filter(a => have.indexOf(a.key) === -1).map(a => a.key);
      return appJson({ ok: have.length > 0, accounts: have, missing: missing }, 200, origin);
    }
    if (op === 'channels') return appJson(await toolBufferChannels(env, account), 200, origin);
    if (op === 'scheduled') return appJson(await toolBufferScheduled(env, account), 200, origin);
    if (op === 'metrics') return appJson(await appBufferMetrics(env, account, url.searchParams.get('limit')), 200, origin);
    if (op === 'introspect') return appJson(await bufferIntrospect(env, account, url.searchParams.get('type')), 200, origin);
    return appJson({ error: 'unknown_op', ops: ['health', 'channels', 'scheduled', 'metrics'] }, 404, origin);
  } catch (e) {
    return appJson({ error: String((e && e.message) || e) }, 502, origin);
  }
}

async function appRoute(request, env, url) {
  const origin = appOrigin(request);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: appCors(origin) });

  const who = await appIdentity(request, env);
  if (who.error) {
    const status = who.error === 'missing_token' || who.error === 'invalid_token' ? 401 : (who.error === 'wrong_account' ? 403 : 500);
    return appJson({ error: who.error, email: who.email || '', why: who.why || '' }, status, origin);
  }

  const rest = url.pathname.replace(/^\/app\/?/, '');
  if (!rest || rest === 'whoami') return appJson({ ok: true, email: who.email, via: who.via }, 200, origin);

  const slash = rest.indexOf('/');
  const name = slash === -1 ? rest : rest.slice(0, slash);
  const tail = slash === -1 ? '' : rest.slice(slash + 1);

  /* Arteza: رصيد + تقدير + توليد (ببوابة تكلفة قبل أي خصم) */
  if (name === 'arteza') return await artezaApp(request, env, url, tail, origin);

  /* Buffer: قنوات + مجدول + أرقام البوستات (GraphQL) — المفاتيح على السيرفر بس */
  if (name === 'buffer') return await appBuffer(request, env, url, origin);

  /* Zernio: قراءة الحسابات المتصلة بس (نشر/جدولة من التطبيق لسه مفتوحين) */
  if (name === 'zernio') {
    try {
      const op = String(url.searchParams.get('op') || 'accounts').toLowerCase();
      if (op !== 'accounts') return appJson({ error: 'read_only', ops: ['accounts'] }, 403, origin);
      const acc = await toolZernioAccounts(env);
      return appJson({ ok: true, count: acc.count, accounts: acc.accounts }, 200, origin);
    } catch (e) {
      return appJson({ error: String((e && e.message) || e) }, 502, origin);
    }
  }

  /* كانفا: حالة الربط + بدء OAuth + قطع + بروكسي api.canva.com بتوكن الحساب */
  if (name === 'canva') return await canvaApp(request, env, url, tail, who.email, origin);

  /* حالة التطبيق (v235): التطبيق بيرفع مشاريعه + وكلاءه + مهامه عشان البوت يشوف
     المشروع الحالي بس — من غير درايف ومن غير ربط جوجل. مفيش محادثات ولا سجل ولا أسرار. */
  if (name === 'state') {
    if (request.method !== 'POST') return appJson({ error: 'method_not_allowed' }, 405, origin);
    let b = {};
    try { b = await request.json(); } catch (e) { b = {}; }
    const clean = cleanAppState(b);
    if (!clean) return appJson({ ok: false, error: 'bad_state', why: 'محتاج projects فيها مشروع واحد على الأقل' }, 400, origin);
    const raw = JSON.stringify(clean);
    if (raw.length > APP_STATE_MAX) return appJson({ ok: false, error: 'too_big', bytes: raw.length }, 413, origin);
    const key = acctKey(who.email);
    let acctState = null;
    try {
      try { await seedLegacyAppState(env, key); } catch (e) { /* الترحيل مش حرج: بنكمل بالرفع الحالي */ }

      /* curAt = وقت آخر تغيير حقيقي في المشروع المفتوح (مش وقت الرفع) */
      let curAt = 0;
      try {
        const prevRaw = await env.MONO_KV.get(key);
        const prev = prevRaw ? JSON.parse(prevRaw) : null;
        curAt = (prev && prev.cur === clean.cur) ? Number(prev.curAt || 0) : (clean.cur ? Date.now() : 0);
      } catch (e) { curAt = clean.cur ? Date.now() : 0; }

      acctState = { v: clean.v, at: clean.at, cur: clean.cur, curAt, email: String(who.email || ''), projects: clean.projects, agents: clean.agents, tasks: clean.tasks };
      await env.MONO_KV.put(key, JSON.stringify(acctState));
    } catch (e) {
      return appJson({ ok: false, error: 'kv', why: String((e && e.message) || e) }, 500, origin);
    }
    let merged = null;
    try { merged = await rebuildAppState(env, acctState ? { key, state: acctState } : null); } catch (e) { merged = null; }
    return appJson({ ok: true, at: clean.at, projects: clean.projects.length, agents: clean.agents.length, tasks: clean.tasks.length, cur: clean.cur, account: String(who.email || ''), merged }, 200, origin);
  }

  /* إشعار تليجرام من التطبيق (v240): لما سلسلة الوكلاء تخلص، التطبيق يبعت المخرج
     للمستخدم نفسه. مفيش أي إرسال لحد تاني — الوجهة ثابتة على ALLOWED_CHAT_ID. */
  if (name === 'notify') {
    if (request.method !== 'POST') return appJson({ error: 'method_not_allowed' }, 405, origin);
    let b = {};
    try { b = await request.json(); } catch (e) { b = {}; }
    const body = String(b.text || '').trim().slice(0, 4000);
    if (!body) return appJson({ ok: false, error: 'empty' }, 400, origin);
    const chatId = envStr(env, 'ALLOWED_CHAT_ID');
    if (!chatId) return appJson({ ok: false, error: 'no_chat' }, 500, origin);
    try {
      for (const part of chunk(body, TG_MAX)) await tg(env, 'sendMessage', { chat_id: chatId, text: part, disable_web_page_preview: true });
    } catch (e) {
      return appJson({ ok: false, error: String((e && e.message) || e) }, 502, origin);
    }
    return appJson({ ok: true, sent: true }, 200, origin);
  }

  /* قراءة فقط: البوت شايف إيه دلوقتي — المشروع + عدد رسايل محادثته + ذاكرته */
  if (name === 'projstate') {
    const chatId = envStr(env, 'ALLOWED_CHAT_ID');
    const cur = await currentProject(env, chatId);
    const pid = (cur.project && cur.project.id) || '';
    const block = pid ? buildProjectBlock(cur.raw, pid) : '';
    const facts = await loadFacts(env, chatId);
    const factsShown = facts.filter((f) => f && f.text && (!f.pid || !pid || String(f.pid) === pid)).length;
    let hist = [];
    try { hist = (await env.MONO_KV.get(CHAT_KEY(chatId, pid), 'json')) || []; } catch (e) { hist = []; }
    let digest = '';
    try { digest = (await env.MONO_KV.get(CHAT_DIGEST_KEY(chatId, pid))) || ''; } catch (e) {}
    const mem = await loadMemory(env, chatId);
    return appJson({
      ok: true,
      source: cur.source || '',
      app_cur: cur.appCur || '',
      projects: cur.list.length,
      project: cur.project ? { id: cur.project.id, name: cur.project.name } : null,
      agents: pid ? agentList(cur.obj).filter((a) => a.pid === pid).length : 0,
      tasks: pid ? taskList(cur.obj).filter((t) => t.pid === pid).length : 0,
      block_chars: block.length,
      block: block.slice(0, 2000),
      hist_messages: Array.isArray(hist) ? hist.length : 0,
      digest_chars: digest.length,
      facts_total: facts.length,
      facts_shown: factsShown,
      mem_notes: (mem.notes || []).length,
      scope: pidScope(pid)
    }, 200, origin);
  }

  /* صوت Edge من التطبيق (مصادق عليه بتوكن جوجل) — بيرجّع صوت mp3 مباشرة.
     الراوت العام /tts/edge محمي بسكرت الويبهوك، والتطبيق مابيعرفوش. */
  if (name === 'tts' && tail.split('?')[0] === 'edge') {
    const r = await ttsEdgeSynth(url, env);
    const out = new Headers(r.headers);
    out.set('Access-Control-Allow-Origin', origin);
    out.set('Access-Control-Allow-Headers', APP_SERVICE_HEADERS);
    return new Response(r.body, { status: r.status, headers: out });
  }

  /* قراءة لينك من التطبيق: نفس أداة web_read بتاعة البوت (بحدود وحماية SSRF) */
  if (name === 'webread') {
    if (request.method !== 'POST') return appJson({ error: 'method_not_allowed' }, 405, origin);
    let b = {};
    try { b = await request.json(); } catch (e) { b = {}; }
    try {
      const r = await webRead(b.url);
      return appJson({ ok: true, url: r.url, finalUrl: r.finalUrl, title: r.title, text: r.text, chars: r.chars, truncated: r.truncated }, 200, origin);
    } catch (e) {
      return appJson({ ok: false, error: String((e && e.message) || e), code: (e && e.code) || 'web_error' }, 200, origin);
    }
  }

  const svc = APP_SERVICES[name];
  if (!svc) return appJson({ error: 'unknown_service', service: name }, 404, origin);
  if (!svc.prefixes.some((p) => tail.startsWith(p))) return appJson({ error: 'path_not_allowed', path: tail }, 403, origin);
  if (svc.methods.indexOf(request.method) === -1) return appJson({ error: 'method_not_allowed' }, 405, origin);

  const key = envStr(env, svc.keyEnv);
  if (!key) return appJson({ error: 'service_not_configured', service: name }, 503, origin);

  const target = new URL(svc.base + tail);
  target.search = url.search;
  if (svc.query) svc.query(target, env);

  const headers = new Headers();
  request.headers.forEach((v, k) => {
    const lk = k.toLowerCase();
    if (APP_DROP_REQ_HEADERS.has(lk)) return;
    headers.set(k, v);   /* set مش append — عشان مايبقاش فيه هيدر مكرر بنفس الاسم */
  });
  if (svc.applyKey) svc.applyKey(headers, key);

  let body;
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    const buf = await request.arrayBuffer();
    if (buf.byteLength > APP_MAX_BODY) return appJson({ error: 'body_too_large' }, 413, origin);
    body = buf;
  }

  let upstream;
  try {
    upstream = await fetch(target.toString(), { method: request.method, headers, body });
  } catch (e) {
    return appJson({ error: 'upstream_unreachable', service: name }, 502, origin);
  }

  const out = new Headers();
  upstream.headers.forEach((v, k) => {
    const lk = k.toLowerCase();
    if (APP_DROP_RES_HEADERS.has(lk)) return;
    out.set(k, v);
  });
  const cors = appCors(origin);
  Object.keys(cors).forEach((k) => out.set(k, cors[k]));
  out.set('Cache-Control', 'no-store');
  return new Response(upstream.body, { status: upstream.status, headers: out });
}
