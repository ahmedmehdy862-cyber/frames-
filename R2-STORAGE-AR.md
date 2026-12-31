# تخزين الصور في Cloudflare R2

الموقع يدعم R2 اختياريًا. الإعداد الحالي يظل GitHub إلى أن تضيف الـbinding في Cloudflare.

1. أنشئ bucket من نوع Standard باسم مثل `frameo-assets`، واترك الوصول العام و`r2.dev` مقفولين.
2. في Cloudflare Pages افتح مشروع `frameo` ثم **Settings → Bindings → Add → R2 bucket**.
3. استخدم اسم الـbinding `FRAMEO_BUCKET` واختر bucket `frameo-assets`، ثم أعد النشر.
4. أضف متغير البيئة `STORAGE_DRIVER=r2` لبيئة Production، وأعد النشر مرة أخرى.
5. افتح `/api/health` وتأكد من `storage: "r2"` و`storage_ready: true`.

الرفع والقراءة يمران عبر Functions بنفس نطاق الموقع؛ لا تحتاج مفتاح S3 في المتصفح ولا تجعل الـbucket عامًا. تبقى الملفات الموجودة على GitHub قابلة للقراءة بعد الانتقال، أما ملفات R2 فتحتاج بقاء الـbinding موجودًا إذا غيّرت `STORAGE_DRIVER` لاحقًا. صور الإطارات المنشورة تظل قابلة للعرض لمن لديه رابطها؛ صور المستخدم الشخصية في المحرر تبقى على جهازه.

يتضمن R2 حصة شهرية مجانية قدرها 10 GB-month و1 مليون عملية Class A و10 ملايين Class B، والنقل للخارج مجاني. الاستخدام الزائد يُحاسب، وإضافة R2 تمر عبر checkout لاشتراك Cloudflare؛ تحقق من إعداد الفوترة قبل تفعيله.
