let ctx = null, stream = null, node = null, sink = null;
let recording = false;
let chunks = [];
let peak = 0;
let startedAt = 0;
let maxTimer = null;

const MAX_MS = 60000;

async function ensureGraph() {
  if (ctx) return;
  stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      sampleRate: 16000,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true
    }
  });
  ctx = new AudioContext({ sampleRate: 16000 });
  await ctx.resume();
  const source = ctx.createMediaStreamSource(stream);
  node = ctx.createScriptProcessor(4096, 1, 1);
  sink = ctx.createGain();
  sink.gain.value = 0;
  node.onaudioprocess = (event) => {
    if (!recording) return;
    const data = event.inputBuffer.getChannelData(0);
    const copy = new Float32Array(data.length);
    copy.set(data);
    chunks.push(copy);
    for (let i = 0; i < copy.length; i += 1) {
      const v = Math.abs(copy[i]);
      if (v > peak) peak = v;
    }
  };
  source.connect(node);
  node.connect(sink);
  sink.connect(ctx.destination);
}

function encodeWav(samples, sampleRate) {
  const bytes = samples.length * 2;
  const buffer = new ArrayBuffer(44 + bytes);
  const view = new DataView(buffer);
  const writeString = (offset, text) => {
    for (let i = 0; i < text.length; i += 1) view.setUint8(offset + i, text.charCodeAt(i));
  };
  writeString(0, 'RIFF');
  view.setUint32(4, 36 + bytes, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(36, 'data');
  view.setUint32(40, bytes, true);
  let offset = 44;
  for (let i = 0; i < samples.length; i += 1, offset += 2) {
    let s = samples[i];
    if (s > 1) s = 1;
    if (s < -1) s = -1;
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return buffer;
}

async function start() {
  try {
    await ensureGraph();
    if (ctx.state === 'suspended') await ctx.resume();
    chunks = [];
    peak = 0;
    recording = true;
    startedAt = performance.now();
    clearTimeout(maxTimer);
    maxTimer = setTimeout(() => { if (recording) stop(); }, MAX_MS);
  } catch (err) {
    window.capture.error('mic:' + (err && err.message ? err.message : 'unknown'));
  }
}

function stop() {
  if (!recording) return;
  recording = false;
  clearTimeout(maxTimer);
  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  const merged = new Float32Array(total);
  let at = 0;
  for (const c of chunks) { merged.set(c, at); at += c.length; }
  chunks = [];
  const sampleRate = ctx ? ctx.sampleRate : 16000;
  const wav = encodeWav(merged, sampleRate);
  window.capture.send({
    buffer: wav,
    durationMs: Math.round(total / sampleRate * 1000),
    peak,
    sampleRate
  });
}

window.capture.onStart(() => { start(); });
window.capture.onStop(() => { stop(); });
