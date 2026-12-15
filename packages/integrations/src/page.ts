import { downloadPublic } from './public-download.ts';

export async function readPublicPage(
  rawUrl: string,
): Promise<{ title: string; finalUrl: string; text: string }> {
  const { body, contentType, url } = await downloadPublic(rawUrl, {
    accept: 'text/html,text/plain',
    maxBytes: 2 * 1024 * 1024,
    signal: AbortSignal.timeout(10_000),
  });
  const type = contentType.split(';')[0]?.trim().toLowerCase();
  if (type && !['text/html', 'text/plain', 'application/xhtml+xml'].includes(type))
    throw new Error('Page is not readable text');
  const text = body.toString('utf8');
  return {
    title: titleOf(text) || url.hostname,
    finalUrl: url.toString(),
    text: stripHtml(text).slice(0, 20_000),
  };
}

function titleOf(html: string): string {
  const match = /<title[^>]*>([^<]*)<\/title>/i.exec(html);
  return stripHtml(match?.[1] ?? '').trim();
}

function stripHtml(value: string): string {
  return value
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
