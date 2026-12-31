import { randomBytes, randomUUID } from 'node:crypto';
import { SignJWT } from 'jose';
import {
  closePool,
  createConversation,
  getConversation,
  createMessageRun,
  credentialAad,
  deleteConversation,
  ensureProfile,
  getSnapshot,
  lastFour,
  loadKeyring,
  migrate,
  purgeConversation,
  saveOpenRouter,
  seal,
  updateProfile,
  withWorker,
} from '@ai-chat/database';
import { executeRun } from '@ai-chat/agent-runtime';
import type * as integrations from '@ai-chat/integrations';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { processImageGallery } from '../../worker/src/image-gallery.ts';
import { buildServer } from './server.ts';

const sign = vi.hoisted(() =>
  vi.fn(async (_key: string, _signal?: AbortSignal) => ({
    url: 'https://storage.example/signed/jpeg',
    expires_at: new Date().toISOString(),
  })),
);
vi.mock('@ai-chat/integrations', async (original) => ({
  ...(await original<typeof integrations>()),
  signDownload: sign,
}));

const secret = 'synthetic-media-test-secret';
const owners = [randomUUID(), randomUUID()];

beforeAll(async () => {
  process.env.DATABASE_URL ??= 'postgres://postgres:postgres@localhost:54329/ai_chat';
  process.env.AI_CHAT_TEST_JWT_SECRET = secret;
  await migrate();
});

afterAll(async () => {
  await withWorker(async (tx) => {
    for (const owner of owners) {
      await tx.query('delete from run_events where owner_id = $1', [owner]);
      await tx.query('update messages set run_id = null where owner_id = $1', [owner]);
      for (const table of [
        'runs',
        'messages',
        'conversations',
        'encrypted_credentials',
        'credential_revisions',
        'rate_limits',
        'idempotency_records',
        'outbox',
      ])
        await tx.query(`delete from ${table} where owner_id = $1`, [owner]);
      await tx.query('delete from profiles where id = $1', [owner]);
    }
  });
  await closePool();
});

async function auth(owner: string) {
  const token = await new SignJWT({})
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(owner)
    .setIssuer('http://localhost/auth/v1')
    .setAudience('authenticated')
    .setExpirationTime('5m')
    .sign(new TextEncoder().encode(secret));
  return { authorization: `Bearer ${token}` };
}

