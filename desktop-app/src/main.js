'use strict';

const { app, BrowserWindow, ipcMain, Tray, Menu, nativeImage, clipboard, screen, session, Notification } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const { spawn, spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const IS_WIN = process.platform === 'win32';
const IS_MAC = process.platform === 'darwin';
const IS_LINUX = process.platform === 'linux';
const NATIVE = path.join(ROOT, 'native', IS_WIN ? 'abber-native.exe' : 'abber-native');
function pickEngine() {
  const candidates = IS_WIN
    ? [path.join(ROOT, 'engine', 'whisper-cli.exe')]
    : [path.join(ROOT, 'engine', 'whisper-cli'), path.join(ROOT, 'engine', 'linux', 'whisper-cli')];
  for (const candidate of candidates) {
    try { if (fs.existsSync(candidate)) return candidate; } catch (err) { /* ignore */ }
  }
  return candidates[0];
}
const ENGINE = pickEngine();
const MODEL_NAME = 'ggml-small-q5_1.bin';
const BUNDLED_MODEL = path.join(ROOT, 'models', MODEL_NAME);
const MODEL_URL = 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/' + MODEL_NAME;
const MODEL_SHA = 'ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb';
const MODEL_BYTES = 190085487;

const DEFAULT_SETTINGS = {
  hotkey: 'Ctrl+Alt',
  autoPaste: true,
  translator: 'auto',
  language: 'auto',
  theme: 'light',
  dictionary: [],
  openAtLogin: false,
  preview: false
};

const HOTKEYS = {
  'Ctrl+Alt': { keys: [17, 18], label: 'Ctrl + Alt' },
  'Ctrl+Shift': { keys: [17, 16], label: 'Ctrl + Shift' },
  'Alt+Space': { keys: [18, 32], label: 'Alt + Space' },
  'F8': { keys: [119], label: 'F8' }
};

/* على الماك الهوك بيرجع keyCodes بتاعة كوارتز، مش VK بتاعة ويندوز */
const MAC_KEYCODES = { 17: 59, 18: 58, 16: 56, 32: 49, 119: 100 };

function platformKeys(keys) {
  if (!IS_MAC) return keys;
  return keys.map((code) => MAC_KEYCODES[code] || code);
}

let settings = Object.assign({}, DEFAULT_SETTINGS);
let settingsPath = '';
let mainWindow = null;
let overlayWindow = null;
let captureWindow = null;
let tray = null;
let keyProc = null;
let keyReady = false;
let downKeys = new Set();
let recording = false;
let busy = false;
let targetHwnd = 0;
let safetyTimer = null;
let lastPair = null;
let overlayHideTimer = null;
let downloading = false;
let quitting = false;

function send(window, channel, payload) {
  if (window && !window.isDestroyed() && window.webContents) {
    window.webContents.send(channel, payload);
  }
}

function uiEvent(payload) {
  send(mainWindow, 'ui:event', payload);
}

function overlayState(state) {
  send(overlayWindow, 'overlay:state', state);
}

function loadSettings() {
  settingsPath = path.join(app.getPath('userData'), 'settings.json');
  try {
    const raw = fs.readFileSync(settingsPath, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      settings = Object.assign({}, DEFAULT_SETTINGS, parsed);
    }
  } catch (err) {
    settings = Object.assign({}, DEFAULT_SETTINGS);
  }
  if (!HOTKEYS[settings.hotkey]) settings.hotkey = DEFAULT_SETTINGS.hotkey;
}

function saveSettings(patch) {
  if (patch && typeof patch === 'object') {
    settings = Object.assign({}, settings, patch);
    if (!HOTKEYS[settings.hotkey]) settings.hotkey = DEFAULT_SETTINGS.hotkey;
  }
  try {
    fs.mkdirSync(path.dirname(settingsPath), { recursive: true });
    fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2), 'utf8');
  } catch (err) {
    /* settings stay in memory */
  }
  return settings;
}

function historyPath() {
  return path.join(app.getPath('userData'), 'history.json');
}

function loadHistory() {
  try {
    const raw = fs.readFileSync(historyPath(), 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 100) : [];
  } catch (err) {
    return [];
  }
}

function saveHistory(list) {
  try {
    fs.mkdirSync(path.dirname(historyPath()), { recursive: true });
    fs.writeFileSync(historyPath(), JSON.stringify(list.slice(0, 100), null, 1), 'utf8');
  } catch (err) { /* ignore */ }
}

