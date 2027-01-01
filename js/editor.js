/* ========================================
   FRAME STUDIO — Editor Core (V3)
   Layer order:
      [0] User Image
      [1] Frame
      [2+] Text
   Text fields are built DYNAMICALLY from
   frameConfig.text. Each field may declare:
      - value   : fixed text (no input shown)
      - options : array -> rendered as <select>
      - colors  : array -> restricted color picker
   ======================================== */

'use strict';

const Editor = (() => {
  let canvas = null;
  let userImage = null;
  let frameImage = null;
  let textObjects = {};        // key -> fabric.Text
  let stickerObjects = {};     // id -> fabric.Image
  let fieldState = {};         // key -> { text, fontSize, color }
  let frameLayerObjects = [];  // صور طبقات الإطار (role=art)
  /* الإطار اللي بطبقات: كل طبقة ليها معرّف، والترتيب بييجي من layerOrder
     مش من ترتيب وصول الصور (الصور بتوصل بالشبكة بأي ترتيب). */
  let layeredArt = new Map();   // معرّف الطبقة -> fabric.Image
  let layeredPhotoId = null;    // معرّف طبقة فتحة الصورة
  let layeredTextIds = {};      // مفتاح النص -> معرّف طبقة النص
  let layeredOrderIds = [];     // معرّفات الطبقات من تحت لفوق
  let currentStep = 1;
  let frameConfig = null;
  let frameLoadSeq = 0;
  let frameReady = false;
  let imageLoadSeq = 0;
  let userImageUrl = null;
  let fitFrame = 0;

  const el = {};

  // Preferred render order for known field keys; unknown keys appended after.
  const KEY_ORDER = ['name', 'title', 'details', 'role', 'track'];

  function cache() {
    [
      'editorCanvas','canvasContainer','canvasEmpty','canvasControls',
      'uploadZone','fileInput','uploadPreview','previewImg','removeImage',
      'framesGrid','textForm',
      'btnNext','btnPrev','mobileNext','mobilePrev',
      'zoomSlider','zoomValue','zoomIn','zoomOut','resetImage','photoNudge'
    ].forEach(id => { el[id] = document.getElementById(id); });
  }

  /* ===== FRAME CONFIG GUARDS ===== */
  // A frame config is user-editable JSON; fill in sane defaults so a missing
  // or malformed key can never crash the editor.
  function normalizeFrame(frame) {
    if (!frame) return frame;
    frame.canvasWidth = Number(frame.canvasWidth) || 1080;
    frame.canvasHeight = Number(frame.canvasHeight) || 1080;
    frame.photoArea = frame.photoArea || {
      x: 0, y: 0, width: frame.canvasWidth, height: frame.canvasHeight
    };
    frame.text = frame.text || {};
    return frame;
  }

  function loadCanvasImage(src, done) {
    let retries = 1;
    const attempt = () => fabric.Image.fromURL(src, (img, error) => {
      if ((!img || error || !img.width) && retries-- > 0) {
        setTimeout(attempt, 350);
        return;
      }
      done(img, error);
    }, { crossOrigin: 'anonymous' });
    attempt();
  }

  /* ===== CANVAS ===== */
  function initCanvas() {
    canvas = new fabric.Canvas('editorCanvas', {
      backgroundColor: '#e8e6e1',
      preserveObjectStacking: true,
      selection: false
    });
    canvas.on('object:moving', event => {
      if (event.target === userImage) {
        clampImagePosition();
        syncPhotoNudge();
      }
    });
    fitCanvas();
    window.addEventListener('resize', scheduleFitCanvas, { passive: true });
    if ('ResizeObserver' in window) {
      const area = document.getElementById('canvasArea');
      if (area) new ResizeObserver(scheduleFitCanvas).observe(area);
    }
  }

  function scheduleFitCanvas() {
    if (fitFrame) return;
    fitFrame = requestAnimationFrame(() => {
      fitFrame = 0;
      fitCanvas();
    });
  }

  function showFabricError() {
    if (el.canvasEmpty) {
      el.canvasEmpty.style.display = '';
      el.canvasEmpty.innerHTML =
        '<div class="canvas-empty__icon">' +
          '<svg width="40" height="40" viewBox="0 0 40 40" fill="none"><circle cx="20" cy="20" r="15" stroke="currentColor" stroke-width="1.5"/><path d="M20 12v9M20 26v1" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>' +
        '</div>' +
        '<h3>تعذّر تحميل المحرر</h3>' +
        '<p>تأكد من اتصالك بالإنترنت ثم أعد تحميل الصفحة</p>';
    }
    if (el.canvasContainer) el.canvasContainer.style.display = 'none';
    if (el.canvasControls) el.canvasControls.style.display = 'none';
    App.showToast('تعذّر تحميل مكتبة المحرر (Fabric.js)', 'error', 6000);
  }

  function fitCanvas() {
    if (!canvas) return;
    const area = document.getElementById('canvasArea');
    if (!area) return;
    const fw = frameConfig ? frameConfig.canvasWidth : 928;
    const fh = frameConfig ? frameConfig.canvasHeight : 1152;
    const cs = getComputedStyle(area);
    const padBottom = parseFloat(cs.paddingBottom) || 0;
    const gap = 24;
    /* the layers panel is docked beside the canvas on desktop: reserve its width */
    const layersPanel = document.getElementById('layersPanel');
    const docked = layersPanel && getComputedStyle(layersPanel).position === 'static';
    const reserveW = docked ? Math.round(layersPanel.getBoundingClientRect().width) + 24 : 0;
    const availW = Math.max(area.clientWidth - 12 - reserveW, 50);
    const availH = Math.max(area.clientHeight - padBottom - gap, 50);
    const s = Math.min(availW / fw, availH / fh, 1);
    canvas.setDimensions({ width: Math.floor(fw * s), height: Math.floor(fh * s) });
    canvas.setZoom(s);
    canvas.renderAll();
  }

  /* ===== STEPS ===== */
  function goToStep(step) {
    if (step < 1 || step > 4) return;
    if (step > 1 && !userImage) {
      App.showToast('ارفع الصورة الأول عشان تكمل التصميم.', 'error');
      return;
    }
    if (step > 2 && (!frameConfig || !frameReady)) {
      App.showToast('اختار إطار قبل ما تكمل.', 'error');
      return;
    }
    currentStep = step;
    document.querySelectorAll('.sidebar__panel').forEach(p =>
      p.classList.toggle('active', +p.dataset.panel === step)
    );
    document.querySelectorAll('.step-pill').forEach(b => {
      const s = +b.dataset.step;
      b.classList.toggle('active', s === step);
      b.classList.toggle('done', s < step);
    });
    if (el.btnPrev) el.btnPrev.style.display = step > 1 ? '' : 'none';
    if (el.mobilePrev) el.mobilePrev.style.display = step > 1 ? '' : 'none';
    if (el.btnNext) el.btnNext.style.display = step === 4 ? 'none' : '';
    if (el.mobileNext) el.mobileNext.style.display = step === 4 ? 'none' : '';
  }

  /* ===== UPLOAD ===== */
  function initUpload() {
    el.uploadZone.addEventListener('click', () => el.fileInput.click());
    el.uploadZone.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); el.fileInput.click(); }
    });
    el.uploadZone.addEventListener('dragover', e => { e.preventDefault(); el.uploadZone.classList.add('dragover'); });
    el.uploadZone.addEventListener('dragleave', () => el.uploadZone.classList.remove('dragover'));
    el.uploadZone.addEventListener('drop', e => {
      e.preventDefault(); el.uploadZone.classList.remove('dragover');
      if (e.dataTransfer.files[0]) handleFile(e.dataTransfer.files[0]);
    });
    el.fileInput.addEventListener('change', () => {
      const file = el.fileInput.files[0];
      el.fileInput.value = '';
      if (file) handleFile(file);
    });
    el.removeImage.addEventListener('click', removeImage);
  }

  async function handleFile(file) {
    if (!['image/jpeg','image/png','image/webp'].includes(file.type)) {
      App.showToast('صيغة غير مدعومة', 'error'); return;
    }
    if (file.size > 10 * 1024 * 1024) {
      App.showToast('الملف كبير جدًا — الحد 10MB', 'error'); return;
    }
    const requestId = ++imageLoadSeq;
    const imageUrl = URL.createObjectURL(file);
    App.showToast('جارٍ تجهيز الصورة…', 'info');
    try {
      const loaded = await placeUserImage(imageUrl, requestId);
      if (!loaded) { URL.revokeObjectURL(imageUrl); return; }
      if (userImageUrl) URL.revokeObjectURL(userImageUrl);
      userImageUrl = imageUrl;
      el.uploadZone.style.display = 'none';
      el.uploadPreview.style.display = '';
      el.previewImg.src = imageUrl;
      el.canvasEmpty.style.display = 'none';
      el.canvasContainer.style.display = '';
      el.canvasControls.style.display = '';
      App.showToast('تم رفع الصورة بنجاح', 'success');
      if (window.FrameoBuddy) FrameoBuddy.photoAdded();
    } catch (_) {
      URL.revokeObjectURL(imageUrl);
      if (requestId === imageLoadSeq) App.showToast('تعذّر فتح الصورة. جرّب ملفاً آخر.', 'error');
    }
  }

  /* ===== USER IMAGE ===== */
  function placeUserImage(src, requestId) {
    return new Promise((resolve, reject) => fabric.Image.fromURL(src, img => {
      if (!img || !img.width || !img.height) { reject(new Error('image_decode_failed')); return; }
      if (requestId !== imageLoadSeq) {
        if (img.dispose) img.dispose();
        resolve(false);
        return;
      }
      if (userImage) canvas.remove(userImage);
      userImage = img;

      const pa = frameConfig
        ? frameConfig.photoArea
        : { x: 273, y: 290, width: 385, height: 573 };

      const scX = pa.width / img.width;
      const scY = pa.height / img.height;
      const sc = Math.max(scX, scY);

      const photoKey = layeredPhotoId || 'photo';
      img.set({
        left: pa.x + pa.width / 2,
        top: pa.y + pa.height / 2,
        originX: 'center',
        originY: 'center',
        scaleX: sc,
        scaleY: sc,
        selectable: !isLayerLocked(photoKey),
        evented: !isLayerLocked(photoKey),
        visible: !isLayerHidden(photoKey),
        hasControls: !isLayerLocked(photoKey),
        hasBorders: true,
        borderColor: '#5E3BFF',
        cornerColor: '#FF8A00',
        cornerSize: 10,
        transparentCorners: false,
        _layerId: 'photo'
      });

      canvas.add(img);
      applyPhotoClip();
      restack();
      canvas.renderAll();
      updateZoom(100);
      syncPhotoNudge();
      App.showToast('الصورة بتتحرّك لتظهر في الفتحة', 'info');
      resolve(true);
    }, { crossOrigin: 'anonymous' }));
  }

  function removeImage() {
    imageLoadSeq++;
    if (userImage) { canvas.remove(userImage); userImage = null; }
    if (userImageUrl) { URL.revokeObjectURL(userImageUrl); userImageUrl = null; }
    if (el.previewImg) el.previewImg.removeAttribute('src');
    el.uploadZone.style.display = '';
    el.uploadPreview.style.display = 'none';
    if (el.canvasContainer) el.canvasContainer.style.display = '';
    if (el.canvasControls) el.canvasControls.style.display = '';
    el.fileInput.value = '';
  }

  /* ===== FRAME ===== */
  function initFrameSelector() {
    FramesManager.renderFrameCards(el.framesGrid, frame => {
      frameConfig = frame;
      loadFrame(frame);
      if (window.FrameoAnalytics) FrameoAnalytics.track('frame_open', { frame: frame.id });
      if (window.FrameoBuddy) FrameoBuddy.selected(frame.name);
    });
  }

  /* iOS Safari refuses a canvas over 16,777,216 pixels, so the ceiling is the
     same everywhere: the server rejects it, and the editor refuses to draw it. */
  const MAX_CANVAS_PIXELS = 16777216;

  function canvasTooLarge(w, h) {
    const area = Number(w || 0) * Number(h || 0);
    return area > MAX_CANVAS_PIXELS ? { w: Math.round(w), h: Math.round(h), mp: +(area / 1e6).toFixed(1) } : null;
  }

  /* إطار بطبقات: كل طبقة أصل لوحده. طبقة role=photo هي فتحة الصورة،
     والطبقات اللي فوقها هي اللي بترسم البرواز فوق صورة المستخدم.
     إطار من غير layers بيمشي على المسار القديم زي ما هو. */
  /* الرجوع لإطار عادي بعد إطار بطبقات: نفضّي حالة الطبقات عشان الترتيب
     مايفضلش شايل معرّفات إطار تاني. */
  function resetLayered() {
    layeredArt = new Map();
    layeredPhotoId = null;
    layeredTextIds = {};
    layeredOrderIds = [];
  }

  function layeredFrame(frame) {
    return Array.isArray(frame.layers) && frame.layers.length > 0;
  }

  function loadLayeredStickers(frame, loadSeq, done) {
    const stickers = Array.isArray(frame.stickers) ? frame.stickers : [];
    if (!stickers.length) { done(); return; }
    let left = stickers.length;
    const finishOne = () => { left -= 1; if (!left && loadSeq === frameLoadSeq) done(); };
    stickers.forEach(st => {
      fabric.Image.fromURL(st.image, (img, error) => {
        if (loadSeq !== frameLoadSeq) { if (img) img.dispose(); finishOne(); return; }
        if (!error && img && img.width) {
          img.set({ left: st.x, top: st.y, scaleX: st.w / img.width, scaleY: st.h / img.height,
            opacity: Number.isFinite(+st.opacity) ? +st.opacity : 1, globalCompositeOperation: st.blendMode || 'source-over',
            selectable: !isLayerLocked(st.id), evented: !isLayerLocked(st.id), visible: !isLayerHidden(st.id),
            hasControls: !isLayerLocked(st.id), hasBorders: true, borderColor: '#5E3BFF', cornerColor: '#FF8A00', cornerSize: 15, touchCornerSize: 30, padding: 6, borderScaleFactor: 2, transparentCorners: false, uniformScaling: true, uniScaleKey: 'shiftKey', centeredKey: 'altKey', _layerId: st.id });
          stickerObjects[st.id] = img; canvas.add(img);
        }
        finishOne();
      }, { crossOrigin: 'anonymous' });
    });
  }

  function loadLayeredFrame(frame, loadSeq) {
    const tooBig = canvasTooLarge(frame.canvasWidth, frame.canvasHeight);
    if (tooBig) {
      App.showToast('حجم الإطار ' + tooBig.w + '×' + tooBig.h + ' (' + tooBig.mp + ' ميجابكسل) أكبر من الحد ' +
        'اللي سفاري على iOS بيقدر يرسمه (16.7 ميجابكسل). أبعاد الإطار محتاجة تكون أصغر.', 'error', 9000);
      return;
    }
    const order = Array.isArray(frame.layerOrder) && frame.layerOrder.length
      ? frame.layerOrder
      : frame.layers.map(l => l.id);
    const byId = new Map(frame.layers.map(l => [l.id, l]));
    const photoLayer = frame.layers.find(l => l.role === 'photo');
    if (photoLayer) {
      frame.photoArea = { x: photoLayer.x, y: photoLayer.y, width: photoLayer.w, height: photoLayer.h };
    }

    (frameLayerObjects || []).forEach(o => canvas.remove(o));
    frameLayerObjects = [];
    if (frameImage) { canvas.remove(frameImage); frameImage = null; }
    Object.values(stickerObjects).forEach(o => canvas.remove(o)); stickerObjects = {};
    Object.values(textObjects).forEach(o => { if (o) canvas.remove(o); }); textObjects = {};

    /* معرّفات الطبقات في ترتيبها المحفوظ، وكل طبقة ليها مكانها في الرسم */
    resetLayered();
    layeredOrderIds = order.filter(id => byId.has(id));
    layeredPhotoId = photoLayer ? photoLayer.id : null;
    layeredOrderIds.forEach(id => {
      const l = byId.get(id);
      if (l && l.role === 'text') layeredTextIds[l.textKey || 'name'] = id;
    });

    const art = order.map(id => byId.get(id)).filter(l => l && l.role === 'art' && l.asset);
    let left = art.length;
    let failed = 0;

    function afterLayers() {
      if (loadSeq !== frameLoadSeq) return;
      frameReady = failed === 0;
      /* الصور بتضاف بترتيب layerOrder مش بترتيب ما وصلت: الصورة اللي بتوصل
         متأخرة ماينفعش تقعد فوق الصورة اللي قبلها. */
      layeredOrderIds.forEach(id => {
        const img = layeredArt.get(id);
        if (img && !canvas.contains(img)) canvas.add(img);
      });
      if (el.canvasEmpty) el.canvasEmpty.style.display = 'none';
      if (el.canvasContainer) el.canvasContainer.style.display = '';
      if (el.canvasControls) el.canvasControls.style.display = '';
      loadLayeredStickers(frameConfig, loadSeq, () => {
        createTexts(frameConfig);
        buildForm(frameConfig);
        renderLayersPanel();
        if (userImage) repositionImage();
        syncPhotoNudge();
        if (failed) App.showToast('في طبقة من الإطار ما حملتش. جرّب اختيار الإطار مرة تانية.', 'error', 6000);
        restack();
        fitCanvas();
        canvas.renderAll();
      });
    }

    if (!art.length) { afterLayers(); return; }
    art.forEach(l => {
      loadCanvasImage(Api.imageUrl(l.asset), (img, err) => {
        if (loadSeq !== frameLoadSeq) {
          if (img) img.dispose();
          left -= 1;
          if (left === 0) afterLayers();
          return;
        }
        if (!err && img && img.width) {
          img.set({
            left: l.x, top: l.y,
            scaleX: l.w / img.width, scaleY: l.h / img.height,
            selectable: false, evented: false, hasControls: false, hasBorders: false,
            visible: !isLayerHidden(l.id)
          });
          img._layerId = l.id;
          layeredArt.set(l.id, img);
          frameLayerObjects.push(img);
        } else failed += 1;
        left -= 1;
        if (left === 0) afterLayers();
      });
    });
  }

  function loadFrame(frame) {
    const loadSeq = ++frameLoadSeq;
    frameReady = false;
    frame = normalizeFrame(frame);
    if (layeredFrame(frame)) { loadLayeredFrame(frame, loadSeq); return; }
    const tooBig = canvasTooLarge(frame.canvasWidth, frame.canvasHeight);
    if (tooBig) {
      App.showToast('حجم الإطار ' + tooBig.w + '×' + tooBig.h + ' (' + tooBig.mp + ' ميجابكسل) أكبر من الحد ' +
        'اللي سفاري على iOS بيقدر يرسمه (16.7 ميجابكسل). أبعاد الإطار محتاجة تكون أصغر.', 'error', 9000);
      return;
    }
    (frameLayerObjects || []).forEach(object => canvas.remove(object));
    frameLayerObjects = [];
    resetLayered();
    const src = frame.image;
    loadCanvasImage(src, (img, isError) => {
      if (loadSeq !== frameLoadSeq) {
        if (img) img.dispose();
        return;
      }
      if (isError || !img || !img.width) {
        if (el.photoNudge) el.photoNudge.hidden = true;
        App.showToast('تعذّر تحميل صورة الإطار', 'error', 5000);
        return;
      }
      if (frameImage) canvas.remove(frameImage);
      frameImage = img;
      frameReady = true;

      if (!frameConfig.canvasWidth) frameConfig.canvasWidth = img.width;
      if (!frameConfig.canvasHeight) frameConfig.canvasHeight = img.height;

      const fw = frameConfig.canvasWidth;
      const fh = frameConfig.canvasHeight;

      img.set({
        left: 0, top: 0,
        scaleX: fw / img.width,
        scaleY: fh / img.height,
        selectable: false,
        evented: false,
        hasControls: false,
        hasBorders: false
      });

      img._layerId='frame';
      canvas.add(img);
      // clear old stickers
      Object.values(stickerObjects).forEach(o=> canvas.remove(o)); stickerObjects={};
      // load stickers if any
      if(frameConfig.stickers && frameConfig.stickers.length){
        frameConfig.stickers.forEach(st=>{
          fabric.Image.fromURL(st.image, (sim, sErr)=>{
            if (sErr || !sim || !sim.width) return;
            sim.set({ left: st.x, top: st.y, scaleX: st.w / sim.width, scaleY: st.h / sim.height, opacity: Number.isFinite(+st.opacity) ? +st.opacity : 1, globalCompositeOperation: st.blendMode || 'source-over', selectable: !isLayerLocked(st.id), evented: !isLayerLocked(st.id), visible: !isLayerHidden(st.id), hasControls: !isLayerLocked(st.id), hasBorders: true, borderColor:'#5E3BFF', cornerColor:'#FF8A00', cornerSize: 15, touchCornerSize: 30, padding: 6, borderScaleFactor: 2, transparentCorners: false, uniformScaling: true, uniScaleKey: 'shiftKey', centeredKey: 'altKey', _layerId: st.id });
            stickerObjects[st.id]=sim; canvas.add(sim); restack(); canvas.renderAll(); renderLayersPanel();
          }, { crossOrigin: 'anonymous' });
        });
      }
      restack();

      if (el.canvasEmpty) el.canvasEmpty.style.display = 'none';
      if (el.canvasContainer) el.canvasContainer.style.display = '';
      if (el.canvasControls) el.canvasControls.style.display = '';

      canvas.renderAll();
      fitCanvas();
      createTexts(frameConfig);
      buildForm(frameConfig);
      renderLayersPanel();

      if (userImage) repositionImage();
      syncPhotoNudge();
    });
  }

  /* صورة المستخدم بتتقص على فتحة الصورة. الفتحة ثابتة في مكانها على الكانفس
     والصورة بتتحرك جواها، فالقص مربوط بإحداثيات الكانفس (absolutePositioned).
     من غير القص، الزيادة اللي بتحصل من ملء الفتحة (cover) بتطلع برّة الفتحة
     وتغطّي البرواز. */
  function applyPhotoClip() {
    if (!userImage) return;
    const pa = frameConfig && frameConfig.photoArea;
    if (!pa || !(pa.width > 0) || !(pa.height > 0)) { userImage.clipPath = null; return; }
    userImage.clipPath = new fabric.Rect({
      left: pa.x, top: pa.y, width: pa.width, height: pa.height,
      originX: 'left', originY: 'top', absolutePositioned: true
    });
  }

  function repositionImage() {
    if (!userImage || !frameConfig) return;
    const pa = frameConfig.photoArea;
    const nat = userImage._element;
    const scX = pa.width / nat.naturalWidth;
    const scY = pa.height / nat.naturalHeight;
    const sc = Math.max(scX, scY);
    userImage.set({
      left: pa.x + pa.width / 2,
      top: pa.y + pa.height / 2,
      originX: 'center', originY: 'center',
      scaleX: sc, scaleY: sc
    });
    clampImagePosition();
    applyPhotoClip();
    restack();
    canvas.renderAll();
  }

  function clampImagePosition() {
    if (!userImage || !frameConfig || !frameConfig.photoArea) return;
    const pa = frameConfig.photoArea;
    const width = userImage.getScaledWidth();
    const height = userImage.getScaledHeight();
    const clampAxis = (position, start, size, objectSize) => {
      if (objectSize <= size) return start + size / 2;
      return Math.max(start + size - objectSize / 2, Math.min(start + objectSize / 2, position));
    };
    userImage.set({
      left: clampAxis(userImage.left, pa.x, pa.width, width),
      top: clampAxis(userImage.top, pa.y, pa.height, height)
    });
    userImage.setCoords();
  }

  function syncPhotoNudge() {
    if (!el.photoNudge) return;
    const active = !!(userImage && frameReady && frameConfig && frameConfig.photoArea);
    el.photoNudge.hidden = !active;
    if (!active) return;
    const pa = frameConfig.photoArea;
    [
      { key: 'x', center: pa.x + pa.width / 2, travel: Math.max(0, (userImage.getScaledWidth() - pa.width) / 2), pos: userImage.left },
      { key: 'y', center: pa.y + pa.height / 2, travel: Math.max(0, (userImage.getScaledHeight() - pa.height) / 2), pos: userImage.top }
    ].forEach(axis => {
      const input = el.photoNudge.querySelector('[data-photo-axis="' + axis.key + '"]');
      if (!input) return;
      input.disabled = axis.travel < 0.5;
      input.value = axis.travel < 0.5 ? '50' : String(Math.max(0, Math.min(100, Math.round(50 + ((axis.pos - axis.center) / axis.travel) * 50))));
    });
  }

  function isLayerHidden(id) {
    return !!(frameConfig && Array.isArray(frameConfig.layerHidden) && frameConfig.layerHidden.includes(id));
  }
  function isLayerLocked(id) {
    return !!(frameConfig && Array.isArray(frameConfig.layerLocked) && frameConfig.layerLocked.includes(id));
  }

  function getLayerOrder(){
    if(frameConfig && Array.isArray(frameConfig.layerOrder) && frameConfig.layerOrder.length) {
      const rest = frameConfig.layerOrder.filter(id => id !== 'photo' && id !== 'frame');
      return ['photo', 'frame', ...rest];
    }
    const keys = Object.keys(frameConfig?.text||{});
    return ['photo','frame', ...keys, ...Object.keys(frameConfig?.stickers||[]).map((_,i)=> frameConfig.stickers[i].id)];
  }
  /* الكائن اللي بيمثل طبقة معيّنة في إطار بطبقات: صورة طبقة رسم، أو صورة
     المستخدم في طبقة فتحة الصورة، أو كائن النص في طبقة نص. */
  function layeredObjectFor(id) {
    const art = layeredArt.get(id);
    if (art) return art;
    if (id === layeredPhotoId) return userImage;
    const key = Object.keys(layeredTextIds).find(k => layeredTextIds[k] === id);
    return key ? (textObjects[key] || null) : null;
  }

  function restack() {
    const stack = [];
    if (layeredOrderIds.length) {
      /* إطار بطبقات: الترتيب المحفوظ هو الحكم، والصورة بتقعد بين طبقات
         الإطار اللي فوقها واللي تحتها زي ما التصميم بيقول. */
      layeredOrderIds.forEach(id => {
        const obj = layeredObjectFor(id);
        if (obj) stack.push(obj);
      });
      Object.entries(textObjects).forEach(([k, o]) => { if (o && !layeredTextIds[k]) stack.push(o); });
      Object.values(stickerObjects).forEach(o => { if (o) stack.push(o); });
    } else {
      const order = getLayerOrder();
      const map = { photo: userImage, frame: frameImage };
      Object.entries(textObjects).forEach(([k,v])=> map[k]=v);
      Object.entries(stickerObjects).forEach(([k,v])=> map[k]=v);
      order.forEach(id=>{ const obj = map[id]; if(obj) stack.push(obj); });
      Object.values(map).forEach(obj=>{ if(obj && !order.includes(obj._layerId)) stack.push(obj); });
    }
    /* من تحت لفوق: كل واحد بيتقدّم للأمام بالترتيب */
    stack.forEach(obj => { if (canvas.contains(obj)) canvas.bringToFront(obj); });
  }

  /* ===== FIELD HELPERS ===== */
  function orderedKeys(frame) {
    const keys = Object.keys(frame.text || {});
    return keys.sort((a, b) => {
      const ia = KEY_ORDER.indexOf(a), ib = KEY_ORDER.indexOf(b);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });
  }

  // Ensure a fieldState entry exists, seeded from config.
  function ensureState(key, cfg) {
    if (!fieldState[key]) {
      const fixed = typeof cfg.value === 'string';
      let initialText = fixed ? cfg.value : '';
      if (!fixed && Array.isArray(cfg.options) && cfg.options.length) initialText = cfg.options[0];
      fieldState[key] = {
        text: initialText,
        fontSize: cfg.fontSize || 42,
        color: cfg.color || '#FFFFFF',
        fontFamily: cfg.fontFamily || 'Cairo'
      };
    }
    return fieldState[key];
  }

  /* ===== TEXT OBJECTS ===== */
  function createTexts(frame) {
    Object.keys(textObjects).forEach(k => {
      if (textObjects[k]) { canvas.remove(textObjects[k]); textObjects[k] = null; }
    });
    textObjects = {};
    if (!frame || !frame.text) { canvas.renderAll(); return; }

    orderedKeys(frame).forEach(key => {
      const cfg = frame.text[key];
      const st = ensureState(key, cfg);
      const fixed = typeof cfg.value === 'string';

      const t = new fabric.Text(st.text, {
        id: key,
        left: cfg.x,
        top: cfg.y,
        fontSize: st.fontSize,
        fontFamily: st.fontFamily || 'Cairo',
        fontWeight: cfg.fontWeight || 'normal',
        fill: st.color,
        textAlign: cfg.align || 'center',
        originX: 'center', originY: 'center',
        selectable: !isLayerLocked(key) && !lockFor(frame, key).position,
        evented: !isLayerLocked(key) && !lockFor(frame, key).position,
        lockMovementX: lockFor(frame, key).position,
        lockMovementY: lockFor(frame, key).position,
        visible: !isLayerHidden(key),
        hasControls: !isLayerLocked(key) && !lockFor(frame, key).position,
        hasBorders: true,
        borderColor: '#FBAE42',
        cornerColor: '#014976',
        cornerSize: 10,
        transparentCorners: false,
        lockRotation: true
      });

      textObjects[key] = t;
      t._layerId = key;
      canvas.add(t);
    });
    canvas.renderAll();
    /* الخط لازم يكون محمّل قبل الرسم. لو الإطار محفوظ بخط ويب، الكانفس بيرسم
       بخط النظام لحد ما الخط يوصل، فبنستنى الخط ونعيد الحساب والرسم. */
    if (document.fonts && document.fonts.load) {
      const jobs = [];
      Object.values(textObjects).forEach(t => {
        if (!t) return;
        const spec = (t.fontWeight === 'bold' ? '700' : '400') + ' ' + Math.round(t.fontSize || 42) + 'px "' + t.fontFamily + '"';
        jobs.push(document.fonts.load(spec).catch(() => {}));
      });
      if (jobs.length) Promise.all(jobs).then(() => {
        Object.values(textObjects).forEach(t => { if (t && t.initDimensions) t.initDimensions(); });
        canvas.renderAll();
      });
    }
  }

  function updateText(key, val) {
    if (textObjects[key]) { textObjects[key].set('text', val || ''); canvas.renderAll(); }
  }

  /* ===== DYNAMIC FORM ===== */
  /* weight: الوزن اللي بيتختار مع الخط. DG Bebo ليه ملفين (Bold و Thin) بنفس
     اسم العائلة، فالوزن هو اللي بيفرّق بينهم. */
  const FONT_FAMILIES = [
    { value: 'Cairo', label: 'القاهرة' },
    { value: 'Tajawal', label: 'تجوال' },
    { value: 'Almarai', label: 'المراعي' },
    { value: 'Amiri', label: 'أميري (نسخ)' },
    { value: 'Reem Kufi', label: 'ريم كوفي' },
    { value: 'Poppins', label: 'Poppins' },
    { value: 'DG Bebo', label: 'DG Bebo Bold (بيبو عريض)', weight: 'bold' },
    { value: 'DG Bebo', label: 'DG Bebo Thin (بيبو رفيع)', weight: 'normal' }
  ];

  /* الخط بيتحمّل وقت ما يختاره المستخدم بس، وقبل الرسم على الكانفس */
  /* سياسة الخط بتيجي من الإطار: مقفول (خط واحد بس) / مجموعة / الكل.
     الاختيار بيتقفل والقايمة بتتقص، فالإطار اللي مصمم بخط معيّن ما يتغيّرش. */
  function fontChoicesFor(frame, cfg) {
    const policy = (frame && frame.fontPolicy) || 'all';
    const own = (cfg && cfg.fontFamily) || '';
    if (policy === 'locked') {
      const only = own || 'Cairo';
      return FONT_FAMILIES.filter(f => f.value === only).concat(
        FONT_FAMILIES.some(f => f.value === only) ? [] : [{ value: only, label: only }]
      );
    }
    if (policy === 'set') {
      const allowed = Array.isArray(frame && frame.fonts) ? frame.fonts : [];
      if (!allowed.length) return FONT_FAMILIES.slice();
      return FONT_FAMILIES.filter(f => allowed.includes(f.value))
        .concat(allowed.filter(a => !FONT_FAMILIES.some(f => f.value === a)).map(a => ({ value: a, label: a })));
    }
    return FONT_FAMILIES.slice();
  }

  /* خطوط رفعها صاحب الموقع: بتتقرأ من /api/fonts وبتتضاف لقايمة الخطوط زي
     المدمجة بالظبط، عشان الإطار اللي متسجل بخط مرفوع يفتح بيه لأي حد. */
  async function loadUploadedFonts() {
    /* Api معرّفة بـ const في سكربت عادي، فمش على window — بنسأل عنها بالاسم */
    if (typeof Api === 'undefined' || !Api.listFonts) return;
    try {
      const list = await Api.listFonts();
      list.forEach(f => {
        if (!f || !f.family) return;
        if (FONT_FAMILIES.some(x => x.value === f.family)) return;
        FONT_FAMILIES.push({ value: f.family, label: f.name || f.family, uploaded: true });
      });
    } catch (e) { /* المدمجة شغالة زي ما هي */ }
  }

  async function ensureFont(family, weight, size) {
    if (!family || !document.fonts || !document.fonts.load) return;
    const w = weight === 'bold' ? '700' : '400';
    try { await document.fonts.load(w + ' ' + (size || 42) + 'px "' + family + '"'); }
    catch (e) { /* الخط مش موجود: بنكمل بخط النظام */ }
  }

  const RECENT_KEY = 'frameo.recentColors';
  function recentColors() {
    try {
      const raw = localStorage.getItem(RECENT_KEY);
      const list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list.slice(0, 8) : [];
    } catch (e) { return []; }
  }
  function rememberColor(hex) {
    const value = String(hex || '').toUpperCase();
    if (!/^#[0-9A-F]{6}$/.test(value)) return;
    const list = [value, ...recentColors().filter(c => c !== value)].slice(0, 8);
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(list)); } catch (e) {}
  }

  function lockFor(frame, key) {
    const locks = (frame && frame.locks) || {};
    const l = locks[key] || {};
    return { size: !!l.size, font: !!l.font, color: !!l.color, position: !!l.position };
  }

  /* سياسة اللون: الإطار بيحدد إيه المتاح للزائر — لون واحد، مجموعة محددة، أو كل
     الألوان. الإعداد الجديد colorPolicy هو الحكم، ولو مش موجود (إطار قديم) بنقرأ
     قفل اللون القديم عشان الإطارات المحفوظة قبل كده تفضل زي ما هي. */
  function colorPolicyFor(frame, key) {
    const locked = lockFor(frame, key).color;
    const p = frame && frame.colorPolicy;
    if (locked) return 'fixed';
    return (p === 'fixed' || p === 'set' || p === 'all') ? p : 'all';
  }

  function textSizePolicyFor(frame, key) {
    const locked = lockFor(frame, key).size;
    const p = frame && frame.textSizePolicy;
    if (locked) return 'locked';
    return (p === 'locked' || p === 'open') ? p : 'open';
  }

  /* مدى الحجم المسموح للزائر: نسبة من الحجم اللي المصمم حدده، ومحدود بارتفاع
     الكانفس عشان التكبير ما يكسّرش تخطيط الإطار. */
  function sizeRangeFor(frame, base) {
    const b = Number(base) > 0 ? Number(base) : 42;
    const h = Number(frame && frame.canvasHeight) || 1080;
    const lo = Math.max(8, Math.round(b * 0.4));
    const hi = Math.min(Math.round(b * 2.2), Math.round(h * 0.2));
    return { min: lo, max: Math.max(lo + 1, hi) };
  }

  function applyText(key, props) {
    const t = textObjects[key];
    if (t) { t.set(props); canvas.renderAll(); }
  }

  function buildForm(frame) {
    if (!el.textForm) return;
    el.textForm.innerHTML = '';
    if (!frame || !frame.text) return;

    orderedKeys(frame).forEach(key => {
      const cfg = frame.text[key];
      const st = ensureState(key, cfg);
      const fixed = typeof cfg.value === 'string';
      const label = cfg.label || key;
      const lock = lockFor(frame, key);
      const inputId = 'txt-' + key;

      /* --- النص --- */
      const group = document.createElement('div');
      group.className = 'form-group';
      if (fixed) {
        const lab = document.createElement('label');
        lab.className = 'form-label';
        lab.textContent = label;
        const box = document.createElement('div');
        box.className = 'form-static';
        box.textContent = cfg.value;
        group.appendChild(lab); group.appendChild(box);
      } else {
        const lab = document.createElement('label');
        lab.className = 'form-label';
        lab.setAttribute('for', inputId);
        lab.textContent = label;
        group.appendChild(lab);
        if (Array.isArray(cfg.options) && cfg.options.length) {
          const sel = document.createElement('select');
          sel.className = 'form-input'; sel.id = inputId;
          cfg.options.forEach(opt => {
            const o = document.createElement('option');
            o.value = opt; o.textContent = opt;
            if (opt === st.text) o.selected = true;
            sel.appendChild(o);
          });
          sel.addEventListener('change', () => { st.text = sel.value; updateText(key, sel.value); });
          group.appendChild(sel);
        } else {
          const inp = document.createElement('input');
          inp.className = 'form-input';
          inp.type = 'text'; inp.id = inputId;
          inp.placeholder = cfg.placeholder || ('أدخل ' + label);
          inp.maxLength = cfg.maxLength || 40;
          inp.value = st.text;
          inp.addEventListener('input', () => { st.text = inp.value; updateText(key, inp.value); });
          group.appendChild(inp);
        }
      }
      el.textForm.appendChild(group);

      /* --- الحجم --- */
      const sizeGroup = document.createElement('div');
      sizeGroup.className = 'form-group';
      const sizeLab = document.createElement('label');
      sizeLab.className = 'form-label';
      sizeLab.setAttribute('for', inputId + '-size');
      const sizePolicy = textSizePolicyFor(frame, key);
      const sizeLocked = sizePolicy === 'locked';
      const limits = sizeRangeFor(frame, cfg.fontSize || st.fontSize);
      sizeLab.textContent = 'حجم خط ' + label + (sizeLocked ? ' (مقفول)' : '');
      sizeGroup.appendChild(sizeLab);
      if (sizeLocked) {
        /* الحجم مقفول: بنوريه كرقم ثابت، من غير سلايدر يشدّ الزائر على الفاضي */
        const fixed = document.createElement('div');
        fixed.className = 'form-static';
        fixed.textContent = st.fontSize + ' px — الحجم مقفول في الإطار';
        sizeGroup.appendChild(fixed);
      } else {
        const sizeRow = document.createElement('div');
        sizeRow.className = 'range-row';
        const range = document.createElement('input');
        range.type = 'range'; range.className = 'form-range';
        range.id = inputId + '-size';
        range.min = limits.min; range.max = limits.max; range.value = st.fontSize;
        const num = document.createElement('input');
        num.type = 'number'; num.className = 'form-number';
        num.min = limits.min; num.max = limits.max; num.value = st.fontSize;
        num.setAttribute('aria-label', 'حجم خط ' + label + ' بالبكسل');
        const setSize = v => {
          const n = Math.max(limits.min, Math.min(limits.max, Math.round(v || 0)));
          st.fontSize = n; range.value = n; num.value = n;
          applyText(key, { fontSize: n });
        };
        range.addEventListener('input', () => setSize(+range.value));
        num.addEventListener('change', () => setSize(+num.value));
        sizeRow.appendChild(range); sizeRow.appendChild(num);
        sizeGroup.appendChild(sizeRow);
        const hint = document.createElement('small');
        hint.className = 'form-hint';
        hint.textContent = 'من ' + limits.min + ' إلى ' + limits.max + ' px';
        sizeGroup.appendChild(hint);
      }
      el.textForm.appendChild(sizeGroup);

      /* --- الخط --- */
      const fontGroup = document.createElement('div');
      fontGroup.className = 'form-group';
      const fontLab = document.createElement('label');
      fontLab.className = 'form-label';
      fontLab.setAttribute('for', inputId + '-font');
      fontLab.textContent = 'خط ' + label + (lock.font || (frame && frame.fontPolicy) === 'locked' ? ' (مقفول)' : '');
      const fontSel = document.createElement('select');
      fontSel.className = 'form-input'; fontSel.id = inputId + '-font';
      const fontPolicy = (frame && frame.fontPolicy) || 'all';
      /* مقفول = المستخدم ما يقدرش يفتح القايمة أصلاً */
      fontSel.disabled = lock.font || fontPolicy === 'locked';
      const choices = fontChoicesFor(frame, cfg);
      choices.forEach((f, i) => {
        const o = document.createElement('option');
        o.value = String(i); o.textContent = f.label;
        o.style.fontFamily = f.value;
        if (f.weight) o.style.fontWeight = f.weight;
        if (f.value === st.fontFamily && (!f.weight || f.weight === (st.fontWeight || cfg.fontWeight || 'bold'))) o.selected = true;
        fontSel.appendChild(o);
      });
      if (fontPolicy === 'locked') {
        const note = document.createElement('small');
        note.className = 'form-hint';
        note.textContent = 'الخط مقفول في الإطار';
        fontGroup.appendChild(note);
      }
      fontSel.addEventListener('change', async () => {
        const pick = choices[+fontSel.value] || choices[0];
        st.fontFamily = pick.value;
        const props = { fontFamily: pick.value };
        if (pick.weight) { st.fontWeight = pick.weight; props.fontWeight = pick.weight; }
        await ensureFont(pick.value, st.fontWeight || cfg.fontWeight, st.fontSize);
        applyText(key, props);
      });
      fontGroup.appendChild(fontLab); fontGroup.appendChild(fontSel);
      el.textForm.appendChild(fontGroup);

      /* --- اللون: بالِت + عجلة + هيكس + ألوان أخيرة --- */
      const colorGroup = document.createElement('div');
      colorGroup.className = 'form-group';
      const colorLab = document.createElement('label');
      colorLab.className = 'form-label';
      const policy = colorPolicyFor(frame, key);
      const colorLocked = lock.color || policy === 'fixed';
      colorLab.textContent = 'لون ' + label + (colorLocked ? ' (مقفول)' : '');

      const palette = document.createElement('div');
      palette.className = 'color-row';
      palette.setAttribute('role', 'group');
      palette.setAttribute('aria-label', 'لون ' + label);

      const wheel = document.createElement('input');
      wheel.type = 'color'; wheel.className = 'color-wheel';
      wheel.value = /^#[0-9A-Fa-f]{6}$/.test(st.color) ? st.color : '#FFFFFF';
      wheel.disabled = colorLocked;
      wheel.setAttribute('aria-label', 'عجلة ألوان ' + label);

      const hexInput = document.createElement('input');
      hexInput.type = 'text'; hexInput.className = 'form-input form-input--hex';
      hexInput.dir = 'ltr'; hexInput.maxLength = 7; hexInput.value = String(st.color).toUpperCase();
      hexInput.disabled = colorLocked;
      hexInput.setAttribute('aria-label', 'كود اللون ' + label);

      const recents = document.createElement('div');
      recents.className = 'color-row color-row--recent';

      function renderRecents() {
        recents.innerHTML = '';
        const list = recentColors();
        if (!list.length) return;
        list.forEach(c => {
          const b = document.createElement('button');
          b.type = 'button'; b.className = 'color-dot color-dot--sm';
          b.style.background = c; b.title = c;
          b.setAttribute('aria-label', 'لون استخدمته قبل كده: ' + c);
          b.disabled = colorLocked;
          b.addEventListener('click', () => paint(c));
          recents.appendChild(b);
        });
      }

      const paint = hex => {
        st.color = hex;
        applyText(key, { fill: hex });
        palette.querySelectorAll('.color-dot').forEach(d => {
          const on = String(d.dataset.color).toUpperCase() === String(hex).toUpperCase();
          d.classList.toggle('active', on);
          d.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        hexInput.value = hex.toUpperCase();
        wheel.value = hex;
        rememberColor(hex);
        renderRecents();
      };

      /* الألوان المتاحة للزائر حسب سياسة الإطار: لون واحد = لون الحقل نفسه،
         مجموعة = ألوان الإطار، كل الألوان = نفس القايمة كنقطة بداية + العجلة. */
      const paletteColors = policy === 'fixed'
        ? [st.color]
        : ((frame.textColors && frame.textColors.length) ? frame.textColors : [st.color]);
      paletteColors.forEach(color => {
        const dot = document.createElement('button');
        dot.type = 'button';
        dot.className = 'color-dot' + (String(color).toUpperCase() === String(st.color).toUpperCase() ? ' active' : '');
        dot.dataset.color = color;
        dot.style.background = color;
        if (String(color).toUpperCase() === '#FFFFFF') dot.style.border = '2px solid #ccc';
        dot.setAttribute('aria-label', 'لون ' + label + ': ' + color);
        dot.setAttribute('aria-pressed', String(color).toUpperCase() === String(st.color).toUpperCase() ? 'true' : 'false');
        dot.disabled = colorLocked;
        dot.addEventListener('click', () => paint(color));
        palette.appendChild(dot);
      });

      const pickRow = document.createElement('div');
      pickRow.className = 'color-pick';
      wheel.addEventListener('input', () => paint(wheel.value.toUpperCase()));
      hexInput.addEventListener('change', () => {
        let v = hexInput.value.trim();
        if (!v.startsWith('#')) v = '#' + v;
        if (!/^#[0-9A-Fa-f]{6}$/.test(v)) {
          App.showToast('كود اللون لازم يكون زي #E4693B', 'error', 4000);
          hexInput.value = st.color.toUpperCase();
          return;
        }
        paint(v.toUpperCase());
      });
      pickRow.appendChild(wheel); pickRow.appendChild(hexInput);
      renderRecents();

      colorGroup.appendChild(colorLab);
      colorGroup.appendChild(palette);
      /* العجلة والكود والألوان الأخيرة بتظهر بس لما الإطار يسمح بكل الألوان.
         مع لون واحد أو مجموعة محددة، الزائر بيشوف اللي مسموح له بس. */
      if (!colorLocked && policy === 'all') {
        colorGroup.appendChild(pickRow);
        colorGroup.appendChild(recents);
      } else if (colorLocked) {
        const note = document.createElement('small');
        note.className = 'form-hint';
        note.textContent = 'اللون مقفول في الإطار';
        colorGroup.appendChild(note);
      } else {
        const note = document.createElement('small');
        note.className = 'form-hint';
        note.textContent = 'الألوان دي بس متاحة في الإطار';
        colorGroup.appendChild(note);
      }
      el.textForm.appendChild(colorGroup);

      const div = document.createElement('div');
      div.className = 'form-divider';
      el.textForm.appendChild(div);
    });
  }

  /* ===== ZOOM ===== */
  function initZoom() {
    el.zoomSlider.min = '100';
    el.zoomSlider.addEventListener('input', () => zoomTo(+el.zoomSlider.value));
    el.zoomIn.addEventListener('click', () => zoomTo(Math.min(+el.zoomSlider.value + 10, 300)));
    el.zoomOut.addEventListener('click', () => zoomTo(Math.max(+el.zoomSlider.value - 10, 100)));
    el.resetImage.addEventListener('click', resetImagePos);
    document.querySelectorAll('[data-photo-axis]').forEach(input => {
      input.addEventListener('input', () => {
        if (!userImage || !frameConfig) return;
        const pa = frameConfig.photoArea;
        const horizontal = input.dataset.photoAxis === 'x';
        const center = horizontal ? pa.x + pa.width / 2 : pa.y + pa.height / 2;
        const imageSize = horizontal ? userImage.getScaledWidth() : userImage.getScaledHeight();
        const areaSize = horizontal ? pa.width : pa.height;
        const travel = Math.max(0, (imageSize - areaSize) / 2);
        const position = center + ((+input.value - 50) / 50) * travel;
        userImage.set(horizontal ? { left: position } : { top: position });
        clampImagePosition();
        canvas.requestRenderAll();
        syncPhotoNudge();
      });
    });
  }

  function zoomTo(pct) {
    updateZoom(pct);
    if (!userImage || !frameConfig) return;
    const pa = frameConfig.photoArea;
    const nat = userImage._element;
    const base = Math.max(pa.width / nat.naturalWidth, pa.height / nat.naturalHeight);
    pct = Math.max(100, Math.min(300, pct));
    userImage.set({ scaleX: base * (pct / 100), scaleY: base * (pct / 100) });
    clampImagePosition();
    canvas.renderAll();
    syncPhotoNudge();
  }

  function updateZoom(v) { el.zoomSlider.value = v; el.zoomValue.textContent = v + '%'; }

  function resetImagePos() {
    repositionImage();
    updateZoom(100);
    App.showToast('تم إعادة ضبط الصورة', 'info');
  }

  /* ===== NAV ===== */
  function initNav() {
    el.btnNext.addEventListener('click', () => goToStep(currentStep + 1));
    el.btnPrev.addEventListener('click', () => goToStep(currentStep - 1));
    el.mobileNext.addEventListener('click', () => goToStep(currentStep + 1));
    el.mobilePrev.addEventListener('click', () => goToStep(currentStep - 1));
    document.querySelectorAll('.step-pill').forEach(b => {
      b.addEventListener('click', () => {
        const s = +b.dataset.step;
        if (s <= currentStep || b.classList.contains('done')) goToStep(s);
      });
    });
  }

  /* ===== LAYERS PANEL ===== */
  function renderLayersPanel(){
    if(!frameConfig) return;
    let panel = document.getElementById('layersPanel');
    if(!panel){
      const area = document.getElementById('canvasArea');
      panel = document.createElement('div');
      panel.id='layersPanel'; panel.className='fc-layers';
      panel.innerHTML='<div class="fc-layers__head"><span>🎚️ الطبقات</span><button type="button" id="layersToggle" class="fc-layers__toggle" aria-label="طي لوحة الطبقات">—</button></div><div id="layersListEd" class="fc-layers__list"></div><small class="fc-layers__hint">الأعلى = في المقدمة · 🚫 مخفية · 🔒 مقفولة · ترتيب الطبقات بيتعدّل من لوحة التحكم</small>';
      area.style.position='relative';
      area.appendChild(panel);
      if (window.innerWidth <= 900) panel.classList.add('is-collapsed');
      const toggle = panel.querySelector('#layersToggle');
      toggle.setAttribute('aria-expanded', String(!panel.classList.contains('is-collapsed')));
      toggle.addEventListener('click',()=>{
        panel.classList.toggle('is-collapsed');
        toggle.setAttribute('aria-expanded', String(!panel.classList.contains('is-collapsed')));
      });
    }
    const list=panel.querySelector('#layersListEd');
    const order=getLayerOrder();
    list.innerHTML='';
    // show from top to bottom for intuitive editing
    [...order].reverse().forEach(id=>{
      let label=id, icon='T';
      const lay=(frameConfig.layers||[]).find(l=>l && l.id===id);
      if(lay){
        /* اسم الطبقة زي ما هو في ملف التصميم بدل layer-1..layer-5 */
        label=lay.name || id;
        icon=lay.role==='photo' ? '🧑' : (lay.role==='text' ? 'T' : '🎨');
      }
      else if(id==='photo'){ label='الصورة'; icon='🧑'; }
      else if(id==='frame'){ label='الإطار'; icon='🖼️'; }
      else if((frameConfig.stickers||[]).some(x=>x.id===id)){ const s=frameConfig.stickers.find(x=>x.id===id); label=s? s.name : id; icon='⭐'; }
      else if(frameConfig.text && frameConfig.text[id] && frameConfig.text[id].label){ label=frameConfig.text[id].label; }
      const hidden=isLayerHidden(id), locked=isLayerLocked(id);
      const row=document.createElement('div');
      row.className='fc-layer'+(hidden?' is-hidden':'')+(locked?' is-locked':'')+(id==='frame'?' is-fixed':'');
      /* الطبقات هنا للعرض بس: الترتيب بيتغيّر من لوحة التحكم، مش من المحرر */
      row.dataset.id=id;
      row.innerHTML=`<span class="fc-layer__icon">${icon}</span><span class="fc-layer__name">${label}</span><span class="fc-layer__tags">${hidden?'<i title="مخفية">🚫</i>':''}${locked?'<i title="مقفولة">🔒</i>':''}</span>`;
      list.appendChild(row);
    });
  }

  function getCanvas() { return canvas; }
  function getFrameConfig() { return frameConfig; }


  /* ---------- رابط مشاركة ---------- */
  async function loadShare(token) {
    try {
      const res = await fetch('/api/share/' + encodeURIComponent(token), { credentials: 'same-origin' });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.frame) return data;
      return { error: data.error || ('http_' + res.status), needs_account: !!data.needs_account };
    } catch (e) {
      return { error: 'network' };
    }
  }

  const SHARE_ERRORS = {
    link_not_found: 'الرابط غير صحيح.',
    link_revoked: 'الرابط ده اتلغى.',
    link_expired: 'الرابط ده انتهت مدته.',
    link_exhausted: 'الرابط ده استنفد عدد مرات الفتح المسموح.',
    account_required: 'الرابط ده محتاج تسجيل دخول الأول.',
    not_granted: 'الرابط ده مخصص لناس معينة، وحسابك مش منهم.',
    frame_not_approved: 'الإطار ده لسه ما اتعتمدش للنشر.'
  };

  function applyShareMode(share) {
    const ok = share && share.frame;
    if (!ok) {
      const msg = SHARE_ERRORS[(share && share.error) || ''] || 'تعذّر فتح الرابط.';
      App.showToast(msg, 'error', 8000);
      const grid = document.getElementById('framesGrid');
      if (grid) grid.innerHTML = '<p class="frames-empty">' + msg + '</p>';
      return;
    }
    if (window.FrameoBuddy) FrameoBuddy.welcome(true, share.frame.name);
    /* الإطار واحد، فمفيش داعي لشبكة اختيار */
    const picker = document.getElementById('framesGrid');
    if (picker && picker.closest('.panel, .editor-panel, section')) {
      const wrap = picker.closest('.panel, .editor-panel, section');
      if (wrap && wrap.id !== 'stepFrame') wrap.hidden = false;
    }
    if (share.allow_download === false) {
      ['btnExportPNG', 'btnExportJPG'].forEach(id => {
        const b = document.getElementById(id);
        if (b) { b.disabled = true; b.textContent = 'التحميل مش مسموح في الرابط ده'; }
      });
    }
    if (share.max_uses != null) {
      App.showToast('الرابط ده متاح ' + share.max_uses + ' مرة، واتفتح ' + share.uses + '.', 'info', 5000);
    }
  }

  function getParam(name){ try{ return new URLSearchParams(location.search).get(name); }catch{ return null; } }
  async function init() {
    cache(); initCanvas(); initUpload();
    initZoom(); initNav();
    /* الخطوط المرفوعة عامة، فالزائر كمان بيشوف خط الإطار في القايمة */
    const fontsReady = loadUploadedFonts();
    let share = null;
    if (window.__SHARE_TOKEN) {
      share = await loadShare(window.__SHARE_TOKEN);
      if (share && share.frame) FramesManager.useSharedFrame(share.frame);
      else FramesManager.useSharedFrame(null);
    } else {
      await Promise.all([fontsReady, FramesManager.loadFrames()]);
    }
    await fontsReady;
    initFrameSelector();
    if (window.__SHARE_TOKEN) applyShareMode(share);

    const params = new URLSearchParams(location.search);
    const requestedId = params.get('frame');
    const visible = FramesManager.getVisibleFrames();
    let initial = requestedId ? (visible.find(f => f.id === requestedId) || null) : null;
    if (requestedId && !initial) {
      App.showToast(
        FramesManager.wasPrivateDenied()
          ? 'هذا الإطار غير موجود — تحتاج الرابط الصحيح'
          : 'هذا الإطار غير متاح',
        'error', 6000);
    }
    if (!initial && window.__SHARE_TOKEN) initial = visible[0] || null;
    if (initial) {
      frameConfig = initial;
      loadFrame(frameConfig);
      FramesManager.markActive(el.framesGrid, initial.id);
    }
    if (!window.__SHARE_TOKEN && window.FrameoBuddy) FrameoBuddy.welcome(false);
    if (FramesManager.bindFrameViewSwitch) FramesManager.bindFrameViewSwitch();

    goToStep(1);
  }

  return { init, getCanvas, getFrameConfig };
})();

document.addEventListener('DOMContentLoaded', Editor.init);
