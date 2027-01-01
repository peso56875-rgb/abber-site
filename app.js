import { hasArabic, translateOnDevice, translateExternally } from './translation.js?v=20261230w';
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';

const sb = createClient('https://qcuwewlgadtfssqpaqxw.supabase.co', 'sb_publishable_SPgffKCgUlyj8AIQ3DM36w_bSg21BLl', {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
});

/* Trial gate: the database decides, the page only reports it. */
async function ensureAccess(chars) {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) {
    announce('سجّل بحساب جوجل الأول علشان تترجم — من صفحة «حسابي».', 'error');
    return false;
  }
  const { data: st } = await sb.rpc('trial_state', { p_surface: 'web' });
  if (!st || !st.allowed) {
    announce(st && st.subscribed
      ? 'خلصت ترجمات خطتك. اشترك من صفحة «الاشتراك» علشان تكمّل.'
      : 'خلصت ترجمتك المجانية. اشترك من صفحة «الاشتراك» علشان تكمّل.', 'error');
    return false;
  }
  const { error } = await sb.rpc('consume_translation', { p_surface: 'web', p_chars: chars });
  if (error) {
    announce('خلصت ترجماتك المتاحة. اشترك من صفحة «الاشتراك» علشان تكمّل.', 'error');
    return false;
  }
  return true;
}

const greetings = [
  ['أهلاً!', 'Hello!'],
  ['صباح الخير!', 'Good morning!'],
  ['إزيّك؟', 'How are you?'],
  ['شكراً!', 'Thank you!'],
];

const dialects = {
  egypt: {
    locale: 'ar-EG',
    source: 'ممكن نأجّل الاجتماع لبكرة؟ كده هيبقى عندنا وقت نراجع الأرقام.',
    result: 'Could we move the meeting to tomorrow? That way, we’ll have time to review the numbers.',
  },
  gulf: {
    locale: 'ar-SA',
    source: 'خلّ الاجتماع باچر، عشان يمدينا نراجع الأرقام على راحتنا.',
    result: 'Let’s have the meeting tomorrow so we have enough time to go over the numbers.',
  },
  levant: {
    locale: 'ar-LB',
    source: 'فينا نأجّل الاجتماع لبكرا؟ هيك منلحق نراجع الأرقام.',
    result: 'Can we push the meeting to tomorrow? That’ll give us time to review the numbers.',
  },
  maghreb: {
    locale: 'ar-MA',
    source: 'واش نقدروا نأجلو الاجتماع للغد؟ هكّا يكون عندنا الوقت نراجعو الأرقام.',
    result: 'Can we put off the meeting until tomorrow? That way, we’ll have time to review the numbers.',
  },
};

const $ = selector => document.querySelector(selector);
const source = $('#source-text');
const result = $('#result-text');
const demo = $('#demo');
const status = $('#demo-status');
const exampleTag = $('#example-tag');
const counter = $('#character-count');
const form = $('#translator-form');
const copyButton = $('#copy-result');
const mic = $('#mic-button');
const micLabel = mic.querySelector('span');
const micIcon = mic.querySelector('use');
const translateButton = $('#translate-button');
const sampleButton = $('#load-sample');
const consentDialog = $('#consent-dialog');
const radios = [...document.querySelectorAll('input[name="dialect"]')];
const maxInput = source.maxLength;

let dialect = 'egypt';
let isExample = true;
let activeTranslation;
let activeSpeech;
let copyVersion = 0;

function announce(message = '', state = 'normal') {
  status.textContent = message;
  status.dataset.state = state;
  status.hidden = !message;
}

function setResult(text) {
  result.textContent = text || 'الترجمة هتظهر هنا.';
  result.lang = text ? 'en' : 'ar';
  result.dir = text ? 'ltr' : 'rtl';
  result.classList.toggle('is-empty', !text);
  copyButton.disabled = !text;
  copyButton.querySelector('use').setAttribute('href', '#i-copy');
  copyVersion++;
}

