import { randomBytes, randomUUID } from 'node:crypto';
import {
  answerAgentQuestion,
  closePool,
  createConversation,
  createDocumentDraft,
  listDocumentDrafts,
  createMessageRun,
  credentialAad,
  ensureProfile,
  eventsAfter,
  getConversation,
  getSnapshot,
  lastFour,
  loadKeyring,
  migrate,
  recoverExpiredRuns,
  saveOpenRouter,
  seal,
  workerQuery,
} from '@ai-chat/database';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { executeRun } from './execute.ts';
import { scriptedModel } from './scripted.ts';

const owner = randomUUID();
const key = 'sk-or-test-key-questions';
const questionArgs = {
  questions: [
    {
      id: 'format',
      text: 'Which format should the report use?',
      options: [{ label: 'Short' }, { label: 'Detailed', description: 'With tables' }],
      allow_custom: true,
    },
  ],
};

beforeAll(async () => {
  process.env.DATABASE_URL =
    process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:54329/ai_chat';
  process.env.ENCRYPTION_KEYS = `v1:${randomBytes(32).toString('base64url')}`;
  await migrate();
  await setupProfile(owner);
});

async function setupProfile(owner: string) {
  await ensureProfile(owner, { displayName: 'Questions', avatarUrl: null, timezone: 'UTC' });
  const ring = loadKeyring(process.env.ENCRYPTION_KEYS);
  await saveOpenRouter(owner, 0, {
    ...seal(ring, key, credentialAad(owner, 'openrouter', 1)),
    lastFour: lastFour(key),
  });
}

afterAll(async () => {
  await closePool();
});

function deps(model: ReturnType<typeof scriptedModel>) {
  return {
    now: () => new Date(),
    model,
    ports: {},
    loadKey: async () => ({ version: 1, apiKey: key }),
  };
}

async function startTurn(text: string) {
  const conversation = await createConversation(owner, { modelId: 'openai/gpt-test', enabledTools: [] });
  const created = await createMessageRun(owner, conversation.id, randomUUID(), {
    clientMessageId: randomUUID(),
    text,
    fileIds: [],
  });
  const runId = created.body.run.id;
  await executeRun(
    runId,
    deps(
      scriptedModel([
        { calls: [{ name: 'ask_user', arguments: questionArgs }] },
        { text: 'Here is the report.' },
      ]),
    ),
  );
  return runId;
}

it('pauses for a question, resumes with the chosen option, and records the answer for the model', async () => {
  const runId = await startTurn('Write a report about our quarter');
  const waiting = await getSnapshot(owner, runId);
  expect(waiting.run.status).toBe('waiting_input');
  expect(waiting.questions).toHaveLength(1);
  const questionId = waiting.questions[0]!.id;

  const answered = await answerAgentQuestion(owner, questionId, {
    answers: [{ question_id: 'format', option_index: 1 }],
  });
  expect(answered.status).toBe('answered');
  const model = scriptedModel([{ text: 'Here is the detailed report.' }]);
  const complete = model.complete;
  model.complete = async (request) => {
    expect(request.tools.map((tool) => tool.name)).not.toContain('ask_user');
    expect(JSON.stringify(request.messages[0])).toContain('Use the selected answers now');
    expect(JSON.stringify(request.messages.at(-1))).toContain('Detailed');
    return complete(request);
  };
  await executeRun(runId, deps(model));

  const done = await getSnapshot(owner, runId);
  expect(done.run.status).toBe('completed');
  expect(done.questions).toHaveLength(0);
  const call = await workerQuery(async (tx) =>
    tx.query("select status, safe_result from tool_calls where run_id = $1 and name = 'ask_user'", [
      runId,
    ]),
  );
  expect(call.rows[0]?.status).toBe('succeeded');
  expect(call.rows[0]?.safe_result).toMatchObject({
    ok: true,
    data: { answers: [{ question: 'Which format should the report use?', selected: 'Detailed' }] },
  });
});

