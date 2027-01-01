import { randomBytes, randomUUID } from 'node:crypto';
import * as database from '@ai-chat/database';
import {
  closePool,
  createConversation,
  createMessageRun,
  cancelRun,
  claimLease,
  renewLease,
  workerQuery,
  recoverExpiredRuns,
  purgeConversation,
  deleteConversation,
  credentialAad,
  decideApproval,
  ensureProfile,
  eventsAfter,
  getConversation,
  getPool,
  getSnapshot,
  lastFour,
  listMessages,
  loadKeyring,
  migrate,
  saveOpenRouter,
  seal,
  updateProfile,
  updateConversation,
  retryMessage,
  editMessage,
  withOwner,
} from '@ai-chat/database';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { executeRun } from './execute.ts';
import { scriptedModel } from './scripted.ts';
import type { AgentDeps, ModelAdapter, ModelResult } from './types.ts';

const ownerA = randomUUID();
const ownerB = randomUUID();

beforeAll(async () => {
  process.env.DATABASE_URL =
    process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:54329/ai_chat';
  process.env.ENCRYPTION_KEYS = `v1:${randomBytes(32).toString('base64url')}`;
  await migrate();
  // Never truncate a developer's database; every test uses isolated owner identities.
});

afterAll(async () => {
  await closePool();
});

it('runs a scripted reply and hides the chat from another account', async () => {
  await ensureProfile(ownerA, { displayName: 'A', avatarUrl: null, timezone: 'UTC' });
  await ensureProfile(ownerB, { displayName: 'B', avatarUrl: null, timezone: 'UTC' });
  const key = 'sk-or-test-key-1234';
  const ring = loadKeyring(process.env.ENCRYPTION_KEYS);
  const sealed = seal(ring, key, credentialAad(ownerA, 'openrouter', 1));
  await saveOpenRouter(ownerA, 0, { ...sealed, lastFour: lastFour(key) });
  const conversation = await createConversation(ownerA, {
    modelId: 'openai/gpt-test',
    enabledTools: [],
  });
  const created = await createMessageRun(ownerA, conversation.id, randomUUID(), {
    clientMessageId: randomUUID(),
    text: 'Hello from the test',
    fileIds: [],
  });
  await executeRun(created.body.run.id, {
    now: () => new Date(),
    model: scriptedModel([{ text: 'Hello back' }]),
    ports: {},
    loadKey: async () => ({ version: 1, apiKey: key }),
  });
  const snapshot = await getSnapshot(ownerA, created.body.run.id);
  expect(snapshot.run.status).toBe('completed');
  expect(snapshot.assistant_message.content).toBe('Hello back');
  const hidden = await withOwner(ownerB, async (tx) => {
    const found = await tx.query('select id from conversations');
    return found.rows;
  });
  expect(hidden).toEqual([]);
});

it('stores reply suggestions separately and removes the block from a completed answer', async () => {
  const owner = randomUUID();
  await ensureProfile(owner, { displayName: 'S', avatarUrl: null, timezone: 'UTC' });
  const key = 'sk-or-test-key-suggestions';
  const ring = loadKeyring(process.env.ENCRYPTION_KEYS);
  const sealed = seal(ring, key, credentialAad(owner, 'openrouter', 1));
  await saveOpenRouter(owner, 0, { ...sealed, lastFour: lastFour(key) });
  const conversation = await createConversation(owner, { modelId: 'openai/gpt-test', enabledTools: [] });
  const created = await createMessageRun(owner, conversation.id, randomUUID(), {
    clientMessageId: randomUUID(),
    text: 'Suggest follow-ups',
    fileIds: [],
  });
  await executeRun(created.body.run.id, {
    now: () => new Date(),
    model: scriptedModel([
      { text: 'Here is the answer.\n<suggestions>["Make it shorter", "Add an example"]</suggestions>' },
    ]),
    ports: {},
    loadKey: async () => ({ version: 1, apiKey: key }),
  });
  const snapshot = await getSnapshot(owner, created.body.run.id);
  expect(snapshot.run.status).toBe('completed');
  expect(snapshot.assistant_message.content).toBe('Here is the answer.');
  const stored = await withOwner(owner, async (tx) => {
    const found = await tx.query('select suggestions from messages where id = $1', [
      snapshot.assistant_message.id,
    ]);
    return found.rows[0]?.suggestions;
  });
  expect(stored).toEqual(['Make it shorter', 'Add an example']);
});

it.each([true, false])('commits the primary structured presentation once (valid: %s)', async (valid) => {
  const owner = randomUUID();
  const profile = await ensureProfile(owner, { displayName: 'UI', avatarUrl: null, timezone: 'UTC' });
  const key = 'sk-or-test-key-structured';
  const sealed = seal(loadKeyring(process.env.ENCRYPTION_KEYS), key, credentialAad(owner, 'openrouter', 1));
  await saveOpenRouter(owner, 0, { ...sealed, lastFour: lastFour(key) });
  await updateProfile(owner, Number(profile.version), { generativeUi: true });
  const conversation = await createConversation(owner, { modelId: 'openai/gpt-test', enabledTools: [] });
  const created = await createMessageRun(owner, conversation.id, randomUUID(), {
    clientMessageId: randomUUID(),
    text: 'What is a security domain?',
    fileIds: [],
    contextLength: 100_000,
    supportsResponseSchema: true,
  });
  const runId = created.body.run.id;
  await executeRun(runId, {
    now: () => new Date(), ports: {}, loadKey: async () => ({ version: 1, apiKey: key }),
    model: {
      supportsResponseSchema: true,
      async complete(request) {
        expect(request.responseSchema).toMatchObject({ required: ['presentation', 'segments'] });
        expect(request.modelCalls).toBe(1);
        expect(request.tools.map(({ name }) => name)).toContain('ask_user');
        const presentation = {
          kind: 'diagram',
          ...(valid && {
            frame: '<ui>{"type":"diagram","props":{"kind":"architecture","title":"Access boundaries","nodes":[{"id":"owner","label":"Issuer"},{"id":"domain","label":"Service domain"}],"edges":[{"from":"owner","to":"domain","label":"Delegates rights"}]}}</ui>',
          }),
        };
        await request.onDelta(`{"presentation":${JSON.stringify(presentation)}`);
        const live = (await getSnapshot(owner, runId)).assistant_message;
        expect(live.ui?.blocks.map(({ type }) => type) ?? []).toEqual(valid ? ['diagram'] : []);
        expect(live.content).not.toContain('"presentation"');
        expect(live.content).not.toContain('<ui>');
        await request.onDelta(',"segments":["Done."]}');
        return scriptedModel([{ text: '' }]).complete(request);
      },
    },
  });
  const finished = await getSnapshot(owner, runId);
  expect(finished.run.status).toBe('completed');
  const events = await eventsAfter(owner, runId, 0n);
  expect(events.filter(({ type }) => type === 'message.ui.block')).toHaveLength(valid ? 1 : 0);
  expect(finished.assistant_message.content).toContain('Done.');
  expect(finished.assistant_message.content).not.toContain('unavailable');
});

