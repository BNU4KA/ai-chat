import { randomBytes, randomUUID } from 'node:crypto';
import {
  closePool,
  compactConversation,
  createConversation,
  createMessageRun,
  credentialAad,
  editMessage,
  ensureProfile,
  getConversation,
  getSnapshot,
  lastFour,
  loadKeyring,
  migrate,
  saveOpenRouter,
  seal,
  selectMessageVariant,
  withOwner,
  getPool,
  listMessages,
  listRuns,
  latestMessages,
  readEstimateThread,
  searchMessages,
} from '@ai-chat/database';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { executeRun } from './execute.ts';
import { scriptedModel } from './scripted.ts';

const owner = randomUUID();
const key = 'sk-or-test-key-branching';

beforeAll(async () => {
  process.env.DATABASE_URL =
    process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:54329/ai_chat';
  process.env.ENCRYPTION_KEYS = `v1:${randomBytes(32).toString('base64url')}`;
  await migrate();
  await ensureProfile(owner, { displayName: 'Branches', avatarUrl: null, timezone: 'UTC' });
  const ring = loadKeyring(process.env.ENCRYPTION_KEYS);
  await saveOpenRouter(owner, 0, {
    ...seal(ring, key, credentialAad(owner, 'openrouter', 1)),
    lastFour: lastFour(key),
  });
});

afterAll(async () => {
  await closePool();
});

async function answer(conversationId: string, text: string, reply: string) {
  const created = await createMessageRun(owner, conversationId, randomUUID(), {
    clientMessageId: randomUUID(),
    text,
    fileIds: [],
  });
  await executeRun(created.body.run.id, {
    now: () => new Date(),
    model: scriptedModel([{ text: reply }]),
    ports: {},
    loadKey: async () => ({ version: 1, apiKey: key }),
  });
  const snapshot = await getSnapshot(owner, created.body.run.id);
  expect(snapshot.run.status).toBe('completed');
  return created.body.run.user_message_id as string;
}

async function visibleTexts(conversationId: string) {
  const page = await listMessages(owner, conversationId, 100, null);
  return page.items.map((message) => message.content);
}

it('edits keep the original turn, switch between variants, and leave earlier history intact', async () => {
  const conversation = await createConversation(owner, { modelId: 'openai/gpt-test', enabledTools: [] });
  const firstUser = await answer(conversation.id, 'one', 'answer one');
  const secondUser = await answer(conversation.id, 'two', 'answer two');
  expect(await visibleTexts(conversation.id)).toEqual(['one', 'answer one', 'two', 'answer two']);

  const { version } = await getConversation(owner, conversation.id);
  await compactConversation(owner, conversation.id, version, 'Common summary', '2');
  const edited = await editMessage(owner, secondUser, 'two edited', randomUUID(), 'hash-edit');
  expect(edited.status).toBe(202);
  const editedBody = edited.body as { run: { id: string; user_message_id: string } };
  const editedUser = editedBody.run.user_message_id;
  expect(await visibleTexts(conversation.id)).toEqual(['one', 'answer one', 'two edited', '']);
  await expect(selectMessageVariant(owner, editedUser, secondUser)).rejects.toMatchObject({
    code: 'ACTIVE_RUN_EXISTS',
  });

  const original = await withOwner(owner, async (tx) =>
    tx.query('select id, content, superseded_at from messages where id = $1', [secondUser]),
  );
  expect(original.rows[0]).toMatchObject({ content: 'two', superseded_at: null });

  await executeRun(editedBody.run.id, {
    now: () => new Date(),
    model: scriptedModel([{ text: 'answer two edited' }]),
    ports: {},
    loadKey: async () => ({ version: 1, apiKey: key }),
  });
  const latest = await listMessages(owner, conversation.id, 100, null);
  const turn = latest.items.find((message) => message.id === editedUser);
  expect(turn?.branch).toEqual({ index: 2, count: 2, message_ids: [secondUser, editedUser] });

  await selectMessageVariant(owner, editedUser, secondUser);
  expect(await visibleTexts(conversation.id)).toEqual(['one', 'answer one', 'two', 'answer two']);
  const runs = await listRuns(owner, conversation.id, 30);
  expect(runs.map((r) => r.user_message_id)).toEqual([secondUser, firstUser]);
  for (const run of runs) expect(run).toEqual((await getSnapshot(owner, run.id)).run);
  expect(await searchMessages(owner, 'edited', 0)).toEqual([]);
  expect((await latestMessages(owner, conversation.id, 1)).items[0]?.user_message_id)
    .toBe(secondUser);
  expect(await getConversation(owner, conversation.id)).toMatchObject({
    context_note: 'Common summary', context_through_seq: '2', version: version + 3,
  });

  await selectMessageVariant(owner, secondUser, editedUser);
  expect((await listRuns(owner, conversation.id, 1))[0]?.id).toBe(editedBody.run.id);
  expect((await searchMessages(owner, 'edited', 0)).map((row) => row.snippet).sort())
    .toEqual(['answer two edited', 'two edited']);
  expect(await visibleTexts(conversation.id)).toEqual([
    'one',
    'answer one',
    'two edited',
    'answer two edited',
  ]);

  const earlier = await withOwner(owner, async (tx) =>
    tx.query('select count(*)::int as n from messages where conversation_id = $1', [
      conversation.id,
    ]),
  );
  expect(earlier.rows[0]?.n).toBe(6);
  expect(firstUser).toEqual(expect.any(String));
  await getPool().query('select 1');
});