it('records a second question refusal before resuming the model, even across a restart', async () => {
  const owner = randomUUID();
  await setupProfile(owner);
  const chat = await createConversation(owner, { modelId: 'synthetic/model', enabledTools: [] });
  const created = await createMessageRun(owner, chat.id, randomUUID(), {
    clientMessageId: randomUUID(), fileIds: [], text: 'Write a report',
  });
  const runId = created.body.run.id;
  const question = { name: 'ask_user', arguments: questionArgs };
  await executeRun(runId, deps(scriptedModel([{ calls: [question, question] }])));
  const waiting = await getSnapshot(owner, runId);
  expect(waiting.questions).toHaveLength(1);
  await answerAgentQuestion(owner, waiting.questions[0]!.id, {
    answers: [{ question_id: 'format', option_index: 1 }],
  });
  // Fail just before the next request, after draining both calls.
  await expect(executeRun(runId, {
    ...deps(scriptedModel([])),
    loadKey: async () => { throw new Error('Simulated worker restart'); },
  })).rejects.toThrow('Simulated worker restart');
  await workerQuery(async (tx) => {
    await tx.query("update runs set lease_until=now()-interval '1 second' where id=$1", [runId]);
  });
  await recoverExpiredRuns();
  const continuation = scriptedModel([{ text: 'Detailed result' }]);
  const complete = continuation.complete;
  continuation.complete = async (request) => {
    const tools = (request.messages as { role: string; tool_call_id?: string; content: string }[])
      .filter((message) => message.role === 'tool');
    expect(tools.map((tool) => tool.tool_call_id)).toEqual(['call_1_0', 'call_1_1']);
    expect(tools[0]!.content).toContain('Detailed');
    expect(JSON.parse(tools[1]!.content)).toMatchObject({ ok: false, error: { code: 'VALIDATION_ERROR' } });
    return complete(request);
  };
  await executeRun(runId, deps(continuation));
  const done = await getSnapshot(owner, runId);
  expect(done.run.status).toBe('completed');
  expect(done.assistant_message.content).toBe('Detailed result');
  const events = await eventsAfter(owner, runId, 0n);
  expect(events.filter((event) => event.type === 'question.required')).toHaveLength(1);
});

it('lets the user skip a question and answers only once', async () => {
  const runId = await startTurn('Plan something vague');
  const questionId = (await getSnapshot(owner, runId)).questions[0]!.id;
  expect(await answerAgentQuestion(owner, questionId, { skip: true })).toEqual({ status: 'skipped' });
  await expect(
    answerAgentQuestion(owner, questionId, { answers: [{ question_id: 'format', option_index: 0 }] }),
  ).rejects.toMatchObject({ status: 409, code: 'QUESTION_ALREADY_ANSWERED' });
  const model = scriptedModel([{ text: 'Going ahead with a sensible default.\n<suggestions>["Which exam?", "What date?"]</suggestions>' }]);
  const complete = model.complete;
  let checked = false;
  model.complete = async (request) => {
    expect(request.tools.map((tool) => tool.name)).not.toContain('ask_user');
    expect(JSON.stringify(request.messages[0])).toContain('Never ask for the skipped details');
    expect(JSON.stringify(request.messages.at(-1))).toContain('skipped');
    checked = true;
    return complete(request);
  };
  await executeRun(runId, deps(model));
  expect(checked).toBe(true);
  expect((await getSnapshot(owner, runId)).assistant_message.suggestions).toBeUndefined();
  expect((await getSnapshot(owner, runId)).run.status).toBe('completed');
});

it('rejects an answer after the wait expired', async () => {
  const runId = await startTurn('Another vague brief');
  const questionId = (await getSnapshot(owner, runId)).questions[0]!.id;
  await workerQuery(async (tx) =>
    tx.query("update agent_questions set expires_at = now() - interval '1 minute' where id = $1", [
      questionId,
    ]),
  );
  await expect(
    answerAgentQuestion(owner, questionId, { skip: true }),
  ).rejects.toMatchObject({ status: 410, code: 'QUESTION_EXPIRED' });
});