it('pins Generative UI per run and persists ordered blocks before the model completes', async () => {
  const owner = randomUUID();
  const profile = await ensureProfile(owner, { displayName: 'UI', avatarUrl: null, timezone: 'UTC' });
  expect(profile.generative_ui).toBe(true);
  const key = 'sk-or-test-key-generative';
  const ring = loadKeyring(process.env.ENCRYPTION_KEYS);
  const sealed = seal(ring, key, credentialAad(owner, 'openrouter', 1));
  await saveOpenRouter(owner, 0, { ...sealed, lastFour: lastFour(key) });
  const conversation = await createConversation(owner, { modelId: 'openai/gpt-test', enabledTools: [] });
  const makeRun = () => createMessageRun(owner, conversation.id, randomUUID(), {
    clientMessageId: randomUUID(),
    text: 'Compare the options',
    fileIds: [],
    contextLength: 100_000,
  });
  const loadKey = async () => ({ version: 1, apiKey: key });
  const optedOut = await updateProfile(owner, Number(profile.version), { generativeUi: false });
  const disabled = await makeRun();
  const enabled = await updateProfile(owner, Number(optedOut.version), { generativeUi: true });
  const plain = scriptedModel([{ text: 'Plain reply.' }]);
  await executeRun(disabled.body.run.id, {
    now: () => new Date(), ports: {}, loadKey,
    model: {
      async complete(request) {
        expect(JSON.stringify(request.messages)).not.toContain('Block schemas:');
        return plain.complete(request);
      },
    },
  });
  expect((await getSnapshot(owner, disabled.body.run.id)).assistant_message.ui).toBeUndefined();

  const active = await makeRun();
  const runId = active.body.run.id;
  await updateProfile(owner, Number(enabled.version), { generativeUi: false });
  const initial = 'Comparison:\n<ui>{"type":"comparison_table","props":{"headers":["Option","Value"],"rows":[["A","1"]]}}</ui>\n';
  const controls = {
    title: 'Cost settings',
    summary: 'Set a service fee and select a budget.',
    state: [
      { key: 'fee', type: 'number', initial: 0, min: 0, max: 100 },
      { key: 'notes', type: 'text', initial: '', multiline: true, maxLength: 80 },
      { key: 'start_date', type: 'date', min: '2024-02-28', max: '2024-03-01', initial: '2024-02-29' },
      { key: 'budget', type: 'choice', initial: 50, options: [
        { value: 50, label: 'Standard' },
        { value: 100, label: 'Extended' },
      ] },
    ],
    nodes: [
      { id: 'costs', type: 'group', layout: 'tabs', label: 'Cost settings' },
      { id: 'settings', parent: 'costs', type: 'group', layout: 'columns', label: 'Inputs' },
      { id: 'fee_input', parent: 'settings', type: 'number_input', label: 'Service fee', key: 'fee' },
      { id: 'budget_input', parent: 'settings', type: 'choice', appearance: 'select', label: 'Budget', key: 'budget' },
      { id: 'notes_input', parent: 'settings', type: 'text_input', label: 'Budget notes', key: 'notes' },
      { id: 'date_input', parent: 'settings', type: 'date_input', label: 'Start date', key: 'start_date' },
      { id: 'results', parent: 'costs', type: 'group', label: 'Results', layout: 'accordion' },
      { id: 'breakdown', parent: 'results', type: 'group', label: 'Breakdown' },
      { id: 'result_title', parent: 'breakdown', type: 'text', appearance: 'heading', text: 'Examples' },
      { id: 'result_steps', parent: 'breakdown', type: 'list', ordered: true, items: ['Review the costs.'] },
      {
        id: 'facts',
        parent: 'breakdown',
        type: 'key_value',
        label: 'Facts',
        items: [{ label: 'Budget', value: [{ type: 'read', key: 'budget' }] }],
      },
      {
        id: 'cost_history',
        parent: 'breakdown',
        type: 'timeline',
        label: 'Cost history',
        items: [{ id: 'baseline', label: 'Budget set', at: '09:00 UTC' }],
      },
      {
        id: 'plans',
        parent: 'breakdown',
        type: 'repeat',
        label: 'Plans',
        keys: ['base_fee'],
        rows: [{ id: 'standard', label: 'Standard plan', values: [25] }],
      },
      {
        id: 'plan_fee',
        parent: 'plans',
        type: 'metric',
        label: 'Total fee',
        value: [{ type: 'read', key: 'base_fee' }, { type: 'read', key: 'fee' }, { type: 'op', op: '+' }],
      },
      {
        id: 'cost_points',
        parent: 'breakdown',
        type: 'chart',
        label: 'Budget (x) and fee (y)',
        style: 'scatter',
        points: [
          { label: 'Selected', x: [{ type: 'read', key: 'budget' }], value: [{ type: 'read', key: 'fee' }] },
          { label: 'Reference', x: [{ type: 'literal', value: 50 }], value: [{ type: 'literal', value: 10 }] },
        ],
      },
      {
        id: 'fee_share',
        parent: 'breakdown',
        type: 'chart',
        label: 'Fee share',
        style: 'pie',
        points: [
          { label: 'Service', value: [{ type: 'read', key: 'fee' }] },
          { label: 'Base', value: [{ type: 'literal', value: 25 }] },
        ],
      },
      {
        id: 'cost_grid',
        parent: 'breakdown',
        type: 'chart',
        label: 'Costs by plan',
        style: 'heatmap',
        points: [
          { row: 'Standard', label: 'Service', value: [{ type: 'read', key: 'fee' }] },
          { row: 'Standard', label: 'Base', value: [{ type: 'literal', value: 25 }] },
        ],
      },
      {
        id: 'summary',
        parent: 'breakdown',
        type: 'data_table',
        label: 'Costs',
        headers: ['Item', 'Value'],
        rows: [
          ['Fee', [{ type: 'read', key: 'fee' }]],
          ['Budget', [{ type: 'read', key: 'budget' }]],
        ],
      },
    ],
  };
  const tail = '<ui>{"type":"code","props":{"language":"js","source":"const a = 1;"}}</ui>\n' +
    `<ui>${JSON.stringify({ type: 'interactive', props: controls })}</ui>\n` +
    `<ui>${JSON.stringify({ type: 'developer', props: { kind: 'json', source: '{"ready":true}' } })}</ui>\n` +
    `<ui>${JSON.stringify({ type: 'file_tree', props: { entries: [{ id: 'src', kind: 'directory', name: 'src' }, { id: 'entry', parent: 'src', kind: 'file', name: 'index.ts' }] } })}</ui>\n` +
    `<ui>${JSON.stringify({ type: 'developer', props: { kind: 'editor', source: 'const ready = true;' } })}</ui>\n` +
    'Done.\n<suggestions>["More"]</suggestions>';
  const script = scriptedModel([{ text: '' }]);
  let observedWhileGenerating = false;
  await executeRun(runId, {
    now: () => new Date(), ports: {}, loadKey,
    model: {
      async complete(request) {
        expect(JSON.stringify(request.messages)).toContain('Block schemas:');
        await request.onDelta(initial.slice(0, 27));
        await request.onDelta(initial.slice(27));
        const mid = await getSnapshot(owner, runId);
        expect(mid.run.status).toBe('running');
        expect(mid.assistant_message.ui?.blocks.map(({ type }) => type)).toEqual([
          'markdown', 'comparison_table',
        ]);
        expect(await eventsAfter(owner, runId, BigInt(mid.run.last_event_seq))).toEqual([]);
        observedWhileGenerating = true;
        await withOwner(owner, async (tx) => {
          const before = await tx.query('select content from messages where id = $1', [
            mid.assistant_message.id,
          ]);
          await request.onDelta(tail);
          const cursor = await tx.query('select max(seq) as seq from run_events where run_id = $1', [
            runId,
          ]);
          expect(before.rows[0]?.content).toBe(mid.assistant_message.content);
          expect(cursor.rows[0]?.seq).toBe(mid.run.last_event_seq);
        }, true);
        return script.complete(request);
      },
    },
  });
  expect(observedWhileGenerating).toBe(true);
  const final = await getSnapshot(owner, runId);
  expect(final.run.status).toBe('completed');
  expect(final.assistant_message.ui?.blocks.map(({ type }) => type)).toEqual([
    'markdown', 'comparison_table', 'code', 'interactive', 'developer', 'file_tree', 'developer', 'markdown',
  ]);
  expect(final.assistant_message.ui?.blocks[3]).toMatchObject({ type: 'interactive', props: controls });
  expect(final.assistant_message.content).toContain('| A | 1 |');
  expect(final.assistant_message.content).not.toContain('<ui>');
  expect(final.assistant_message.suggestions).toEqual(['More']);
  const history = await listMessages(owner, conversation.id, 50, null);
  expect(history.items.at(-1)?.ui).toEqual(final.assistant_message.ui);
  const events = await eventsAfter(owner, runId, 0n);
  const uiEvents = events.filter(({ type }) => type === 'message.ui.block');
  expect(uiEvents).toHaveLength(6);
  expect(uiEvents[2]?.payload).toMatchObject({
    version: 1,
    block: final.assistant_message.ui?.blocks[3],
  });
  expect(uiEvents[3]?.payload).toMatchObject({
    version: 1,
    block: final.assistant_message.ui?.blocks[4],
  });
  expect(final.assistant_message.ui?.blocks[4]).toMatchObject({
    type: 'developer', props: { kind: 'json', source: '{\n  "ready": true\n}' },
  });
  expect(uiEvents[4]?.payload).toMatchObject({ version: 1, block: final.assistant_message.ui?.blocks[5] });
  expect(uiEvents[5]?.payload).toMatchObject({ version: 1, block: final.assistant_message.ui?.blocks[6] });
  await expect(getSnapshot(ownerB, runId)).rejects.toMatchObject({ code: 'NOT_FOUND' });
});