function refreshSource() {
  counter.textContent = `${source.value.length} / ${maxInput}`;
  exampleTag.hidden = !isExample;
}

function refreshControls() {
  const speaking = Boolean(activeSpeech);
  const translating = Boolean(activeTranslation);
  source.readOnly = speaking;
  mic.disabled = Boolean(activeSpeech?.stopping);
  mic.setAttribute('aria-pressed', String(speaking));
  micIcon.setAttribute('href', speaking ? '#i-stop' : '#i-mic');
  micLabel.textContent = speaking ? (activeSpeech.stopping ? 'بنوقّف التسجيل…' : 'وقّف الكلام') : 'ابدأ الكلام';
  translateButton.disabled = speaking || translating;
  sampleButton.disabled = speaking;
  radios.forEach(radio => { radio.disabled = speaking; });
  result.setAttribute('aria-busy', String(translating));
}

function cancelTranslation() {
  if (!activeTranslation) return;
  const controller = activeTranslation;
  activeTranslation = undefined;
  controller.abort();
  refreshControls();
}

function loadExample() {
  cancelTranslation();
  isExample = true;
  source.value = dialects[dialect].source;
  setResult(dialects[dialect].result);
  refreshSource();
  announce();
}

function changeDialect(value) {
  if (!Object.hasOwn(dialects, value) || activeSpeech) return;
  dialect = value;
  radios.forEach(radio => { radio.checked = radio.value === value; });
  if (isExample || !source.value.trim()) loadExample();
}

source.addEventListener('input', () => {
  cancelTranslation();
  isExample = false;
  refreshSource();
  setResult('');
  announce();
});
sampleButton.addEventListener('click', loadExample);
radios.forEach(radio => radio.addEventListener('change', () => changeDialect(radio.value)));
document.querySelectorAll('[data-example-link]').forEach(link => {
  link.addEventListener('click', () => changeDialect(link.dataset.exampleLink));
});

function askForExternalTranslation(signal) {
  return new Promise(resolve => {
    if (signal.aborted) return resolve(false);
    consentDialog.returnValue = 'cancel';
    const close = () => {
      signal.removeEventListener('abort', abort);
      resolve(!signal.aborted && consentDialog.returnValue === 'allow');
    };
    const abort = () => {
      if (consentDialog.open) consentDialog.close('cancel');
    };
    consentDialog.addEventListener('close', close, { once: true });
    signal.addEventListener('abort', abort, { once: true });
    consentDialog.showModal();
  });
}

async function runTranslation() {
  if (activeSpeech || activeTranslation) return;
  const text = source.value.trim();
  if (!hasArabic(text)) {
    announce(text ? 'اكتب جملة فيها كلام عربي علشان نترجمها.' : 'اكتب جملة بالعربي أو اضغط على الميكروفون الأول.', 'error');
    source.focus();
    return;
  }
  if (text === dialects[dialect].source) {
    isExample = true;
    setResult(dialects[dialect].result);
    refreshSource();
    announce('ده مثال جاهز. جرّب جملة من عندك!');
    return;
  }

  if (!(await ensureAccess(text.length))) { refreshControls(); return; }

  const controller = new AbortController();
  const { signal } = controller;
  activeTranslation = controller;
  setResult('');
  refreshControls();
  announce('بنترجم كلامك…');

  // المحاولة الفاشلة أو اللي اتعملت على الجهاز مبتتحسبش على حد المستخدم
  let delivered = false;
  let usedCloud = false;
  try {
    let translated;
    try {
      translated = await translateOnDevice(text, {
        signal,
        onProgress: progress => {
          if (!signal.aborted) announce(progress >= 100 ? 'بنجهّز الترجمة على جهازك…' : `بننزّل حزمة اللغة للترجمة على جهازك (${progress}٪)…`);
        },
      });
    } catch {
      // A browser may expose Translator but not support this language pair or device.
      signal.throwIfAborted();
    }
    signal.throwIfAborted();
    if (!translated) {
      if (!navigator.onLine) {
        announce('الترجمة المدمجة مش متاحة على جهازك حالياً. اتصل بالإنترنت وحاول تاني.', 'error');
        return;
      }
      announce('الترجمة المدمجة مش متاحة. محتاجين إذنك لاستخدام بديل.');
      if (!(await askForExternalTranslation(signal))) {
        if (!signal.aborted) announce('تم الإلغاء. النص ما اتبعتش لخدمة الترجمة.');
        return;
      }
      announce('بنترجم النص…');
      usedCloud = true;
      translated = await translateExternally(text, { signal });
    }
    signal.throwIfAborted();
    setResult(translated);
    delivered = true;
    announce('الترجمة جاهزة للنسخ.');
  } catch (error) {
    if (!signal.aborted) {
      announce(error.message === 'RATE_LIMIT'
        ? 'خدمة الترجمة وصلت لحدّها مؤقتاً. جرّب تاني بعد شوية.'
        : 'الترجمة ما كملتش. راجع الاتصال أو جرّب جملة أقصر.', 'error');
    }
  } finally {
    if (!delivered || !usedCloud) {
      // رجّع الترجمة للرصيد: إما المحاولة فشلت، أو اتعملت على جهاز المستخدم
      sb.rpc('refund_translation', { p_surface: 'web', p_chars: text.length }).catch(() => {});
    }
    if (activeTranslation === controller) {
      activeTranslation = undefined;
      refreshControls();
    }
  }
}