it('turns a document request into a draft instead of creating the file directly', async () => {
  const conversation = await createConversation(owner, { modelId: 'openai/gpt-test', enabledTools: [] });
  const created = await createMessageRun(owner, conversation.id, randomUUID(), {
    clientMessageId: randomUUID(),
    text: 'Write an essay as a Word file',
    fileIds: [],
  });
  const runId = created.body.run.id as string;
  const drafted: string[] = [];
  let filed = false;
  await executeRun(runId, {
    now: () => new Date(),
    model: scriptedModel([
      {
        calls: [
          {
            name: 'create_document',
            arguments: {
              format: 'docx',
              title: 'Synthetic essay',
              content: { blocks: [{ type: 'paragraph', text: 'Synthetic text.' }] },
            },
          },
        ],
      },
      { text: 'The draft is ready for review.' },
    ]),
    ports: {
      draftDocument: async (input) => {
        drafted.push(input.title);
        return { ok: true, data: { draft_id: 'draft-1', title: input.title, format: input.format } };
      },
      createDocument: async () => {
        filed = true;
        return { ok: false, error: { code: 'UNEXPECTED', message: 'no file', retryable: false } };
      },
    },
    loadKey: async () => ({ version: 1, apiKey: key }),
  });
  expect(drafted).toEqual(['Synthetic essay']);
  expect(filed).toBe(false);
  expect((await getSnapshot(owner, runId)).run.status).toBe('completed');
});

it('pauses on a misplaced clarification frame and resumes without hiding the answer', async () => {
  const conversation = await createConversation(owner, { modelId: 'openai/gpt-test', enabledTools: [] });
  const created = await createMessageRun(owner, conversation.id, randomUUID(), {
    clientMessageId: randomUUID(), text: 'Prepare a report', fileIds: [],
    contextLength: 100000, supportsResponseSchema: true,
  });
  const runId = created.body.run.id;
  const frame = `<ui>${JSON.stringify({ type: 'ask_user', ...questionArgs })}</ui>`;
  const round = (segments: string[]) => ({
    ...scriptedModel([{ text: JSON.stringify({ presentation: { kind: 'text' }, segments }) }]),
    supportsResponseSchema: true,
  });
  await executeRun(runId, deps(round(['One question.\n', frame, '<suggestions>["Short","Detailed"]</suggestions>'])));
  const waiting = await getSnapshot(owner, runId);
  expect(waiting.run.status).toBe('waiting_input');
  expect(waiting.questions).toHaveLength(1);
  expect(waiting.assistant_message.content).toBe('One question.\n');
  await answerAgentQuestion(owner, waiting.questions[0]!.id, {
    answers: [{ question_id: 'format', custom_text: 'Two paragraphs' }],
  });
  await executeRun(runId, deps(round([frame, 'Here is the report.'])));
  const done = await getSnapshot(owner, runId);
  expect(done.run.status).toBe('completed');
  expect(done.assistant_message.content).toContain('Here is the report.');
  expect(done.questions).toHaveLength(0);
});

it('prefers a real tool call over a duplicate question frame', async () => {
  const conversation = await createConversation(owner, { modelId: 'openai/gpt-test', enabledTools: [] });
  const created = await createMessageRun(owner, conversation.id, randomUUID(), {
    clientMessageId: randomUUID(), text: 'Write a report', fileIds: [],
  });
  const runId = created.body.run.id;
  const nativeArgs = { questions: [{ ...questionArgs.questions[0], id: 'native' }] };
  await executeRun(runId, deps(scriptedModel([{
    text: `<ui>${JSON.stringify({ type: 'ask_user', ...questionArgs })}</ui>`,
    calls: [{ name: 'ask_user', arguments: nativeArgs }],
  }])));
  const waiting = await getSnapshot(owner, runId);
  expect(waiting.questions).toHaveLength(1);
  expect(waiting.questions[0]!.questions).toMatchObject(nativeArgs.questions);
});

