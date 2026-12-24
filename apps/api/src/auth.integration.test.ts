import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { closePool, ensureProfile, migrate, withWorker } from '@ai-chat/database';
import { signDownload, signUpload, uploadStoredObject } from '@ai-chat/integrations';
import { issueAccessToken } from './auth.ts';
import { buildServer } from './server.ts';

const owner = randomUUID();
let dir = '';

beforeAll(async () => {
  process.env.DATABASE_URL ??= 'postgres://postgres:synthetic-local-only@localhost:54329/ai_chat';
  delete process.env.AI_CHAT_TEST_JWT_SECRET;
  process.env.AUTH_JWT_SECRET = 'synthetic-auth-integration-secret';
  process.env.ENCRYPTION_KEYS = `v1:${randomBytes(32).toString('base64url')}`;
  process.env.PUBLIC_API_URL = 'http://localhost:3001';
  dir = await mkdtemp(join(tmpdir(), 'ai-chat-auth-'));
  process.env.STORAGE_DIR = dir;
  await migrate();
  await ensureProfile(owner, { displayName: 'Synthetic Auth', avatarUrl: null, timezone: 'UTC' });
});

afterAll(async () => {
  await withWorker(async (tx) => {
    await tx.query('delete from auth_sessions where profile_id=$1', [owner]);
    await tx.query('delete from profiles where id=$1', [owner]);
  });
  await closePool();
  if (dir) await rm(dir, { recursive: true, force: true });
});

it('accepts a local access token, rotates refresh, and serves a capability object', async () => {
  const refresh = randomBytes(32).toString('base64url');
  const { createHash } = await import('node:crypto');
  await withWorker((tx) =>
    tx.query(
      `insert into auth_sessions (profile_id, refresh_hash, expires_at)
       values ($1, $2, now() + interval '30 days')`,
      [owner, createHash('sha256').update(refresh).digest('hex')],
    ),
  );
  const access = await issueAccessToken({ sub: owner, email: 'synthetic@example.test' });
  const app = buildServer();
  try {
    const profile = await app.inject({
      method: 'GET',
      url: '/v1/profile',
      headers: { authorization: `Bearer ${access}` },
    });
    expect(profile.statusCode).toBe(200);
    expect(profile.json().data.id).toBe(owner);

    const rotated = await app.inject({
      method: 'POST',
      url: '/v1/auth/refresh',
      payload: { refresh_token: refresh },
    });
    expect(rotated.statusCode).toBe(200);
    expect(rotated.json().data.user.id).toBe(owner);
    expect(rotated.json().data.refresh_token).not.toBe(refresh);

    const stale = await app.inject({
      method: 'POST',
      url: '/v1/auth/refresh',
      payload: { refresh_token: refresh },
    });
    expect(stale.statusCode).toBe(401);

    await uploadStoredObject('owner/chat/file.txt', Buffer.from('hello'), 'text/plain');
    const download = await signDownload('owner/chat/file.txt');
    const downloaded = await app.inject({ method: 'GET', url: new URL(download.url).pathname + new URL(download.url).search });
    expect(downloaded.statusCode).toBe(200);
    expect(downloaded.body).toBe('hello');

    const upload = await signUpload('owner/chat/next.txt');
    const put = await app.inject({
      method: 'PUT',
      url: new URL(upload.upload_url).pathname + new URL(upload.upload_url).search,
      headers: { 'content-type': 'text/plain' },
      payload: Buffer.from('next'),
    });
    expect(put.statusCode).toBe(200);
  } finally {
    await app.close();
  }
});
