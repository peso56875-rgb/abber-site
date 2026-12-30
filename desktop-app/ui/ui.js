const $ = (id) => document.getElementById(id);

const chip = $('status-chip');
const statusText = $('status-text');
const recordButton = $('record-button');
const recordLabel = $('record-label');
const hotkeyHint = $('hotkey-hint');
const resultCard = $('result-card');
const resultEmpty = $('result-empty');
const resultBody = $('result-body');
const resultArabic = $('result-arabic');
const resultEnglish = $('result-english');
const resultError = $('result-error');
const copyButton = $('copy-button');
const copyLabel = $('copy-label');
const clipboardButton = $('btn-clipboard');
const engineNote = $('engine-note');
const engineDetail = $('engine-detail');
const modelBanner = $('model-banner');
const progressTrack = $('progress-track');
const progressFill = $('progress-fill');
const downloadButton = $('btn-download');
const sheet = $('settings-sheet');
const historySheet = $('history-sheet');
const historyList = $('history-list');
const historySearch = $('history-search');
const hotkeySelect = $('set-hotkey');
const autoPaste = $('set-autopaste');
const translatorSelect = $('set-translator');
const dictArea = $('set-dictionary');
const startupSwitch = $('set-startup');

let state = { recording: false, busy: false, settings: {}, engine: {} };
let lastEnglish = '';
let historyCache = [];

function applyTheme(theme) {
  const value = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.dataset.theme = value;
  $('btn-theme').innerHTML = value === 'dark'
    ? '<svg class="icon" aria-hidden="true"><use href="#i-sun"/></svg>'
    : '<svg class="icon" aria-hidden="true"><use href="#i-moon"/></svg>';
}

function setStatus(kind, text) {
  chip.dataset.state = kind;
  statusText.textContent = text;
  document.querySelector('.record-wrap').classList.toggle('recording', kind === 'recording');
  if (kind === 'recording') recordLabel.textContent = 'سيب الزرار لما تخلص';
  else if (kind === 'busy') recordLabel.textContent = 'بيحوّل…';
  else recordLabel.textContent = 'اضغط واتكلم';
}

function showError(message) {
  resultCard.dataset.state = 'error';
  resultEmpty.hidden = true;
  resultBody.hidden = true;
  resultError.hidden = false;
  resultError.textContent = message;
}

function showResult(arabic, english) {
  resultCard.dataset.state = 'result';
  resultEmpty.hidden = true;
  resultError.hidden = true;
  resultBody.hidden = false;
  resultArabic.textContent = arabic;
  resultEnglish.textContent = english;
  lastEnglish = english;
  copyLabel.textContent = 'انسخ';
  copyButton.classList.remove('done');
}

function dictToText(list) {
  if (!Array.isArray(list)) return '';
  return list.map((item) => item.from + ' = ' + item.to).join('\n');
}

function textToDict(text) {
  return String(text || '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && line.indexOf('=') > 0)
    .map((line) => {
      const at = line.indexOf('=');
      return { from: line.slice(0, at).trim(), to: line.slice(at + 1).trim() };
    })
    .filter((item) => item.from && item.to);
}

function renderHistory(items) {
  historyList.innerHTML = '';
  const list = Array.isArray(items) ? items : [];
  if (!list.length) {
    const empty = document.createElement('div');
    empty.className = 'history-empty';
    empty.textContent = 'لسه مفيش حاجة في السجل.';
    historyList.appendChild(empty);
    return;
  }
  for (const item of list) {
    const box = document.createElement('div');
    box.className = 'history-item';
    const ar = document.createElement('div');
    ar.className = 'h-ar';
    ar.textContent = item.arabic || '';
    const en = document.createElement('div');
    en.className = 'h-en';
    en.dir = 'ltr';
    en.textContent = item.english || '';
    const meta = document.createElement('div');
    meta.className = 'h-meta';
    const time = document.createElement('span');
    time.className = 'h-time';
    const when = new Date(item.at || Date.now());
    time.textContent = when.toLocaleString('ar-EG', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });
    const copy = document.createElement('button');
    copy.className = 'h-copy';
    copy.type = 'button';
    copy.textContent = 'انسخ';
    copy.addEventListener('click', async () => {
      await window.abber.copy(item.english || '');
      copy.textContent = 'اتنسخ';
      setTimeout(() => { copy.textContent = 'انسخ'; }, 1200);
    });
    meta.appendChild(time);
    meta.appendChild(copy);
    box.appendChild(ar);
    box.appendChild(en);
    box.appendChild(meta);
    historyList.appendChild(box);
  }
}

async function openHistory() {
  historyCache = await window.abber.history();
  renderHistory(historyCache);
  historySearch.value = '';
  historySheet.hidden = false;
}

async function init() {
  state = await window.abber.getState();
  const settings = state.settings || {};
  applyTheme(settings.theme);
  hotkeyHint.textContent = (state.hotkeys.find((k) => k.id === settings.hotkey) || { label: 'Ctrl + Alt' }).label;
  hotkeySelect.innerHTML = '';
  for (const item of state.hotkeys) {
    const option = document.createElement('option');
    option.value = item.id;
    option.textContent = item.label;
    if (item.id === settings.hotkey) option.selected = true;
    hotkeySelect.appendChild(option);
  }
  autoPaste.checked = Boolean(settings.autoPaste);
  translatorSelect.value = settings.translator === 'local' ? 'local' : 'auto';
  dictArea.value = dictToText(settings.dictionary);
  startupSwitch.checked = Boolean(settings.openAtLogin);

  const engine = state.engine || {};
  if (engine.model) {
    engineNote.textContent = 'المحرك جاهز · النموذج محمّل';
    engineDetail.textContent = 'whisper.cpp على الجهاز · ' + Math.round((engine.modelBytes || 0) / (1024 * 1024)) + ' ميجا';
  } else {
    engineNote.textContent = 'محتاج تنزّل النموذج';
    engineDetail.textContent = 'النموذج مش موجود';
    modelBanner.hidden = false;
  }
  if (state.lastPair) showResult(state.lastPair.arabic, state.lastPair.english);
}

