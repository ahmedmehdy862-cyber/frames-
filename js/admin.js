/* ========================================
   FRAMEO — لوحة الإدارة (V4 — آمنة)
   - دخول حقيقي بحساب الموقع: جلسة في D1 وكوكي، والدور admin
   - الصلاحيات تُفرض في السيرفر (functions/api/admin/_middleware.js) وليس هنا
   - رفع PNG / SVG / WEBP / JPG للإدارة فقط (SVG يُنظَّف قبل الرفع)
   - إدارة الحسابات (للمالك owner فقط) عبر Edge Function
   ======================================== */
'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = (m, t = 'info', d = 4500) => App.showToast(m, t, d);
  const show = (id, on = true) => { const el = $(id); if (el) el.hidden = !on; };

  const MAX_IMG = 20 * 1024 * 1024;
  const ID_RE = /^[a-z0-9][a-z0-9-]{1,62}$/;
  const KEY_RE = /^[A-Za-z0-9_-]{1,40}$/;
  const IDLE_MS = 30 * 60 * 1000;

  let me = null;                // ملف الحساب الحالي
  let frames = [];              // كل الإطارات (عامة + خاصة)
  let current = null;           // الإطار قيد التعديل (النسخة المحفوظة)
  let layerBaseImage = null;
  let isDraft = false;          // إطار جديد لم يُحفظ بعد
  let filter = 'all';
  let searchQuery = '';
  let dirty = false;
  let pending = null;           // صورة الإطار المختارة ولم تُرفع بعد { blob, ext, url, w, h, size }
  let hiddenLayers = [];        // طبقات مخفية من التصميم
  let lockedLayers = [];        // طبقات مقفولة ضد التحريك
  const sessionUploaded = new Set();
  const imgCache = {};
  let dragTarget = null;
  let dragOffset = { x: 0, y: 0 };
  let idleTimer = null;
  let hero = { image: '' };     // صورة واجهة الصفحة الرئيسية

  const ROLE_LABEL = { viewer: 'مشاهد', creator: 'منشئ', admin: 'مدير' };

  const ERRORS = {
    weak_password: 'كلمة المرور يجب ألا تقل عن 10 أحرف.',
    invalid_email: 'البريد الإلكتروني غير صالح.',
    last_owner: 'لا يمكن إزالة آخر مالك (owner) للنظام.',
    cannot_disable_self: 'لا يمكنك تعطيل حسابك بنفسك.',
    cannot_delete_self: 'لا يمكنك حذف حسابك بنفسك.',
    forbidden: 'ليست لديك صلاحية لهذه العملية.',
    unauthorized: 'انتهت الجلسة، سجّل الدخول من جديد.',
    not_found: 'الحساب غير موجود.',
    unsupported_type: 'صيغة الملف غير مدعومة للرفع. المسموح: PNG أو SVG أو WEBP أو JPG (ملفات PSD/TIFF تُحوَّل تلقائياً إلى PNG).',
    payload_too_large: 'حجم الصورة أكبر من الحد المسموح. صغّرها أو حوّلها webp ثم أعد المحاولة.',
    managed_by_access: 'الحسابات تُدار من Cloudflare Access — أضف الإيميل في سياسة التطبيق بدل إنشاء حساب هنا.',
    unauthorized: 'انتهت الجلسة، أعد تحميل الصفحة لتسجيل الدخول من جديد.',
    db_not_configured: 'قاعدة البيانات (D1) غير مربوطة بالمشروع — اربطها من إعدادات Pages.',
    stats_storage_unavailable: 'جدول الإحصائيات غير متاح في قاعدة البيانات — راجع ربط D1 وتشغيل schema-events.sql.',
    r2_not_configured: 'مخزن الصور R2 غير مربوط — أضف binding باسم FRAMEO_BUCKET في إعدادات Pages.',
    storage_driver_unsupported: 'نوع تخزين الصور غير معروف — استخدم github أو b2 أو r2.',
    b2_not_configured: 'مفاتيح التخزين (Backblaze) غير مضبوطة في متغيرات المشروع.',
    b2_auth_failed: 'رفض Backblaze مفتاح التطبيق — راجع المفتاح وصلاحياته.',
    b2_upload_failed: 'فشل رفع الصورة إلى Backblaze — راجع الـbucket والمفتاح.',
    github_not_configured: 'توكن جيت هاب غير مضبوط في متغيرات المشروع.',
    empty_file: 'الملف فارغ — أعد اختيار الصورة.',
    not_found: 'الفريم غير موجود — حُذف من مكان آخر؟',
    weak_unlisted_id: 'الفريم غير المُدرج محتاج معرّف طويل (16 حرف على الأقل) — اضغط «توليد معرّف عشوائي».',
    invalid_id: 'المعرّف (id): حروف إنجليزية صغيرة وأرقام وشرطة فقط (2–63 حرفًا).',
    invalid_name: 'اسم الفريم مطلوب (حتى 120 حرفًا).',
    invalid_canvas: 'أبعاد الإطار غير صالحة (200 بكسل على الأقل في كل اتجاه).',
    canvas_too_large: 'أبعاد الإطار أكبر من 16.7 ميجابكسل — سفاري على iOS بيرفض يرسم كانفس أكبر من كده.',
    config_too_large: 'إعدادات الفريم كبيرة جدًا.',
    read_failed: 'تعذّر قراءة الملف من الجهاز.'
  };
  function errText(e) {
    const m = (e && e.message) || String(e || '');
    if (ERRORS[m]) return ERRORS[m];
    const big = /^too_large_(\d+)$/.exec(m);
    if (big) return 'حجم الصورة أكبر من الحد المسموح (' + big[1] + 'MB). صغّرها أو حوّلها webp.';
    if (/already.*registered|already been registered|exists/i.test(m)) return 'هذا البريد مسجّل مسبقاً.';
    if (/exceeded|too large|size/i.test(m)) return 'حجم الملف أكبر من المسموح.';
    return m || 'حدث خطأ غير متوقع.';
  }

  /* ======================================================
     الإحصائيات — أرقام من قاعدة البيانات بس، مفيش تقديرات
     ====================================================== */
  let statsDays = 7;

  async function loadStats(days) {
    if (days) statsDays = days;
    document.querySelectorAll('#statsRange [data-days]').forEach(b => {
      b.classList.toggle('btn--amber', +b.dataset.days === statsDays);
      b.classList.toggle('btn--ghost', +b.dataset.days !== statsDays);
    });
    await loadSupportReports();
    const body = $('statsBody'), empty = $('statsEmpty');
    let data = null;
    try {
      data = await Api.getStats(statsDays);
    } catch (e) {
      if (body) body.hidden = true;
      if (empty) {
        empty.hidden = false;
        empty.innerHTML = '<strong>تعذّر تحميل الإحصائيات</strong><span>' + errText(e) + '</span>';
      }
      return;
    }
    const trackingNotice = $('statsTrackingNotice');
    if (trackingNotice) trackingNotice.hidden = Boolean(data && data.tracking_enabled);
    if (!data || data.empty) {
      if (body) body.hidden = true;
      if (empty) {
        empty.hidden = false;
        empty.innerHTML = data && !data.tracking_enabled
          ? '<strong>تسجيل الزيارات متوقف</strong><span>أضف STATS_SALT في Cloudflare Pages → Settings → Variables and Secrets، وبعدها الزيارات الجديدة هتبدأ تتسجل. الزيارات السابقة مش هتتعوّض.</span>'
          : '<strong>مفيش بيانات لسه</strong><span>الإحصائيات هتبدأ بعد أول زيارة من وقت تفعيل التسجيل.</span>';
      }
      return;
    }
    if (empty) empty.hidden = true;
    if (body) body.hidden = false;

    const t = data.totals || {};
    const cards = [
      ['زيارات', t.views],
      ['زوّار يوميون', t.visitors],
      ['فتحوا إطار', t.frame_opens],
      ['نزّلوا التصميم', t.exports]
    ];
    const cc = $('statsCards');
    if (cc) {
      cc.textContent = '';
      cards.forEach(([label, value]) => {
        const d = document.createElement('div');
        d.className = 'stat-card';
        const b = document.createElement('b');
        b.textContent = String(value == null ? 0 : value);
        const sp = document.createElement('span');
        sp.textContent = label;
        d.appendChild(b); d.appendChild(sp);
        cc.appendChild(d);
      });
      if (t.export_rate != null) {
        const d = document.createElement('div');
        d.className = 'stat-card stat-card--soft';
        const b = document.createElement('b');
        b.textContent = t.export_rate + '%';
        const sp = document.createElement('span');
        sp.textContent = 'من اللي فتحوا إطار نزّلوا التصميم';
        d.appendChild(b); d.appendChild(sp);
        cc.appendChild(d);
      }
    }

    /* رسم بسيط بأعمدة: أطول يوم = أعلى عمود، من غير أي مكتبة */
    const chart = $('statsChart');
    if (chart) {
      chart.textContent = '';
      const days = data.by_day || [];
      const max = Math.max(1, ...days.map(d => d.views));
      days.forEach(d => {
        const col = document.createElement('div');
        col.className = 'stat-bar';
        col.title = d.day + ' — ' + d.views + ' زيارة · ' + d.visitors + ' زائر';
        const fill = document.createElement('i');
        fill.style.height = Math.max(2, Math.round((d.views / max) * 100)) + '%';
        const lab = document.createElement('small');
        lab.textContent = d.day.slice(8);
        col.appendChild(fill); col.appendChild(lab);
        chart.appendChild(col);
      });
    }

    const fillTable = (id, rows, cells) => {
      const tb = $(id);
      if (!tb) return;
      tb.textContent = '';
      (rows || []).forEach(r => {
        const tr = document.createElement('tr');
        cells(r).forEach(v => {
          const td = document.createElement('td');
          td.textContent = String(v);
          tr.appendChild(td);
        });
        tb.appendChild(tr);
      });
      if (!rows || !rows.length) {
        const tr = document.createElement('tr');
        const td = document.createElement('td');
        td.colSpan = id === 'statsFrames' ? 4 : 3; td.textContent = '—'; tr.appendChild(td); tb.appendChild(tr);
      }
    };
    fillTable('statsPages', data.top_pages, r => [r.path, r.views, r.visitors]);
    fillTable('statsRefs', data.referrers, r => [r.referrer, r.views]);
    fillTable('statsFrames', data.top_frames, r => [r.name || r.frame_id, r.opens, r.exports, r.daily_visitors]);
  }

  async function loadSupportReports() {
    const box = $('supportReports');
    if (!box) return;
    try {
      const response = await fetch('/api/admin/support', { credentials: 'same-origin', cache: 'no-store' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'تعذّر تحميل البلاغات');
      box.textContent = '';
      const reports = data.reports || [];
      if (!reports.length) { const p = document.createElement('p'); p.className = 'admin-hint'; p.textContent = 'مفيش بلاغات دعم لحد دلوقتي.'; box.appendChild(p); return; }
      reports.forEach(report => {
        const article = document.createElement('article'); article.className = 'support-report';
        const header = document.createElement('div'); header.className = 'support-report__head';
        const time = document.createElement('time'); time.dateTime = report.created_at; time.textContent = new Date(report.created_at).toLocaleString('ar-EG');
        const sent = document.createElement('span'); sent.className = 'support-report__mail'; sent.textContent = report.email_sent ? 'وصل بالبريد' : 'محفوظ في اللوحة';
        header.append(time, sent);
        const body = document.createElement('p'); body.textContent = report.message;
        const meta = document.createElement('p'); meta.className = 'support-report__meta'; meta.textContent = [report.page, report.frame_id ? 'فريم: ' + report.frame_id : '', report.contact ? 'تواصل: ' + report.contact : ''].filter(Boolean).join(' · ');
        article.append(header, body, meta);
        if (report.screenshot_mime) { const a = document.createElement('a'); a.href = '/api/admin/support/' + encodeURIComponent(report.id); a.target = '_blank'; a.rel = 'noopener'; a.textContent = 'فتح لقطة الشاشة'; article.appendChild(a); }
        box.appendChild(article);
      });
    } catch (error) {
      box.textContent = ''; const p = document.createElement('p'); p.className = 'admin-hint'; p.textContent = 'تعذّر تحميل البلاغات الآن.'; box.appendChild(p);
    }
  }

  /* ======================================================
     الدخول والجلسة
     ====================================================== */
  async function boot() {
    bindStatic();
    bindAuth();

    /* أول مرة: اللوحة بتفتح برابط إعداد لمرة واحدة، وفيه توكن في الـ hash */
    const setupToken = new URLSearchParams(location.hash.replace(/^#/, '')).get('setup') || '';
    if (setupToken) { openSetup(setupToken); return; }

    let prof = null;
    try {
      prof = await Api.getProfile();
    } catch (e) {
      if (e && e.status === 401) {
        showLoginMsg('');
        show('loginScreen');
      } else {
        show('setupNotice');
        const note = $('setupNoticeNote');
        if (note) note.textContent = 'تعذّر الاتصال بالخادم: ' + errText(e);
      }
      return;
    }
    if (!prof) { show('setupNotice'); return; }
    me = prof;
    await enterApp();
  }

  function showLoginMsg(t) { const el = $('loginErr'); if (el) { el.textContent = t; el.hidden = !t; } }

  async function enterApp() {
    show('loginScreen', false); show('app');
    $('meName').textContent = me.display_name || me.email;
    $('meRole').textContent = ROLE_LABEL[me.role] || me.role;
    show('tabAccountsBtn', me.role === 'admin');
    show('tabStatsBtn', me.role === 'admin');
    const range = $('statsRange');
    if (range) range.addEventListener('click', e => {
      const b = e.target.closest('[data-days]');
      if (b) loadStats(+b.dataset.days);
    });
    resetIdle();
    ['pointerdown', 'keydown'].forEach(ev => window.addEventListener(ev, resetIdle, { passive: true }));
    await loadFrames();
    await loadHero();
    await loadFonts();
    switchTab('frames');
  }

  function resetIdle() {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => location.reload(), IDLE_MS);
  }

  async function logout() {
    if (dirty && !confirm('لديك تعديلات غير محفوظة. تسجيل الخروج الآن؟')) return;
    dirty = false;
    try { await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' }); } catch (e) { /* ignore */ }
    location.href = 'admin.html';
  }

  /* ---------- الدخول والإعداد ---------- */
  function bindAuth() {
    const login = $('loginForm');
    if (login) login.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const btn = $('btnLogin');
      const email = ($('loginEmail').value || '').trim();
      const password = $('loginPass').value || '';
      if (!email || !password) return;
      btn.disabled = true; btn.textContent = '…جارٍ الدخول';
      showLoginMsg('');
      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ email, password })
        });
        if (res.ok) { location.href = 'admin.html'; return; }
        const data = await res.json().catch(() => ({}));
        showLoginMsg(loginMessage(data.error || ('http_' + res.status)));
      } catch (e) {
        showLoginMsg('تعذّر الاتصال بالخادم. جرّب تاني.');
      }
      btn.disabled = false; btn.textContent = 'دخول';
    });

    const setup = $('setupForm');
    if (setup) setup.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const token = setup.dataset.token || '';
      const pass = $('setupPass').value || '';
      const pass2 = $('setupPass2').value || '';
      if (pass !== pass2) { showSetupMsg('كلمتا المرور غير متطابقتين.'); return; }
      if (pass.length < 10) { showSetupMsg('كلمة المرور لازم 10 أحرف على الأقل.'); return; }
      const btn = $('btnSetup');
      btn.disabled = true; btn.textContent = '…جارٍ الحفظ';
      showSetupMsg('');
      try {
        const res = await fetch('/api/auth/setup', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ token, password: pass })
        });
        if (res.ok) { location.href = 'admin.html'; return; }
        const data = await res.json().catch(() => ({}));
        showSetupMsg(loginMessage(data.error || ('http_' + res.status)));
      } catch (e) {
        showSetupMsg('تعذّر الاتصال بالخادم. جرّب تاني.');
      }
      btn.disabled = false; btn.textContent = 'حفظ وكمل';
    });
  }

  function loginMessage(code) {
    const map = {
      invalid_credentials: 'البريد أو كلمة المرور غير صحيحة.',
      too_many_attempts: 'محاولات كثيرة. استنى ربع ساعة وجرّب تاني.',
      account_disabled: 'الحساب موقوف. كلّم المالك.',
      invalid_token: 'رابط الإعداد منتهي أو استُخدم قبل كده.',
      password_too_short: 'كلمة المرور لازم 10 أحرف على الأقل.',
      bad_origin: 'الطلب جاي من نطاق تاني — أعد تحميل الصفحة.',
      db_not_configured: 'قاعدة البيانات غير مربوطة.',
      forbidden: 'الحساب ده مش مدير.'
    };
    return map[code] || 'حصل خطأ. جرّب تاني.';
  }

  function showSetupMsg(t) { const el = $('setupErr'); if (el) { el.textContent = t; el.hidden = !t; } }

  async function openSetup(token) {
    show('setupScreen');
    const form = $('setupForm');
    if (form) form.dataset.token = token;
    try {
      const res = await fetch('/api/auth/setup?t=' + encodeURIComponent(token), { credentials: 'same-origin' });
      const data = await res.json().catch(() => ({}));
      if (!data.valid) {
        showSetupMsg('الرابط ده انتهى أو استُخدم قبل كده. اطلب رابط إعداد جديد.');
        if (form) form.hidden = true;
        return;
      }
      const who = $('setupWho');
      if (who) who.textContent = 'هتحفظ كلمة مرور لحساب ' + data.email;
    } catch (e) {
      showSetupMsg('تعذّر التحقق من الرابط. جرّب تاني.');
    }
  }

  function switchTab(name) {
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
    show('tabFrames', name === 'frames');
    show('tabStats', name === 'stats');
    show('tabAccounts', name === 'accounts');
    if (name === 'accounts') loadAccounts();
    if (name === 'stats') loadStats();
  }

  /* ======================================================
     الإطارات: تحميل وقائمة
     ====================================================== */
  async function loadFrames(selectId) {
    try { frames = await Api.listAll(); }
    catch (e) { toast('تعذّر تحميل الإطارات: ' + errText(e), 'error'); frames = []; }
    renderList();
    const target = (selectId && frames.find(f => f.id === selectId)) || frames[0];
    if (target) selectFrame(target.id, true); else clearSelection();
  }

  function clearSelection() {
    current = null; isDraft = false; pending = null; dirty = false;
    layerBaseImage = null;
    $('frameForm').hidden = true; $('emptyState').hidden = false;
  }

  function renderList() {
    const list = $('framesList'); list.textContent = '';
    const pendingCount = frames.filter(f => f.approved === false).length;
    const pendingBadge = $('pendingFramesCount');
    if (pendingBadge) { pendingBadge.textContent = pendingCount ? 'بانتظار الموافقة: ' + pendingCount : ''; pendingBadge.hidden = !pendingCount; }
    const q = searchQuery.trim().toLowerCase();
    const shown = frames.filter(f =>
      (filter === 'all' || f.visibility === filter) &&
      (!q || (f.name || '').toLowerCase().includes(q) || (f.id || '').toLowerCase().includes(q))
    );
    $('framesCount').textContent = shown.length + ' / ' + frames.length;
    if (!shown.length) {
      const p = document.createElement('p'); p.className = 'admin-hint'; p.textContent = q ? 'لا توجد نتائج مطابقة للبحث.' : 'لا توجد إطارات هنا.'; list.appendChild(p); return;
    }
    shown.forEach(f => {
      const row = document.createElement('div');
      row.className = 'admin-frame-item' + (current && !isDraft && current.id === f.id ? ' active' : '');
      const img = document.createElement('img'); img.src = f.image; img.alt = ''; img.loading = 'lazy';
      const meta = document.createElement('div'); meta.className = 'admin-frame-item__meta';
      const nm = document.createElement('strong'); nm.textContent = f.name;
      const sm = document.createElement('small'); sm.textContent = f.id + ' • ' + f.canvasWidth + '×' + f.canvasHeight;
      const badge = document.createElement('span'); badge.className = 'badge ' + (f.visibility === 'public' ? 'badge--public' : 'badge--private');
      badge.textContent = f.visibility === 'public' ? 'عام' : 'خاص';
      const bw = document.createElement('div'); bw.appendChild(badge);
      if (f.approved === false) {
        const pending = document.createElement('span'); pending.className = 'badge badge--private'; pending.textContent = 'بانتظار المراجعة'; pending.style.marginInlineStart = '6px'; bw.appendChild(pending);
      }
      meta.append(nm, sm, bw);
      const cp = document.createElement('button'); cp.type = 'button'; cp.className = 'btn btn--ghost btn--sm'; cp.title = 'نسخ الرابط'; cp.textContent = '🔗';
      cp.addEventListener('click', ev => { ev.stopPropagation(); copyText(frameLink(f)); });
      row.append(img, meta, cp);
      if (f.approved === false) {
        const approve = document.createElement('button'); approve.type = 'button'; approve.className = 'btn btn--amber btn--sm';
        approve.textContent = 'موافقة النشر'; approve.setAttribute('aria-label', 'الموافقة على نشر ' + f.name);
        approve.addEventListener('click', async ev => {
          ev.stopPropagation(); approve.disabled = true;
          try {
            await Api.approveFrame(f.id, 'approve');
            f.approved = true; f.approved_at = new Date().toISOString();
            renderList(); toast('تمت الموافقة على نشر الفريم', 'success');
          } catch (err) { approve.disabled = false; toast(errText(err), 'error'); }
        });
        row.appendChild(approve);
      }
      row.addEventListener('click', () => selectFrame(f.id));
      list.appendChild(row);
    });
  }

  function selectFrame(id, force) {
    if (!force && dirty && !confirm('لديك تعديلات غير محفوظة. تجاهلها؟')) return;
    const f = frames.find(x => x.id === id);
    if (!f) { clearSelection(); return; }
    current = JSON.parse(JSON.stringify(f)); isDraft = false; pending = null; dirty = false;
    layerBaseImage = { imagePath: current.imagePath || '', image: current.image || '' };
    $('emptyState').hidden = true; $('frameForm').hidden = false;
    fillForm(current); renderList(); drawPreview();
    loadShares();
  }

  /* ======================================================
     النموذج
     ====================================================== */
  function fillForm(f) {
    frameLayers = Array.isArray(f.layers) ? JSON.parse(JSON.stringify(f.layers)) : [];
    renderLayersMap();
    $('fName').value = f.name || '';
    $('fId').value = f.id || '';
    $('fW').value = f.canvasWidth || 2500;
    $('fH').value = f.canvasHeight || 2500;
    $('fImageFile').value = '';
    $('pX').value = f.photoArea ? f.photoArea.x : 0;
    $('pY').value = f.photoArea ? f.photoArea.y : 0;
    $('pW').value = f.photoArea ? f.photoArea.width : 500;
    $('pH').value = f.photoArea ? f.photoArea.height : 500;
    $('fColors').value = (f.textColors || []).join(', ');
    photoAreaAuto = !!f.photoAreaAuto;
    if ($('fColorPolicy')) $('fColorPolicy').value = ['all', 'set', 'fixed'].includes(f.colorPolicy) ? f.colorPolicy : 'all';
    if ($('fTextSizePolicy')) $('fTextSizePolicy').value = ['open', 'locked'].includes(f.textSizePolicy) ? f.textSizePolicy : 'open';
    if ($('fFontPolicy')) $('fFontPolicy').value = ['all', 'set', 'locked'].includes(f.fontPolicy) ? f.fontPolicy : 'all';
    renderFontPolicyList(f);
    hiddenLayers = Array.isArray(f.layerHidden) ? [...f.layerHidden] : [];
    lockedLayers = Array.isArray(f.layerLocked) ? [...f.layerLocked] : [];
    selectedLayer = null;
    if ($('layerInspector')) $('layerInspector').hidden = true;
    document.querySelectorAll('input[name="vis"]').forEach(r => { r.checked = r.value === (f.visibility || 'public'); });
    updateVisUI(); updateImageInfo();
    renderTexts(f.text || {}, f.locks || {});
    renderStickers(f.stickers || []);
    renderLayers(f);
    updateLinks();
    $('frameTitle').textContent = isDraft ? 'إطار جديد (غير محفوظ)' : f.name;
  }

  function updateImageInfo() {
    const box = $('imagePreview'), img = box.querySelector('img');
    const src = pending ? pending.url : (current && current.image) || '';
    box.hidden = !src;
    if (src) img.src = src;
    const info = $('imgInfo');
    const w = +$('fW').value, h = +$('fH').value;
    if (pending) {
      info.textContent = 'صورة جديدة جاهزة للرفع: ' + pending.w + '×' + pending.h + ' • ' + pending.ext.toUpperCase() + ' • ' + Math.round(pending.size / 1024) + 'KB';
      show('btnFitCanvas', pending.w !== w || pending.h !== h);
    } else {
      info.textContent = current && current.imagePath ? 'الصورة الحالية محفوظة.' : 'لم تُرفع صورة بعد — PNG أو SVG أو WEBP أو JPG (webp أخف وأسرع)، وPSD/PSB/TIFF حتى 500MB (يُحوَّل تلقائياً إلى PNG).';
      show('btnFitCanvas', false);
    }
  }

  function randomId() {
    const b = new Uint8Array(12);
    crypto.getRandomValues(b);
    return 'f-' + [...b].map(x => x.toString(16).padStart(2, '0')).join('');
  }

  function updateVisUI(auto) {
    const vis = (document.querySelector('input[name="vis"]:checked') || {}).value;
    show('privateBox', vis === 'private');
    if (auto && vis === 'private' && $('fId').value.trim().length < 16) {
      $('fId').value = randomId();
      toast('اتولّد معرّف عشوائي للرابط — غيّره لو حابب.', 'info', 5000);
    }
  }

  function frameLink(f) {
    const u = new URL('/f/' + encodeURIComponent(f.id), location.origin);
    return u.toString();
  }
  function updateLinks() {
    const f = collectForm(); if (!f) return;
    const link = frameLink(f);
    $('publicLink').textContent = link; $('privateLink').textContent = link;
    if ($('fSecretId')) $('fSecretId').value = f.id;
    show('publicLinkBox', f.visibility === 'public');
  }
  function copyText(t) {
    (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => toast('تم نسخ الرابط', 'success'), () => prompt('انسخ الرابط:', t));
  }

  /* نفس قايمة خطوط المحرر. الوزن جزء من القيمة لأن DG Bebo ليه ملفين بنفس الاسم. */
  const FONT_CHOICES = [
    ['Cairo', 'القاهرة', ''], ['Tajawal', 'تجوال', ''], ['Almarai', 'المراعي', ''],
    ['Amiri', 'أميري (نسخ)', ''], ['Reem Kufi', 'ريم كوفي', ''], ['Poppins', 'Poppins', ''],
    ['DG Bebo', 'DG Bebo Bold (بيبو عريض)', 'bold'], ['DG Bebo', 'DG Bebo Thin (بيبو رفيع)', 'normal']
  ];
  function fontOptions(cfg) {
    const fam = cfg && cfg.fontFamily ? String(cfg.fontFamily) : 'Cairo';
    const w = cfg && cfg.fontWeight === 'normal' ? 'normal' : 'bold';
    return FONT_CHOICES.map(([value, label, weight]) => {
      const sel = value === fam && (!weight || weight === w) ? ' selected' : '';
      return '<option value="' + value + '|' + weight + '"' + sel + '>' + esc(label) + '</option>';
    }).join('');
  }

  /* ---------- مكتبة الخطوط ----------
     المدمجة (Cairo, DG Bebo, ...) جاية من css/fonts.css وثابتة.
     المرفوعة بتتخزن في D1 + ملف في الريبو، وبتتضاف لنفس القايمة، فاختيار خط
     الإطار بيبقى من نفس القائمة سواء الخط مدمج أو مرفوع. */
  const FONT_BASE = FONT_CHOICES.map(c => c.slice());
  let fontsLib = [];
  let fontLimits = null;

  function mergeFonts(fonts) {
    fontsLib = Array.isArray(fonts) ? fonts : [];
    FONT_CHOICES.length = 0;
    FONT_BASE.forEach(c => FONT_CHOICES.push(c));
    fontsLib.forEach(f => FONT_CHOICES.push([f.family, (f.name || f.family) + ' — مرفوع', '']));
  }

  /* الخط لازم يكون متحمّل عشان معاينة اللوحة ترسمه صح */
  function ensureFontFace(f) {
    if (!f || !f.family || !f.url) return;
    const id = 'ff-' + (f.id || f.family);
    if (document.getElementById(id)) return;
    const st = document.createElement('style');
    st.id = id;
    st.textContent = "@font-face{font-family:'" + String(f.family).replace(/[^A-Za-z0-9 _-]/g, '') +
      "';src:url('" + String(f.url).replace(/'/g, '') + "') format('" + String(f.format || 'woff2').replace(/[^a-z0-9]/gi, '') +
      "');font-weight:100 900;font-style:normal;font-display:swap}";
    document.head.appendChild(st);
    if (document.fonts && document.fonts.load) {
      document.fonts.load('400 40px "' + f.family + '"').catch(() => {});
    }
  }

  /* خط جديد يتضاف للقوايم المفتوحة على الشاشة من غير ما نعيد رسم الصفوف
     (إعادة الرسم كانت هتضيّع أي تعديل لسه مش محفوظ) */
  function addFontToSelects(f) {
    if (!f || !f.family) return;
    document.querySelectorAll('select[data-field="fontFamily"]').forEach(sel => {
      const exists = [...sel.options].some(o => String(o.value).split('|')[0] === f.family);
      if (exists) return;
      const o = document.createElement('option');
      o.value = f.family + '|';
      o.textContent = (f.name || f.family) + ' — مرفوع';
      o.style.fontFamily = f.family;
      sel.appendChild(o);
    });
  }

  const kb = (n) => (n >= 1024 * 1024 ? (n / 1024 / 1024).toFixed(1) + ' م.ب' : Math.max(1, Math.round(n / 1024)) + ' ك.ب');

  function renderFonts(data) {
    const box = $('fontsList');
    if (!box) return;
    const list = (data && data.fonts) || fontsLib || [];
    box.textContent = '';
    if (!list.length) {
      const p = document.createElement('p');
      p.className = 'admin-hint';
      p.textContent = 'مفيش خطوط مرفوعة بعد. ارفع ملف woff2 أو ttf أو otf، وبعدها هيظهر في اختيار خط أي نص.';
      box.appendChild(p);
      return;
    }
    list.forEach(f => {
      const row = document.createElement('div');
      row.className = 'font-row';
      const name = document.createElement('div');
      name.className = 'font-row__name';
      name.style.fontFamily = f.family;
      name.textContent = f.name || f.family;
      const meta = document.createElement('small');
      meta.className = 'font-row__meta';
      const used = (f.in_use || []).length;
      meta.textContent = (f.format || 'woff2') + ' · ' + kb(f.bytes || 0) + (used ? ' · مستخدم في ' + used + ' إطار' : '');
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'btn btn--ghost btn--sm';
      del.textContent = 'حذف';
      del.disabled = used > 0;
      del.title = used ? 'الخط مستخدم في إطار — غيّر خط الإطار الأول' : 'حذف الخط';
      del.addEventListener('click', () => removeFont(f));
      const left = document.createElement('div');
      left.appendChild(name); left.appendChild(meta);
      row.appendChild(left); row.appendChild(del);
      box.appendChild(row);
      ensureFontFace(f);
    });
  }

  async function loadFonts() {
    try {
      const data = await Api.adminFonts();
      fontLimits = data.limits || fontLimits;
      mergeFonts(data.fonts);
      renderFonts(data);
      /* لو الإطار مفتوح قبل ما القايمة توصل، الخطوط المرفوعة بتتضاف للقوايم المفتوحة
         من غير ما نعيد رسم الصفوف */
      (data.fonts || []).forEach(addFontToSelects);
      if (data.migrated === false) {
        const note = $('fontsNote');
        if (note) { note.hidden = false; note.textContent = 'جدول الخطوط مش موجود في قاعدة البيانات — شغّل schema-fonts.sql مرة واحدة.'; }
      }
      return data;
    } catch (e) {
      const note = $('fontsNote');
      if (note) { note.hidden = false; note.textContent = 'تعذّر تحميل مكتبة الخطوط: ' + errText(e); }
      return null;
    }
  }

  async function onFontPick() {
    const input = $('fontFiles');
    if (!input || !input.files || !input.files.length) return;
    const files = [...input.files];
    input.value = '';
    const btn = $('btnFontUpload');
    if (btn) { btn.disabled = true; btn.textContent = 'بيرفع…'; }
    let ok = 0;
    for (const file of files) {
      try {
        const font = await Api.uploadFont(file);
        ok++;
        mergeFonts(fontsLib.concat([{ ...font, in_use: [] }]));
        ensureFontFace(font);
        addFontToSelects(font);
        toast('اتضاف الخط: ' + (font.name || font.family), 'success');
      } catch (e) {
        toast('تعذّر رفع «' + file.name + '»: ' + fontErr(e), 'error', 7000);
      }
    }
    if (btn) { btn.disabled = false; btn.textContent = 'رفع الخط'; }
    if (ok) await loadFonts();
  }

  function fontErr(e) {
    const m = (e && e.message) || '';
    if (m === 'unsupported_type') return 'الصيغة مش مدعومة — woff2 أو woff أو ttf أو otf.';
    if (m === 'payload_too_large') return 'الملف أكبر من الحد (' + kb((fontLimits && fontLimits.maxBytes) || 4194304) + '). حوّله woff2.';
    if (m === 'not_a_font') return 'الملف مش خط حقيقي — اتأكد إنه ملف خط مش صورة متغيّر اسمها.';
    if (m === 'empty_file') return 'الملف فارغ.';
    return errText(e);
  }

  async function removeFont(f) {
    if (!f || !f.id) return;
    if ((f.in_use || []).length) { toast('الخط مستخدم — غيّر خط الإطار الأول.', 'error'); return; }
    if (!confirm('حذف الخط «' + (f.name || f.family) + '»؟')) return;
    try {
      await Api.deleteFont(f.id);
      toast('اتحذف الخط', 'info');
      await loadFonts();
    } catch (e) {
      if (e && e.status === 409) toast('الخط مستخدم في إطار — مش هينفع يتحذف.', 'error');
      else toast('تعذّر الحذف: ' + errText(e), 'error');
    }
  }

  /* قايمة الخطوط المسموحة: بتظهر لما السياسة تبقى «خطوط محددة» */
  function renderFontPolicyList(f) {
    const box = $('fontsPolicyBox'), list = $('fontsPolicyList');
    if (!box || !list) return;
    const policy = f && f.fontPolicy ? f.fontPolicy : 'all';
    box.hidden = policy !== 'set';
    if (policy !== 'set') return;
    const chosen = new Set((f && f.fonts) || []);
    list.textContent = '';
    FONT_CHOICES.forEach(([value, label]) => {
      if ([...list.querySelectorAll('input')].some(i => i.value === value)) return;
      const lab = document.createElement('label');
      lab.className = 'check';
      const cb = document.createElement('input');
      cb.type = 'checkbox'; cb.value = value;
      cb.checked = chosen.has(value);
      const span = document.createElement('span');
      span.textContent = label;
      span.style.fontFamily = value;
      lab.appendChild(cb); lab.appendChild(span);
      list.appendChild(lab);
    });
  }

  /* ---------- النصوص ---------- */
  function renderTexts(textObj, locks) {
    const c = $('textsContainer'); c.textContent = '';
    Object.entries(textObj).forEach(([k, cfg]) => c.appendChild(createTextRow(k, cfg, locks || {})));
  }
  function createTextRow(key, cfg, locks) {
    const lk = (locks && locks[key]) || {};
    const div = document.createElement('div');
    div.className = 'text-field'; div.dataset.key = key;
    const v = x => esc(x == null ? '' : x);
    div.innerHTML = `
      <div class="text-field__head"><strong>المفتاح: <input value="${v(key)}" data-field="key" class="input input--inline" dir="ltr" maxlength="40"></strong>
        <button type="button" class="btn btn--danger btn--sm" data-del>حذف</button></div>
      <div class="admin-grid2">
        <label>التسمية<input data-field="label" class="input" value="${v(cfg.label)}" maxlength="80"></label>
        <label>النص الإرشادي<input data-field="placeholder" class="input" value="${v(cfg.placeholder)}" maxlength="80"></label>
      </div>
      <div class="admin-grid2">
        <label>قيمة ثابتة <small>اتركه فارغاً للسماح بالإدخال</small><input data-field="value" class="input" value="${v(cfg.value)}" maxlength="120"></label>
        <label>خيارات مفصولة بفاصلة<input data-field="options" class="input" value="${v((cfg.options || []).join(', '))}"></label>
      </div>
      <div class="admin-grid2">
        <label>خط النص <small>الخط اللي الإطار بيفتح بيه</small><select data-field="fontFamily" class="input">${fontOptions(cfg)}</select></label>
        <label>&nbsp;</label>
      </div>
      <div class="admin-grid4">
        <label>X <input data-field="x" type="number" class="input" value="${+cfg.x || 0}"></label>
        <label>Y <input data-field="y" type="number" class="input" value="${+cfg.y || 0}"></label>
        <label>حجم الخط <input data-field="fontSize" type="number" class="input" value="${+cfg.fontSize || 50}"></label>
        <label>سماكة الخط <select data-field="fontWeight" class="input"><option value="normal"${cfg.fontWeight === 'normal' ? ' selected' : ''}>عادي</option><option value="bold"${cfg.fontWeight !== 'normal' ? ' selected' : ''}>عريض</option></select></label>
      </div>
      <div class="admin-grid2">
        <label>اللون <input data-field="color" type="color" class="input input--color" value="${/^#[0-9a-fA-F]{6}$/.test(cfg.color || '') ? cfg.color : '#FFFFFF'}"></label>
        <label>المحاذاة <select data-field="align" class="input"><option value="center"${cfg.align === 'center' || !cfg.align ? ' selected' : ''}>وسط</option><option value="left"${cfg.align === 'left' ? ' selected' : ''}>يسار</option><option value="right"${cfg.align === 'right' ? ' selected' : ''}>يمين</option></select></label>
      </div>
      <div class="admin-grid4 text-field__locks">
        <label class="check"><input type="checkbox" data-lock="size"${lk.size ? ' checked' : ''}> اقفل الحجم</label>
        <label class="check"><input type="checkbox" data-lock="font"${lk.font ? ' checked' : ''}> اقفل الخط</label>
        <label class="check"><input type="checkbox" data-lock="color"${lk.color ? ' checked' : ''}> اقفل اللون</label>
        <label class="check"><input type="checkbox" data-lock="position"${lk.position ? ' checked' : ''}> اقفل الموضع</label>
      </div>`;
    div.querySelector('[data-del]').addEventListener('click', () => { div.remove(); markDirty(); refreshLayers(); drawPreview(); });
    div.querySelectorAll('input,select').forEach(inp => {
      const h = () => { markDirty(); drawPreview(); };
      inp.addEventListener('input', h); inp.addEventListener('change', h);
    });
    return div;
  }

  /* ---------- الملصقات ---------- */
  function renderStickers(list) {
    const box = $('stickersBox'); box.textContent = '';
    list.forEach(s => box.appendChild(createStickerRow(s)));
  }
  function createStickerRow(s) {
    const d = document.createElement('div');
    d.className = 'text-field'; d.dataset.sid = s.id; d.dataset.path = s.imagePath || '';
    d.innerHTML = `<div class="text-field__head"><strong>ملصق: ${esc(s.id)}</strong><button type="button" class="btn btn--danger btn--sm" data-del>حذف</button></div>
      <label>الاسم<input data-f="name" class="input" value="${esc(s.name)}" maxlength="60"></label>
      <label>الصورة (PNG / SVG / WEBP / PSD / PSB / TIFF)<input type="file" data-file accept=".png,.svg,.webp,.jpg,.jpeg,.psd,.psb,.tif,.tiff,image/png,image/svg+xml,image/webp,image/jpeg,image/vnd.adobe.photoshop,image/tiff" class="input"></label>
      <small data-state>${s.imagePath ? 'صورة محفوظة.' : 'لم تُرفع صورة بعد.'}</small>
      <div class="admin-grid4">
        <label>X<input data-f="x" type="number" class="input" value="${+s.x || 0}"></label>
        <label>Y<input data-f="y" type="number" class="input" value="${+s.y || 0}"></label>
        <label>العرض<input data-f="w" type="number" class="input" value="${+s.w || 200}"></label>
        <label>الارتفاع<input data-f="h" type="number" class="input" value="${+s.h || 200}"></label>
      </div>`;
    const layerProps = document.createElement('div');
    layerProps.className = 'admin-grid2 sticker-layer-props';
    layerProps.innerHTML = `<label>الشفافية <input data-f="opacity" type="range" class="input" min="0" max="100" value="${Math.round((Number.isFinite(+s.opacity) ? +s.opacity : 1) * 100)}"></label>
      <label>طريقة الدمج <select data-f="blendMode" class="input"><option value="source-over">عادي</option><option value="multiply">Multiply</option><option value="screen">Screen</option><option value="overlay">Overlay</option><option value="darken">Darken</option><option value="lighten">Lighten</option><option value="difference">Difference</option><option value="soft-light">Soft light</option><option value="hard-light">Hard light</option><option value="color-dodge">Color dodge</option><option value="color-burn">Color burn</option><option value="exclusion">Exclusion</option></select></label>`;
    d.appendChild(layerProps);
    const blendSelect = d.querySelector('[data-f="blendMode"]');
    if (blendSelect) blendSelect.value = ['source-over','multiply','screen','overlay','darken','lighten','difference','soft-light','hard-light','color-dodge','color-burn','exclusion'].includes(s.blendMode) ? s.blendMode : 'source-over';
    if (s.image) d.dataset.url = s.image;
    d.querySelector('[data-del]').addEventListener('click', () => {
      const li = document.querySelector('#layersList [data-id="' + s.id + '"]'); if (li) li.remove();
      if (selectedLayer === s.id) selectLayer(null);
      d.remove(); markDirty(); drawPreview();
    });
    d.querySelectorAll('[data-f]').forEach(inp => inp.addEventListener('input', () => {
      markDirty(); drawPreview();
      if (inp.dataset.f === 'name') { const li = document.querySelector('#layersList [data-id="' + s.id + '"] .layer-item__name'); if (li) li.textContent = inp.value || s.id; }
    }));
    d.querySelector('[data-file]').addEventListener('change', async e => {
      const file = e.target.files[0]; if (!file) return;
      const st = d.querySelector('[data-state]'); st.textContent = 'جارٍ التجهيز والرفع…';
      try {
        const prep = await prepareImage(file);
        if (!prep) { st.textContent = ''; e.target.value = ''; return; }
        const path = await Api.uploadImage(prep.blob, prep.ext);
        sessionUploaded.add(path);
        d.dataset.path = path; d.dataset.url = Api.imageUrl(path);
        st.textContent = 'تم الرفع (' + prep.w + '×' + prep.h + ').';
        if (!+d.querySelector('[data-f="w"]').value || +d.querySelector('[data-f="w"]').value === 200) {
          const k = 300 / Math.max(prep.w, prep.h);
          d.querySelector('[data-f="w"]').value = Math.round(prep.w * k); d.querySelector('[data-f="h"]').value = Math.round(prep.h * k);
        }
        markDirty(); drawPreview();
        refreshLayers();
        e.target.value = '';   // يسمح بإعادة اختيار الملف نفسه
      } catch (err) { st.textContent = 'فشل: ' + errText(err); toast(errText(err), 'error'); e.target.value = ''; }
    });
    return d;
  }

  /* ---------- الطبقات ---------- */
  let selectedLayer = null;

  function defaultLayerOrder(f) {
    return ['photo', 'frame', ...Object.keys(f.text || {}), ...(f.stickers || []).map(s => s.id)];
  }
  function layerKind(f, id) {
    if (id === 'photo') return 'photo';
    if (id === 'frame') return 'frame';
    if ((f.stickers || []).some(s => s.id === id)) return 'sticker';
    return 'text';
  }
  const LAYER_TYPE = { photo: 'صورة', frame: 'إطار', sticker: 'ملصق', text: 'نص' };
  const LAYER_ICON = { photo: '🧑', frame: '🖼️', sticker: '⭐', text: 'T' };
  function layerLabel(f, id) {
    if (id === 'photo') return 'صورة المستخدم';
    if (id === 'frame') return 'الإطار';
    const s = (f.stickers || []).find(x => x.id === id);
    if (s) return s.name || id;
    const t = (f.text || {})[id];
    return t && t.label ? t.label : id;
  }
  function layerBounds(f, id) {
    if (!f) return null;
    if (id === 'photo') { const a = f.photoArea; return { x: a.x, y: a.y, w: a.width, h: a.height }; }
    const s = (f.stickers || []).find(x => x.id === id);
    if (s) return { x: s.x, y: s.y, w: s.w, h: s.h };
    const t = (f.text || {})[id];
    if (t) return { x: t.x, y: t.y, w: null, h: null };
    return null;
  }

  function renderLayers(f) {
    const box = $('layersList'); if (!box) return; box.textContent = '';
    const all = defaultLayerOrder(f);
    const order = (f.layerOrder && f.layerOrder.length ? f.layerOrder : all).filter(id => all.includes(id));
    const full = [...order, ...all.filter(x => !order.includes(x))].filter(id => id !== 'photo' && id !== 'frame');
    full.unshift('photo', 'frame');
    full.forEach(id => {
      const type = layerKind(f, id);
      const hidden = id !== 'frame' && hiddenLayers.includes(id);
      const locked = id === 'frame' || lockedLayers.includes(id);
      const div = document.createElement('div');
      div.className = 'layer-item layer-item--' + type
        + (selectedLayer === id ? ' is-selected' : '')
        + (hidden ? ' is-hidden' : '')
        + (locked ? ' is-locked' : '');
      div.draggable = id !== 'frame' && id !== 'photo'; div.dataset.id = id;
      div.innerHTML = `<span class="layer-item__icon">${LAYER_ICON[type]}</span>`
        + `<span class="layer-item__name">${esc(layerLabel(f, id))}</span>`
        + `<span class="layer-item__type">${LAYER_TYPE[type]}</span>`
        + `<span class="layer-item__actions">`
        + `<button type="button" data-vis ${id === 'frame' ? 'disabled title="الفريم ثابت ويغطي مساحة التصميم" aria-label="الفريم ثابت ويغطي مساحة التصميم"' : `title="${hidden ? 'إظهار الطبقة' : 'إخفاء الطبقة'}" aria-label="${hidden ? 'إظهار الطبقة' : 'إخفاء الطبقة'}" aria-pressed="${hidden}"`}>${hidden ? '🚫' : '👁'}</button>`
        + `<button type="button" data-lock ${id === 'frame' ? 'disabled' : ''} title="${locked ? 'فتح الطبقة' : 'قفل الطبقة'}" aria-label="${locked ? 'فتح الطبقة' : 'قفل الطبقة'}" aria-pressed="${locked}">${locked ? '🔒' : '🔓'}</button>`
        + `<button type="button" data-up ${id === 'frame' || id === 'photo' ? 'disabled' : ''} title="للأعلى" aria-label="للأعلى">↑</button>`
        + `<button type="button" data-down ${id === 'frame' || id === 'photo' ? 'disabled' : ''} title="للأسفل" aria-label="للأسفل">↓</button>`
        + `</span>`;
      div.addEventListener('click', e => { if (e.target.closest('button')) return; selectLayer(id); });
      div.querySelector('[data-vis]').addEventListener('click', () => toggleLayerHidden(id));
      div.querySelector('[data-lock]').addEventListener('click', () => toggleLayerLocked(id));
      box.appendChild(div);
    });
    bindLayerDrag();
    if (selectedLayer && !full.includes(selectedLayer)) {
      selectedLayer = null;
      if ($('layerInspector')) $('layerInspector').hidden = true;
    }
    renderInspector();
  }
  function bindLayerDrag() {
    const list = $('layersList'); let drag = null;
    list.querySelectorAll('.layer-item').forEach(it => {
      it.addEventListener('dragstart', e => { if (it.dataset.id === 'frame' || it.dataset.id === 'photo') { e.preventDefault(); return; } drag = it; it.classList.add('dragging'); });
      it.addEventListener('dragend', () => { it.classList.remove('dragging'); drag = null; markDirty(); drawPreview(); });
      it.addEventListener('dragover', e => {
        e.preventDefault();
        if (drag && drag !== it && it.dataset.id !== 'frame' && it.dataset.id !== 'photo') { const kids = [...list.children]; if (kids.indexOf(it) > kids.indexOf(drag)) it.after(drag); else it.before(drag); }
      });
      it.querySelector('[data-up]').addEventListener('click', () => { if (it.previousElementSibling && !['photo', 'frame'].includes(it.previousElementSibling.dataset.id)) { it.previousElementSibling.before(it); markDirty(); drawPreview(); } });
      it.querySelector('[data-down]').addEventListener('click', () => { if (it.nextElementSibling && !['photo', 'frame'].includes(it.nextElementSibling.dataset.id)) { it.nextElementSibling.after(it); markDirty(); drawPreview(); } });
    });
  }
  function refreshLayers() { const f = collectForm(true); f.layerOrder = layerOrderFromDOM(); renderLayers(f); }
  const layerOrderFromDOM = () => {
    const order = [...document.querySelectorAll('#layersList .layer-item')].map(x => x.dataset.id).filter(id => id !== 'photo' && id !== 'frame');
    return ['photo', 'frame', ...order];
  };

  function toggleLayerHidden(id) {
    if (id === 'frame') return;
    const i = hiddenLayers.indexOf(id);
    if (i >= 0) hiddenLayers.splice(i, 1); else hiddenLayers.push(id);
    markDirty();
    if (id === selectedLayer) renderInspector();
    renderLayers(collectForm());
    drawPreview();
  }
  function toggleLayerLocked(id) {
    const i = lockedLayers.indexOf(id);
    if (i >= 0) lockedLayers.splice(i, 1); else lockedLayers.push(id);
    markDirty();
    if (id === selectedLayer) renderInspector();
    renderLayers(collectForm());
  }

  /* ---------- لوجة تحكم الطبقة المحددة ---------- */
  function selectLayer(id) {
    selectedLayer = id || null;
    document.querySelectorAll('#layersList .layer-item').forEach(it =>
      it.classList.toggle('is-selected', it.dataset.id === selectedLayer));
    const box = $('layerInspector');
    if (box) box.hidden = !selectedLayer;
    renderInspector();
    drawPreview();
  }
  function renderInspector() {
    if (!selectedLayer || !current) return;
    const f = collectForm(true); if (!f) return;
    const id = selectedLayer, kind = layerKind(f, id), b = layerBounds(f, id);
    if (!b) { selectedLayer = null; if ($('layerInspector')) $('layerInspector').hidden = true; return; }
    const locked = lockedLayers.includes(id) || kind === 'frame';
    $('layerInspectorName').textContent = layerLabel(f, id);
    $('layerInspectorType').textContent = kind === 'photo'
      ? 'منطقة صورة المستخدم — حرّكها أو غيّر أبعادها بدقة'
      : kind === 'frame'
        ? 'صورة الإطار — الطبقة الخلفية، لا تُحرَّك'
        : kind === 'sticker'
          ? 'ملصق — حرّك أو غيّر الحجم بدقة'
          : 'نص — اضبط موضع مركز النص بدقة';
    const showWH = kind === 'photo' || kind === 'sticker';
    if ($('layerScaleTools')) $('layerScaleTools').hidden = !showWH;
    $('layerWLabel').hidden = !showWH;
    $('layerHLabel').hidden = !showWH;
    $('layerX').value = Math.round(b.x);
    $('layerY').value = Math.round(b.y);
    if (showWH) { $('layerW').value = Math.round(b.w); $('layerH').value = Math.round(b.h); }
    ['layerX', 'layerY', 'layerW', 'layerH'].forEach(x => { const el = $(x); if (el) el.disabled = locked; });
    document.querySelectorAll('#layerInspector .nudge__btn, #layerInspector [data-center], #btnLayerShrink, #btnLayerGrow').forEach(btn => { if (btn) btn.disabled = locked; });
    const note = $('layerLockNote');
    if (note) { note.hidden = !locked; note.textContent = kind === 'frame' ? 'طبقة الخلفية ثابتة بطبيعتها.' : 'الطبقة مقفولة — افتحها من أيقونة القفل في القائمة أعلاه.'; }
  }
  function writeLayerField(id, field, value) {
    const f = collectForm(true); if (!f || !id) return false;
    const v = Math.round(Number(value) || 0);
    const min = (field === 'w' || field === 'h') ? 5 : -100000;
    if (id === 'photo') {
      const map = { x: 'pX', y: 'pY', w: 'pW', h: 'pH' };
      if (!map[field]) return false;
      $(map[field]).value = Math.max(min, v); return true;
    }
    if ((f.stickers || []).some(s => s.id === id)) {
      const row = [...document.querySelectorAll('#stickersBox [data-sid]')].find(r => r.dataset.sid === id);
      const inp = row && row.querySelector('[data-f="' + field + '"]');
      if (!inp) return false;
      inp.value = Math.max(min, v); return true;
    }
    if (f.text[id]) {
      if (field !== 'x' && field !== 'y') return false;
      const row = [...document.querySelectorAll('#textsContainer .text-field')].find(r => r.querySelector('[data-field="key"]').value === id);
      const inp = row && row.querySelector('[data-field="' + field + '"]');
      if (!inp) return false;
      inp.value = v; return true;
    }
    return false;
  }
  function setLayerField(field, value) {
    if (!selectedLayer) return;
    if (writeLayerField(selectedLayer, field, value)) { markDirty(); drawPreview(); updateLinks(); }
  }
  function nudgeLayer(dx, dy) {
    if (!selectedLayer) return;
    const f = collectForm(true); if (!f) return;
    if (lockedLayers.includes(selectedLayer) || selectedLayer === 'frame') return;
    const b = layerBounds(f, selectedLayer); if (!b) return;
    writeLayerField(selectedLayer, 'x', b.x + dx);
    writeLayerField(selectedLayer, 'y', b.y + dy);
    markDirty(); drawPreview(); updateLinks(); renderInspector();
  }
  function centerLayer(axis) {
    if (!selectedLayer) return;
    const f = collectForm(true); if (!f) return;
    if (lockedLayers.includes(selectedLayer) || selectedLayer === 'frame') return;
    const b = layerBounds(f, selectedLayer); if (!b) return;
    const kind = layerKind(f, selectedLayer);
    if (kind === 'text') setLayerField(axis, axis === 'x' ? f.canvasWidth / 2 : f.canvasHeight / 2);
    else setLayerField(axis, axis === 'x' ? (f.canvasWidth - b.w) / 2 : (f.canvasHeight - b.h) / 2);
    renderInspector();
  }
  function nudgeStep() { const el = $('nudgeStep'); return Math.max(1, +(el && el.value) || 10); }
  function isTypingTarget(el) {
    return !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT|OPTION)$/.test(el.tagName));
  }

  /* ======================================================
     جمع بيانات النموذج
     ====================================================== */
  function collectForm(forLayers) {
    if (!current) return null;
    const vis = (document.querySelector('input[name="vis"]:checked') || {}).value || 'public';
    const text = {};
    const locks = {};
    document.querySelectorAll('#textsContainer .text-field').forEach(row => {
      const k = row.querySelector('[data-field="key"]').value.trim();
      if (!k) return;
      const get = f => { const el = row.querySelector('[data-field="' + f + '"]'); return el ? el.value : ''; };
      const o = { x: +get('x') || 0, y: +get('y') || 0, fontSize: +get('fontSize') || 50, fontWeight: get('fontWeight'), color: get('color') || '#FFFFFF', align: get('align'), label: get('label'), placeholder: get('placeholder') };
      /* اختيار الخط بيحمل الوزن معاه (DG Bebo Bold / Thin)، ولو مفيش وزن بنسيب اللي في القايمة */
      const famRaw = String(get('fontFamily') || '');
      const famParts = famRaw.split('|');
      if (famParts[0]) { o.fontFamily = famParts[0]; if (famParts[1]) o.fontWeight = famParts[1]; }
      if (get('value')) o.value = get('value');
      const opts = get('options').split(',').map(s => s.trim()).filter(Boolean);
      if (opts.length) o.options = opts;
      text[k] = o;
      const l = {};
      row.querySelectorAll('[data-lock]').forEach(cb => { if (cb.checked) l[cb.dataset.lock] = true; });
      if (Object.keys(l).length) locks[k] = l;
    });
    const stickers = [];
    document.querySelectorAll('#stickersBox [data-sid]').forEach(row => {
      const get = f => { const el = row.querySelector('[data-f="' + f + '"]'); return el ? el.value : ''; };
      stickers.push({ id: row.dataset.sid, name: get('name') || row.dataset.sid, imagePath: row.dataset.path || '', image: row.dataset.url || '', x: +get('x') || 0, y: +get('y') || 0, w: +get('w') || 200, h: +get('h') || 200, opacity: Math.max(0, Math.min(100, +get('opacity') || 0)) / 100, blendMode: get('blendMode') || 'source-over' });
    });
    const colors = $('fColors').value.split(',').map(s => s.trim()).filter(s => /^#[0-9a-fA-F]{3,8}$/.test(s));
    const base = { text: deriveTextFromLayers(text), stickers };
    return {
      id: $('fId').value.trim().replace(/\s+/g, '-').toLowerCase(),
      name: $('fName').value.trim(),
      visibility: vis,
      imagePath: current.imagePath || '',
      image: pending ? pending.url : current.image || '',
      canvasWidth: +$('fW').value || 2500,
      canvasHeight: +$('fH').value || 2500,
      photoArea: derivedPhotoArea(),
      photoAreaAuto: photoAreaAuto || undefined,
      textColors: colors.length ? colors : ['#FFFFFF'],
      colorPolicy: $('fColorPolicy') ? $('fColorPolicy').value : 'all',
      fontPolicy: $('fFontPolicy') ? $('fFontPolicy').value : 'all',
      fonts: [...document.querySelectorAll('#fontsPolicyList input[type=checkbox]:checked')].map(i => i.value),
      textSizePolicy: $('fTextSizePolicy') ? $('fTextSizePolicy').value : 'open',
      text: base.text, stickers: base.stickers, locks,
      layers: frameLayers.length ? frameLayers : undefined,
      layerOrder: frameLayers.length ? frameLayers.map(l => l.id) : (forLayers ? undefined : layerOrderFromDOM()),
      layerHidden: [...hiddenLayers],
      layerLocked: [...lockedLayers],
      sortOrder: current.sortOrder || 0
    };
  }

  /* إطار بطبقات: فتحة الصورة هي طبقة role=photo، ومكان النص هو مركز طبقة role=text.
     الأرقام اليدوية تفضل للحالة القديمة (إطار من غير طبقات) عشان ما نغيّرش سلوكها. */
  function derivedPhotoArea() {
    const pl = frameLayers.find(l => l.role === 'photo');
    if (pl) return { x: Math.round(pl.x), y: Math.round(pl.y), width: Math.round(pl.w), height: Math.round(pl.h) };
    return { x: +$('pX').value || 0, y: +$('pY').value || 0, width: +$('pW').value || 500, height: +$('pH').value || 500 };
  }

  function deriveTextFromLayers(text) {
    const tl = frameLayers.find(l => l.role === 'text');
    if (!tl) return text;
    const key = tl.textKey || 'name';
    const t = text[key] || (text[key] = { color: '#FFFFFF', align: 'center', label: 'الاسم', placeholder: 'أدخل اسمك' });
    t.x = Math.round(tl.x + tl.w / 2);
    t.y = Math.round(tl.y + tl.h / 2);
    t.fontSize = Math.max(12, Math.round(tl.h * 0.45));
    t.align = 'center';
    return text;
  }

  function markDirty() { dirty = true; }

  /* ======================================================
     المعاينة الحية على الكانفس
     ====================================================== */
  function loadImg(src, cb) {
    if (!src) return null;
    const c = imgCache[src];
    if (c && c.complete && c.naturalWidth) return c;
    if (!c) { const im = new Image(); im.onload = () => { imgCache[src] = im; drawPreview(); }; im.onerror = () => { imgCache[src] = { complete: false, failed: true }; }; imgCache[src] = im; im.src = src; }
    return null;
  }
  function drawPreview() {
    const canvas = $('adminCanvas'); if (!canvas || !current) return;
    const f = collectForm(); if (!f) return;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#e8e6e1'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    const scale = canvas.width / f.canvasWidth;
    canvas.height = Math.round(f.canvasHeight * scale);
    ctx.fillStyle = '#e8e6e1'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    const order = layerOrderFromDOM();
    order.forEach(id => {
      if (hiddenLayers.includes(id)) return;
      if (id === 'photo') {
        ctx.save(); ctx.strokeStyle = '#5E3BFF'; ctx.lineWidth = 2; ctx.setLineDash([6, 4]); ctx.fillStyle = 'rgba(94,59,255,0.22)';
        const a = f.photoArea;
        ctx.fillRect(a.x * scale, a.y * scale, a.width * scale, a.height * scale);
        ctx.strokeRect(a.x * scale, a.y * scale, a.width * scale, a.height * scale);
        ctx.fillStyle = '#5E3BFF'; ctx.font = '12px Cairo, sans-serif'; ctx.fillText('الصورة', a.x * scale + 6, a.y * scale + 16); ctx.restore();
      } else if (id === 'frame') {
        const im = loadImg(f.image);
        if (im) ctx.drawImage(im, 0, 0, canvas.width, canvas.height);
        else { ctx.save(); ctx.strokeStyle = '#999'; ctx.setLineDash([8, 6]); ctx.strokeRect(4, 4, canvas.width - 8, canvas.height - 8); ctx.fillStyle = '#777'; ctx.font = '14px Cairo, sans-serif'; ctx.textAlign = 'center'; ctx.fillText('ارفع صورة الإطار', canvas.width / 2, canvas.height / 2); ctx.restore(); }
      } else if (f.stickers.some(s => s.id === id)) {
        const s = f.stickers.find(x => x.id === id); const im = loadImg(s.image);
        if (im) { ctx.save(); ctx.globalAlpha = Number.isFinite(+s.opacity) ? +s.opacity : 1; ctx.globalCompositeOperation = s.blendMode || 'source-over'; ctx.drawImage(im, s.x * scale, s.y * scale, s.w * scale, s.h * scale); ctx.restore(); }
        else { ctx.save(); ctx.strokeStyle = '#2d8a4e'; ctx.strokeRect(s.x * scale, s.y * scale, s.w * scale, s.h * scale); ctx.restore(); }
      } else if (f.text[id]) {
        const t = f.text[id];
        ctx.save(); ctx.fillStyle = t.color; ctx.beginPath(); ctx.arc(t.x * scale, t.y * scale, 7, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#fff'; ctx.font = '8px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('T', t.x * scale, t.y * scale + 3);
        ctx.fillStyle = '#0D1020'; ctx.font = '11px Cairo, sans-serif'; ctx.fillText(id, t.x * scale, t.y * scale - 11); ctx.restore();
      }
    });
    if (selectedLayer) {
      const b = layerBounds(f, selectedLayer);
      if (b) {
        ctx.save();
        ctx.strokeStyle = '#FF8A00'; ctx.lineWidth = 3; ctx.setLineDash([8, 5]);
        if (b.w == null) { ctx.beginPath(); ctx.arc(b.x * scale, b.y * scale, 18, 0, Math.PI * 2); ctx.stroke(); }
        else ctx.strokeRect(b.x * scale, b.y * scale, Math.max(4, b.w * scale), Math.max(4, b.h * scale));
        ctx.setLineDash([]); ctx.fillStyle = 'rgba(255,138,0,.14)';
        if (b.w != null) ctx.fillRect(b.x * scale, b.y * scale, Math.max(4, b.w * scale), Math.max(4, b.h * scale));
        if (b.w != null && !lockedLayers.includes(selectedLayer) && layerKind(f, selectedLayer) !== 'frame') {
          const size = 14 * canvas.width / canvas.getBoundingClientRect().width, half = size / 2;
          const handles = [[b.x,b.y],[b.x+b.w/2,b.y],[b.x+b.w,b.y],[b.x+b.w,b.y+b.h/2],[b.x+b.w,b.y+b.h],[b.x+b.w/2,b.y+b.h],[b.x,b.y+b.h],[b.x,b.y+b.h/2]];
          ctx.setLineDash([]); ctx.lineWidth = 2; ctx.strokeStyle = '#D96500'; ctx.fillStyle = '#fff';
          handles.forEach(([x,y]) => { ctx.fillRect(x * scale - half, y * scale - half, size, size); ctx.strokeRect(x * scale - half, y * scale - half, size, size); });
        }
        ctx.restore();
      }
    }
  }

  function mouseFrame(e) {
    const canvas = $('adminCanvas'); const rect = canvas.getBoundingClientRect(); const f = collectForm();
    const scale = canvas.width / f.canvasWidth;
    const xC = (e.clientX - rect.left) * (canvas.width / rect.width);
    const yC = (e.clientY - rect.top) * (canvas.height / rect.height);
    return { x: xC / scale, y: yC / scale, xC, yC, scale };
  }
  function hitTestLayer(f, pos) {
    const order = layerOrderFromDOM();
    for (let i = order.length - 1; i >= 0; i--) {
      const id = order[i];
      if (id === 'frame' || hiddenLayers.includes(id)) continue;
      const b = layerBounds(f, id);
      if (!b) continue;
      if (layerKind(f, id) === 'text') {
        if (Math.hypot(pos.x - b.x, pos.y - b.y) < 55) return { id, kind: 'text' };
      } else if (pos.x >= b.x && pos.x <= b.x + b.w && pos.y >= b.y && pos.y <= b.y + b.h) {
        return { id, kind: layerKind(f, id) };
      }
    }
    return null;
  }
  function resizeHandleAt(pos, b, scale) {
    if (!b || b.w == null || b.h == null) return null;
    const canvas = $('adminCanvas'), f = collectForm();
    const hs = 20 * f.canvasWidth / canvas.getBoundingClientRect().width;
    const handles = {
      nw: [b.x, b.y], n: [b.x + b.w / 2, b.y], ne: [b.x + b.w, b.y],
      e: [b.x + b.w, b.y + b.h / 2], se: [b.x + b.w, b.y + b.h],
      s: [b.x + b.w / 2, b.y + b.h], sw: [b.x, b.y + b.h], w: [b.x, b.y + b.h / 2]
    };
    for (const [name, point] of Object.entries(handles)) {
      if (Math.abs(pos.x - point[0]) <= hs && Math.abs(pos.y - point[1]) <= hs) return name;
    }
    return null;
  }
  function resizeBounds(start, handle, dx, dy, centered, proportional) {
    let left = start.x, top = start.y, right = start.x + start.w, bottom = start.y + start.h;
    const west = handle.includes('w'), east = handle.includes('e'), north = handle.includes('n'), south = handle.includes('s');
    if (proportional && (west || east) && (north || south)) {
      const dw = east ? dx : -dx, dh = south ? dy : -dy;
      const rw = dw / start.w, rh = dh / start.h;
      const factor = Math.max(5 / start.w, 5 / start.h, 1 + (Math.abs(rw) >= Math.abs(rh) ? rw : rh));
      const w = start.w * factor, h = start.h * factor;
      if (centered) return { x: start.x + (start.w - w) / 2, y: start.y + (start.h - h) / 2, w, h };
      return { x: west ? start.x + start.w - w : start.x, y: north ? start.y + start.h - h : start.y, w, h };
    }
    if (west) left += dx; if (east) right += dx;
    if (north) top += dy; if (south) bottom += dy;
    if (centered) {
      if (west) right -= dx; if (east) left -= dx;
      if (north) bottom -= dy; if (south) top -= dy;
    }
    if (right - left < 5) { if (west) left = right - 5; else right = left + 5; }
    if (bottom - top < 5) { if (north) top = bottom - 5; else bottom = top + 5; }
    return { x: left, y: top, w: right - left, h: bottom - top };
  }
  function scaleLayer(factor) {
    if (!selectedLayer || lockedLayers.includes(selectedLayer)) return;
    const f = collectForm(true), b = layerBounds(f, selectedLayer);
    if (!b || b.w == null || b.h == null) return;
    const w = Math.max(5, b.w * factor), h = Math.max(5, b.h * factor);
    writeLayerField(selectedLayer, 'x', b.x + (b.w - w) / 2);
    writeLayerField(selectedLayer, 'y', b.y + (b.h - h) / 2);
    writeLayerField(selectedLayer, 'w', w); writeLayerField(selectedLayer, 'h', h);
    markDirty(); drawPreview(); updateLinks(); renderInspector();
  }
  function initCanvasDrag() {
    const canvas = $('adminCanvas');
    canvas.addEventListener('pointerdown', e => {
      if (!current) return;
      const pos = mouseFrame(e), f = collectForm();
      if (!f) return;
      const selectedBounds = selectedLayer && layerBounds(f, selectedLayer);
      const selectedKind = selectedLayer && layerKind(f, selectedLayer);
      const handle = selectedBounds && selectedKind !== 'text' && selectedKind !== 'frame' && !lockedLayers.includes(selectedLayer)
        ? resizeHandleAt(pos, selectedBounds, pos.scale) : null;
      const hit = handle ? { id: selectedLayer, kind: selectedKind } : hitTestLayer(f, pos);
      if (!hit) { selectLayer(null); return; }
      selectLayer(hit.id);
      const b = layerBounds(f, hit.id);
      if (!b || lockedLayers.includes(hit.id) || hit.kind === 'frame') return;
      dragTarget = handle ? { id: hit.id, mode: 'resize', handle, start: b, x: pos.x, y: pos.y } : { id: hit.id, mode: 'move', kind: hit.kind };
      dragOffset = hit.kind === 'text' || handle ? { x: 0, y: 0 } : { x: pos.x - b.x, y: pos.y - b.y };
      try { canvas.setPointerCapture(e.pointerId); canvas.style.cursor = handle ? handle + '-resize' : 'grabbing'; } catch (_) { }
    });
    canvas.addEventListener('pointermove', e => {
      if (!dragTarget) {
        if (!current) return;
        const pos = mouseFrame(e), f = collectForm();
        const b = selectedLayer && layerBounds(f, selectedLayer);
        const h = b && layerKind(f, selectedLayer) !== 'text' && !lockedLayers.includes(selectedLayer) ? resizeHandleAt(pos, b, pos.scale) : null;
        canvas.style.cursor = h ? (h === 'n' || h === 's' ? 'ns' : h === 'e' || h === 'w' ? 'ew' : h === 'ne' || h === 'sw' ? 'nesw' : 'nwse') + '-resize' : 'crosshair';
        return;
      }
      const pos = mouseFrame(e), f = collectForm(); if (!f) return;
      if (dragTarget.mode === 'resize') {
        const b = resizeBounds(dragTarget.start, dragTarget.handle, pos.x - dragTarget.x, pos.y - dragTarget.y, e.altKey, e.shiftKey);
        writeLayerField(dragTarget.id, 'x', b.x); writeLayerField(dragTarget.id, 'y', b.y);
        writeLayerField(dragTarget.id, 'w', b.w); writeLayerField(dragTarget.id, 'h', b.h);
      } else {
        const kind = layerKind(f, dragTarget.id);
        let nx = pos.x - dragOffset.x, ny = pos.y - dragOffset.y;
        if (kind === 'text') { nx = pos.x; ny = pos.y; }
        writeLayerField(dragTarget.id, 'x', nx);
        writeLayerField(dragTarget.id, 'y', ny);
      }
      markDirty(); drawPreview(); updateLinks(); renderInspector();
    });
    const end = () => {
      if (dragTarget) { updateLinks(); renderInspector(); }
      dragTarget = null;
      try { canvas.style.cursor = 'crosshair'; } catch (_) { }
    };
    canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
  }

  /* ======================================================
     تجهيز الصور (PNG / SVG / WEBP / JPG) + تنظيف SVG
     ====================================================== */
  async function readHead(file, n) { return new Uint8Array(await file.slice(0, n).arrayBuffer()); }
  function sniff(head) {
    const h = i => head[i];
    if (h(0) === 0x89 && h(1) === 0x50 && h(2) === 0x4E && h(3) === 0x47) return 'png';
    if (h(0) === 0xFF && h(1) === 0xD8 && h(2) === 0xFF) return 'jpg';
    if (h(0) === 0x52 && h(1) === 0x49 && h(2) === 0x46 && h(3) === 0x46 && h(8) === 0x57 && h(9) === 0x45 && h(10) === 0x42 && h(11) === 0x50) return 'webp';
    return null;
  }
  function sanitizeSvg(text) {
    if (!window.DOMPurify) throw new Error('تعذّر تحميل أداة تنظيف SVG. تأكد من الإنترنت وأعد المحاولة.');
    const clean = DOMPurify.sanitize(text, {
      USE_PROFILES: { svg: true, svgFilters: true },
      FORBID_TAGS: ['script', 'foreignObject', 'iframe', 'object', 'embed', 'audio', 'video', 'animate', 'set', 'animateTransform', 'animateMotion'],
      FORBID_ATTR: ['onload', 'onclick', 'onerror'],
      ADD_ATTR: ['viewBox', 'preserveAspectRatio']
    });
    const doc = new DOMParser().parseFromString(clean, 'image/svg+xml');
    const root = doc.documentElement;
    if (!root || root.nodeName.toLowerCase() !== 'svg' || doc.querySelector('parsererror')) throw new Error('ملف SVG غير صالح.');
    if (!root.getAttribute('xmlns')) root.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    let w = parseFloat(root.getAttribute('width')), h = parseFloat(root.getAttribute('height'));
    const vb = (root.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
    if ((!w || !h || /%/.test(root.getAttribute('width') || '')) && vb.length === 4 && vb[2] > 0 && vb[3] > 0) { w = vb[2]; h = vb[3]; }
    if (!w || !h) throw new Error('الـ SVG يحتاج viewBox أو width/height.');
    if (vb.length !== 4 || !(vb[2] > 0)) root.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
    root.setAttribute('width', String(w)); root.setAttribute('height', String(h));
    return { text: new XMLSerializer().serializeToString(root), w: Math.round(w), h: Math.round(h) };
  }
  /* كل صورة بتروح للريبو بتتضغط قبل الرفع: أكبر ضلع 2500 (أكبر إطار عندنا 2500)
     وإعادة ترميز webp. الصورة اللي مابتكسبش حاجة بتفضل زي ما هي. */
  const MAX_EDGE = 2500;
  /* 0.95 بدل 0.9: الإطارات فيها خطوط رفيعة ومساحات فاتحة، والضغط الأقل كان
     بيسيب هالات باهتة على الحواف. */
  const WEBP_QUALITY = 0.95;

  async function shrinkToWebp(blob, maxEdge = MAX_EDGE, quality = WEBP_QUALITY) {
    const url = URL.createObjectURL(blob);
    try {
      const im = await new Promise((res, rej) => {
        const i = new Image();
        i.onload = () => res(i);
        i.onerror = () => rej(new Error('تعذّر قراءة الصورة.'));
        i.src = url;
      });
      const w0 = im.naturalWidth, h0 = im.naturalHeight;
      if (!w0 || !h0) return { blob, w: w0, h: h0, ext: null };
      const k = Math.min(1, maxEdge / Math.max(w0, h0));
      const w = Math.max(1, Math.round(w0 * k)), h = Math.max(1, Math.round(h0 * k));
      const canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(im, 0, 0, w, h);
      const webp = await new Promise(res => canvas.toBlob(res, 'image/webp', quality));
      if (!webp) return { blob, w: w0, h: h0, ext: null };
      /* تصميم مسطّح بخطوط رفيعة وشفافية بيطلع أنضف PNG، فلو المصدر PNG والفرق في
         الحجم مش كبير بنرفع PNG بدل webp. */
      let out = webp, ext = 'webp';
      if (String(blob.type || '') === 'image/png') {
        const png = await new Promise(res => canvas.toBlob(res, 'image/png'));
        if (png && png.size <= Math.max(webp.size * 1.8, webp.size + 80000)) { out = png; ext = 'png'; }
      }
      if (k === 1 && out.size >= blob.size) return { blob, w: w0, h: h0, ext: null };
      return { blob: out, w, h, ext };
    } finally { URL.revokeObjectURL(url); }
  }

  async function prepareImage(file) {
    const name = (file.name || '').toLowerCase();
    let ext = name.includes('.') ? name.split('.').pop() : '';
    if (ext === 'jpeg') ext = 'jpg';
    if (ext === 'tif') ext = 'tiff';
    if (['psd', 'psb', 'tiff'].includes(ext)) {
      const imp = window.Importers || (typeof Importers !== 'undefined' ? Importers : null);
      if (!imp || typeof imp.importFile !== 'function') throw new Error('وحدة استيراد PSD/TIFF لم تُحمَّل بعد. أعد تحميل الصفحة ثم جرّب مرة أخرى.');
      const imported = await imp.importFile(file);   // يرجع PNG جاهز، أو null لو أُلغي
      if (!imported) return imported;
      const shrunk = await shrinkToWebp(imported.blob);
      return { ...imported, blob: shrunk.blob, ext: shrunk.ext || imported.ext, w: shrunk.w || imported.w, h: shrunk.h || imported.h, size: shrunk.blob.size };
    }
    if (!['png', 'svg', 'webp', 'jpg'].includes(ext)) throw new Error('الصيغة غير مدعومة — ارفع PNG أو SVG أو WEBP أو JPG أو PSD/PSB أو TIFF.');
    if (file.size > MAX_IMG) throw new Error('حجم الصورة أكبر من 45MB. صغّرها أو صدّرها بدقة أقل ثم أعد المحاولة.');
    if (ext === 'svg') {
      const s = sanitizeSvg(await file.text());
      const blob = new Blob([s.text], { type: 'image/svg+xml' });
      return { blob, ext, w: s.w, h: s.h, size: blob.size };
    }
    const real = sniff(await readHead(file, 16));
    if (real !== ext) throw new Error('محتوى الملف لا يطابق امتداده (' + ext.toUpperCase() + ').');
    const url = URL.createObjectURL(file);
    try {
      const dims = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res({ w: im.naturalWidth, h: im.naturalHeight }); im.onerror = () => rej(new Error('تعذّر قراءة الصورة.')); im.src = url; });
      const shrunk = await shrinkToWebp(file);
      return { blob: shrunk.blob, ext: shrunk.ext || ext, w: shrunk.w || dims.w, h: shrunk.h || dims.h, size: shrunk.blob.size, originalSize: file.size };
    } finally { URL.revokeObjectURL(url); }
  }

  /* فتحة الصورة = أكبر مساحة شفافة في التصميم نفسه، بشرط إنها ما تلمسش حدود
     الصورة (الشفافية حوالين التصميم مش فتحة). كده الصورة ما تعدّيش على الزخرفة
     لما المستطيل المحفوظ يبقى أكبر من الفتحة الحقيقية. */
  async function derivePhotoArea(blob) {
    try {
      const url = URL.createObjectURL(blob);
      const im = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
      const k = Math.min(1, 320 / Math.max(im.naturalWidth, im.naturalHeight));
      const w = Math.max(1, Math.round(im.naturalWidth * k)), h = Math.max(1, Math.round(im.naturalHeight * k));
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      const ctx = cv.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(im, 0, 0, w, h);
      URL.revokeObjectURL(url);
      const data = ctx.getImageData(0, 0, w, h).data;
      const clear = (x, y) => data[(y * w + x) * 4 + 3] < 8;
      const seen = new Uint8Array(w * h);
      let best = null;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        if (!clear(x, y) || seen[y * w + x]) continue;
        const stack = [y * w + x]; seen[y * w + x] = 1;
        let n = 0, x0 = x, x1 = x, y0 = y, y1 = y;
        while (stack.length) {
          const p = stack.pop(), px = p % w, py = (p - px) / w;
          n++;
          if (px < x0) x0 = px; if (px > x1) x1 = px; if (py < y0) y0 = py; if (py > y1) y1 = py;
          const nb = [py > 0 ? p - w : -1, py < h - 1 ? p + w : -1, px > 0 ? p - 1 : -1, px < w - 1 ? p + 1 : -1];
          for (const q of nb) if (q >= 0 && !seen[q] && clear(q % w, (q - q % w) / w)) { seen[q] = 1; stack.push(q); }
        }
        const touches = x0 === 0 || y0 === 0 || x1 === w - 1 || y1 === h - 1;
        if (!touches && (!best || n > best.n)) best = { n, x0, y0, x1, y1 };
      }
      if (!best) return null;
      const back = 1 / k;
      return {
        x: Math.round(best.x0 * back), y: Math.round(best.y0 * back),
        width: Math.max(8, Math.round((best.x1 - best.x0 + 1) * back)),
        height: Math.max(8, Math.round((best.y1 - best.y0 + 1) * back))
      };
    } catch (e) { return null; }
  }

  async function onFrameImagePicked(e) {
    const file = e.target.files[0]; if (!file) return;
    try {
      /* الحجم بيتقاس بعد الضغط مش قبله: صورة موبايل 8 ميجا بتطلع webp نص ميجا،
         فمفيش سبب نرفضها وهي لسه على حالها. */
      const cap = await Api.capabilities().catch(() => null);
      const prep = await prepareImage(file);
      if (!prep) { e.target.value = ''; return; }
      if (cap && cap.maxBytes && prep.blob.size > cap.maxBytes) {
        throw new Error('too_large_' + Math.round(cap.maxBytes / 1048576));
      }
      if (pending) URL.revokeObjectURL(pending.url);
      pending = { ...prep, url: URL.createObjectURL(prep.blob) };
      if (isDraft || !current.imagePath) { $('fW').value = prep.w; $('fH').value = prep.h; }
      if (prep.photoArea) {
        $('pX').value = prep.photoArea.x; $('pY').value = prep.photoArea.y; $('pW').value = prep.photoArea.width; $('pH').value = prep.photoArea.height;
        photoAreaAuto = true;
        toast('تم ضبط منطقة الصورة من طبقة «' + (prep.photoName || '') + '».', 'success');
      } else {
        const hole = await derivePhotoArea(prep.blob);
        if (hole) {
          $('pX').value = hole.x; $('pY').value = hole.y; $('pW').value = hole.width; $('pH').value = hole.height;
          photoAreaAuto = true;
          toast('فتحة الصورة اتظبطت من المساحة الشفافة في التصميم — تقدر تعدّلها لو عايز.', 'success', 6000);
        }
      }
      if (prep.note) toast(prep.note, 'info', 8000);
      markDirty(); updateImageInfo(); drawPreview();
      e.target.value = '';   // يسمح باختيار الملف نفسه مرة أخرى بعد التعديل
    } catch (err) { toast(errText(err), 'error'); e.target.value = ''; }
  }

  /* ======================================================
     حفظ / نسخ / حذف
     ====================================================== */
  function validate(f) {
    if (!f.name) return 'اسم الإطار مطلوب.';
    if (!ID_RE.test(f.id)) return 'المعرّف (id): حروف إنجليزية صغيرة وأرقام وشرطة فقط (2–63 حرفاً).';
    if (frames.some(x => x.id === f.id && (isDraft || x.id !== current.id))) return 'المعرّف مستخدم لإطار آخر.';
    if (!pending && !current.imagePath) return 'ارفع صورة الإطار أولاً.';
    const keys = Object.keys(f.text);
    if (keys.some(k => !KEY_RE.test(k))) return 'مفاتيح النصوص: حروف إنجليزية وأرقام و _ - فقط.';
    if (document.querySelectorAll('#textsContainer [data-field="key"]').length !== keys.length) return 'مفتاح نص مكرر أو فارغ.';
    if (f.stickers.some(s => !s.imagePath)) return 'أحد الملصقات بلا صورة — ارفع صورته أو احذفه.';
    return '';
  }

  async function saveFrame(e) {
    e.preventDefault();
    const f = collectForm(); if (!f) return;
    const bad = validate(f); if (bad) { toast(bad, 'error'); return; }
    const btn = $('btnSave'); btn.disabled = true;
    const oldPath = current.imagePath || ''; let newPath = null;
    const previous = current;
    try {
      if (pending) {
        newPath = await Api.uploadImage(pending.blob, pending.ext);
        f.imagePath = newPath;
        f.image = Api.imageUrl(newPath);
        f.fileId = Api.fileIdFor(newPath);
        /* نسخة 480px لكروت قائمة الإطارات: الكارت ~150px والملف الكامل 1080px */
        try {
          const t = await shrinkToWebp(pending.blob, 480, 0.85);
          f.imageThumb = await Api.uploadImage(t.blob, t.ext || 'webp');
        } catch (e) { f.imageThumb = ''; }
      } else {
        f.imagePath = oldPath;
        f.image = (current && current.image) || oldPath;
        f.fileId = (current && current.fileId) || null;
        f.imageThumb = (current && current.imageThumb) || '';
      }
      if (isDraft) await Api.insertFrame(f); else await Api.updateFrame(previous.id, f);
    } catch (err) {
      if (newPath) Api.removeImages([newPath]).catch(() => { });
      toast('تعذّر الحفظ: ' + errText(err), 'error'); btn.disabled = false; return;
    }
    // تنظيف الملفات التي لم تعد مستخدمة
    const keep = new Set([f.imagePath, f.imageThumb, ...f.stickers.map(s => s.imagePath)]);
    const drop = new Set();
    if (newPath && oldPath && oldPath !== newPath) drop.add(oldPath);
    if (previous.imageThumb && previous.imageThumb !== f.imageThumb) drop.add(previous.imageThumb);
    (previous.stickers || []).forEach(s => { if (s.imagePath && !keep.has(s.imagePath)) drop.add(s.imagePath); });
    sessionUploaded.forEach(p => { if (!keep.has(p)) drop.add(p); });
    sessionUploaded.clear();
    if (drop.size) Api.removeImages([...drop]).catch(() => { });
    if (pending) { URL.revokeObjectURL(pending.url); pending = null; }
    dirty = false; btn.disabled = false;
    toast('تم الحفظ — الإطار ' + (f.visibility === 'public' ? 'ظاهر للجميع' : 'خاص (برابطه السري فقط)'), 'success');
    await loadFrames(f.id);
  }

  async function duplicateFrame() {
    if (!current || isDraft) { toast('احفظ الإطار أولاً ثم انسخه.', 'info'); return; }
    if (dirty && !confirm('سيتم نسخ النسخة المحفوظة (بدون تعديلاتك الحالية). متابعة؟')) return;
    const btn = $('btnDuplicate'); btn.disabled = true;
    const copies = [];
    try {
      const src = frames.find(x => x.id === current.id);
      const copy = JSON.parse(JSON.stringify(src));
      let id = src.id + '-copy', n = 2; while (frames.some(x => x.id === id)) id = src.id + '-copy' + n++;
      copy.id = id; copy.name = src.name + ' (نسخة)';
      copy.visibility = 'private';
      copy.id = randomId();
      const cp = async p => { const np = await Api.copyImage(p); copies.push(np); return np; };
      const setImg = (target, path) => { target.imagePath = path; target.image = Api.imageUrl(path); target.fileId = Api.fileIdFor(path); };
      setImg(copy, await cp(src.imagePath));
      for (const st of copy.stickers) setImg(st, await cp(st.imagePath));
      await Api.insertFrame(copy);
      toast('تم إنشاء نسخة (خاصة افتراضياً — غيّر الخصوصية متى شئت).', 'success');
      await loadFrames(copy.id);
    } catch (err) {
      if (copies.length) Api.removeImages(copies).catch(() => { });
      toast('تعذّر النسخ: ' + errText(err), 'error');
    } finally { btn.disabled = false; }
  }

  async function deleteFrame(confirmed) {
    if (!current) return;
    if (isDraft) { if (confirm('تجاهل هذا الإطار الجديد؟')) { dirty = false; await loadFrames(); } return; }
    if (!confirmed) return;
    const paths = [current.imagePath, ...(current.stickers || []).map(s => s.imagePath)];
    try { await Api.deleteFrame(current.id); } catch (err) { toast('تعذّر الحذف: ' + errText(err), 'error'); return; }
    Api.removeImages(paths).catch(() => { });
    dirty = false; toast('تم الحذف', 'info'); await loadFrames();
  }

  function newFrame() {
    if (dirty && !confirm('لديك تعديلات غير محفوظة. تجاهلها وإنشاء إطار جديد؟')) return;
    const id = 'frame-' + Date.now().toString(36).slice(-5);
    current = {
      id, name: 'إطار جديد', visibility: 'public', imagePath: '', image: '',
      canvasWidth: 2500, canvasHeight: 2500, photoArea: { x: 877, y: 881, width: 748, height: 748 },
      textColors: ['#FFFFFF', '#FBAE42'], colorPolicy: 'all', textSizePolicy: 'open',
      text: { name: { x: 1250, y: 1873, fontSize: 72, fontWeight: 'bold', color: '#FFFFFF', align: 'center', label: 'الاسم', placeholder: 'أدخل اسمك' } },
      stickers: [], layerOrder: undefined, layerHidden: [], layerLocked: [], sortOrder: 0
    };
    isDraft = true; pending = null; dirty = true;
    layerBaseImage = null;
    $('emptyState').hidden = true; $('frameForm').hidden = false;
    fillForm(current); renderList(); drawPreview();
    loadShares();
  }

  /* ======================================================
     زر خطر من خطوتين
     أول ضغطة بتسلّح الزرار (is-armed + نص "تأكيد")، والتانية بتنفّذ.
     أي ضغطة بره، أو Escape، أو 6 ثواني سكوت بيلغوا التسلّح.
     ====================================================== */
  let armedAction = null;

  function disarmArmed() {
    if (!armedAction) return;
    clearTimeout(armedAction.timer);
    armedAction.btn.classList.remove('is-armed');
    armedAction.btn.textContent = armedAction.label;
    armedAction = null;
  }

  function armConfirm(btn, armedLabel, run) {
    if (!btn) return;
    if (armedAction && armedAction.btn === btn) { disarmArmed(); run(); return; }
    disarmArmed();
    const label = btn.textContent;
    btn.classList.add('is-armed');
    btn.textContent = armedLabel;
    armedAction = { btn, label, timer: setTimeout(disarmArmed, 6000) };
    const off = (ev) => {
      if (ev.type === 'keydown' && ev.key !== 'Escape') return;
      if (ev.type === 'click' && btn.contains(ev.target)) return;
      disarmArmed();
      document.removeEventListener('click', off, true);
      document.removeEventListener('keydown', off, true);
    };
    setTimeout(() => {
      document.addEventListener('click', off, true);
      document.addEventListener('keydown', off, true);
    }, 0);
  }

  /* ======================================================
     الحسابات والأدوار
     ====================================================== */
  async function loadAccounts() {
    const body = $('accountsBody'); body.textContent = '';
    let data;
    try { data = await Api.listUsers(); } catch (e) { toast(errText(e), 'error'); return; }
    if (!data.users.length) {
      const tr = document.createElement('tr');
      const td = document.createElement('td'); td.colSpan = 5; td.textContent = 'لا يوجد حسابات بعد.';
      tr.appendChild(td); body.appendChild(tr);
    }
    data.users.forEach(u => {
      const mine = u.id === data.me;
      const tr = document.createElement('tr');
      const td = t => { const c = document.createElement('td'); if (t != null) c.textContent = t; return c; };

      const tdName = td(u.display_name || '—');
      const tdMail = td(u.email); tdMail.dir = 'ltr'; tdMail.style.textAlign = 'right';

      const tdRole = document.createElement('td');
      const sel = document.createElement('select');
      sel.className = 'input input--sm';
      (data.roles || ['viewer', 'creator', 'admin']).forEach(r => {
        const o = document.createElement('option'); o.value = r; o.textContent = ROLE_LABEL[r] || r;
        if (r === u.role) o.selected = true; sel.appendChild(o);
      });
      sel.disabled = mine;
      sel.addEventListener('change', () => accAction({ action: 'set_role', id: u.id, role: sel.value }, 'تم تغيير الدور'));
      tdRole.appendChild(sel);

      const tdState = document.createElement('td');
      const badge = document.createElement('span');
      badge.className = 'badge ' + (u.active ? 'badge--public' : 'badge--private');
      badge.textContent = u.active ? 'نشِط' : 'معطّل';
      tdState.appendChild(badge);

      const tdAct = document.createElement('td'); tdAct.className = 'acc-actions';
      const mk = (txt, cls, fn, disabled) => {
        const x = document.createElement('button');
        x.type = 'button'; x.className = 'btn btn--sm ' + cls; x.textContent = txt; x.disabled = !!disabled;
        x.addEventListener('click', fn); tdAct.appendChild(x); return x;
      };
      mk(u.active ? 'تعطيل' : 'تفعيل', 'btn--ghost', () => accAction({ action: 'set_active', id: u.id, active: !u.active }, u.active ? 'تم التعطيل' : 'تم التفعيل'), mine);
      mk('كلمة مرور', 'btn--ghost', () => {
        const pw = prompt('كلمة المرور الجديدة لـ ' + u.email + ' (10 أحرف على الأقل):');
        if (pw) accAction({ action: 'reset_password', id: u.id, password: pw }, 'تم تغيير كلمة المرور');
      });
      mk('حذف', 'btn--danger', ev => armConfirm(ev.currentTarget, 'تأكيد الحذف', () => accAction({ action: 'delete', id: u.id }, 'تم حذف الحساب')), mine);

      tr.append(tdName, tdMail, tdRole, tdState, tdAct);
      body.appendChild(tr);
    });
    await loadRequests();
  }

  async function accAction(payload, okMsg) {
    try { await Api.adminUsers(payload); toast(okMsg, 'success'); }
    catch (e) { toast(errText(e), 'error'); }
    await loadAccounts();
  }

  async function loadRequests() {
    const body = $('requestsBody');
    if (!body) return;
    body.textContent = '';
    let data;
    try { data = await Api.listCreatorRequests(); } catch (e) { return; }
    const badge = $('requestsCount');
    if (badge) { badge.textContent = data.pending ? String(data.pending) : ''; badge.hidden = !data.pending; }
    if (!data.requests.length) {
      const tr = document.createElement('tr');
      const td = document.createElement('td'); td.colSpan = 5; td.textContent = 'مفيش طلبات دلوقتي.';
      tr.appendChild(td); body.appendChild(tr); return;
    }
    data.requests.forEach(r => {
      const tr = document.createElement('tr');
      const td = t => { const c = document.createElement('td'); if (t != null) c.textContent = t; return c; };
      const tdMail = td(r.email); tdMail.dir = 'ltr'; tdMail.style.textAlign = 'right';
      const state = { pending: 'قيد الانتظار', approved: 'مقبول', rejected: 'مرفوض' }[r.status] || r.status;
      const tdAct = document.createElement('td'); tdAct.className = 'acc-actions';
      if (r.status === 'pending') {
        const ok = document.createElement('button');
        ok.type = 'button'; ok.className = 'btn btn--sm btn--amber'; ok.textContent = 'قبول';
        ok.addEventListener('click', () => decideRequest(r.id, 'approve'));
        const no = document.createElement('button');
        no.type = 'button'; no.className = 'btn btn--sm btn--ghost'; no.textContent = 'رفض';
        no.addEventListener('click', () => decideRequest(r.id, 'reject'));
        tdAct.append(ok, no);
      }
      tr.append(td(r.display_name || '—'), tdMail, td(r.note || '—'), td(state), tdAct);
      body.appendChild(tr);
    });
  }

  async function decideRequest(id, action) {
    try {
      await Api.decideCreatorRequest({ id, action });
      toast(action === 'approve' ? 'تم قبول الطلب وترقية الحساب لمنشئ' : 'تم رفض الطلب', 'success');
    } catch (e) { toast(errText(e), 'error'); }
    await loadAccounts();
  }

  async function createAccount(e) {
    e.preventDefault();
    const btn = $('btnCreateAcc'); btn.disabled = true;
    try {
      await Api.adminUsers({
        action: 'create',
        email: $('accEmail').value.trim(),
        display_name: $('accName').value.trim(),
        password: $('accPass').value,
        role: $('accRole').value
      });
      toast('تم إنشاء الحساب. سلّم كلمة المرور لصاحبه بطريقة آمنة.', 'success', 6000);
      $('accountForm').reset();
      await loadAccounts();
    } catch (err) { toast(errText(err), 'error'); }
    finally { btn.disabled = false; }
  }

  function genPassword() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%';
    const b = new Uint32Array(16); crypto.getRandomValues(b);
    return [...b].map(n => chars[n % chars.length]).join('');
  }

  /* ======================================================
     طبقات الإطار
     كل طبقة أصل لوحدها، والدور بيقول للمحرر إيه هي.
     ====================================================== */
  let frameLayers = [];
  let photoAreaAuto = false;   // الفتحة محسوبة من شفافية التصميم، مش مكتوبة بإيد

  const LAYER_ROLES = [
    { value: 'art', label: 'رسم' },
    { value: 'photo', label: 'فتحة الصورة' },
    { value: 'text', label: 'نص' }
  ];

  function layerIdFrom(name, taken) {
    let base = String(name || 'layer').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24) || 'layer';
    let id = base, n = 1;
    while (taken.has(id)) id = base + '-' + (++n);
    return id;
  }

  async function blobToLayer(blob, name, box) {
    const ext = blob && blob.type === 'image/svg+xml' ? 'svg' : 'png';
    const path = await uploadLayerAsset(blob, ext);
    return {
      id: layerIdFrom(name, new Set(frameLayers.map(l => l.id))),
      name: String(name || 'طبقة').slice(0, 60),
      asset: path,
      role: 'art',
      x: Math.round(box.x), y: Math.round(box.y),
      w: Math.round(box.w), h: Math.round(box.h)
    };
  }

  async function uploadLayerAsset(blob, ext) {
    const caps = await Api.capabilities();
    if (blob.size <= caps.maxBytes) return Api.uploadImage(blob, ext);
    if (ext === 'svg') throw new Error('payload_too_large');
    const image = await createImageBitmap(blob);
    try {
      let scale = 1;
      for (let attempt = 0; attempt < 7; attempt++) {
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));
        const ctx = canvas.getContext('2d'); ctx.imageSmoothingQuality = 'high'; ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
        const compact = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', 0.97));
        if (compact && compact.size <= caps.maxBytes) return Api.uploadImage(compact, 'webp');
        scale *= 0.88;
      }
    } finally { image.close(); }
    throw new Error('payload_too_large');
  }

  async function importEditableLayers(file) {
    if (!file) return;
    const input = $('stickerLayerFile');
    const button = $('btnImportStickerLayers');
    if (button) { button.disabled = true; button.textContent = 'جارٍ استيراد الطبقات…'; }
    try {
      const out = await Importers.importLayers(file);
      if (!out || !out.layers || !out.layers.length) return;
      const W = +$('fW').value || 2500, H = +$('fH').value || 2500;
      const scale = Math.min(W / (out.width || W), H / (out.height || H), 1);
      const offX = (W - (out.width || W) * scale) / 2, offY = (H - (out.height || H) * scale) / 2;
      const remaining = Math.max(0, 24 - document.querySelectorAll('#stickersBox [data-sid]').length);
      if (!remaining) throw new Error('حد 24 طبقة ملصق. امسح طبقة قبل الإضافة.');
      const leaves = out.layers.slice(0, remaining);
      for (let i = 0; i < leaves.length; i++) {
        const leaf = leaves[i];
        let blob = leaf.blob;
        if (!blob && leaf.canvas) blob = await new Promise(resolve => leaf.canvas.toBlob(resolve, 'image/png'));
        if (!blob) continue;
        const ext = leaf.ext || (blob.type === 'image/svg+xml' ? 'svg' : 'png');
        const path = await uploadLayerAsset(blob, ext);
        sessionUploaded.add(path);
        const dims = { x: Math.round(offX + (leaf.x || 0) * scale), y: Math.round(offY + (leaf.y || 0) * scale), w: Math.max(1, Math.round((leaf.w || out.width) * scale)), h: Math.max(1, Math.round((leaf.h || out.height) * scale)) };
        const sticker = { id: 'sticker_' + Date.now().toString(36).slice(-5) + '_' + i, name: String(leaf.name || ('طبقة ' + (i + 1))).slice(0, 60), imagePath: path, image: Api.imageUrl(path), opacity: Number.isFinite(+leaf.opacity) ? +leaf.opacity : 1, blendMode: leaf.blendMode || 'source-over', ...dims };
        if (leaf.visible === false) hiddenLayers.push(sticker.id);
        $('stickersBox').appendChild(createStickerRow(sticker));
      }
      refreshLayers(); markDirty(); drawPreview();
      toast('اتضافت ' + leaves.length + ' طبقة مستقلة بجودتها الأصلية. حرّك كل طبقة من المعاينة أو من إعداداتها.', 'success', 7000);
    } catch (error) { toast(errText(error), 'error', 8000); }
    finally { if (button) { button.disabled = false; button.textContent = 'استيراد PSD / TIFF / SVG كطبقات قابلة للتحريك'; } if (input) input.value = ''; }
  }

  async function composeLayerPreview() {
    const W = +$('fW').value || 2500, H = +$('fH').value || 2500;
    const art = frameLayers.filter(l => l.role === 'art' && l.asset);
    if (!art.length) return null;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const ctx = c.getContext('2d');
    for (const l of art) {
      const img = await new Promise(res => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => res(i); i.onerror = () => res(null); i.src = Api.imageUrl(l.asset); });
      if (img) ctx.drawImage(img, l.x, l.y, l.w, l.h);
    }
    const blob = await new Promise(r => c.toBlob(r, 'image/webp', 0.9));
    if (!blob) return null;
    return await Api.uploadImage(blob, 'webp');
  }

  let importingLayers = false;
  async function importLayersFrom(files) {
    const list = [...files];
    if (!list.length) return;
    /* ملف واحد بيتحوّل لعدة طبقات، واختيار الملف تاني أثناء الاستيراد بيكرّر الطبقات كلها */
    if (importingLayers) return;
    importingLayers = true;
    if (frameLayers.length >= 12) { toast('الحد 12 طبقة. امسح طبقة الأول.', 'error'); return; }
    const W = +$('fW').value || 2500, H = +$('fH').value || 2500;
    const btn = $('btnImportLayers'); btn.disabled = true;
    try {
      const isPsd = list.length === 1 && /\.(psd|psb)$/i.test(list[0].name);
      if (isPsd) {
        const out = await Importers.importLayers(list[0]);
        const scale = Math.min(W / (out.width || W), H / (out.height || H), 1);
        const room = Math.max(0, 12 - frameLayers.length);
        const picked = out.layers.slice(0, room);
        if (out.layers.length > room) toast('الملف فيه ' + out.layers.length + ' طبقة، هيتاخد ' + room + ' بس (حد 12).', 'info', 8000);
        for (const leaf of picked) {
          const c = document.createElement('canvas');
          c.width = Math.max(1, Math.round(leaf.w * scale));
          c.height = Math.max(1, Math.round(leaf.h * scale));
          c.getContext('2d').drawImage(leaf.canvas, 0, 0, c.width, c.height);
          const blob = await new Promise(r => c.toBlob(r, 'image/png'));
          frameLayers.push(await blobToLayer(blob, leaf.name, {
            x: leaf.x * scale, y: leaf.y * scale, w: leaf.w * scale, h: leaf.h * scale
          }));
        }
      } else {
        for (const file of list) {
          if (frameLayers.length >= 12) { toast('الحد 12 طبقة.', 'info'); break; }
          const prep = await prepareImage(file);
          if (!prep) continue;
          const k = Math.min(W / prep.w, H / prep.h, 1);
          frameLayers.push(await blobToLayer(prep.blob, (file.name || 'طبقة').replace(/\.[^.]+$/, ''), {
            x: (W - prep.w * k) / 2, y: (H - prep.h * k) / 2, w: prep.w * k, h: prep.h * k
          }));
        }
      }
      renderLayersMap();
      markDirty(); drawPreview();
      toast('اتضافت ' + frameLayers.length + ' طبقة. حدّد فتحة الصورة.', 'success', 6000);
      try {
        const flat = await composeLayerPreview();
        if (flat) { current.imagePath = flat; current.image = Api.imageUrl(flat); }
      } catch (e) { /* القائمة تقدر تستغنى عن الصورة المسطحة */ }
    } catch (e) { toast(errText(e), 'error', 8000); }
    finally { importingLayers = false; btn.disabled = false; $('layerFiles').value = ''; }
  }

  function renderLayersMap() {
    const box = $('layersMap');
    if (!box) return;
    box.textContent = '';
    const badge = $('layersCountBadge');
    if (badge) { badge.textContent = frameLayers.length ? frameLayers.length + ' / 12' : ''; badge.hidden = !frameLayers.length; }
    if (!frameLayers.length) {
      const p = document.createElement('p');
      p.className = 'admin-hint';
      p.textContent = 'مفيش طبقات. الإطار ده بيتعامل كصورة واحدة مسطحة زي الأول.';
      box.appendChild(p);
      return;
    }
    const photos = frameLayers.filter(l => l.role === 'photo').length;
    if (photos !== 1) {
      const warn = document.createElement('p');
      warn.className = 'admin-hint admin-hint--warn';
      warn.textContent = photos === 0 ? 'لازم تحدد طبقة واحدة كفتحة صورة، وإلا الإطار مش هيتنشر.'
                                      : 'فيه أكتر من فتحة صورة — سيب واحدة بس.';
      box.appendChild(warn);
    }
    frameLayers.forEach((l, i) => {
      const row = document.createElement('div');
      row.className = 'layer-row';
      row.dataset.lid = l.id;

      const thumb = document.createElement('img');
      thumb.className = 'layer-row__thumb';
      thumb.src = l.asset ? Api.imageUrl(l.asset) : '';
      thumb.alt = '';

      const name = document.createElement('input');
      name.className = 'input input--inline';
      name.value = l.name;
      name.maxLength = 60;
      name.setAttribute('aria-label', 'اسم الطبقة');
      name.addEventListener('input', () => { l.name = name.value; markDirty(); });

      const role = document.createElement('select');
      role.className = 'input';
      role.setAttribute('aria-label', 'دور الطبقة');
      LAYER_ROLES.forEach(r => {
        const o = document.createElement('option');
        o.value = r.value; o.textContent = r.label;
        if (r.value === l.role) o.selected = true;
        role.appendChild(o);
      });
      role.addEventListener('change', () => {
        l.role = role.value;
        if (l.role === 'photo') {
          /* فتحة واحدة بس: أي فتحة تانية بترجع رسم */
          frameLayers.forEach(o => { if (o !== l && o.role === 'photo') o.role = 'art'; });
        }
        if (l.role === 'text' && !l.textKey) {
          const keys = Object.keys(collectForm(true).text || {});
          l.textKey = keys[0] || 'name';
        }
        renderLayersMap(); markDirty(); drawPreview();
      });

      const box4 = document.createElement('div');
      box4.className = 'layer-row__box';
      [['x', 'X'], ['y', 'Y'], ['w', 'عرض'], ['h', 'ارتفاع']].forEach(([k, lab]) => {
        const wrap = document.createElement('label');
        wrap.className = 'layer-row__num';
        wrap.textContent = lab;
        const inp = document.createElement('input');
        inp.type = 'number'; inp.className = 'input'; inp.value = Math.round(l[k]);
        inp.addEventListener('input', () => { l[k] = +inp.value || 0; markDirty(); drawPreview(); });
        wrap.appendChild(inp);
        box4.appendChild(wrap);
      });

      const actions = document.createElement('div');
      actions.className = 'layer-row__act';
      const mk = (txt, fn, disabled) => {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'btn btn--ghost btn--sm'; b.textContent = txt; b.disabled = !!disabled;
        b.addEventListener('click', fn); actions.appendChild(b);
      };
      mk('↑', () => { if (i > 0) { [frameLayers[i - 1], frameLayers[i]] = [frameLayers[i], frameLayers[i - 1]]; renderLayersMap(); markDirty(); drawPreview(); } }, i === 0);
      mk('↓', () => { if (i < frameLayers.length - 1) { [frameLayers[i + 1], frameLayers[i]] = [frameLayers[i], frameLayers[i + 1]]; renderLayersMap(); markDirty(); drawPreview(); } }, i === frameLayers.length - 1);
      if (l.role === 'art' && l.asset) mk('تحويل لملصق متحرك', async () => {
        const sticker = { id: 'sticker_' + Date.now().toString(36).slice(-5), name: l.name || 'ملصق', imagePath: l.asset, image: Api.imageUrl(l.asset), x: l.x, y: l.y, w: l.w, h: l.h };
        frameLayers.splice(i, 1);
        $('stickersBox').appendChild(createStickerRow(sticker));
        renderLayersMap();
        try {
          const flat = await composeLayerPreview();
          if (flat) { current.imagePath = flat; current.image = Api.imageUrl(flat); }
          else if (layerBaseImage) { current.imagePath = layerBaseImage.imagePath; current.image = layerBaseImage.image; }
        } catch (_) { /* the old preview remains usable */ }
        refreshLayers(); markDirty(); drawPreview();
        toast('الطبقة بقت ملصق قابل للتحريك وتغيير الحجم.', 'success');
      });
      mk('حذف', () => { frameLayers.splice(i, 1); renderLayersMap(); markDirty(); drawPreview(); });

      let textKeySel = null;
      if (l.role === 'text') {
        textKeySel = document.createElement('select');
        textKeySel.className = 'input';
        textKeySel.setAttribute('aria-label', 'مفتاح النص');
        const keys = Object.keys(collectForm(true).text || {});
        (keys.length ? keys : ['name']).forEach(k => {
          const o = document.createElement('option'); o.value = k; o.textContent = k;
          if (k === l.textKey) o.selected = true;
          textKeySel.appendChild(o);
        });
        textKeySel.addEventListener('change', () => { l.textKey = textKeySel.value; markDirty(); });
      }

      row.append(thumb, name, role);
      if (textKeySel) row.appendChild(textKeySel);
      row.append(box4, actions);
      box.appendChild(row);
    });
  }

  /* ======================================================
     روابط المشاركة
     ====================================================== */
  function fmtDate(iso) {
    if (!iso) return '—';
    try { return new Date(iso).toLocaleDateString('ar-EG', { year: 'numeric', month: 'short', day: 'numeric' }); }
    catch (e) { return String(iso).slice(0, 10); }
  }

  async function loadShares() {
    const card = $('shareCard');
    if (!card) return;
    if (!current || isDraft) { card.hidden = true; return; }
    card.hidden = false;
    $('shareNew').hidden = true;
    const body = $('sharesBody'); body.textContent = '';
    const state = $('shareState');
    state.textContent = 'جارٍ التحميل…';
    let links = [];
    try { links = await Api.listShareLinks(current.id); } catch (e) { state.textContent = errText(e); return; }

    state.textContent = current.approved === false
      ? 'الإطار ده لسه ما اتعتمدش، فمينفعش يتشارك.'
      : 'كل رابط بيشتغل لوحده: تقدر تلغيه في أي وقت، والاستخدام بيتسجل بالاسم والتاريخ.';
    $('btnCreateShare').disabled = current.approved === false;

    if (!links.length) {
      const tr = document.createElement('tr');
      const td = document.createElement('td'); td.colSpan = 6; td.textContent = 'مفيش روابط لسه.';
      tr.appendChild(td); body.appendChild(tr); return;
    }
    links.forEach(l => {
      const tr = document.createElement('tr');
      const td = t => { const c = document.createElement('td'); if (t != null) c.textContent = t; return c; };
      const dead = !!l.revoked_at || (l.expires_at && l.expires_at <= new Date().toISOString());
      const label = td((l.label || 'بدون اسم') + (l.revoked_at ? ' (ملغي)' : dead ? ' (منتهي)' : ''));
      const uses = td(String(l.uses) + (l.max_uses == null ? ' / بلا حد' : ' / ' + l.max_uses));
      const cond = td([
        (l.require_account || l.grants.length) ? 'دخول' : 'مفتوح',
        l.allow_download ? 'تحميل مسموح' : 'بدون تحميل',
        l.grants.length ? l.grants.length + ' مصرّح لهم' : ''
      ].filter(Boolean).join(' • '));
      const act = document.createElement('td'); act.className = 'acc-actions';
      const mk = (txt, cls, fn, disabled) => {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'btn btn--sm ' + cls; b.textContent = txt; b.disabled = !!disabled;
        b.addEventListener('click', fn); act.appendChild(b);
      };
      mk('سجل', 'btn--ghost', () => showUses(tr, l.id));
      mk('مصرّح لهم', 'btn--ghost', () => addGrant(l));
      if (!l.revoked_at) {
        mk('إلغاء', 'btn--danger', ev => armConfirm(ev.currentTarget, 'تأكيد الإلغاء', async () => {
          try { await Api.shareLinkAction({ action: 'revoke', id: l.id }); toast('اتلغى الرابط', 'success'); }
          catch (e) { toast(errText(e), 'error'); }
          await loadShares();
        }));
      }
      tr.append(label, td(fmtDate(l.created_at)), td(l.expires_at ? fmtDate(l.expires_at) : 'بلا حد'), uses, cond, act);
      body.appendChild(tr);
    });
  }

  async function showUses(row, id) {
    const next = row.nextElementSibling;
    if (next && next.dataset.usesFor === id) { next.remove(); return; }
    let data;
    try { data = await Api.shareLinkUses(id); } catch (e) { toast(errText(e), 'error'); return; }
    const tr = document.createElement('tr');
    tr.dataset.usesFor = id;
    const td = document.createElement('td'); td.colSpan = 6;
    if (!data.entries.length) {
      td.textContent = 'محدش فتح الرابط ده لسه.';
    } else {
      const list = document.createElement('div');
      list.className = 'uses-log';
      data.entries.forEach(en => {
        const line = document.createElement('div');
        const who = en.name || en.email || 'زائر بدون حساب';
        line.textContent = fmtDate(en.at) + ' — ' + who + (en.event === 'denied' ? ' (اترفض: مش مصرّح له)' : '');
        list.appendChild(line);
      });
      td.appendChild(list);
    }
    tr.appendChild(td);
    row.after(tr);
  }

  async function addGrant(link) {
    const email = prompt('البريد المسموح له بالرابط (' + (link.label || 'بدون اسم') + '):');
    if (!email) return;
    try { await Api.shareLinkAction({ action: 'grant', id: link.id, email: email.trim() }); toast('اتضاف للقائمة', 'success'); }
    catch (e) { toast(errText(e), 'error'); }
    await loadShares();
  }

  async function createShare(ev) {
    if (ev && ev.preventDefault) ev.preventDefault();
    if (!current || isDraft) return;
    const btn = $('btnCreateShare'); btn.disabled = true;
    try {
      const out = await Api.createShareLink({
        frame_id: current.id,
        label: $('shLabel').value.trim(),
        days: $('shDays').value === '' ? 30 : Number($('shDays').value),
        max_uses: $('shMax').value === '' ? null : Number($('shMax').value),
        require_account: $('shAccount').checked,
        allow_download: $('shDownload').checked
      });
      toast('الرابط اتعمل — انسخه دلوقتي', 'success', 6000);
      ['shLabel','shMax'].forEach(id => { if ($(id)) $(id).value = ''; });
      $('shDays').value = 30; $('shDownload').checked = true;
      await loadShares();
      /* بعد تحديث القائمة، لأن التحديث بيخفي الصندوق في أوله */
      $('shareUrl').value = out.url;
      $('shareNew').hidden = false;
    } catch (e) { toast(errText(e), 'error'); }
    finally { btn.disabled = false; }
  }

  /* ======================================================
     صورة واجهة الصفحة الرئيسية
     ====================================================== */
  const HERO_DEFAULT = 'assets/frames/codemakers.webp';

  function heroSrc() { return (hero.image && (hero.url || Api.imageUrl(hero.image))) || HERO_DEFAULT; }

  function renderHeroBox() {
    const src = heroSrc();
    ['heroThumb', 'heroPreview'].forEach(id => { const im = $(id); if (im) { im.src = src; im.hidden = false; } });
    const st = $('heroState');
    if (st) st.textContent = hero.image ? 'صورة مخصّصة منشورة الآن.' : 'الصورة الافتراضية المنشورة.';
    show('btnHeroReset', !!hero.image);
  }

  async function loadHero() {
    try { hero = await Api.getHero(); }
    catch (e) { console.warn('hero settings:', e); hero = { image: '', url: '' }; }
    renderHeroBox();
  }

  function openHero() { $('heroFile').value = ''; renderHeroBox(); show('heroModal'); }

  function previewHeroPick(e) {
    const file = e.target.files[0];
    const pv = $('heroPreview');
    if (!file) return;
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    if (ext === 'psd' || ext === 'psb' || ext === 'tif' || ext === 'tiff') {
      if (pv) { pv.removeAttribute('src'); pv.hidden = true; }
      toast('ملف بطبقات — ستظهر المعاينة بعد الحفظ والتحويل إلى PNG.', 'info', 6000);
      return;
    }
    if (pv) { pv.src = URL.createObjectURL(file); pv.hidden = false; }
  }

  async function saveHeroImage() {
    const file = $('heroFile').files[0];
    if (!file) { toast('اختر صورة أولاً.', 'info'); return; }
    const btn = $('btnHeroSave'); btn.disabled = true;
    try {
      const prep = await prepareImage(file);
      if (!prep) return;
      if (prep.note) toast(prep.note, 'info', 8000);
      if (prep.size > 20 * 1024 * 1024) throw new Error('صورة الواجهة كبيرة جداً (الحد 20MB) — اختر صورة أصغر.');
      const path = await Api.uploadImage(prep.blob, prep.ext);
      /* نسخة 640px للموبايل: البلاطة بتتعرض في ~312px هناك، فالصورة الكاملة
         بتدفع أكتر من 100 كيلوبايت على الفاضي. الأصل بيفضل زي ما هو. */
      let small = '';
      try {
        const s = await shrinkToWebp(prep.blob, 640, 0.82);
        small = await Api.uploadImage(s.blob, s.ext || 'webp');
      } catch (e) { small = ''; }
      const old = hero.image;
      await Api.saveHero({ image: path, image640: small, alt: 'إطار من FRAMEO' });
      hero = { image: path, image640: small, url: Api.imageUrl(path), alt: 'إطار من FRAMEO' };
      if (old && old !== path) Api.removeImages([old]).catch(() => { });
      show('heroModal', false);
      renderHeroBox();
      toast('تم تحديث صورة الواجهة — تظهر الآن في الصفحة الرئيسية.', 'success');
    } catch (err) {
      toast(errText(err), 'error');
    } finally {
      btn.disabled = false; $('heroFile').value = '';
    }
  }

  async function resetHero() {
    if (!hero.image) { show('heroModal', false); return; }
    if (!confirm('استعادة صورة الواجهة الافتراضية وحذف الصورة المرفوعة؟')) return;
    const btn = $('btnHeroReset'); btn.disabled = true;
    const old = hero.image;
    try {
      await Api.saveHero({ image: '' });
      hero = { image: '', url: '' };
      if (old) Api.removeImages([old]).catch(() => { });
      show('heroModal', false);
      renderHeroBox();
      toast('تمت استعادة صورة الواجهة الافتراضية.', 'info');
    } catch (err) {
      toast(errText(err), 'error');
    } finally {
      btn.disabled = false;
    }
  }

  /* ======================================================
     كلمة مروري
     ====================================================== */
  async function saveMyPassword() {
    const current = ($('setPass0') && $('setPass0').value) || '';
    const a = ($('setPass') && $('setPass').value) || '';
    const b = ($('setPass2') && $('setPass2').value) || '';
    if (a.length < 10) return toast(ERRORS.weak_password, 'error');
    if (a !== b) return toast('كلمتا المرور غير متطابقتين.', 'error');
    try {
      await Api.changePassword(current, a);
      toast('تم تغيير كلمة المرور. الجلسات الأخرى اتقفلت.', 'success');
      show('settingsModal', false);
      ['setPass0', 'setPass', 'setPass2'].forEach(id => { if ($(id)) $(id).value = ''; });
    } catch (e) { toast(errText(e), 'error'); }
  }

  /* ======================================================
     ربط الأحداث
     ====================================================== */
  function bindStatic() {
    /* تعديل الأرقام بإيد = فتحة يدوية، فما نرجّعهاش تلقائي للشفافية */
    ['pX', 'pY', 'pW', 'pH'].forEach(id => {
      const el = $(id);
      if (el) el.addEventListener('input', () => { photoAreaAuto = false; });
    });
    $('btnLogout').addEventListener('click', logout);
    document.querySelectorAll('.tab-btn').forEach(b => b.addEventListener('click', () => switchTab(b.dataset.tab)));
    $('btnNewFrame').addEventListener('click', newFrame);
    $('frameForm').addEventListener('submit', saveFrame);
    $('btnDuplicate').addEventListener('click', duplicateFrame);
    $('btnDelete').addEventListener('click', ev => {
      const btn = ev.currentTarget;
      if (!current) return;
      if (isDraft) { deleteFrame(); return; }
      armConfirm(btn, 'تأكيد حذف الإطار', () => deleteFrame(true));
    });
    $('btnPreviewEditor').addEventListener('click', () => { const f = collectForm(); if (f) window.open(frameLink(f), '_blank', 'noopener'); });
    $('fImageFile').addEventListener('change', onFrameImagePicked);
    $('btnFitCanvas').addEventListener('click', () => { if (pending) { $('fW').value = pending.w; $('fH').value = pending.h; markDirty(); updateImageInfo(); drawPreview(); updateLinks(); } });
    document.querySelectorAll('input[name="vis"]').forEach(r => r.addEventListener('change', () => { markDirty(); updateVisUI(true); updateLinks(); }));
    $('btnGenId').addEventListener('click', () => { $('fId').value = randomId(); markDirty(); updateLinks(); });
    $('btnCopyPrivate').addEventListener('click', () => copyText($('privateLink').textContent));
    $('btnCopyPublic').addEventListener('click', () => copyText($('publicLink').textContent));
    ['fName', 'fId', 'fW', 'fH', 'pX', 'pY', 'pW', 'pH', 'fColors'].forEach(id => {
      $(id).addEventListener('input', () => { markDirty(); if (id === 'fW' || id === 'fH') updateImageInfo(); drawPreview(); updateLinks(); });
    });
    $('btnAddText').addEventListener('click', () => {
      const c = $('textsContainer'); let n = c.children.length + 1; let key = 'field' + n;
      while ([...c.querySelectorAll('[data-field="key"]')].some(i => i.value === key)) key = 'field' + (++n);
      c.appendChild(createTextRow(key, { x: 1250, y: 2000, fontSize: 48, fontWeight: 'bold', color: '#FFFFFF', align: 'center', label: 'حقل جديد', placeholder: '' }));
      markDirty(); refreshLayers(); drawPreview();
    });
    $('btnAddSticker').addEventListener('click', () => {
      const s = { id: 'sticker_' + Date.now().toString(36).slice(-5), name: 'ملصق جديد', imagePath: '', image: '', x: 1000, y: 500, w: 300, h: 300 };
      $('stickersBox').appendChild(createStickerRow(s));
      refreshLayers(); markDirty(); drawPreview();
    });
    $('btnImportStickerLayers').addEventListener('click', () => $('stickerLayerFile').click());
    $('stickerLayerFile').addEventListener('change', e => importEditableLayers(e.target.files && e.target.files[0]));
    $('btnResetLayers').addEventListener('click', () => { const f = collectForm(true); renderLayers(f); markDirty(); drawPreview(); toast('تمت إعادة ضبط الترتيب', 'info'); });
    $('btnShowAllLayers').addEventListener('click', () => { hiddenLayers = []; markDirty(); renderLayers(collectForm()); drawPreview(); });
    $('btnUnlockAllLayers').addEventListener('click', () => { lockedLayers = []; markDirty(); renderLayers(collectForm()); renderInspector(); });
    const search = $('framesSearch');
    if (search) search.addEventListener('input', () => { searchQuery = search.value; renderList(); });
    if ($('btnLayerDeselect')) $('btnLayerDeselect').addEventListener('click', () => selectLayer(null));
    [['layerX', 'x'], ['layerY', 'y'], ['layerW', 'w'], ['layerH', 'h']].forEach(([id, field]) => {
      const el = $(id); if (el) el.addEventListener('input', () => setLayerField(field, el.value));
    });
    document.querySelectorAll('#layerInspector [data-nudge]').forEach(b => b.addEventListener('click', () => {
      const s = nudgeStep();
      const d = { up: [0, -s], down: [0, s], left: [-s, 0], right: [s, 0] }[b.dataset.nudge];
      if (d) nudgeLayer(d[0], d[1]);
    }));
    document.querySelectorAll('#layerInspector [data-center]').forEach(b => b.addEventListener('click', () => centerLayer(b.dataset.center)));
    if ($('btnLayerGrow')) $('btnLayerGrow').addEventListener('click', () => scaleLayer(1.1));
    if ($('btnLayerShrink')) $('btnLayerShrink').addEventListener('click', () => scaleLayer(0.9));
    document.addEventListener('keydown', e => {
      if (!selectedLayer || isTypingTarget(document.activeElement)) return;
      if (e.key === 'Escape') { selectLayer(null); return; }
      const s = nudgeStep() * (e.shiftKey ? 10 : 1);
      const d = { ArrowUp: [0, -s], ArrowDown: [0, s], ArrowLeft: [-s, 0], ArrowRight: [s, 0] }[e.key];
      if (!d) return;
      e.preventDefault(); nudgeLayer(d[0], d[1]);
    });
    $('frameForm').addEventListener('input', e => {
      if (selectedLayer && !e.target.closest('#layerInspector')) renderInspector();
    });
    document.querySelectorAll('.filter-btn').forEach(b => b.addEventListener('click', () => {
      document.querySelectorAll('.filter-btn').forEach(x => x.classList.remove('active')); b.classList.add('active'); filter = b.dataset.filter; renderList();
    }));
    $('btnSettings').addEventListener('click', () => { $('settingsModal').hidden = false; });
    $('btnCloseSettings').addEventListener('click', () => { $('settingsModal').hidden = true; });
    $('btnSavePass').addEventListener('click', saveMyPassword);
    $('accountForm').addEventListener('submit', createAccount);
    if ($('btnCreateShare')) $('btnCreateShare').addEventListener('click', createShare);
    if ($('btnImportLayers')) $('btnImportLayers').addEventListener('click', () => importLayersFrom($('layerFiles').files));
    if ($('layerFiles')) $('layerFiles').addEventListener('change', e => { if (e.target.files && e.target.files.length) importLayersFrom(e.target.files); });
    if ($('btnClearLayers')) $('btnClearLayers').addEventListener('click', () => {
      if (!frameLayers.length) return;
      if (!confirm('مسح كل طبقات الإطار؟ الصور المرفوعة بتفضل في الريبو لحد ما تحفظ.')) return;
      frameLayers = []; renderLayersMap(); markDirty(); drawPreview();
    });
    if ($('btnCopyShare')) $('btnCopyShare').addEventListener('click', () => copyText($('shareUrl').value));
    $('btnGenPass').addEventListener('click', () => { $('accPass').value = genPassword(); $('accPass').type = 'text'; });
    if ($('fFontPolicy')) $('fFontPolicy').addEventListener('change', () => {
      const keep = [...document.querySelectorAll('#fontsPolicyList input:checked')].map(i => i.value);
      renderFontPolicyList({ fontPolicy: $('fFontPolicy').value, fonts: keep });
    });
    if ($('btnFontUpload')) $('btnFontUpload').addEventListener('click', () => $('fontFiles').click());
    if ($('fontFiles')) $('fontFiles').addEventListener('change', onFontPick);
    $('btnHeroOpen').addEventListener('click', openHero);
    $('heroFile').addEventListener('change', previewHeroPick);
    $('btnHeroSave').addEventListener('click', saveHeroImage);
    $('btnHeroReset').addEventListener('click', resetHero);
    $('btnHeroClose').addEventListener('click', () => show('heroModal', false));
    window.addEventListener('beforeunload', e => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });
    initCanvasDrag();
  }

  document.addEventListener('DOMContentLoaded', boot);
})();