it('names a chat after its first exchange with the title model and keeps the first message otherwise', async () => {
  const owner = randomUUID();
  await ensureProfile(owner, { displayName: 'T', avatarUrl: null, timezone: 'UTC' });
  const key = 'sk-or-test-key-titles';
  const ring = loadKeyring(process.env.ENCRYPTION_KEYS);
  const sealed = seal(ring, key, credentialAad(owner, 'openrouter', 1));
  await saveOpenRouter(owner, 0, { ...sealed, lastFour: lastFour(key) });
  const named = await createConversation(owner, { modelId: 'openai/gpt-test', enabledTools: [] });
  const first = await createMessageRun(owner, named.id, randomUUID(), {
    clientMessageId: randomUUID(),
    text: 'Plan my week of trips',
    fileIds: [],
  });
  await executeRun(first.body.run.id, {
    now: () => new Date(),
    model: scriptedModel([{ text: 'Here is a plan.' }, { text: '"Weekly Trip Plan."' }]),
    ports: {},
    loadKey: async () => ({ version: 1, apiKey: key }),
    titleModel: 'google/title-test',
  });
  const renamed = await getConversation(owner, named.id);
  expect(renamed.title).toBe('Weekly Trip Plan');

  const retry = await retryMessage(owner, first.body.run.user_message_id, randomUUID(), 'retry');
  const retryModel = scriptedModel([{ text: 'Updated plan.' }, { text: 'Duplicate title' }]);
  const complete = vi.spyOn(retryModel, 'complete');
  await executeRun((retry.body as { run: { id: string } }).run.id, {
    now: () => new Date(),
    model: retryModel,
    ports: {},
    loadKey: async () => ({ version: 1, apiKey: key }),
    titleModel: 'google/title-test',
  });
  expect(complete).toHaveBeenCalledTimes(1);
  expect((await getConversation(owner, named.id)).title).toBe('Weekly Trip Plan');

  const plain = await createConversation(owner, { modelId: 'openai/gpt-test', enabledTools: [] });
  const second = await createMessageRun(owner, plain.id, randomUUID(), {
    clientMessageId: randomUUID(),
    text: 'Keep this title',
    fileIds: [],
  });
  await executeRun(second.body.run.id, {
    now: () => new Date(),
    model: scriptedModel([{ text: 'Done.' }]),
    ports: {},
    loadKey: async () => ({ version: 1, apiKey: key }),
    titleModel: null,
  });
  const untouched = await getConversation(owner, plain.id);
  expect(untouched.title).toBe('Keep this title');
});

