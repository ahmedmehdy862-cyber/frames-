/* ========================================
   FRAMEO — صورة واجهة الصفحة الرئيسية
   تقرأ إعداد «hero» من /api/settings/hero وتستبدل صورة الهيرو.
   أي فشل أو عدم اتصال = تبقى الصورة الافتراضية بدون أي خطأ ظاهر.
   ======================================== */
'use strict';

(() => {
  const isAbsolute = p => /^(https?:|data:|blob:|assets\/|\.\/|\/)/.test(p);

  function heroImage() {
    const plate = document.getElementById('heroPlate');
    return plate ? plate.querySelector('img') : null;
  }

  function apply(value) {
    const path = value && String(value.url || value.image || '');
    const img = heroImage();
    if (!path || !img) return;
    const src = isAbsolute(path) ? path : '/' + path;
    if (img.getAttribute('src') !== src) img.src = src;
    if (value.alt) img.alt = String(value.alt).slice(0, 120);
  }

  async function load() {
    try {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 4000);
      const res = await fetch('/api/settings/hero', { cache: 'no-store', signal: ctl.signal });
      clearTimeout(timer);
      if (!res.ok) return;
      apply(await res.json());
    } catch (e) {
      /* الصورة الافتراضية */
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', load);
  else load();
})();
