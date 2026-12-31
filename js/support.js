'use strict';
(() => {
  const start = () => {
    if (document.getElementById('frameoSupport')) return;
    const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = '/css/support.css?v=1'; document.head.appendChild(css);
    const root = document.createElement('div'); root.id = 'frameoSupport';
    root.innerHTML = `<button type="button" class="support-launch" aria-haspopup="dialog">الدعم</button>
      <section class="support-dialog" role="dialog" aria-modal="true" aria-labelledby="supportTitle" hidden>
        <div class="support-card"><div class="support-head"><div><h2 id="supportTitle">إبلاغ عن مشكلة</h2><p>اكتب اللي حصل وارفق لقطة شاشة لو تقدر.</p></div><button type="button" class="support-close" aria-label="إغلاق">×</button></div>
          <form class="support-form"><label>وصف المشكلة<textarea name="message" minlength="8" maxlength="3000" required placeholder="إيه اللي حصل؟ وإيه الخطوات اللي عملتها؟"></textarea></label>
            <label>بريد للتواصل (اختياري)<input name="contact" type="email" maxlength="160" autocomplete="email" placeholder="name@example.com"></label>
            <div class="support-shot"><button type="button" class="support-capture">خذ لقطة شاشة</button><label class="support-upload">أو ارفع لقطة من جهازك<input type="file" accept="image/png,image/jpeg,image/webp" hidden></label></div>
            <img class="support-preview" alt="معاينة لقطة الشاشة" hidden><p class="support-note">لقطة الشاشة والبلاغ هيتحفظوا لفريق فريمو، ومش هيتبعتوا إلا لما تضغط إرسال. اختار تبويب الموقع بس من نافذة المشاركة.</p>
            <p class="support-status" role="status" aria-live="polite"></p><button class="support-submit" type="submit">إرسال البلاغ</button>
          </form>
        </div>
      </section>`;
    document.body.appendChild(root);
    const dialog = root.querySelector('.support-dialog'), form = root.querySelector('form'), preview = root.querySelector('.support-preview'), status = root.querySelector('.support-status');
    let screenshot = '';
    const close = () => { dialog.hidden = true; root.querySelector('.support-launch').focus(); };
    root.querySelector('.support-launch').addEventListener('click', () => { dialog.hidden = false; form.elements.message.focus(); });
    root.querySelector('.support-close').addEventListener('click', close);
    dialog.addEventListener('click', e => { if (e.target === dialog) close(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !dialog.hidden) close(); });
    const setShot = async blob => {
      if (!blob) throw new Error('تعذّر تجهيز الصورة');
      const bitmap = await createImageBitmap(blob);
      const scale = Math.min(1, 1440 / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas'); canvas.width = Math.max(1, Math.round(bitmap.width * scale)); canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const ctx = canvas.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height); bitmap.close();
      let quality = .72;
      let out = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
      while (out && out.size > 480000 && quality > .4) { quality -= .1; out = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality)); }
      if (!out || out.size > 500000) throw new Error('الصورة كبيرة، جرّب لقطة أصغر');
      screenshot = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = reject; reader.readAsDataURL(out); });
      preview.src = screenshot; preview.hidden = false;
    };
    root.querySelector('.support-capture').addEventListener('click', async e => {
      const button = e.currentTarget;
      if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) { status.textContent = 'التقاط الشاشة غير متاح هنا؛ ارفع صورة لقطة من جهازك.'; return; }
      button.disabled = true; status.textContent = 'اختار نافذة أو تبويب الموقع من نافذة المتصفح.';
      let stream;
      try {
        stream = await navigator.mediaDevices.getDisplayMedia({ video: { displaySurface: 'browser' }, audio: false });
        const video = document.createElement('video'); video.srcObject = stream; await video.play();
        await setShot(await new Promise(resolve => { const draw = () => { if (video.videoWidth) { const c = document.createElement('canvas'); c.width = video.videoWidth; c.height = video.videoHeight; c.getContext('2d').drawImage(video, 0, 0); c.toBlob(resolve, 'image/jpeg', .9); } else requestAnimationFrame(draw); }; draw(); }));
        status.textContent = 'اترفقت لقطة الشاشة.';
      } catch (err) { status.textContent = err && err.name === 'NotAllowedError' ? 'ما تمش اختيار شاشة. تقدر ترفع لقطة جاهزة.' : (err.message || 'تعذّر التقاط الشاشة.'); }
      finally { if (stream) stream.getTracks().forEach(track => track.stop()); button.disabled = false; }
    });
    root.querySelector('input[type=file]').addEventListener('change', async e => {
      const file = e.target.files && e.target.files[0]; if (!file) return;
      if (file.size > 20 * 1024 * 1024) { status.textContent = 'الصورة أكبر من 20 ميجابايت.'; e.target.value = ''; return; }
      try { await setShot(file); status.textContent = 'اترفقت لقطة الشاشة.'; }
      catch (err) { status.textContent = err.message || 'تعذّر قراءة الصورة.'; }
      e.target.value = '';
    });
    form.addEventListener('submit', async e => {
      e.preventDefault(); const submit = root.querySelector('.support-submit'); submit.disabled = true; status.textContent = 'جارٍ إرسال البلاغ…';
      const frame = new URLSearchParams(location.search).get('frame') || '';
      try {
        const response = await fetch('/api/support', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message: form.elements.message.value, contact: form.elements.contact.value, page: location.pathname, frame, screenshot }) });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error === 'rate_limited' ? 'وصلنا الحد اليومي للبلاغات من جهازك. جرّب بكرة.' : data.error === 'db_not_configured' ? 'الدعم مش متاح مؤقتًا. جرّب بعد شوية.' : 'تعذّر إرسال البلاغ. حاول تاني.');
        status.textContent = data.email_sent
          ? 'وصل البلاغ واتحفظ، واترسل تنبيه لإدارة الموقع على البريد.'
          : data.email_status === 'not_configured'
            ? 'وصل البلاغ واتحفظ للمراجعة. تنبيه البريد لسه مش متظبط؛ البلاغ ظاهر في لوحة الإدارة.'
            : 'وصل البلاغ واتحفظ للمراجعة. خدمة البريد ما أكدتش الإرسال؛ البلاغ ظاهر في لوحة الإدارة.';
        form.reset(); screenshot = ''; preview.hidden = true; preview.removeAttribute('src');
      } catch (err) { status.textContent = err.message || 'تعذّر إرسال البلاغ.'; }
      finally { submit.disabled = false; }
    });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true }); else start();
})();
