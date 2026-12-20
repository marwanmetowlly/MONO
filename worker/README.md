# MONO Worker (Cloudflare)

الـworker اللي بيشغّل بوت تليجرام وبيقدّم مسارات `/app/*` اللي التطبيق (PWA) بيستخدمها.

## ليه الكود هنا؟
الكود ده كان متحوّد على Cloudflare بس. من v73 بقى متسجّل في الريبو عشان أي تعديل يبقى
متتبّع ومراجع، ولما نحتاج نصلّح حاجة نلاقيها.

## الأسرار (Settings ← Variables and Secrets)
كل المفاتيح أسرار على الـworker — مفيش أي مفتاح في التطبيق ولا في درايف.

| الاسم | الاستخدام |
| --- | --- |
| `TELEGRAM_TOKEN` | توكن بوت تليجرام |
| `WEBHOOK_SECRET` | سر الويبهوك (`X-Telegram-Bot-Api-Secret-Token`) |
| `ALLOWED_CHAT_ID` | شات مروان الوحيد اللي البوت بيرد عليه (متغيّر عادي) |
| `GEMINI_API_KEY` / `GEMINI_MODEL` | Gemini للبوت ولمسارات `/app/gemini` |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | OAuth بتاع تطبيق MONO (تبديل الكود + تجديد التوكن) |
| `ELEVEN_API_KEY` | ElevenLabs لمسارات `/app/eleven` |
| `GITHUB_TOKEN` | قراءة ريبو MONO لمسارات `/app/github` |
| `NOTION_TOKEN` | Notion لمسارات `/app/notion` وأدوات البوت |
| `TRELLO_KEY` / `TRELLO_TOKEN` | Trello لمسارات `/app/trello` وأدوات البوت |
| `PIXABAY_KEY` | Pixabay لمسارات `/app/pixabay` وأدوات البوت |
| `BUFFER_API_KEY_DIGITAL` / `BUFFER_API_KEY_FABLE` | Buffer للحسابين |
| `ZERNIO_KEY` (اختياري) | Zernio |
| `TICKTICK_CLIENT_ID` / `TICKTICK_CLIENT_SECRET` (اختياري) | TickTick OAuth |

## مسارات التطبيق `/app/*`
كل مسار بيتأكد الأول من توكن جوجل بتاع مروان في هيدر `Authorization: Bearer`:
- لو التوكن **ID token**: بيتحقق من التوقيع بمفاتيح جوجل (JWKS) + `iss` + `aud` + `exp` + الإيميل.
- لو **access token**: بيتحقق منه عند `oauth2.googleapis.com/tokeninfo` ويتأكد من `aud` والإيميل.

الإيميل المسموح: `digital.mktg.journey@gmail.com` (أو `ALLOWED_APP_EMAIL` لو حبينا نغيّره).
مفيش أي مسار مفتوح من غير تحقق.

| المسار | بيروح لـ |
| --- | --- |
| `/app/gemini/*` | generativelanguage.googleapis.com (v1beta) |
| `/app/eleven/*` | api.elevenlabs.io/v1 |
| `/app/github/*` | api.github.com (`repos/*` قراءة بس) |
| `/app/notion/*` | api.notion.com/v1 |
| `/app/trello/*` | api.trello.com/1 |
| `/app/pixabay/*` | pixabay.com/api |
| `/app/llm/*` | api.groq.com/openai (اختياري) |
| `/app/webread` | قراءة لينك: نفس أداة `web_read` (POST `{url}` → نص الصفحة) |
| `/app/whoami` | بيرجّع إيميل الحساب المتحقق منه |

## قراءة اللينكات والفيديو (v75)
- **`web_read(url)`** أداة للبوت + مسار `/app/webread` للتطبيق: بتفتح http/https بس، بترفض
  العناوين الداخلية والخاصة (SSRF: localhost، 10/8، 172.16/12، 192.168/16، 169.254/16، ::1، IPv4-mapped)
  والبورتات غير 80/443، وبتوقف التحويلات لو رايحة لعنوان داخلي. الحدود: 2MB حجم، 10 ثواني timeout،
  20,000 حرف نص. الصفحات المحتاجة جافاسكريبت أو المحمية بترجّع رسالة واضحة مش خطأ غامض.