form.addEventListener('submit', event => {
  event.preventDefault();
  void runTranslation();
});

async function copyResult() {
  if (copyButton.disabled) return;
  const text = result.textContent;
  const version = copyVersion;
  let copied = false;
  try {
    await navigator.clipboard.writeText(text);
    copied = true;
  } catch {
    if (version !== copyVersion) return;
    const buffer = document.createElement('textarea');
    buffer.className = 'sr-only';
    buffer.value = text;
    buffer.readOnly = true;
    demo.append(buffer);
    buffer.select();
    try { copied = document.execCommand('copy'); } catch { /* A browser can block clipboard access. */ }
    buffer.remove();
    copyButton.focus({ preventScroll: true });
  }
  if (version !== copyVersion) return;
  if (copied) {
    const icon = copyButton.querySelector('use');
    icon.setAttribute('href', '#i-check');
    announce('تم نسخ النص بالإنجليزي.');
    setTimeout(() => {
      if (version === copyVersion) icon.setAttribute('href', '#i-copy');
    }, 1800);
  } else {
    const selection = window.getSelection();
    if (selection) {
      const range = document.createRange();
      range.selectNodeContents(result);
      selection.removeAllRanges();
      selection.addRange(range);
    }
    announce('النسخ التلقائي مش متاح. حدّد النص وانسخه يدويًا.');
    result.focus({ preventScroll: true });
  }
}
copyButton.addEventListener('click', () => void copyResult());

const speechMessages = {
  'not-allowed': 'المتصفح ما سمحش بالميكروفون. افتح الموقع في تبويب مستقل وراجع الإذن، أو اكتب النص.',
  'service-not-allowed': 'الإملاء مش متاح في إعدادات المتصفح الحالي. جرّب متصفح تاني أو اكتب النص.',
  'audio-capture': 'ما لقيناش ميكروفون متاح. راجع إعدادات جهازك أو اكتب النص.',
  'no-speech': 'ما سمعناش كلام واضح. جرّب تاني أو اكتب النص.',
  'language-not-supported': 'متصفحك مش بيدعم إملاء اللهجة دي. جرّب لهجة تانية أو اكتب النص.',
  network: 'خدمة الإملاء مش متصلة. راجع الإنترنت أو اكتب النص.',
  aborted: 'الإملاء اتوقف. تقدر تجرّب تاني أو تكتب النص.',
};

function fitInput(value) {
  return value.slice(0, maxInput).replace(/[\uD800-\uDBFF]$/, '');
}

