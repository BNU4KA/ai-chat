import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import {
  classifyStorageFsError,
  downloadStoredObject,
  removeStoredObjects,
  signDownload,
  storedObjectExists,
  uploadStoredObject,
  verifyObjectCapability,
  writeStoredObjectExclusive,
} from './storage.ts';

afterEach(() => vi.unstubAllEnvs());

it('requires private storage configuration when deleting existing objects', async () => {
  vi.stubEnv('STORAGE_DIR', '');
  vi.stubEnv('AUTH_JWT_SECRET', '');
  await expect(removeStoredObjects(['synthetic/path'])).rejects.toThrow(/not configured/);
});

it('stores, signs, reads, and deletes a private object', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ai-chat-objects-'));
  vi.stubEnv('STORAGE_DIR', dir);
  vi.stubEnv('AUTH_JWT_SECRET', 'synthetic-storage-secret');
  vi.stubEnv('PUBLIC_API_URL', 'http://localhost:3001');
  try {
    await uploadStoredObject('owner/chat/file', Buffer.from('hello'), 'text/plain');
    expect((await downloadStoredObject('owner/chat/file')).toString()).toBe('hello');
    const signed = await signDownload('owner/chat/file');
    const url = new URL(signed.url);
    expect(url.pathname).toBe('/v1/objects/download');
    expect(
      verifyObjectCapability('download', 'owner/chat/file', url.searchParams.get('exp') ?? '', url.searchParams.get('cap') ?? ''),
    ).toBe(true);
    expect(await storedObjectExists('owner/chat/file')).toBe(true);
    await removeStoredObjects(['owner/chat/file']);
    expect(await storedObjectExists('owner/chat/file')).toBe(false);
    await expect(downloadStoredObject('owner/chat/file')).rejects.toMatchObject({
      code: 'ATTACHMENT_UNAVAILABLE',
    });
    expect(classifyStorageFsError({ code: 'EACCES' }).code).toBe('STORAGE_ACCESS_DENIED');
    expect(classifyStorageFsError({ code: 'EIO' }).code).toBe('STORAGE_IO_ERROR');
    expect(await writeStoredObjectExclusive('owner/chat/file', Buffer.from('hello'))).toBe(true);
    expect(await writeStoredObjectExclusive('owner/chat/file', Buffer.from('other'))).toBe(false);
    expect((await downloadStoredObject('owner/chat/file')).toString()).toBe('hello');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