it.each(['truncated', 'renamed', 'timeout'])('preserves the answer and title when title generation is %s', async (mode) => {
  const owner = randomUUID();
  await ensureProfile(owner, { displayName: 'T', avatarUrl: null, timezone: 'UTC' });
  const key = 'sk-or-test-key-titles';
  const ring = loadKeyring(process.env.ENCRYPTION_KEYS);
  const sealed = seal(ring, key, credentialAad(owner, 'openrouter', 1));
  await saveOpenRouter(owner, 0, { ...sealed, lastFour: lastFour(key) });
  const chat = await createConversation(owner, { modelId: 'openai/gpt-test', enabledTools: [] });
  const created = await createMessageRun(owner, chat.id, randomUUID(), {
    clientMessageId: randomUUID(), text: 'Suggest a route', fileIds: [],
  });
  const model = scriptedModel([{ text: 'Try the canal.' }, { text: 'A riverside ride' }]);
  const complete = model.complete;
  let titleRequests = 0;
  model.complete = async (request) => {
    if (request.model !== 'google/title-test') return complete(request);
    titleRequests++;
    if (mode === 'timeout') throw new Error('timeout');
    if (mode === 'renamed') {
      const current = await getConversation(owner, chat.id);
      await updateConversation(owner, chat.id, current.version, { title: 'Weekend plans' });
    }
    return { ...await complete(request), truncated: mode === 'truncated' };
  };
  await executeRun(created.body.run.id, {
    now: () => new Date(), model, ports: {}, titleModel: 'google/title-test',
    loadKey: async () => ({ version: 1, apiKey: key }),
  });
  expect(titleRequests).toBe(1);
  expect((await getConversation(owner, chat.id)).title).toBe(
    mode === 'renamed' ? 'Weekend plans' : 'Suggest a route',
  );
  expect(await getSnapshot(owner, created.body.run.id)).toMatchObject({
    run: { status: 'completed' }, assistant_message: { content: 'Try the canal.' },
  });
});

it('does not send mail until a matching approval, and a rejection does not send', async () => {
  let sent = 0;
  const conversation = await createConversation(ownerA, {
    modelId: 'openai/gpt-test',
    enabledTools: ['gmail'],
  });
  const created = await createMessageRun(ownerA, conversation.id, randomUUID(), {
    clientMessageId: randomUUID(),
    text: 'Email Ada',
    fileIds: [],
  });
  await executeRun(created.body.run.id, {
    now: () => new Date(),
    model: scriptedModel([
      {
        calls: [
          {
            name: 'send_mail',
            arguments: { to: [{ address: 'ada@example.com' }], subject: 'Hi', body_text: 'Hello' },
          },
        ],
      },
      { text: 'I did not send it' },
    ]),
    ports: {
      sendMail: async () => {
        sent += 1;
        return { ok: true, reference: 'msg-1' };
      },
    },
    loadKey: async () => ({ version: 1, apiKey: 'sk-or-test-key-1234' }),
  });
  const waiting = await getSnapshot(ownerA, created.body.run.id);
  expect(waiting.run.status).toBe('waiting_approval');
  expect(sent).toBe(0);
  const approvalId = String(waiting.approvals[0]?.id);
  const argsHash = String(waiting.approvals[0]?.args_hash);
  await decideApproval(ownerA, approvalId, 'reject', argsHash);
  await executeRun(created.body.run.id, {
    now: () => new Date(),
    model: scriptedModel([{ text: 'I did not send it' }]),
    ports: {
      sendMail: async () => {
        sent += 1;
        return { ok: true };
      },
    },
    loadKey: async () => ({ version: 1, apiKey: 'sk-or-test-key-1234' }),
  });
  const done = await getSnapshot(ownerA, created.body.run.id);
  expect(sent).toBe(0);
  expect(done.run.status).toBe('completed');
  expect(done.assistant_message.content).toContain('did not send');
});

async function fixture(groups: ('web' | 'gmail')[] = []) {
  const owner = randomUUID();
  await ensureProfile(owner, {
    displayName: 'Synthetic regression',
    avatarUrl: null,
    timezone: 'UTC',
  });
  const ring = loadKeyring(process.env.ENCRYPTION_KEYS);
  await saveOpenRouter(owner, 0, {
    ...seal(ring, 'synthetic', credentialAad(owner, 'openrouter', 1)),
    lastFour: 'etic',
  });
  const chat = await createConversation(owner, {
    modelId: 'synthetic/model',
    enabledTools: groups,
  });
  const created = await createMessageRun(owner, chat.id, randomUUID(), {
    clientMessageId: randomUUID(),
    text: 'Synthetic regression',
    fileIds: [],
  });
  return { owner, chat, runId: created.body.run.id };
}
function result(text = '', toolCalls: ModelResult['toolCalls'] = []): ModelResult {
  return {
    text,
    toolCalls,
    submitted: true,
    generationId: null,
    usage: { input_tokens: null, output_tokens: null, cost_usd: null, cost_status: 'unknown' },
  };
}
function dependencies(model: ModelAdapter, ports: AgentDeps['ports'] = {}): AgentDeps {
  return {
    now: () => new Date(),
    model,
    ports,
    loadKey: async () => ({ version: 1, apiKey: 'synthetic' }),
  };
}