function releaseSpeech(session) {
  clearTimeout(session.timer);
  clearTimeout(session.stopTimer);
  if (activeSpeech !== session) return false;
  activeSpeech = undefined;
  refreshControls();
  return true;
}

function finishSpeech(session) {
  if (!releaseSpeech(session) || session.failed) return;
  const text = fitInput((session.finalText || session.latestText || '').trim());
  if (!text) {
    announce(speechMessages['no-speech'], 'error');
    return;
  }
  isExample = false;
  source.value = text;
  refreshSource();
  void runTranslation();
}

function stopSpeech(session) {
  if (session.stopping) return;
  session.stopping = true;
  refreshControls();
  announce('بنجهّز اللي سمعناه…');
  session.stopTimer = setTimeout(() => {
    finishSpeech(session);
    try { session.recognizer.abort(); } catch { /* Recording may have already stopped. */ }
  }, 2500);
  try { session.recognizer.stop(); } catch {
    finishSpeech(session);
    try { session.recognizer.abort(); } catch { /* Recording may not have started. */ }
  }
}

function startSpeech() {
  if (activeSpeech) return stopSpeech(activeSpeech);
  const Recognizer = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Recognizer || !window.isSecureContext) {
    announce('الإملاء مش متاح في المتصفح ده. جرّب Chrome في تبويب مستقل أو اكتب النص هنا.', 'error');
    source.focus({ preventScroll: true });
    return;
  }

  cancelTranslation();
  let recognizer;
  try { recognizer = new Recognizer(); } catch {
    announce('ما قدرناش نفتح الإملاء. جرّب تاني أو اكتب النص.', 'error');
    return;
  }
  const session = { recognizer, finalText: '', latestText: '', failed: false, stopping: false };
  activeSpeech = session;
  recognizer.lang = dialects[dialect].locale;
  recognizer.continuous = false;
  recognizer.interimResults = true;
  recognizer.maxAlternatives = 1;
  recognizer.onstart = () => {
    if (activeSpeech === session && !session.stopping) announce('بنسمعك… اتكلم بلهجتك.');
  };
  recognizer.onresult = event => {
    if (activeSpeech !== session || session.failed) return;
    const parts = Array.from(event.results);
    session.finalText = parts.filter(part => part.isFinal).map(part => part[0].transcript.trim()).join(' ');
    session.latestText = parts.map(part => part[0].transcript.trim()).join(' ');
    if (!session.latestText.trim()) return;
    isExample = false;
    source.value = fitInput(session.latestText.trim());
    setResult('');
    refreshSource();
    if (source.value.length >= maxInput) stopSpeech(session);
  };
  recognizer.onerror = event => {
    if (activeSpeech !== session) return;
    session.failed = true;
    releaseSpeech(session);
    announce(speechMessages[event.error] || 'الإملاء ما كملش. جرّب تاني أو اكتب النص.', 'error');
  };
  recognizer.onend = () => finishSpeech(session);
  refreshControls();
  announce('بنفتح الميكروفون… اسمح بالوصول لو المتصفح سأل.');
  try {
    session.timer = setTimeout(() => stopSpeech(session), 45_000);
    recognizer.start();
  } catch {
    releaseSpeech(session);
    announce('ما قدرناش نفتح الميكروفون. راجع الإذن أو اكتب النص.', 'error');
  }
}

mic.addEventListener('click', startSpeech);
window.addEventListener('pagehide', () => {
  cancelTranslation();
  if (activeSpeech) {
    const session = activeSpeech;
    releaseSpeech(session);
    try { session.recognizer.abort(); } catch { /* The recording is already gone. */ }
    announce('الإملاء اتوقف.');
  }
});

