'use strict';
(() => {
  const root = document.getElementById('frameoBuddy');
  const text = document.getElementById('frameoBuddyText');
  const voice = document.getElementById('frameoBuddyVoice');
  if (!root || !text) return;
  let lastMessage = '';
  let timer = null;
  const show = message => {
    lastMessage = String(message || ''); text.textContent = lastMessage; root.hidden = false;
    clearTimeout(timer); timer = setTimeout(() => { root.hidden = true; }, 11000);
  };
  const speak = () => {
    if (!('speechSynthesis' in window)) { text.textContent = 'الصوت مش مدعوم على الجهاز ده، بس أنا هنا لو احتجت مساعدة.'; return; }
    const voices = speechSynthesis.getVoices();
    const arabic = voices.find(v => /^ar(?:-|_)/i.test(v.lang));
    if (!arabic) { text.textContent = 'الصوت العربي مش متاح على الجهاز ده. تقدر تكمل التصميم عادي.'; return; }
    speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(lastMessage);
    utterance.lang = arabic.lang; utterance.voice = arabic; utterance.rate = 0.96; utterance.pitch = 1.04;
    speechSynthesis.speak(utterance); voice.setAttribute('aria-pressed', 'true');
    utterance.onend = () => voice.setAttribute('aria-pressed', 'false');
  };
  document.querySelector('.frameo-buddy__face').addEventListener('click', () => { root.hidden = !root.hidden; if (!root.hidden) clearTimeout(timer); });
  document.getElementById('frameoBuddyClose').addEventListener('click', () => { root.hidden = true; if ('speechSynthesis' in window) speechSynthesis.cancel(); });
  voice.addEventListener('click', speak);
  window.FrameoBuddy = {
    welcome(shared, frameName) {
      if (shared) show('أهلاً بيك في فريمو! ' + (frameName ? 'الفريم «' + frameName + '» مستني صورتك.' : 'التصميم اتشارك معاك وجاهز تبدأ.'));
      else show('أهلاً بيك في فريمو! ارفع صورتك، اختار الفريم، وظبّط تصميمك براحتك.');
    },
    selected(name) { show('اختيار جميل! فريم «' + (name || 'فريمو') + '» جاهز—كمّل تصميمك.'); },
    thanks() { show('شكراً لاستخدامك فريمو! تصميمك اتحمّل على جهازك.'); }
  };
})();