- **لينك يوتيوب** في رسالة البوت بيتبعت لـGemini كـ`file_data` (بيقرا الفيديو العام مباشرة)،
  والتطبيق بيعمل نفس الحاجة في الشات.
- **ميديا تيليجرام**: صورة/فيديو/فويس/صوت/ملف وسائط → `getFile` → تنزيل → للموديل.
  لحد 4MB بيتبعت `inlineData` جوّه الطلب؛ فوق كده بيترفع على **Gemini Files API** (من غير base64،
  وبيتمسح بعد الرد). الحد الأقصى 20MB لأن ده حد Bot API نفسه للتنزيل.

## المشروع الحالي (v77)
البوت بيشتغل على **مشروع واحد بس** في كل مرة، عشان بيانات مشروع التسويق ومشروع العقارات
مايتخلطوش في البرومبت:
- المشروع الحالي بيتخزن في `MONO_KV` (`proj:<chat>` + `projname:<chat>`) وفي نفس الوقت
  في `project_id` / `project_name` جوه `mono-telegram.json` في درايف (احتياطي لو الـKV اتمسح).
- `/projects` بيوري المشاريع بالأسماء وبزرار لكل واحد، `/project رقم أو اسم` بيغيّر،
  و`/project` من غير حاجة بيعرض المشروع الحالي، و`/project off` بيوقفه.
- لو فيه أكتر من مشروع ومفيش واحد متحدد، البوت بيسأل **مرة واحدة**: «تحب نشتغل على أنهي مشروع؟»
  وبعد كده بيكمل من غير بيانات أي مشروع لحد ما مروان يختار.
- اللي بيتبعت للموديل: اسم المشروع الحالي + الـbrief + وكلاء المشروع ده + مهامه بس،
  وفي البرومبت أمر إنه يوضّح اسم المشروع في رده لو المعلومة ممكن تلتبس.
- `/agents` و`/agent` و`/tasks` بقوا على المشروع الحالي بس، وتبديل المشروع بيلغي اختيار الوكيل.

## الأزرار والقايمة والرصيد (v78)
- **شريط ثابت** تحت خانة الكتابة (`ReplyKeyboardMarkup` + `is_persistent`): يبدأ مصغّر
  (☰ القائمة · 📱 التطبيق)، و«☰ القائمة» يفتح كل الأزرار (المشاريع · المهام · الوكلاء ·
  التطبيقات · الرصيد · تذكير) و«🙈 إخفاء» يرجّعه مصغّر. نص أي زرار بيتبعت كأمر، والبوت
  بيوجّهه لنفس الأمر (`keyRouteOf`).
- **قايمة الأوامر** (`setMyCommands`): /projects /project /tasks /agents /apps /balance /memory
  /find /save /remind /summary /app /help — بتتظبط من `/setup` مع كل نشر.
- **زرار القايمة** (`setChatMenuButton` نوع `web_app`) بيفتح تطبيق MONO جوه تليجرام على
  https://marwanmetowlly.github.io/MONO/ — لو الدومين مش مربوط بالبوت من BotFather (/setdomain)
  التاب ممكن يرفض الفتح؛ في الحالة دي زرار «📱 التطبيق» و`/app` بيبعتوا اللينك للمتصفح.
- **`/apps`**: التطبيقات المربوطة كأزرار إنلاين، وكل واحد بيعرض حالته (ولما ينفع: رصيده أو عدده).
- **`/balance`**: ElevenLabs من `GET /v1/user/subscription` (استهلك/الحد/التجديد)، Pixabay وBuffer
  من `X-RateLimit-*` / `Buffer-RateLimit-*` في headers الردود، وGemini بعدّاد محلي في KV
  (`use:gemini:<تاريخ القاهرة>` = طلبات + توكنز من `usageMetadata`) ومكتوب عليه «تقدير محلي».
  التطبيقات اللي مالها حد معلن (Trello/Notion/TickTick) بتقول كده صريح.
