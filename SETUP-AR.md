# دليل الإعداد — FRAMEO على Cloudflare (مجاني بالكامل، بدون كارت)

الستاك: **Cloudflare Pages** للاستضافة والدوال، **Cloudflare D1** لقاعدة البيانات،
**Backblaze B2** للصور، **Cloudflare Access** لدخول اللوحة.

مفيش أي مفتاح في المتصفح. المتصفح بينادي `/api/...` على نفس النطاق، والدوال هي اللي
بتتكلم مع D1 و B2، وبتتحقق من هوية الأدمن من هيدر Access في كل طلب.

---

## 1) مشروع Pages

1. ادخل `dash.cloudflare.com` ← **Workers & Pages** ← **Create** ← تبويب **Pages** ← **Connect to Git**.
2. اختار GitHub واسمح بالوصول لريبو `frames-` بس.
3. الإعدادات:
   - **Framework preset**: None
   - **Build command**: سيبه فاضي
   - **Build output directory**: `/`
4. **Save and Deploy**. الموقع هيبقى شغال على `https://<project>.pages.dev`
   ولسه بيقرأ من `config/frames.json` لحد ما الخطوات الجاية تخلص.

## 2) قاعدة البيانات D1

1. **Workers & Pages** ← **D1** ← **Create database** ← الاسم `frameo`.
2. من صفحة القاعدة: تبويب **Console** ← الصق محتوى `schema.sql` ← **Run**.
3. الصق بعد كده محتوى `seed.sql` ← **Run** (بيحط الفريمين الأصليين).
4. ارجع لمشروع Pages ← **Settings** ← **Bindings** ← **Add** ← **D1 database**:
   - **Variable name**: `DB`
   - **D1 database**: `frameo`

## 3) Backblaze B2 (الصور)

1. `backblaze.com` ← **My Account** ← **B2 Cloud Storage** ← **Buckets** ← **Create a Bucket**:
   - **Bucket Name**: `frameo-frames`
   - **Files in Bucket are**: **Public**
2. من صفحة الـbucket خد **Bucket ID** (شكلها `xxxxxxxxxxxxxxxxxxxxxxxx`).
3. **App Keys** ← **Add a New Application Key**:
   - الاسم: `frameo-pages`
   - **Allow access to Bucket(s)**: `frameo-frames` بس
   - الصلاحيات: **Read and Write**
   - خد **keyID** و **applicationKey** (الـ applicationKey بيظهر مرة واحدة بس).
4. **قاعدة CORS** (بدونها الصور مش هتظهر في المحرر أصلاً، لأن الكانفس بيطلبها بـcrossOrigin):
   من جهاز فيه B2 CLI:
   ```bash
   b2 bucket update --cors-rules '[{"corsRuleName":"frameo","allowedOrigins":["https://YOUR-PROJECT.pages.dev"],"allowedOperations":["b2_download_file_by_name","b2_download_file_by_id"],"allowedHeaders":["*"],"exposeHeaders":["Content-Length","X-Bz-Content-Sha1"],"maxAgeSeconds":3600}]' frameo-frames allPublic
   ```
   غيّر `YOUR-PROJECT` باسم مشروعك. لو حابب، سيب مفتاح B2 في الـvault وأنا أنفذها.

## 4) متغيرات مشروع Pages

**Settings** ← **Variables and Secrets** ← **Add** لكل واحد من دول:

| الاسم | القيمة |
|---|---|
| `STORAGE_DRIVER` | `b2` |
| `B2_KEY_ID` | keyID من Backblaze |
| `B2_APP_KEY` | applicationKey من Backblaze (خليه **Secret**) |
| `B2_BUCKET_ID` | Bucket ID |
| `B2_BUCKET_NAME` | `frameo-frames` |
| `B2_PUBLIC_BASE` | `https://f00X.backblazeb2.com/file/frameo-frames` (خد الرقم من صفحة الـbucket) |
| `OWNER_EMAIL` | إيميلك (بيتحدد بيه دور owner في اللوحة) |

## 5) Cloudflare Access (دخول اللوحة)

1. **Zero Trust** ← **Access** ← **Applications** ← **Add an application** ← **Self-hosted**.
2. **Application name**: `FRAMEO admin`
3. **Add public hostname** ← Domain: `<project>.pages.dev` ← Path: `admin.html`
4. كرر نفس التطبيق (أو ضيف hostname تاني) للمسار `api/admin`.
5. **Access policies** ← **Add a policy**: Action **Allow** ← Include ← **Emails** ← إيميلك.
6. بعد الحفظ: من صفحة التطبيق خد **Application Audience (AUD) Tag**.
7. من **Zero Trust** ← **Settings** ← **Team domain** خد النطاق (شكله `yourteam.cloudflareaccess.com`).
8. ارجع لـPages ← **Variables** ← ضيف:
   - `ACCESS_AUD` = الـAUD Tag (إلزامي)
   - `ACCESS_TEAM_DOMAIN` = النطاق من غير `https://` (اختياري — الدالة بتقرأ شهادات التوقيع من نطاق الموقع نفسه لو مش موجود)

## 6) إعادة النشر والاختبار

1. **Deployments** ← **Retry deployment** (المتغيرات محتاجة نشر جديد).
2. افتح `https://<project>.pages.dev/admin.html` — Access هيطلب كود على إيميلك.
3. بعد الدخول: ارفع صورة، احفظ، افتح المحرر، تأكد إن الفريم ظاهر وبيتصدّر PNG.
4. جرّب فريم خاص: اختار «خاص»، خد الرابط، افتحه في نافذة تانية.

## ملاحظات

- **الأسرار** عمرها ما تدخل الريبو. كلها متغيرات مشفّرة على Pages.
- **النسخ الاحتياطي**: D1 فيه Time Travel لـ7 أيام على الخطة المجانية
  (`npx wrangler d1 time-travel restore`). والصور نفسها في B2.
- **تبديل التخزين لاحقًا**: لو حبيت الصور تتحفظ في الريبو بدل B2، غيّر
  `STORAGE_DRIVER` لـ`github` وضيف `GITHUB_TOKEN` و`GITHUB_REPO` — مفيش أي كود هيتغير.
- **الحسابات**: مفيش حسابات في الموقع. الإضافة والحذف في سياسة Access نفسها.
- **الحدود المجانية**: D1 (5 جيجا، 5 مليون قراءة/يوم، 100 ألف كتابة/يوم)،
  Pages (طلبات الملفات الثابتة غير محدودة، 500 بناء/شهر، 20 ألف ملف، 25 ميجا للملف)،
  B2 (10 جيجا، تحميل مجاني لحد 3 أضعاف المخزّن).
