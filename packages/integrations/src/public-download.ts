import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { resolvePublic } from './ssrf.ts';

interface DownloadOptions {
  accept: string;
  maxBytes: number;
  signal: AbortSignal;
  httpsOnly?: boolean;
}

export async function downloadPublic(
  raw: string,
  options: DownloadOptions,
  resolveAddress = resolvePublic,
  request = requestPinned,
) {
  let url = new URL(raw);
  for (let hop = 0; hop <= 3; hop++) {
    options.signal.throwIfAborted();
    if (options.httpsOnly && (url.protocol !== 'https:' || url.port))
      throw new Error('Public image downloads require HTTPS');
    const address = await abortable(resolveAddress(url), options.signal);
    const result = await request(url, address, options);
    if ([301, 302, 303, 307, 308].includes(result.status) && result.location && hop < 3) {
      url = new URL(result.location, url);
      continue;
    }
    if (result.status < 200 || result.status >= 300) throw new Error('Public download failed');
    return { ...result, url };
  }
  throw new Error('Too many redirects');
}

export function abortable<T>(operation: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) abort();
    void operation.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

type PublicResponse = { status: number; location?: string; contentType: string; body: Buffer };

function requestPinned(
  url: URL,
  address: string,
  options: DownloadOptions,
): Promise<PublicResponse> {
  const transport = url.protocol === 'https:' ? httpsRequest : httpRequest;
  return new Promise((resolve, reject) => {
    const family = address.includes(':') ? 6 : 4;
    const req = transport(
      url,
      {
        agent: false,
        family,
        signal: options.signal,
        headers: { accept: options.accept, 'accept-encoding': 'identity' },
        lookup: (_host, _options, callback) => callback(null, address, family),
      },
      (response) => {
        const status = response.statusCode ?? 0;
        const contentType = String(response.headers['content-type'] ?? '');
        response.on('error', reject);
        if (status < 200 || status >= 300) {
          resolve({
            status,
            location: response.headers.location,
            contentType,
            body: Buffer.alloc(0),
          });
          response.destroy();
          return;
        }
        const encoding = response.headers['content-encoding'];
        if (
          (encoding && encoding !== 'identity') ||
          Number(response.headers['content-length'] ?? 0) > options.maxBytes
        ) {
          reject(new Error('Unsupported or oversized public download'));
          response.destroy();
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        response.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > options.maxBytes) {
            reject(new Error('Public download is too large'));
            response.destroy();
            return;
          }
          chunks.push(chunk);
        });
        response.on('aborted', () => reject(new Error('Public download interrupted')));
        response.on('end', () =>
          resolve({ status, contentType, body: Buffer.concat(chunks, size) }),
        );
      },
    );
    req.on('error', reject);
    req.end();
  });
}