it('waits for a structured clarification and resumes with the chosen answer', async () => {
  const conversation = await createConversation(owner, { modelId: 'openai/gpt-test', enabledTools: [] });
  const created = await createMessageRun(owner, conversation.id, randomUUID(), {
    clientMessageId: randomUUID(), text: 'Write a report', fileIds: [],
    contextLength: 100000, supportsResponseSchema: true,
  });
  const runId = created.body.run.id;
  const text = JSON.stringify({
    presentation: { kind: 'clarification', questions: [{ text: 'Format?', options: ['Short', 'Detailed'] }] },
    segments: [],
  });
  await executeRun(runId, deps({ ...scriptedModel([{ text }]), supportsResponseSchema: true }));
  const waiting = await getSnapshot(owner, runId);
  expect(waiting.run.status).toBe('waiting_input');
  expect(waiting.questions[0]!.questions).toMatchObject([{ id: 'q1', allow_custom: true }]);
  await answerAgentQuestion(owner, waiting.questions[0]!.id, {
    answers: [{ question_id: 'q1', option_index: 0 }],
  });
  await executeRun(runId, deps(scriptedModel([{ text: 'Short report.' }])));
  const done = await getSnapshot(owner, runId);
  expect(done.run.status).toBe('completed');
  expect(done.assistant_message.content).toBe('Short report.');
});

it('starts parallel conversations while an owner foreign key holds KEY SHARE', async () => {
  const owner = randomUUID();
  await setupProfile(owner);
  const conversations = await Promise.all([0, 1].map(() =>
    createConversation(owner, { modelId: 'openai/gpt-test', enabledTools: [] }),
  ));
  const runs = await workerQuery(async (tx) => {
    await tx.query('select id from profiles where id = $1 for key share', [owner]);
    return Promise.all(conversations.map(({ id }) =>
      createMessageRun(owner, id, randomUUID(), {
        clientMessageId: randomUUID(), text: 'Concurrent question', fileIds: [],
      }),
    ));
  });
  expect(new Set(runs.map((run) => run.body.run.id)).size).toBe(2);
});

it('accepts a city as free text when the model offers only a placeholder', async () => {
  const owner = randomUUID();
  await setupProfile(owner);
  const chat = await createConversation(owner, { modelId: 'openai/gpt-test', enabledTools: [] });
  const created = await createMessageRun(owner, chat.id, randomUUID(), {
    clientMessageId: randomUUID(), text: 'Plan my trip', fileIds: [],
    contextLength: 100000, supportsResponseSchema: true,
  });
  const id = created.body.run.id;
  const text = JSON.stringify({
    presentation: { kind: 'clarification', questions: [{ text: 'City?', options: ['I will type it'] }] },
    segments: [],
  });
  await executeRun(id, deps({ ...scriptedModel([{ text }]), supportsResponseSchema: true }));
  const pending = (await getSnapshot(owner, id)).questions[0]!;
  expect(pending.questions).toMatchObject([{ options: [], allow_custom: true }]);
  await expect(answerAgentQuestion(owner, pending.id, {
    answers: [{ question_id: 'q1', option_index: 0 }],
  })).rejects.toMatchObject({ status: 422 });
  await answerAgentQuestion(owner, pending.id, {
    answers: [{ question_id: 'q1', custom_text: 'Lisbon' }],
  });
  await executeRun(id, deps(scriptedModel([{ text: 'Lisbon itinerary' }])));
  expect((await getSnapshot(owner, id)).run.status).toBe('completed');
});

