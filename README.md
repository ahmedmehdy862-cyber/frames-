# FRAMEO — إطارك بطريقتك

أداة لإنشاء صور تكريمية داخل فريمات مخصصة. معالجة صورة المستخدم تتم بالكامل داخل المتصفح (لا تُرفع لأي خادم)،
ولوحة إدارة آمنة لرفع الفريمات وإدارتها.

- **الموقع العام:** `index.html` · `editor.html` · `about.html`
- **الإدارة:** `admin.html` (دخول بحسابات حقيقية، رفع PNG/SVG/WEBP/JPG واستيراد PSD/PSB/TIFF، عام/خاص، إدارة الحسابات، صورة واجهة الرئيسية)
- **الواجهة:** RTL كاملة، هوية FRAMEO، موشن (Splash، لوجو متحرك، Reveal، Tilt، Marquee) مع احترام `prefers-reduced-motion`
- **PWA:** يثبَّت على الهاتف ويعمل أوفلاين بعد أول زيارة (الواجهة + المحرر). الإدارة تحتاج إنترنت.

## الإعداد
اتبع **[SETUP-AR.md](SETUP-AR.md)** (Cloudflare Pages + D1، والصور في الريبو نفسه، كله مجاني وبدون كارت).
الصور بتتحفظ في `assets/uploads/` عن طريق توكن جيت هاب، ولو احتجت لاحقًا تنقلها لتخزين خارجي
غيّر `STORAGE_DRIVER` لـ`b2` بس.
بدون إعداد: الموقع العام يعمل من `config/frames.json` واللوحة تعرض رسالة «تحتاج ربطاً بالخادم».

## البنية
```
index.html / editor.html / about.html / admin.html
sw.js · manifest.webmanifest               العمل أوفلاين + التثبيت على الهاتف
css/    frameo.css (الهوية + الموشن) · style.css, editor.css, responsive.css (المحرر) · admin.css
js/     config.js (إعدادات الاتصال) · home.js (صورة الواجهة) · api.js (Supabase) · frames.js · editor.js
        · export.js · admin.js · importers.js (PSD/PSB/TIFF) · app.js
js/vendor/   مكتبات محلية: fabric · supabase-js · DOMPurify · ag-psd · UTIF · pako
functions/                                دوال Pages: /api/frames، /api/settings، /api/admin
functions/_lib/                           auth (Cloudflare Access) · db (D1) · storage (محوّل: github أو b2) · b2
schema.sql · seed.sql                     جداول D1 + الفريمين الأصليين
wrangler.toml                             ربط D1 للتشغيل المحلي
assets/brand/   اللوجو (mark / wordmark / icons)
config/frames.json   نسخة احتياطية عامة للفريمات الأصلية
```

## العمل أوفلاين والتثبيت
- بعد أول زيارة كاملة، يعمل الموقع العام والمحرر بدون إنترنت (تصميم + تصدير PNG/JPG).
- التثبيت على أندرويد: قائمة المتصفح ← «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية».
- التثبيت على iPhone: افتح الموقع في **Safari** ← زر المشاركة ← «إضافة إلى الشاشة الرئيسية».
- لوحة الإدارة والحسابات تحتاج إنترنت دائماً؛ لا تُخزَّن في الكاش.
- أي تحديث جديد للملفات يرفع رقم `VERSION` في `sw.js` ورقم `?v=` في صفحات HTML لإلغاء الكاش القديم فوراً.

## نموذج الأمان باختصار
- **مفيش أي سر في المتصفح**: كل النداءات على `/api/...`، والمفاتيح في متغيرات مشفّرة على Cloudflare.
- هوية الأدمن من **Cloudflare Access**، وكل طلب لـ`/api/admin/*` يتحقق من توقيع الـJWT على السيرفر.
- الفريم الخاص بيتفتح من `/api/frames/:id?key=...` والمفتاح بيتقارن على السيرفر بمقارنة ثابتة الوقت، ومش بيرجع في أي قائمة.
- الصور: SVG يُنظَّف بـ DOMPurify قبل الرفع، وتُفحص بصمة PNG/JPG/WEBP للتأكد أن المحتوى يطابق الامتداد.
- الكتابة على D1 و B2 من الدوال بس؛ قاعدة البيانات والتخزين مش مكشوفين للمتصفح.
