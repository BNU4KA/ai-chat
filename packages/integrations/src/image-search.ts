import sharp from 'sharp';
import { downloadPublic } from './public-download.ts';

const MAX_CANDIDATES = 6;
const MAX_INPUT_BYTES = 3 * 1024 * 1024;
const MAX_INPUT_PIXELS = 8_000_000;

export interface ImageCandidate {
  url: string;
  caption?: string;
  source: string;
}

function safeHttps(raw: unknown) {
  if (typeof raw !== 'string' || raw.length > 2048) return;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return;
    url.hash = '';
    return url;
  } catch {
    return;
  }
}

function array(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

async function boundedResponse(response: Response) {
  const maxBytes = 512 * 1024;
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Empty image search response');
  try {
    if (Number(response.headers.get('content-length') ?? 0) > maxBytes)
      throw new Error('Image search response is too large');
    let size = 0;
    const chunks: Uint8Array[] = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return record(JSON.parse(Buffer.concat(chunks, size).toString('utf8')));
      size += value.byteLength;
      if (size > maxBytes) throw new Error('Image search response is too large');
      chunks.push(value);
    }
  } finally {
    void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

export async function searchImages(
  apiKey: string,
  query: string,
  signal: AbortSignal,
  fetchImpl: typeof fetch = fetch,
) {
  const response = await fetchImpl('https://api.tavily.com/search', {
    method: 'POST',
    headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
    redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
    body: JSON.stringify({
      query,
      search_depth: 'basic',
      max_results: 5,
      include_images: true,
      include_image_descriptions: true,
      include_usage: true,
    }),
  });
  if (!response.ok) {
    void response.body?.cancel().catch(() => undefined);
    throw new Error('Image search is unavailable');
  }
  const data = await boundedResponse(response);
  const candidates = new Map<string, ImageCandidate>();
  const publishers = new Map<string, string>();
  const sources = array(data.results)
    .slice(0, 5)
    .flatMap((raw) => {
      const source = record(raw);
      const hostname = safeHttps(source.url)?.hostname;
      if (!hostname) return [];
      const entries = array(source.images).slice(0, 12);
      for (const entry of entries) {
        const url = safeHttps(typeof entry === 'string' ? entry : record(entry).url);
        if (url && !publishers.has(url.href)) publishers.set(url.href, hostname);
      }
      return entries;
    });
  for (const raw of [...array(data.images).slice(0, 16), ...sources]) {
    const item = record(raw);
    const url = safeHttps(typeof raw === 'string' ? raw : item.url);
    if (!url || candidates.has(url.href)) continue;
    const caption =
      typeof item.description === 'string'
        ? item.description
            .replace(/[\p{C}\s]+/gu, ' ')
            .trim()
            .slice(0, 240)
            .replace(/[\p{C}]/gu, '')
            .trim()
        : '';
    candidates.set(url.href, {
      url: url.href,
      caption: caption || undefined,
      source: (publishers.get(url.href) ?? url.hostname).slice(0, 253),
    });
    if (candidates.size === MAX_CANDIDATES) break;
  }
  const credits = record(data.usage).credits;
  return {
    hits: [...candidates.values()],
    credits:
      typeof credits === 'number' && Number.isFinite(credits) && credits >= 0 ? credits : null,
  };
}

function rasterFormat(bytes: Buffer) {
  if (bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))) return 'jpeg';
  if (bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'png';
  if (['GIF87a', 'GIF89a'].includes(bytes.toString('latin1', 0, 6))) return 'gif';
  if (bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP')
    return 'webp';
}

export async function normalizeSearchImage(body: Buffer, contentType: string) {
  const format = rasterFormat(body);
  if (
    !format ||
    body.length > MAX_INPUT_BYTES ||
    contentType.split(';')[0]?.trim().toLowerCase() !== `image/${format}`
  )
    throw new Error('Unsupported image format');
  const image = sharp(body, { limitInputPixels: MAX_INPUT_PIXELS, failOn: 'warning' });
  const { width, height, format: actual } = await image.metadata();
  if (
    actual !== format ||
    !width ||
    !height ||
    width > 4096 ||
    height > 4096 ||
    width * height > MAX_INPUT_PIXELS
  )
    throw new Error('Unsupported image dimensions');
  const result = await image
    .rotate()
    .resize({ width: 900, height: 900, fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#ffffff' })
    .jpeg({ quality: 80 })
    .timeout({ seconds: 4 })
    .toBuffer({ resolveWithObject: true });
  if (result.data.length > 1024 * 1024) throw new Error('Normalized image is too large');
  return { bytes: result.data, width: result.info.width, height: result.info.height };
}

export async function downloadSearchImage(url: string, signal: AbortSignal) {
  const { status, body, contentType } = await downloadPublic(url, {
    accept: 'image/jpeg,image/png,image/webp,image/gif',
    maxBytes: MAX_INPUT_BYTES,
    signal: AbortSignal.any([signal, AbortSignal.timeout(5_000)]),
    httpsOnly: true,
  });
  signal.throwIfAborted();
  if (status !== 200) throw new Error('Incomplete image response');
  return normalizeSearchImage(body, contentType);
}