it.each(['empty', 'length', 'partial-map'])('does not silently complete or retry %s output', async (mode) => {
  const owner = randomUUID();
  await setupProfile(owner);
  const chat = await createConversation(owner, { modelId: 'openai/gpt-test', enabledTools: [] });
  const created = await createMessageRun(owner, chat.id, randomUUID(), {
    clientMessageId: randomUUID(), text: 'Show Portugal', fileIds: [],
    contextLength: 100000, supportsResponseSchema: true,
  });
  const id = created.body.run.id;
  const frame = '<ui>{"type":"map","props":{"title":"Portugal","regions":[{"label":"Portugal","code":"PT"}],"markers":[]}}</ui>';
  const text = mode === 'empty' ? '{"presentation":{"kind":"text"},"segments":[]}'
    : mode === 'length' ? '{"presentation":{"kind":"map","frame":"<ui>'
    : '{"presentation":' + JSON.stringify({ kind: 'map', frame }) + ',"segments":["Start.","unfinished';
  let count = 0;
  const model = scriptedModel([{ text }]);
  const complete = model.complete;
  model.supportsResponseSchema = true;
  model.complete = async (request) => {
    count++;
    expect(request.maxTokens).toBe(8192);
    const result = await complete(request);
    result.truncated = mode !== 'empty';
    result.usage.output_tokens = 123;
    return result;
  };
  await executeRun(id, deps(model));
  const snapshot = await getSnapshot(owner, id);
  expect(count).toBe(1);
  expect(snapshot.run).toMatchObject({ status: 'failed', error_code: 'PROVIDER_ERROR' });
  expect(snapshot.questions).toHaveLength(0);
  expect(snapshot.assistant_message.content).not.toContain('unavailable');
  if (mode === 'partial-map') {
    expect(snapshot.assistant_message.ui?.blocks.map((b) => b.type)).toEqual(['map', 'markdown']);
    expect(snapshot.assistant_message.content).toContain('Start.');
    expect(snapshot.assistant_message.content).not.toContain('unfinished');
  }
});

it('routes a short format reply to a persisted editable draft before export', async () => {
  const owner = randomUUID();
  await setupProfile(owner);
  const chat = await createConversation(owner, { modelId: 'openai/gpt-test', enabledTools: [] });
  const start = async (text: string) => (await createMessageRun(owner, chat.id, randomUUID(), {
    clientMessageId: randomUUID(), text, fileIds: [], contextLength: 100000, supportsResponseSchema: true,
  })).body.run.id;
  await executeRun(await start('история древнего мира'), deps(scriptedModel([{ text: 'Месопотамия и Египет.' }])));
  await executeRun(await start('создай файл'), deps(scriptedModel([{ text: 'Какой формат нужен: Word или PDF?' }])));
  const run = await start('Word, краткий обзор');
  // Simulate an earlier streamed presentation already present during recovery.
  const stale = { version: 1, blocks: [{ id: 'markdown-0', type: 'markdown', props: { text: 'Old' } }] };
  await workerQuery(tx => tx.query(
    "update messages set content = 'Old', ui = $2::jsonb where id = (select assistant_message_id from runs where id = $1)",
    [run, JSON.stringify(stale)],
  ));
  expect((await getSnapshot(owner, run)).assistant_message.ui).toEqual(stale);
  const model = scriptedModel([{
    text: 'Создаю файл',
    calls: [{ name: 'draft_document', arguments: {
      format: 'docx', title: 'История древнего мира',
      content: { blocks: [{ type: 'paragraph', text: 'Месопотамия и Египет.' }] },
    } }],
  }]);
  model.supportsResponseSchema = true;
  const complete = model.complete;
  let calls = 0;
  model.complete = async (request) => {
    calls++;
    expect(request.requiredTool).toBe('draft_document');
    expect(request.tools.map((tool) => tool.name)).toEqual(['draft_document']);
    expect(request.responseSchema).toBeUndefined();
    expect(JSON.stringify(request.messages)).toContain('история древнего мира');
    return complete(request);
  };
  await executeRun(run, {
    ...deps(model),
    ports: {
      draftDocument: async ({ ownerId, ...input }) => {
        const draft = await createDocumentDraft(ownerId, input);
        return { ok: true, data: { draft_id: draft.id, format: draft.format, title: draft.title } };
      },
    },
  });
  const done = await getSnapshot(owner, run);
  expect(done.run.status).toBe('completed');
  expect(calls).toBe(1);
  expect(done.assistant_message.content).toContain('Черновик готов');
  expect(done.assistant_message.content).not.toContain('Создаю файл');
  expect(done.assistant_message.ui).toBeUndefined();
  const events = await eventsAfter(owner, run, 0n);
  expect(events.find(e => e.type === 'run.completed')?.payload).toMatchObject({
    final_content: done.assistant_message.content, ui: null,
  });
  expect(await listDocumentDrafts(owner, chat.id)).toMatchObject([{
    status: 'draft', file_id: null, assistant_message_id: done.assistant_message.id,
    title: 'История древнего мира', format: 'docx',
  }]);
});

