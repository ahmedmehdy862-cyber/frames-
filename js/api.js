/* ========================================
   FRAMEO — طبقة الاتصال بالخادم (Cloudflare Pages + D1)
   - الزوار: قراءة الفريمات العامة فقط + فتح فريم خاص بمفتاحه
   - الإدارة: جلسة داخلية (كوكي __Host) والدور بيتحقق منه على السيرفر
   - مفيش أي مفتاح ولا سر في المتصفح
   كل النداءات نسبية على نفس النطاق: /api/...
   ======================================== */
'use strict';

const Api = (() => {
  const configured = true;              // الخادم بقى جزء من الموقع نفسه
  const DEFAULT_TIMEOUT = 15000;
  const PUBLIC_TIMEOUT = 4000;          // القراءة العامة لازم ترجع بسرعة أو نرجع للملف الثابت

  let caps = null;                      // إمكانيات التخزين (تُقرأ مرة واحدة)
  const uploaded = new Map();           // path -> { url, fileId }

  const num = (v, d, min, max) => {
    v = Number(v);
    if (!isFinite(v)) return d;
    return Math.min(max, Math.max(min, v));
  };

  async function req(path, opts = {}) {
    const { method = 'GET', body, headers = {}, timeout = DEFAULT_TIMEOUT } = opts;
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeout);
    let res;
    try {
      res = await fetch(path, { method, body, headers, signal: ctl.signal, credentials: 'same-origin' });
    } finally {
      clearTimeout(timer);
    }
    const text = await res.text();
    let data = null;
    if (text) { try { data = JSON.parse(text); } catch (e) { data = null; } }
    if (!res.ok) {
      const err = new Error((data && data.error) || ('http_' + res.status));
      err.status = res.status;
      throw err;
    }
    return data || {};
  }

  /* ---------- helpers ---------- */
  function imageUrl(path) {
    if (!path) return '';
    const known = uploaded.get(path);
    if (known && known.url) return known.url;
    return path;                        // الخادم بيرجّع روابط كاملة أو مسارات نسبية جاهزة
  }
  function fileIdFor(path) {
    const known = uploaded.get(path);
    return (known && known.fileId) || null;
  }
  function remember(path, info) {
    if (path && info) uploaded.set(path, info);
    return path;
  }

  function genKey() {
    const b = new Uint8Array(18);
    crypto.getRandomValues(b);
    return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  // يحوّل صف قاعدة البيانات إلى الشكل الذي يفهمه المحرر
  function toFrame(row) {
    const c = row.config || {};
    const W = num(c.canvasWidth, 2500, 100, 10000);
    const H = num(c.canvasHeight, 2500, 100, 10000);
    const pa = c.photoArea || {};
    const text = {};
    Object.entries(c.text && typeof c.text === 'object' ? c.text : {}).forEach(([k, t]) => {
      if (!/^[A-Za-z0-9_-]{1,40}$/.test(k) || !t || typeof t !== 'object') return;
      text[k] = {
        x: num(t.x, W / 2, -W, W * 2), y: num(t.y, H / 2, -H, H * 2),
        fontSize: num(t.fontSize, 48, 8, 600),
        fontWeight: t.fontWeight === 'normal' ? 'normal' : 'bold',
        fontFamily: typeof t.fontFamily === 'string' && t.fontFamily ? t.fontFamily.slice(0, 40) : undefined,
        color: /^#[0-9a-fA-F]{3,8}$/.test(t.color || '') ? t.color : '#FFFFFF',
        align: ['left', 'right', 'center'].includes(t.align) ? t.align : 'center',
        label: String(t.label || k).slice(0, 80),
        placeholder: t.placeholder ? String(t.placeholder).slice(0, 80) : undefined,
        value: typeof t.value === 'string' && t.value ? t.value.slice(0, 120) : undefined,
        options: Array.isArray(t.options) ? t.options.map(o => String(o).slice(0, 80)).slice(0, 30) : undefined
      };
    });
    return {
      id: row.id,
      name: row.name,
      visibility: row.visibility,
      sortOrder: row.sort_order || 0,
      imagePath: row.image_path,
      image: row.image || imageUrl(row.image_path),
      /* نسخة مصغّرة للكروت؛ فاضية = نستخدم الصورة الكاملة زي الأول */
      imageThumb: typeof c.imageThumb === 'string' ? c.imageThumb.slice(0, 300) : '',
      thumb: c.imageThumb ? imageUrl(c.imageThumb) : '',
      fileId: row.file_id || null,
      canvasWidth: W,
      canvasHeight: H,
      photoArea: {
        x: num(pa.x, 0, -W, W * 2), y: num(pa.y, 0, -H, H * 2),
        width: num(pa.width, 500, 10, W * 2), height: num(pa.height, 500, 10, H * 2)
      },
      textColors: Array.isArray(c.textColors) && c.textColors.length
        ? c.textColors.filter(x => /^#[0-9a-fA-F]{3,8}$/.test(x)).slice(0, 12) : ['#FFFFFF'],
      colorPolicy: ['all', 'set', 'fixed'].includes(c.colorPolicy) ? c.colorPolicy : undefined,
      /* سياسة الخط: كل الخطوط / مجموعة يختارها المصمم / خط واحد مقفول */
      fontPolicy: ['all', 'set', 'locked'].includes(c.fontPolicy) ? c.fontPolicy : undefined,
      fonts: Array.isArray(c.fonts)
        ? c.fonts.map(f => String(f).slice(0, 40)).filter(Boolean).slice(0, 24) : undefined,
      textSizePolicy: ['open', 'locked'].includes(c.textSizePolicy) ? c.textSizePolicy : undefined,
      text,
      stickers: Array.isArray(c.stickers) ? c.stickers.map(s => ({
        id: String(s.id || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40),
        name: String(s.name || s.id || '').slice(0, 60),
        imagePath: s.image || '',
        image: s.imageUrl || imageUrl(s.image),
        x: num(s.x, 0, -W, W * 2), y: num(s.y, 0, -H, H * 2),
        w: num(s.w, 200, 5, W * 2), h: num(s.h, 200, 5, H * 2),
        opacity: num(s.opacity, 1, 0, 1),
        blendMode: ['source-over','multiply','screen','overlay','darken','lighten','difference','soft-light','hard-light','color-dodge','color-burn','exclusion'].includes(s.blendMode) ? s.blendMode : 'source-over'
      })).filter(s => s.id && s.image) : [],
      layers: (function () {
        const out = [];
        const src = Array.isArray(c.layers) ? c.layers : [];
        src.slice(0, 12).forEach(l => {
          if (!l || typeof l !== 'object') return;
          const id = String(l.id || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40);
          if (!id) return;
          const role = ['art', 'photo', 'text'].includes(l.role) ? l.role : 'art';
          out.push({
            id, role,
            name: String(l.name || id).slice(0, 60),
            asset: l.asset ? String(l.asset).slice(0, 300) : '',
            x: num(l.x, 0, -W, W * 2), y: num(l.y, 0, -H, H * 2),
            w: num(l.w, W, 1, W * 2), h: num(l.h, H, 1, H * 2),
            textKey: l.textKey ? String(l.textKey).slice(0, 40) : undefined
          });
        });
        return out.length ? out : undefined;
      })(),
      locks: (function () {
        const out = {};
        const src = c.locks && typeof c.locks === 'object' ? c.locks : {};
        Object.entries(src).forEach(([k, v]) => {
          if (!/^[A-Za-z0-9_-]{1,40}$/.test(k) || !v || typeof v !== 'object') return;
          const l = {};
          ['size', 'font', 'color', 'position'].forEach(f => { if (v[f]) l[f] = true; });
          if (Object.keys(l).length) out[k] = l;
        });
        return out;
      })(),
      layerOrder: Array.isArray(c.layerOrder) ? c.layerOrder.map(String) : undefined,
      layerHidden: Array.isArray(c.layerHidden) ? c.layerHidden.map(String) : undefined,
      layerLocked: Array.isArray(c.layerLocked) ? c.layerLocked.map(String) : undefined
    };
  }

  // يحوّل كائن الفريم إلى الحمولة التي تقبلها الدالة
  function toPayload(f) {
    return {
      id: f.id,
      name: f.name,
      visibility: f.visibility,
      imagePath: f.imagePath,
      image: f.image,
      imageThumb: f.imageThumb || '',
      fileId: f.fileId || null,
      sortOrder: f.sortOrder || 0,
      config: {
        canvasWidth: f.canvasWidth, canvasHeight: f.canvasHeight,
        imageThumb: f.imageThumb || '',
        photoArea: f.photoArea, textColors: f.textColors, text: f.text,
        colorPolicy: f.colorPolicy || 'all',
        fontPolicy: f.fontPolicy || 'all',
        fonts: (f.fonts || []).slice(0, 24),
        textSizePolicy: f.textSizePolicy || 'open',
        stickers: (f.stickers || []).map(s => ({ id: s.id, name: s.name, image: s.imagePath, x: s.x, y: s.y, w: s.w, h: s.h })),
        layerOrder: f.layerOrder,
        layerHidden: f.layerHidden || [],
        layerLocked: f.layerLocked || [],
        locks: f.locks || {},
        layers: f.layers || undefined
      }
    };
  }

  /* ---------- الزوار ---------- */
  /* قايمة الإطارات بتتخزن 60 ثانية على الحافة، فإطار جديد ممكن ما يظهرش.
     بنكسر الكاش بالطلب عشان الإطار اللي اتحفظ حالًا يبان. */
  async function listPublic() {
    const data = await req('/api/frames', { timeout: PUBLIC_TIMEOUT });
    return (data.frames || []).map(toFrame);
  }

  /* إطار واحد بمعرّفه — الفريمات غير المُدرجة مش في القائمة، فالرابط هو الوسيلة الوحيدة */
  async function getFrame(id) {
    try {
      const data = await req('/api/frames/' + encodeURIComponent(id), { timeout: PUBLIC_TIMEOUT });
      return data.frame ? toFrame(data.frame) : null;
    } catch (e) {
      if (e.status === 404) return null;
      throw e;
    }
  }

  /* ---------- الهوية (Cloudflare Access) ---------- */
  async function getProfile() {
    const data = await req('/api/admin/me', { timeout: 10000 });
    return { id: data.email, email: data.email, display_name: data.display_name, role: data.role, active: true };
  }

  /* ---------- الإدارة: الفريمات ---------- */
  async function listAll() {
    const data = await req('/api/admin/frames');
    return (data.frames || []).map(toFrame);
  }
  /* الحفظ بيكتب في قاعدة البيانات وبعدين بيعمل commit لملف الإطارات في الريبو،
     يعني حوالي سبع نداءات لـ GitHub ورا بعض. مهلة 15 ثانية بتخلص قبلهم لو GitHub
     اتأخر، وفشل عابر واحد كان بيضيّع الحفظ كله. المحاولة التانية آمنة لأن الحفظ
     بيعمل upsert بنفس المعرّف. */
  const SAVE_TIMEOUT = 60000;
  async function reqSave(path, opts) {
    const run = () => req(path, Object.assign({}, opts, { timeout: SAVE_TIMEOUT }));
    try { return await run(); }
    catch (e) {
      if (!(e && (e.status >= 500 || !e.status))) throw e;
      return await run();
    }
  }

  async function insertFrame(f) {
    await reqSave('/api/admin/frames', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ frame: toPayload(f) })
    });
  }
  async function updateFrame(oldId, f) {
    await reqSave('/api/admin/frames', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ frame: toPayload(f), previousId: oldId })
    });
  }
  async function deleteFrame(id) {
    await reqSave('/api/admin/frames/' + encodeURIComponent(id), { method: 'DELETE' });
  }

  /* ---------- الإدارة: الصور ---------- */
  async function capabilities() {
    if (!caps) caps = await req('/api/capabilities', { timeout: 8000 });
    return caps;
  }

  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(String(fr.result || '').replace(/^data:[^,]*,/, ''));
      fr.onerror = () => reject(new Error('read_failed'));
      fr.readAsDataURL(blob);
    });
  }

  async function uploadImage(blob, ext) {
    ext = String(ext || '').toLowerCase().replace('jpeg', 'jpg');
    const cap = await capabilities();
    if (!(cap.allowed || []).includes(ext)) throw new Error('unsupported_type');
    if (!blob || !blob.size) throw new Error('empty_file');
    if (blob.size > cap.maxBytes) throw new Error('payload_too_large');

    let data;
    if (cap.encoding === 'base64') {
      const b64 = await blobToBase64(blob);
      data = await req('/api/admin/image', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-frame-ext': ext },
        body: JSON.stringify({ data: b64 }),
        timeout: 120000
      });
    } else {
      data = await req('/api/admin/image', {
        method: 'POST',
        headers: { 'content-type': blob.type || 'application/octet-stream', 'x-frame-ext': ext },
        body: blob,
        timeout: 120000
      });
    }
    return remember(data.path, { url: data.url, fileId: data.fileId });
  }

  async function copyImage(path) {
    const data = await req('/api/admin/images', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'copy', path }),
      timeout: 60000
    });
    return remember(data.path, { url: data.url, fileId: data.fileId });
  }

  async function removeImages(paths) {
    const items = (paths || [])
      .filter(p => p && !/^(https?:|data:|assets\/|\.\/|\/)/.test(p))
      .map(p => ({ path: p, fileId: fileIdFor(p) }));
    if (!items.length) return;
    await req('/api/admin/images', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'delete', items })
    });
  }

  /* ---------- الخطوط المرفوعة ---------- */
  /* الخطوط المدمجة في css/fonts.css؛ اللي هنا هي اللي المستخدم رفعها بنفسه.
     القايمة عامة (الزائر محتاجها عشان الإطار يفتح بخطه)، والرفع والمسح للإدارة. */
  let fontLimits = null;
  async function listFonts() {
    const data = await req('/api/fonts', { timeout: PUBLIC_TIMEOUT });
    fontLimits = data.limits || fontLimits;
    return Array.isArray(data.fonts) ? data.fonts : [];
  }
  async function adminFonts() {
    const data = await req('/api/admin/fonts', { timeout: 20000 });
    if (data && data.limits) fontLimits = data.limits;
    return { fonts: Array.isArray(data.fonts) ? data.fonts : [], limits: data.limits || null, migrated: data.migrated !== false };
  }
  async function uploadFont(file, name) {
    if (!file || !file.size) throw new Error('empty_file');
    if (!fontLimits) { try { await listFonts(); } catch (e) { /* الخادم بيرفض على أي حال */ } }
    const ext = String(file.name || '').split('.').pop().toLowerCase();
    const allowed = (fontLimits && fontLimits.allowed) || ['woff2', 'woff', 'ttf', 'otf'];
    if (!allowed.includes(ext)) throw new Error('unsupported_type');
    const max = (fontLimits && fontLimits.maxBytes) || 4 * 1024 * 1024;
    if (file.size > max) throw new Error('payload_too_large');
    const label = String(name || file.name.replace(/\.[^.]+$/, '')).slice(0, 60);
    let data;
    if (fontLimits && fontLimits.encoding === 'base64') {
      data = await req('/api/admin/fonts', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-font-ext': ext },
        body: JSON.stringify({ data: await blobToBase64(file), name: label }),
        timeout: 120000
      });
    } else {
      data = await req('/api/admin/fonts', {
        method: 'POST',
        headers: { 'content-type': file.type || 'application/octet-stream', 'x-font-ext': ext, 'x-font-name': encodeURIComponent(label) },
        body: file,
        timeout: 120000
      });
    }
    return data.font;
  }
  async function deleteFont(id) {
    return req('/api/admin/fonts', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'delete', id })
    });
  }

  /* ---------- الإحصائيات ---------- */
  async function getStats(days) {
    return req('/api/admin/stats?days=' + (days || 7), { timeout: 20000 });
  }

  /* ---------- إعدادات الموقع ---------- */
  async function getHero() {
    const data = await req('/api/settings/hero', { timeout: PUBLIC_TIMEOUT });
    return {
      image: String(data.image || ''),
      url: String(data.url || ''),
      alt: String(data.alt || '')
    };
  }
  async function saveHero(value) {
    await req('/api/admin/hero', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        image: String(value.image || ''),
        image640: String(value.image640 || ''),
        alt: String(value.alt || '')
      })
    });
  }

  /* ---------- الحسابات والأدوار ---------- */
  async function listUsers() {
    const data = await req('/api/admin/users');
    return { users: data.users || [], roles: data.roles || [], me: data.me || '' };
  }
  async function adminUsers(payload) {
    return req('/api/admin/users', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload)
    });
  }
  async function listCreatorRequests() {
    const data = await req('/api/admin/creator-requests');
    return { requests: data.requests || [], pending: data.pending || 0 };
  }
  async function decideCreatorRequest(payload) {
    return req('/api/admin/creator-requests', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload)
    });
  }

  /* ---------- روابط المشاركة ---------- */
  async function listShareLinks(frameId) {
    const data = await req('/api/admin/share-links?frame=' + encodeURIComponent(frameId));
    return data.links || [];
  }
  async function createShareLink(payload) {
    return req('/api/admin/share-links', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'create', ...payload })
    });
  }
  async function shareLinkAction(payload) {
    return req('/api/admin/share-links', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload)
    });
  }
  async function shareLinkUses(id) {
    return req('/api/admin/share-links/' + encodeURIComponent(id) + '/uses');
  }
  async function approveFrame(id, action) {
    return req('/api/admin/frames/' + encodeURIComponent(id), {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action })
    });
  }

  async function changePassword(current, next) {
    return req('/api/auth/password', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ current, next })
    });
  }

  return {
    configured, imageUrl, fileIdFor, genKey, toFrame,
    listPublic, getFrame,
    getProfile,
    listAll, insertFrame, updateFrame, deleteFrame,
    uploadImage, copyImage, removeImages, capabilities,
    getHero, saveHero, getStats,
    listFonts, adminFonts, uploadFont, deleteFont,
    listUsers, adminUsers, listCreatorRequests, decideCreatorRequest, changePassword,
    listShareLinks, createShareLink, shareLinkAction, shareLinkUses, approveFrame
  };
})();
