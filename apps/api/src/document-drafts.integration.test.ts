import { randomBytes, randomUUID } from 'node:crypto';
import { SignJWT } from 'jose';
import { beforeAll, afterAll, expect, it } from 'vitest';
import {
  closePool,
  createConversation,
  getConversation,
  createDocumentDraft,
  ensureProfile,
  reserveDraftFile, withWorker, deleteConversation,
  migrate,
} from '@ai-chat/database';
import { buildServer } from './server.ts';

let owner: string;

beforeAll(async () => {
  process.env.AI_CHAT_TEST_JWT_SECRET = 'synthetic-document-draft-secret';
  process.env.ENCRYPTION_KEYS ??= `v1:${randomBytes(32).toString('base64url')}`;
  await migrate();
});

afterAll(async () => {
  await closePool();
});

it('keeps a draft editable with version checks until its file is created', async () => {
  owner = randomUUID();
  await ensureProfile(owner, { displayName: 'Synthetic Draft', avatarUrl: null, timezone: 'UTC' });
  const token = await new SignJWT({})
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(owner)
    .setIssuer('http://localhost/auth/v1')
    .setAudience('authenticated')
    .setExpirationTime('5m')
    .sign(new TextEncoder().encode(process.env.AI_CHAT_TEST_JWT_SECRET));
  const headers = { authorization: `Bearer ${token}` };
  const conversation = await createConversation(owner, {
    modelId: 'openai/gpt-test',
    enabledTools: [],
  });
  const draft = await createDocumentDraft(owner, {
    conversationId: conversation.id,
    assistantMessageId: null,
    format: 'docx',
    title: 'Synthetic report',
    content: { blocks: [{ type: 'paragraph', text: 'First synthetic paragraph.' }] },
  });
  const app = buildServer();
  try {
    const listed = await app.inject({
      method: 'GET',
      url: `/v1/conversations/${conversation.id}/document-drafts`,
      headers,
    });
    expect(listed.json().data.map((item: { id: string }) => item.id)).toEqual([draft.id]);

    const saved = await app.inject({
      method: 'PATCH',
      url: `/v1/document-drafts/${draft.id}`,
      headers: { ...headers, 'if-match': `"${draft.version}"` },
      payload: {
        format: 'pdf',
        title: 'Edited report',
        content: { blocks: [{ type: 'heading', level: 1, text: 'Edited' }] },
      },
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json().data).toMatchObject({
      title: 'Edited report', format: 'pdf', status: 'draft', version: draft.version + 1,
    });

    const stale = await app.inject({
      method: 'PATCH',
      url: `/v1/document-drafts/${draft.id}`,
      headers: { ...headers, 'if-match': `"${draft.version}"` },
      payload: { title: 'Stale' },
    });
    expect(stale.statusCode).toBe(409);

    const withoutMessage = await app.inject({
      method: 'POST',
      url: `/v1/document-drafts/${draft.id}/create`,
      headers,
    });
    expect(withoutMessage.statusCode).toBe(422);

    const reserve = (version: number) =>
      withWorker((tx) => reserveDraftFile(tx, owner, draft.id, version, randomUUID()));
    await expect(reserve(draft.version)).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
    const race = await Promise.allSettled([reserve(draft.version + 1), reserve(draft.version + 1)]);
    expect(race.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const replay = await app.inject({
      method: 'POST',
      url: `/v1/document-drafts/${draft.id}/create`,
      headers,
    });
    expect(replay.json().data.status).toBe('created');
    const locked = await app.inject({
      method: 'PATCH',
      url: `/v1/document-drafts/${draft.id}`,
      headers: { ...headers, 'if-match': `"${saved.json().data.version + 1}"` },
      payload: { title: 'After file', format: 'docx' },
    });
    expect(locked.statusCode).toBe(409);
    expect(locked.json().error.code).toBe('DRAFT_CREATED');
    await deleteConversation(owner, conversation.id, (await getConversation(owner, conversation.id)).version);
    for (const url of [
      `/v1/document-drafts/${draft.id}`,
      `/v1/conversations/${conversation.id}/document-drafts`,
    ])
      expect((await app.inject({ method: 'GET', url, headers })).statusCode).toBe(404);
  } finally {
    await app.close();
  }
});
