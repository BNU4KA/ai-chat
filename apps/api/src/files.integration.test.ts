import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import {
  closePool,
  createConversation,
  ensureProfile,
  migrate,
  withWorker,
} from '@ai-chat/database';
import { sourceExtensions } from '@ai-chat/contracts';
import { issueAccessToken } from './auth.ts';
import { buildServer } from './server.ts';

const owner = randomUUID();
const other = randomUUID();
let dir = '';
let access = '';
let otherAccess = '';
let chat = '';

beforeAll(async () => {
  process.env.DATABASE_URL ??= 'postgres://postgres:postgres@localhost:54329/ai_chat';
  delete process.env.AI_CHAT_TEST_JWT_SECRET;
  process.env.AUTH_JWT_SECRET = 'synthetic-files-integration-secret';
  process.env.ENCRYPTION_KEYS = `v1:${randomBytes(32).toString('base64url')}`;
  process.env.PUBLIC_API_URL = 'http://localhost:3001';
  dir = await mkdtemp(join(tmpdir(), 'ai-chat-files-'));
  process.env.STORAGE_DIR = dir;
  await migrate();
  await ensureProfile(owner, { displayName: 'Synthetic Files', avatarUrl: null, timezone: 'UTC' });
  await ensureProfile(other, { displayName: 'Other Files', avatarUrl: null, timezone: 'UTC' });
  access = await issueAccessToken({ sub: owner, email: 'files@example.test' });
  otherAccess = await issueAccessToken({ sub: other, email: 'other-files@example.test' });
  chat = (await createConversation(owner, { modelId: 'synthetic/model', enabledTools: [] })).id;
});

afterAll(async () => {
  await withWorker(async (tx) => {
    await tx.query('delete from files where owner_id = any($1::uuid[])', [[owner, other]]);
    await tx.query('delete from conversations where owner_id = any($1::uuid[])', [[owner, other]]);
    await tx.query('delete from rate_limits where owner_id = any($1::uuid[])', [[owner, other]]);
    await tx.query('delete from profiles where id = any($1::uuid[])', [[owner, other]]);
  });
  await closePool();
  if (dir) await rm(dir, { recursive: true, force: true });
});

async function putUpload(
  app: ReturnType<typeof buildServer>,
  filename: string,
  mime: string,
  bytes: Buffer,
) {
  await withWorker(async (tx) => {
    await tx.query('delete from rate_limits where owner_id=$1', [owner]);
  });
  const reserved = await app.inject({
    method: 'POST',
    url: '/v1/files/uploads',
    headers: { authorization: `Bearer ${access}`, 'content-type': 'application/json' },
    payload: {
      conversation_id: chat,
      filename,
      byte_size: bytes.length,
      declared_mime: mime,
    },
  });
  expect(reserved.statusCode).toBe(201);
  const uploadUrl = new URL(reserved.json().data.upload_url);
  const put = await app.inject({
    method: 'PUT',
    url: uploadUrl.pathname + uploadUrl.search,
    headers: { 'content-type': mime },
    payload: bytes,
  });
  expect(put.statusCode).toBe(200);
  const stored = await readFile(join(dir, reserved.json().data.file.id ? `${owner}/${chat}/${reserved.json().data.file.id}` : ''));
  expect(Buffer.compare(stored, bytes)).toBe(0);
  return reserved.json().data.file.id as string;
}

it('stores signed uploads as raw bytes for every allowed type and keeps JSON APIs', async () => {
    const app = buildServer();
    try {
      const png = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
        'base64',
      );
      const jpeg = Buffer.from(
        '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=',
        'base64',
      );
      const webp = Buffer.from('UklGRhIAAABXRUJQVlA4TAYAAAAvQWxvZw==', 'base64');
      const gif = Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64');
      const docx = Buffer.from('UEsFBgAAAAAAAAAAAAAAAAAAAAAAAA==', 'base64');
      const samples: Array<[string, string, Buffer]> = [
        ['photo.png', 'image/png', png],
        ['photo.jpg', 'image/jpeg', jpeg],
        ['photo.webp', 'image/webp', webp],
        ['photo.gif', 'image/gif', gif],
        ['doc.pdf', 'application/pdf', Buffer.from('%PDF-1.4 synthetic')],
        ['legacy.doc', 'application/msword', Buffer.from('synthetic-doc')],
        ['note.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', docx],
        ['note.txt', 'text/plain', Buffer.from('plain text')],
        ['note.md', 'text/markdown', Buffer.from('# title')],
        ['data.json', 'application/json', Buffer.from('{"ok":true}')],
      ];
      for (const extension of sourceExtensions) {
        if (extension === 'json') continue;
        samples.push([`source.${extension}`, 'application/octet-stream', Buffer.from(`source-${extension}`)]);
      }
      for (const [filename, mime, bytes] of samples) {
        await putUpload(app, filename, mime, bytes);
      }
      const profile = await app.inject({
        method: 'GET',
        url: '/v1/profile',
        headers: { authorization: `Bearer ${access}` },
      });
      expect(profile.statusCode).toBe(200);
    } finally {
      await app.close();
    }
});

it('returns ATTACHMENT_UNAVAILABLE after an ownership check when bytes are missing', async () => {
  const app = buildServer();
  try {
    const bytes = Buffer.from('keep-metadata');
    const id = await putUpload(app, 'history.txt', 'text/plain', bytes);
    await withWorker(async (tx) => {
      await tx.query("update files set status='ready', detected_mime='text/plain' where id=$1", [id]);
    });
    const objectKey = `${owner}/${chat}/${id}`;
    await rm(join(dir, objectKey), { force: true });
    const missing = await app.inject({
      method: 'GET',
      url: `/v1/files/${id}/download`,
      headers: { authorization: `Bearer ${access}` },
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json().error.code).toBe('ATTACHMENT_UNAVAILABLE');
    const foreign = await app.inject({
      method: 'GET',
      url: `/v1/files/${id}/download`,
      headers: { authorization: `Bearer ${otherAccess}` },
    });
    expect(foreign.statusCode).toBe(404);
    expect(foreign.json().error.code).toBe('NOT_FOUND');
    const meta = await app.inject({
      method: 'GET',
      url: `/v1/files/${id}`,
      headers: { authorization: `Bearer ${access}` },
    });
    expect(meta.statusCode).toBe(200);
    expect(meta.json().data.status).toBe('ready');
  } finally {
    await app.close();
  }
});
