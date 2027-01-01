import { randomBytes, randomUUID } from 'node:crypto';
import { SignJWT } from 'jose';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { executeRun } from '@ai-chat/agent-runtime';
import { createOpenRouterModel } from '@ai-chat/integrations';
import {
  closePool,
  createConversation,
  createMessageRun, retryMessage, editMessage,
  credentialAad,
  ensureProfile,
  getPool,
  getSnapshot,
  lastFour,
  loadKeyring,
  migrate,
  saveOpenRouter,
  seal,
  workerQuery,
} from '@ai-chat/database';
import { buildServer } from './server.ts';

beforeAll(() => {
  process.env.AI_CHAT_TEST_JWT_SECRET = 'synthetic-reasoning-effort-secret';
  process.env.ENCRYPTION_KEYS ??= `v1:${randomBytes(32).toString('base64url')}`;
  return migrate();
});

// Disposable database with an isolated synthetic owner; other integration tests keep their rows too.
afterAll(async () => {
  await closePool();
});

async function effortUser() {
  const owner = randomUUID();
  await ensureProfile(owner, { displayName: 'Synthetic Effort', avatarUrl: null, timezone: 'UTC' });
  const key = 'sk-or-test-key-effort';
  const ring = loadKeyring(process.env.ENCRYPTION_KEYS);
  await saveOpenRouter(owner, 0, {
    ...seal(ring, key, credentialAad(owner, 'openrouter', 1)),
    lastFour: lastFour(key),
  });
  const token = await new SignJWT({})
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(owner)
    .setIssuer('http://localhost/auth/v1')
    .setAudience('authenticated')
    .setExpirationTime('5m')
    .sign(new TextEncoder().encode(process.env.AI_CHAT_TEST_JWT_SECRET));
  const headers = { authorization: `Bearer ${token}` };
  return { owner, headers, key };
}

it('carries each saved effort through an HTTP send, worker and OpenRouter request, including reset', async () => {
  const { owner, headers, key } = await effortUser();
  const app = buildServer();
  const modelId = 'synthetic/effort';
  const requests: unknown[] = [];
  const provider = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    if (String(input) === 'https://openrouter.ai/api/v1/models')
      return Response.json({ data: [{
        id: modelId, name: 'Synthetic Effort', context_length: 128000,
        supported_parameters: ['reasoning'], reasoning: { supported_efforts: ['high', 'medium', 'low'] },
      }] });
    if (String(input) !== 'https://openrouter.ai/api/v1/chat/completions')
      throw new Error('Unexpected provider request');
    const body = JSON.parse(String(init?.body));
    requests.push(body.reasoning);
    const chunk = { choices: [{ delta: { content: 'Done' }, finish_reason: 'stop' }] };
    return new Response('data: ' + JSON.stringify(chunk) + '\n\ndata: [DONE]\n\n');
  });
  try {
    const created = await app.inject({
      method: 'POST', url: '/v1/conversations', headers,
      payload: { model_id: modelId, enabled_tools: [], reasoning_effort: 'high' },
    });
    expect(created.statusCode).toBe(201);
    const url = '/v1/conversations/' + created.json().data.id;
    for (const effort of ['high', 'low', 'medium', null]) {
      if (effort !== 'high') {
        const current = await app.inject({ method: 'GET', url, headers });
        const saved = await app.inject({
          method: 'PATCH', url, headers: { ...headers, 'if-match': `"${current.json().data.version}"` },
          payload: { reasoning_effort: effort },
        });
        expect(saved.statusCode).toBe(200);
      }
      const reopened = await app.inject({ method: 'GET', url, headers });
      expect(reopened.json().data.reasoning_effort).toBe(effort);
      const sent = await app.inject({
        method: 'POST', url: url + '/messages',
        headers: { ...headers, 'if-match': `"${reopened.json().data.version}"`, 'idempotency-key': randomUUID() },
        payload: { client_message_id: randomUUID(), text: 'Compare two routes', file_ids: [] },
      });
      expect(sent.statusCode).toBe(202);
      const id = sent.json().data.run.id;
      await executeRun(id, {
        model: createOpenRouterModel(), loadKey: async () => ({ version: 1, apiKey: key }),
        ports: {}, now: () => new Date(),
      });
      expect((await getSnapshot(owner, id)).run.status).toBe('completed');
    }
    expect(requests).toEqual([{ effort: 'high' }, { effort: 'low' }, { effort: 'medium' }, undefined]);
  } finally {
    provider.mockRestore();
    await app.close();
  }
});

