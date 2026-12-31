import { expect, it, vi } from 'vitest';
import { attachmentLink } from './attachment-link';

const api = vi.hoisted(() => vi.fn());
vi.mock('./api', () => ({ api }));

it('forwards cancellation and respects the expiry returned by the file API', async () => {
  const signal = new AbortController().signal;
  const expiresAt = Date.now() + 42_000;
  api.mockResolvedValueOnce({ url: 'signed-url', expires_at: new Date(expiresAt).toISOString() });
  const result = await attachmentLink('file').queryFn({ signal });
  expect(result).toEqual({ url: 'signed-url', expiresAt });
  expect(api).toHaveBeenCalledWith('/v1/files/file/download', { signal });
});

it.each(['invalid', '2000-01-01T00:00:00Z'])('rejects unusable expiry %s', async (expires_at) => {
  api.mockResolvedValueOnce({ url: 'signed-url', expires_at });
  await expect(attachmentLink('file').queryFn({ signal: new AbortController().signal }))
    .rejects.toThrow('Attachment temporarily unavailable');
});
