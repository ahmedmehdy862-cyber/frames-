/* FRAMEO — عدّاد بسيط للزيارات، من غير كوكيز ولا أي خدمة خارجية.
   بيبعت طلب واحد صغير بعد ما الصفحة تحمّل: المسار، ومصدر الزيارة (النطاق بس)،
   والإطار لو الصفحة مفتوحة على إطار معيّن. الخادم بيحوّل ده لعدّاد مجهول. */
'use strict';
(() => {
  if (!navigator.sendBeacon) return;
  const send = (kind, extra) => {
    try {
      const payload = JSON.stringify(Object.assign({
        path: location.pathname + (location.pathname === '/editor.html' ? '' : ''),
        referrer: document.referrer || '',
        kind
      }, extra || {}));
      navigator.sendBeacon('/api/events', new Blob([payload], { type: 'application/json' }));
    } catch (e) { /* العدّاد ما يعطّلش الصفحة أبداً */ }
  };
  const frameId = new URLSearchParams(location.search).get('frame');
  addEventListener('load', () => {
    send('view', frameId ? { frame: frameId } : null);
    if (frameId) send('frame_open', { frame: frameId });
  }, { once: true });
  window.FrameoAnalytics = { track: (kind, extra) => send(kind, extra || {}) };
})();