it('stores a per-conversation effort, rejects unknown values, and snapshots only supported efforts', async () => {
  const { owner, headers } = await effortUser();
  const app = buildServer();
  try {
    const created = await app.inject({
      method: 'POST',
      url: '/v1/conversations',
      headers,
      payload: { enabled_tools: [] },
    });
    const conversation = created.json().data as {
      id: string;
      version: number;
      reasoning_effort?: string | null;
    };
    expect(conversation.reasoning_effort ?? null).toBeNull();
    expect(created.json().data.short_replies).toBe(true);
    const optedOut = await app.inject({
      method: 'POST', url: '/v1/conversations', headers, payload: { short_replies: false },
    });
    expect(optedOut.json().data.short_replies).toBe(false);

    const saved = await app.inject({
      method: 'PATCH',
      url: `/v1/conversations/${conversation.id}`,
      headers: { ...headers, 'if-match': `"${conversation.version}"` },
      payload: { reasoning_effort: 'high', short_replies: false },
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json().data.short_replies).toBe(false);
    const reopened = await app.inject({ method: 'GET', url: `/v1/conversations/${conversation.id}`, headers });
    expect(reopened.json().data.short_replies).toBe(false);
    expect(saved.json().data.reasoning_effort).toBe('high');

    const invalid = await app.inject({
      method: 'PATCH',
      url: `/v1/conversations/${conversation.id}`,
      headers: { ...headers, 'if-match': `"${saved.json().data.version}"` },
      payload: { reasoning_effort: 'extreme' },
    });
    expect(invalid.statusCode).toBeGreaterThanOrEqual(400);
  } finally {
    await app.close();
  }

  const withHighEffort = async () => {
    const chat = await createConversation(owner, { modelId: 'openai/gpt-test', enabledTools: [] });
    await getPool().query('update conversations set reasoning_effort = $2 where id = $1', [
      chat.id,
      'high',
    ]);
    return chat.id;
  };
  const sent = (conversationId: string, efforts: string[]) =>
    createMessageRun(owner, conversationId, randomUUID(), {
      clientMessageId: randomUUID(),
      text: `Effort check ${efforts.join(',')}`,
      fileIds: [],
      reasoningEfforts: efforts,
    });
  const supported = await sent(await withHighEffort(), ['low', 'high']);
  const unsupported = await sent(await withHighEffort(), ['low']);
  const snapshotEffort = async (runId: string) =>
    workerQuery(async (tx) => {
      const found = await tx.query('select tool_snapshot from runs where id = $1', [runId]);
      return (found.rows[0]?.tool_snapshot as { reasoningEffort?: string | null }).reasoningEffort;
    });
  expect(await snapshotEffort(supported.body.run.id)).toBe('high');
  expect(await snapshotEffort(unsupported.body.run.id)).toBeNull();

  const userId = supported.body.run.user_message_id;
  const meta = { contextLength: 16000, reasoningEfforts: ['high'] };
  const finish = (run: string) =>
    getPool().query("update runs set status='completed' where id=$1", [run]);
  await finish(supported.body.run.id);
  const retry = await retryMessage(owner, userId, randomUUID(), 'retry', meta);
  const retryId = (retry.body as { run: { id: string } }).run.id;
  expect(await snapshotEffort(retryId)).toBe('high');
  await finish(retryId);
  const edited = await editMessage(owner, userId, 'edit', randomUUID(), 'edit', meta);
  expect(await snapshotEffort((edited.body as { run: { id: string } }).run.id)).toBe('high');
  const target = await withHighEffort();
  const checked = (
    await getPool().query(
      'select model_id,version,active_leaf_branch_id from conversations where id=$1',
      [target],
    )
  ).rows[0];
  await getPool().query(
    "update conversations set model_id='model-B',version=version+1 where id=$1",
    [target],
  );
  await expect(
    createMessageRun(owner, target, randomUUID(), {
      text: 'stale',
      clientMessageId: randomUUID(),
      fileIds: [],
      validatedChat: {
        modelId: checked.model_id,
        version: checked.version,
        branch: checked.active_leaf_branch_id,
      },
    }),
  ).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
});
