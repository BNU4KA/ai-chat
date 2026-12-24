import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { downloadStoredObject, uploadStoredObject } from '../packages/integrations/src/storage.ts';
import { restoreSupabaseObjects, type RestoreFileRow } from './restore-supabase-objects.ts';

afterEach(() => vi.unstubAllEnvs());

function row(partial: Partial<RestoreFileRow> & Pick<RestoreFileRow, 'object_key'>): RestoreFileRow {
  const bytes = Buffer.from(partial.object_key);
  return {
    byte_size: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    status: 'ready',
    deleted_at: null,
    ...partial,
  };
}

it('restores only missing live objects and can resume from a dry run', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ai-chat-restore-'));
  vi.stubEnv('STORAGE_DIR', dir);
  vi.stubEnv('AUTH_JWT_SECRET', 'synthetic-restore-secret');
  const present = row({ object_key: 'owner/chat/present' });
  const missing = row({ object_key: 'owner/chat/missing' });
  const deleted = row({ object_key: 'owner/chat/deleted', deleted_at: '2026-12-01T00:00:00Z', status: 'deleted' });
  const store = new Map<string, Buffer>([
    [present.object_key, Buffer.from(present.object_key)],
    [missing.object_key, Buffer.from(missing.object_key)],
    [deleted.object_key, Buffer.from(deleted.object_key)],
  ]);
  try {
    await uploadStoredObject(present.object_key, Buffer.from(present.object_key), 'text/plain');
    const download = vi.fn(async (key: string) => store.get(key)!);
    const dry = await restoreSupabaseObjects({
      dryRun: true,
      listFiles: async () => [present, missing, deleted],
      download,
    });
    expect(dry.skipped).toEqual([present.object_key]);
    expect(dry.restored).toEqual([missing.object_key]);
    expect(download).not.toHaveBeenCalled();
    const live = await restoreSupabaseObjects({
      dryRun: false,
      listFiles: async () => [present, missing, deleted],
      download,
    });
    expect(live.restored).toEqual([missing.object_key]);
    expect(live.skipped).toEqual([present.object_key]);
    expect((await downloadStoredObject(missing.object_key)).toString()).toBe(missing.object_key);
    const resumed = await restoreSupabaseObjects({
      dryRun: false,
      listFiles: async () => [present, missing, deleted],
      download,
    });
    expect(resumed.restored).toEqual([]);
    expect(resumed.skipped.sort()).toEqual([missing.object_key, present.object_key].sort());
    await expect(downloadStoredObject(deleted.object_key)).rejects.toMatchObject({
      code: 'ATTACHMENT_UNAVAILABLE',
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

it('refuses to overwrite a mismatched local object and reports hash errors', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ai-chat-restore-bad-'));
  vi.stubEnv('STORAGE_DIR', dir);
  vi.stubEnv('AUTH_JWT_SECRET', 'synthetic-restore-secret');
  const local = row({ object_key: 'owner/chat/local' });
  const remote = row({ object_key: 'owner/chat/remote' });
  try {
    await uploadStoredObject(local.object_key, Buffer.from('wrong-bytes'), 'text/plain');
    const report = await restoreSupabaseObjects({
      dryRun: false,
      listFiles: async () => [local, remote],
      download: async (key) =>
        key === remote.object_key ? Buffer.from('x'.repeat(remote.byte_size)) : Buffer.from(key),
    });
    expect(report.errors).toEqual(
      expect.arrayContaining([
        { object_key: local.object_key, code: 'LOCAL_MISMATCH' },
        { object_key: remote.object_key, code: 'SHA256_MISMATCH' },
      ]),
    );
    expect((await downloadStoredObject(local.object_key)).toString()).toBe('wrong-bytes');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