it('requires a draft after a format card and rejects a provider promise without a tool call', async () => {
  const owner = randomUUID();
  await setupProfile(owner);
  const chat = await createConversation(owner, { modelId: 'openai/gpt-test', enabledTools: [] });
  const created = await createMessageRun(owner, chat.id, randomUUID(), {
    clientMessageId: randomUUID(), text: 'Создай файл об истории древнего мира', fileIds: [],
  });
  const id = created.body.run.id;
  const question = { id: 'format', text: 'Формат?', options: [{ label: 'Word' }, { label: 'PDF' }] };
  await executeRun(id, deps(scriptedModel([{ calls: [
    { name: 'ask_user', arguments: { questions: [question] } },
  ] }])));
  const waiting = await getSnapshot(owner, id);
  await answerAgentQuestion(owner, waiting.questions[0]!.id, {
    answers: [{ question_id: 'format', option_index: 0 }],
  });
  const model = scriptedModel([{ text: 'Создаю Word-файл.' }]);
  const complete = model.complete;
  let required: string | undefined;
  model.complete = async (request) => {
    required = request.requiredTool;
    return complete(request);
  };
  await executeRun(id, {
    ...deps(model),
    ports: { draftDocument: async () => ({ ok: false }) },
  });
  const done = await getSnapshot(owner, id);
  expect(required).toBe('draft_document');
  expect(done.run.status).toBe('failed');
  expect(done.assistant_message.content).not.toContain('Создаю');
  expect(await listDocumentDrafts(owner, chat.id)).toHaveLength(0);
});

it('names the first exchange when a standalone document draft completes the run', async () => {
  const chat = await createConversation(owner, { modelId: 'synthetic/model', enabledTools: [] });
  const created = await createMessageRun(owner, chat.id, randomUUID(), {
    clientMessageId: randomUUID(), fileIds: [], text: 'Create a PDF report',
  });
  const model = scriptedModel([
    { calls: [{ name: 'draft_document', arguments: {
      format: 'pdf', title: 'Cycling',
      content: { blocks: [{ type: 'paragraph', text: 'Route along the river' }] },
    } }] },
    { text: 'Cycling in Lisbon' },
  ]);
  await executeRun(created.body.run.id, {
    ...deps(model),
    titleModel: 'synthetic/title',
    ports: { draftDocument: async () => ({ ok: true, data: { draft_id: 'synthetic' } }) },
  });
  expect((await getSnapshot(owner, created.body.run.id)).assistant_message.content).toContain('Draft ready');
  expect((await getConversation(owner, chat.id)).title).toBe('Cycling in Lisbon');
});