const menu = $('.menu-toggle');
const navigation = $('#navigation');
const navLinks = [...navigation.querySelectorAll('a')];
function setMenu(open) {
  menu.setAttribute('aria-expanded', String(open));
  menu.setAttribute('aria-label', open ? 'اقفل القائمة' : 'افتح القائمة');
  menu.querySelector('use').setAttribute('href', open ? '#i-x' : '#i-menu');
  navigation.dataset.open = String(open);
}
menu.addEventListener('click', () => setMenu(menu.getAttribute('aria-expanded') === 'false'));
navLinks.forEach(link => link.addEventListener('click', () => setMenu(false)));
document.addEventListener('click', event => {
  if (!menu.contains(event.target) && !navigation.contains(event.target)) setMenu(false);
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && menu.getAttribute('aria-expanded') === 'true') {
    setMenu(false);
    menu.focus();
  }
});
function markNav() {
  const target = window.location.hash || '#top';
  for (const link of navLinks) {
    if (link.hash === target) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  }
}
window.addEventListener('hashchange', markNav);
markNav();

const scene = $('.hero-scene');
const sceneNext = $('.scene-next');
const visibleGreeting = [$('.speech-ar'), $('.speech-en')];
const spokenGreeting = [...$('#greeting-status').children];
let greetingIndex = 0;
let greetingTimer;
sceneNext.classList.add('is-ready');
sceneNext.addEventListener('click', () => {
  greetingIndex = (greetingIndex + 1) % greetings.length;
  greetings[greetingIndex].forEach((text, index) => {
    visibleGreeting[index].textContent = text;
    spokenGreeting[index].textContent = text;
  });
  scene.classList.add('is-changing');
  clearTimeout(greetingTimer);
  greetingTimer = setTimeout(() => scene.classList.remove('is-changing'), 390);
});

const privacy = $('#privacy-dialog');
document.querySelectorAll('[data-privacy]').forEach(button => button.addEventListener('click', () => privacy.showModal()));

refreshSource();
refreshControls();
if ('serviceWorker' in navigator && window.self === window.top) {
  window.addEventListener('load', () => { void navigator.serviceWorker.register('./sw.js').catch(() => {}); }, { once: true });
}

// vocabulary card: teach the word once
const vocabTeach = document.querySelector('#vocab-teach');
const vocabCard = vocabTeach && vocabTeach.closest('.vocab-card');
if (vocabTeach && vocabCard) {
  vocabTeach.addEventListener('click', () => {
    vocabCard.classList.add('is-learned');
    vocabTeach.textContent = 'اتعلمت';
    vocabTeach.disabled = true;
  });
}

