'use strict';
(() => {
  const root = document.getElementById('frameoBuddy');
  const text = document.getElementById('frameoBuddyText');
  const face = root && root.querySelector('.frameo-buddy__face');
  const close = document.getElementById('frameoBuddyClose');
  if (!root || !text || !face || !close) return;

  let timer = null;
  const show = message => {
    text.textContent = String(message || '');
    root.hidden = false;
    clearTimeout(timer);
    timer = setTimeout(() => { root.hidden = true; }, 11000);
  };

  face.addEventListener('click', () => {
    root.hidden = !root.hidden;
    clearTimeout(timer);
  });
  close.addEventListener('click', () => { root.hidden = true; clearTimeout(timer); });

  window.FrameoBuddy = {
    welcome(shared, frameName) {
      if (shared) show('أهلاً بيك في فريمو! ' + (frameName ? 'فريم «' + frameName + '» مستني صورتك.' : 'التصميم اتشارك معاك وجاهز تبدأ.'));
      else show('أهلاً بيك في فريمو! ارفع صورتك، اختار الفريم، وظبّط تصميمك براحتك.');
    },
    selected(name) { show('اختيار جميل! فريم «' + (name || 'فريمو') + '» جاهز—كمّل تصميمك.'); },
    thanks() { show('شكراً لاستخدامك فريمو! تصميمك اتحمّل على جهازك.'); }
  };
})();