function addHistory(entry) {
  const list = loadHistory();
  list.unshift(entry);
  saveHistory(list);
  return list.slice(0, 100);
}

function applyDictionary(text) {
  let value = text;
  const entries = Array.isArray(settings.dictionary) ? settings.dictionary : [];
  for (const item of entries) {
    if (!item || !item.from || !item.to) continue;
    const from = String(item.from).trim();
    const to = String(item.to).trim();
    if (!from) continue;
    if (/[\u0600-\u06FF]/.test(from)) {
      value = value.split(from).join(to);
    } else {
      const escaped = from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      value = value.replace(new RegExp('\\b' + escaped + '\\b', 'gi'), to);
    }
  }
  return value;
}

function directionOf(text) {
  return /[\u0600-\u06FF]/.test(text) ? 'ar-en' : 'en-ar';
}

function modelPath() {
  if (fs.existsSync(BUNDLED_MODEL)) return BUNDLED_MODEL;
  const local = path.join(app.getPath('userData'), 'models', MODEL_NAME);
  if (fs.existsSync(local)) return local;
  return '';
}

function engineStatus() {
  const model = modelPath();
  return {
    engine: fs.existsSync(ENGINE),
    model: Boolean(model),
    modelPath: model,
    modelBytes: model ? fs.statSync(model).size : 0,
    modelBundled: fs.existsSync(BUNDLED_MODEL),
    native: fs.existsSync(NATIVE),
    platform: process.platform
  };
}

/* ---------- windows ---------- */

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 460,
    height: 700,
    minWidth: 420,
    minHeight: 620,
    show: false,
    frame: false,
    backgroundColor: '#faf7ee',
    icon: path.join(ROOT, 'assets', 'icon-256.png'),
    title: 'عَبِّر',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
      spellcheck: false
    }
  });
  mainWindow.loadFile(path.join(ROOT, 'ui', 'index.html'));
  mainWindow.once('ready-to-show', () => { mainWindow.show(); });
  mainWindow.on('close', (event) => {
    if (!quitting) {
      event.preventDefault();
      mainWindow.hide();
      notifyTrayOnce();
    }
  });
  mainWindow.on('closed', () => { mainWindow = null; });
}

function createOverlay() {
  overlayWindow = new BrowserWindow({
    width: 280,
    height: 132,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    focusable: false,
    hasShadow: false,
    acceptFirstMouse: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload-overlay.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false
    }
  });
  overlayWindow.setAlwaysOnTop(true, 'screen-saver');
  overlayWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  overlayWindow.setIgnoreMouseEvents(true, { forward: true });
  overlayWindow.loadFile(path.join(ROOT, 'ui', 'overlay.html'));
}

function createCaptureWindow() {
  captureWindow = new BrowserWindow({
    width: 200,
    height: 120,
    show: false,
    frame: false,
    skipTaskbar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload-capture.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false
    }
  });
  captureWindow.loadFile(path.join(ROOT, 'ui', 'capture.html'));
}

function placeOverlay() {
  if (!overlayWindow) return;
  const point = screen.getCursorScreenPoint();
  const display = screen.getDisplayNearestPoint(point);
  const area = display.workArea;
  const bounds = overlayWindow.getBounds();
  const x = Math.round(area.x + (area.width - bounds.width) / 2);
  const y = Math.round(area.y + area.height - bounds.height - 90);
  overlayWindow.setPosition(x, y, false);
}

function showOverlay(state) {
  if (!overlayWindow) return;
  clearTimeout(overlayHideTimer);
  placeOverlay();
  overlayState(state);
  overlayWindow.showInactive();
}

function hideOverlaySoon(delay) {
  clearTimeout(overlayHideTimer);
  overlayHideTimer = setTimeout(() => {
    if (overlayWindow) overlayWindow.hide();
  }, delay || 0);
}

/* ---------- tray ---------- */