/* hero narration: the Arabic sentence travels into the reply bubble */
(function () {
  const scene = document.querySelector('.hero-scene');
  if (!scene) return;
  const bubble = scene.querySelector('#narr-bubble');
  const typed = scene.querySelector('#narr-typed');
  const typedText = scene.querySelector('#narr-typed-text');
  const sent = scene.querySelector('#narr-sent');
  const arBubble = scene.querySelector('.speech-ar');
  const enBubble = scene.querySelector('.speech-en');
  if (!bubble || !typed || !arBubble || !enBubble) return;

  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const pairs = [
    ['ابعتلي لينك السايد بار', 'Send me the sidebar link.'],
    ['الديدلاين بقى يوم الأحد', 'The deadline is Sunday.'],
    ['راجع الـPR الجديد', 'Review the new PR.'],
  ];
  let index = 0;
  let timers = [];
  let typeTimer = null;

  const place = (element, rect, sceneRect) => {
    element.style.left = `${rect.left - sceneRect.left}px`;
    element.style.top = `${rect.top - sceneRect.top}px`;
  };
  const later = (fn, ms) => timers.push(setTimeout(fn, ms));

  // The reply bubble has to land inside the stage arch at every width. Anchoring it to
  // percentages of the scene box dropped it above the arch on wide screens, onto the plain
  // page, where a cream bubble on a cream background has nothing to separate it. Measure the
  // illustration's own viewBox instead, so the bubble keeps one fixed place in the drawing.
  const ART_W = 650, ART_H = 526;          // .hero-illustration viewBox
  const ARCH_TOP = 100, ARCH_RIGHT = 592;  // the stage arch inside that viewBox
  const replyAnchor = (sceneRect, box) => {
    const art = scene.querySelector('.hero-illustration') || scene;
    const rect = art.getBoundingClientRect();
    const k = rect.width / ART_W;
    const right = rect.left - sceneRect.left + (ARCH_RIGHT - 14) * k;
    return {
      left: Math.max(right - box.width, sceneRect.width * 0.05),
      top: rect.top - sceneRect.top + (ARCH_TOP + 12) * k,
    };
  };

  function typeWords(text, done) {
    const words = text.split(' ');
    let shown = 0;
    typedText.textContent = '';
    clearInterval(typeTimer);
    typeTimer = setInterval(() => {
      shown += 1;
      typedText.textContent = words.slice(0, shown).join(' ');
      if (shown >= words.length) {
        clearInterval(typeTimer);
        if (done) done();
      }
    }, 115);
  }

  function cycle() {
    timers.forEach(clearTimeout);
    timers = [];
    clearInterval(typeTimer);
    const [arabic, english] = pairs[index % pairs.length];
    const sceneRect = scene.getBoundingClientRect();
    const startRect = arBubble.getBoundingClientRect();
    const endRect = enBubble.getBoundingClientRect();

    bubble.textContent = arabic;
    place(bubble, startRect, sceneRect);
    bubble.style.transform = 'none';
    bubble.classList.add('is-on');
    typed.classList.remove('is-on');
    sent.classList.remove('is-on');
    enBubble.style.opacity = '1';
    arBubble.style.opacity = '0';

    if (reduce) {
      typedText.textContent = english;
      const box = typed.getBoundingClientRect();
      typedText.textContent = '';
      const { left, top } = replyAnchor(sceneRect, box);
      typed.style.left = `${left}px`;
      typed.style.top = `${top}px`;
      const sentW = sent.getBoundingClientRect().width;
      const sentH = sent.getBoundingClientRect().height;
      sent.style.left = `${left - sentW - 8}px`;
      sent.style.top = `${top + (box.height - sentH) / 2}px`;
      typed.classList.add('is-on');
      sent.classList.add('is-on');
      later(() => { bubble.classList.remove('is-on'); typed.classList.remove('is-on'); sent.classList.remove('is-on'); arBubble.style.opacity = '1'; index += 1; }, 5200);
      later(cycle, 5600);
      return;
    }

    later(() => {
      // land the travelling bubble exactly where the reply bubble sits: right edges
      // aligned and vertical centres matched, measured on the bubble before scaling
      const scale = .72;
      const box = bubble.getBoundingClientRect();
      const renderedLeft = endRect.right - box.width * scale;
      const renderedTop = endRect.top + endRect.height / 2 - (box.height * scale) / 2;
      const dx = renderedLeft - box.left - (box.width * (1 - scale)) / 2;
      const dy = renderedTop - box.top - (box.height * (1 - scale)) / 2;
      bubble.style.transform = `translate(${dx}px, ${dy}px) scale(${scale})`;
      enBubble.style.opacity = '0';
    }, 1500);

    later(() => {
      bubble.style.opacity = '0';
    }, 2450);

    later(() => {
      bubble.classList.remove('is-on');
      bubble.style.opacity = '';
      // right-align the reply bubble to the greeting bubble so it grows into the stage
      typedText.textContent = english;
      const box = typed.getBoundingClientRect();
      typedText.textContent = '';
      const { left, top } = replyAnchor(sceneRect, box);
      typed.style.left = `${left}px`;
      typed.style.top = `${top}px`;
      const sentW = sent.getBoundingClientRect().width;
      const sentH = sent.getBoundingClientRect().height;
      sent.style.left = `${left - sentW - 8}px`;
      sent.style.top = `${top + (box.height - sentH) / 2}px`;
      typed.classList.add('is-on');
      typeWords(english, () => sent.classList.add('is-on'));
    }, 2520);

    later(() => {
      sent.classList.remove('is-on');
      typed.classList.remove('is-on');
      // wait for the reply bubble to fade out before the greeting comes back,
      // otherwise the two crossfade over each other
      later(() => {
        enBubble.style.opacity = '1';
        arBubble.style.opacity = '1';
      }, 380);
      index += 1;
    }, 6400);
    later(cycle, 7200);
  }

  if (document.readyState === 'complete') setTimeout(cycle, 1400);
  else window.addEventListener('load', () => setTimeout(cycle, 1400), { once: true });
})();