it('pages visible search matches across chats while excluding other owners and superseded rows', async () => {
  const term = 'syntheticsearchtoken';
  const other = randomUUID();
  await ensureProfile(other, { displayName: 'Other search', avatarUrl: null, timezone: 'UTC' });
  const chats: string[] = [];
  for (const account of [owner, owner, other]) {
    const { id } = await createConversation(account, { modelId: 'openai/gpt-test', enabledTools: [] });
    await withOwner(account, (tx) => tx.query(
      `insert into messages(owner_id, conversation_id, seq, role, content, status, superseded_at)
       select $1, $2, n, 'user', $3 || ' value ' || n::text, 'complete', case when n = 21 then now() end
         from generate_series(1,21) n`,
      [account, id, term],
    ));
    if (account === owner) chats.push(id);
  }
  const first = await searchMessages(owner, term, 0);
  const second = await searchMessages(owner, term, 30);
  expect(first).toHaveLength(30);
  expect(second).toHaveLength(10);
  const all = [...first, ...second];
  expect(new Set(all.map((row) => row.id)).size).toBe(40);
  expect(new Set(all.map((row) => row.conversation_id))).toEqual(new Set(chats));
  expect(all.some((row) => row.seq === '21')).toBe(false);
  expect(await searchMessages(owner, 'searchtoken value 19', 0)).toHaveLength(2);
  expect(await searchMessages(owner, 'unmatchedtoken', 0)).toEqual([]);
});

it('drops a hidden summary before the next model request on the original branch', async () => {
  const { id } = await createConversation(owner, { modelId: 'openai/gpt-test', enabledTools: [] });
  const original = await answer(id, 'Two plus two?', 'Four');
  const edited = await editMessage(owner, original, 'Three plus three?', randomUUID(), 'other-turn');
  const { run } = edited.body as { run: { id: string; user_message_id: string } };
  await executeRun(run.id, {
    now: () => new Date(),
    model: scriptedModel([{ text: 'Six' }]),
    ports: {},
    loadKey: async () => ({ version: 1, apiKey: key }),
  });
  await answer(id, 'Explain the second sum', 'Three doubled');
  await compactConversation(owner, id, (await getConversation(owner, id)).version, 'Hidden summary', '4');
  await selectMessageVariant(owner, run.user_message_id, original);
  expect(await getConversation(owner, id)).toMatchObject({ context_note: '', context_through_seq: '0' });
  // Simulate a pre-fix conversation whose stored summary survived the switch.
  await withOwner(owner, async (tx) => {
    const stored = await tx.query('select context_note from conversations where id=$1', [id]);
    expect(stored.rows[0]?.context_note).toBe('');
    await tx.query("update conversations set context_note='Hidden summary',context_through_seq=4 where id=$1", [id]);
  });
  const estimate = await readEstimateThread(owner, id);
  expect(estimate.chat).toMatchObject({ context_note: '', context_through_seq: '0' });
  expect(estimate.history.map((m) => m.content)).toEqual(['Two plus two?', 'Four']);
  const next = await createMessageRun(owner, id, randomUUID(), {
    clientMessageId: randomUUID(), text: 'Repeat', fileIds: [],
  });
  let input: unknown[] = [];
  await executeRun(next.body.run.id, {
    now: () => new Date(),
    model: {
      complete(request) {
        input = request.messages;
        return scriptedModel([{ text: 'Four again' }]).complete(request);
      },
    },
    ports: {},
    loadKey: async () => ({ version: 1, apiKey: key }),
  });
  expect(input.slice(-3)).toEqual([
    { role: 'user', content: 'Two plus two?' },
    { role: 'assistant', content: 'Four' },
    { role: 'user', content: 'Repeat' },
  ]);
  expect(JSON.stringify(input)).not.toMatch(/Hidden summary|Three plus three|Six/);
});

it('creates a root branch for each new conversation so messages always have a branch', async () => {
  const conversation = await createConversation(owner, { modelId: 'openai/gpt-test', enabledTools: [] });
  const row = await withOwner(owner, async (tx) =>
    tx.query(
      'select c.active_leaf_branch_id, b.parent_branch_id from conversations c join conversation_branches b on b.id = c.active_leaf_branch_id where c.id = $1',
      [conversation.id],
    ),
  );
  expect(row.rows[0]?.active_leaf_branch_id).toBeTruthy();
  expect(row.rows[0]?.parent_branch_id).toBeNull();
});