function createTray() {
  const icon = nativeImage.createFromPath(path.join(ROOT, 'assets', 'tray-32.png'));
  tray = new Tray(icon.isEmpty() ? nativeImage.createFromPath(path.join(ROOT, 'assets', 'icon-32.png')) : icon);
  tray.setToolTip('عَبِّر — اتكلم بالعربي، يطلع بالإنجليزي');
  const menu = Menu.buildFromTemplate([
    { label: 'افتح عبّر', click: () => showMain() },
    { label: 'سجّل دلوقتي', click: () => { showMain(); startRecording('tray'); } },
    { type: 'separator' },
    { label: 'خروج', click: () => { quitting = true; app.quit(); } }
  ]);
  tray.setContextMenu(menu);
  tray.on('click', () => showMain());
}

function showMain() {
  if (!mainWindow) { createMainWindow(); return; }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

let trayNoticeShown = false;
function notifyTrayOnce() {
  if (trayNoticeShown) return;
  trayNoticeShown = true;
  try {
    if (Notification.isSupported()) {
      new Notification({
        title: 'عبّر لسه شغال',
        body: 'التطبيق في شريط المهام. اضغط Ctrl + Alt في أي برنامج عشان تسجل.',
        silent: true
      }).show();
    }
  } catch (err) { /* ignore */ }
}

/* ---------- native helpers ---------- */

function getForegroundHwnd() {
  if (!(IS_WIN || IS_MAC) || !fs.existsSync(NATIVE)) return 0;
  try {
    const result = spawnSync(NATIVE, ['getfg'], { timeout: 2000, encoding: 'utf8' });
    const value = parseInt(String(result.stdout || '').trim(), 10);
    return Number.isFinite(value) ? value : 0;
  } catch (err) {
    return 0;
  }
}

function ourHwnd() {
  if (!mainWindow) return 0;
  try {
    const handle = mainWindow.getNativeWindowHandle();
    if (!handle || handle.length < 4) return 0;
    return Number(handle.readBigUInt64LE ? handle.readBigUInt64LE(0) : handle.readUInt32LE(0));
  } catch (err) {
    return 0;
  }
}

function pasteInto(hwnd) {
  if (!(IS_WIN || IS_MAC) || !fs.existsSync(NATIVE)) return false;
  try {
    if (IS_MAC && hwnd) {
      const script = 'tell application "System Events" to set frontmost of (first process whose unix id is ' + Number(hwnd) + ') to true';
      spawn('/usr/bin/osascript', ['-e', script], { stdio: 'ignore' }).on('error', () => {});
    }
    const child = spawn(NATIVE, ['paste', String(hwnd)], { stdio: 'ignore', windowsHide: true });
    child.on('error', () => {});
    return true;
  } catch (err) {
    return false;
  }
}

function startKeyListener() {
  if (!(IS_WIN || IS_MAC) || !fs.existsSync(NATIVE)) return;
  stopKeyListener();
  keyReady = false;
  try {
    keyProc = spawn(NATIVE, ['keys'], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  } catch (err) {
    keyProc = null;
    return;
  }
  let buffer = '';
  keyProc.stdout.on('data', (chunk) => {
    buffer += chunk.toString('utf8');
    let index = buffer.indexOf('\n');
    while (index >= 0) {
      const line = buffer.slice(0, index).trim();
      buffer = buffer.slice(index + 1);
      index = buffer.indexOf('\n');
      if (!line) continue;
      if (line === 'READY') { keyReady = true; continue; }
      if (line.startsWith('ERR')) continue;
      const parts = line.split(/\s+/);
      const code = parseInt(parts[1], 10);
      if (!Number.isFinite(code)) continue;
      if (parts[0] === 'D') handleKeyDown(code);
      else if (parts[0] === 'U') handleKeyUp(code);
    }
  });
  keyProc.on('exit', () => {
    keyReady = false;
    keyProc = null;
    if (!quitting) setTimeout(() => { if (!quitting) startKeyListener(); }, 1500);
  });
  keyProc.on('error', () => { keyProc = null; });
}

function stopKeyListener() {
  if (keyProc) {
    try { keyProc.stdin.end(); } catch (err) { /* ignore */ }
    try { keyProc.kill(); } catch (err) { /* ignore */ }
    keyProc = null;
  }
  keyReady = false;
  downKeys = new Set();
}

function comboKeys() {
  const combo = HOTKEYS[settings.hotkey] || HOTKEYS['Ctrl+Alt'];
  return platformKeys(combo.keys);
}

function handleKeyDown(code) {
  if (downKeys.has(code)) return;
  downKeys.add(code);
  if (recording || busy) return;
  const needed = comboKeys();
  if (needed.every((key) => downKeys.has(key))) startRecording('hotkey');
}

function handleKeyUp(code) {
  const wasDown = downKeys.has(code);
  downKeys.delete(code);
  if (!wasDown) return;
  const needed = comboKeys();
  if (recording && needed.includes(code)) stopRecording();
}

/* ---------- recording ---------- */

function startRecording(source) {
  if (recording || busy) return { ok: false, reason: 'busy' };
  if (!engineStatus().model) {
    showMain();
    uiEvent({ type: 'need-model' });
    return { ok: false, reason: 'no-model' };
  }
  recording = true;
  targetHwnd = (IS_WIN || IS_MAC) ? getForegroundHwnd() : 0;
  showOverlay({ state: 'recording' });
  send(captureWindow, 'capture:start');
  uiEvent({ type: 'recording', recording: true, source: source || 'button' });
  clearTimeout(safetyTimer);
  safetyTimer = setTimeout(() => { if (recording) stopRecording(); }, 61000);
  return { ok: true };
}

function stopRecording() {
  if (!recording) return { ok: false };
  recording = false;
  clearTimeout(safetyTimer);
  busy = true;
  send(captureWindow, 'capture:stop');
  showOverlay({ state: 'thinking' });
  uiEvent({ type: 'recording', recording: false, busy: true });
  return { ok: true };
}

function cancelRecording() {
  if (recording) {
    recording = false;
    clearTimeout(safetyTimer);
    send(captureWindow, 'capture:stop');
    hideOverlaySoon(0);
    uiEvent({ type: 'recording', recording: false, busy: false });
  }
  return { ok: true };
}

ipcMain.on('capture:error', (_event, message) => {
  recording = false;
  busy = false;
  hideOverlaySoon(0);
  uiEvent({ type: 'error', message: message === 'mic:NotAllowedError' ? 'التطبيق محتاج إذن المايك' : 'مش قادر أوصل للمايك. اتأكد إن فيه مايك متوصل.' });
});

ipcMain.on('capture:result', (_event, payload) => {
  handleAudio(payload).catch((err) => {
    busy = false;
    hideOverlaySoon(0);
    uiEvent({ type: 'error', message: 'حصلت مشكلة: ' + (err && err.message ? err.message : 'غير معروف') });
  });
});

async function handleAudio(payload) {
  if (!payload || !payload.buffer) throw new Error('no audio');
  const buffer = Buffer.from(payload.buffer);
  const durationMs = payload.durationMs || 0;
  const peak = payload.peak || 0;
  if (process.env.ABBER_TEST) console.log('TEST audio:', durationMs, 'ms peak', peak);
  if (durationMs < 350 || peak < 0.006) {
    busy = false;
    hideOverlaySoon(0);
    uiEvent({ type: 'error', message: 'ما سمعتش كلام. قرّب من المايك وجرب تاني.' });
    return;
  }
  const stamp = Date.now();
  const wavPath = path.join(os.tmpdir(), 'abber-' + stamp + '.wav');
  fs.writeFileSync(wavPath, buffer);
  try {
    const arabic = (await runWhisper(wavPath, false, stamp)).trim();
    if (!arabic) {
      busy = false;
      hideOverlaySoon(0);
      uiEvent({ type: 'error', message: 'ما سمعتش كلام واضح. جرب تاني.' });
      return;
    }
    const dir = directionOf(arabic);
    let english = await translateText(arabic, wavPath, stamp, dir);
    english = applyDictionary(english);
    if (process.env.ABBER_TEST) console.log('TEST AR:', arabic, '| EN:', english, '| dir:', dir);
    lastPair = { arabic, english, at: stamp, dir };
    addHistory({ id: stamp, arabic, english, dir, at: stamp });
    busy = false;
    showOverlay({ state: 'done' });
    hideOverlaySoon(900);
    insertText(english);
    uiEvent({ type: 'result', arabic, english, durationMs, inserted: shouldPaste(), dir });
  } finally {
    try { fs.unlinkSync(wavPath); } catch (err) { /* ignore */ }
    for (const suffix of ['.txt', '.srt', '.vtt', '.json', '.csv']) {
      try { fs.unlinkSync(path.join(os.tmpdir(), 'abber-' + stamp + suffix)); } catch (err) { /* ignore */ }
    }
  }
}

function shouldPaste() {
  if (!settings.autoPaste || !(IS_WIN || IS_MAC)) return false;
  if (!targetHwnd) return false;
  if (targetHwnd === ourHwnd()) return false;
  return true;
}

function insertText(text) {
  clipboard.writeText(text);
  if (shouldPaste()) pasteInto(targetHwnd);
}

function runWhisper(wavPath, translate, stamp) {
  return new Promise((resolve, reject) => {
    const outBase = path.join(os.tmpdir(), 'abber-' + stamp);
    const threads = Math.max(2, Math.min(8, (os.cpus() || []).length || 4));
    const args = ['-m', modelPath(), '-f', wavPath, '-l', settings.language || 'auto', '-nt', '-np', '-otxt', '-of', outBase, '-t', String(threads)];
    if (translate) args.push('-tr');
    let stderr = '';
    let child;
    try {
      child = spawn(ENGINE, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    } catch (err) {
      reject(err);
      return;
    }
    const timer = setTimeout(() => {
      try { child.kill(); } catch (err) { /* ignore */ }
      reject(new Error('المحرك خد وقت طويل'));
    }, 180000);
    child.stdout.on('data', () => {});
    child.stderr.on('data', (chunk) => { stderr += chunk.toString('utf8').slice(0, 2000); });
    child.on('error', (err) => { clearTimeout(timer); reject(err); });
    child.on('close', (code) => {
      clearTimeout(timer);
      let text = '';
      try { text = fs.readFileSync(outBase + '.txt', 'utf8'); } catch (err) { text = ''; }
      text = cleanText(text);
      if (!text && code !== 0) {
        reject(new Error('المحرك وقف (كود ' + code + ')'));
        return;
      }
      resolve(text);
    });
  });
}

function cleanText(text) {
  return String(text || '')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.,،-]+/, '')
    .trim();
}

async function translateText(text, wavPath, stamp, dir) {
  const direction = dir || directionOf(text);
  const sl = direction === 'en-ar' ? 'en' : 'ar';
  const tl = direction === 'en-ar' ? 'ar' : 'en';
  if (settings.translator !== 'local') {
    const providers = [googleTranslate, myMemoryTranslate];
    for (const provider of providers) {
      try {
        const result = await provider(text, sl, tl);
        if (result) return polish(result);
      } catch (err) { /* try next */ }
    }
  }
  if (direction === 'en-ar') return polish(text);
  const local = (await runWhisper(wavPath, true, stamp)).trim();
  return polish(local || text);
}

function polish(text) {
  let value = cleanText(text);
  if (!value) return value;
  value = value.replace(/\s+([,.!?])/g, '$1');
  value = value.charAt(0).toUpperCase() + value.slice(1);
  if (!/[.!?]$/.test(value)) value += '.';
  return value;
}

async function googleTranslate(text, sl, tl) {
  const url = 'https://translate.googleapis.com/translate_a/single?client=gtx&sl=' + sl + '&tl=' + tl + '&dt=t&q=' + encodeURIComponent(text);
  const response = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0' } });
  if (!response.ok) throw new Error('google ' + response.status);
  const data = await response.json();
  if (!Array.isArray(data) || !Array.isArray(data[0])) throw new Error('google shape');
  const joined = data[0].map((part) => (Array.isArray(part) ? part[0] : '')).join('');
  return joined || '';
}

async function myMemoryTranslate(text, sl, tl) {
  const url = 'https://api.mymemory.translated.net/get?q=' + encodeURIComponent(text) + '&langpair=' + sl + '%7C' + tl;
  const response = await fetch(url);
  if (!response.ok) throw new Error('mymemory ' + response.status);
  const data = await response.json();
  const value = data && data.responseData && data.responseData.translatedText ? String(data.responseData.translatedText) : '';
  if (!value || /MYMEMORY WARNING/i.test(value) || /QUERY LENGTH LIMIT/i.test(value)) throw new Error('mymemory empty');
  return value;
}

/* ---------- model download ---------- */

function hashFile(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

async function downloadModel() {
  if (downloading) return { ok: false, reason: 'busy' };
  downloading = true;
  const dest = path.join(app.getPath('userData'), 'models', MODEL_NAME);
  const part = dest + '.part';
  try {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    let start = 0;
    try { start = fs.statSync(part).size; } catch (err) { start = 0; }
    const headers = {};
    if (start > 0) headers.range = 'bytes=' + start + '-';
    let response = await fetch(MODEL_URL, { redirect: 'follow', headers });
    if (response.status === 416) {
      try { fs.unlinkSync(part); } catch (err) { /* ignore */ }
      start = 0;
      response = await fetch(MODEL_URL, { redirect: 'follow' });
    }
    if (!response.ok || !response.body) throw new Error('HTTP ' + response.status);
    const append = start > 0 && response.status === 206;
    if (!append) start = 0;
    let total = MODEL_BYTES;
    const range = response.headers.get('content-range');
    if (range && range.indexOf('/') > -1) total = Number(range.split('/')[1]) || MODEL_BYTES;
    else total = start + (Number(response.headers.get('content-length')) || MODEL_BYTES);
    const handle = fs.createWriteStream(part, { flags: append ? 'a' : 'w' });
    let received = start;
    let lastTick = 0;
    if (process.env.ABBER_TEST_DOWNLOAD) console.log('DL start', start, 'status', response.status, 'append', append, 'total', total);
    uiEvent({ type: 'model-progress', received, total, resumed: append });
    for await (const chunk of response.body) {
      const buf = Buffer.from(chunk);
      received += buf.length;
      if (!handle.write(buf)) await new Promise((resolve) => handle.once('drain', resolve));
      const now = Date.now();
      if (now - lastTick > 250) {
        lastTick = now;
        uiEvent({ type: 'model-progress', received, total });
      }
    }
    await new Promise((resolve) => handle.end(resolve));
    const digest = await hashFile(part);
    if (MODEL_SHA && MODEL_SHA.length === 64 && digest !== MODEL_SHA) {
      try { fs.unlinkSync(part); } catch (err) { /* ignore */ }
      throw new Error('الملف اللي نزل مش سليم (checksum)');
    }
    fs.renameSync(part, dest);
    uiEvent({ type: 'model-progress', received, total, done: true });
    return { ok: true, bytes: received };
  } catch (err) {
    let kept = 0;
    try { kept = fs.statSync(part).size; } catch (e) { kept = 0; }
    return { ok: false, error: err && err.message ? err.message : 'download failed', keptBytes: kept };
  } finally {
    downloading = false;
  }
}

/* ---------- ipc ---------- */

ipcMain.handle('rec:start', () => startRecording('button'));
ipcMain.handle('rec:stop', () => stopRecording());
ipcMain.handle('rec:cancel', () => cancelRecording());
ipcMain.handle('app:copy', (_event, text) => {
  clipboard.writeText(String(text || ''));
  return { ok: true };
});
ipcMain.handle('app:state', () => ({
  settings,
  hotkeys: Object.keys(HOTKEYS).map((key) => ({ id: key, label: HOTKEYS[key].label })),
  engine: engineStatus(),
  lastPair,
  platform: process.platform
}));
ipcMain.handle('app:save-settings', (_event, patch) => {
  const next = saveSettings(patch);
  if (patch && Object.prototype.hasOwnProperty.call(patch, 'openAtLogin')) {
    try { app.setLoginItemSettings({ openAtLogin: Boolean(next.openAtLogin) }); } catch (err) { /* ignore */ }
  }
  return next;
});
ipcMain.handle('app:history', () => loadHistory());
ipcMain.handle('app:history-clear', () => { saveHistory([]); return { ok: true }; });
ipcMain.handle('app:history-delete', (_event, id) => {
  const list = loadHistory().filter((item) => String(item.id) !== String(id));
  saveHistory(list);
  return list;
});
ipcMain.handle('app:history-export', () => {
  const list = loadHistory();
  const lines = ['date,direction,arabic,english'];
  for (const item of list) {
    const when = new Date(item.at || Date.now()).toISOString();
    const esc = (v) => '"' + String(v || '').replace(/"/g, '""') + '"';
    lines.push([esc(when), esc(item.dir || ''), esc(item.arabic), esc(item.english)].join(','));
  }
  const target = path.join(app.getPath('downloads'), 'abber-history.csv');
  try {
    fs.writeFileSync(target, '\ufeff' + lines.join('\n'), 'utf8');
    return { ok: true, path: target };
  } catch (err) {
    return { ok: false, error: err && err.message };
  }
});
ipcMain.handle('app:translate-clipboard', async () => {
  const text = String(clipboard.readText() || '').trim();
  if (!text) return { ok: false, error: 'الكليبورد فاضي' };
  if (busy) return { ok: false, error: 'فيه حاجة شغالة دلوقتي' };
  busy = true;
  try {
    const dir = directionOf(text);
    let english = await translateText(text, '', Date.now(), dir);
    english = applyDictionary(english);
    lastPair = { arabic: text, english, at: Date.now(), dir };
    addHistory({ id: Date.now(), arabic: text, english, dir, at: Date.now() });
    clipboard.writeText(english);
    uiEvent({ type: 'result', arabic: text, english, inserted: false, dir, fromClipboard: true });
    return { ok: true, english };
  } catch (err) {
    return { ok: false, error: err && err.message };
  } finally {
    busy = false;
  }
});
ipcMain.handle('app:download-model', () => downloadModel());
ipcMain.handle('win:quit', () => { quitting = true; app.quit(); });
ipcMain.handle('win:minimize', () => { if (mainWindow) mainWindow.minimize(); });
ipcMain.handle('win:hide', () => { if (mainWindow) mainWindow.hide(); });

/* ---------- lifecycle ---------- */

app.disableHardwareAcceleration = app.disableHardwareAcceleration || function () {};

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => showMain());

  app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

  app.whenReady().then(() => {
    if (process.platform === 'win32') app.setAppUserModelId('com.peso.abber');
    loadSettings();
    const allowed = new Set(['media', 'audioCapture', 'mediaKeySystem', 'speechRecognition']);
    session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
      callback(allowed.has(permission));
    });
    if (session.defaultSession.setPermissionCheckHandler) {
      session.defaultSession.setPermissionCheckHandler((_wc, permission) => allowed.has(permission));
    }
    try { app.setLoginItemSettings({ openAtLogin: Boolean(settings.openAtLogin) }); } catch (err) { /* ignore */ }
    createMainWindow();
    createOverlay();
    createCaptureWindow();
    try { createTray(); } catch (err) { tray = null; }
    startKeyListener();

    if (process.env.ABBER_TEST_UI) {
      setTimeout(async () => {
        const shot = async (name) => {
          const img = await mainWindow.webContents.capturePage();
          fs.writeFileSync('/tmp/ui-' + name + '.png', img.toPNG());
        };
        const js = (code) => mainWindow.webContents.executeJavaScript(code).catch(() => {});
        await new Promise((r) => setTimeout(r, 1800));
        await shot('home');
        await js("document.getElementById('btn-theme').click()");
        await new Promise((r) => setTimeout(r, 700));
        await shot('dark');
        await js("document.getElementById('btn-theme').click(); document.getElementById('btn-settings').click()");
        await new Promise((r) => setTimeout(r, 700));
        await shot('settings');
        await js("document.getElementById('btn-settings').click(); document.getElementById('btn-history').click()");
        await new Promise((r) => setTimeout(r, 900));
        await shot('history');
        console.log('UI SHOTS DONE');
      }, 800);
    }
    if (process.env.ABBER_TEST_DOWNLOAD) {
      setTimeout(() => {
        downloadModel().then((result) => console.log('DL RESULT', JSON.stringify(result)));
      }, 1200);
    }
    if (process.env.ABBER_TEST) {
      setTimeout(() => startRecording('test'), 2500);
      setTimeout(() => stopRecording(), 11500);
    }

    const selftestIndex = process.argv.indexOf('--selftest');
    if (selftestIndex > -1) {
      const wav = process.argv[selftestIndex + 1];
      runSelfTest(wav).finally(() => { quitting = true; app.quit(); });
    }
  });

  app.on('before-quit', () => { quitting = true; stopKeyListener(); });
  app.on('window-all-closed', () => { /* stay in tray */ });
}

async function runSelfTest(wavPath) {
  const stamp = Date.now();
  try {
    console.log('engine:', JSON.stringify(engineStatus()));
    const arabic = await runWhisper(wavPath, false, stamp);
    console.log('AR:', arabic);
    const english = await translateText(arabic, wavPath, stamp);
    console.log('EN:', english);
  } catch (err) {
    console.log('FAIL:', err && err.message ? err.message : String(err));
  }
}