it('resolves an owned widget draft and executes its exact arguments only after approval', async () => {
  const f = await fixture(['gmail']);
  await executeRun(f.runId, dependencies(scriptedModel([{ text: 'Review a draft.' }])));
  const origin = (await getSnapshot(f.owner, f.runId)).assistant_message.id;
  const args = { to: [{ address: 'synthetic@example.test' }], subject: 'Review', body_text: 'Exact draft' };
  await workerQuery(async (tx) => {
    await tx.query('update messages set ui=$2::jsonb where id=$1', [
      origin,
      JSON.stringify({
        version: 1,
        blocks: [{
          id: 'widget-0',
          type: 'interactive',
          props: {
            title: 'Review a draft',
            summary: 'Synthetic Gmail action',
            state: [],
            nodes: [{ id: 'review', type: 'create_mail_draft', args }],
          },
        }],
      }),
    ]);
  });
  const widgetAction = { message_id: origin, block_id: 'widget-0', action_id: 'review' };
  const input = { clientMessageId: randomUUID(), text: '', fileIds: [], widgetAction };
  const anotherChat = await createConversation(f.owner, { modelId: 'synthetic/model', enabledTools: ['gmail'] });
  await expect(createMessageRun(f.owner, anotherChat.id, randomUUID(), input)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  const foreign = await fixture(['gmail']);
  await expect(createMessageRun(foreign.owner, foreign.chat.id, randomUUID(), input)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  await expect(createMessageRun(f.owner, f.chat.id, randomUUID(), input)).rejects.toMatchObject({ code: 'INTEGRATION_REAUTH_REQUIRED' });
  const grant = randomUUID();
  await workerQuery((tx) => tx.query(
    `insert into integrations (id,owner_id,provider,google_subject,capabilities,status)
       values ($1,$2,'google','synthetic','{"gmail":true}'::jsonb,'connected')`,
    [grant, f.owner],
  ));
  await expect(createMessageRun(f.owner, f.chat.id, randomUUID(), {
    ...input, widgetAction: { ...widgetAction, action_id: 'send_mail' },
  })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  const key = randomUUID();
  const created = await createMessageRun(f.owner, f.chat.id, key, input);
  expect((await createMessageRun(f.owner, f.chat.id, key, input)).body.run.id).toBe(created.body.run.id);
  await expect(createMessageRun(f.owner, f.chat.id, key, {
    ...input, widgetAction: { ...widgetAction, action_id: 'different' },
  })).rejects.toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' });

  const model = vi.fn(async () => result('Unexpected model request'));
  const createDraft = vi.fn(async () => ({ ok: true, data: { id: 'synthetic-draft' } }));
  const deps = {
    ...dependencies({ complete: model }, { createDraft }),
    authorizeTool: vi.fn(async () => grant),
  };
  const runId = created.body.run.id;
  await executeRun(runId, deps);
  const pending = await getSnapshot(f.owner, runId);
  expect(pending.run.status).toBe('waiting_approval');
  const approval = pending.approvals[0]!;
  expect(approval.structured_preview).toMatchObject(args);
  expect(createDraft).not.toHaveBeenCalled();
  await expect(decideApproval(f.owner, approval.id, 'approve', '0'.repeat(64))).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  await decideApproval(f.owner, approval.id, 'approve', approval.args_hash);
  await executeRun(runId, deps);
  await executeRun(runId, deps);
  expect(createDraft).toHaveBeenCalledExactlyOnceWith(args);
  expect(deps.authorizeTool).toHaveBeenCalledTimes(2);
  expect(model).not.toHaveBeenCalled();
  expect((await getSnapshot(f.owner, runId)).assistant_message.content).toBe('Gmail draft created.');

  const second = await createMessageRun(f.owner, f.chat.id, randomUUID(), {
    ...input, clientMessageId: randomUUID(),
  });
  const secondId = second.body.run.id;
  await executeRun(secondId, deps);
  const next = (await getSnapshot(f.owner, secondId)).approvals[0]!;
  await decideApproval(f.owner, next.id, 'approve', next.args_hash);
  deps.authorizeTool.mockResolvedValueOnce(randomUUID());
  await executeRun(secondId, deps);
  expect(createDraft).toHaveBeenCalledTimes(1);
  expect(model).not.toHaveBeenCalled();
  expect((await getSnapshot(f.owner, secondId)).run).toMatchObject({
    status: 'failed',
    error_code: 'INTEGRATION_REAUTH_REQUIRED',
  });
});

it('does not let duplicate delivery fail another worker with a live lease', async () => {
  const f = await fixture();
  const deps = dependencies({
    complete: async () => {
      await executeRun(f.runId, deps);
      return result('Completed exactly once');
    },
  });
  await executeRun(f.runId, deps);
  expect((await getSnapshot(f.owner, f.runId)).run.status).toBe('completed');
});

it.each([
  { text: 'Complete reply', truncated: false, status: 'completed' },
  { text: 'Partial reply', truncated: true, status: 'failed' },
  { text: '', truncated: false, status: 'failed' },
])('commits model usage and the terminal event together ($text)', async ({ text, truncated, status }) => {
  const f = await fixture();
  const complete = vi.fn(async () => ({
    ...result(text),
    truncated,
    usage: { input_tokens: 4, output_tokens: 2, cost_usd: '0.001', cost_status: 'confirmed' as const },
  }));
  const deps = dependencies({ complete });
  await executeRun(f.runId, deps);
  await executeRun(f.runId, deps);
  const snap = await getSnapshot(f.owner, f.runId);
  expect(snap.run.status).toBe(status);
  expect(snap.assistant_message.content).toBe(text);
  expect(complete).toHaveBeenCalledTimes(1);
  const events = await workerQuery(async (tx) => (await tx.query(
    `select xmin::text as transaction_id, type, payload from run_events
     where run_id = $1 and type in ('usage.updated', 'run.completed', 'run.failed') order by seq`,
    [f.runId],
  )).rows);
  expect(events.map((event) => event.type)).toEqual(['usage.updated', `run.${status}`]);
  // A crash cannot leave a durable usage checkpoint eligible for another paid generation.
  expect(events[1]!.transaction_id).toBe(events[0]!.transaction_id);
  expect(events[1]!.payload.usage).toEqual(events[0]!.payload);
  expect(events[1]!.payload.usage.input_tokens).toBe(4);
});

it('does not resubmit a generation after a crash just before the terminal commit', async () => {
  const f = await fixture();
  const complete = vi.fn(scriptedModel([{ text: 'First answer' }, { text: 'Second answer' }]).complete);
  const deps = dependencies({ complete });
  const append = database.appendEvent;
  const writeEvent = vi.spyOn(database, 'appendEvent').mockImplementation(async (...args) => {
    if (args[2] === f.runId && args[3] === 'run.completed') throw new Error('Simulated finalization failure');
    return append(...args);
  });
  try {
    await expect(executeRun(f.runId, deps)).rejects.toThrow('Simulated finalization failure');
  } finally {
    writeEvent.mockRestore();
  }
  await workerQuery(async (tx) => {
    await tx.query("update runs set lease_until=now()-interval '1 second' where id=$1", [f.runId]);
  });
  await recoverExpiredRuns();
  await executeRun(f.runId, deps);
  const snap = await getSnapshot(f.owner, f.runId);
  expect(snap.run).toMatchObject({ status: 'failed', error_code: 'WORKER_INTERRUPTED' });
  expect(snap.assistant_message).toMatchObject({ content: 'First answer', status: 'partial' });
  expect(complete).toHaveBeenCalledTimes(1);
  const events = await eventsAfter(f.owner, f.runId, 0n);
  expect(events.filter((event) => ['run.completed', 'run.failed'].includes(event.type))).toHaveLength(1);
});

it('never regenerates an incomplete terminal checkpoint left by an older worker', async () => {
  const f = await fixture();
  await workerQuery(async (tx) => {
    const checkpoint = {
      uncertainModel: false,
      thread: [{ role: 'user', content: 'Test' }, { role: 'assistant', content: 'Existing answer' }],
      pendingCalls: [],
    };
    await tx.query('update runs set checkpoint = $2, model_calls = 1 where id = $1', [f.runId, checkpoint]);
    await tx.query("update messages set content='Existing answer' where run_id=$1 and role='assistant'", [f.runId]);
  });
  const complete = vi.fn(async () => result('New answer'));
  await executeRun(f.runId, dependencies({ complete }));
  expect(complete).not.toHaveBeenCalled();
  const snap = await getSnapshot(f.owner, f.runId);
  expect(snap.run.error_code).toBe('WORKER_INTERRUPTED');
  expect(snap.assistant_message.content).toBe('Existing answer');
});

it.each(['preview', 'authorization', 'submitted'])('settles Stop during write %s without waiting for lease expiry', async (step) => {
  const f = await fixture(['gmail']);
  const sendMail = vi.fn(async () => {
    await cancelRun(f.owner, f.runId);
    throw new Error('Synthetic loss of acknowledgment');
  });
  const deps = dependencies(scriptedModel([{ calls: [{
    name: 'send_mail',
    arguments: { to: [{ address: 'synthetic@example.test' }], subject: 'Test', body_text: 'Test' },
  }] }]), { sendMail });
  deps.prepareWrite = async (_owner, _runId, _name, args) => {
    if (step === 'preview') await cancelRun(f.owner, f.runId);
    return { args };
  };
  await executeRun(f.runId, deps);
  if (step !== 'preview') {
    const approval = (await getSnapshot(f.owner, f.runId)).approvals[0]!;
    await decideApproval(f.owner, approval.id, 'approve', approval.args_hash);
    deps.authorizeTool = async () => {
      if (step === 'authorization') await cancelRun(f.owner, f.runId);
      return null;
    };
    await executeRun(f.runId, deps);
  }
  const snap = await getSnapshot(f.owner, f.runId);
  if (step === 'submitted') {
    expect(snap.run).toMatchObject({ status: 'failed', error_code: 'TOOL_OUTCOME_UNKNOWN' });
    expect(snap.tool_calls[0]?.status).toBe('unknown');
    await executeRun(f.runId, deps);
    expect(sendMail).toHaveBeenCalledTimes(1);
    return;
  }
  expect(snap.run.status).toBe('cancelled');
  expect(snap.approvals.every((a) => a.status === 'cancelled')).toBe(true);
  expect(sendMail).not.toHaveBeenCalled();
  const events = await eventsAfter(f.owner, f.runId, 0n);
  expect(events.filter((event) => event.type === 'run.cancelled')).toHaveLength(1);
});

it('keeps cancellation terminal even if a model returns after Stop', async () => {
  const f = await fixture();
  await executeRun(
    f.runId,
    dependencies({
      complete: async (req) => {
        await req.onDelta('Partial');
        await cancelRun(f.owner, f.runId);
        return result('Partial');
      },
    }),
  );
  const snap = await getSnapshot(f.owner, f.runId);
  expect(snap.run.status).toBe('cancelled');
  expect(snap.assistant_message.content).toBe('Partial');
});

it('persists a quiet delta, flushes at 2 KiB in UTF-8 and replays only the remaining events', async () => {
  const f = await fixture();
  const block = 'я'.repeat(1024);
  let cursor = 0n;
  await executeRun(f.runId, dependencies({
    async complete(request) {
      await request.onDelta('Hello');
      await vi.waitFor(async () => {
        const snapshot = await getSnapshot(f.owner, f.runId);
        expect(snapshot.run.status).toBe('running');
        expect(snapshot.assistant_message.content).toBe('Hello');
        cursor = BigInt(snapshot.run.last_event_seq);
      }, { timeout: 2000, interval: 20 });
      await request.onDelta(block);
      expect((await getSnapshot(f.owner, f.runId)).assistant_message.content).toBe('Hello' + block);
      await request.onDelta('!');
      return result('Hello' + block + '!');
    },
  }));
  const final = await getSnapshot(f.owner, f.runId);
  expect(final.run.status).toBe('completed');
  expect(final.assistant_message.content).toBe('Hello' + block + '!');
  const remaining = await eventsAfter(f.owner, f.runId, cursor);
  expect(remaining.map((e) => e.type)).toEqual(['message.delta', 'message.delta', 'run.completed']);
  expect(remaining.slice(0, 2).map((e) => e.payload.delta)).toEqual([block, '!']);
});

it('waits for a slow timed write before committing the terminal result', async () => {
  const f = await fixture();
  const append = database.appendEvent;
  let markWriting!: () => void;
  let release!: () => void;
  const writing = new Promise<void>((resolve) => { markWriting = resolve; });
  const released = new Promise<void>((resolve) => { release = resolve; });
  const delayed = vi.spyOn(database, 'appendEvent').mockImplementation(async (...args) => {
    if (args[2] === f.runId && args[3] === 'message.delta') {
      markWriting();
      await released;
    }
    return append(...args);
  });
  let lateDelta: Parameters<ModelAdapter['complete']>[0]['onDelta'] | undefined;
  try {
    const execution = executeRun(f.runId, dependencies({
      async complete(request) {
        lateDelta = request.onDelta;
        await request.onDelta('First');
        await writing;
        return result('First');
      },
    }));
    try {
      await writing;
      const partial = await getSnapshot(f.owner, f.runId);
      expect(partial.run.status).toBe('running');
      expect(partial.assistant_message.content).toBe('');
    } finally {
      release();
      await execution;
    }
    await lateDelta?.('late');
    const completed = await getSnapshot(f.owner, f.runId);
    expect(completed.assistant_message.content).toBe('First');
    const events = await eventsAfter(f.owner, f.runId, 0n);
    expect(events.slice(-2).map((e) => e.type)).toEqual(['message.delta', 'run.completed']);
  } finally {
    delayed.mockRestore();
  }
});

it('aborts a quiet provider and rolls back a failed timer write before reporting failure', async () => {
  const f = await fixture();
  const append = database.appendEvent;
  const broken = vi.spyOn(database, 'appendEvent').mockImplementation(async (...args) => {
    if (args[2] === f.runId && args[3] === 'message.delta') throw new Error('Delta write failed');
    return append(...args);
  });
  let aborted = false;
  try {
    await executeRun(f.runId, dependencies({
      async complete(request) {
        await request.onDelta('Rolled back');
        await vi.waitFor(() => expect(request.signal.aborted).toBe(true), { timeout: 2000 });
        aborted = true;
        throw new Error('Provider stopped');
      },
    }));
  } finally {
    broken.mockRestore();
  }
  expect(aborted).toBe(true);
  const final = await getSnapshot(f.owner, f.runId);
  expect(final.run).toMatchObject({ status: 'failed', error_code: 'WORKER_INTERRUPTED' });
  expect(final.assistant_message.content).toBe('');
  expect((await eventsAfter(f.owner, f.runId, 0n)).map((e) => e.type))
    .toEqual(['run.started', 'run.failed']);
});

it('aborts a live model connection when cancellation is requested', async () => {
  const f = await fixture();
  await executeRun(
    f.runId,
    dependencies({
      complete: async (req) => {
        await req.onDelta('Partial before Stop');
        await cancelRun(f.owner, f.runId);
        await new Promise<void>((resolve) =>
          req.signal.addEventListener('abort', () => resolve(), { once: true }),
        );
        throw new Error('aborted');
      },
    }),
  );
  const cancelled = await getSnapshot(f.owner, f.runId);
  expect(cancelled.run.status).toBe('cancelled');
  expect(cancelled.assistant_message.content).toBe('Partial before Stop');
  expect((await eventsAfter(f.owner, f.runId, 0n)).slice(-2).map((e) => e.type))
    .toEqual(['message.delta', 'run.cancelled']);
});
it('does not start another tool from the same batch after Stop', async () => {
  const f = await fixture(['web']);
  let reads = 0;
  await executeRun(
    f.runId,
    dependencies(
      {
        complete: async () =>
          result('', [
            { id: 'one', name: 'search_web', arguments: '{"query":"first"}' },
            { id: 'two', name: 'search_web', arguments: '{"query":"second"}' },
          ]),
      },
      {
        searchWeb: async () => {
          reads++;
          await cancelRun(f.owner, f.runId);
          return { ok: true, data: [] };
        },
      },
    ),
  );
  expect(reads).toBe(1);
  expect((await getSnapshot(f.owner, f.runId)).run.status).toBe('cancelled');
});
it('renews leases with fencing and never revives an expired owner', async () => {
  const f = await fixture();
  const token = randomUUID();
  await claimLease(f.runId, token);
  expect(await renewLease(f.runId, randomUUID())).toBe(false);
  expect(await renewLease(f.runId, token)).toBe(true);
  await workerQuery(async (tx) => {
    await tx.query("update runs set lease_until = now() - interval '1 second' where id = $1", [
      f.runId,
    ]);
  });
  expect(await renewLease(f.runId, token)).toBe(false);
  expect(await recoverExpiredRuns()).toBeGreaterThanOrEqual(1);
  await executeRun(f.runId, dependencies(scriptedModel([{ text: 'Recovered safely' }])));
  expect((await getSnapshot(f.owner, f.runId)).run.status).toBe('completed');
});
it('actually heartbeats while waiting for a provider response', async () => {
  const f = await fixture();
  try {
    vi.useFakeTimers();
    await executeRun(
      f.runId,
      dependencies({
        complete: async () => {
          await workerQuery(async (tx) => {
            await tx.query(
              "update runs set lease_until = now() + interval '20 seconds' where id = $1",
              [f.runId],
            );
          });
          vi.setSystemTime(Date.now() + 16_000);
          await vi.advanceTimersByTimeAsync(250);
          // Await the real DB poll started by the virtual timer without a fixed sleep.
          await vi.waitFor(async () => {
            const row = await workerQuery(
              async (tx) =>
                (
                  await tx.query(
                    "select lease_until > now() + interval '45 seconds' as renewed from runs where id=$1",
                    [f.runId],
                  )
                ).rows[0],
            );
            expect(row?.renewed).toBe(true);
          });
          return result('Heartbeat maintained');
        },
      }),
    );
  } finally {
    vi.useRealTimers();
  }
  expect((await getSnapshot(f.owner, f.runId)).run.status).toBe('completed');
});
it('supplies rejected tool results and drains calls following an approval', async () => {
  const f = await fixture(['gmail', 'web']);
  await executeRun(
    f.runId,
    dependencies(
      scriptedModel([
        {
          calls: [
            {
              name: 'send_mail',
              arguments: {
                to: [{ address: 'synthetic@example.com' }],
                subject: 'Synthetic',
                body_text: 'Synthetic',
              },
            },
            { name: 'search_web', arguments: { query: 'Following read' } },
          ],
        },
      ]),
    ),
  );
  const pending = await getSnapshot(f.owner, f.runId);
  await decideApproval(
    f.owner,
    String(pending.approvals[0]?.id),
    'reject',
    String(pending.approvals[0]?.args_hash),
  );
  let searches = 0;
  await executeRun(
    f.runId,
    dependencies(
      {
        complete: async (req) => {
          const thread = req.messages as {
            role: string;
            tool_calls?: { id: string }[];
            tool_call_id?: string;
            content?: string;
          }[];
          const calls = thread.flatMap(
            (message) => message.tool_calls?.map((call) => call.id) ?? [],
          );
          const responses = thread.filter((message) => message.role === 'tool');
          expect(calls).toHaveLength(2);
          expect(responses.map((message) => message.tool_call_id)).toEqual(calls);
          expect(responses[0]?.content).toContain('REJECTED');
          return result('Action rejected, read completed');
        },
      },
      {
        searchWeb: async () => {
          searches++;
          return { ok: true, data: [] };
        },
      },
    ),
  );
  expect(searches).toBe(1);
  expect((await getSnapshot(f.owner, f.runId)).run.status).toBe('completed');
});
it('purges a deleted conversation but preserves other chats and retries storage failures', async () => {
  const f = await fixture();
  const other = await createConversation(f.owner, { modelId: 'synthetic/model', enabledTools: [] });
  const fileId = randomUUID();
  await workerQuery(async (tx) => {
    await tx.query(
      `insert into files(id, owner_id, conversation_id, object_key, original_name, byte_size, status,created_at)
     values($1,$2,$3,$4,'synthetic.txt',1,'ready',now()-interval '3 hours')`,
      [fileId, f.owner, f.chat.id, `${f.owner}/synthetic`],
    );
  });
  await expect(deleteConversation(ownerB, f.chat.id, 1)).rejects.toMatchObject({ status: 404 });
  await deleteConversation(f.owner, f.chat.id, (await getConversation(f.owner, f.chat.id)).version);
  await expect(getSnapshot(f.owner, f.runId)).rejects.toMatchObject({ status: 404 });
  await expect(
    purgeConversation(f.owner, f.chat.id, async () => {
      throw new Error('Storage unavailable');
    }),
  ).rejects.toThrow('Storage unavailable');
  expect(
    (await getPool().query('select id from conversations where id=$1', [f.chat.id])).rowCount,
  ).toBe(1);
  const removed: string[] = [];
  await purgeConversation(f.owner, f.chat.id, async (keys) => {
    removed.push(...keys);
  });
  expect(removed).toEqual([`${f.owner}/synthetic`]);
  expect(
    (await getPool().query('select id from conversations where id=$1', [f.chat.id])).rowCount,
  ).toBe(0);
  expect(
    (await getPool().query('select id from conversations where id=$1', [other.id])).rowCount,
  ).toBe(1);
  await purgeConversation(f.owner, f.chat.id, async () => {
    throw new Error('Already deleted');
  });
});

it('does not let a stale worker overwrite recovered uncertain-model failure', async () => {
  const f = await fixture();
  let extraModelCalls = 0;
  await executeRun(
    f.runId,
    dependencies({
      complete: async () => {
        await workerQuery(async (tx) => {
          await tx.query("update runs set lease_until=now()-interval '1 second' where id=$1", [
            f.runId,
          ]);
        });
        await recoverExpiredRuns();
        await executeRun(
          f.runId,
          dependencies({
            complete: async () => {
              extraModelCalls++;
              return result('Must not execute');
            },
          }),
        );
        return result('Stale result');
      },
    }),
  );
  const snap = await getSnapshot(f.owner, f.runId);
  expect(snap.run.status).toBe('failed');
  expect(snap.run.error_code).toBe('WORKER_INTERRUPTED');
  expect(extraModelCalls).toBe(0);
});

it('does not fail or repeat a write when a duplicate handler arrives during its execution', async () => {
  const f = await fixture(['gmail']);
  await executeRun(
    f.runId,
    dependencies(
      scriptedModel([
        {
          calls: [
            {
              name: 'send_mail',
              arguments: {
                to: [{ address: 'synthetic@example.com' }],
                subject: 'Synthetic',
                body_text: 'Synthetic',
              },
            },
          ],
        },
      ]),
    ),
  );
  const pending = await getSnapshot(f.owner, f.runId);
  await decideApproval(
    f.owner,
    String(pending.approvals[0]?.id),
    'approve',
    String(pending.approvals[0]?.args_hash),
  );
  let sends = 0;
  const deps = dependencies(scriptedModel([{ text: 'Confirmed sent' }]), {
    sendMail: async () => {
      sends++;
      await executeRun(f.runId, deps);
      return { ok: true, reference: 'synthetic-message' };
    },
  });
  await executeRun(f.runId, deps);
  expect(sends).toBe(1);
  expect((await getSnapshot(f.owner, f.runId)).run.status).toBe('completed');
});

it('resumes a read interrupted after insertion without duplicating its tool-call row', async () => {
  const f = await fixture(['web']);
  const model = scriptedModel([
    { calls: [{ name: 'search_web', arguments: { query: 'Synthetic read' } }] },
    { text: 'Recovered read' },
  ]);
  let reads = 0;
  const deps = dependencies(model, {
    searchWeb: async () => {
      reads++;
      if (reads === 1) {
        await workerQuery(async (tx) => {
          await tx.query("update runs set lease_until=now()-interval '1 second' where id=$1", [
            f.runId,
          ]);
        });
        await recoverExpiredRuns();
      }
      return { ok: true, data: [] };
    },
  });
  await executeRun(f.runId, deps);
  await executeRun(f.runId, deps);
  const snap = await getSnapshot(f.owner, f.runId);
  expect(reads).toBe(2);
  expect(snap.tool_calls).toHaveLength(1);
  expect(snap.run.status).toBe('completed');
});

it('freezes reply style at submission and takes a fresh snapshot on retry and edit', async () => {
  const owner = randomUUID();
  await ensureProfile(owner, { displayName: 'Style', avatarUrl: null, timezone: 'UTC' });
  const key = 'synthetic-style';
  const sealed = seal(loadKeyring(process.env.ENCRYPTION_KEYS), key, credentialAad(owner, 'openrouter', 1));
  await saveOpenRouter(owner, 0, { ...sealed, lastFour: lastFour(key) });
  const chat = await createConversation(owner, { modelId: 'openai/gpt-test', enabledTools: [] });
  const meta = { contextLength: 100_000 };
  const sent = await createMessageRun(owner, chat.id, randomUUID(), {
    ...meta, clientMessageId: randomUUID(), text: 'Explain in detail', fileIds: [],
  });
  const change = async (shortReplies: boolean) => {
    const current = await getConversation(owner, chat.id);
    await updateConversation(owner, chat.id, current.version, { shortReplies });
  };
  const prompts: string[] = [];
  async function run(id: string) {
    await executeRun(id, {
      now: () => new Date(), ports: {}, loadKey: async () => ({ version: 1, apiKey: key }),
      model: {
        async complete(request) {
          prompts.push(String((request.messages[0] as { content: string }).content));
          return scriptedModel([{ text: 'Done.' }]).complete(request);
        },
      },
    });
    expect((await getSnapshot(owner, id)).run.status).toBe('completed');
  }
  const user = sent.body.run.user_message_id;
  await change(false);
  await run(sent.body.run.id);
  const retry = await retryMessage(owner, user, randomUUID(), 'retry-style', meta);
  await run((retry.body as { run: { id: string } }).run.id);
  await change(true);
  const edit = await editMessage(owner, user, 'Revised', randomUUID(), 'edit-style', meta);
  await run((edit.body as { run: { id: string } }).run.id);
  expect(prompts.map((prompt) => prompt.includes('If one word is enough'))).toEqual([true, false, true]);
  expect(prompts[0]).toContain('explicitly asks for more detail');
  for (const prompt of prompts) expect(prompt).toContain('Block schemas:');
});

it('offers a working explainer for an ordinary question with short replies and a 32k context', async () => {
  const owner = randomUUID();
  await ensureProfile(owner, { displayName: 'UI', avatarUrl: null, timezone: 'UTC' });
  const key = 'synthetic-explainer-key';
  const sealed = seal(loadKeyring(process.env.ENCRYPTION_KEYS), key, credentialAad(owner, 'openrouter', 1));
  await saveOpenRouter(owner, 0, { ...sealed, lastFour: lastFour(key) });
  const conversation = await createConversation(owner, { modelId: 'openai/gpt-test', enabledTools: [] });
  const created = await createMessageRun(owner, conversation.id, randomUUID(), {
    clientMessageId: randomUUID(), text: 'How does caching work?', fileIds: [],
    contextLength: 32000, supportsResponseSchema: true,
  });
  const runId = created.body.run.id;
  await executeRun(runId, {
    now: () => new Date(), ports: {}, loadKey: async () => ({ version: 1, apiKey: key }),
    model: {
      supportsResponseSchema: true,
      async complete(request) {
        expect(request.modelCalls).toBe(1);
        expect(request.responseSchema?.required).toEqual(['presentation', 'segments']);
        const prompt = String((request.messages[0] as { content: string }).content);
        expect(prompt).toContain('at most 60 words');
        expect(prompt).toContain('Default to one useful');
        expect(prompt).toContain('"panels"');
        expect(prompt).not.toContain('Block schemas:');
        const block = { type: 'interactive', props: {
          title: 'Cache', summary: 'Reuse a saved response.',
          panels: [{ label: 'Miss', text: 'Ask the server.' }, { label: 'Hit', text: 'Read locally.' }],
        } };
        return scriptedModel([{ text: JSON.stringify({
          presentation: { kind: 'interactive', frame: `<ui>${JSON.stringify(block)}</ui>` }, segments: [],
        }) }]).complete(request);
      },
    },
  });
  const result = await getSnapshot(owner, runId);
  expect(result.run.status).toBe('completed');
  expect(result.assistant_message.ui?.blocks[0]).toMatchObject({ type: 'interactive', props: { state: [] } });
  expect(result.assistant_message.content).toContain('Read locally');
  expect(result.assistant_message.content).not.toContain('<ui>');
});
