const providerUrl = 'https://api.mymemory.translated.net/get';
const maxRequestBytes = 500;
const encoder = new TextEncoder();

export const hasArabic = text => /(?=\p{Letter})\p{Script=Arabic}/u.test(text);

// The provider limits a query by UTF-8 bytes, not by characters.
export function splitForProvider(text, maxBytes = maxRequestBytes) {
  if (!Number.isInteger(maxBytes) || maxBytes < 4) throw new RangeError('A chunk must fit a Unicode code point');
  const size = value => encoder.encode(value).length;
  const chunks = [];
  let chunk = '';
  const flush = () => {
    if (chunk.trim()) chunks.push(chunk.trim());
    chunk = '';
  };
  const append = unit => {
    if (size(chunk + unit) > maxBytes) flush();
    chunk += chunk ? unit : unit.trimStart();
  };

  const sentences = typeof Intl.Segmenter === 'function'
    ? Array.from(new Intl.Segmenter('ar', { granularity: 'sentence' }).segment(text), part => part.segment)
    : [text];
  for (const sentence of sentences) {
    if (size(sentence) <= maxBytes) {
      append(sentence);
      continue;
    }
    for (const word of sentence.match(/\S+\s*|\s+/gu) || []) {
      if (size(word) <= maxBytes) append(word);
      else for (const point of word) append(point);
    }
  }
  flush();
  return chunks;
}

function decodeEntities(text) {
  const named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”' };
  return text.replace(/&(#(?:x[\da-f]+|\d+)|[a-z]+);/gi, (entity, key) => {
    if (!key.startsWith('#')) return Object.hasOwn(named, key) ? named[key] : entity;
    const hexadecimal = key[1].toLowerCase() === 'x';
    const point = Number.parseInt(key.slice(hexadecimal ? 2 : 1), hexadecimal ? 16 : 10);
    return point > 0 && point <= 0x10ffff && !(point >= 0xd800 && point <= 0xdfff)
      ? String.fromCodePoint(point)
      : entity;
  }).trim();
}

function withTimeout(signal, milliseconds) {
  const controller = new AbortController();
  const abort = () => controller.abort(signal.reason);
  if (signal?.aborted) abort();
  else signal?.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(() => controller.abort(new DOMException('Translation timed out', 'TimeoutError')), milliseconds);
  return {
    signal: controller.signal,
    dispose() {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
    },
  };
}

export async function translateOnDevice(text, { signal, onProgress = () => {} } = {}) {
  const api = globalThis.Translator;
  if (!api?.availability || !api?.create) return null;
  const languages = { sourceLanguage: 'ar', targetLanguage: 'en' };
  const attempt = withTimeout(signal, 60_000);
  let translator;

  try {
    attempt.signal.throwIfAborted();
    const availability = await api.availability(languages);
    attempt.signal.throwIfAborted();
    if (availability === 'unavailable') return null;
    if (availability === 'downloadable' && globalThis.navigator?.userActivation?.isActive === false) return null;
    if (availability !== 'available') onProgress(0);
    translator = await api.create({
      ...languages,
      signal: attempt.signal,
      monitor(monitor) {
        monitor.addEventListener('downloadprogress', event => onProgress(Math.round(event.loaded * 100)));
      },
    });
    const translation = (await translator.translate(text, { signal: attempt.signal })).trim();
    return translation && translation !== text ? translation : null;
  } finally {
    attempt.dispose();
    translator?.destroy();
  }
}

export async function translateExternally(text, { signal, fetcher = globalThis.fetch } = {}) {
  const attempt = withTimeout(signal, 18_000);
  const translated = [];

  try {
    for (const part of splitForProvider(text)) {
      attempt.signal.throwIfAborted();
      const url = new URL(providerUrl);
      url.search = new URLSearchParams({ q: part, langpair: 'ar|en' });
      const response = await fetcher(url, {
        signal: attempt.signal,
        cache: 'no-store',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        redirect: 'error',
      });
      if (response.status === 429) throw new Error('RATE_LIMIT');
      if (!response.ok) throw new Error('PROVIDER_ERROR');
      const data = await response.json();
      if (Number(data.responseStatus) === 429) throw new Error('RATE_LIMIT');
      if (Number(data.responseStatus) !== 200 || typeof data.responseData?.translatedText !== 'string') {
        throw new Error('PROVIDER_ERROR');
      }
      const output = decodeEntities(data.responseData.translatedText);
      if (!output || (hasArabic(part) && output === part)) throw new Error('EMPTY_TRANSLATION');
      translated.push(output);
    }
    if (!translated.length) throw new Error('EMPTY_TRANSLATION');
    return translated.join(' ');
  } finally {
    attempt.dispose();
  }
}
