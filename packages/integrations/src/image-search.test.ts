import sharp from 'sharp';
import { expect, it, vi } from 'vitest';
import { normalizeSearchImage, searchImages } from './image-search.ts';
import { downloadPublic } from './public-download.ts';

it('requests semantic image results once and attaches matching publisher attribution', async () => {
  const image = 'https://images.example/fern.jpg';
  const fake = vi.fn<typeof fetch>(async () =>
    Response.json({
      images: [
        { url: image, description: '  Fern frond  ' },
        { url: `${image}#hero` },
        { url: 'https://images.example/moss.jpg' },
        { url: 'not a URL' },
      ],
      results: [{ url: 'https://publisher.example/ferns', images: [{ url: image }] }],
      usage: { credits: 1 },
    }),
  );
  const found = await searchImages(
    'synthetic-key',
    'fern frond closeup',
    new AbortController().signal,
    fake,
  );
  expect(fake).toHaveBeenCalledTimes(1);
  const [endpoint, request] = fake.mock.calls[0]!;
  expect(endpoint).toBe('https://api.tavily.com/search');
  expect(request?.redirect).toBe('error');
  expect(JSON.parse(String(request?.body))).toMatchObject({
    query: 'fern frond closeup',
    include_images: true,
    include_image_descriptions: true,
    search_depth: 'basic',
    include_usage: true,
  });
  expect(found.credits).toBe(1);
  expect(found.hits).toEqual([
    { url: image, caption: 'Fern frond', source: 'publisher.example' },
    { url: 'https://images.example/moss.jpg', source: 'images.example' },
  ]);
});

it('accepts only bounded raster bytes matching their MIME and stores a fresh JPEG', async () => {
  const makePng = (width: number) =>
    sharp({ create: { width, height: 8, channels: 3, background: '#0f0' } })
      .png()
      .toBuffer();
  const png = await makePng(1200);
  const normalized = await normalizeSearchImage(png, 'image/png');
  expect(normalized.width).toBe(900);
  expect(await sharp(normalized.bytes).metadata()).toMatchObject({
    format: 'jpeg',
    width: 900,
    height: 6,
  });
  await expect(normalizeSearchImage(png, 'image/jpeg')).rejects.toThrow('format');
  await expect(normalizeSearchImage(Buffer.from('not a raster'), 'image/png')).rejects.toThrow(
    'format',
  );
  await expect(normalizeSearchImage(png.subarray(0, 40), 'image/png')).rejects.toThrow();
  await expect(normalizeSearchImage(await makePng(4097), 'image/png')).rejects.toThrow(
    'dimensions',
  );
  await expect(
    normalizeSearchImage(Buffer.concat([png, Buffer.alloc(3 * 1024 * 1024)]), 'image/png'),
  ).rejects.toThrow('format');
});

it('re-resolves redirect hosts, pins each connection and stops on a denied destination', async () => {
  const resolve = vi.fn(async (url: URL) => {
    if (url.hostname === 'denied.example') throw new Error('Rejected by address policy');
    return url.hostname === 'images.example' ? '192.0.2.1' : '192.0.2.2';
  });
  const request = vi.fn(async (url: URL, _address: string) => ({
    status: 302,
    location:
      url.hostname === 'images.example'
        ? 'https://cdn.example/fern'
        : 'https://denied.example/fern',
    contentType: '',
    body: Buffer.alloc(0),
  }));
  await expect(
    downloadPublic(
      'https://images.example/fern',
      {
        accept: 'image/png',
        maxBytes: 64,
        signal: new AbortController().signal,
        httpsOnly: true,
      },
      resolve,
      request,
    ),
  ).rejects.toThrow('Rejected by address policy');
  expect(resolve.mock.calls.map(([url]) => url.hostname)).toEqual([
    'images.example',
    'cdn.example',
    'denied.example',
  ]);
  expect(request.mock.calls.map(([, address]) => address)).toEqual(['192.0.2.1', '192.0.2.2']);
});

it('uses the same abort deadline while resolving DNS', async () => {
  const controller = new AbortController();
  const request = vi.fn();
  const work = downloadPublic(
    'https://images.example/fern',
    {
      accept: 'image/png',
      maxBytes: 64,
      signal: controller.signal,
      httpsOnly: true,
    },
    () => new Promise(() => undefined),
    request,
  );
  controller.abort();
  await expect(work).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
});