it('keeps research tools, a streamed map and the chat summary across a draft call', async () => {
  const chat = await createConversation(owner, { modelId: 'synthetic/model', enabledTools: ['web'] });
  const created = await createMessageRun(owner, chat.id, randomUUID(), {
    clientMessageId: randomUUID(), fileIds: [],
    text: 'Create a PDF using the latest web results and show a map and summary in chat',
  });
  const id = created.body.run.id;
  const model = scriptedModel([
    { calls: [{ name: 'search_web', arguments: { query: 'Portugal' } }] },
    {
      text: '<ui>{"type":"map","props":{"title":"Portugal","regions":[{"label":"Portugal","code":"PT"}],"markers":[]}}</ui>',
      calls: [{ name: 'draft_document', arguments: {
        format: 'pdf', title: 'Portugal',
        content: { blocks: [{ type: 'paragraph', text: 'Synthetic evidence' }] },
      } }],
    },
    { text: 'Summary in chat.' },
  ]);
  const complete = model.complete;
  const calls: string[] = [];
  model.complete = async (request) => {
    expect(request.requiredTool).toBeUndefined();
    expect(request.tools.map(t => t.name)).toEqual(expect.arrayContaining(['search_web', 'draft_document']));
    if (request.modelCalls === 2) expect(JSON.stringify(request.messages)).toContain('Synthetic evidence');
    return complete(request);
  };
  await executeRun(id, {
    ...deps(model),
    ports: {
      searchWeb: async () => {
        calls.push('web');
        return { ok: true, data: 'Synthetic evidence' };
      },
      draftDocument: async () => {
        calls.push('draft');
        return { ok: true, data: { draft_id: 'synthetic' } };
      },
    },
  });
  const snapshot = await getSnapshot(owner, id);
  expect(calls).toEqual(['web', 'draft']);
  expect(snapshot.run.status).toBe('completed');
  expect(snapshot.assistant_message.content).toContain('Summary in chat.');
  expect(snapshot.assistant_message.content).toContain('Portugal');
  expect(snapshot.assistant_message.ui?.blocks).toMatchObject([
    { type: 'map' }, { type: 'markdown', props: { text: 'Summary in chat.' } },
  ]);
});

it('preserves long streamed prose when the provider stops inside a JSON escape', async () => {
  const chat = await createConversation(owner, { modelId: 'synthetic/model', enabledTools: [] });
  const created = await createMessageRun(owner, chat.id, randomUUID(), {
    clientMessageId: randomUUID(), fileIds: [], text: 'Write a long story',
    contextLength: 150000, supportsResponseSchema: true,
  });
  const prose = 'Story. '.repeat(11000);
  const model = scriptedModel([{ text: '{"presentation":{"kind":"text","answer":"' + prose + '\\uD' }]);
  const complete = model.complete;
  model.supportsResponseSchema = true;
  model.complete = async request => ({ ...await complete(request), truncated: true });
  await executeRun(created.body.run.id, deps(model));
  const snapshot = await getSnapshot(owner, created.body.run.id);
  expect(snapshot.run.status).toBe('failed');
  expect(snapshot.assistant_message.status).toBe('partial');
  expect(snapshot.assistant_message.content).toBe(prose);
});

it.each([true,false])('rejects a placeholder-only reply without a second paid request (schema: %s)', async structured => {
  const owner = randomUUID();
  await setupProfile(owner);
  const chat = await createConversation(owner,{modelId:'synthetic/model',enabledTools:[]});
  const run = await createMessageRun(owner,chat.id,randomUUID(),{
    clientMessageId:randomUUID(),text:'Древний Египет',fileIds:[],contextLength:100000,supportsResponseSchema:structured,
  });
  const text = structured ? '{"presentation":{"kind":"unknown"},"segments":[]}' : '<ui>{"type":"unknown"}</ui>';
  const model = scriptedModel([{text},{text:'Unexpected retry'}]);
  model.supportsResponseSchema=structured;
  let calls=0;
  const complete=model.complete;
  model.complete=async req=>{calls++;return complete(req);};
  await executeRun(run.body.run.id,deps(model));
  const snapshot = await getSnapshot(owner,run.body.run.id);
  expect(calls).toBe(1);
  expect(snapshot.run).toMatchObject({status:'failed',error_code:'PROVIDER_ERROR'});
  expect(snapshot.assistant_message.content).toBe('');
  expect(snapshot.assistant_message.ui).toBeUndefined();
});