window.abber.onEvent((event) => {
  if (!event || !event.type) return;
  if (event.type === 'recording') {
    if (event.recording) setStatus('recording', 'بيسجّل…');
    else if (event.busy) setStatus('busy', 'بيحوّل…');
    else setStatus('idle', 'جاهز');
  }
  if (event.type === 'result') {
    setStatus('idle', event.inserted ? 'اتكتب في البرنامج اللي قدامك' : 'جاهز');
    showResult(event.arabic, event.english);
    if (event.fromClipboard) resultArabic.textContent = 'من الكليبورد: ' + event.arabic;
  }
  if (event.type === 'error') { setStatus('idle', 'جاهز'); showError(event.message); }
  if (event.type === 'need-model') modelBanner.hidden = false;
  if (event.type === 'model-progress') {
    progressTrack.hidden = false;
    const total = event.total || 1;
    const percent = Math.min(100, Math.round((event.received / total) * 100));
    progressFill.style.width = percent + '%';
    downloadButton.textContent = event.done ? 'خلص' : 'بنزّل… ' + percent + '%';
    if (event.done) { downloadButton.disabled = true; setTimeout(() => { modelBanner.hidden = true; }, 700); }
  }
});

recordButton.addEventListener('pointerdown', (event) => {
  if (state.engine && !state.engine.model) { modelBanner.hidden = false; return; }
  recordButton.setPointerCapture(event.pointerId);
  event.preventDefault();
  if (state.recording || state.busy) return;
  setStatus('recording', 'بيسجّل…');
  window.abber.start();
});
recordButton.addEventListener('pointerup', (event) => { event.preventDefault(); if (state.recording) { setStatus('busy', 'بيحوّل…'); window.abber.stop(); } });
recordButton.addEventListener('pointercancel', () => { if (state.recording) window.abber.stop(); });
recordButton.addEventListener('lostpointercapture', () => { if (state.recording) window.abber.stop(); });

copyButton.addEventListener('click', async () => {
  if (!lastEnglish) return;
  await window.abber.copy(lastEnglish);
  copyLabel.textContent = 'اتنسخ';
  copyButton.classList.add('done');
});

clipboardButton.addEventListener('click', async () => {
  setStatus('busy', 'بيحوّل…');
  const result = await window.abber.translateClipboard();
  setStatus('idle', 'جاهز');
  if (!result.ok) showError(result.error || 'مقدرتش أترجم الكليبورد');
});

$('btn-theme').addEventListener('click', async () => {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  applyTheme(next);
  state.settings = await window.abber.saveSettings({ theme: next });
});
$('btn-min').addEventListener('click', () => window.abber.minimize());
$('btn-close').addEventListener('click', () => window.abber.hide());
$('btn-settings').addEventListener('click', () => { sheet.hidden = false; });
$('btn-sheet-close').addEventListener('click', () => { sheet.hidden = true; });
$('btn-history').addEventListener('click', openHistory);
$('btn-history-close').addEventListener('click', () => { historySheet.hidden = true; });
$('btn-quit').addEventListener('click', () => window.abber.quit());

historySearch.addEventListener('input', () => {
  const q = historySearch.value.trim().toLowerCase();
  if (!q) { renderHistory(historyCache); return; }
  renderHistory(historyCache.filter((item) => (item.arabic || '').toLowerCase().includes(q) || (item.english || '').toLowerCase().includes(q)));
});
$('btn-history-clear').addEventListener('click', async () => {
  await window.abber.historyClear();
  historyCache = [];
  renderHistory([]);
});
$('btn-history-export').addEventListener('click', async () => {
  const result = await window.abber.historyExport();
  const button = $('btn-history-export');
  button.textContent = result.ok ? 'اتحفظ' : 'فشل';
  setTimeout(() => { button.textContent = 'صدّر CSV'; }, 1800);
});

downloadButton.addEventListener('click', async () => {
  downloadButton.disabled = true;
  progressTrack.hidden = false;
  const result = await window.abber.downloadModel();
  downloadButton.disabled = false;
  if (!result.ok) { downloadButton.textContent = 'حاول تاني'; showError('النموذج مش نزل: ' + (result.error || 'جرب تاني')); }
});

hotkeySelect.addEventListener('change', async () => {
  state.settings = await window.abber.saveSettings({ hotkey: hotkeySelect.value });
  hotkeyHint.textContent = hotkeySelect.options[hotkeySelect.selectedIndex].textContent;
});
autoPaste.addEventListener('change', async () => { state.settings = await window.abber.saveSettings({ autoPaste: autoPaste.checked }); });
translatorSelect.addEventListener('change', async () => { state.settings = await window.abber.saveSettings({ translator: translatorSelect.value }); });
startupSwitch.addEventListener('change', async () => { state.settings = await window.abber.saveSettings({ openAtLogin: startupSwitch.checked }); });
dictArea.addEventListener('change', async () => { state.settings = await window.abber.saveSettings({ dictionary: textToDict(dictArea.value) }); });

window.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  if (!sheet.hidden) sheet.hidden = true;
  if (!historySheet.hidden) historySheet.hidden = true;
});

init();
