# نشر تحديث «خمّن البراند» (صور + كابشن)

## اللي اتغير في worker.js (٣ حاجات بس)
1. `BRAND_IMG_BASE` = `https://marwanmetowlly.github.io/MONO/brands/` (الصور مستضافة في ريبو MONO).
2. كل سؤال في `BRAND_QS` بقى معاه `img: '<name>.png'` — ١٢ سؤال، ١٢ صورة.
   - الأسئلة اللي مكانش ليها لوجو نضيف اتغيّرت: L'Oréal → Coca-Cola، Nokia → Samsung، De Beers → Mercedes، Red Bull → Netflix.
3. في `quizStart`: لو السؤال فيه `img` بيتبعت بـ`sendPhoto` (صورة + نفس الكابشن + نفس أزرار الاختيارات)، ولو `sendPhoto` فشل بيرجع `sendMessage` تلقائيًا.

## الصور
`brands/*.png` في ريبو MONO — ٥١٢×٥١٢ بخلفية بيضا، وكلها متأكد إنها بترجع `200 image/png` على
`https://marwanmetowlly.github.io/MONO/brands/<name>.png`.

## النشر — الطريقة الآمنة (لوحة Cloudflare، بإيد مروان)
1. dash.cloudflare.com → Workers & Pages → **mono-telegram**.
2. **Edit code**.
3. اختار كل الكود (Ctrl+A) وامسحه، وبعدين الزق محتوى `worker/worker.js` من الريبو كامل.
4. **Deploy** (زرار Save and deploy).
5. الأسرار (Bindings) مبتتغيرش لما تلزق كود من اللوحة — تفضل زي ما هي.
6. للتأكد: افتح البوت في تليجرام → /games → «خمّن البراند» → لازم تيجي صورة لوجو مع الكابشن.

## النشر — بالـAPI (محتاج تأكيد إن الأسرار بتفضل)
الـAPI بيرفع السكريبت بميتاداتا فيها الـbindings. الأسرار مش مقروءة من الـAPI، فلو رفعنا ميتاداتا
من غيرها فيه خطر إنها تتمسح. الطريقة الأأمن بالـAPI هي `wrangler deploy --keep-vars` (بيسيب
المتغيرات والأسرار اللي مش معرّفة في wrangler.toml زي ما هي)، مش `PUT` خام.
