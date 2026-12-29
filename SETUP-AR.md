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

## 3) توكن جيت هاب (الصور بتتحفظ في الريبو)

الصور بتتحفظ جوه الريبو نفسه تحت `assets/uploads/`، وكل رفع من اللوحة بيبقى commit.
يعني مفيش bucket، مفيش نطاق تاني للصور، ومفيش CORS خالص.

1. `github.com` ← صورتك ← **Settings** ← **Developer settings** ← **Personal access tokens** ← **Fine-grained tokens** ← **Generate new token**.
2. **Repository access**: **Only select repositories** ← `frames-` بس.
3. **Permissions** ← **Repository permissions** ← **Contents** = **Read and write**.
4. **Generate token** وانسخه (بيظهر مرة واحدة بس).

## 4) متغيرات مشروع Pages

**Settings** ← **Variables and Secrets** ← **Add** لكل واحد من دول:

| الاسم | القيمة |
|---|---|
| `STORAGE_DRIVER` | `github` |
| `GITHUB_TOKEN` | التوكن من الخطوة ٣ (خليه **Secret**) |
| `GITHUB_REPO` | `ahmedmehdy862-cyber/frames-` |
| `GITHUB_BRANCH` | `main` |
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
- **الترقية لاحقًا**: لو الريبو كبر وبقى تقيل، الصور تتنقل لـBackblaze B2 من غير أي
  تغيير في الكود: غيّر `STORAGE_DRIVER` لـ`b2` وضيف `B2_KEY_ID` و`B2_APP_KEY` و
  `B2_BUCKET_ID` و`B2_BUCKET_NAME` و`B2_PUBLIC_BASE`. (B2: 10 جيجا مجانًا، وتحميل مجاني
  لحد 3 أضعاف المخزّن، وبدون كارت. لازم قاعدة CORS واحدة على الـbucket وإلا الصور مش هتظهر.)
- **حد الصورة في وضع الريبو 5 ميجا**، و20 ميجا في وضع B2. حوّل لـwebp وهتكون 100–400 كيلو عادةً.
- **الحسابات**: مفيش حسابات في الموقع. الإضافة والحذف في سياسة Access نفسها.
- **الفريم غير المُدرج**: مش بيظهر في أي قائمة، والوصول ليه بالرابط اللي فيه معرّفه العشوائي بس
  (16 حرف على الأقل، واللوحة بتولّده تلقائيًا). ده «مش مُدرج» مش «خاص»: أي حد عنده الرابط بيفتحه،
  ومفيش كلمة سر. الصورة نفسها في الريبو العام، فمتبنيش عليه حاجة حساسة.
- **نسخة احتياطية تلقائية**: كل حفظ بيحدّث `config/frames.json` في الريبو بقائمة الفريمات العامة،
  فلو قاعدة البيانات ضاعت الفريمات موجودة في تاريخ جيت.
- **المراقبة**: `/api/health` بيرجّع `{ok, db, storage, write_token}` من غير أي أسرار.
- **الحدود المجانية**: D1 (5 جيجا، 5 مليون قراءة/يوم، 100 ألف كتابة/يوم)،
  Pages (طلبات الملفات الثابتة غير محدودة، 500 بناء/شهر، 20 ألف ملف، 25 ميجا للملف)،
  والريبو على جيت هاب بيوصّوا إنه يفضل تحت 1 جيجا (الفريم webp بياخد 100–400 كيلو،
  يعني آلاف الفريمات).
