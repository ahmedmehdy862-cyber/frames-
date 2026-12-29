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
  let currentStep = 1;
  let frameConfig = null;

  const el = {};

  // Preferred render order for known field keys; unknown keys appended after.
  const KEY_ORDER = ['name', 'title', 'details', 'role', 'track'];

  function cache() {
    [
      'editorCanvas','canvasContainer','canvasEmpty','canvasControls',
      'uploadZone','fileInput','uploadPreview','previewImg','removeImage',
      'framesGrid','textForm',
      'btnNext','btnPrev','mobileNext','mobilePrev',
      'zoomSlider','zoomValue','zoomIn','zoomOut','resetImage'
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

  /* ===== CANVAS ===== */
  function initCanvas() {
    canvas = new fabric.Canvas('editorCanvas', {
      backgroundColor: '#e8e6e1',
      preserveObjectStacking: true,
      selection: false
    });
    fitCanvas();
    window.addEventListener('resize', fitCanvas);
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
    el.fileInput.addEventListener('change', () => { if (el.fileInput.files[0]) handleFile(el.fileInput.files[0]); });
    el.removeImage.addEventListener('click', removeImage);
  }

  function handleFile(file) {
    if (!['image/jpeg','image/png','image/webp'].includes(file.type)) {
      App.showToast('صيغة غير مدعومة', 'error'); return;
    }
    if (file.size > 10 * 1024 * 1024) {
      App.showToast('الملف كبير جدًا — الحد 10MB', 'error'); return;
    }
    const r = new FileReader();
    r.onload = e => {
      placeUserImage(e.target.result);
      el.uploadZone.style.display = 'none';
      el.uploadPreview.style.display = '';
      el.previewImg.src = e.target.result;
      el.canvasEmpty.style.display = 'none';
      el.canvasContainer.style.display = '';
      el.canvasControls.style.display = '';
      App.showToast('تم رفع الصورة بنجاح', 'success');
    };
    r.readAsDataURL(file);
  }

  /* ===== USER IMAGE ===== */
  function placeUserImage(src) {
    fabric.Image.fromURL(src, img => {
      if (userImage) canvas.remove(userImage);
      userImage = img;

      const pa = frameConfig
        ? frameConfig.photoArea
        : { x: 273, y: 290, width: 385, height: 573 };

      const scX = pa.width / img.width;
      const scY = pa.height / img.height;
      const sc = Math.max(scX, scY);

      img.set({
        left: pa.x + pa.width / 2,
        top: pa.y + pa.height / 2,
        originX: 'center',
        originY: 'center',
        scaleX: sc,
        scaleY: sc,
        selectable: !isLayerLocked('photo'),
        evented: !isLayerLocked('photo'),
        visible: !isLayerHidden('photo'),
        hasControls: !isLayerLocked('photo'),
        hasBorders: true,
        borderColor: '#5E3BFF',
        cornerColor: '#FF8A00',
        cornerSize: 10,
        transparentCorners: false,
        _layerId: 'photo'
      });

      canvas.add(img);
      restack();
      canvas.renderAll();
      updateZoom(100);
      App.showToast('حرّك الصورة لتظهر في الفتحة', 'info');
    });
  }

  function removeImage() {
    if (userImage) { canvas.remove(userImage); userImage = null; }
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
    });
  }

  function loadFrame(frame) {
    const src = frame.image;
    fabric.Image.fromURL(src, (img, isError) => {
      if (isError || !img || !img.width) {
        App.showToast('تعذّر تحميل صورة الإطار', 'error', 5000);
        return;
      }
      if (frameImage) canvas.remove(frameImage);
      frameImage = img;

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
            sim.set({ left: st.x, top: st.y, scaleX: st.w / sim.width, scaleY: st.h / sim.height, selectable: !isLayerLocked(st.id), evented: !isLayerLocked(st.id), visible: !isLayerHidden(st.id), hasControls: !isLayerLocked(st.id), hasBorders: true, borderColor:'#5E3BFF', cornerColor:'#FF8A00', _layerId: st.id });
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
    }, { crossOrigin: 'anonymous' });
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
    canvas.renderAll();
  }

  function isLayerHidden(id) {
    return !!(frameConfig && Array.isArray(frameConfig.layerHidden) && frameConfig.layerHidden.includes(id));
  }
  function isLayerLocked(id) {
    return !!(frameConfig && Array.isArray(frameConfig.layerLocked) && frameConfig.layerLocked.includes(id));
  }

  function getLayerOrder(){
    if(frameConfig && Array.isArray(frameConfig.layerOrder) && frameConfig.layerOrder.length) return frameConfig.layerOrder;
    const keys = Object.keys(frameConfig?.text||{});
    return ['photo','frame', ...keys, ...Object.keys(frameConfig?.stickers||[]).map((_,i)=> frameConfig.stickers[i].id)];
  }
  function restack() {
    const order = getLayerOrder();
    // map id -> object
    const map = { photo: userImage, frame: frameImage };
    Object.entries(textObjects).forEach(([k,v])=> map[k]=v);
    Object.entries(stickerObjects).forEach(([k,v])=> map[k]=v);
    // send in order bottom->top: bringToFront sequentially
    order.forEach(id=>{ const obj = map[id]; if(obj && canvas.contains(obj)) canvas.bringToFront(obj); });
    // for any objects not in order (e.g., newly added), bring them front
    Object.values(map).forEach(obj=>{ if(obj && canvas.contains(obj) && !order.includes(obj._layerId)) canvas.bringToFront(obj); });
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
        color: cfg.color || '#FFFFFF'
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
        fontFamily: 'Cairo, Tajawal, sans-serif',
        fontWeight: cfg.fontWeight || 'normal',
        fill: st.color,
        textAlign: cfg.align || 'center',
        originX: 'center', originY: 'center',
        selectable: !isLayerLocked(key), evented: !isLayerLocked(key),
        visible: !isLayerHidden(key),
        hasControls: !isLayerLocked(key), hasBorders: true,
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
  }

  function updateText(key, val) {
    if (textObjects[key]) { textObjects[key].set('text', val || ''); canvas.renderAll(); }
  }

  /* ===== DYNAMIC FORM ===== */
  function buildForm(frame) {
    if (!el.textForm) return;
    el.textForm.innerHTML = '';
    if (!frame || !frame.text) return;

    orderedKeys(frame).forEach(key => {
      const cfg = frame.text[key];
      const st = ensureState(key, cfg);
      const fixed = typeof cfg.value === 'string';
      const label = cfg.label || key;
      const group = document.createElement('div');
      group.className = 'form-group';

      // --- Fixed text: show read-only preview, no input ---
      if (fixed) {
        const lab = document.createElement('label');
        lab.className = 'form-label';
        lab.textContent = label;
        const box = document.createElement('div');
        box.className = 'form-static';
        box.textContent = cfg.value;
        group.appendChild(lab);
        group.appendChild(box);
        el.textForm.appendChild(group);
        return; // no further controls for fixed fields
      }

      // --- Label ---
      const lab = document.createElement('label');
      lab.className = 'form-label';
      lab.textContent = label;
      group.appendChild(lab);

      // --- Control: select (options) or text input ---
      const inputId = 'input-' + key;
      if (Array.isArray(cfg.options) && cfg.options.length) {
        const sel = document.createElement('select');
        sel.className = 'form-input form-select';
        sel.id = inputId;
        cfg.options.forEach(opt => {
          const o = document.createElement('option');
          o.value = opt; o.textContent = opt;
          sel.appendChild(o);
        });
        sel.value = st.text;
        sel.addEventListener('change', () => { st.text = sel.value; updateText(key, sel.value); });
        group.appendChild(sel);
      } else {
        const inp = document.createElement('input');
        inp.className = 'form-input';
        inp.type = 'text';
        inp.id = inputId;
        inp.placeholder = cfg.placeholder || ('أدخل ' + label);
        inp.maxLength = cfg.maxLength || 40;
        inp.value = st.text;
        inp.addEventListener('input', () => { st.text = inp.value; updateText(key, inp.value); });
        group.appendChild(inp);
      }
      el.textForm.appendChild(group);

      // --- Font size slider ---
      const sGroup = document.createElement('div');
      sGroup.className = 'form-group';
      const sLab = document.createElement('label');
      sLab.className = 'form-label';
      sLab.setAttribute('for', inputId + '-size');
      sLab.textContent = 'حجم خط ' + label;
      const sRow = document.createElement('div');
      sRow.className = 'range-row';
      const range = document.createElement('input');
      range.type = 'range'; range.className = 'form-range';
      range.id = inputId + '-size';
      range.min = 12; range.max = 90; range.value = st.fontSize;
      const sVal = document.createElement('span');
      sVal.className = 'range-val';
      sVal.textContent = st.fontSize + 'px';
      range.addEventListener('input', () => {
        const v = +range.value;
        st.fontSize = v;
        sVal.textContent = v + 'px';
        if (textObjects[key]) { textObjects[key].set('fontSize', v); canvas.renderAll(); }
      });
      sRow.appendChild(range);
      sRow.appendChild(sVal);
      sGroup.appendChild(sLab);
      sGroup.appendChild(sRow);
      el.textForm.appendChild(sGroup);

      // --- Divider between fields ---
      const div = document.createElement('div');
      div.className = 'form-divider';
      el.textForm.appendChild(div);
    });

    // --- Global text color: one control applies to ALL text objects ---
    if (Array.isArray(frame.textColors) && frame.textColors.length) {
      buildGlobalColorControl(frame);
    }
  }

  function buildGlobalColorControl(frame) {
    // Current shared color = fill of the first text object (all are synced).
    const first = Object.values(textObjects).find(t => t);
    const current = first ? first.fill : (frame.textColors[0]);

    const cGroup = document.createElement('div');
    cGroup.className = 'form-group';
    const cLab = document.createElement('label');
    cLab.className = 'form-label';
    cLab.textContent = 'لون النصوص';
    const cRow = document.createElement('div');
    cRow.className = 'color-row';
    cRow.setAttribute('role', 'group');
    cRow.setAttribute('aria-label', 'لون النصوص');

    frame.textColors.forEach(color => {
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = 'color-dot' + (color.toUpperCase() === String(current).toUpperCase() ? ' active' : '');
      dot.dataset.color = color;
      dot.style.background = color;
      if (color.toUpperCase() === '#FFFFFF') dot.style.border = '2px solid #ccc';
      dot.setAttribute('aria-label', 'لون النصوص: ' + color);
      dot.setAttribute('aria-pressed', color.toUpperCase() === String(current).toUpperCase() ? 'true' : 'false');
      dot.addEventListener('click', () => {
        cRow.querySelectorAll('.color-dot').forEach(d => {
          d.classList.remove('active'); d.setAttribute('aria-pressed', 'false');
        });
        dot.classList.add('active');
        dot.setAttribute('aria-pressed', 'true');
        setGlobalTextColor(color);
      });
      cRow.appendChild(dot);
    });

    cGroup.appendChild(cLab);
    cGroup.appendChild(cRow);
    el.textForm.appendChild(cGroup);
  }

  function setGlobalTextColor(color) {
    Object.keys(fieldState).forEach(k => { fieldState[k].color = color; });
    Object.values(textObjects).forEach(t => { if (t) t.set('fill', color); });
    canvas.renderAll();
  }

  /* ===== ZOOM ===== */
  function initZoom() {
    el.zoomSlider.addEventListener('input', () => zoomTo(+el.zoomSlider.value));
    el.zoomIn.addEventListener('click', () => zoomTo(Math.min(+el.zoomSlider.value + 10, 300)));
    el.zoomOut.addEventListener('click', () => zoomTo(Math.max(+el.zoomSlider.value - 10, 10)));
    el.resetImage.addEventListener('click', resetImagePos);
  }

  function zoomTo(pct) {
    updateZoom(pct);
    if (!userImage || !frameConfig) return;
    const pa = frameConfig.photoArea;
    const nat = userImage._element;
    const base = Math.max(pa.width / nat.naturalWidth, pa.height / nat.naturalHeight);
    userImage.set({ scaleX: base * (pct / 100), scaleY: base * (pct / 100) });
    canvas.renderAll();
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
      panel.innerHTML='<div class="fc-layers__head"><span>🎚️ الطبقات</span><button type="button" id="layersToggle" class="fc-layers__toggle" aria-label="طي لوحة الطبقات">—</button></div><div id="layersListEd" class="fc-layers__list"></div><small class="fc-layers__hint">الأعلى = في المقدمة · 🚫 مخفية · 🔒 مقفولة</small>';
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
      if(id==='photo'){ label='الصورة'; icon='🧑'; }
      else if(id==='frame'){ label='الإطار'; icon='🖼️'; }
      else if((frameConfig.stickers||[]).some(x=>x.id===id)){ const s=frameConfig.stickers.find(x=>x.id===id); label=s? s.name : id; icon='⭐'; }
      else if(frameConfig.text && frameConfig.text[id] && frameConfig.text[id].label){ label=frameConfig.text[id].label; }
      const hidden=isLayerHidden(id), locked=isLayerLocked(id);
      const row=document.createElement('div');
      row.className='fc-layer'+(hidden?' is-hidden':'')+(locked?' is-locked':'')+(id==='frame'?' is-fixed':'');
      row.draggable=!hidden; row.dataset.id=id;
      row.innerHTML=`<span class="fc-layer__icon">${icon}</span><span class="fc-layer__name">${label}</span><span class="fc-layer__tags">${hidden?'<i title="مخفية">🚫</i>':''}${locked?'<i title="مقفولة">🔒</i>':''}</span><span class="fc-layer__move"><button type="button" data-up aria-label="للأعلى">↑</button><button type="button" data-down aria-label="للأسفل">↓</button></span>`;
      list.appendChild(row);
    });
    // drag
    let drag=null;
    list.querySelectorAll('[draggable]').forEach(r=>{
      r.addEventListener('dragstart',()=>{drag=r});
      r.addEventListener('dragover', e=>{ e.preventDefault(); if(drag && drag!==r){ const idx=[...list.children].indexOf(r), idxD=[...list.children].indexOf(drag); if(idx>idxD) r.after(drag); else r.before(drag); }});
      r.addEventListener('dragend', async ()=>{ await applyLayerReorder(); });
      r.querySelector('[data-up]').addEventListener('click', async ()=>{ const prev=r.previousElementSibling; if(prev) prev.before(r); await applyLayerReorder(); });
      r.querySelector('[data-down]').addEventListener('click', async ()=>{ const nxt=r.nextElementSibling; if(nxt) nxt.after(r); await applyLayerReorder(); });
    });
  }
  async function applyLayerReorder(){
    const list=document.getElementById('layersListEd'); if(!list) return;
    const topToBottom=[...list.children].map(x=>x.dataset.id);
    const bottomToTop=[...topToBottom].reverse();
    frameConfig.layerOrder=bottomToTop;
    restack(); canvas.renderAll();
    App.showToast('تم تحديث ترتيب الطبقات','info',2000);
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
    let share = null;
    if (window.__SHARE_TOKEN) {
      share = await loadShare(window.__SHARE_TOKEN);
      if (share && share.frame) FramesManager.useSharedFrame(share.frame);
      else FramesManager.useSharedFrame(null);
    } else {
      await FramesManager.loadFrames();
    }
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
    if (!initial) initial = visible[0] || null;
    if (initial) {
      frameConfig = initial;
      loadFrame(frameConfig);
      FramesManager.markActive(el.framesGrid, initial.id);
    }

    goToStep(1);
  }

  return { init, getCanvas, getFrameConfig };
})();

document.addEventListener('DOMContentLoaded', Editor.init);
