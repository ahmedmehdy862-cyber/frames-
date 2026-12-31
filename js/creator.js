'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const notice = $('creatorNotice');
  let user = null, frames = [], editing = null, poll = null;
  const say = (el, value) => { if (el) el.textContent = value || ''; };
  async function request(path, options) {
    const response = await fetch(path, Object.assign({ credentials: 'same-origin', cache: 'no-store' }, options || {}));
    const data = await response.json().catch(() => ({}));
    if (!response.ok) { const e = new Error(data.error || 'request_failed'); e.status = response.status; throw e; }
    return data;
  }
  const messageFor = error => ({ invalid_email: 'اكتب بريد إلكتروني صحيح.', missing_name: 'اكتب اسمك.', weak_password: 'كلمة المرور لازم تكون 10 أحرف على الأقل.', email_exists: 'البريد ده عليه حساب بالفعل. سجّل دخولك.', invalid_credentials: 'البريد أو كلمة المرور مش صحيحين.', too_many_attempts: 'محاولات كتير. جرّب بعد شوية.', creator_approval_required: 'لسه حساب المنشئ ما اتوافقش عليه.', bad_origin: 'الطلب اترفض. حدّث الصفحة وجرب تاني.', payload_too_large: 'حجم الملف أكبر من الحد المسموح.', unsupported_type: 'الصيغ المتاحة PNG وJPG وWebP.', frame_id_taken: 'المعرّف مستخدم. اعمل فريم جديد وجرب تاني.' }[error.message] || 'حصلت مشكلة، جرّب مرة تانية.');
  function showRole() {
    $('creatorAuth').hidden = true; $('creatorViewer').hidden = true; $('creatorWorkspace').hidden = true;
    if (!user) { $('creatorAuth').hidden = false; return; }
    if (user.role === 'creator' || user.role === 'admin') {
      $('creatorWorkspace').hidden = false; $('creatorGreeting').textContent = 'فريمات ' + (user.display_name || 'حسابك');
      refreshFrames(true); clearInterval(poll); poll = setInterval(() => refreshFrames(false), 45000);
    } else {
      $('creatorViewer').hidden = false; refreshRequest(); clearInterval(poll);
    }
  }
  async function refreshSession() {
    try { const data = await request('/api/auth/me'); user = data.user || data; }
    catch (_) { user = null; }
    showRole();
  }
  async function refreshRequest() {
    try {
      const data = await request('/api/creator-requests');
      const row = data.request;
      const button = $('creatorRequestForm').querySelector('[type=submit]');
      if (!row) { say($('creatorRequestStatus'), 'لسه ما قدمتش طلب ترقية.'); button.disabled = false; return; }
      const labels = { pending: 'طلبك قيد مراجعة الإدارة.', approved: 'تمت الموافقة. سجّل خروج وادخل تاني عشان تفتح مساحة المنشئ.', rejected: 'الطلب اترفض. تواصل مع الإدارة لو عايز تعرف التفاصيل.' };
      say($('creatorRequestStatus'), labels[row.status] || 'حالة الطلب: ' + row.status);
      button.disabled = row.status === 'pending' || row.status === 'approved';
    } catch (e) { say($('creatorRequestStatus'), messageFor(e)); }
  }
  async function refreshFrames(initial) {
    try {
      const data = await request('/api/creator/frames');
      const previous = new Map(frames.map(f => [f.id, !!f.approved]));
      frames = data.frames || []; renderFrames();
      if (!initial) frames.forEach(f => {
        if (previous.has(f.id) && previous.get(f.id) !== !!f.approved) {
          say(notice, f.approved ? 'الإدارة وافقت على نشر «' + f.name + '».' : 'حالة نشر «' + f.name + '» اتغيرت وعايزة مراجعة.'); notice.hidden = false;
        }
      });
    } catch (e) { say(notice, messageFor(e)); notice.hidden = false; }
  }
  function renderFrames() {
    const box = $('creatorFrames'); box.textContent = '';
    if (!frames.length) { const p = document.createElement('p'); p.className = 'admin-hint'; p.textContent = 'لسه ما رفعتش فريمات.'; box.appendChild(p); return; }
    frames.forEach(frame => {
      const row = document.createElement('article'); row.className = 'creator-frame';
      const image = document.createElement('img'); image.src = frame.image; image.alt = ''; image.loading = 'lazy';
      const detail = document.createElement('div');
      const name = document.createElement('strong'); name.textContent = frame.name;
      const status = document.createElement('small'); status.textContent = frame.approved ? (frame.visibility === 'public' ? 'منشور وموافق عليه' : 'موافق عليه — بالرابط فقط') : 'قيد مراجعة الإدارة';
      detail.append(name, status);
      const actions = document.createElement('div'); actions.className = 'creator-frame__actions';
      const edit = document.createElement('button'); edit.type = 'button'; edit.className = 'btn btn--ghost btn--sm'; edit.textContent = 'تعديل'; edit.addEventListener('click', () => loadFrame(frame));
      const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'btn btn--ghost btn--sm'; remove.textContent = 'حذف';
      remove.addEventListener('click', async () => {
        if (!confirm('حذف «' + frame.name + '»؟')) return;
        remove.disabled = true;
        try { await request('/api/creator/frames/' + encodeURIComponent(frame.id), { method: 'DELETE' }); say(notice, 'اتحذف الفريم.'); notice.hidden = false; await refreshFrames(true); }
        catch (e) { say(notice, messageFor(e)); notice.hidden = false; remove.disabled = false; }
      });
      actions.append(edit, remove); row.append(image, detail, actions); box.appendChild(row);
    });
  }
  function loadFrame(frame) {
    editing = frame;
    const form = $('creatorFrameForm'); const cfg = frame.config || {}; const area = cfg.photoArea || { x: 100, y: 100, width: 800, height: 800 };
    form.elements.previous_id.value = frame.id; form.elements.name.value = frame.name;
    form.elements.canvasWidth.value = cfg.canvasWidth || 1080; form.elements.canvasHeight.value = cfg.canvasHeight || 1080;
    form.elements.photoX.value = area.x; form.elements.photoY.value = area.y;
    form.elements.photoWidth.value = area.width; form.elements.photoHeight.value = area.height;
    form.elements.visibility.value = frame.visibility;
    $('creatorFrameFormTitle').textContent = 'تعديل الفريم — بعد الحفظ هيرجع للمراجعة';
    $('creatorSaveFrame').textContent = 'حفظ وإرسال للمراجعة'; $('creatorCancelEdit').hidden = false;
    form.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  function resetFrameForm() {
    editing = null; $('creatorFrameForm').reset(); $('creatorFrameForm').elements.previous_id.value = '';
    $('creatorFrameFormTitle').textContent = 'إضافة فريم'; $('creatorSaveFrame').textContent = 'إرسال للمراجعة'; $('creatorCancelEdit').hidden = true;
  }
  async function imageDimensions(file) {
    const url = URL.createObjectURL(file);
    try { const image = new Image(); await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = reject; image.src = url; }); return { width: image.naturalWidth, height: image.naturalHeight }; }
    finally { URL.revokeObjectURL(url); }
  }
  async function uploadImage(file) {
    const cap = await request('/api/capabilities');
    const ext = file.name.split('.').pop().toLowerCase().replace('jpeg', 'jpg');
    if (!['png', 'jpg', 'webp'].includes(ext) || !cap.allowed.includes(ext)) throw new Error('unsupported_type');
    if (file.size > cap.maxBytes) throw new Error('payload_too_large');
    let body, headers = { 'x-frame-ext': ext };
    if (cap.encoding === 'base64') {
      const dataUrl = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = reject; reader.readAsDataURL(file); });
      headers['content-type'] = 'application/json'; body = JSON.stringify({ data: dataUrl.replace(/^data:[^,]*,/, '') });
    } else { headers['content-type'] = file.type || 'application/octet-stream'; body = file; }
    return request('/api/creator/image', { method: 'POST', headers, body });
  }
  async function register(event) {
    event.preventDefault(); const form = event.currentTarget; const button = form.querySelector('[type=submit]'); button.disabled = true;
    try {
      const data = await request('/api/auth/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ display_name: form.elements.display_name.value, email: form.elements.email.value, password: form.elements.password.value }) });
      user = data.user; say(notice, 'الحساب اتعمل. ابعت طلب منشئ عشان الإدارة تراجع تفعيل الرفع والنشر.'); notice.hidden = false; showRole();
    } catch (e) { say(notice, messageFor(e)); notice.hidden = false; }
    finally { button.disabled = false; }
  }
  async function login(event) {
    event.preventDefault(); const form = event.currentTarget; const button = form.querySelector('[type=submit]'); button.disabled = true;
    try { const data = await request('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: form.elements.email.value, password: form.elements.password.value }) }); user = data.user; notice.hidden = true; showRole(); }
    catch (e) { say(notice, messageFor(e)); notice.hidden = false; }
    finally { button.disabled = false; }
  }
  async function logout() { try { await request('/api/auth/logout', { method: 'POST' }); } catch (_) {} user = null; clearInterval(poll); showRole(); }

  $('creatorRegister').addEventListener('submit', register);
  $('creatorLogin').addEventListener('submit', login);
  $('creatorLogout').addEventListener('click', logout); $('creatorLogout2').addEventListener('click', logout);
  $('creatorRequestForm').addEventListener('submit', async event => {
    event.preventDefault(); const button = event.currentTarget.querySelector('[type=submit]'); button.disabled = true;
    try { await request('/api/creator-requests', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ note: event.currentTarget.elements.note.value }) }); await refreshRequest(); }
    catch (e) { say($('creatorRequestStatus'), messageFor(e)); button.disabled = false; }
  });
  $('creatorFrameForm').elements.image.addEventListener('change', async event => {
    const file = event.currentTarget.files && event.currentTarget.files[0]; if (!file) return;
    try { const dim = await imageDimensions(file); const scale = Math.min(1, 2500 / Math.max(dim.width, dim.height)); const w = Math.max(200, Math.round(dim.width * scale)), h = Math.max(200, Math.round(dim.height * scale));
      const form = $('creatorFrameForm'); form.elements.canvasWidth.value = w; form.elements.canvasHeight.value = h;
      form.elements.photoX.value = Math.round(w * .15); form.elements.photoY.value = Math.round(h * .15); form.elements.photoWidth.value = Math.round(w * .7); form.elements.photoHeight.value = Math.round(h * .7);
    } catch (_) { say(notice, 'تعذّر قراءة أبعاد الصورة.'); notice.hidden = false; }
  });
  $('creatorCancelEdit').addEventListener('click', resetFrameForm);
  $('creatorFrameForm').addEventListener('submit', async event => {
    event.preventDefault(); const form = event.currentTarget, button = $('creatorSaveFrame'); button.disabled = true;
    try {
      const W = Number(form.elements.canvasWidth.value), H = Number(form.elements.canvasHeight.value);
      const x = Number(form.elements.photoX.value), y = Number(form.elements.photoY.value), pw = Number(form.elements.photoWidth.value), ph = Number(form.elements.photoHeight.value);
      if (W * H > 16777216 || x < 0 || y < 0 || pw < 5 || ph < 5 || x + pw > W || y + ph > H) throw new Error('invalid_canvas');
      let imagePath = editing && editing.image_path, image = editing && editing.image, fileId = editing && editing.file_id;
      const file = form.elements.image.files && form.elements.image.files[0];
      if (file) { const uploaded = await uploadImage(file); imagePath = uploaded.path; image = uploaded.url; fileId = uploaded.fileId; }
      if (!imagePath || !image) throw new Error('invalid_image');
      const config = Object.assign({}, editing && editing.config || {}, { canvasWidth: W, canvasHeight: H, photoArea: { x, y, width: pw, height: ph } });
      if (!config.text) config.text = { name: { x: Math.round(W / 2), y: Math.round(H * .82), fontSize: Math.round(W * .05), fontWeight: 'bold', color: '#FFFFFF', align: 'center', label: 'الاسم', placeholder: 'أدخل الاسم' } };
      if (!Array.isArray(config.stickers)) config.stickers = [];
      const id = editing ? editing.id : 'frame-' + crypto.randomUUID().replace(/-/g, '').slice(0, 16);
      const frame = { id, name: form.elements.name.value.trim(), visibility: form.elements.visibility.value, imagePath, image, fileId, sortOrder: editing && editing.sort_order || 0, config };
      await request('/api/creator/frames', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ frame, previousId: editing ? editing.id : '' }) });
      resetFrameForm(); say(notice, 'الفريم اتحفظ ووصل لقائمة مراجعة الإدارة. هيوصل للزوار بعد الموافقة.'); notice.hidden = false; await refreshFrames(true);
    } catch (e) { say(notice, e.message === 'invalid_canvas' ? 'تأكد إن فتحة الصورة جوه مساحة الفريم بالكامل.' : e.message === 'invalid_image' ? 'اختار صورة للفريم الأول.' : messageFor(e)); notice.hidden = false; }
    finally { button.disabled = false; }
  });
  refreshSession();
})();
