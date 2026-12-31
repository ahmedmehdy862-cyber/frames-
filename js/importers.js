/* ========================================
   FRAMEO — استيراد الملفات ذات الطبقات (PSD / PSB / TIFF / SVG)
   المتصفح لا يفتح هذه الصيغ، فنحوّلها داخل متصفح الأدمن إلى PNG ثم يُرفع الـ PNG فقط
   (التخزين والصلاحيات لم تتغيّر). المكتبات تُحمَّل عند الحاجة فقط:
     PSD/PSB ← ag-psd  (RGB أو Grayscale أو Indexed بدقة 8/16/32-bit؛ لا يدعم CMYK ولا Lab)
     TIFF    ← UTIF.js (الصفحة المدمجة، أو الطبقات المحفوظة من Photoshop)
   ======================================== */
'use strict';

const Importers = (() => {
  // المحلي أولاً (يعمل أوفلاين) ثم CDN كاحتياط
  const LIBS = {
    psd: [
      'js/vendor/ag-psd.js',
      'https://cdn.jsdelivr.net/npm/ag-psd@28.0.1/dist/bundle.js'
    ],
    tiff: [
      'js/vendor/pako.min.js',
      'js/vendor/UTIF.js',
      'https://cdn.jsdelivr.net/npm/pako@2.1.0/dist/pako.min.js',
      'https://cdn.jsdelivr.net/npm/utif@3.1.0/UTIF.js'
    ]
  };
  const MAX_SRC = 500 * 1024 * 1024;       // الملف الأصلي (يُقرأ محلياً فقط)
  const MAX_PIXELS = 120e6;                // حماية الذاكرة
  const MAX_SIDE = 8000;                   // أكبر ضلع للناتج
  const MAX_PNG = 45 * 1024 * 1024;        // أقل من حد الرفع في التخزين (50MB)
  const PH_RE = /(photo|picture|portrait|avatar|face|person|placeholder|صورة|شخص|وجه)/i;

  const BLEND = {
    multiply: 'multiply', screen: 'screen', overlay: 'overlay', darken: 'darken', lighten: 'lighten',
    'color dodge': 'color-dodge', 'color burn': 'color-burn', 'hard light': 'hard-light', 'soft light': 'soft-light',
    difference: 'difference', exclusion: 'exclusion', hue: 'hue', saturation: 'saturation', color: 'color', luminosity: 'luminosity',
    'linear dodge': 'lighter'
  };

  /* ---------- أدوات ---------- */
  const mk = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  const fail = m => { throw new Error(m); };

  const loaded = {};
  function loadScript(url) {
    if (!loaded[url]) loaded[url] = new Promise((res, rej) => {
      const s = document.createElement('script'); s.src = url; s.async = true;
      s.onload = () => res();
      s.onerror = () => { delete loaded[url]; s.remove(); rej(new Error('تعذّر تحميل مكتبة التحويل من الإنترنت — تأكد من الاتصال وأعد المحاولة.')); };
      document.head.appendChild(s);
    });
    return loaded[url];
  }
  async function ensure(kind) {
    const ready = () => kind === 'psd'
      ? !!(window.agPsd && window.agPsd.readPsd)
      : !!(window.UTIF && window.UTIF.decode);
    for (const u of LIBS[kind]) {
      if (ready()) break;
      try { await loadScript(u); } catch (e) { /* جرّب المصدر التالي */ }
    }
    if (kind === 'psd' && !ready()) fail('مكتبة PSD لم تُحمَّل بشكل صحيح — تأكد من الاتصال بالإنترنت أول مرة.');
    if (kind === 'tiff' && !ready()) fail('مكتبة TIFF لم تُحمَّل بشكل صحيح — تأكد من الاتصال بالإنترنت أول مرة.');
  }

  function sniff(h) {
    if (h[0] === 0x38 && h[1] === 0x42 && h[2] === 0x50 && h[3] === 0x53) return h[5] === 2 ? 'psb' : 'psd';
    if (h[0] === 0x49 && h[1] === 0x49 && h[2] === 0x2A && h[3] === 0) return 'tiff';
    if (h[0] === 0x4D && h[1] === 0x4D && h[2] === 0 && h[3] === 0x2A) return 'tiff';
    if ((h[0] === 0x49 && h[1] === 0x49 && h[2] === 0x2B) || (h[0] === 0x4D && h[1] === 0x4D && h[2] === 0 && h[3] === 0x2B)) return 'bigtiff';
    return null;
  }

  async function toPng(canvas) {
    let c = canvas;
    if (Math.max(c.width, c.height) > MAX_SIDE) c = shrink(c, MAX_SIDE / Math.max(c.width, c.height));
    for (let i = 0; i < 5; i++) {
      const blob = await new Promise(r => c.toBlob(r, 'image/png'));
      if (!blob) fail('تعذّر إنشاء ملف PNG (الصورة كبيرة جداً على هذا المتصفح).');
      if (blob.size <= MAX_PNG) return { blob, w: c.width, h: c.height, scale: c.width / canvas.width };
      c = shrink(c, Math.max(0.3, Math.sqrt(MAX_PNG / blob.size) * 0.92));
    }
    fail('الصورة كبيرة جداً حتى بعد التصغير (الحد 45MB) — قلّل أبعادها أو عدد الطبقات ثم أعد المحاولة.');
  }
  function shrink(c, f) { const n = mk(c.width * f, c.height * f); const x = n.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(c, 0, 0, n.width, n.height); return n; }

  /* ---------- نافذة الحوار ---------- */
  function shell(title, sub) {
    const ov = el('div', 'imp-overlay'); ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true'); ov.setAttribute('aria-label', title);
    const card = el('div', 'imp-card');
    const head = el('div', 'imp-head'); head.append(el('h3', null, title)); if (sub) head.append(el('small', null, sub));
    const body = el('div', 'imp-body'); const foot = el('div', 'imp-foot');
    card.append(head, body, foot); ov.append(card); document.body.append(ov);
    return { ov, body, foot, close: () => ov.remove() };
  }
  function footerButtons(sh, okText, onOk, onCancel) {
    const ok = el('button', 'btn btn--amber', okText); ok.type = 'button';
    const cancel = el('button', 'btn btn--ghost', 'إلغاء'); cancel.type = 'button';
    ok.addEventListener('click', onOk); cancel.addEventListener('click', onCancel);
    sh.foot.append(ok, cancel);
    const key = e => { if (e.key === 'Escape') onCancel(); };
    document.addEventListener('keydown', key);
    sh.onClose = () => document.removeEventListener('keydown', key);
    setTimeout(() => ok.focus(), 30);
    return ok;
  }

  /* ---------- شاشة انتظار أثناء قراءة الملفات الكبيرة ---------- */
  let busy = null;
  function beginBusy(text) {
    endBusy();
    const ov = el('div', 'imp-overlay imp-overlay--busy');
    ov.setAttribute('role', 'status'); ov.setAttribute('aria-live', 'polite');
    const card = el('div', 'imp-card imp-card--busy');
    card.append(el('span', 'imp-spinner'), el('p', 'imp-busy-text', text));
    ov.append(card); document.body.append(ov);
    busy = { ov, set(t) { const p = ov.querySelector('.imp-busy-text'); if (p) p.textContent = t; }, close() { ov.remove(); } };
  }
  function endBusy() { if (busy) { busy.close(); busy = null; } }

  /* ======================================================
     PSD
     ====================================================== */
  function annotate(nodes, depth, list, parent) {
    // ag-psd: children مرتبة من الأسفل للأعلى؛ نعرض الأعلى أولاً
    for (let i = (nodes || []).length - 1; i >= 0; i--) {
      const n = nodes[i];
      n.__id = list.length; n.__depth = depth; n.__parent = parent;
      list.push(n);
      if (n.children) annotate(n.children, depth + 1, list, n);
    }
  }
  const opac = o => (o == null ? 1 : (o > 1 ? o / 255 : o));
  // حدود الطبقة (بعض الملفات لا تحمل right/bottom — نحسبها من المقاس)
  function bounds(n) {
    const x = n.left || 0, y = n.top || 0;
    return {
      x, y,
      width: n.right != null ? n.right - x : (n.width || 0),
      height: n.bottom != null ? n.bottom - y : (n.height || 0)
    };
  }

  function applyMask(n, src) {
    try {
      const m = n.mask; const mc = m.canvas; const w = src.width, h = src.height;
      const out = mk(w, h); const octx = out.getContext('2d'); octx.drawImage(src, 0, 0);
      const id = octx.getImageData(0, 0, w, h);
      const md = mc.getContext('2d').getImageData(0, 0, mc.width, mc.height);
      const ox = m.positionRelativeToLayer ? (n.left || 0) + (m.left || 0) : (m.left || 0);
      const oy = m.positionRelativeToLayer ? (n.top || 0) + (m.top || 0) : (m.top || 0);
      const def = m.defaultColor == null ? 255 : m.defaultColor;
      for (let y = 0; y < h; y++) {
        const my = (n.top || 0) + y - oy;
        for (let x = 0; x < w; x++) {
          const mx = (n.left || 0) + x - ox;
          const v = (mx >= 0 && my >= 0 && mx < mc.width && my < mc.height) ? md.data[(my * mc.width + mx) * 4] : def;
          const i = (y * w + x) * 4 + 3; id.data[i] = (id.data[i] * v) / 255;
        }
      }
      octx.putImageData(id, 0, 0);
      return out;
    } catch (e) { return src; }
  }

  function composeLayers(psd, vis, skipId) {
    const cv = mk(psd.width, psd.height); const ctx = cv.getContext('2d');
    const draw = (n, alpha) => {
      if (vis.get(n.__id) === false) return;
      const a = alpha * opac(n.opacity);
      if (n.children) { n.children.forEach(c => draw(c, a)); return; }
      if (n.__id === skipId || !n.canvas) return;
      const src = (n.mask && !n.mask.disabled && n.mask.canvas) ? applyMask(n, n.canvas) : n.canvas;
      ctx.save(); ctx.globalAlpha = Math.max(0, Math.min(1, a));
      ctx.globalCompositeOperation = BLEND[n.blendMode] || 'source-over';
      ctx.drawImage(src, n.left || 0, n.top || 0); ctx.restore();
    };
    (psd.children || []).forEach(c => draw(c, 1));
    return cv;
  }

  function pickPsd(psd, list, fileName, opts) {
    opts = opts || {};
    const srcLabel = opts.source || 'PSD';
    return new Promise(resolve => {
      const sh = shell('استيراد ملف ' + srcLabel + (opts.layered ? ' — طبقات' : ''), fileName + ' — ' + psd.width + '×' + psd.height);
      endBusy();
      const left = el('div', 'imp-left'); const right = el('div', 'imp-right');
      const prev = mk(10, 10); prev.className = 'imp-preview'; left.append(prev);
      const warn = el('p', 'imp-warn'); left.append(warn);
      sh.body.append(left, right);

      const vis = new Map(list.map(n => [n.__id, !n.hidden]));
      const hasComposite = !!(psd.canvas && psd.canvas.width);
      let mode = hasComposite ? 'embedded' : 'layers';
      let ph = null;
      const auto = list.find(n => !n.children && n.canvas && PH_RE.test(n.name || ''));
      if (auto) { ph = auto.__id; mode = 'layers'; }
      const special = list.some(n => n.clipping || (n.effects && Object.keys(n.effects).length));

      // وضع التركيب
      const modes = el('div', 'imp-modes');
      const mkMode = (val, label, disabled) => {
        const l = el('label', 'radio'); const r = document.createElement('input'); r.type = 'radio'; r.name = 'impmode'; r.value = val; r.disabled = !!disabled;
        r.checked = mode === val; r.addEventListener('change', () => { mode = val; render(); }); l.append(r, document.createTextNode(' ' + label)); modes.append(l); return r;
      };
      const rEmb = mkMode('embedded', 'استخدم التركيب المدمج في الملف (الأدق — يتطلب Maximize Compatibility)', !hasComposite);
      const rLay = mkMode('layers', 'أعد التركيب من الطبقات المحددة', false);
      right.append(modes);

      const phHead = el('label', 'radio imp-ph'); const phNone = document.createElement('input'); phNone.type = 'radio'; phNone.name = 'impph'; phNone.value = ''; phNone.checked = ph == null;
      phNone.addEventListener('change', () => { ph = null; render(); });
      phHead.append(phNone, document.createTextNode(' لا توجد طبقة «مكان الصورة»')); right.append(phHead);
      right.append(el('small', 'imp-hint', 'ظلّل طبقة «مكان الصورة» التي ستُوضع فيها صورة المستخدم لتُستخدم أبعادها كمنطقة الصورة، وتُستبعد من الإطار.'));

      const rows = el('div', 'imp-rows'); right.append(rows);
      list.forEach(n => {
        const row = el('div', 'imp-row'); row.style.paddingInlineStart = (n.__depth * 16) + 'px';
        const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = vis.get(n.__id); cb.setAttribute('aria-label', 'إظهار ' + (n.name || ''));
        cb.addEventListener('change', () => { vis.set(n.__id, cb.checked); if (mode === 'embedded') { mode = 'layers'; rLay.checked = true; } render(); });
        const nm = el('span', 'imp-name', (n.children ? '📁 ' : '') + (n.name || 'بدون اسم')); row.append(cb, nm);
        if (n.mask && !n.mask.disabled) row.append(el('em', 'imp-tag', 'قناع'));
        if (n.blendMode && n.blendMode !== 'normal' && n.blendMode !== 'pass through') row.append(el('em', 'imp-tag', n.blendMode));
        if (!n.children && n.canvas) {
          const r = document.createElement('input'); r.type = 'radio'; r.name = 'impph'; r.title = 'هذه طبقة مكان الصورة'; r.checked = ph === n.__id; r.className = 'imp-phr';
          r.setAttribute('aria-label', 'طبقة مكان الصورة: ' + (n.name || ''));
          r.addEventListener('change', () => { ph = n.__id; mode = 'layers'; rLay.checked = true; render(); }); row.append(r);
        }
        rows.append(row);
      });

      let timer = null;
      function current() { return mode === 'embedded' && hasComposite ? psd.canvas : composeLayers(psd, vis, ph); }
      function render() {
        clearTimeout(timer);
        timer = setTimeout(() => {
          try {
            const c = current(); const f = Math.min(1, 420 / Math.max(c.width, c.height));
            prev.width = Math.max(1, Math.round(c.width * f)); prev.height = Math.max(1, Math.round(c.height * f));
            const x = prev.getContext('2d'); x.clearRect(0, 0, prev.width, prev.height); x.drawImage(c, 0, 0, prev.width, prev.height);
            if (ph != null) { const n = list[ph]; const b = bounds(n); x.save(); x.strokeStyle = '#5E3BFF'; x.setLineDash([6, 4]); x.lineWidth = 2; x.fillStyle = 'rgba(94,59,255,.2)';
              const rx = b.x * f, ry = b.y * f, rw = b.width * f, rh = b.height * f; x.fillRect(rx, ry, rw, rh); x.strokeRect(rx, ry, rw, rh); x.restore(); }
          } catch (e) { /* ignore preview errors */ }
        }, 60);
        warn.textContent = (mode === 'layers' && special) ? '⚠️ في الملف تأثيرات/قصّ طبقات لا يدعمها التركيب اليدوي، فقد يختلف الناتج عن Photoshop. قارن المعاينة بالتركيب المدمج.' : '';
      }
      render();

      const finish = v => { clearTimeout(timer); if (sh.onClose) sh.onClose(); sh.close(); resolve(v); };
      footerButtons(sh, 'استيراد', () => {
        let result = null;
        try {
          const comp = current();
          const phNode = ph != null ? list[ph] : null;
          const b = phNode ? bounds(phNode) : null;
          result = { canvas: comp, photo: b ? { x: b.x, y: b.y, width: b.width, height: b.height, name: phNode.name } : null };
        } catch (e) { result = { error: e }; }
        finish(result);
      }, () => finish(null));
      void rEmb;
    });
  }

  async function parsePsd(buf) {
    await ensure('psd');
    let psd;
    try { psd = window.agPsd.readPsd(buf, { skipThumbnail: true }); }
    catch (e) {
      const m = String((e && e.message) || e);
      if (/color mode|colorMode/i.test(m)) fail('وضع ألوان الملف غير مدعوم (CMYK أو Lab غالباً). في Photoshop: Image → Mode → RGB Color، ثم احفظ نسخة جديدة وأعد المحاولة.');
      if (/bitsPerChannel Not supproted/i.test(m)) fail('دقة قنوات الملف غير مدعومة. احفظ الملف بدقة 8-bit أو 16-bit (Image → Mode → 8/16 Bits/Channel).');
      if (/Invalid bitsPerChannel|Invalid channel count/i.test(m)) fail('بنية الملف غير صالحة أو تالفة. أعد حفظه من Photoshop بصيغة PSD ثم جرّب مرة أخرى.');
      fail('تعذّر قراءة بيانات الطبقات: ' + m);
    }
    if (!psd || !psd.width || !psd.height) fail('الملف فارغ أو تالف.');
    if (!psd.children && !(psd.canvas && psd.canvas.width)) fail('لم أجد طبقات قابلة للقراءة داخل الملف. افتحه في Photoshop وفعّل Maximize Compatibility ثم احفظ نسخة جديدة.');
    if (psd.width * psd.height > MAX_PIXELS) fail('أبعاد الملف كبيرة جداً (' + psd.width + '×' + psd.height + '). قلّلها إلى أقل من 120 ميجابكسل.');
    return psd;
  }

  async function importPsd(file, buf) {
    const psd = await parsePsd(buf);
    const list = []; annotate(psd.children, 0, list, null);
    const picked = await pickPsd(psd, list, file.name, { source: 'PSD' });
    if (!picked) return null;
    if (picked.error) fail('تعذّر تركيب الطبقات: ' + (picked.error.message || picked.error));
    const png = await toPng(picked.canvas);
    const photoArea = picked.photo ? {
      x: Math.round(picked.photo.x * png.scale), y: Math.round(picked.photo.y * png.scale),
      width: Math.round(picked.photo.width * png.scale), height: Math.round(picked.photo.height * png.scale)
    } : null;
    return { blob: png.blob, ext: 'png', w: png.w, h: png.h, size: png.blob.size, photoArea, photoName: picked.photo ? picked.photo.name : '', source: 'PSD' };
  }

  /* ======================================================
     TIFF
     ====================================================== */
  // Photoshop يحفظ طبقات TIFF داخل الوسم 37724 (ImageSourceData):
  // «Adobe Photoshop Document Data Block» ثم ملف PSD كامل يبدأ بـ 8BPS.
  function embeddedPsd(ifd) {
    const d = ifd && ifd.t37724;
    if (!d || !d.length || d.length < 40) return null;
    const limit = Math.min(64, d.length - 4);
    for (let i = 0; i <= limit; i++) {
      if (d[i] === 0x38 && d[i + 1] === 0x42 && d[i + 2] === 0x50 && d[i + 3] === 0x53) {
        return d.buffer.slice(d.byteOffset + i, d.byteOffset + d.byteLength);
      }
    }
    return null;
  }

  function tiffToCanvas(buf, ifd) {
    window.UTIF.decodeImage(buf, ifd);
    if (!ifd.width || !ifd.height) fail('تعذّر فك ضغط صفحة TIFF (الضغط أو نظام الألوان غير مدعوم). جرّب حفظه بدون ضغط أو كـ PNG/PSD.');
    if (ifd.width * ifd.height > MAX_PIXELS) fail('أبعاد الملف كبيرة جداً.');
    const rgba = window.UTIF.toRGBA8(ifd);
    const c = mk(ifd.width, ifd.height);
    c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, ifd.width * ifd.height * 4), ifd.width, ifd.height), 0, 0);
    return c;
  }

  function pickTiffPage(buf, pages, fileName) {
    return new Promise(resolve => {
      const sh = shell('استيراد ملف TIFF', fileName + ' — ' + pages.length + ' صفحات');
      endBusy();
      const left = el('div', 'imp-left'); const right = el('div', 'imp-right');
      const prev = mk(10, 10); prev.className = 'imp-preview'; left.append(prev);
      sh.body.append(left, right);
      right.append(el('small', 'imp-hint', 'اختر الصفحة المطلوبة. الصفحة الأولى هي الصورة المدمجة عادةً، وباقي الصفحات قد تكون نسخاً أو صفحات منفصلة.'));
      let sel = 0; const cache = {};
      const show = i => {
        sel = i;
        try {
          const c = cache[i] || (cache[i] = tiffToCanvas(buf, pages[i])); const f = Math.min(1, 420 / Math.max(c.width, c.height));
          prev.width = Math.round(c.width * f); prev.height = Math.round(c.height * f); prev.getContext('2d').drawImage(c, 0, 0, prev.width, prev.height);
        } catch (e) { const x = prev.getContext('2d'); x.clearRect(0, 0, prev.width, prev.height); }
      };
      pages.forEach((p, i) => {
        const l = el('label', 'radio'); const r = document.createElement('input'); r.type = 'radio'; r.name = 'tpage'; r.checked = i === 0;
        r.addEventListener('change', () => show(i)); l.append(r, document.createTextNode(' صفحة ' + (i + 1))); right.append(l);
      });
      show(0);
      const finish = v => { if (sh.onClose) sh.onClose(); sh.close(); resolve(v); };
      footerButtons(sh, 'استيراد', () => { try { finish({ canvas: cache[sel] || tiffToCanvas(buf, pages[sel]) }); } catch (e) { finish({ error: e }); } }, () => finish(null));
    });
  }

  async function importTiff(file, buf) {
    await ensure('tiff');
    let ifds;
    try { ifds = window.UTIF.decode(buf); } catch (e) { fail('تعذّر قراءة ملف TIFF: ' + ((e && e.message) || e)); }
    const pages = (ifds || []).filter(i => i && i.t256 && i.t257 && i.t256[0] > 16 && i.t257[0] > 16);   // نتجاهل المصغّرات الصغيرة جداً
    if (!pages.length) fail('لم أجد صورة قابلة للاستيراد داخل ملف TIFF.');

    // 1) الطبقات إن وُجدت (TIFF المحفوظ من Photoshop)
    let note = '';
    const layered = pages.reduce((found, p) => found || embeddedPsd(p), null);
    if (layered) {
      let psd = null;
      try { psd = await parsePsd(layered); }
      catch (e) {
        note = 'تعذّر قراءة طبقات TIFF، وتم استيراد الصورة المدمجة بدلاً منها. (' + ((e && e.message) || e) + ')';
        console.warn('TIFF layers:', e);
      }
      if (psd) {
        const list = []; annotate(psd.children, 0, list, null);
        const picked = await pickPsd(psd, list, file.name, { source: 'TIFF', layered: true });
        if (!picked) return null;
        if (picked.error) fail('تعذّر تركيب طبقات TIFF: ' + (picked.error.message || picked.error));
        const png = await toPng(picked.canvas);
        const photoArea = picked.photo ? {
          x: Math.round(picked.photo.x * png.scale), y: Math.round(picked.photo.y * png.scale),
          width: Math.round(picked.photo.width * png.scale), height: Math.round(picked.photo.height * png.scale)
        } : null;
        return { blob: png.blob, ext: 'png', w: png.w, h: png.h, size: png.blob.size, photoArea, photoName: picked.photo ? picked.photo.name : '', source: 'TIFF (طبقات)' };
      }
    }

    // 2) الصورة المدمجة / اختيار صفحة
    let canvas;
    if (pages.length === 1) canvas = tiffToCanvas(buf, pages[0]);
    else {
      const r = await pickTiffPage(buf, pages, file.name);
      if (!r) return null;
      if (r.error) throw r.error;
      canvas = r.canvas;
    }
    const png = await toPng(canvas);
    return { blob: png.blob, ext: 'png', w: png.w, h: png.h, size: png.blob.size, photoArea: null, source: note ? 'TIFF (مدمج)' : 'TIFF', note };
  }

  /* ======================================================
     الواجهة العامة
     ====================================================== */

  /* ======================================================
     تصدير كل طبقة كأصل لوحدها (إطارات بطبقات)
     بيرجّع الطبقات الظاهرة بس، كل واحدة PNG بمقاسها وموضعها في التصميم.
     ====================================================== */
  async function importLayers(file) {
    if (!file) fail('لم يتم اختيار ملف.');
    if (file.size > MAX_SRC) fail('حجم الملف أكبر من 500MB. صغّر الملف أو صدّر نسخة PSD أخف ثم أعد المحاولة.');
    const ext = String(file.name || '').split('.').pop().toLowerCase();
    if (ext === 'svg' || file.type === 'image/svg+xml') {
      const clean = window.DOMPurify ? DOMPurify.sanitize(await file.text(), { USE_PROFILES: { svg: true, svgFilters: true } }) : await file.text();
      const doc = new DOMParser().parseFromString(clean, 'image/svg+xml');
      const root = doc.documentElement;
      if (!root || root.nodeName.toLowerCase() !== 'svg' || doc.querySelector('parsererror')) fail('ملف SVG غير صالح.');
      const viewBox = (root.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
      const num = value => { const m = /[-+]?\d*\.?\d+(?:e[-+]?\d+)?/i.exec(String(value || '')); return m ? +m[0] : 0; };
      const width = viewBox.length === 4 && viewBox[2] > 0 ? viewBox[2] : num(root.getAttribute('width')) || 1000;
      const height = viewBox.length === 4 && viewBox[3] > 0 ? viewBox[3] : num(root.getAttribute('height')) || 1000;
      if (width * height > MAX_PIXELS) fail('أبعاد ملف SVG كبيرة جداً.');
      const excluded = new Set(['defs','title','desc','metadata','namedview','script','foreignobject']);
      const nodes = [...root.children].filter(node => !excluded.has(node.localName.toLowerCase()));
      if (!nodes.length) fail('ملف SVG ده مفيهوش عناصر رسم قابلة للاستيراد.');
      const shared = [...root.children].filter(node => ['defs','style'].includes(node.localName.toLowerCase()));
      const layers = nodes.map((node, i) => {
        const svg = root.cloneNode(false);
        shared.forEach(item => svg.appendChild(item.cloneNode(true)));
        const artwork = node.cloneNode(true);
        const nodeOpacity = Number(node.getAttribute('opacity'));
        const style = artwork.getAttribute('style') || '';
        const blend = /mix-blend-mode\s*:\s*([a-z-]+)/i.exec(style);
        artwork.removeAttribute('opacity');
        if (style) artwork.setAttribute('style', style.replace(/(?:^|;)\s*opacity\s*:\s*[^;]+/i, '').replace(/^\s*;|;\s*$/g, ''));
        svg.appendChild(artwork);
        const safe = window.DOMPurify ? DOMPurify.sanitize(new XMLSerializer().serializeToString(svg), { USE_PROFILES: { svg: true, svgFilters: true } }) : new XMLSerializer().serializeToString(svg);
        const name = node.getAttribute('inkscape:label') || node.getAttribute('aria-label') || node.getAttribute('id') || ('SVG layer ' + (i + 1));
        return { name: name.slice(0, 60), blob: new Blob([safe], { type: 'image/svg+xml' }), ext: 'svg', x: 0, y: 0, w: width, h: height,
          opacity: Number.isFinite(nodeOpacity) ? Math.max(0, Math.min(1, nodeOpacity)) : 1, blendMode: blend ? (BLEND[blend[1].replace(/-/g, ' ')] || blend[1]) : 'source-over', visible: true };
      });
      return { width, height, layers };
    }
    const buf = await file.arrayBuffer();
    const kind = sniff(new Uint8Array(buf, 0, Math.min(16, buf.byteLength)));
    beginBusy('جارٍ قراءة الطبقات…');
    try {
      let root = null;
      if (kind === 'tiff') {
        await ensure('tiff');
        const pages = window.UTIF.decode(buf) || [];
        const embedded = pages.reduce((found, page) => found || embeddedPsd(page), null);
        if (!embedded) fail('ملف TIFF ده مفيهوش طبقات Photoshop محفوظة داخله. احفظه من Photoshop مع بيانات ImageSourceData أو استخدم PSD.');
        root = await parsePsd(embedded);
      } else if (kind === 'psd' || kind === 'psb') {
        await ensure('psd');
        root = await parsePsd(buf);
      } else fail('الصيغة غير مدعومة. اختار PSD أو PSB أو TIFF بطبقات أو SVG.');
      if (!root || !root.children) fail('لم أجد طبقات داخل الملف.');
      const W = root.width || (root.canvas && root.canvas.width) || 0;
      const H = root.height || (root.canvas && root.canvas.height) || 0;
      const leaves = [];
      (function walk(nodes, inheritedVisible, inheritedOpacity) {
        (nodes || []).forEach(n => {
          const visible = inheritedVisible && !n.hidden;
          const opacity = inheritedOpacity * opac(n.opacity);
          if (n.children && n.children.length) { walk(n.children, visible, opacity); return; }
          if (!n.canvas) return;
          const b = bounds(n);
          if (!(b.width > 0) || !(b.height > 0)) return;
          const source = n.mask && !n.mask.disabled && n.mask.canvas ? applyMask(n, n.canvas) : n.canvas;
          leaves.push({ name: String(n.name || 'طبقة'), canvas: source, x: b.x, y: b.y, w: b.width, h: b.height,
            visible, opacity: Math.max(0, Math.min(1, opacity)), blendMode: BLEND[n.blendMode] || 'source-over' });
        });
      })(root.children, true, 1);
      if (!leaves.length) fail('ملف التصميم مفيهوش طبقات قابلة للاستيراد.');
      return { width: W, height: H, layers: leaves.map(l => ({ ...l, ext: 'png' })) };
    } finally { endBusy(); }
  }

  async function importFile(file) {
    if (!file) fail('لم يتم اختيار ملف.');
    if (file.size > MAX_SRC) fail('حجم الملف أكبر من 500MB. صغّر الملف أو صدّر نسخة PSD أخف ثم أعد المحاولة.');
    let buf;
    try { buf = await file.arrayBuffer(); }
    catch (e) { fail('تعذّر قراءة الملف من الجهاز — قد يكون الملف مقفولاً أو محذوفاً. أعد اختياره.'); }
    const kind = sniff(new Uint8Array(buf, 0, Math.min(16, buf.byteLength)));
    if (kind === 'bigtiff') fail('صيغة BigTIFF غير مدعومة. احفظ الملف كـ TIFF عادي.');
    const isPsd = kind === 'psd' || kind === 'psb';
    if (!isPsd && kind !== 'tiff') fail('محتوى الملف ليس PSD أو PSB أو TIFF صالحاً. تأكد أنك تختار ملف التصميم نفسه وليس معاينة JPG.');

    const mb = (file.size / 1048576).toFixed(file.size > 10 * 1048576 ? 0 : 1);
    beginBusy((isPsd ? 'جارٍ قراءة طبقات ' + (kind === 'psb' ? 'PSB' : 'PSD') : 'جارٍ قراءة ملف TIFF') + '… (' + mb + 'MB)');
    try {
      if (isPsd) return await importPsd(file, buf);
      return await importTiff(file, buf);
    } finally {
      endBusy();
    }
  }

  return { importFile, importLayers, sniff, _compose: composeLayers };
})();

/* admin.js يتحقق من window.Importers — التصريح const لا يضيف خاصية إلى window */
window.Importers = Importers;