- **`/find`**: بحث في محادثات الوكلاء + المهام + السجل + الملاحظات المحفوظة، ويرجّع أهم ٥
  بالمشروع والتاريخ.
- **`/save`**: يحفظ نص كملاحظة مربوطة بالمشروع الحالي بوقته، في KV وفي `mono-telegram.json`.
- **`/remind`**: `/remind 30m نص` أو `/remind 19:30 نص` (توقيت القاهرة).
- **`/summary`**: ملخص الأسبوع (اتعمل/واقف/مستني مروان + آخر حركة من السجل).
- **cron كل ٥ دقايق** (`scheduled`): تسليم التذكيرات المستحقة + الملخص الأسبوعي (الأحد ٧ مساءً
  بتوقيت القاهرة افتراضيًا، و`weekly:<chat>.last` بيمنع التكرار).

## النشر
```bash
# metadata.json فيه main_module + bindings (MONO_KV + ALLOWED_CHAT_ID)
curl -X PUT "https://api.cloudflare.com/client/v4/accounts/$ACC/workers/scripts/mono-telegram" \
  -H "Authorization: Bearer $CF_TOKEN" \
  -F 'metadata=@metadata.json;type=application/json' \
  -F 'worker.js=@worker/worker.js;filename=worker.js;type=application/javascript+module'
```

## جيميل ودرايف والملفات (v79–v81)
- **الصلاحيات:** `/auth` بيطلب `drive.appdata` + `drive.readonly` + `drive.file` + `gmail.readonly` +
  `gmail.compose` + `calendar.events`. مفيش صلاحية `drive` كاملة. الـ`scope` الممنوح فعلاً بيتخزن مع التوكن
  في `oauth:google`، و`/status?key=...` بيرجّع `google.scopes` مع الحالة.
- **جيميل:** `gmail_inbox` · `gmail_search` · `gmail_read` · `gmail_attachment` · `gmail_draft`.
  **مفيش إرسال في الكود خالص** — الكتابة الوحيدة في جيميل هي إنشاء مسودة.
- **درايف (نسخة ضيقة):** `drive_find` · `drive_read` · `drive_send` (تنزيل وتبعته في تيليجرام) ·
  `drive_upload` (ملف جديد بس). **ممنوع في الكود:** مسح، تعديل أو كتابة فوق ملف موجود، تغيير صلاحيات.
- **ملفات جاهزة `make_file`:** بياخد نص ويرجّع ملف ويبعته في تيليجرام:
  `pdf` · `docx` · `xlsx` · `pptx`. الطريقة: مستند/شيت/عرض جوجل جديد على درايف ← تنسيق ← تصدير بالصيغة.
- **التايبوجرافي:** خط **Cairo** للعربي و**Roboto** للإنجليزي، اتجاه RTL ومحاذاة يمين، والنطاقات اللاتينية
  جوه السطر العربي بتتحدد بالكود (`scriptRanges`) عشان الكلمات الإنجليزية تاخد خطها من غير ما تتقلب.
  الشيت كمان: صف عناوين بولد بخلفية، أول صف مثبّت، اتجاه يمين-لشمال لو المحتوى عربي، وعرض أعمدة على قد المحتوى.
- **حدود معروفة:** قراءة PDF كنص مش مدعومة (يتنزّل ويتبعت في تيليجرام)؛ حد إرسال الملفات 20 ميجا؛
  قايمة الإيميلات بحد أقصى 12؛ **PowerPoint محتاج تفعيل Google Slides API مرة واحدة في مشروع جوجل**
  (رابط التفعيل بيظهر في رسالة الخطأ نفسها)، ولو مش مفعّل الأداة بترجّع الرسالة دي بدل ما تفشل بصمت.
- **`/auth`:** أمر في البوت بيبعت لينك الموافقة + حالة الصلاحيات (جيميل/درايف/كالندر ✅❌).
  شاشة جوجل بتظهر «Google hasn't verified this app» → Advanced → Go to MONO (unsafe) → Continue.