it('queues one committed gallery, resolves it outside the run, and signs only for the owner', async () => {
  const [owner, other] = owners as [string, string];
  const profile = await ensureProfile(owner, {
    displayName: 'Media',
    avatarUrl: null,
    timezone: 'UTC',
  });
  await ensureProfile(other, { displayName: 'Other', avatarUrl: null, timezone: 'UTC' });
  const apiKey = 'sk-or-test-gallery';
  const keyring = loadKeyring(`v1:${randomBytes(32).toString('base64url')}`);
  const sealed = seal(keyring, apiKey, credentialAad(owner, 'openrouter', 1));
  await saveOpenRouter(owner, 0, { ...sealed, lastFour: lastFour(apiKey) });
  await updateProfile(owner, Number(profile.version), { generativeUi: true });
  const app = buildServer();
  const headers = await auth(owner);
  const otherHeaders = await auth(other);

  async function gallery(web: boolean) {
    const conversation = await createConversation(owner, {
      modelId: 'synthetic/media',
      enabledTools: web ? ['web'] : [],
    });
    const created = await createMessageRun(owner, conversation.id, randomUUID(), {
      clientMessageId: randomUUID(),
      text: 'Show fern frond photos',
      fileIds: [],
      contextLength: 100_000,
    });
    const run = created.body.run.id;
    await executeRun(run, {
      now: () => new Date(),
      ports: {},
      imageSearchEnabled: true,
      loadKey: async () => ({ version: 1, apiKey }),
      model: {
        async complete(request) {
          expect(JSON.stringify(request.messages).includes('Gallery schema:')).toBe(web);
          const frame =
            '<ui>{"type":"image_gallery","props":{"title":"Fern gallery","query":"fern frond closeup"}}</ui>\n';
          await request.onDelta(frame + frame);
          expect((await getSnapshot(owner, run)).run.status).toBe('running');
          return {
            text: frame,
            toolCalls: [],
            generationId: null,
            submitted: true,
            usage: { input_tokens: 1, output_tokens: 1, cost_usd: null, cost_status: 'unknown' },
          };
        },
      },
    });
    const snapshot = await getSnapshot(owner, run);
    expect(snapshot.run.status).toBe('completed');
    expect(snapshot.assistant_message.ui?.blocks).toHaveLength(1);
    const block = snapshot.assistant_message.ui?.blocks[0];
    expect(block?.type).toBe('image_gallery');
    expect(JSON.stringify(snapshot.assistant_message)).not.toContain('fern frond closeup');
    if (block?.type !== 'image_gallery') throw new Error('Missing gallery');
    return { conversation, message: snapshot.assistant_message.id, id: block.props.gallery_id };
  }

  try {
    expect((await gallery(false)).id).toBeNull();
    const { conversation, message, id } = await gallery(true);
    expect(id).toEqual(expect.any(String));
    const jobs = await withWorker((tx) =>
      tx.query("select payload from outbox where owner_id = $1 and topic = 'image-gallery'", [
        owner,
      ]),
    );
    expect(jobs.rows).toEqual([{ payload: { id } }]);
    const path = `/v1/messages/${message}/image-galleries/${id}`;
    expect((await app.inject({ url: path })).statusCode).toBe(401);
    expect((await app.inject({ url: path, headers: otherHeaders })).statusCode).toBe(404);
    expect((await app.inject({ url: path, headers })).json().data).toEqual({ status: 'pending' });
    const search = vi.fn(async () => ({
      credits: 1,
      hits: [
        {
          url: 'https://images.example/fern.jpg',
          caption: 'Fern frond',
          source: 'publisher.example',
        },
      ],
    }));
    const upload = vi.fn();
    const ports = {
      search,
      upload,
      providerKey: () => 'synthetic-key',
      download: async () => ({ bytes: Buffer.from('normalized fixture'), width: 40, height: 30 }),
    };
    await Promise.all([processImageGallery(id!, ports), processImageGallery(id!, ports)]);
    expect(search).toHaveBeenCalledTimes(1);
    expect(search).toHaveBeenCalledWith(
      'synthetic-key',
      'fern frond closeup',
      expect.any(AbortSignal),
    );
    const key = `${owner}/galleries/${id}/0.jpg`;
    expect(upload).toHaveBeenCalledWith(
      key,
      expect.any(Buffer),
      'image/jpeg',
      expect.any(AbortSignal),
    );
    const ready = await app.inject({ url: path, headers });
    expect(ready.headers['cache-control']).toBe('no-store');
    const body = ready.json().data;
    expect(body).toEqual({
      status: 'ready',
      images: [
        {
          id: expect.any(String),
          caption: 'Fern frond',
          source: 'publisher.example',
          width: 40,
          height: 30,
        },
      ],
    });
    const delivery = `${path}/images/${body.images[0].id}`;
    expect((await app.inject({ url: delivery, headers: otherHeaders })).statusCode).toBe(404);
    expect(
      (await app.inject({ url: delivery.replace(message, randomUUID()), headers })).statusCode,
    ).toBe(404);
    expect(sign).not.toHaveBeenCalled();
    expect((await app.inject({ url: delivery, headers })).json().data.url).toBe(
      'https://storage.example/signed/jpeg',
    );
    expect(sign).toHaveBeenCalledWith(key, expect.any(AbortSignal));
    await deleteConversation(owner, conversation.id, (await getConversation(owner, conversation.id)).version);
    expect((await app.inject({ url: delivery, headers })).statusCode).toBe(404);
    const remove = vi.fn();
    await purgeConversation(owner, conversation.id, remove);
    expect(remove).toHaveBeenCalledWith(expect.arrayContaining([key]));
    await processImageGallery(id!, ports);
    expect(search).toHaveBeenCalledTimes(1);

    const disabled = await gallery(true);
    await processImageGallery(disabled.id!, { ...ports, providerKey: () => undefined });
    const unavailable = await app.inject({
      url: `/v1/messages/${disabled.message}/image-galleries/${disabled.id}`,
      headers,
    });
    expect(unavailable.json().data).toEqual({ status: 'unavailable' });
    expect(search).toHaveBeenCalledTimes(1);
    await withWorker((tx) =>
      tx.query(
        "update rate_limits set count = 20 where owner_id = $1 and bucket = 'image-gallery'",
        [owner],
      ),
    );
    expect((await gallery(true)).id).toBeNull();
  } finally {
    await app.close();
  }
});