/* laptop scene: the dictation loop plays inside the laptop screen, only while
   the band is on screen, so it costs nothing during page load or in the hero */
(function () {
  const ui = document.querySelector('.desk-ui');
  const stage = document.querySelector('.desk-stage');
  if (!ui || !stage) return;
  const srcText = ui.querySelector('.desk-src-text');
  const outText = ui.querySelector('.desk-out-text');
  const ok = ui.querySelector('.desk-ok');
  if (!srcText || !outText || !ok) return;

  const pairs = [
    ['الاجتماع اتأجل لبكرة', 'The meeting moved to tomorrow.'],
    ['ابعتها على الميل', 'Send it by email.'],
    ['محتاج النسخة النهائية', 'I need the final version.'],
  ];
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let index = 0;
  let token = 0;
  let running = false;
  let reactTimer = null;

  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  if (reduce) {
    srcText.textContent = pairs[0][0];
    outText.textContent = pairs[0][1];
    ui.classList.add('is-out');
    ok.classList.add('is-on');
    return;
  }

  function react() {
    stage.classList.remove('is-react');
    void stage.offsetHeight;
    stage.classList.add('is-react');
    clearTimeout(reactTimer);
    reactTimer = setTimeout(() => stage.classList.remove('is-react'), 620);
  }

  async function loop(mine) {
    while (running && mine === token) {
      const pair = pairs[index % pairs.length];
      const words = pair[0].split(' ');
      ui.classList.remove('is-out');
      ok.classList.remove('is-on');
      srcText.textContent = '';
      ui.classList.add('is-typing');
      for (let i = 0; i < words.length; i += 1) {
        if (!running || mine !== token) return;
        srcText.textContent = words.slice(0, i + 1).join(' ');
        await wait(150);
      }
      if (!running || mine !== token) return;
      await wait(680);
      if (!running || mine !== token) return;
      outText.textContent = pair[1];
      ui.classList.remove('is-typing');
      ui.classList.add('is-out');
      await wait(430);
      if (!running || mine !== token) return;
      ok.classList.add('is-on');
      react();
      await wait(1850);
      if (!running || mine !== token) return;
      ui.classList.remove('is-out');
      ok.classList.remove('is-on');
      await wait(340);
      index += 1;
    }
  }

  const band = document.querySelector('#desk') || stage;
  const start = () => {
    if (running) return;
    running = true;
    token += 1;
    loop(token);
  };
  const stop = () => {
    running = false;
    stage.classList.remove('is-react');
  };

  if (!('IntersectionObserver' in window)) { start(); return; }
  const io = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) start();
      else stop();
    });
  }, { threshold: 0.2 });
  io.observe(band);
})();

/* --- theme toggle: light cream by default, dark green on request --- */
(() => {
  const root = document.documentElement;
  const toggle = document.querySelector('#theme-toggle');
  const meta = document.querySelector('meta[name="theme-color"]');

  const sync = () => {
    const dark = root.dataset.theme === 'dark';
    if (toggle) {
      toggle.setAttribute('aria-pressed', String(dark));
      toggle.setAttribute('aria-label', dark ? 'الوضع الفاتح' : 'الوضع الغامق');
    }
    if (meta) meta.setAttribute('content', dark ? '#16463a' : '#faf7ee');
  };

  toggle?.addEventListener('click', () => {
    const dark = root.dataset.theme === 'dark';
    if (dark) root.removeAttribute('data-theme');
    else root.dataset.theme = 'dark';
    try { localStorage.setItem('abber-theme', dark ? 'light' : 'dark'); } catch (e) {}
    sync();
  });

  sync();
})();
