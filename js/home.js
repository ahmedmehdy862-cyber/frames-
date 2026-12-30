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

  /* بنحمّل الصورة الأول وبنبدّلها بس لما تنجح. لو فشلت (404، شبكة، أي حاجة)
     بنشيل الـimg ونسيب البلاطة بتدرّجها: مفيش أيقونة صورة مكسورة ولا نص بديل. */
  function apply(value) {
    const path = value && String(value.url || value.image || '');
    const img = heroImage();
    if (!path || !img) { fallback(); return; }
    const src = isAbsolute(path) ? path : '/' + path;
    if (img.getAttribute('src') === src && img.complete && img.naturalWidth) return;
    const probe = new Image();
    probe.decoding = 'async';
    probe.onload = () => {
      img.src = src;
      if (value.alt) img.alt = String(value.alt).slice(0, 120);
      const plate = document.getElementById('heroPlate');
      if (plate) plate.classList.remove('is-empty');
    };
    probe.onerror = () => fallback();
    probe.src = src;
  }

  function fallback() {
    const img = heroImage();
    if (img) img.remove();
    const plate = document.getElementById('heroPlate');
    if (plate) plate.classList.add('is-empty');
  }

  /* أحدث إطار عام هو صورة الواجهة. الإعداد اليدوي (hero) بيغلب لو موجود، ولو
     مفيش إعداد ومفيش إطارات بنسيب الصورة الافتراضية من غير ما نكسر الصفحة. */
  async function newestFrame() {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 4000);
    try {
      const res = await fetch('/api/frames?v=' + Date.now(), { cache: 'no-store', signal: ctl.signal });
      if (!res.ok) return null;
      const data = await res.json();
      const list = (data && Array.isArray(data.frames) ? data.frames : []).filter(f => f && f.image);
      return list[0] || null;
    } catch (e) { return null; } finally { clearTimeout(timer); }
  }

  /* أحدث إطار عام هو صورة الواجهة. الإعداد اليدوي (hero) بيغلب لو موجود، ولو
     مفيش إعداد ومفيش إطارات بنسيب الصورة الافتراضية من غير ما نكسر الصفحة. */
  async function newestFrame() {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 4000);
    try {
      const res = await fetch('/api/frames?v=' + Date.now(), { cache: 'no-store', signal: ctl.signal });
      if (!res.ok) return null;
      const data = await res.json();
      const list = (data && Array.isArray(data.frames) ? data.frames : []).filter(f => f && f.image);
      return list[0] || null;
    } catch (e) { return null; } finally { clearTimeout(timer); }
  }

  async function load() {
    let done = false;
    try {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 4000);
      const res = await fetch('/api/settings/hero', { cache: 'no-store', signal: ctl.signal });
      clearTimeout(timer);
      if (res.ok) {
        const value = await res.json();
        const path = value && String(value.url || value.image || '');
        if (path) { apply(value); done = true; }
      }
    } catch (e) { /* مفيش إعداد */ }
    if (done) return;
    const frame = await newestFrame();
    if (frame) { apply({ url: frame.image, alt: frame.name }); return; }
    /* مفيش إطارات: بنخفي الصورة ونسيب بلاطة الواجهة بلونها */
    fallback();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', load);
  else load();
})();
