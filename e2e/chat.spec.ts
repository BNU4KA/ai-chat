import { ui as uiTokens } from '../apps/client/src/ui-tokens';
import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { parseModelUiBlock } from '../packages/contracts/src/generative-ui';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { bookingForm, calculator } from '../apps/client/src/generative-ui/examples';
const owner = '10000000-0000-4000-8000-000000000001';
const chatId = '20000000-0000-4000-8000-000000000002';
const userId = '30000000-0000-4000-8000-000000000003';
const assistantId = '40000000-0000-4000-8000-000000000004';
const runId = '50000000-0000-4000-8000-000000000005';
const generatedFileId = '60000000-0000-4000-8000-000000000006';
const time = '2026-11-10T12:00:00Z';
function session() {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const access_token =
    Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url') +
    '.' +
    Buffer.from(
      JSON.stringify({
        sub: owner,
        exp,
        aud: 'authenticated',
        iss: 'http://localhost:3001',
      }),
    ).toString('base64url') +
    '.synthetic';
  return {
    access_token,
    refresh_token: 'synthetic-refresh',
    expires_in: 3600,
    expires_at: exp,
    token_type: 'bearer',
    user: {
      id: owner,
      aud: 'authenticated',
      email: 'synthetic@example.com',
      app_metadata: { provider: 'google', providers: ['google'] },
      user_metadata: { full_name: 'Synthetic Test User' },
      created_at: time,
    },
  };
}
async function seed(context: BrowserContext) {
  await context.addInitScript((value) => {
    window.localStorage.setItem('ai-chat-auth', JSON.stringify(value));
  }, session());
}
async function openAccountMenu(page: Page, project = test.info().project.name) {
  if (project === 'mobile-web') {
    const history = page.getByRole('button', { name: /Open conversation history|Открыть историю/ });
    const account = page.getByRole('button', { name: 'Synthetic Test User' });
    await history.or(account).first().waitFor();
    if (!(await account.isVisible())) await history.click();
  }
  await page.getByRole('button', { name: 'Synthetic Test User' }).click();
}
async function fixture(
  page: Page,
  answer = 'Synthetic answer with **Markdown** and a safe result.',
  initialLocale: 'auto' | 'en' | 'ru' = 'en',
  evidenceSources: Record<string, unknown>[] = [],
  generatesFile: boolean | 'image' = false,
  suggestedPractice = false,
) {
  let supportsTools = true;
  let profileLocale = initialLocale;
  let profileTheme = 'system';
  let profileVersion = 1;
  let generativeUi = false;
  let chat: {
    id: string;
    title: string;
    model_id: string | null;
    enabled_tools: string[];
    short_replies?: boolean;
    reasoning_effort?: string | null;
    version: number;
    created_at: string;
    updated_at: string;
  } | null = null;
  let messages: Record<string, unknown>[] = [];
  let run: Record<string, unknown> | null = null;
  const submissions: { key: string; body: unknown }[] = [];
  const answers: unknown[] = [];
  let questions: Record<string, unknown>[] = [];
  let toolCalls: Record<string, unknown>[] = [];
  const draftStore = new Map<string, Record<string, unknown>>();
  const draftPatches: Record<string, unknown>[] = [];
  const draftCreates: string[] = [];
  const chatPatches: Record<string, unknown>[] = [];
  const attachments: Record<string, unknown>[] = [];
  const usage = { input_tokens: null, output_tokens: null, cost_usd: null, cost_status: 'unknown' };
  await page.route('http://localhost:3001/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const method = req.method();
    const data = (value: unknown, status = 200) =>
      route.fulfill({
        status,
        json: { data: value, next_cursor: null },
        headers: { 'access-control-allow-origin': 'http://localhost:8092' },
      });
    if (method === 'OPTIONS')
      return route.fulfill({
        status: 204,
        headers: {
          'access-control-allow-origin': 'http://localhost:8092',
          'access-control-allow-headers': '*',
          'access-control-allow-methods': 'GET,POST,PATCH,PUT,DELETE,OPTIONS',
        },
      });
    if (['/v1/projects', '/v1/documents', '/v1/schedules', '/v1/notices'].includes(path))
      return data([]);
    if (path.endsWith('/estimate'))
      return data({
        input_tokens_estimated: 1000,
        context_length: 32000,
        cost_usd_estimated: '0.001',
      });
    if (path === '/v1/profile') {
      if (method === 'PATCH') {
        profileLocale = req.postDataJSON().locale ?? profileLocale;
        profileTheme = req.postDataJSON().theme ?? profileTheme;
        generativeUi = req.postDataJSON().generative_ui ?? generativeUi;
        profileVersion++;
      }
      return data({
        id: owner,
        display_name: 'Synthetic Test User',
        theme: profileTheme,
        timezone: 'Europe/Warsaw',
        locale: profileLocale,
        generative_ui: generativeUi,
        version: profileVersion,
        created_at: time,
        updated_at: time,
      });
    }
    if (path === '/v1/credentials/openrouter')
      return data({
        configured: true,
        source: 'personal',
        has_personal_key: true,
        last_four: 'test',
        status: 'valid',
        version: 1,
        validated_at: time,
      });
    if (path === '/v1/capabilities')
      return data({
        tools: { web: 'available', files: 'available', gmail: 'connect', calendar: 'connect' },
        limits: { file_bytes: 20971520 },
      });
    if (path === '/v1/models')
      return data([
        {
          id: 'synthetic/model',
          name: 'Synthetic Model',
          supports_tools: supportsTools,
          supports_images: true,
          context_length: 32000,
          input_price_per_million_usd: '1',
          output_price_per_million_usd: '2',
          supported_parameters: ['tools'],
          reasoning_efforts: ['low', 'medium', 'high'],
          catalog_fetched_at: time,
          catalog_stale: false,
        },
      ]);
    if (path === '/v1/conversations' && method === 'GET' && new URL(req.url()).searchParams.get('pinned') === 'true')
      return data([]);
    if (path === '/v1/conversations' && method === 'GET') return data(chat ? [chat] : []);
    if (path === `/v1/conversations/${chatId}/seen` && method === 'POST') return data(chat);
    if (path === '/v1/conversations' && method === 'POST') {
      chat = {
        id: chatId,
        title: 'New chat',
        model_id: req.postDataJSON()?.model_id ?? 'synthetic/model',
        short_replies: req.postDataJSON()?.short_replies ?? true,
        reasoning_effort: req.postDataJSON()?.reasoning_effort ?? null,
        enabled_tools: ['web', 'files'],
        version: 1,
        created_at: time,
        updated_at: time,
      };
      return data(chat, 201);
    }
    if (path === `/v1/conversations/${chatId}` && method === 'GET') return data(chat);
    if (path === `/v1/conversations/${chatId}` && method === 'PATCH') {
      chatPatches.push(req.postDataJSON());
      chat = { ...chat!, ...req.postDataJSON(), version: chat!.version + 1 };
      return data(chat);
    }
    if (path === `/v1/conversations/${chatId}/files`) return data(attachments);
    if (path === '/v1/files/uploads' && method === 'POST') {
      const body = req.postDataJSON();
      const id = randomUUID();
      const file = {
        id,
        conversation_id: chatId,
        filename: body.filename,
        byte_size: body.byte_size,
        detected_mime: body.declared_mime,
        status: 'pending_upload',
        error_code: null,
        version: 1,
        created_at: time,
      };
      attachments.push(file);
      return data(
        { file, upload_url: `http://localhost:3001/v1/objects/upload/${id}`, required_headers: {} },
        201,
      );
    }
    if (method === 'PUT' && path.startsWith('/v1/objects/upload')) return data({ ok: true });
    if (path.startsWith('/v1/files/')) {
      const id = path.split('/')[3];
      const file = attachments.find((value) => value.id === id);
      if (file && path.endsWith('/finalize')) {
        file.status = 'ready';
        file.version = 3;
        return data(file, 202);
      }
      if (file && path.endsWith('/download'))
        return data({ url: 'https://synthetic.supabase.co/preview.png' });
    }
    if (path === `/v1/conversations/${chatId}/messages` && method === 'GET') return data(messages);
    if (path === `/v1/conversations/${chatId}/messages` && method === 'POST') {
      const body = req.postDataJSON();
      submissions.push({ key: req.headers()['idempotency-key']!, body });
      messages = [
        {
          id: userId,
          conversation_id: chatId,
          run_id: runId,
          seq: '1',
          role: 'user',
          content: body.text,
          status: 'complete',
          file_ids: body.file_ids ?? [],
          created_at: time,
        },
        {
          id: assistantId,
          conversation_id: chatId,
          run_id: runId,
          seq: '2',
          role: 'assistant',
          content: '',
          status: 'pending',
          file_ids: [],
          created_at: time,
        },
      ];
      run = {
        id: runId,
        conversation_id: chatId,
        user_message_id: userId,
        assistant_message_id: assistantId,
        status: 'queued',
        model_id: 'synthetic/model',
        attempt: 1,
        version: 1,
        last_event_seq: '0',
        error_code: null,
        usage,
        cancel_requested_at: null,
        created_at: time,
        finished_at: null,
      };
      return data({ message: messages[0], run }, 202);
    }
    if (path === `/v1/conversations/${chatId}/runs`) return data(run ? [run] : []);
    if (path === `/v1/conversations/${chatId}/document-drafts` && method === 'GET')
      return data([...draftStore.values()]);
    if (path.startsWith('/v1/document-drafts/')) {
      const [draftId, action] = path.slice('/v1/document-drafts/'.length).split('/');
      const draft = draftStore.get(draftId ?? '');
      if (draft && action === 'create' && method === 'POST') {
        draft.status = 'created';
        draft.file_id = 'file-synthetic-draft';
        draftCreates.push(draftId!);
        return data(draft);
      }
      if (draft && !action && method === 'GET') return data(draft);
      if (draft && !action && method === 'PATCH') {
        const body = req.postDataJSON();
        draftPatches.push(body);
        if (req.headers()['if-match'] !== JSON.stringify(String(draft.version)))
          return route.fulfill({
            status: 409, json: { error: { code: 'VERSION_CONFLICT', message: 'Draft was updated' } },
            headers: { 'access-control-allow-origin': 'http://localhost:8092' },
          });
        Object.assign(draft, {
          format: body.format ?? draft.format,
          title: body.title ?? draft.title,
          content: body.content ?? draft.content,
          version: Number(draft.version) + 1,
        });
        return data(draft);
      }
    }
    if (path.startsWith('/v1/questions/') && path.endsWith('/answer') && method === 'POST') {
      answers.push(req.postDataJSON());
      questions = [];
      if (run) run = { ...run, status: 'completed' };
      return data({ status: 'answered' });
    }
    if (path === `/v1/runs/${runId}`)
      return data({
        run,
        assistant_message: messages[1],
        tool_calls: toolCalls,
        approvals: [],
        questions,
        sources: evidenceSources,
      });
    if (path === `/v1/runs/${runId}/events`) {
      const suggestionBlock = /\s*<suggestions>([\s\S]*?)<\/suggestions>\s*$/.exec(answer);
      messages[1] = {
        ...messages[1],
        content: suggestionBlock ? answer.slice(0, suggestionBlock.index) : answer,
        status: 'complete',
        ...(suggestionBlock ? { suggestions: JSON.parse(suggestionBlock[1]!) } : {}),
      };
      run = { ...run, status: 'completed', last_event_seq: generatesFile ? '5' : '3' };
      if (generatesFile) messages[1] = { ...messages[1], file_ids: [generatedFileId] };
      if (generatesFile) attachments.push({
        id: generatedFileId,
        conversation_id: chatId,
        filename: generatesFile === 'image' ? 'coast.png' : 'Synthetic-report.docx',
        byte_size: 4096,
        detected_mime: generatesFile === 'image' ? 'image/png' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        status: 'ready',
        error_code: null,
        version: 1,
        created_at: time,
      });
      if (generatesFile === 'image') toolCalls = [{
        id: 'tool-1', name: 'generate_image', status: 'succeeded', arguments: {},
        safe_result: { ok: true, data: { file_id: generatedFileId } },
      }];
      const events = [
        {
          seq: '1',
          type: 'run.started',
          payload: { model_id: 'synthetic/model', assistant_message_id: assistantId },
        },
        {
          seq: '2',
          type: 'message.delta',
          payload: {
            message_id: assistantId,
            delta: answer,
          },
        },
        {
          seq: '3',
          type: 'tool.started',
          payload: { tool_call_id: 'tool-1', name: generatesFile === 'image' ? 'generate_image' : 'create_document' },
        },
        {
          seq: '4',
          type: 'tool.completed',
          payload: {
            tool_call_id: 'tool-1',
            status: 'succeeded',
            safe_result: { ok: true, data: { file_id: generatedFileId } },
          },
        },
        {
          seq: generatesFile ? '5' : '3',
          type: 'run.completed',
          payload: { assistant_message_id: assistantId, final_content: messages[1].content, usage,
            ...(suggestedPractice ? {conversation_id:chatId,prep:{
              goal:'Team',topics:[],removed:[],summary:'',stepsEnabled:true,mode:'coach',criteria:[],
              steps:[{kind:'mini_task',title:'List the team members',why:'Remember roles'}],
            }} : {}),
          },
        },
      ].filter((event) => generatesFile || !event.type.startsWith('tool.'));
      return route.fulfill({
        contentType: 'text/event-stream',
        body: events
          .map(
            (e) =>
              `id: ${e.seq}\nevent: ${e.type}\ndata: ${JSON.stringify({ ...e, run_id: runId, timestamp: time })}\n\n`,
          )
          .join(''),
      });
    }
    return route.fulfill({
      status: 404,
      json: {
        error: { code: 'NOT_FOUND', message: `Unhandled synthetic route: ${method} ${path}` },
      },
    });
  });
  return {
    submissions,
    chatPatches,
    setCompletedWidget(ui: unknown, toolCapable = true) {
      supportsTools = toolCapable;
      chat = {
        id: chatId, title: 'Synthetic widget', model_id: 'synthetic/model',
        enabled_tools: supportsTools ? [] : ['web'], version: 1, created_at: time, updated_at: time,
      };
      messages = [{
        id: assistantId, conversation_id: chatId, run_id: null, seq: '1', role: 'assistant',
        content: 'Synthetic widget', status: 'complete', file_ids: [], created_at: time, ui,
      }];
    },
    setRunOutput(lastEventSeq: string, patch: Record<string, unknown>, complete = false) {
      run = { ...run, status: complete ? 'completed' : 'running', last_event_seq: lastEventSeq };
      messages[1] = { ...messages[1], ...patch, status: complete ? 'complete' : 'pending' };
    },
    snapshot: () => ({
      run,
      assistant_message: messages[1],
      tool_calls: toolCalls,
      approvals: [],
      sources: evidenceSources,
    }),
    answers,
    addDraft(draft: { id: string; title: string; format: string; blocks: unknown[] }) {
      draftStore.set(draft.id, {
        id: draft.id,
        conversation_id: chatId,
        assistant_message_id: assistantId,
        format: draft.format,
        title: draft.title,
        content: { blocks: draft.blocks },
        status: 'draft',
        file_id: null,
        version: 1,
        created_at: time,
        updated_at: time,
      });
      toolCalls = [
        {
          id: 'tool-draft-synthetic',
          name: 'draft_document',
          status: 'succeeded',
          arguments: {},
          safe_result: {
            ok: true,
            data: { draft_id: draft.id, title: draft.title, format: draft.format },
          },
        },
      ];
      if (run) run = { ...run, status: 'completed' };
    },
    updateDraftElsewhere(id: string) {
      const draft = draftStore.get(id)!;
      draft.title = 'Remote title';
      draft.version = Number(draft.version) + 1;
    },
    draftPatches,
    draftCreates,
    askQuestion(question: Record<string, unknown>) {
      run = { ...run!, status: 'waiting_input' };
      questions = [question];
      toolCalls = [{ id: question.tool_call_id, name: 'ask_user', status: 'waiting_input', arguments: {} }];
    },
  };
}
test('Google sign-in uses PKCE and does not request Gmail or Calendar scopes', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  let authorization: URL | null = null;
  await page.route('http://localhost:3001/v1/auth/google/start', (route) =>
    route.fulfill({
      json: {
        data: {
          authorization_url:
            'https://accounts.google.com/o/oauth2/v2/auth?scope=openid%20email%20profile&code_challenge=synthetic&code_challenge_method=S256',
        },
      },
      headers: { 'access-control-allow-origin': 'http://localhost:8092' },
    }),
  );
  await page.route('https://accounts.google.com/**', (route) => {
    authorization = new URL(route.request().url());
    return route.fulfill({
      contentType: 'text/html',
      body: '<p>Synthetic authorization screen</p>',
    });
  });
  await page.goto('/sign-in');
  for (const copy of [/Ready when you are/, /Your models/, /Your first sign-in/, /Bring your own OpenRouter key/]) {
    await expect(page.getByText(copy)).toHaveCSS('text-align', 'center');
  }
  await page.getByRole('button', { name: 'Continue with Google' }).click();
  await expect(page.getByText('Synthetic authorization screen')).toBeVisible();
  expect(authorization).not.toBeNull();
  const url = authorization as unknown as URL;
  expect(url.searchParams.get('code_challenge')).toBeTruthy();
  expect(url.searchParams.get('scope')).toBe('openid email profile');
  expect(url.searchParams.get('scope')).not.toMatch(/gmail|calendar/);
  expect(errors).toEqual([]);
});
test('two tabs share one session refresh after simultaneous 401s', async ({ context, page }) => {
  await seed(context);
  const tabs = [page, await context.newPage()];
  const next = { ...session(), access_token: 'fresh', refresh_token: 'rotated' };
  const expired = new Set<Page>();
  const recovered = new Set<Page>();
  let rotations = 0;
  let release!: () => void;
  const bothExpired = new Promise<void>((resolve) => { release = resolve; });
  for (const tab of tabs) {
    await fixture(tab);
    await tab.route('**/v1/profile', async route => {
      if (route.request().method() !== 'GET') return route.fallback();
      if (route.request().headers().authorization === 'Bearer fresh') {
        recovered.add(tab);
        return route.fallback();
      }
      expired.add(tab);
      if (expired.size === 2) release();
      await bothExpired;
      return route.fulfill({ status: 401, json: {} });
    });
    await tab.route('**/v1/auth/refresh', async route => {
      if (route.request().method() !== 'POST') return route.fallback();
      rotations++;
      return route.fulfill({ json: { data: next } });
    });
  }
  await Promise.all(tabs.map(tab => tab.goto('/')));
  await expect.poll(() => recovered.size, { timeout: 15000 }).toBe(2);
  expect(rotations).toBe(1);
});

async function accountTabs(context: BrowserContext, page: Page) {
  // Seed once. Re-seeding on navigation would restore the first session during the callback.
  const first = session();
  const second = {
    ...first,
    access_token: 'synthetic-second',
    refresh_token: 'synthetic-second-refresh',
    user: { ...first.user, id: randomUUID(), email: 'second@example.test' },
  };
  await context.setStorageState({
    cookies: [],
    origins: [{
      origin: 'http://localhost:8092',
      localStorage: [{ name: 'ai-chat-auth', value: JSON.stringify(first) }],
    }],
  });
  const other = await context.newPage();
  const tabs = [page, other];
  const sent: { authorization: string; text: string }[] = [];
  for (const tab of tabs) {
    await fixture(tab);
    await tab.route('**/v1/profile', (route) => {
      if (route.request().headers().authorization !== `Bearer ${second.access_token}`)
        return route.fallback();
      return route.fulfill({
        json: { data: {
          id: second.user.id, display_name: 'Example B', theme: 'system', timezone: 'UTC',
          locale: 'en', generative_ui: false, version: 1, created_at: time, updated_at: time,
        } },
      });
    });
    tab.on('request', (request) => {
      if (request.method() === 'POST' && /\/v1\/conversations\/[^/]+\/messages$/.test(request.url()))
        sent.push({ authorization: request.headers().authorization ?? '', text: request.postDataJSON().text });
    });
  }
  await other.route('**/v1/auth/session', (route) => route.fulfill({ json: { data: second } }));
  await Promise.all(tabs.map(async (tab) => {
    await tab.goto('/');
    await expect(tab.getByText('What are we doing today, Synthetic?', { exact: true })).toBeVisible();
  }));
  const composer = page.getByLabel('Message', { exact: true });
  const send = page.getByRole('button', { name: 'Send ↑', exact: true });
  await composer.fill('Private draft of account A');
  await expect(send).toBeEnabled();
  async function switchAccount() {
    await other.goto('/auth/callback?login_code=synthetic-second');
    for (const tab of tabs) {
      await expect(tab.getByText('What are we doing today, Example?', { exact: true })).toBeVisible();
      await expect(tab.getByLabel('Message', { exact: true })).toHaveValue('');
      await expect(tab.getByText('Private draft of account A')).toHaveCount(0);
    }
    await expect(send).toBeDisabled();
  }
  return { other, tabs, composer, send, sent, switchAccount };
}

test('C01 sign-out hides private content in both tabs before logout completes', async ({ context, page }) => {
  const { other, tabs, switchAccount } = await accountTabs(context, page);
  const logout = Promise.withResolvers<void>();
  await other.route('**/v1/auth/logout', async (route) => {
    await logout.promise;
    await route.fulfill({ json: { data: { ok: true } } });
  });
  await openAccountMenu(other);
  const loggedOut = other.waitForResponse('**/v1/auth/logout');
  try {
    await other.getByRole('button', { name: 'Sign out', exact: true }).click();
    for (const tab of tabs) {
      await expect(tab.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
      await expect(tab.getByLabel('Message', { exact: true })).toHaveCount(0);
      expect(await tab.evaluate(() => localStorage.getItem('ai-chat-auth'))).toBeNull();
    }
  } finally {
    logout.resolve();
  }
  await loggedOut;
  await switchAccount();
});

test('C01 a delayed chat creation cannot send the previous owner’s text after another tab signs in', async ({
  context,
  page,
}) => {
  const { composer, send, sent, switchAccount } = await accountTabs(context, page);
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const finished = Promise.withResolvers<void>();
  await page.route('**/v1/conversations', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    started.resolve();
    await release.promise;
    await route.fallback();
    finished.resolve();
  }, { times: 1 });
  try {
    await send.click();
    await started.promise;
    await switchAccount();
  } finally {
    release.resolve();
  }
  await finished.promise;
  await composer.fill('New message from account B');
  await send.click();
  await expect(page.getByText(/Synthetic answer with/)).toBeVisible();
  expect(sent).toEqual([{ authorization: 'Bearer synthetic-second', text: 'New message from account B' }]);
});

test('an authenticated user creates a chat, chooses a model and receives one persisted answer', async ({
  context,
  page,
}) => {
  await seed(context);
  const f = await fixture(page, undefined, 'en', [], true);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Choose model' })).toBeVisible();
  await page.getByRole('button', { name: 'Choose model' }).click();
  await page.getByRole('button', { name: /Synthetic Model Tools supported/ }).click();
  await page.getByLabel('Message', { exact: true }).fill('Synthetic question');
  await page.getByRole('button', { name: 'Send ↑', exact: true }).click();
  await expect(page.getByText(/Synthetic answer with/)).toBeVisible();
  await expect(page.getByText('Synthetic-report.docx', { exact: true })).toBeVisible();
  await expect(page).toHaveScreenshot('active-chat.png', visualOptions);
  expect(f.submissions).toHaveLength(1);
  expect(f.submissions[0]?.key).toMatch(/^[0-9a-f-]{36}$/);
  await expect(page.getByRole('button', { name: 'Retry last response' })).toBeVisible();
  const retryButton = page.getByRole('button', { name: 'Retry last response' });
  expect((await retryButton.boundingBox())!.width).toBeLessThanOrEqual(44);
  await expect(page.getByRole('button', { name: 'Good response', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Bad response', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'More response actions' })).toHaveCount(0);
  const userBubble = await page.getByTestId('user-message-bubble').boundingBox();
  const userActions = await page.getByTestId('user-message-actions').boundingBox();
  expect(userActions!.y).toBeGreaterThanOrEqual(userBubble!.y + userBubble!.height);
  await page
    .getByTestId('assistant-message-actions')
    .getByRole('button', { name: 'Copy message', exact: true })
    .click();
  await expect(
    page
      .getByTestId('assistant-message-actions')
      .getByRole('button', { name: 'Copied', exact: true }),
  ).toBeVisible();
  await expect(page.getByText('Copied', { exact: true })).toHaveCount(0);
  await page.getByLabel('Message', { exact: true }).focus();
  await expect(page.getByLabel('Message', { exact: true })).toHaveCSS('outline-style', 'none');
  await expect(page.getByTestId('composer-frame')).toBeVisible();
  await retryButton.click();
  await expect(page.getByText('Retry response?', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Close dialog', exact: true }).last().click();
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.screenshot({
    path: test.info().outputPath('response-actions.png'),
    animations: 'disabled',
  });

  expect(errors).toEqual([]);
  await openAccountMenu(page);
  await expect(page.getByRole('button', { name: 'Settings', exact: true }).first()).toBeVisible();
});
test('the first send keeps the bubble, thinking indicator, and composer mounted through acknowledgement', async ({
  context,
  page,
}, info) => {
  await seed(context);
  await fixture(page);
  const creation = Promise.withResolvers<void>();
  const acknowledgement = Promise.withResolvers<void>();
  const snapshot = Promise.withResolvers<void>();
  await page.route('http://localhost:3001/v1/conversations', async (route) => {
    if (route.request().method() === 'POST') await creation.promise;
    await route.fallback();
  });
  await page.route(`http://localhost:3001/v1/conversations/${chatId}/messages**`, async (route) => {
    if (route.request().method() === 'POST') await acknowledgement.promise;
    await route.fallback();
  });
  await page.route(`http://localhost:3001/v1/runs/${runId}`, async (route) => {
    await snapshot.promise;
    await route.fallback();
  });
  await page.goto('/');
  const greeting = page.getByText('What are we doing today, Synthetic?', { exact: true });
  const composer = page.getByLabel('Message', { exact: true });
  await expect(greeting).toBeVisible();
  await expect(composer).not.toBeFocused();
  const composerWidth = (await page.getByTestId('composer-frame').boundingBox())!.width;
  const available = (await page.getByTestId('chat-header').boundingBox())!.width;
  expect(composerWidth).toBeCloseTo(info.project.name === 'desktop' ? 876 : available - 32, 0);
  const originalComposer = await composer.elementHandle();

  await composer.fill('A message visible before chat creation');
  const keyboardSend = info.project.name === 'desktop';
  const send = page.getByRole('button', { name: 'Send ↑', exact: true });
  await expect(send).toBeEnabled();
  if (keyboardSend) await composer.press('Enter');
  else await send.click();
  const bubble = page.getByTestId('user-message-bubble');
  const indicator = page.getByTestId('reply-activity');
  await expect(bubble).toHaveText('A message visible before chat creation');
  await expect(page.locator('[data-arrival="sent"]')).toHaveCSS('animation-name', 'chat-message-in');
  await expect(page.locator('[data-arrival="reply"]')).toHaveCSS('animation-name', 'chat-message-in');
  await expect(indicator).toHaveText('Thinking');
  await expect(indicator).toHaveCSS('animation-name', 'reply-sweep');
  const brain = page.getByTestId('thinking-brain');
  await expect(brain.locator('svg')).toBeVisible();
  await expect(brain).toHaveCSS('animation-name', 'brain-pulse');
  await expect(page.getByTestId('thinking-skeleton-line')).toHaveCount(0);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(indicator).toHaveCSS('animation-name', 'none');
  await expect(brain).toHaveCSS('animation-name', 'none');
  await expect(indicator).toBeVisible();
  await expect(greeting).toHaveCount(0);
  const originalBubble = await bubble.elementHandle();
  const originalIndicator = await indicator.elementHandle();
  creation.resolve();
  acknowledgement.resolve();

  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toBeVisible();
  await expect(bubble).toHaveCount(1);
  expect(await bubble.evaluate((element, original) => element === original, originalBubble)).toBe(true);
  expect(await indicator.evaluate((element, original) => element === original, originalIndicator)).toBe(true);
  expect(await composer.evaluate((element, original) => element === original, originalComposer)).toBe(true);
  if (keyboardSend) await expect(composer).toBeFocused();
  else await expect(composer).not.toBeFocused();
  snapshot.resolve();
  await expect(page.getByText(/Synthetic answer with/)).toBeVisible();
  await expect(indicator).toHaveCount(0);
  await expect(brain).toHaveCount(0);
});

test('new chat focuses the composer', async ({ context, page }) => {
  await seed(context);
  await fixture(page);
  await page.goto('/');
  const composer = page.getByLabel('Message', { exact: true });
  await expect(page.getByText(/What are we doing today/)).toBeVisible();
  await expect(composer).not.toBeFocused();
  if (test.info().project.name === 'mobile-web')
    await page.getByRole('button', { name: 'Open conversation history' }).click();
  await page.getByRole('button', { name: 'New conversation', exact: true }).click();
  await expect(composer).toBeFocused();
});

test('a running chat shows a spark in the sidebar', async ({ context, page }) => {
  await seed(context);
  await fixture(page);
  await page.route('http://localhost:3001/v1/conversations**', async (route) => {
    const url = new URL(route.request().url());
    if (route.request().method() !== 'GET' || url.pathname !== '/v1/conversations') return route.fallback();
    if (url.searchParams.get('pinned') === 'true') return route.fallback();
    return route.fulfill({
      status: 200,
      headers: { 'access-control-allow-origin': 'http://localhost:8092' },
      json: {
        data: [{
          id: chatId,
          title: 'Canvas mode in chat',
          model_id: 'synthetic/model',
          enabled_tools: ['web', 'files'],
          version: 1,
          created_at: time,
          updated_at: time,
          activity: 'running',
        }],
        next_cursor: null,
      },
    });
  });
  await page.goto('/');
  if (test.info().project.name === 'mobile-web')
    await page.getByRole('button', { name: 'Open conversation history' }).click();
  const mark = page.getByRole('progressbar', { name: 'Answering' });
  await expect(mark).toBeVisible();
  await expect(mark.getByTestId('answering-spark')).toBeVisible();
  await expect(mark.getByTestId('answering-glint')).toBeVisible();
});

test('a failed first send restores its draft without focusing the composer', async ({ context, page }) => {
  await seed(context);
  const f = await fixture(page);
  const reject = Promise.withResolvers<void>();
  const pattern = `http://localhost:3001/v1/conversations/${chatId}/messages**`;
  await page.route(pattern, async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    await reject.promise;
    await route.fulfill({
      status: 503,
      headers: { 'access-control-allow-origin': 'http://localhost:8092' },
      json: { error: { code: 'UNAVAILABLE', message: 'Synthetic send failure' } },
    });
  });
  await page.goto('/');
  const composer = page.getByLabel('Message', { exact: true });
  await composer.fill('Draft survives the failed send');
  await page.getByRole('button', { name: 'Send ↑', exact: true }).click();
  await expect(page.getByTestId('user-message-bubble')).toHaveText('Draft survives the failed send');
  reject.resolve();
  await expect(page.getByText('Synthetic send failure', { exact: true })).toBeVisible();
  await expect(composer).toHaveValue('Draft survives the failed send');
  await expect(composer).not.toBeFocused();
  await page.unroute(pattern);
  await page.getByRole('button', { name: 'Send ↑', exact: true }).click();
  await expect(page.getByText(/Synthetic answer with/)).toBeVisible();
  expect(f.submissions).toHaveLength(1);
});

test('a late send failure restores the original conversation draft after navigation', async ({ context, page }) => {
  await seed(context);
  const f = await fixture(page);
  f.setCompletedWidget(undefined);
  const reject = Promise.withResolvers<void>();
  const posted = Promise.withResolvers<void>();
  await page.route(`http://localhost:3001/v1/conversations/${chatId}/messages**`, async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    posted.resolve();
    await reject.promise;
    await route.fulfill({
      status: 503,
      headers: { 'access-control-allow-origin': 'http://localhost:8092' },
      json: { error: { code: 'UNAVAILABLE', message: 'Synthetic send failure' } },
    });
  });
  await page.goto(`/chat/${chatId}`);
  const composer = page.getByLabel('Message', { exact: true });
  await expect(page.getByTestId('assistant-message-body').getByText('Synthetic widget', { exact: true })).toBeVisible();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Attach photos or files' }).click();
  await (await chooser).setFiles({
    name: 'draft.docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    buffer: Buffer.from('synthetic browser Word file'),
  });
  const removeAttachment = page.getByRole('button', { name: 'Remove attachment from message' });
  await expect(removeAttachment).toBeVisible();
  await composer.fill('Draft in the original conversation');
  await page.getByRole('button', { name: 'Send ↑', exact: true }).click();
  await posted.promise;
  await page.evaluate(() => {
    history.pushState(null, '', '/');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page.getByText('What are we doing today, Synthetic?', { exact: true })).toBeVisible();
  await composer.fill('Different draft on the home screen');
  const failure = page.waitForResponse((response) => response.status() === 503);
  reject.resolve();
  await failure;
  await expect(composer).toHaveValue('Different draft on the home screen');
  await page.evaluate((id) => {
    history.pushState(null, '', `/chat/${id}`);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, chatId);
  await expect(composer).toHaveValue('Draft in the original conversation');
  await expect(removeAttachment).toBeVisible();
});

test('a late first-send acknowledgement does not reopen a conversation after returning home', async ({ context, page }) => {
  await seed(context);
  const f = await fixture(page);
  const creation = Promise.withResolvers<void>();
  const requested = Promise.withResolvers<void>();
  await page.route('http://localhost:3001/v1/conversations', async (route) => {
    if (route.request().method() === 'POST') {
      requested.resolve();
      await creation.promise;
    }
    await route.fallback();
  });
  await page.goto('/');
  const composer = page.getByLabel('Message', { exact: true });
  const greeting = page.getByText('What are we doing today, Synthetic?', { exact: true });
  await composer.fill('Send before returning home');
  await page.getByRole('button', { name: 'Send ↑', exact: true }).click();
  await requested.promise;
  await page.evaluate(() => window.dispatchEvent(new PopStateEvent('popstate')));
  await expect(greeting).toBeVisible();
  await composer.fill('Keep this new draft');
  creation.resolve();
  await expect.poll(() => f.submissions.length).toBe(1);
  await expect(page.getByRole('button', { name: 'Send ↑', exact: true })).toBeEnabled();
  await expect(page).toHaveURL(/\/$/);
  await expect(greeting).toBeVisible();
  await expect(composer).toHaveValue('Keep this new draft');
});

test('reply suggestions appear under a finished answer and send the chosen reply', async ({
  context,
  page,
}) => {
  await seed(context);
  const f = await fixture(
    page,
    'Synthetic follow-up answer.\n<suggestions>["Make it shorter", "Add examples"]</suggestions>',
  );
  await page.goto('/');
  await page.getByLabel('Message', { exact: true }).fill('Synthetic question');
  await page.getByRole('button', { name: 'Send ↑', exact: true }).click();
  await expect(page.getByText('Synthetic follow-up answer.', { exact: true })).toBeVisible();
  await expect(page.getByText('<suggestions>')).toHaveCount(0);
  await page.reload();
  await expect(page.getByLabel('Message', { exact: true })).toHaveValue('');
  await expect(page.getByRole('button', { name: 'Send ↑', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Send reply: Add examples' }).click();
  await expect.poll(() => f.submissions.length).toBe(2);
  expect(f.submissions[1]?.body).toMatchObject({ text: 'Add examples' });
  await expect(page.getByTestId('user-message-bubble')).toHaveText('Add examples');
});

test('summarize sends a single chat request and displays its response', async ({ context, page }) => {
  await seed(context);
  const api = await fixture(page, 'Synthetic conversation summary');
  api.setCompletedWidget(undefined);
  await page.goto(`/chat/${chatId}`);
  if (page.viewportSize()!.width < 1024) await page.getByRole('button', { name: 'Conversation menu' }).click();
  await page.getByRole('button', { name: 'Summarize chat' }).click();
  await expect(page.getByText('Synthetic conversation summary', { exact: true })).toBeVisible();
  expect(api.submissions).toHaveLength(1);
  expect(api.submissions[0]?.body).toMatchObject({ text: expect.stringMatching(/^Summarize this conversation/) });
  await expect(page.getByText(/The request failed/)).toHaveCount(0);
});

async function expectMobileSheet(page: Page, id: string) {
  const panel = page.getByTestId(id);
  await expect(panel).toHaveCSS('opacity', '1');
  await expect(page.getByTestId('modal-backdrop')).toHaveCSS('backdrop-filter', /blur/);
  const bounds = (await panel.boundingBox())!;
  expect(bounds.x).toBe(0);
  expect(bounds.width).toBe(page.viewportSize()!.width);
  expect(bounds.y + bounds.height).toBeCloseTo(page.viewportSize()!.height, 0);
  await expect(panel).toHaveCSS('border-bottom-left-radius', '0px');
}

test('reasoning effort applies to the first message and resets on New chat', async ({ context, page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await seed(context);
  const f = await fixture(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Choose model' }).click();
  await page.getByRole('button', { name: /Synthetic Model Tools supported/ }).click();
  const trigger = page.getByTestId('reasoning-effort-button');
  await trigger.click();
  await page.getByTestId('reasoning-effort-low').click();
  await expect(trigger).toHaveAccessibleName(/Low/);
  await page.getByLabel('Message', { exact: true }).fill('Synthetic question');
  const created = page.waitForRequest(req =>
    req.method() === 'POST' && new URL(req.url()).pathname === '/v1/conversations');
  await page.getByRole('button', { name: 'Send ↑', exact: true }).click();
  expect((await created).postDataJSON().reasoning_effort).toBe('low');
  await expect(page.getByText(/Synthetic answer with/)).toBeVisible();
  await expect(trigger).toHaveAccessibleName(/Low/);
  expect(f.chatPatches).toEqual([]);
  if (test.info().project.name === 'mobile-web')
    await page.getByRole('button', { name: 'Open conversation history' }).click();
  await page.getByRole('button', { name: 'New conversation', exact: true }).click();
  await expect(trigger).toHaveAccessibleName(/Default/);
});

test('reasoning effort is chosen next to Tools and saved on the chat', async ({
  context,
  page,
}) => {
  await seed(context);
  const f = await fixture(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Choose model' }).click();
  await page.getByRole('button', { name: /Synthetic Model Tools supported/ }).click();
  await page.getByLabel('Message', { exact: true }).fill('Synthetic question');
  await page.getByRole('button', { name: 'Send ↑', exact: true }).click();
  await expect(page.getByText(/Synthetic answer with/)).toBeVisible();
  await page.getByTestId('reasoning-effort-button').click();
  if (test.info().project.name === 'mobile-web') await expectMobileSheet(page, 'effort-picker');
  await page.getByTestId('reasoning-effort-high').click();
  await expect.poll(() => f.chatPatches.at(-1)?.reasoning_effort).toBe('high');
  await expect(page.getByTestId('reasoning-effort-button')).toHaveAccessibleName(/High/);
  await page.screenshot({ path: test.info().outputPath('chat-active.png') });
  await page.getByTestId('reasoning-effort-button').click();
  const track = page.getByTestId('effort-track');
  await expect(track).toBeVisible();
  await expect(page.getByTestId('effort-picker')).toHaveCSS('opacity', '1');
  await page.screenshot({ path: test.info().outputPath('effort.png'), animations: 'disabled' });
  const bar = (await track.boundingBox())!;
  await page.mouse.move(bar.x + bar.width - 18, bar.y + 22);
  await page.mouse.down();
  await page.mouse.move(bar.x + bar.width * 0.36, bar.y + 22, { steps: 6 });
  await page.mouse.up();
  await expect.poll(() => f.chatPatches.at(-1)?.reasoning_effort).toBe('low');
  await expect(page.getByTestId('reasoning-effort-button')).toHaveAccessibleName(/Low/);
  await expect(track).toBeHidden();
  const trigger = (await page.getByTestId('effort-trigger').boundingBox())!;
  await page.mouse.move(trigger.x + 15, trigger.y + 16);
  await page.mouse.down();
  await expect(page.getByTestId('effort-hold')).toBeVisible();
  await page.mouse.move(trigger.x + 15, trigger.y + 16 - 88, { steps: 8 });
  await page.mouse.up();
  await expect.poll(() => f.chatPatches.at(-1)?.reasoning_effort).toBe('medium');
  await expect(track).toBeHidden();
  const effort = page.getByTestId('reasoning-effort-button');
  await effort.focus();
  await effort.press('Enter');
  await expect(track).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(track).toBeHidden();
  expect(f.chatPatches.at(-1)?.reasoning_effort).toBe('medium');
  if (test.info().project.name === 'mobile-web') {
    await expect(page.getByTestId('new-chat-pull')).toHaveCount(0);
    const thread = page.getByTestId('chat-thread-scroll');
    const box = (await thread.boundingBox())!;
    const touch = await context.newCDPSession(page);
    const point = { x: box.x + box.width / 2, y: box.y + box.height * 0.45 };
    const preview = page.getByTestId('new-chat-preview');
    const move = async (dy: number) => {
      await touch.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ ...point, y: point.y + dy }],
      });
    };
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
    await move(36);
    await expect(preview).toBeInViewport();
    const sheetTop = async () => (await preview.boundingBox())!.y;
    const partial = await sheetTop();
    await move(96);
    await expect.poll(sheetTop).toBeLessThan(partial - 60);
    await expect(preview.getByText(/What are we doing today/)).toBeInViewport();
    await move(28);
    await expect.poll(sheetTop).toBeGreaterThan(partial);
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(preview).toHaveCount(0);
    await expect(thread).toBeVisible();

    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
    await move(96);
    await expect(preview.getByText(/What are we doing today/)).toBeInViewport();
    await page.screenshot({ path: test.info().outputPath('new-chat.png'), animations: 'disabled' });
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(thread).toHaveCount(0);
    await expect(page.getByText(/What are we doing today/)).toBeVisible();
    expect(f.submissions).toHaveLength(1);
  }
});

async function pasteImage(page: Page, name: string) {
  await page.getByLabel('Message', { exact: true }).evaluate((element, fileName) => {
    const data = new DataTransfer();
    data.items.add(new File([new Uint8Array([137, 80, 78, 71])], fileName, { type: 'image/png' }));
    element.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
    );
  }, name);
}

async function dropImage(page: Page, name: string) {
  await page.getByTestId('composer-frame').evaluate((element, fileName) => {
    const data = new DataTransfer();
    data.items.add(new File([new Uint8Array([137, 80, 78, 71])], fileName, { type: 'image/png' }));
    element.dispatchEvent(new DragEvent('dragenter', { bubbles: true, cancelable: true, dataTransfer: data }));
    element.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: data }));
    element.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data }));
  }, name);
}

test('an image pasted into the composer is attached to the next message', async ({ context, page }) => {
  await seed(context);
  const f = await fixture(page);
  await page.route('https://synthetic.supabase.co/preview.png', (route) =>
    route.fulfill({
      contentType: 'image/png',
      body: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j0O0AAAAASUVORK5CYII=',
        'base64',
      ),
    }),
  );
  await page.goto('/');
  await expect(page.getByLabel('Message', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Choose model' }).click();
  await page.getByRole('button', { name: /Synthetic Model Tools supported/ }).click();
  await pasteImage(page, 'pasted.png');
  await expect(page.getByRole('img', { name: 'pasted.png' })).toBeVisible();
  await page.getByLabel('Message', { exact: true }).fill('What is in this picture?');
  await page.getByRole('button', { name: 'Send ↑', exact: true }).click();
  await expect(page.getByText(/Synthetic answer with/)).toBeVisible();
  expect((f.submissions[0]!.body as { file_ids: string[] }).file_ids).toHaveLength(1);
});

test('an image dropped onto the composer is attached to the next message', async ({ context, page }) => {
  await seed(context);
  const f = await fixture(page);
  await page.route('https://synthetic.supabase.co/preview.png', (route) =>
    route.fulfill({
      contentType: 'image/png',
      body: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j0O0AAAAASUVORK5CYII=',
        'base64',
      ),
    }),
  );
  await page.goto('/');
  await expect(page.getByLabel('Message', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Choose model' }).click();
  await page.getByRole('button', { name: /Synthetic Model Tools supported/ }).click();
  await dropImage(page, 'dropped.png');
  await expect(page.getByRole('img', { name: 'dropped.png' })).toBeVisible();
  await page.getByLabel('Message', { exact: true }).fill('What is in this picture?');
  await page.getByRole('button', { name: 'Send ↑', exact: true }).click();
  await expect(page.getByText(/Synthetic answer with/)).toBeVisible();
  expect((f.submissions[0]!.body as { file_ids: string[] }).file_ids).toHaveLength(1);
});

test('a long message is collapsed and expands on request', async ({ context, page }) => {
  await seed(context);
  const f = await fixture(page);
  await page.goto('/');
  await expect(page.getByLabel('Message', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Choose model' }).click();
  await page.getByRole('button', { name: /Synthetic Model Tools supported/ }).click();
  const long = Array.from({ length: 30 }, (_, i) => `Line ${i + 1} of a long synthetic paste.`).join('\n');
  await page.getByLabel('Message', { exact: true }).fill(long);
  await page.getByRole('button', { name: 'Send ↑', exact: true }).click();
  await expect(page.getByText(/Synthetic answer with/)).toBeVisible();
  expect(f.submissions).toHaveLength(1);
  await expect(page.getByTestId('message-expand')).toHaveText('Show more');
  await page.getByTestId('message-expand').click();
  await expect(page.getByTestId('message-expand')).toHaveText('Show less');
});

test('a photo attachment opens in a viewer inside the app, not in a new tab', async ({ context, page }) => {
  await seed(context);
  await fixture(page);
  await page.route('https://synthetic.supabase.co/preview.png', (route) =>
    route.fulfill({
      contentType: 'image/png',
      body: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j0O0AAAAASUVORK5CYII=',
        'base64',
      ),
    }),
  );
  await page.goto('/');
  await expect(page.getByLabel('Message', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Choose model' }).click();
  await page.getByRole('button', { name: /Synthetic Model Tools supported/ }).click();
  await pasteImage(page, 'viewer.png');
  await expect(page.getByRole('img', { name: 'viewer.png' })).toBeVisible();
  await page.getByLabel('Message', { exact: true }).fill('Look at this');
  await page.getByRole('button', { name: 'Send ↑', exact: true }).click();
  await expect(page.getByText(/Synthetic answer with/)).toBeVisible();
  const pagesBefore = context.pages().length;
  await page.getByRole('button', { name: 'Open attachment viewer.png' }).click();
  await expect(page.getByRole('button', { name: 'Close image' })).toBeVisible();
  expect(context.pages().length).toBe(pagesBefore);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Close image' })).toHaveCount(0);
});

test('an agent question shows its options and sends the chosen answer', async ({ context, page }) => {
  await seed(context);
  const f = await fixture(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Choose model' }).click();
  await page.getByRole('button', { name: /Synthetic Model Tools supported/ }).click();
  await page.getByLabel('Message', { exact: true }).fill('Write a report');
  await page.getByRole('button', { name: 'Send ↑', exact: true }).click();
  await expect(page.getByText(/Synthetic answer with/)).toBeVisible();
  f.askQuestion({
    id: 'question-1',
    run_id: runId,
    tool_call_id: 'tool-synthetic',
    questions: [
      {
        id: 'format',
        text: 'Which format should the report use?',
        allow_custom: true,
        options: [{ label: 'Short' }, { label: 'Detailed', description: 'With tables' }],
      },
    ],
    status: 'pending',
    expires_at: new Date(Date.now() + 12 * 3600_000).toISOString(),
  });
  await page.reload();
  await expect(page.getByText('Which format should the report use?')).toBeVisible({ timeout: 15000 });
  const questionPill = page.getByTestId('tool-activity-pill');
  await expect(questionPill).toHaveText('Waiting for your answer');
  await expect(questionPill.locator('svg')).toHaveCount(1);
  await expect(questionPill.getByTestId('tool-activity-text')).toHaveCount(0);
  await questionPill.screenshot({ path: `/tmp/question-pill-${test.info().project.name}.png` });
  await expect(page.getByTestId('reply-activity')).toHaveCount(0);
  await expect(page.getByTestId('agent-question-dock')).toHaveScreenshot('question.png', visualOptions);
  await page.getByRole('radio', { name: 'Detailed' }).click();
  await page.getByRole('button', { name: 'Answer', exact: true }).click();
  await expect.poll(() => f.answers.length).toBe(1);
  expect(f.answers[0]).toEqual({ answers: [{ question_id: 'format', option_index: 1 }] });
  await expect(page.getByText('Which format should the report use?')).toHaveCount(0);
});

test('a free-text clarification survives reload and sends the typed city', async ({ context, page }) => {
  await seed(context);
  const f = await fixture(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Choose model' }).click();
  await page.getByRole('button', { name: /Synthetic Model Tools supported/ }).click();
  await page.getByLabel('Message', { exact: true }).fill('Write a report');
  await page.getByRole('button', { name: 'Send ↑', exact: true }).click();
  await expect(page.getByText(/Synthetic answer with/)).toBeVisible();
  f.askQuestion({
    id: 'question-1',
    run_id: runId,
    tool_call_id: 'tool-synthetic',
    questions: [
      {
        id: 'city',
        text: 'Which city?',
        allow_custom: true,
        options: [],
      },
    ],
    status: 'pending',
    expires_at: new Date(Date.now() + 12 * 3600_000).toISOString(),
  });
  await page.reload();
  await expect(page.getByText('Which city?')).toBeVisible({ timeout: 15000 });
  await expect(page.getByTestId('agent-question-option')).toHaveCount(0);
  await page.getByPlaceholder('Your answer', { exact: true }).fill('Lisbon');
  await page.getByRole('button', { name: 'Answer', exact: true }).click();
  await expect.poll(() => f.answers.length).toBe(1);
  expect(f.answers[0]).toEqual({ answers: [{ question_id: 'city', custom_text: 'Lisbon' }] });
  await expect(page.getByText('Which city?')).toHaveCount(0);
});

test('a drafted document opens in a side panel, saves edits, and creates the file', async ({
  context,
  page,
}) => {
  await seed(context);
  const f = await fixture(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Choose model' }).click();
  await page.getByRole('button', { name: /Synthetic Model Tools supported/ }).click();
  await page.getByLabel('Message', { exact: true }).fill('Draft a quarterly report');
  await page.getByRole('button', { name: 'Send ↑', exact: true }).click();
  await expect(page.getByText(/Synthetic answer with/)).toBeVisible();
  f.addDraft({
    id: 'draft-synthetic',
    title: 'Quarterly report',
    format: 'docx',
    blocks: [
      { type: 'heading', level: 1, text: 'Summary' },
      { type: 'paragraph', text: 'Synthetic paragraph.' },
      { type: 'list', ordered: false, items: ['One', 'Two'] },
    ],
  });
  await page.reload();
  await page.getByTestId('draft-link').click();
  await expect(page.getByTestId('draft-panel')).toBeVisible();
  await expect(page.getByLabel('Draft markdown')).toHaveCount(0);
  const body = page.getByRole('textbox', { name: 'Document body' });
  await expect(body.locator('h1')).toHaveText('Summary');
  await expect(body.locator('li').first()).toHaveText('One');
  await page.getByLabel('Draft title').fill('Quarterly report v2');
  await expect.poll(() => f.draftPatches.length, { timeout: 8000 }).toBeGreaterThan(0);
  expect(f.draftPatches.at(-1)).toMatchObject({ title: 'Quarterly report v2' });
  await body.locator(':scope > p').click();
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+End');
  await page.keyboard.insertText('Updated paragraph.');
  await expect.poll(() => JSON.stringify(f.draftPatches.at(-1)), { timeout: 8000 }).toContain('Updated paragraph.');
  await page.getByRole('button', { name: 'Create file', exact: true }).click();
  await expect.poll(() => f.draftCreates.length).toBe(1);
  await expect(page.getByText('File created')).toBeVisible();
});

test('settings expose separate Google consent and require typed account-deletion confirmation', async ({
  context,
  page,
}) => {
  await seed(context);
  await fixture(page);
  await page.route('http://localhost:3001/v1/integrations/google', (route) =>
    route.fulfill({
      json: {
        data: {
          status: 'disconnected',
          account_email: null,
          capabilities: { gmail: false, calendar: false },
          version: 0,
          last_error_code: null,
        },
      },
    }),
  );
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Connections', exact: true }).click();
  await expect(page.getByText('Google Calendar', { exact: true })).toBeVisible();
  if (test.info().project.name === 'mobile-web') {
    await page.getByRole('button', { name: 'Back to settings' }).click();
  }
  await page.getByRole('button', { name: 'Your account', exact: true }).click();
  await expect(page.getByText('Synthetic Test User', { exact: true })).toBeVisible();
  await page.goto('/settings/data');
  const remove = page.getByRole('button', { name: 'Permanently delete account' });
  await expect(remove).toBeDisabled();
  await page.getByLabel('Type DELETE to confirm account deletion').fill('DELETE');
  await expect(remove).toBeEnabled();
});

test('Generative UI streams blocks and restores them after the toggle is disabled', async ({
  context,
  page,
}) => {
  await seed(context);
  const f = await fixture(page);
  const prefix = `${'Comparison details. '.repeat(60)}\n\nEnd of comparison intro.\n`;
  const table = {
    id: 'widget-0',
    type: 'comparison_table',
    props: { headers: ['Option', 'Value'], rows: [['Alpha', '1']] },
  };
  const code = {
    id: 'widget-2',
    type: 'code',
    props: { language: 'js', source: `const answer = 1;\n${'// more detail\n'.repeat(60)}` },
  };
  const editor = {
    id: 'widget-1',
    type: 'developer',
    props: { kind: 'editor', source: 'const draft = 1;' },
  };
  const markdown = { id: 'markdown-0', type: 'markdown', props: { text: prefix } };
  const tableText = '\n\n| Option | Value |\n| --- | --- |\n| Alpha | 1 |\n\n';
  const editorText = '\n\n```editor\nconst draft = 1;\n```\n\n';
  const codeText = `\n\n\`\`\`js\n${code.props.source}\n\`\`\`\n\n`;
  const finalContent = prefix + tableText + editorText + codeText + 'Finished.';
  let release = () => {};
  const continueStream = new Promise<void>((resolve) => { release = resolve; });
  const event = (seq: number, type: string, payload: Record<string, unknown>) =>
    `id: ${seq}\nevent: ${type}\ndata: ${JSON.stringify({
      run_id: runId, seq: String(seq), type, timestamp: time, payload,
    })}\n\n`;
  const delta = (seq: number, text: string, projection = false) =>
    event(seq, 'message.delta', { message_id: assistantId, delta: text, projection_only: projection });
  const block = (seq: number, value: Record<string, unknown>) =>
    event(seq, 'message.ui.block', { message_id: assistantId, version: 1, block: value });
  await page.route(`http://localhost:3001/v1/runs/${runId}/events?*`, async (route) => {
    if (new URL(route.request().url()).searchParams.get('after_seq') === '0') {
      f.setRunOutput('6', { content: prefix + tableText + editorText, ui: { version: 1, blocks: [markdown, table, editor] } });
      return route.fulfill({
        contentType: 'text/event-stream',
        body: event(1, 'run.started', { assistant_message_id: assistantId }) +
          delta(2, prefix) + block(3, table) + block(3, table) + delta(4, tableText, true) +
          block(5, editor) + delta(6, editorText, true),
      });
    }
    await continueStream;
    f.setRunOutput('10', {
      content: finalContent,
      ui: { version: 1, blocks: [
        markdown, table, editor, code, { id: 'markdown-4', type: 'markdown', props: { text: 'Finished.' } },
      ] },
    }, true);
    return route.fulfill({
      contentType: 'text/event-stream',
      body: block(7, code) + delta(8, codeText, true) + delta(9, 'Finished.') +
        event(10, 'run.completed', { assistant_message_id: assistantId, final_content: finalContent }),
    });
  });
  await page.goto('/settings');
  const toggle = page.getByRole('switch', { name: 'Generative UI' });
  await expect(toggle).not.toBeChecked();
  await expect(toggle).toHaveAccessibleDescription(
    'Allow rich components in new chat responses. This may use more tokens.',
  );
  await toggle.click();
  await expect(toggle).toBeChecked();
  await page.goto('/');
  await page.getByLabel('Message', { exact: true }).fill('Compare options and show code');
  await page.getByRole('button', { name: 'Send ↑', exact: true }).click();
  const draft = page.getByRole('textbox', { name: 'Edit code' });
  const thread = page.getByTestId('chat-thread-scroll');
  try {
    await expect(
      page.getByTestId('generative-ui-comparison_table').getByRole('cell', { name: 'Alpha' }),
    ).toBeVisible();
    expect(await page.getByText('End of comparison intro.', { exact: true }).isVisible()).toBe(true);
    await expect(page.getByTestId('streaming-cursor')).toBeVisible();
    await expect(page.getByTestId('generative-ui-code')).toHaveCount(0);
    await expect(draft).toBeVisible();
    await thread.evaluate((viewport) => { viewport.scrollTop = viewport.scrollHeight; });
    await draft.fill('const draft = 2;');
    await expect(draft).toBeInViewport();
  } finally {
    release();
  }
  await expect(page.getByTestId('generative-ui-code')).toBeVisible();
  await expect(draft).toBeInViewport();
  await expect(draft).toBeFocused();
  await expect(draft).toHaveValue('const draft = 2;');
  await expect(page.getByText('Finished.', { exact: true })).toBeVisible();
  const chatUrl = page.url();
  await page.goto('/settings');
  await expect(toggle).toBeChecked();
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await page.goto(chatUrl);
  await expect(page.getByRole('table', { name: 'Response table' })).toHaveCount(1);
  await expect(page.getByTestId('generative-ui-code')).toBeVisible();
});

test('Generative UI resumes following the stream after focus leaves an open calendar', async ({ context, page }) => {
  await seed(context);
  const f = await fixture(page);
  const calendar = { id: 'widget-0', type: 'interactive', props: bookingForm };
  const longCode = { id: 'widget-1', type: 'code', props: { language: 'text', source: 'New output\n'.repeat(90) } };
  const event = (seq: number, type: string, payload: Record<string, unknown>) =>
    `id: ${seq}\nevent: ${type}\ndata: ${JSON.stringify({
      run_id: runId, seq: String(seq), type, timestamp: time, payload,
    })}\n\n`;
  const block = (seq: number, value: Record<string, unknown>) =>
    event(seq, 'message.ui.block', { message_id: assistantId, version: 1, block: value });
  let release = () => {};
  const allowOutput = new Promise<void>((resolve) => { release = resolve; });
  await page.route(`http://localhost:3001/v1/runs/${runId}/events?*`, async (route) => {
    if (new URL(route.request().url()).searchParams.get('after_seq') === '0') {
      f.setRunOutput('2', { content: bookingForm.summary, ui: { version: 1, blocks: [calendar] } });
      return route.fulfill({
        contentType: 'text/event-stream',
        body: event(1, 'run.started', { assistant_message_id: assistantId }) + block(2, calendar),
      });
    }
    await allowOutput;
    f.setRunOutput('4', {
      content: bookingForm.summary, ui: { version: 1, blocks: [calendar, longCode] },
    }, true);
    return route.fulfill({
      contentType: 'text/event-stream',
      body: block(3, longCode) +
        event(4, 'run.completed', { assistant_message_id: assistantId, final_content: bookingForm.summary }),
    });
  });
  await page.goto('/');
  await page.getByLabel('Message', { exact: true }).fill('Show a calendar');
  await page.getByRole('button', { name: 'Send ↑', exact: true }).click();
  const calendarButton = page.getByRole('button', { name: /^Pickup date:/ });
  const thread = page.getByTestId('chat-thread-scroll');
  const distanceFromEnd = () => thread.evaluate((viewport) =>
    viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop);
  try {
    await calendarButton.click();
    await expect(calendarButton).toHaveAttribute('aria-expanded', 'true');
    await page.getByRole('button', { name: 'Reset pickup' }).focus();
    await thread.evaluate((viewport) => { viewport.scrollTop = viewport.scrollHeight; });
    await expect.poll(distanceFromEnd).toBeLessThan(5);
  } finally {
    release();
  }
  await expect(page.getByTestId('generative-ui-code')).toBeVisible();
  await expect(calendarButton).toHaveAttribute('aria-expanded', 'true');
  await expect.poll(distanceFromEnd).toBeLessThan(5);
});

test('a late theme conflict does not undo a saved Generative UI preference', async ({ context, page }) => {
  await seed(context);
  await fixture(page);
  let releaseTheme = () => {};
  const themeResponse = new Promise<void>((resolve) => { releaseTheme = resolve; });
  let releaseRefresh = () => {};
  const refreshResponse = new Promise<void>((resolve) => { releaseRefresh = resolve; });
  let holdRefresh = false;
  await page.route('http://localhost:3001/v1/profile', async (route) => {
    const request = route.request();
    if (request.method() === 'GET' && holdRefresh) await refreshResponse;
    if (request.method() !== 'PATCH' || request.postDataJSON().theme !== 'dark') return route.fallback();
    await themeResponse;
    holdRefresh = true;
    return route.fulfill({
      status: 409,
      headers: { 'access-control-allow-origin': 'http://localhost:8092' },
      json: { error: { code: 'VERSION_CONFLICT', message: 'Profile was updated' } },
    });
  });
  await page.goto('/settings');
  const toggle = page.getByRole('switch', { name: 'Generative UI' });
  await expect(toggle).toBeEnabled();
  const themeRequest = page.waitForRequest((request) =>
    request.url().endsWith('/v1/profile') &&
    request.method() === 'PATCH' && request.postDataJSON().theme === 'dark',
  );
  try {
    await page.getByRole('button', { name: 'Dark', exact: true }).click();
    await themeRequest;
    await toggle.click();
    await expect(toggle).toBeChecked();
    releaseTheme();
    await expect(page.getByText('Profile was updated', { exact: true })).toBeVisible();
    await expect(toggle).toBeChecked();
  } finally {
    releaseTheme();
    releaseRefresh();
  }
});

test('Generative UI submits only the reviewed form text through authenticated chat', async ({ context, page }) => {
  await seed(context);
  const f = await fixture(page);
  f.setCompletedWidget({
    version: 1, blocks: [{
      id: 'widget-0',
      type: 'interactive',
      props: {
        title: 'Synthetic form',
        summary: 'Only the chosen answer is sent.',
        state: [
          { key: 'included', type: 'text', initial: '', maxLength: 40 },
          { key: 'excluded', type: 'text', initial: '', maxLength: 40 },
        ],
        nodes: [
          { id: 'included_input', type: 'text_input', key: 'included', label: 'Included answer' },
          { id: 'excluded_input', type: 'text_input', key: 'excluded', label: 'Private draft' },
          { id: 'review', type: 'submit', label: 'Review follow-up', prompt: 'Summarize this form', fields: ['included'] },
        ],
      },
    }],
  });
  await page.goto(`/chat/${chatId}`);
  const composer = page.getByLabel('Message', { exact: true });
  await composer.fill('Preserve this composer draft');
  await page.getByRole('textbox', { name: 'Included answer' }).fill('Synthetic selected text');
  await page.getByRole('textbox', { name: 'Private draft' }).fill('Synthetic unsubmitted text');
  await page.getByRole('button', { name: 'Review follow-up' }).click();
  await expect(page.getByText(/"included": "Synthetic selected text"/)).toBeVisible();
  expect(f.submissions).toHaveLength(0);
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Review follow-up' })).toBeFocused();
  expect(f.submissions).toHaveLength(0);
  await page.getByRole('button', { name: 'Review follow-up' }).click();
  const submission = page.waitForRequest((req) => req.method() === 'POST' && /\/messages$/.test(req.url()));
  await page.getByRole('button', { name: 'Send message', exact: true }).click();
  const request = await submission;
  expect(request.headers().authorization).toMatch(/^Bearer /);
  expect(request.headers()['idempotency-key']).toBeTruthy();
  expect(request.postDataJSON()).toEqual({
    client_message_id: expect.any(String),
    text: 'Summarize this form\n\n{\n  "included": "Synthetic selected text"\n}',
    file_ids: [],
  });
  await expect(composer).toHaveValue('Preserve this composer draft');
});

test('Generative UI gallery loads signed images only on demand and survives reload', async ({ context, page }) => {
  test.setTimeout(60_000);
  await seed(context);
  const f = await fixture(page);
  const gallery = randomUUID();
  const image = randomUUID();
  const path = `http://localhost:3001/v1/messages/${assistantId}/image-galleries/${gallery}`;
  const headers = { 'access-control-allow-origin': 'http://localhost:8092' };
  let ready = false;
  let galleryError = 0;
  let deliveredError = 0;
  let deliveries = 0;
  const downloads = new Set<string>();
  await page.route(path, async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fallback();
    if (galleryError) {
      const status = galleryError;
      await route.fulfill({
        status,
        headers,
        json: { error: { code: 'GALLERY_ERROR', message: 'Gallery request failed' } },
      });
      deliveredError = status;
      return;
    }
    return route.fulfill({
      headers,
      json: { data: ready ? {
        status: 'ready',
        images: [{ id: image, caption: 'Fern frond', source: 'publisher.example', width: 240, height: 160 }],
      } : { status: 'pending' } },
    });
  });
  await page.route(`${path}/images/${image}`, async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fallback();
    deliveries++;
    expect(await route.request().headerValue('authorization')).toMatch(/^Bearer /);
    return route.fulfill({
      headers,
      json: { data: { url: `https://synthetic.supabase.co/signed/fern?${deliveries}`, expires_at: new Date().toISOString() } },
    });
  });
  await page.route('https://synthetic.supabase.co/signed/fern?*', (route) => {
    const revision = new URL(route.request().url()).search;
    downloads.add(revision);
    if (revision === '?1') return route.fulfill({ status: 503 });
    return route.fulfill({
      contentType: 'image/png',
      body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aLuoAAAAASUVORK5CYII=', 'base64'),
    });
  });
  await page.goto('/');
  await page.getByLabel('Message', { exact: true }).fill('Show fern photos');
  await page.getByRole('button', { name: 'Send ↑', exact: true }).click();
  await expect(page.getByText(/Synthetic answer with/)).toBeVisible();
  f.setRunOutput('3', {
    content: 'Image gallery: Fern photos',
    ui: { version: 1, blocks: [
      { id: 'widget-0', type: 'image_gallery', props: { title: 'Fern photos', gallery_id: gallery } },
      { id: 'widget-1', type: 'image_gallery', props: { title: 'Unavailable gallery', gallery_id: null } },
    ] },
  }, true);
  await page.reload();
  await expect(page.getByText('Finding images…')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Fern photos', level: 2 })).toBeVisible();
  await expect(page.getByText('Image gallery unavailable.')).toBeVisible();
  ready = true;
  const show = page.getByRole('button', { name: 'Show images' });
  await expect(show).toBeVisible();
  expect(deliveries).toBe(0);
  expect(downloads.size).toBe(0);
  await show.click();
  const hide = page.getByRole('button', { name: 'Hide images' });
  await expect(hide).toBeFocused();
  await expect(hide).toHaveAttribute('aria-expanded', 'true');
  await page.getByRole('button', { name: 'Retry image' }).click();
  await expect(page.getByRole('img', { name: 'Fern frond' })).toBeVisible();
  await expect(page.getByText('Loading image…')).toHaveCount(0);
  await expect(page.getByText('Source: publisher.example')).toBeVisible();
  expect([...downloads]).toEqual(['?1', '?2']);
  const refresh = async (status: number) => {
    galleryError = status;
    await expect.poll(async () => {
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })));
      return deliveredError;
    }).toBe(status);
    await page.evaluate(() => new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    ));
  };
  await refresh(503);
  await expect(page.getByRole('img', { name: 'Fern frond' })).toBeVisible();
  expect(deliveries).toBe(2);
  await refresh(403);
  await expect(page.getByText('Image gallery unavailable.')).toHaveCount(2);
  await expect(page.getByRole('img', { name: 'Fern frond' })).toHaveCount(0);
  galleryError = 0;
  await page.reload();
  await expect(show).toBeVisible();
  expect(deliveries).toBe(2);
  await show.click();
  await expect(page.getByRole('img', { name: 'Fern frond' })).toBeVisible();
  expect(deliveries).toBe(3);
});

test('Generative UI blocks incompatible model submissions but allows reviewed Gmail drafts', async ({ context, page }) => {
  await seed(context);
  const f = await fixture(page);
  f.setCompletedWidget({
    version: 1, blocks: [{
      id: 'widget-0',
      type: 'interactive',
      props: {
        title: 'Synthetic Gmail action',
        summary: 'The draft stays unsent.',
        state: [],
        nodes: [{
          id: 'follow_up', type: 'submit', label: 'Review follow-up', prompt: 'Summarize this form', fields: [],
        }, {
          id: 'review', type: 'create_mail_draft',
          args: { to: [{ address: 'synthetic@example.test' }], subject: 'Draft subject', body_text: 'Draft body' },
        }],
      },
    }],
  }, false);
  await page.goto(`/chat/${chatId}`);
  await page.getByRole('button', { name: 'Review follow-up' }).click();
  const toolError = page.getByText('This model does not support the selected tools. Choose another model or turn off tools.', { exact: true });
  await expect(toolError).toHaveCount(2);
  await expect(page.getByRole('button', { name: 'Send message', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(toolError).toHaveCount(1);
  await page.getByRole('button', { name: 'Review Gmail draft' }).click();
  await expect(page.getByText(/"subject": "Draft subject"/)).toBeVisible();
  expect(f.submissions).toHaveLength(0);
  const submission = page.waitForRequest((req) => req.method() === 'POST' && /\/messages$/.test(req.url()));
  await page.getByRole('button', { name: 'Request Gmail approval' }).click();
  const request = await submission;
  expect(request.headers().authorization).toMatch(/^Bearer /);
  expect(request.headers()['idempotency-key']).toBeTruthy();
  expect(request.postDataJSON()).toEqual({
    client_message_id: expect.any(String),
    text: '',
    file_ids: [],
    widget_action: { message_id: assistantId, block_id: 'widget-0', action_id: 'review' },
  });
});

test('a Generative UI calculator updates locally and restores values on reload', async ({ context, page }) => {
  await seed(context);
  const f = await fixture(page);
  await page.goto('/');
  await page.getByLabel('Message', { exact: true }).fill('Build a calculator');
  await page.getByRole('button', { name: 'Send ↑', exact: true }).click();
  await expect(page.getByText(/Synthetic answer with/)).toBeVisible();
  f.setRunOutput('3', {
    content: calculator.summary,
    ui: { version: 1, blocks: [{
      id: 'widget-0', type: 'interactive', props: {
        ...calculator,
        state: [
          ...calculator.state.map((field) => field.key === 'price' ? { ...field, max: 27 } : field),
          { key: 'show_notes', type: 'boolean', initial: true },
        ],
        nodes: [
          ...calculator.nodes.map((node) => node.type === 'chart' ? {
          ...node,
          style: 'line',
          points: [
            node.points[0],
            { label: 'Unavailable', value: [
              { type: 'literal', value: 1 }, { type: 'literal', value: 0 }, { type: 'op', op: '/' },
            ] },
            ...node.points.slice(1),
          ],
          } : node.type === 'data_table' ? {
            ...node,
            rows: [...node.rows, ['[literal](https://example.test/) | <b>safe</b>', 'A/B/C/D/E/F/G/H/I/J/K/L/M/N/O/P']],
          } : node.id === 'assumptions' ? {
            ...node,
            when: [{ type: 'read', key: 'show_notes' }],
          } : node),
          {
            id: 'hide_notes', parent: 'assumptions', type: 'button', label: 'Hide assumptions',
            set: [{ key: 'show_notes', value: [{ type: 'literal', value: false }] }],
          },
          {
            id: 'show_notes', parent: 'costs', type: 'button', label: 'Show assumptions',
            set: [{ key: 'show_notes', value: [{ type: 'literal', value: true }] }],
          },
        ],
      },
    }] },
  }, true);
  await page.reload();
  const total = page.getByTestId('widget-value-estimate');
  const quantity = page.getByRole('slider', { name: 'Quantity' });
  const price = page.getByRole('slider', { name: 'Unit price' });
  await expect(total).toHaveText('20 USD');
  await quantity.press('ArrowRight');
  await price.press('ArrowRight');
  await expect(total).toHaveText('45 USD');
  await expect(page.getByTestId('widget-chart').getByText('Total: 45')).toBeVisible();
  await expect(page.getByTestId('widget-chart').getByText('Unavailable: —')).toBeVisible();
  await expect(page.getByTestId('widget-chart').locator('svg circle')).toHaveCount(2);
  await price.press('End');
  await expect(total).toHaveText('81 USD');
  await page.reload();
  await expect(total).toHaveText('81 USD');
  await expect(price).toHaveAttribute('aria-valuetext', '27');
  await price.press('ArrowLeft');
  await expect(total).toHaveText('75 USD');
  await page.getByRole('button', { name: 'Reset calculator' }).click();
  await expect(total).toHaveText('20 USD');
  const exact = page.getByRole('textbox', { name: 'Service fee' });
  const budget = page.getByRole('combobox', { name: 'Budget' });
  const breakdown = page.getByRole('table', { name: 'Cost breakdown' });
  await expect(breakdown.getByRole('cell', { name: '[literal](https://example.test/) | <b>safe</b>', exact: true })).toBeVisible();
  await expect(breakdown.getByRole('link')).toHaveCount(0);
  await expect(breakdown.getByRole('cell', { name: 'A/B/C/D/E/F/G/H/I/J/K/L/M/N/O/P', exact: true })).toHaveCSS('width', '245px');
  const scroller = page.getByLabel('Scrollable table').filter({ has: breakdown });
  await expect(scroller).toHaveAttribute('tabindex', '0');
  await scroller.focus();
  await expect(scroller).toBeFocused();
  await scroller.press('ArrowRight');
  await expect.poll(() => scroller.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
  await exact.fill('101');
  await exact.press('Enter');
  await expect(page.getByText('Enter a number from 0 to 100.')).toBeVisible();
  await expect(total).toHaveText('20 USD');
  await page.getByRole('button', { name: 'Reset calculator' }).click();
  await expect(page.getByText('Enter a number from 0 to 100.')).toHaveCount(0);
  await expect(exact).toHaveValue('0');
  await exact.fill('45,5');
  await exact.press('Tab');
  await expect(total).toHaveText('65.5 USD');
  await expect(page.getByText('Above budget.', { exact: true })).toBeVisible();
  await budget.selectOption('100');
  await expect(page.getByText('Above budget.', { exact: true })).toHaveCount(0);
  await expect(page.getByTestId('widget-chart').getByText('Budget: 100')).toBeVisible();
  await expect(breakdown.getByRole('row', { name: 'Budget 100' })).toBeVisible();
  await expect(breakdown.getByRole('row', { name: 'Total 65.5' })).toBeVisible();
  const tabs = page.getByRole('tablist', { name: 'Estimate details' });
  const costs = tabs.getByRole('tab', { name: 'Breakdown' });
  const assumptions = tabs.getByRole('tab', { name: 'Assumptions' });
  await costs.press('ArrowRight');
  await expect(assumptions).toBeFocused();
  await expect(assumptions).toHaveAttribute('aria-selected', 'true');
  await expect(breakdown).toBeHidden();
  const formula = page.getByRole('button', { name: 'Formula', exact: true });
  await expect(formula).toHaveAttribute('aria-expanded', 'false');
  await formula.press('Enter');
  await expect(formula).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('region', { name: 'Formula' })).toContainText('Multiply the quantity');
  await assumptions.press('Home');
  await expect(costs).toBeFocused();
  await expect(breakdown.getByRole('row', { name: 'Total 65.5' })).toBeVisible();
  await costs.press('End');
  await expect(formula).toHaveAttribute('aria-expanded', 'true');
  await formula.click();
  await expect(page.getByRole('region', { name: 'Formula' })).toBeHidden();
  await page.getByRole('button', { name: 'Hide assumptions' }).press('Enter');
  await expect(assumptions).toHaveCount(0);
  await expect(costs).toBeFocused();
  await expect(costs).toHaveAttribute('aria-selected', 'true');
  const restoreNotes = page.getByRole('button', { name: 'Show assumptions' });
  await restoreNotes.press('Enter');
  await expect(assumptions).toHaveAttribute('aria-selected', 'false');
  await expect(costs).toHaveAttribute('aria-selected', 'true');
  await expect(restoreNotes).toBeFocused();
  await page.reload();
  await expect(exact).toHaveValue('45.5');
  await expect(budget).toHaveValue('100');
  expect(f.submissions).toHaveLength(1);
});

test('deleting a conversation removes its interactive state before the list refresh', async ({ context, page }) => {
  await seed(context);
  const f = await fixture(page);
  let deleted = false;
  let releaseRefresh = () => {};
  const refresh = new Promise<void>((resolve) => { releaseRefresh = resolve; });
  await page.route('http://localhost:3001/v1/conversations**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === `/v1/conversations/${chatId}` && request.method() === 'DELETE') {
      deleted = true;
      return route.fulfill({ json: { data: {} } });
    }
    if (deleted && path === '/v1/conversations' && request.method() === 'GET') {
      await refresh;
      return route.fulfill({ json: { data: [], next_cursor: null } });
    }
    return route.fallback();
  });
  await page.goto('/');
  await page.getByLabel('Message', { exact: true }).fill('Build a calculator');
  await page.getByRole('button', { name: 'Send ↑', exact: true }).click();
  await expect(page.getByText(/Synthetic answer with/)).toBeVisible();
  f.setRunOutput('3', {
    content: calculator.summary,
    ui: { version: 1, blocks: [{ id: 'widget-0', type: 'interactive', props: calculator }] },
  }, true);
  await page.reload();
  await page.getByRole('slider', { name: 'Quantity' }).press('ArrowRight');
  const stored = () => page.evaluate((id) => sessionStorage.getItem(`generative-ui:${id}`), owner);
  await expect.poll(stored).toContain(chatId);
  await page.getByRole('button', { name: 'Conversation menu' }).click();
  await page.getByRole('button', { name: 'Delete conversation', exact: true }).click();
  try {
    await page.getByRole('dialog').getByRole('button', { name: 'Delete conversation', exact: true }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole('slider', { name: 'Quantity' })).toHaveCount(0);
    await expect.poll(async () => (await stored())?.includes(chatId) ?? false).toBe(false);
  } finally {
    releaseRefresh();
  }
});

test('the Generative UI vector has a visible description and only trusted SVG shapes', async ({ context, page }) => {
  await seed(context);
  await fixture(page);
  await page.goto('/ui-playground');
  const vector = page.getByTestId('generative-ui-diagram-vector');
  await expect(vector.getByRole('heading', { name: 'Mountain sunrise', level: 2 })).toBeVisible();
  await expect(
    vector.getByText('The sun rises behind two peaks above a horizontal trail.'),
  ).toBeVisible();
  const svg = vector.locator('svg');
  await expect(svg).toBeVisible();
  await expect(svg).toHaveAttribute('aria-hidden', 'true');
  await expect(svg.locator('rect')).toHaveCount(1);
  await expect(svg.locator('circle')).toHaveCount(1);
  await expect(svg.locator('path')).toHaveCount(3);
  await expect(svg.locator('image, foreignObject, use, script, a')).toHaveCount(0);
});

test('the Generative UI playground previews actions without sending a request', async ({ context, page }) => {
  await seed(context);
  const f = await fixture(page);
  await page.goto('/ui-playground');
  await page.getByRole('textbox', { name: 'Demo note' }).fill('For the demo only');
  await page.getByRole('button', { name: 'Review demo note' }).click();
  await expect(page.getByText(/"note": "For the demo only"/)).toBeVisible();
  await page.getByRole('button', { name: 'Send message', exact: true }).click();
  await expect(page.getByText('Demo confirmed locally. No request was sent.')).toBeVisible();
  await page.getByRole('button', { name: 'Review Gmail draft' }).click();
  await expect(page.getByText(/demo@example.test/)).toBeVisible();
  await page.getByRole('button', { name: 'Request Gmail approval' }).click();
  expect(f.submissions).toHaveLength(0);
});

test('the Generative UI playground composes a simulator, quiz, checklist, and diagrams', async ({ context, page }, testInfo) => {
  await seed(context);
  await fixture(page);
  await page.goto('/ui-playground');
  const artifacts = page.getByTestId('generative-ui-developer');
  await expect(artifacts).toHaveCount(4);
  await expect(artifacts.nth(0)).toContainText('"status": "ready"');
  const diff = artifacts.nth(1);
  const removed = diff.getByText('-timeout = 5', { exact: true });
  const added = diff.getByText('+timeout = 10', { exact: true });
  await expect(removed).toBeVisible();
  await expect(added).toBeVisible();
  const removalColor = await removed.evaluate((element) => getComputedStyle(element).color);
  const additionColor = await added.evaluate((element) => getComputedStyle(element).color);
  await expect(diff.getByText('--- Old comment', { exact: true })).toHaveCSS('color', removalColor);
  await expect(diff.getByText('+++ New value', { exact: true })).toHaveCSS('color', additionColor);
  await expect(diff.getByText('--- a/config.sql', { exact: true })).not.toHaveCSS('color', removalColor);
  const terminal = artifacts.nth(2);
  const terminalSource = 'Example output:\n12 checks passed\n<ready> \n\n';
  expect(await terminal.getByTestId('code-source').textContent()).toBe(terminalSource);
  await expect(terminal.locator('ready')).toHaveCount(0);
  await expect(artifacts.getByRole('button', { name: 'Copy code' })).toHaveCount(3);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await terminal.getByRole('button', { name: 'Copy code' }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(terminalSource);
  const tree = page.getByTestId('generative-ui-file_tree');
  const src = tree.getByRole('button', { name: 'src' });
  const server = tree.getByRole('button', { name: 'server' });
  await expect(src).toHaveAttribute('aria-expanded', 'false');
  await expect(tree.getByText('README.md', { exact: true })).toBeVisible();
  await src.press('Enter');
  await expect(src).toHaveAttribute('aria-expanded', 'true');
  await expect(tree.getByText('assets/', { exact: true })).toBeVisible();
  await expect(tree.getByText('router.ts', { exact: true })).toBeHidden();
  await server.click();
  await expect(tree.getByText('router.ts', { exact: true })).toBeVisible();
  await src.click();
  await expect(tree.getByText('router.ts', { exact: true })).toBeHidden();
  const editor = page.getByRole('textbox', { name: 'Edit code' });
  const reset = page.getByRole('button', { name: 'Reset draft' });
  const edited = '<script>literal</script>\nconst timeout = 10;\n';
  await expect(reset).toBeDisabled();
  await editor.fill(edited);
  await expect(editor).toHaveValue(edited);
  await page.getByRole('button', { name: 'Copy draft' }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(edited);
  await reset.click();
  await expect(editor).toHaveValue('const timeout = 5;');
  await expect(page.getByRole('heading', { name: 'Release guide', level: 2 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Before publishing', level: 3 })).toBeVisible();
  await expect(page.getByText('Verify the candidate', { exact: true })).toHaveCSS('font-weight', '700');
  const steps = page.getByRole('list').filter({ hasText: 'Review the release notes.' });
  expect(await steps.evaluate((element) => element.tagName)).toBe('OL');
  await expect(steps.getByRole('listitem')).toHaveCount(2);
  await expect(page.getByText('<ready>', { exact: true })).toBeVisible();
  await expect(page.locator('ready')).toHaveCount(0);
  const recovery = page.getByRole('switch', { name: 'Show recovery note' });
  const note = page.getByText('Example recovery note.', { exact: true });
  await expect(note).toBeHidden();
  await recovery.click();
  await expect(note).toBeVisible();
  await expect(page.getByText('If validation fails, restore the previous release.')).toHaveCSS('font-style', 'italic');
  const briefTitle = page.getByRole('textbox', { name: 'Brief title' });
  const briefNote = page.getByRole('textbox', { name: 'Brief note' });
  const titleHint = page.getByText('Add a title to identify your brief.');
  const noteLength = page.getByTestId('widget-value-note_length');
  await expect(titleHint).toBeVisible();
  await expect(briefTitle).toHaveAttribute('maxlength', '40');
  await expect(briefNote).toHaveAttribute('maxlength', '160');
  await briefTitle.fill('Private draft title');
  const noteText = ' one\n<ready> ';
  await briefNote.fill(noteText);
  await expect(briefNote).toHaveValue(noteText);
  const briefPreview = page.getByRole('table', { name: 'Brief preview' });
  const previewCell = briefPreview.getByRole('cell');
  await expect.poll(() => previewCell.textContent()).toBe(noteText);
  await expect(previewCell).toHaveCSS('white-space', 'pre-wrap');
  await expect(briefPreview.locator('ready')).toHaveCount(0);
  await expect(titleHint).toBeHidden();
  await expect(noteLength).toHaveText(String(noteText.length));
  const previousInput = await briefNote.elementHandle();
  await page.getByRole('button', { name: 'Reset brief' }).click();
  await expect(briefNote).toHaveValue('');
  expect(await previousInput.evaluate((element) => element.isConnected)).toBe(false);
  await previousInput.dispose();
  await expect(briefTitle).toHaveValue('');
  await expect(noteLength).toHaveText('0');
  await expect(titleHint).toBeVisible();
  const pickup = page.getByRole('button', { name: /^Pickup date:/ });
  const pickupWindow = page.getByRole('combobox', { name: 'Pickup window' });
  const reminder = page.getByRole('checkbox', { name: 'Show pickup reminder' });
  await pickupWindow.selectOption({ label: 'Afternoon' });
  await expect(page.getByTestId('widget-value-pickup_time')).toHaveText('14');
  await reminder.press('Space');
  await expect(reminder).toBeChecked();
  await expect(page.getByText('Bring the order confirmation.', { exact: true })).toBeVisible();
  await pickup.press('Enter');
  await expect(pickup).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('button', { name: 'Previous month' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Monday, February 26, 2024' })).toBeDisabled();
  const leapDay = page.getByRole('button', { name: 'Thursday, February 29, 2024' });
  await leapDay.click();
  await expect(leapDay).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('widget-value-pickup_summary')).toHaveText('2024-02-29');
  await page.getByRole('button', { name: 'Next month' }).click();
  await expect(page.getByText('March 2024', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Next month' })).toBeDisabled();
  await page.getByRole('button', { name: 'Reset pickup' }).click();
  await expect(pickup).toHaveAttribute('aria-expanded', 'false');
  await expect(pickupWindow).toHaveValue('9');
  await expect(reminder).not.toBeChecked();
  const handoverSteps = page.getByRole('list', { name: 'Handover steps' });
  const currentStep = handoverSteps.locator('[aria-current="step"]');
  const handoverFacts = page.getByRole('table', { name: 'Release facts' });
  await expect(page.getByRole('heading', { name: 'Release facts', level: 3 })).toBeVisible();
  const handoverBadge = page.getByText('Ready for verification', { exact: true });
  await expect(currentStep).toContainText('Stage package');
  await expect(handoverBadge).toBeHidden();
  await page.getByRole('slider', { name: 'Handover step' }).press('End');
  await expect(currentStep).toContainText('Verify release');
  await expect(handoverSteps.getByText('Complete', { exact: true })).toHaveCount(2);
  await expect(handoverFacts.getByRole('row').filter({ hasText: 'Phase' })).toContainText('3');
  await expect(handoverBadge).toBeVisible();
  await expect(page.getByRole('list', { name: 'Release history' })).toContainText('09:15 UTC');
  await editor.fill(edited);
  await page.reload();
  await expect(editor).toHaveValue('const timeout = 5;');
  await expect(page.getByTestId('widget-group-overview')).toHaveCSS(
    'flex-direction',
    testInfo.project.name === 'desktop' ? 'row' : 'column',
  );
  const scatter = page.getByTestId('widget-chart').filter({ hasText: 'Quantity (x) and cost in USD (y)' });
  const dots = scatter.locator('svg circle');
  await expect(dots).toHaveCount(2);
  const reference = dots.nth(1);
  const previousReferenceX = Number(await reference.getAttribute('cx'));
  const previousReferenceY = Number(await reference.getAttribute('cy'));
  await expect(scatter.getByText('Estimate: x 2, y 20')).toBeVisible();
  await page.getByRole('slider', { name: 'Order size' }).press('ArrowRight');
  await expect(scatter.getByText('Estimate: x 3, y 30')).toBeVisible();
  expect(Number(await reference.getAttribute('cx'))).toBeLessThan(previousReferenceX);
  expect(Number(await reference.getAttribute('cy'))).toBeGreaterThan(previousReferenceY);
  const pie = page.getByTestId('widget-chart').filter({ hasText: 'Monday request share' });
  const heat = page.getByRole('table', { name: 'Daily request volume' });
  const apiMonday = heat.getByRole('row').filter({ hasText: 'API' }).getByRole('cell').first();
  const shade = apiMonday.locator('[aria-hidden="true"]');
  const volume = page.getByRole('slider', { name: 'Monday API requests' });
  const slice = pie.locator('svg path').first();
  await expect(slice).toHaveAttribute('d', /A 60 60 .*A 60 60 /);
  await expect(pie.getByText('API: 2 (50%)')).toBeVisible();
  await expect(apiMonday).toHaveText('2');
  await expect(shade).toHaveCSS('position', 'absolute');
  await expect(shade).toHaveCSS('opacity', '0.1');
  await expect(heat.getByRole('row').filter({ hasText: 'Worker' }).getByRole('cell').last()).toHaveText('—');
  const previousSlice = await slice.getAttribute('d');
  await volume.press('End');
  await expect(pie.getByText('API: 8 (80%)')).toBeVisible();
  expect(await slice.getAttribute('d')).not.toBe(previousSlice);
  await expect(apiMonday).toHaveText('8');
  await expect(shade).toHaveCSS('opacity', '0.38');
  await volume.press('Home');
  await expect(pie.locator('svg circle')).toHaveCount(1);
  await expect(pie.getByText('API: 0 (0%)')).toBeVisible();
  await expect(apiMonday).toHaveText('0');
  const start = page.getByRole('button', { name: 'Start job' });
  const stop = page.getByRole('button', { name: 'Stop job' });
  await expect(stop).toBeDisabled();
  await start.click();
  await expect(start).toBeDisabled();
  await expect(page.getByText('Running', { exact: true })).toBeVisible();
  await stop.click();
  await expect(page.getByText('Stop job', { exact: true })).toHaveCount(2);
  await page.getByRole('button', { name: '7', exact: true }).click();
  await expect(page.getByTestId('widget-value-score')).toHaveText('1 / 1');
  await expect(page.getByText(/7 has no divisors/)).toBeVisible();
  await page.getByRole('switch', { name: 'Run tests' }).click();
  await expect(page.getByTestId('widget-value-progress')).toHaveText('1 / 2');
  await expect(page.getByRole('progressbar', { name: 'Completion' })).toHaveAttribute('aria-valuenow', '1');
  const prices = page.getByTestId('widget-value-monthly_price');
  const archived = page.getByRole('switch', { name: 'Show archived plans' });
  const current = page.getByRole('switch', { name: 'Show current plans' });
  const repeatStatus = page.getByTestId('widget-repeat-status');
  await expect(repeatStatus).toHaveAttribute('aria-live', 'polite');
  await expect(repeatStatus).toHaveText('');
  await expect(prices).toHaveText(['18 USD', '30 USD']);
  await expect(page.getByText('Legacy plan', { exact: true })).toBeHidden();
  await page.getByRole('slider', { name: 'Seat count' }).press('ArrowRight');
  await expect(prices).toHaveText(['27 USD', '45 USD']);
  await archived.click();
  await expect(page.getByText('Legacy plan', { exact: true })).toBeVisible();
  await expect(prices).toHaveText(['27 USD', '45 USD', '18 USD']);
  await archived.click();
  await expect(prices).toHaveText(['27 USD', '45 USD']);
  await current.click();
  await expect(prices).toHaveCount(0);
  await expect(repeatStatus).toHaveText('No matching items.');
  await expect(current).toBeFocused();
  await current.click();
  await expect(prices).toHaveText(['27 USD', '45 USD']);
  await expect(repeatStatus).toHaveText('');
  const architecture = page.getByTestId('generative-ui-diagram-architecture');
  const sequence = page.getByTestId('generative-ui-diagram-sequence');
  await expect(architecture.getByText('API', { exact: true })).toBeVisible();
  await expect(architecture.getByText('Nodes: Client, API, Store', { exact: true })).toHaveCount(0);
  const details = architecture.getByRole('button', { name: 'Show diagram details' });
  await details.click();
  await expect(architecture.getByText('API → Store', { exact: true })).toBeVisible();
  await expect(architecture.getByText('Nodes: Client, API, Store', { exact: true })).toBeVisible();
  const collapse = architecture.getByRole('button', { name: 'Hide diagram details' });
  await expect(collapse).toBeFocused();
  await collapse.click();
  await expect(architecture.getByText('Nodes: Client, API, Store', { exact: true })).toHaveCount(0);
  await sequence.getByRole('button', { name: 'Show diagram details' }).click();
  await expect(sequence.getByText('1. Client → API: Query', { exact: true })).toBeVisible();
  await expect(sequence.locator('svg path')).toHaveCount(7);
});

test('a branching Generative UI diagram wraps long labels in the chat', async ({ context, page }) => {
  await seed(context);
  const f = await fixture(page);
  const runtime = 'Исполняющая среда Java Card';
  f.setCompletedWidget({
    version: 1, blocks: [{
      type: 'diagram', id: 'card-layers', props: {
        kind: 'architecture', title: 'Слои смарт-карты',
        nodes: [
          { id: 'applet', label: 'Апплет' },
          { id: 'api', label: 'Java Card API' },
          { id: 'runtime', label: runtime },
        ],
        edges: [
          { from: 'applet', to: 'api', label: 'Вызовы API' },
          { from: 'applet', to: 'runtime', label: 'Управление жизненным циклом' },
          { from: 'api', to: 'api', label: 'Локальный вызов' },
          { from: 'api', to: 'runtime', label: 'Обращение к среде' },
        ],
      },
    }],
  });
  await page.goto(`/chat/${chatId}`);
  const graph = page.getByTestId('generative-ui-diagram-architecture');
  const label = graph.getByText(runtime, { exact: true });
  await expect(label).toBeVisible();
  expect(await label.evaluate((node) =>
    node.clientHeight > 17 && node.clientHeight === node.scrollHeight,
  )).toBe(true);
  const markers = graph.locator('svg circle');
  await expect(markers).toHaveCount(4);
  const distance = await markers.evaluateAll((circles) => {
    const [loop, link] = circles.slice(2);
    if (!loop || !link) return 0;
    return Math.hypot(
      Number(loop.getAttribute('cx')) - Number(link.getAttribute('cx')),
      Number(loop.getAttribute('cy')) - Number(link.getAttribute('cy')),
    );
  });
  expect(distance).toBeGreaterThanOrEqual(18);
  await graph.getByRole('button', { name: 'Show diagram details' }).click();
  await expect(graph.getByText(`2. Апплет → ${runtime}: Управление жизненным циклом`)).toBeVisible();
});

test('conversation sidebar collapses on desktop and opens as an edge drawer on mobile', async ({
  context,
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await seed(context);
  await fixture(page);
  await page.goto('/');
  const modelButton = page.getByRole('button', { name: 'Choose model', exact: true });
  const desktop = test.info().project.name === 'desktop';
  await expect(modelButton).toHaveCSS('padding-left', desktop ? '10px' : '15px');
  await expect(modelButton).toHaveCSS('padding-right', desktop ? '10px' : '9px');
  if (test.info().project.name === 'desktop') {
    const sidebar = page.getByTestId('conversation-sidebar');
    await expect(sidebar).toBeVisible();
    await expect(sidebar).toHaveCSS('background-color', 'rgb(17, 17, 17)');
    await expect(sidebar).toHaveCSS('border-right-color', 'rgb(34, 34, 34)');
    const nav = sidebar.getByRole('button', { name: 'New conversation', exact: true });
    await expect(nav).toHaveCSS('transition-duration', '0.15s');
    await nav.hover();
    await expect(nav).toHaveCSS('background-color', 'rgb(32, 32, 32)');
    await expect(sidebar).toHaveCSS('transition-duration', '0.22s');
    for (let toggle = 0; toggle < 3; toggle++) {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await expect(sidebar).toHaveCSS('transition-duration', '0s');
      await expect(nav).toHaveCSS('transition-duration', '0s');
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await expect(sidebar).toHaveCSS('transition-duration', '0.22s');
      await expect(nav).toHaveCSS('transition-duration', '0.15s');
    }
    await expect.poll(async () => (await sidebar.boundingBox())!.width).toBe(260);
    await page.getByRole('button', { name: 'Collapse conversation sidebar' }).click();
    await expect.poll(async () => (await sidebar.boundingBox())!.width).toBe(52);
    const expand = page.getByRole('button', { name: 'Expand conversation sidebar' });
    const widths = await expand.evaluate(async (button) => {
      const column = document.querySelector('[data-testid="chat-home"]')!;
      const widths = new Set([column.clientWidth]);
      button.click();
      const start = performance.now();
      do {
        await new Promise(requestAnimationFrame);
        widths.add(column.clientWidth);
      } while (performance.now() - start < 300);
      return [...widths];
    });
    expect(widths).toHaveLength(2);
    await expect.poll(async () => (await sidebar.boundingBox())!.width).toBe(260);
    await page.getByRole('button', { name: 'Search conversation history' }).click();
    const searchModal = page.getByTestId('search-modal');
    await expect(searchModal).toBeVisible();
    await expect(searchModal.getByLabel('Search chats and messages', { exact: true })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(searchModal).toHaveCount(0);
    await page.screenshot({
      path: test.info().outputPath('sidebar-desktop.png'),
      animations: 'disabled',
    });
    await page.emulateMedia({ colorScheme: 'light' });
    await expect(sidebar).toHaveCSS('background-color', 'rgb(247, 247, 248)');
    await page.screenshot({
      path: test.info().outputPath('sidebar-light.png'),
      animations: 'disabled',
    });
  } else {
    await expect(page.getByTestId('conversation-drawer')).toBeHidden();
    await page.getByRole('button', { name: 'Open conversation history' }).click();
    const drawer = page.getByTestId('conversation-drawer');
    await expect(drawer).toBeVisible();
    await expect(drawer).toHaveCSS('background-color', 'rgb(17, 17, 17)');
    await expect.poll(async () => Math.round((await drawer.boundingBox())!.x)).toBe(0);
    const box = (await drawer.boundingBox())!;
    expect(box.x).toBe(0);
    expect(box.y).toBe(0);
    expect(box.width).toBe(300);
    expect(box.height).toBe(page.viewportSize()!.height);
    await expect(page.getByText('Conversations', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Close conversation history' })).toHaveCount(1);
    await page.screenshot({
      path: test.info().outputPath('sidebar-mobile.png'),
      animations: 'disabled',
    });
    await page.emulateMedia({ colorScheme: 'light' });
    await expect(drawer).toHaveCSS('background-color', 'rgb(247, 247, 248)');
    await page.screenshot({
      path: test.info().outputPath('sidebar-mobile-light.png'),
      animations: 'disabled',
    });
    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
    await page.getByRole('button', { name: 'Open conversation history' }).click();
    await page.mouse.click(page.viewportSize()!.width - 10, 120);
    await expect(drawer).toBeHidden();
    await page.getByRole('button', { name: 'Open conversation history' }).click();
    await drawer.getByRole('button', { name: 'New conversation', exact: true }).click();
    await expect(drawer).toBeHidden();
    await expect(page.getByRole('button', { name: 'Choose model' })).toBeVisible();
  }
});

test('a user attaches a photo and a Word file from the start screen and asks about both', async ({
  context,
  page,
}) => {
  await seed(context);
  const f = await fixture(page);
  await page.route('https://synthetic.supabase.co/preview.png', (route) =>
    route.fulfill({
      contentType: 'image/png',
      body: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j0O0AAAAASUVORK5CYII=',
        'base64',
      ),
    }),
  );
  await page.goto('/');
  await expect(page.getByText(/What are we doing today/)).toBeVisible();
  await page.getByRole('button', { name: 'Choose model' }).click();
  await page.getByRole('button', { name: /Synthetic Model Tools supported/ }).click();
  for (const input of [
    {
      name: 'synthetic.png',
      mimeType: 'image/png',
      buffer: Buffer.from('synthetic browser file; decoder covered by integration tests'),
    },
    {
      name: 'budget.docx',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      buffer: Buffer.from('synthetic browser Word file'),
    },
  ]) {
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Attach photos or files' }).click();
    await (await chooser).setFiles(input);
    await expect(page.getByText(input.name, { exact: true })).toBeVisible();
  }
  await expect(page.getByRole('img', { name: 'synthetic.png' })).toBeVisible();
  await page
    .getByLabel('Message', { exact: true })
    .fill('Compare this photo with the Word document.');
  await page.screenshot({
    path: test.info().outputPath('attachments-composer.png'),
    animations: 'disabled',
  });
  const send = page.getByRole('button', { name: 'Send ↑', exact: true });
  const box = (await send.boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  await send.click();
  await expect(page.getByText(/Synthetic answer with/)).toBeVisible();
  expect(f.submissions).toHaveLength(1);
  expect((f.submissions[0]!.body as { file_ids: string[] }).file_ids).toHaveLength(2);
});

test('loading indicator and composer honor reduced motion', async ({ context, page }) => {
  await seed(context);
  await fixture(page);
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('http://localhost:3001/v1/models**', async (route) => {
    await pending;
    await route.fallback();
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Choose model' }).click();
  const spinner = page.getByRole('progressbar', { name: 'Loading models' });
  await expect(spinner).toBeVisible();
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });
  expect(
    await spinner
      .getByTestId('chatgpt-spinner-ring')
      .evaluate((el) => parseFloat(getComputedStyle(el).animationDuration)),
  ).toBeLessThan(0.001);
  await page.screenshot({
    path: test.info().outputPath('chatgpt-loader.png'),
    animations: 'disabled',
  });
  release();
  await expect(spinner).toHaveCount(0);
  await page.getByRole('button', { name: 'Close dialog', exact: true }).last().click();
  await page.getByLabel('Message', { exact: true }).focus();
  await page.screenshot({
    path: test.info().outputPath('composer-focused.png'),
    animations: 'disabled',
  });
});

test('Markdown preserves table columns, alignment and nested numbered lists', async ({
  context,
  page,
}) => {
  await seed(context);
  await fixture(
    page,
    `### gRPC vs REST (JSON)

| Characteristic | gRPC | REST |
| :--- | :---: | ---: |
| **Data format** | Binary (Protobuf) | Text (JSON, XML) |
| Protocol | HTTP/2 | HTTP/1.1 or HTTP/2 |
| Contract | Strict (\`.proto\`) | OpenAPI optional |

3. Third item
   - Nested detail
4. Fourth item

> A quoted paragraph.

[Unsafe link](javascript:alert(1))

\`inline code\`

\`\`\`ts
const safe = true;
\`\`\`
`,
  );
  await page.goto('/');
  await page.getByLabel('Message', { exact: true }).fill('Show a formatted comparison');
  await page.getByRole('button', { name: 'Send ↑', exact: true }).click();
  const table = page.getByRole('table', { name: 'Response table' });
  await expect(table).toBeVisible();
  await expect(table.getByRole('row')).toHaveCount(4);
  await expect(table.getByRole('columnheader')).toHaveCount(3);
  await expect(table.getByRole('cell')).toHaveCount(9);
  await expect
    .poll(async () => {
      const f = (await table.getByRole('cell', { name: 'Data format', exact: true }).boundingBox())!;
      const b = (await table
        .getByRole('cell', { name: 'Binary (Protobuf)', exact: true })
        .boundingBox())!;
      return Math.abs(b.y - f.y);
    })
    .toBeLessThan(2);
  const format = await table.getByRole('cell', { name: 'Data format', exact: true }).boundingBox();
  const binary = await table
    .getByRole('cell', { name: 'Binary (Protobuf)', exact: true })
    .boundingBox();
  expect(binary!.x).toBeGreaterThan(format!.x);
  await expect(
    table.getByRole('columnheader', { name: 'REST', exact: true }).locator('div').last(),
  ).toHaveCSS('text-align', 'right');
  await expect(page.getByText('3.', { exact: true })).toBeVisible();
  await expect(page.getByText('4.', { exact: true })).toBeVisible();
  await expect(page.getByText('Nested detail', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Unsafe link' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Copy code', exact: true })).toBeVisible();
  await page.emulateMedia({ colorScheme: 'dark' });
  await table.scrollIntoViewIfNeeded();
  if (test.info().project.name === 'mobile-web') {
    const scrollable = page.getByLabel('Scrollable table', { exact: true });
    expect(await scrollable.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  }
  await page.screenshot({
    path: test.info().outputPath('markdown-table.png'),
    animations: 'disabled',
  });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
});

test('Russian auto locale and profile override persist on the ChatGPT home layout', async ({
  context,
  page,
}) => {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(error.message));
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'language', { get: () => 'ru-RU', configurable: true });
    Object.defineProperty(navigator, 'languages', {
      get: () => ['ru-RU', 'en-US'],
      configurable: true,
    });
  });
  await seed(context);
  await fixture(page, undefined, 'auto');
  await page.goto('/');
  await expect(page.getByText(/Что будем делать сегодня/)).toBeVisible();
  await expect(page.getByLabel('Сообщение', { exact: true })).toHaveAttribute(
    'placeholder',
    'Напишите сообщение',
  );
  await expect(page.locator('html')).toHaveAttribute('lang', 'ru');
  await page.goto('/settings');
  await expect(page.getByText('Язык', { exact: true })).toBeVisible();
  await page.getByRole('radio', { name: 'English', exact: true }).click();
  await expect(page.getByRole('radio', { name: 'English', exact: true })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await expect(page.getByText('Settings', { exact: true }).last()).toBeVisible();
  await page.goto('/settings');
  await expect(page.getByRole('radio', { name: 'English', exact: true })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await page.getByRole('radio', { name: 'Automatic', exact: true }).click();
  await expect(page.getByText('Настройки', { exact: true })).toBeVisible();
  await page.getByRole('radio', { name: 'English', exact: true }).click();
  await expect(page.getByRole('radio', { name: 'English', exact: true })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await page.getByRole('button', { name: 'Back to conversations', exact: true }).click();
  await expect(page.getByText(/What are we doing today/)).toBeVisible();
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.screenshot({ path: test.info().outputPath('chatgpt-home.png'), animations: 'disabled' });
});

async function openWorkspace(page: Page, name: string) {
  await page.getByRole('button', { name, exact: true }).last().click();
  await expect(page).toHaveURL(/workspace.*tab=projects/);
}

async function switchWorkspace(page: Page, name: string) {
  await expect(page.getByLabel('Workspace sections')).toHaveCount(0);
  const drawer = page.getByRole('button', { name: 'Open conversation history' });
  if (await drawer.isVisible()) await drawer.click();
  await page.getByRole('button', { name, exact: true }).last().click();
}

async function workspaceFixture(page: Page) {
  const projects: Record<string, unknown>[] = [];
  const documents: Record<string, unknown>[] = [];
  const schedules: Record<string, unknown>[] = [];
  const revisions: Record<string, unknown>[] = [];
  await page.route('http://localhost:3001/**', async (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname,
      method = req.method();
    const data = (value: unknown, status = 200) =>
      route.fulfill({
        status,
        json: { data: value },
        headers: { 'access-control-allow-origin': 'http://localhost:8092' },
      });
    if (method === 'OPTIONS') return route.fallback();
    if (path === '/v1/projects') {
      if (method === 'POST') {
        const p = {
          ...req.postDataJSON(),
          id: randomUUID(),
          version: 1,
          created_at: time,
          updated_at: time,
        };
        projects.push(p);
        return data(p, 201);
      }
      return data(projects);
    }
    if (path.startsWith('/v1/projects/') && path.endsWith('/files')) return data([]);
    if (path === '/v1/documents') {
      if (method === 'POST') {
        const d = {
          ...req.postDataJSON(),
          id: randomUUID(),
          version: 1,
          created_at: time,
          updated_at: time,
        };
        documents.push(d);
        revisions.push({ ...d });
        return data(d, 201);
      }
      return data(documents);
    }
    if (path.startsWith('/v1/documents/')) {
      const id = path.split('/')[3],
        doc = documents.find((d) => d.id === id);
      if (path.endsWith('/revisions')) return data(revisions.filter((v) => v.id === id).reverse());
      if (method === 'GET' && doc) return data(doc);
      if (method === 'PATCH' && doc) {
        Object.assign(doc, req.postDataJSON(), { version: Number(doc.version) + 1 });
        revisions.push({ ...doc });
        return data(doc);
      }
    }
    if (path === '/v1/schedules') {
      if (method === 'POST') {
        const s = {
          ...req.postDataJSON(),
          id: randomUUID(),
          paused: false,
          next_at: '2026-11-13T08:00:00Z',
          last_error: null,
          version: 1,
          created_at: time,
          updated_at: time,
        };
        schedules.push(s);
        return data(s, 201);
      }
      return data(schedules);
    }
    if (path.startsWith('/v1/schedules/') && method === 'PATCH') {
      const s = schedules.find((v) => v.id === path.split('/')[3]);
      Object.assign(s!, req.postDataJSON(), { version: Number(s!.version) + 1 });
      return data(s);
    }
    if (path === '/v1/notices')
      return data([
        {
          id: randomUUID(),
          title: 'Daily review: completed',
          conversation_id: chatId,
          read_at: null,
        },
      ]);
    if (path === '/v1/search/messages')
      return data([
        {
          id: userId,
          conversation_id: chatId,
          title: 'Synthetic question',
          snippet: 'A matching private phrase',
        },
      ]);
    if (path === '/v1/meetings/slots')
      return data({
        slots: [{ start: '2026-11-12T12:00:00Z', end: '2026-11-12T12:30:00Z' }],
        timezone: 'UTC',
      });
    if (path.endsWith('/estimate'))
      return data({
        input_tokens_estimated: 512,
        context_length: 32000,
        cost_usd_estimated: '0.001000000',
      });
    return route.fallback();
  });
  return { projects, documents, schedules };
}

test('workspace persists project memory, document versions and scheduled task pause', async ({
  context,
  page,
}, testInfo) => {
  await seed(context);
  await fixture(page);
  const f = await workspaceFixture(page);
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  if (testInfo.project.name === 'mobile-web') {
    await page.getByRole('button', { name: 'Open conversation history' }).click();
  }
  await openWorkspace(page, 'Projects');
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  await page.getByLabel('Project name', { exact: true }).fill('Synthetic career project');
  await page
    .getByLabel('Project memory', { exact: true })
    .fill('Goal: find a role. Decision: prioritize remote teams.');
  await page.getByRole('button', { name: 'Save project', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Synthetic career project', exact: true }),
  ).toBeVisible();
  expect(f.projects[0]?.memory).toContain('remote teams');
  await switchWorkspace(page, 'Library');
  await page.getByRole('button', { name: 'New document', exact: true }).click();
  await page.getByLabel('New document title', { exact: true }).fill('Synthetic plan');
  await page.getByRole('button', { name: 'Create document', exact: true }).click();
  await page
    .getByLabel('Document content', { exact: true })
    .fill('A preserved first paragraph.\n\nAn editable second paragraph.');
  await page.getByRole('button', { name: 'Save version', exact: true }).click();
  await expect(page.getByText('Document · version 2', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Versions', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Load version 1 into editor', exact: true }),
  ).toBeVisible();
  await switchWorkspace(page, 'Scheduled');
  await page.getByRole('button', { name: 'New scheduled task', exact: true }).click();
  await page.getByLabel('Scheduled task title', { exact: true }).fill('Synthetic daily review');
  await page
    .getByLabel('Scheduled task instruction', { exact: true })
    .fill('Prepare a summary of my day.');
  await page.getByRole('button', { name: 'Choose scheduled model', exact: true }).click();
  await page.getByRole('button', { name: /Synthetic Model Tools supported/ }).click();
  await page.getByRole('button', { name: 'Create scheduled task', exact: true }).click();
  await expect(page.getByText(/Synthetic daily review ·/)).toBeVisible();
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Resume', exact: true })).toBeVisible();
  expect(f.schedules[0]?.paused).toBe(true);
  expect(errors).toEqual([]);
  await page.screenshot({
    path: `/tmp/ai-chat-workspace-${testInfo.project.name}.png`,
    fullPage: true,
  });
});

test('response tools save a versioned document and prepare passage follow-ups without submission', async ({
  context,
  page,
}, testInfo) => {
  await seed(context);
  const base = await fixture(page, 'A detailed synthetic answer.');
  const f = await workspaceFixture(page);
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.getByRole('button', { name: 'Choose model', exact: true }).click();
  await page.getByRole('button', { name: /Synthetic Model Tools supported/ }).click();
  await page.getByLabel('Message', { exact: true }).fill('Synthetic question');
  await page.getByRole('button', { name: 'Send ↑', exact: true }).click();
  await expect(page.getByText('A detailed synthetic answer.', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'More message actions', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Work with response', exact: true }).click();
  await page.getByLabel('Selected response passage', { exact: true }).fill('synthetic answer');
  await page.getByRole('button', { name: 'Explain', exact: true }).click();
  await expect(page.getByLabel('Message', { exact: true })).toHaveValue(
    'Explain the following passage. Respond in the same language as the passage (not the language of this instruction):\n\nsynthetic answer',
  );
  expect(base.submissions).toHaveLength(1);
  await page.getByRole('button', { name: 'More message actions', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Save as document', exact: true }).click();
  await expect(page.getByTestId('document-editor')).toBeVisible();
  expect(f.documents).toHaveLength(1);
  expect(f.documents[0]?.content).toBe('A detailed synthetic answer.');
  await page.getByLabel('Document content', { exact: true }).fill('An edited saved result.');
  await page.getByRole('button', { name: 'Save version', exact: true }).click();
  await expect(page.getByText('Document · version 2', { exact: true })).toBeVisible();
  expect(base.submissions).toHaveLength(1);
  expect(errors).toEqual([]);
  await page.screenshot({
    path: `/tmp/ai-chat-document-${testInfo.project.name}.png`,
    fullPage: true,
  });
});

test('research citations open directly and meeting suggestions prepare an unsubmitted draft', async ({
  context,
  page,
}) => {
  await seed(context);
  const base = await fixture(page, 'A supported synthetic claim [S1].', 'en', [
    {
      citation_id: 'S1',
      kind: 'web',
      title: 'Synthetic reference',
      url: 'https://example.com/evidence',
      excerpt: 'This is the stored evidence passage.',
      retrieved_at: time,
    },
  ]);
  await workspaceFixture(page);
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Choose model', exact: true }).click();
  await page.getByRole('button', { name: /Synthetic Model Tools supported/ }).click();
  await page.getByLabel('Message', { exact: true }).fill('Synthetic research');
  await page.getByRole('button', { name: 'Send ↑', exact: true }).click();
  await context.route('https://example.com/**', (route) => route.fulfill({ body: 'Source' }));
  const opened = context.waitForEvent('page');
  await page.getByRole('link', { name: 'Source 1', exact: true }).click();
  const tab = await opened;
  await expect(tab).toHaveURL('https://example.com/evidence');
  await tab.close();
  await page.getByRole('button', { name: 'Conversation menu', exact: true }).click();
  await page.getByRole('button', { name: 'Work tools', exact: true }).click();
  await page.getByRole('button', { name: 'Cost & limits', exact: true }).click();
  await page.getByRole('button', { name: 'Estimate current draft', exact: true }).click();
  await expect(page.getByText(/Estimated input: 512 tokens/)).toBeVisible();
  await page.getByRole('button', { name: 'Meeting times', exact: true }).click();
  await page.getByLabel('Meeting search start', { exact: true }).fill('2026-11-12T09:00:00Z');
  await page.getByLabel('Meeting search end', { exact: true }).fill('2026-11-12T18:00:00Z');
  await page.getByRole('button', { name: 'Find meeting times', exact: true }).click();
  await page.getByRole('button', { name: /11\/12\/2026|12\.11\.2026/ }).click();
  await expect(page.getByLabel('Message', { exact: true })).toHaveValue(
    /Prepare a calendar event from 2026-11-12T12:00:00Z/,
  );
  expect(base.submissions).toHaveLength(1);
  expect(errors).toEqual([]);
});

test('editing a user message regenerates the answer in the same chat', async ({
  context,
  page,
}) => {
  await seed(context);
  const base = await fixture(page);
  await workspaceFixture(page);
  const edits: { key: string; body: unknown }[] = [];
  await page.route('http://localhost:3001/**', async (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname;
    if (req.method() === 'OPTIONS') return route.fallback();
    if (path === `/v1/messages/${userId}/edit`) {
      edits.push({ key: req.headers()['idempotency-key']!, body: req.postDataJSON() });
      return route.fulfill({ status: 202, json: { data: { run: base.snapshot().run } } });
    }
    if (path === `/v1/conversations/${chatId}/messages` && req.method() === 'GET' && edits.length)
      return route.fulfill({
        json: {
          data: [
            { ...base.snapshot().assistant_message, id: userId, seq: '1', role: 'user', content: 'Edited synthetic question' },
            base.snapshot().assistant_message,
          ],
          next_cursor: null,
        },
      });
    return route.fallback();
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Choose model', exact: true }).click();
  await page.getByRole('button', { name: /Synthetic Model Tools supported/ }).click();
  await page.getByLabel('Message', { exact: true }).fill('Original synthetic question');
  await page.getByRole('button', { name: 'Send ↑', exact: true }).click();
  await expect(page.getByText(/Synthetic answer with/)).toBeVisible();
  await page.getByRole('button', { name: 'Edit message', exact: true }).click();
  const editor = page.getByLabel('Edited message', { exact: true });
  await expect(editor).toBeVisible();
  expect((await editor.boundingBox())!.height).toBeLessThan(96);
  await editor.fill('Edited synthetic question');
  await page.getByRole('button', { name: 'Save & regenerate', exact: true }).click();
  await expect(page.getByLabel('Edited message', { exact: true })).toHaveCount(0);
  await expect(page.getByTestId('user-message-bubble')).toHaveText('Edited synthetic question');
  await expect(page).toHaveURL(new RegExp(chatId));
  expect(edits).toEqual([
    { key: expect.stringMatching(/^[0-9a-f-]{36}$/), body: { text: 'Edited synthetic question' } },
  ]);
  expect(base.submissions).toHaveLength(1);
});

test('long-context advice offers a reviewed note without submitting another generation', async ({
  context,
  page,
}) => {
  await seed(context);
  const base = await fixture(page);
  await page.route('http://localhost:3001/**/estimate', (route) =>
    route.fulfill({
      json: {
        data: { input_tokens_estimated: 28000, context_length: 32000, cost_usd_estimated: '0.1' },
      },
    }),
  );
  await page.goto('/');
  await page.getByRole('button', { name: 'Choose model', exact: true }).click();
  await page.getByRole('button', { name: /Synthetic Model Tools supported/ }).click();
  await page.getByLabel('Message', { exact: true }).fill('Synthetic long conversation');
  await page.getByRole('button', { name: 'Send ↑', exact: true }).click();
  await expect(page.getByText(/Synthetic answer with/)).toBeVisible();
  await page.getByRole('button', { name: 'Review context', exact: true }).click();
  await expect(
    page.getByRole('textbox', { name: 'Reviewed context note', exact: true }),
  ).toBeVisible();
  expect(base.submissions).toHaveLength(1);
});

for (const scheme of ['light', 'dark'] as const) {
  test(`workspace matches shared styling in ${scheme} mode`, async ({ context, page }, info) => {
    await seed(context);
    await fixture(page);
    await workspaceFixture(page);
    await page.emulateMedia({ colorScheme: scheme });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    await page.goto('/');
    await openAccountMenu(page, info.project.name);
    await page.getByRole('button', { name: 'Settings', exact: true }).last().click();
    await expect(page.getByTestId('settings-modal')).toBeVisible();
    await expect(page.getByText('Settings', { exact: true }).last()).toHaveCSS(
      'color',
      scheme === 'dark' ? 'rgb(236, 236, 236)' : 'rgb(13, 13, 13)',
    );
    await page.screenshot({
      animations: 'disabled',
      path: `/tmp/ai-chat-style-settings-${scheme}-${info.project.name}.png`,
    });
    await page.getByRole('button', { name: 'Close dialog', exact: true }).last().click();
    if (info.project.name === 'mobile-web') {
      await page.getByRole('button', { name: 'Open conversation history' }).click();
    }
    await openWorkspace(page, 'Projects');
    await page.getByRole('button', { name: 'New project', exact: true }).click();
    await page.getByLabel('Project name', { exact: true }).fill('Synthetic shared project');
    await page
      .getByLabel('Project memory', { exact: true })
      .fill('Goals and decisions stay together.');
    await page.getByRole('button', { name: 'Save project', exact: true }).click();
    const project = page.getByRole('button', { name: 'Synthetic shared project', exact: true });
    await expect(project).toHaveAttribute('aria-pressed', 'true');
    await expect(project).toHaveCSS(
      'background-color',
      scheme === 'dark' ? 'rgb(47, 47, 47)' : 'rgb(229, 229, 229)',
    );
    await page.screenshot({
      animations: 'disabled',
      path: `/tmp/ai-chat-style-projects-${scheme}-${info.project.name}.png`,
    });
    await switchWorkspace(page, 'Library');
    await page.getByRole('button', { name: 'New document', exact: true }).click();
    await page.getByLabel('New document title', { exact: true }).fill('Synthetic working document');
    await page.getByRole('button', { name: 'Create document', exact: true }).click();
    await page
      .getByLabel('Document content', { exact: true })
      .fill('A document uses the same neutral surfaces and typography as chat.');
    await page.getByRole('button', { name: 'Save version', exact: true }).click();
    const editor = page.getByTestId('document-editor');
    await expect(editor).toHaveCSS(
      'background-color',
      scheme === 'dark' ? 'rgb(47, 47, 47)' : 'rgb(249, 249, 249)',
    );
    await expect(page.getByRole('button', { name: 'Save version', exact: true })).toHaveCSS(
      'border-radius',
      `${uiTokens.radius.pill}px`,
    );
    await page.screenshot({
      animations: 'disabled',
      path: `/tmp/ai-chat-style-documents-${scheme}-${info.project.name}.png`,
    });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await switchWorkspace(page, 'Scheduled');
    await page.getByRole('button', { name: 'New scheduled task', exact: true }).click();
    await page.getByRole('button', { name: 'Choose scheduled model', exact: true }).click();
    await expect(page.getByRole('textbox', { name: 'Search models', exact: true })).toBeVisible();
    await page.getByRole('button', { name: /Synthetic Model Tools supported/ }).click();
    await expect(
      page.getByRole('textbox', { name: 'Search models', exact: true }),
    ).not.toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Choose scheduled model', exact: true }),
    ).toContainText('Synthetic Model');
    await page.getByRole('button', { name: 'Daily', exact: true }).scrollIntoViewIfNeeded();
    await expect(page.getByRole('button', { name: 'Daily', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.screenshot({
      animations: 'disabled',
      path: `/tmp/ai-chat-style-schedules-${scheme}-${info.project.name}.png`,
    });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    expect(errors).toEqual([]);
  });
}

test('calendar revision UI retains omitted fields and requires a separate fresh confirmation', async ({
  context,
  page,
}) => {
  await seed(context);
  const f = await fixture(page);
  await workspaceFixture(page);
  let revision: Record<string, unknown> | null = null;
  let approval = {
    id: '60000000-0000-4000-8000-000000000006',
    run_id: runId,
    tool_call_id: '70000000-0000-4000-8000-000000000007',
    tool_name: 'update_calendar_event',
    args_hash: 'original-hash',
    status: 'pending',
    expires_at: new Date(Date.now() + 3600000).toISOString(),
    arguments: {
      event_id: 'synthetic-event',
      expected_etag: 'synthetic-etag',
      title: 'Proposed title',
      timezone: 'UTC',
    },
    structured_preview: {
      title: 'Proposed title',
      start: '2026-11-12T09:00:00Z',
      end: '2026-11-12T10:00:00Z',
      timezone: 'UTC',
      attendees: [{ address: 'guest@example.com' }],
      description: 'Keep this description',
    },
  };
  await page.route(`http://localhost:3001/v1/runs/${runId}`, (route) => {
    const snapshot = f.snapshot();
    return route.fulfill({
      json: {
        data: {
          ...snapshot,
          run: { ...snapshot.run, status: 'waiting_approval' },
          approvals: [approval],
        },
      },
    });
  });
  await page.route('http://localhost:3001/v1/approvals/*/revise', async (route) => {
    revision = route.request().postDataJSON().arguments;
    approval = {
      ...approval,
      args_hash: 'revised-hash',
      arguments: revision as typeof approval.arguments,
      structured_preview: { ...approval.structured_preview, title: String(revision!.title) },
    };
    await route.fulfill({ json: { data: { id: approval.id, args_hash: approval.args_hash } } });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Choose model', exact: true }).click();
  await page.getByRole('button', { name: /Synthetic Model Tools supported/ }).click();
  await page.getByLabel('Message', { exact: true }).fill('Change the event title');
  await page.getByRole('button', { name: 'Send ↑', exact: true }).click();
  await page.getByRole('button', { name: 'Edit proposal', exact: true }).click();
  await expect(page.getByLabel('Edit start', { exact: true })).toHaveValue('2026-11-12T09:00:00Z');
  await page.getByLabel('Edit title', { exact: true }).fill('Edited title');
  await page.getByRole('button', { name: 'Save revised proposal', exact: true }).click();
  await expect
    .poll(() => revision)
    .toEqual({
      event_id: 'synthetic-event',
      expected_etag: 'synthetic-etag',
      title: 'Edited title',
      timezone: 'UTC',
    });
  await expect(page.getByRole('button', { name: 'Confirm action', exact: true })).toBeVisible();
  await expect(page.getByText('Keep this description', { exact: true })).toBeVisible();
  expect(f.submissions).toHaveLength(1);
});

for (const [tab, action, field] of [
  ['projects', 'New project', 'Project name'],
  ['documents', 'New document', 'New document title'],
  ['schedules', 'New scheduled task', 'Scheduled task title'],
] as const) {
  test(`empty workspace section ${tab} opens and cancels creation`, async ({ context, page }) => {
    await seed(context);
    const api = await fixture(page);
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto(`/workspace?tab=${tab}`);
    const empty = page.getByTestId(`${tab}-empty`);
    const input = page.getByLabel(field, { exact: true });
    await expect(empty).toBeVisible();
    await expect(input).toHaveCount(0);
    const rect = (await empty.boundingBox())!;
    const button = empty.getByRole('button', { name: action, exact: true });
    const bounds = (await button.boundingBox())!;
    expect(bounds.x + bounds.width / 2).toBeCloseTo(rect.x + rect.width / 2, 0);
    await button.click();
    await expect(input).toBeVisible();
    await expect(empty).toHaveCount(0);
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(empty).toBeVisible();
    await expect(input).toHaveCount(0);
    expect(api.submissions).toHaveLength(0);
  });
}

for (const locale of ['en', 'ru'] as const) {
  test(`empty notifications stay centered in ${locale}`, async ({ context, page }, info) => {
    await seed(context);
    await fixture(page, 'Synthetic answer', locale);
    await page.emulateMedia({ colorScheme: locale === 'en' ? 'dark' : 'light' });
    await page.goto('/workspace?tab=notifications');
    const empty = page.getByTestId('notifications-empty');
    await expect(empty).toContainText(locale === 'ru' ? 'Уведомлений пока нет' : 'No notifications yet');
    const heading = page.getByRole('heading', { name: locale === 'ru' ? 'Уведомления' : 'Notifications' });
    await expect(heading).toBeVisible();
    const label = empty.getByText(locale === 'ru' ? 'Уведомлений пока нет' : 'No notifications yet');
    const box = (await label.boundingBox())!;
    expect(Math.abs(box.y + box.height / 2 - page.viewportSize()!.height / 2)).toBeLessThan(80);
    if (info.project.name === 'mobile-web') {
      for (const element of [heading, label]) {
        const rect = (await element.boundingBox())!;
        expect(rect.x + rect.width / 2).toBeCloseTo(page.viewportSize()!.width / 2, 0);
      }
    }
    await page.screenshot({ path: info.outputPath('notifications.png') });
  });
}

test('Russian workspace keeps localized navigation and shared selection styling', async ({
  context,
  page,
}, info) => {
  await seed(context);
  await fixture(page, 'Synthetic answer', 'ru');
  await workspaceFixture(page);
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');
  if (info.project.name === 'mobile-web') {
    await page.getByRole('button', { name: 'Открыть историю', exact: true }).click();
  }
  await openWorkspace(page, 'Проекты');
  await expect(page.getByText('Проекты', { exact: true }).last()).toBeVisible();
  if (info.project.name === 'mobile-web') {
    await page.getByRole('button', { name: 'Открыть историю', exact: true }).click();
  }
  await page.getByRole('button', { name: 'Расписание', exact: true }).last().click();
  await expect(page.getByText('Задачи по расписанию', { exact: true }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Новая задача', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Ежедневно', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(
    page.getByRole('button', { name: 'Выбрать модель для расписания', exact: true }),
  ).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await page.screenshot({ path: `/tmp/ai-chat-style-russian-${info.project.name}.png` });
});

test('a document citation opens its owned document editor', async ({ context, page }) => {
  await seed(context);
  const docId = randomUUID();
  await fixture(page, 'A project-document claim [S1].', 'en', [
    {
      citation_id: 'S1',
      kind: 'file',
      title: 'Synthetic source document',
      document_id: docId,
      section: 'Version 1, characters 8001–9021',
      excerpt: 'IMPORTANT_FINAL_CLAUSE',
      retrieved_at: time,
    },
  ]);
  await workspaceFixture(page);
  await page.route(`http://localhost:3001/v1/documents/${docId}`, (route) =>
    route.fulfill({
      json: {
        data: {
          id: docId,
          title: 'Synthetic source document',
          content: 'Original source text',
          project_id: null,
          version: 1,
          created_at: time,
          updated_at: time,
        },
      },
    }),
  );
  await page.goto('/');
  await page.getByRole('button', { name: 'Choose model', exact: true }).click();
  await page.getByRole('button', { name: /Synthetic Model Tools supported/ }).click();
  await page.getByLabel('Message', { exact: true }).fill('Read the source document');
  await page.getByRole('button', { name: 'Send ↑', exact: true }).click();
  await page.getByRole('link', { name: 'Source 1', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Document title', exact: true })).toHaveValue(
    'Synthetic source document',
  );
});

test('sidebar row menu opens beside the list, tools dialog uses clean rows, and activity label + transient tool pills behave properly', async ({
  context,
  page,
}, info) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await seed(context);
  await fixture(page);
  const chatTwoId = '20000000-0000-4000-8000-000000000099';
  let streamDelayResolve!: () => void;
  const streamPending = new Promise<void>((resolve) => {
    streamDelayResolve = resolve;
  });
  let toolCompleted = false;
  const conversations = [
    {
      id: chatId,
      title: 'First synthetic chat',
      model_id: 'synthetic/model',
      enabled_tools: ['web', 'files'],
      version: 1,
      created_at: time,
      updated_at: new Date().toISOString(),
      pinned_at: null as string | null,
    },
    {
      id: chatTwoId,
      title: 'Second synthetic chat',
      model_id: 'synthetic/model',
      enabled_tools: ['files'],
      version: 1,
      created_at: time,
      updated_at: new Date().toISOString(),
      pinned_at: null as string | null,
    },
  ];
  await page.route('http://localhost:3001/v1/conversations**', async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    if (req.method() === 'GET' && u.pathname === '/v1/conversations' && u.searchParams.get('pinned') === 'true') {
      return route.fulfill({
        json: { data: conversations.filter((item) => item.pinned_at), next_cursor: null },
        headers: { 'access-control-allow-origin': 'http://localhost:8092' },
      });
    }
    if ((req.method() === 'PUT' || req.method() === 'DELETE') && u.pathname.endsWith('/pin')) {
      const id = u.pathname.split('/')[3];
      const item = conversations.find((value) => value.id === id);
      if (item) item.pinned_at = req.method() === 'PUT' ? time : null;
      return route.fulfill({
        json: { data: item ?? conversations[0] },
        headers: { 'access-control-allow-origin': 'http://localhost:8092' },
      });
    }
    if (req.method() === 'POST' && u.pathname === `/v1/conversations/${chatId}/seen`) {
      return route.fulfill({
        json: { data: conversations[0] },
        headers: { 'access-control-allow-origin': 'http://localhost:8092' },
      });
    }
    if (req.method() === 'GET' && u.pathname === '/v1/conversations') {
      return route.fulfill({
        json: { data: conversations, next_cursor: null },
        headers: { 'access-control-allow-origin': 'http://localhost:8092' },
      });
    }
    if (req.method() === 'GET' && u.pathname === `/v1/conversations/${chatId}`) {
      return route.fulfill({
        json: { data: conversations[0] },
        headers: { 'access-control-allow-origin': 'http://localhost:8092' },
      });
    }
    return route.fallback();
  });
  await page.route(`http://localhost:3001/v1/runs/${runId}/events**`, async (route) => {
    await streamPending;
    toolCompleted = true;
    await route.fallback();
  });
  await page.route(`http://localhost:3001/v1/runs/${runId}`, async (route) => {
    if (!toolCompleted) {
      return route.fulfill({
        json: {
          data: {
            run: {
              id: runId,
              conversation_id: chatId,
              user_message_id: userId,
              assistant_message_id: assistantId,
              status: 'running',
              model_id: 'synthetic/model',
              attempt: 1,
              version: 1,
              last_event_seq: '1',
              error_code: null,
              usage: { input_tokens: null, output_tokens: null, cost_usd: null, cost_status: 'unknown' },
              cancel_requested_at: null,
              created_at: time,
              finished_at: null,
            },
            assistant_message: {
              id: assistantId,
              conversation_id: chatId,
              run_id: runId,
              seq: '2',
              role: 'assistant',
              content: '',
              status: 'pending',
              file_ids: [],
              created_at: time,
            },
            tool_calls: [
              { id: 'tc-web', name: 'search_web', status: 'succeeded', arguments: {} },
              { id: 'tc-1', name: 'read_file', status: 'executing', arguments: {} },
            ],
            approvals: [],
            sources: [],
          },
        },
      });
    }
    return route.fulfill({
      json: {
        data: {
          run: {
            id: runId,
            conversation_id: chatId,
            user_message_id: userId,
            assistant_message_id: assistantId,
            status: 'completed',
            model_id: 'synthetic/model',
            attempt: 1,
            version: 2,
            last_event_seq: '3',
            error_code: null,
            usage: { input_tokens: 10, output_tokens: 12, cost_usd: '0.001', cost_status: 'estimated' },
            cancel_requested_at: null,
            created_at: time,
            finished_at: time,
          },
          assistant_message: {
            id: assistantId,
            conversation_id: chatId,
            run_id: runId,
            seq: '2',
            role: 'assistant',
            content: 'Synthetic answer with **Markdown** and a safe result.',
            status: 'complete',
            file_ids: [],
            created_at: time,
          },
          tool_calls: [{ id: 'tc-1', name: 'read_file', status: 'succeeded', arguments: {} }],
          approvals: [],
          sources: [],
        },
      },
    });
  });

  await page.goto('/');
  await expect(
    page.getByTestId('chat-header').getByRole('button', { name: 'Settings', exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByTestId('chat-header').getByRole('button', { name: 'Work tools', exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByTestId('chat-header').getByRole('button', { name: 'Projects & tasks', exact: true }),
  ).toHaveCount(0);

  if (info.project.name === 'desktop') {
    await page.getByRole('button', { name: "it's kawasaki, bitches", exact: true }).click();
    await expect(page.getByTestId('kawasaki-party')).toBeVisible();

    for (const name of ['Library', 'Scheduled', 'Notifications'])
      await expect(page.getByRole('button', { name, exact: true })).toBeEnabled();

    const secondRow = page.getByRole('button', { name: 'Second synthetic chat', exact: true });
    const rows = page.getByTestId('sidebar-chat-row');
    await secondRow.hover();
    await expect(rows.filter({ has: secondRow })).toHaveCSS('background-color', 'rgb(32, 32, 32)');
    const yBefore = (await secondRow.boundingBox())!.y;
    await page.getByRole('button', { name: 'Actions for First synthetic chat', exact: true }).click();
    const pop = page.getByTestId('popover-menu');
    await expect(pop).toBeVisible();
    await expect(rows.filter({ hasText: 'First synthetic chat' })).toHaveCSS('background-color', 'rgb(44, 44, 44)');
    const yAfter = (await secondRow.boundingBox())!.y;
    expect(yAfter).toBe(yBefore);
    await page.screenshot({
      path: `/tmp/ai-chat-sidebar-sidemenu-${info.project.name}.png`,
      animations: 'disabled',
    });
    await page.keyboard.press('Escape');

    await page
      .getByRole('button', { name: 'Actions for Second synthetic chat', exact: true })
      .click();
    await page.getByRole('menuitem', { name: 'Pin', exact: true }).click();
    await expect(page.getByText('Pinned', { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByText('Pinned', { exact: true })).toBeVisible();
  }

  const msgInput = page.getByLabel('Message', { exact: true });
  await msgInput.fill('Line one\nLine two\nLine three');
  await expect
    .poll(async () => (await msgInput.boundingBox())!.height)
    .toBeGreaterThan(48);
  await msgInput.fill('Read my file');
  await page.getByRole('button', { name: 'Send ↑', exact: true }).click();
  await expect(page.getByTestId('reply-activity')).toHaveText('Thinking');
  await expect(page.getByTestId('thinking-skeleton-line')).toHaveCount(0);
  const pills = page.getByTestId('tool-activity-pill');
  await expect(pills).toHaveText(['Web search', 'Reading file…']);
  await expect(pills.last().locator('svg path')).toHaveAttribute('stroke-width', '1.7');
  await expect(pills.first().locator('svg')).toHaveCount(2);
  await expect(pills.first().getByTestId('tool-activity-icon')).toHaveCount(0);
  const activeText = pills.last().getByTestId('tool-activity-text');
  const activeIcon = pills.last().getByTestId('tool-activity-icon');
  await expect(activeText).toHaveCSS('animation-name', 'reply-sweep');
  await expect(activeIcon).toHaveCSS('animation-name', 'brain-pulse');
  for (const property of ['color', 'font-size', 'font-weight', 'line-height', 'animation-duration']) {
    const expected = await page.getByTestId('reply-activity').evaluate(
      (element, key) => getComputedStyle(element).getPropertyValue(key), property,
    );
    await expect(activeText).toHaveCSS(property, expected);
  }
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(activeText).toHaveCSS('animation-name', 'none');
  await expect(activeIcon).toHaveCSS('animation-name', 'none');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.screenshot({
    path: `/tmp/ai-chat-activity-label-${info.project.name}.png`,
    animations: 'disabled',
  });
  streamDelayResolve();
  await expect(page.getByText(/Synthetic answer with/)).toBeVisible();
  await expect(page.getByTestId('tool-activity-pill')).toHaveCount(0);

  await page.getByRole('button', { name: 'Choose tools', exact: true }).click();
  await expect(page.getByText('Tools & conversation', { exact: true })).toBeVisible();
  await expect(page.getByTestId('dialog-panel')).toHaveCSS('opacity', '1');
  await page.screenshot({
    path: `/tmp/ai-chat-tools-dialog-${info.project.name}.png`,
    animations: 'disabled',
  });
});

test('model picker shows Popular section first with Google, OpenAI, and Anthropic Haiku', async ({
  context,
  page,
}) => {
  await seed(context);
  await fixture(page);
  await page.route('http://localhost:3001/v1/models**', (route) =>
    route.fulfill({
      json: {
        data: [
          {
            id: 'meta/llama-3',
            name: 'Llama 3',
            supports_tools: true,
            supports_images: false,
            supports_image_output: false,
            context_length: 128000,
            input_price_per_million_usd: '0.1',
            output_price_per_million_usd: '0.2',
            supported_parameters: ['tools'],
            catalog_fetched_at: time,
            catalog_stale: false,
          },
          {
            id: 'google/gemini-3.8-flash',
            name: 'Google: Gemini 3.8 Flash',
            supports_tools: true,
            supports_images: true,
            supports_image_output: false,
            context_length: 1048576,
            input_price_per_million_usd: '0.825',
            output_price_per_million_usd: '4.125',
            supported_parameters: ['tools'],
            catalog_fetched_at: time,
            catalog_stale: false,
          },
          {
            id: 'openai/gpt-5.4-mini',
            name: 'OpenAI: GPT-5.4 Mini',
            supports_tools: true,
            supports_images: true,
            supports_image_output: false,
            context_length: 400000,
            input_price_per_million_usd: '0.75',
            output_price_per_million_usd: '4.5',
            supported_parameters: ['tools'],
            catalog_fetched_at: time,
            catalog_stale: false,
          },
          {
            id: 'anthropic/claude-haiku-5.5',
            name: 'Anthropic: Claude Haiku 5.5',
            supports_tools: true,
            supports_images: true,
            supports_image_output: false,
            context_length: 1000000,
            input_price_per_million_usd: '0.1',
            output_price_per_million_usd: '0.5',
            supported_parameters: ['tools'],
            catalog_fetched_at: time,
            catalog_stale: false,
          },
        ],
      },
    }),
  );
  await page.goto('/');
  await page.getByRole('button', { name: 'Choose model', exact: true }).click();
  await expect(page.getByText('Popular', { exact: true })).toBeVisible();
  await expect(page.getByText('All models', { exact: true })).toBeVisible();
  const popularY = (await page.getByText('Popular', { exact: true }).boundingBox())!.y;
  const haikuY = (await page.getByText('Anthropic: Claude Haiku 5.5', { exact: true }).boundingBox())!
    .y;
  const geminiY = (await page.getByText('Google: Gemini 3.8 Flash', { exact: true }).boundingBox())!
    .y;
  const allY = (await page.getByText('All models', { exact: true }).boundingBox())!.y;
  const llamaY = (await page.getByText('Llama 3', { exact: true }).boundingBox())!.y;
  expect(haikuY).toBeGreaterThan(popularY);
  expect(geminiY).toBeGreaterThan(haikuY);
  expect(allY).toBeGreaterThan(geminiY);
  expect(llamaY).toBeGreaterThan(allY);
});

test('switching chats keeps sidebar mounted and shows chat skeleton while loading', async ({
  context,
  page,
}, info) => {
  await seed(context);
  await fixture(page);
  const slowChatId = '20000000-0000-4000-8000-000000000077';
  let releaseChat!: () => void;
  const chatPending = new Promise<void>((resolve) => {
    releaseChat = resolve;
  });
  await page.route('http://localhost:3001/v1/conversations**', async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    if (req.method() === 'GET' && u.pathname === '/v1/conversations' && u.searchParams.get('pinned') === 'true') {
      return route.fulfill({
        json: { data: [], next_cursor: null },
        headers: { 'access-control-allow-origin': 'http://localhost:8092' },
      });
    }
    if (req.method() === 'GET' && u.pathname === '/v1/conversations') {
      return route.fulfill({
        json: {
          data: [
            {
              id: slowChatId,
              title: 'Delayed chat',
              model_id: 'anthropic/claude-haiku-5.5',
              enabled_tools: ['web', 'files'],
              version: 1,
              created_at: time,
              updated_at: time,
            },
          ],
          next_cursor: null,
        },
        headers: { 'access-control-allow-origin': 'http://localhost:8092' },
      });
    }
    if (req.method() === 'GET' && u.pathname === `/v1/conversations/${slowChatId}`) {
      await chatPending;
      return route.fulfill({
        json: {
          data: {
            id: slowChatId,
            title: 'Delayed chat',
            model_id: 'anthropic/claude-haiku-5.5',
            enabled_tools: ['web', 'files'],
            version: 1,
            created_at: time,
            updated_at: time,
          },
        },
        headers: { 'access-control-allow-origin': 'http://localhost:8092' },
      });
    }
    return route.fallback();
  });
  await page.route(`http://localhost:3001/v1/conversations/${slowChatId}/**`, (route) =>
    route.fulfill({
      json: { data: [], next_cursor: null },
      headers: { 'access-control-allow-origin': 'http://localhost:8092' },
    }),
  );

  await page.goto('/');
  if (info.project.name === 'mobile-web') {
    await page.getByRole('button', { name: 'Open conversation history' }).click();
  }
  await page.getByRole('button', { name: 'Delayed chat', exact: true }).click();
  if (info.project.name === 'desktop') {
    await expect(page.getByTestId('conversation-sidebar')).toBeVisible();
  }
  await expect(page.getByTestId('chat-thread-skeleton')).toBeVisible();
  await expect(page.getByTestId('thinking-skeleton-line').first()).toBeVisible();
  releaseChat();
  await expect(page.getByTestId('chat-thread-skeleton')).toHaveCount(0);
});

test('a wide hierarchy shows its root and all branches without horizontal panning', async ({
  context,
  page,
}) => {
  await seed(context);
  const f = await fixture(page);
  const nodes = [
    'Руководитель',
    'Северный отдел',
    'Южный отдел',
    'Западный отдел',
    'Восточный отдел',
    'Производство',
    'Логистика',
  ].map((label, i) => ({ label, id: 'node' + i }));
  const edges = nodes.slice(1).map(({ id }) => ({ from: 'node0', to: id, label: 'Координирует' }));
  f.setCompletedWidget({
    version: 1,
    blocks: [
      { id: 'team', type: 'diagram', props: { title: 'Команда', kind: 'tree', nodes, edges } },
    ],
  });
  await page.goto('/chat/' + chatId);
  const outline = page.getByTestId('diagram-outline');
  await expect(outline).toBeVisible();
  for (const { label } of nodes) {
    const item = outline.getByText(label, { exact: true });
    await expect(item).toBeVisible();
    expect(
      await item.evaluate(
        (n) =>
          n.getBoundingClientRect().left >= 0 &&
          n.getBoundingClientRect().right <= innerWidth &&
          n.scrollWidth <= n.clientWidth + 1,
      ),
    ).toBe(true);
  }
  const tree = page.getByTestId('generative-ui-diagram-tree');
  await tree.evaluate((node) => node.scrollIntoView({ block: 'center' }));
  await tree.screenshot({ path: test.info().outputPath('hierarchy.png'), scale: 'css' });
  await page.getByRole('button', { name: 'Full size' }).click();
  await expect(page.getByTestId('generative-ui-diagram-tree').locator('svg path')).toHaveCount(6);
  await page.getByRole('button', { name: 'Fit to width' }).click();
  await expect(outline).toBeVisible();
});

test('reasoning effort animates to High, follows a fractional drag and commits once', async ({
  context, page,
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await seed(context);
  const f = await fixture(page);
  f.setCompletedWidget(undefined);
  await page.goto('/chat/' + chatId);
  await page.getByTestId('reasoning-effort-button').click();
  await expect(page.getByTestId('effort-picker')).toHaveCSS('opacity', '1');
  const track = page.getByTestId('effort-track');
  const bar = (await track.boundingBox())!;
  const x = (fraction: number) => bar.x + 18 + (bar.width - 36) * fraction;
  const y = bar.y + bar.height / 2;
  await page.mouse.move(x(1), y);
  // Sample from pointerdown so a busy test runner cannot miss the short tween.
  const frames = await track.evaluateHandle((node) => {
    const samples: [number, number, number][] = [];
    const thumb = node.querySelector('[data-testid="effort-thumb"]')!;
    const fill = node.querySelector('[data-testid="effort-fill"]')!;
    const pill = document.querySelector('[data-testid="effort-selection"]')!;
    const bar = node.getBoundingClientRect();
    const sample = () => {
      const t = thumb.getBoundingClientRect();
      const p = pill.getBoundingClientRect();
      const fraction = (t.left + t.width / 2 - bar.left - 18) / (bar.width - 36);
      samples.push([
        fraction,
        (fill.getBoundingClientRect().right - bar.left - 36) / (bar.width - 36),
        (p.left - bar.left) / (bar.width - p.width),
      ]);
      if (fraction < 0.999 && node.isConnected) requestAnimationFrame(sample);
    };
    node.addEventListener('pointerdown', () => requestAnimationFrame(sample), { once: true });
    return samples;
  });
  await page.mouse.down();
  await expect.poll(() => frames.evaluate((values) => values.at(-1)?.[0])).toBeCloseTo(1, 2);
  const moving = (await frames.jsonValue()).filter(([fraction]) => fraction > 0 && fraction < 0.99);
  expect(moving.length).toBeGreaterThan(0);
  for (const [thumb, fill, pill] of moving) {
    expect(fill).toBeCloseTo(thumb, 2);
    expect(pill).toBeCloseTo(thumb, 2);
  }
  await page.mouse.move(x(0.41), y);
  await expect.poll(() => page.getByTestId('effort-thumb').evaluate((node, target) => {
    const rect = node.getBoundingClientRect();
    return Math.abs(rect.left + rect.width / 2 - target);
  }, x(0.41))).toBeLessThan(2);
  expect(f.chatPatches).toHaveLength(0);
  await page.mouse.up();
  await expect(track).toBeHidden();
  await expect.poll(() => f.chatPatches.map(patch => patch.reasoning_effort)).toEqual(['low']);
});

test('pending effort blocks send and an unsupported saved level falls back to default', async ({
  page,
  context,
}) => {
  await seed(context);
  const f = await fixture(page);
  f.setCompletedWidget(undefined);
  const release = Promise.withResolvers<void>();
  await page.route('**/v1/conversations/' + chatId, async (route) => {
    if (route.request().method() === 'PATCH') await release.promise;
    return route.fallback();
  });
  await page.goto('/chat/' + chatId);
  const input = page.getByLabel('Message', { exact: true });
  await input.fill('Wait for settings');
  const trigger = page.getByTestId('reasoning-effort-button');
  const send = page.getByRole('button', { name: 'Send ↑', exact: true });
  await trigger.click();
  await page.getByTestId('reasoning-effort-high').click();
  try {
    await expect(trigger).toBeDisabled();
    await expect(send).toBeDisabled();
    await input.press('Enter');
    expect(f.submissions).toHaveLength(0);
  } finally {
    release.resolve();
  }
  await expect(trigger).toHaveAccessibleName(/High/);
  await expect(send).toBeEnabled();
  await page.route('**/v1/models?*', (route) =>
    route.fulfill({
      json: {
        data: [
          {
            id: 'synthetic/model',
            name: 'Synthetic Model',
            supports_tools: true,
            reasoning_efforts: ['low'],
          },
        ],
      },
    }),
  );
  await page.reload();
  await expect(trigger).toHaveAccessibleName(/Default/);
  await trigger.click();
  await expect(page.getByTestId('reasoning-effort-default')).toHaveAttribute(
    'aria-checked',
    'true',
  );
});

test('pulling down in long history scrolls without opening a new chat', async ({ context, page }, info) => {
  test.skip(info.project.name !== 'mobile-web', 'Touch gesture');
  await seed(context);
  const f = await fixture(page);
  f.setCompletedWidget({ version: 1, blocks: [
    { type: 'markdown', id: 'markdown-0', props: { text: 'History paragraph.\n\n'.repeat(65) } },
  ] });
  await page.goto(`/chat/${chatId}`);
  const thread = page.getByTestId('chat-thread-scroll');
  const offset = () => thread.evaluate((node) => node.scrollTop);
  await expect.poll(offset).toBeGreaterThan(300);
  const before = await offset();
  const touch = await context.newCDPSession(page);
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 180, y: 240 }] });
  for (const y of [265, 300, 360, 405]) {
    await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 180, y }] });
  }
  await expect(page.getByTestId('new-chat-preview')).toHaveCount(0);
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(offset).toBeLessThan(before);
  await expect(thread).toBeVisible();
  await expect(page).toHaveURL(new RegExp(chatId));
});

test('opening a long chat keeps the reading position while older rows mount', async ({ context, page }) => {
  await seed(context);
  const f = await fixture(page);
  f.setCompletedWidget(undefined);
  const rows = Array.from({ length: 50 }, (_, index) => ({
    id: randomUUID(), conversation_id: chatId, run_id: null, seq: String(index + 1),
    role: index % 2 ? 'assistant' : 'user', status: 'complete', file_ids: [], created_at: time,
    content: 'History row ' + index + '\n\n' + 'Long synthetic paragraph. '.repeat(15),
  }));
  await page.route(`http://localhost:3001/v1/conversations/${chatId}/messages?*`, route =>
    route.fulfill({ json: { data: rows, next_cursor: null },
      headers: { 'access-control-allow-origin': 'http://localhost:8092' } }));
  await page.goto(`/chat/${chatId}`);
  const thread = page.getByTestId('chat-thread-scroll');
  const messages = thread.getByTestId('chat-message');
  await expect(messages.last()).toContainText('History row 49');
  await expect.poll(() => thread.evaluate(v => v.scrollTop)).toBeGreaterThan(200);
  expect(await messages.count()).toBeLessThan(50);
  const gap = () => thread.evaluate(v => v.scrollHeight - v.clientHeight - v.scrollTop);
  await thread.evaluate(v => { v.scrollTop -= 180; });
  await expect(page.getByTestId('jump-latest')).toBeVisible();
  await expect(messages).toHaveCount(50);
  expect(Math.abs(await gap() - 180)).toBeLessThan(3);
  await expect(messages.first()).toContainText('History row 0');
  await page.getByTestId('jump-latest').click();
  await expect.poll(gap).toBeLessThan(2);

  const firstEdit = messages.first().getByRole('button', { name: 'Edit message' });
  await expect(firstEdit).toBeEnabled();
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route(`http://localhost:3001/v1/conversations/${chatId}/messages`, async route => {
    if (route.request().method() === 'POST') await pending;
    await route.fallback();
  });
  try {
    await page.getByLabel('Message', { exact: true }).fill('Continue this thread');
    await page.getByRole('button', { name: 'Send ↑', exact: true }).click();
    await expect(messages).toHaveCount(52);
    await expect(thread.getByText('Continue this thread', { exact: true })).toBeVisible();
    await expect(firstEdit).toBeDisabled();
  } finally {
    release();
  }
});

test('chat follows growing content across frames and snaps with reduced motion', async ({
  context, page,
}) => {
  await seed(context);
  await fixture(page, 'Synthetic answer with paragraph.\n\n'.repeat(45));
  await page.goto('/');
  await page.getByLabel('Message', { exact: true }).fill('Show a long answer');
  await page.getByRole('button', { name: 'Send ↑', exact: true }).click();
  const thread = page.getByTestId('chat-thread-scroll');
  await expect(page.getByText(/Synthetic answer with/).first()).toBeVisible();
  const atEnd = () => thread.evaluate(v => v.scrollTop > 250 &&
    v.scrollHeight - v.clientHeight - v.scrollTop < 1);
  await expect.poll(atEnd).toBe(true);
  // Simulate extra space reserved for an expanding composer.
  const grow = () => thread.evaluate(async (v) => {
    const content = v.firstElementChild as HTMLElement;
    const start = v.scrollTop;
    content.style.paddingBottom = (parseFloat(getComputedStyle(content).paddingBottom) + 360) + 'px';
    const frames: { time: number; offset: number }[] = [];
    const until = performance.now() + 1000;
    while (performance.now() < until) {
      const time = await new Promise<number>(resolve => requestAnimationFrame(resolve));
      frames.push({ time, offset: v.scrollTop - start });
      if (v.scrollTop >= start + 359) break;
    }
    return frames;
  });
  const frames = await grow();
  await writeFile(test.info().outputPath('scroll-frames.json'), JSON.stringify(frames));
  const intermediate = frames.filter(f => f.offset > 0 && f.offset < 359);
  expect(new Set(intermediate.map(f => f.offset)).size).toBeGreaterThan(1);
  await expect.poll(atEnd).toBe(true);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect((await grow()).filter(f => f.offset > 0 && f.offset < 359)).toHaveLength(0);
  await expect.poll(atEnd).toBe(true);
});

test('slow upward scroll pauses following and expanded input exceeds the compact height', async ({
  page,
  context,
}) => {
  await seed(context);
  await fixture(page, 'Synthetic answer with paragraph.\n\n'.repeat(45));
  await page.goto('/');
  await page.getByRole('button', { name: 'Choose model' }).click();
  await page.getByRole('button', { name: /Synthetic Model Tools supported/ }).click();
  const input = page.getByLabel('Message', { exact: true });
  await input.fill('Show a long answer');
  await page.getByRole('button', { name: 'Send ↑', exact: true }).click();
  await expect(page.getByText(/Synthetic answer with/).first()).toBeVisible();
  const thread = page.getByTestId('chat-thread-scroll');
  await expect.poll(() => thread.evaluate((v) => v.scrollTop)).toBeGreaterThan(250);
  await thread.evaluate(async (v) => {
    v.scrollTop = v.scrollHeight;
    for (let i = 0; i < 38; i++) {
      await new Promise((resolve) => setTimeout(resolve, 36));
      v.scrollTop -= 5;
    }
  });
  await expect(page.getByLabel(/Jump to latest/)).toBeVisible();
  await input.fill('Long draft line\n'.repeat(28));
  await page.getByTestId('composer-expand').click();
  await expect.poll(async () => (await input.boundingBox())?.height).toBeGreaterThan(300);
  await expect(input).toHaveValue('Long draft line\n'.repeat(28));
  await page.getByRole('button', { name: 'Collapse composer' }).click();
  await expect(page.getByTestId('composer-expanded-sheet')).toHaveCount(0);
  await expect(input).toHaveValue('Long draft line\n'.repeat(28));
});

test('late upload completion does not attach a file to the next chat', async ({
  page,
  context,
}) => {
  await seed(context);
  const f = await fixture(page);
  f.setCompletedWidget(undefined);
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  await page.route('**/v1/files/*/finalize', async (route) => {
    started.resolve();
    await release.promise;
    return route.fallback();
  });
  await page.goto('/chat/' + chatId);
  await expect(page.getByTestId('reasoning-effort-button')).toBeVisible();
  await pasteImage(page, 'previous.png');
  await started.promise;
  await page.evaluate(() => {
    history.pushState(null, '', '/');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page.getByText(/What are we doing today/)).toBeVisible();
  const done = page.waitForResponse('**/v1/files/*/finalize');
  release.resolve();
  await done;
  await page.getByLabel('Message', { exact: true }).fill('Different conversation');
  await expect(page.getByRole('button', { name: 'Send ↑', exact: true })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Remove attachment from message' })).toHaveCount(0);
});

test('switching chats flushes an edit before the draft debounce', async ({ context, page }) => {
  await seed(context);
  const f = await fixture(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Choose model' }).click();
  await page.getByRole('button', { name: /Synthetic Model Tools supported/ }).click();
  await page.getByLabel('Message', { exact: true }).fill('Draft a report');
  await page.getByRole('button', { name: 'Send ↑', exact: true }).click();
  await expect(page.getByText(/Synthetic answer with/)).toBeVisible();
  f.addDraft({
    id: 'draft-switch',
    title: 'Report',
    format: 'docx',
    blocks: [{ type: 'paragraph', text: 'Test' }],
  });
  await page.reload();
  await page.getByTestId('draft-link').click();
  await page.getByLabel('Draft title').fill('Last change');
  await page.evaluate(() => {
    history.pushState(null, '', '/');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page.getByTestId('draft-panel')).toHaveCount(0);
  await expect.poll(() => f.draftPatches.at(-1)?.title).toBe('Last change');
});

for (const [prompt, explicit] of [
  ['От чего формируется название семьи?', false],
  ['Дай мне задание', true],
] as const) {
  test('practice cards respect explicit request = ' + explicit, async ({ context, page }) => {
    await seed(context);
    await fixture(page, 'Synthetic explanation', 'en', [], false, true);
    await page.goto('/');
    await page.getByRole('button', { name: 'Choose model' }).click();
    await page.getByRole('button', { name: /Synthetic Model Tools supported/ }).click();
    await page.getByLabel('Message', { exact: true }).fill(prompt);
    await page.getByRole('button', { name: 'Send ↑', exact: true }).click();
    await expect(page.getByText('Synthetic explanation', { exact: true })).toBeVisible();
    await expect(page.getByTestId('prep-steps')).toHaveCount(explicit ? 1 : 0);
  });
}

test('responsive generated card keeps the chart and its controls in the chat column', async ({
  context,
  page,
}, info) => {
  await page.emulateMedia({ colorScheme: info.project.name === 'mobile-web' ? 'dark' : 'light' });
  await seed(context);
  const api = await fixture(page);
  api.setCompletedWidget({
    version: 1,
    blocks: [{
      type: 'interactive',
      id: 'calculator',
      props: {
        ...calculator,
        summary: 'Adjust the quantity to see how the total compares with a $50 budget.',
        nodes: calculator.nodes.filter((node) =>
          ['quantity_input', 'estimate', 'budget_chart'].includes(node.id),
        ).map((node) => ({ ...node, parent: undefined })),
      },
    }],
  });
  await page.goto('/chat/' + chatId);
  const card = page.getByTestId('assistant-message-body');
  const chart = card.getByTestId('widget-chart');
  await expect(chart.getByText('Total: 20')).toBeVisible();
  await card.getByRole('slider').press('ArrowRight');
  await expect(chart.getByText('Total: 30')).toBeVisible();
  await expect(card.getByTestId('widget-value-estimate')).toHaveText('30 USD');
  await page.mouse.click(2, 2);
  const bars = chart.locator('svg rect');
  await expect(bars).toHaveCount(2);
  const firstBar = await bars.first().boundingBox();
  const firstLabel = await chart.getByText('Total: 30').boundingBox();
  expect(Math.abs(firstBar!.x + firstBar!.width / 2 - firstLabel!.x - firstLabel!.width / 2)).toBeLessThan(2);
  await card.evaluate((node) => node.scrollIntoView({ block: 'center' }));
  await card.screenshot({ path: info.outputPath('calculator.png'), scale: 'css' });
  expect(await chart.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
});

test('three-level hierarchy and generated comparison fit the message width', async ({
  context,
  page,
}, info) => {
  await seed(context);
  const api = await fixture(page);
  const parents = ['Design', 'Engineering', 'Marketing'];
  const edges = parents.flatMap((id) => [
    { from: 'Director', to: id },
    { from: id, to: id + '1', label: 'Lead' },
    { from: id, to: id + '2' },
  ]);
  const nodes = ['Director', ...edges.map((edge) => edge.to)].map((id) => ({ id, label: id }));
  api.setCompletedWidget({
    version: 1,
    blocks: [
      { id: 'team', type: 'diagram', props: { title: 'Studio', kind: 'tree', nodes, edges } },
      {
        id: 'travel',
        type: 'comparison_table',
        props: { headers: ['Criterion', 'Train', 'Bus'], rows: [['Time', '3 hours', '5 hours']] },
      },
    ],
  });
  await page.goto('/chat/' + chatId);
  const branches = page.getByTestId('diagram-branches');
  await expect(branches.getByText('Lead', { exact: true })).toHaveCount(3);
  await expect.poll(() => branches.evaluate((node) => {
    const first = node.firstElementChild!.getBoundingClientRect();
    const last = node.lastElementChild!.getBoundingClientRect();
    return Math.abs(first.top - last.top) < 1;
  })).toBe(info.project.name === 'desktop');
  const scroller = page.getByLabel('Scrollable table', { exact: true });
  await expect(scroller).toBeVisible();
  expect(await scroller.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
});

test('short replies default on, survive creation and reload, and can be re-enabled', async ({
  context,
  page,
}, info) => {
  await seed(context);
  const api = await fixture(page);
  await page.goto('/');
  const tools = page.getByRole('button', { name: 'Choose tools', exact: true });
  const toggle = page.getByRole('switch', { name: 'Short replies' });
  await tools.click();
  if (test.info().project.name === 'mobile-web') await expectMobileSheet(page, 'dialog-panel');
  await expect(toggle).toBeChecked();
  await page.getByTestId('dialog-panel').screenshot({
    path: info.outputPath('short-replies.png'),
    scale: 'css',
    animations: 'disabled',
  });
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await page.getByRole('button', { name: 'Close dialog', exact: true }).last().click();
  await page.getByLabel('Message', { exact: true }).fill('Give me an overview');
  await page.getByRole('button', { name: 'Send ↑', exact: true }).click();
  await expect(page.getByText(/Synthetic answer with/)).toBeVisible();
  await page.reload();
  await tools.click();
  await expect(toggle).not.toBeChecked();
  await toggle.click();
  await expect(toggle).toBeChecked();
  expect(api.chatPatches).toContainEqual({ short_replies: true });
  await page.reload();
  await tools.click();
  await expect(toggle).toBeChecked();
});

test('short replies use the Russian label in dark mode', async ({ context, page }, info) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await seed(context);
  await fixture(page, undefined, 'ru');
  await page.goto('/');
  await page.getByRole('button', { name: 'Выбрать инструменты' }).click();
  await expect(page.getByRole('switch', { name: 'Короткие ответы' })).toBeChecked();
  await page.getByTestId('dialog-panel').screenshot({
    path: info.outputPath('short-ru.png'),
    scale: 'css',
    animations: 'disabled',
  });
});

test('adjacent citations open separate links without exposing raw tags', async ({
  context,
  page,
}, info) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await seed(context);
  const answer = 'Городской парк открылся в мае [S4][S5]. Новые маршруты отмечены на [карте парка](https://example.com/map) [S1].';
  await fixture(page, answer, 'en', [1, 4, 5].map((n) => ({
    citation_id: 'S' + n,
    kind: 'web',
    title: 'Park guide ' + n,
    url: 'https://example.com/park/' + n,
    excerpt: 'Stored excerpt ' + n,
    retrieved_at: time,
  })));
  await page.goto('/');
  await page.getByLabel('Message', { exact: true }).fill('Show the park map');
  await page.getByRole('button', { name: 'Send ↑', exact: true }).click();
  const body = page.getByTestId('assistant-message-body');
  await expect(body.getByTestId('citation-chip')).toHaveCount(3);
  await expect(body).not.toContainText('[S4]');
  await expect(body.getByRole('link', { name: 'карте парка' })).toBeVisible();
  await body.screenshot({ path: info.outputPath('citations.png'), scale: 'css' });
  await context.route('https://example.com/**', (route) => route.fulfill({ body: 'Source' }));
  for (const n of [4, 5]) {
    const opened = context.waitForEvent('page');
    await body.getByRole('link', { name: 'Source ' + n }).click();
    const tab = await opened;
    await expect(tab).toHaveURL('https://example.com/park/' + n);
    await tab.close();
    await expect(page.getByTestId('dialog-panel')).toHaveCount(0);
  }
});

test('Generative UI map connects only the requested stops in travel order', async ({ context, page }, info) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await seed(context);
  const f = await fixture(page);
  f.setCompletedWidget({ version: 1, blocks: [{
    type: 'map', id: 'route', props: {
      title: 'Варшава — Париж',
      routes: [[1, 2, 3, 4]],
      markers: [
        { label: 'Варшава', lat: 52.23, lon: 21.01 },
        { label: '2. Берлин', lat: 52.52, lon: 13.41 },
        { label: 'Франкфурт', lat: 50.11, lon: 8.68 },
        { label: 'Париж', lat: 48.86, lon: 2.35 },
      ],
    },
  }] });
  await page.goto(`/chat/${chatId}`);
  const map = page.getByTestId('generative-ui-map');
  await expect(map.getByText(/Schematic route/)).toBeVisible();
  await expect(map.getByRole('button', { name: 'Берлин', exact: true })).toBeVisible();
  await map.evaluate((node) => node.scrollIntoView({ block: 'center' }));
  const line = map.locator('svg path[fill="none"]');
  await expect(line).toHaveAttribute('d', /^M2101 .*L1341 .*L868 .*L235 /);
  await map.screenshot({ path: info.outputPath('route.png'), scale: 'css' });
  const path = await line.getAttribute('d');
  const width = await line.getAttribute('stroke-width');
  await map.getByRole('button', { name: 'Zoom in' }).click();
  await expect(line).toHaveAttribute('d', path!);
  await expect(line).not.toHaveAttribute('stroke-width', width!);
  await map.getByRole('button', { name: 'Reset map' }).click();
  await expect(line).toHaveAttribute('stroke-width', width!);
});

test('Generative UI map fits, zooms and focuses regions and markers', async ({ context, page }, info) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await seed(context);
  const f = await fixture(page);
  f.setCompletedWidget({ version: 1, blocks: [{
    type: 'map', id: 'map-0', props: {
      title: 'Города Пиренейского полуострова',
      regions: [{ code: 'PT', label: 'Португалия' }, { code: 'ES', label: 'Испания' }],
      markers: [
        { label: 'Лиссабон', lat: 38.72, lon: -9.14 },
        { label: 'Мадрид', lat: 40.41, lon: -3.7 },
        { label: 'Барселона', lat: 41.39, lon: 2.17 },
      ],
    },
  }] });
  await page.goto(`/chat/${chatId}`);
  const map = page.getByTestId('generative-ui-map');
  await expect(map).toBeVisible();
  await expect(map.locator('svg path[fill="none"]')).toHaveCount(0);
  await expect(map.getByRole('button', { name: 'Мадрид', exact: true })).toBeVisible();
  await map.evaluate((node) => node.scrollIntoView({ block: 'center' }));
  await map.screenshot({ path: info.outputPath('map.png'), scale: 'css' });
  const svg = map.locator('svg');
  const home = await svg.getAttribute('viewBox');
  await map.getByRole('button', { name: 'Zoom in' }).click();
  await expect(svg).not.toHaveAttribute('viewBox', home!);
  await map.getByRole('button', { name: 'Reset map' }).click();
  await expect(svg).toHaveAttribute('viewBox', home!);
  await map.getByRole('button', { name: 'Мадрид', exact: true }).click();
  await expect(svg).not.toHaveAttribute('viewBox', home!);
  await map.getByRole('button', { name: 'Испания' }).click();
  await expect(map.getByRole('button', { name: 'Испания' })).toHaveAttribute('aria-pressed', 'true');
  const box = (await svg.boundingBox())!;
  const before = await svg.getAttribute('viewBox');
  await page.mouse.move(box.x + 50, box.y + 110);
  await page.mouse.down();
  await page.mouse.move(box.x + 115, box.y + 125, { steps: 6 });
  await page.mouse.up();
  await expect(svg).not.toHaveAttribute('viewBox', before!);
  expect(await map.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
});

test('Generative UI map restores Ukrainian subdivisions in light mode', async ({ context, page }, info) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await seed(context);
  const f = await fixture(page);
  f.setCompletedWidget({ version: 1, blocks: [{
    type: 'map', id: 'map-1', props: {
      title: 'Области Украины',
      regions: [{ code: 'UA-46', label: 'Львовская область' }, { code: 'UA-61', label: 'Тернопольская область' }],
      markers: [{ label: 'Львов', lat: 49.84, lon: 24.03 }],
    },
  }] });
  await page.goto(`/chat/${chatId}`);
  const map = page.getByTestId('generative-ui-map');
  await expect(map).toBeVisible();
  await page.reload();
  await expect(map.getByRole('button', { name: 'Львовская область' })).toBeVisible();
  await map.evaluate((node) => node.scrollIntoView({ block: 'center' }));
  await map.screenshot({ path: info.outputPath('regions.png'), scale: 'css' });
  await map.getByRole('button', { name: 'Тернопольская область' }).click();
  await expect(map.getByRole('button', { name: 'Тернопольская область' })).toHaveAttribute('aria-pressed', 'true');
});

test('Generative UI explainer opens sections independently without adding practice tasks', async ({ context, page }, info) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await seed(context);
  const f = await fixture(page);
  const block = parseModelUiBlock({
    type: 'interactive',
    props: {
      title: 'Как работает кэш браузера',
      summary: 'Браузер сохраняет копию файла, чтобы не скачивать его при каждом посещении.',
      panels: [
        { label: 'Первый визит', text: 'Браузер скачивает логотип и сохраняет его на час.' },
        { label: 'Через 10 минут', text: 'Копия ещё свежая. Браузер показывает логотип без запроса к серверу.' },
        { label: 'Через час', text: 'Срок истёк. Браузер может спросить сервер, изменился ли файл.' },
      ],
    },
  });
  expect(block?.type).toBe('interactive');
  f.setCompletedWidget({ version: 1, blocks: [{ ...block, id: 'widget-0' }] });
  await page.goto(`/chat/${chatId}`);
  const card = page.getByTestId('generative-ui-interactive');
  await expect(card.getByText('Как работает кэш браузера', { exact: true })).toHaveCount(1);
  await expect(card.getByText(/скачивает логотип/)).toBeVisible();
  const thread = (await page.getByTestId('chat-thread-scroll').boundingBox())!.width;
  const width = (await card.boundingBox())!.width;
  expect(width).toBeCloseTo(info.project.name === 'desktop' ? 876 : thread - 28, 0);
  const second = card.getByRole('button', { name: 'Через 10 минут' });
  await expect(second).toHaveAttribute('aria-expanded', 'false');
  await second.click();
  await expect(second).toHaveAttribute('aria-expanded', 'true');
  await expect(card.getByText(/скачивает логотип/)).toBeVisible();
  await expect(card.getByText(/Копия ещё свежая/)).toBeVisible();
  await card.evaluate((node) => node.scrollIntoView({ block: 'center' }));
  await card.screenshot({ path: info.outputPath('explainer.png'), scale: 'css' });
  await second.click();
  await expect(card.getByText(/Копия ещё свежая/)).toBeHidden();
  await card.getByRole('button', { name: 'Через час' }).click();
  await expect(card.getByText(/Срок истёк/)).toBeVisible();
  await expect(card.getByText(/скачивает логотип/)).toBeVisible();
  await card.getByRole('button', { name: 'Первый визит' }).click();
  await expect(card.getByText(/скачивает логотип/)).toBeHidden();
  await expect(card.getByText(/Срок истёк/)).toBeVisible();
  await expect(page.getByText('Mini-task', { exact: true })).toHaveCount(0);
  expect(await card.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
});

test('browser steps stay aligned with the composer at wide and compact sizes', async ({ context, page }, info) => {
  const desktop = info.project.name === 'desktop';
  if (desktop) await page.setViewportSize({ width: 1720, height: 1084 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await seed(context);
  const f = await fixture(page);
  const block = parseModelUiBlock({
    type: 'interactive',
    props: {
      title: 'От адреса до страницы',
      summary: 'Браузер превращает имя сайта в IP-адрес, открывает защищённое соединение, получает HTML и рисует страницу.',
      panels: [
        { label: '1. Разбор адреса', text: 'Браузер делит строку на схему (https), домен и путь, проверяет кэш и HSTS — возможно, страница уже сохранена локально.' },
        { label: '2. DNS', text: 'Браузер узнаёт IP-адрес сервера.' },
        { label: '3. Соединение', text: 'Браузер устанавливает защищённое соединение.' },
        { label: '4. Запрос и ответ', text: 'Сервер возвращает HTML.' },
        { label: '5. Отрисовка', text: 'Браузер рисует страницу.' },
      ],
    },
  });
  f.setCompletedWidget({ version: 1, blocks: [{ ...block, id: 'widget-0' }] });
  await page.goto(`/chat/${chatId}`);
  const card = page.getByTestId('generative-ui-interactive');
  await expect(card.getByRole('button')).toHaveCount(5);
  await expect(card.getByText(/делит строку/)).toBeVisible();
  const composer = page.getByTestId('composer-frame');
  const area = (await page.getByTestId('chat-thread-scroll').boundingBox())!.width;
  for (const element of [card, composer]) {
    const box = (await element.boundingBox())!;
    expect(box.width).toBeCloseTo(desktop ? area * 0.6 : area - (element === card ? 28 : 32), 0);
  }
  await card.screenshot({ path: info.outputPath('steps.png'), scale: 'css' });
  await page.screenshot({ path: info.outputPath('chat.png'), scale: 'css' });
  await card.getByRole('button', { name: '5. Отрисовка' }).press('Enter');
  await expect(card.getByText('Браузер рисует страницу.')).toBeVisible();
  if (desktop) {
    for (const width of [1920, 1280, 1024]) {
      await page.setViewportSize({ width, height: 1084 });
      const remaining = (await page.getByTestId('chat-thread-scroll').boundingBox())!.width;
      const expected = width === 1920 ? remaining * 0.6 : width === 1280 ? 876 : remaining - 32;
      for (const element of [card, composer]) {
        await expect.poll(async () => (await element.boundingBox())!.width).toBeCloseTo(expected, 0);
      }
    }
  }
});

test('the empty composer optically centers its placeholder without shifting typed text', async ({ context, page }) => {
  await seed(context);
  await fixture(page);
  await page.goto('/');
  const input = page.getByLabel('Message', { exact: true });
  await expect(input).toHaveAttribute('placeholder', 'Send a message');
  const field = await input.boundingBox();
  const frame = await page.getByTestId('composer-frame').boundingBox();
  if (!field || !frame) throw new Error('Composer is missing');
  const offset = field.y + field.height / 2 - frame.y - frame.height / 2;
  expect(offset).toBeCloseTo(-1, 0);
  await input.fill('First line\nSecond line');
  await expect(input).toHaveCSS('transform', 'none');
  await input.clear();
  await expect(input).toHaveValue('');
});

test('a new document draft opens automatically before file creation', async ({ context, page }) => {
  await seed(context);
  const f = await fixture(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Choose model' }).click();
  await page.getByRole('button', { name: /Synthetic Model Tools supported/ }).click();
  await page.getByLabel('Message', { exact: true }).fill('Word, краткий обзор');
  f.addDraft({
    id: 'draft-history',
    title: 'История древнего мира',
    format: 'docx',
    blocks: [{ type: 'paragraph', text: 'Месопотамия и Египет.' }],
  });
  await page.getByRole('button', { name: 'Send ↑', exact: true }).click();
  await expect(page.getByTestId('draft-panel')).toBeVisible();
  await expect(page.getByLabel('Draft title')).toHaveValue('История древнего мира');
  expect(f.draftCreates).toHaveLength(0);
  await page.getByRole('button', { name: 'Back', exact: true }).last().click();
  await expect(page.getByTestId('draft-panel')).toHaveCount(0);
  await page.getByTestId('draft-link').click();
  await expect(page.getByTestId('draft-panel')).toBeVisible();
  expect(f.draftCreates).toHaveLength(0);
});

test('draft canvas wraps long text, undoes edits and keeps wide tables inside the page', async ({ context, page }, info) => {
  await seed(context);
  const f = await fixture(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Choose model' }).click();
  await page.getByRole('button', { name: /Synthetic Model Tools supported/ }).click();
  await page.getByLabel('Message', { exact: true }).fill('Сделай краткий обзор истории древнего мира в Word');
  const body = 'Первые города возникли в долинах крупных рек. Вода помогала выращивать зерно, перевозить товары и связывать поселения друг с другом.';
  f.addDraft({
    id: 'draft-long', title: 'История древнего мира', format: 'docx',
    blocks: [
      { type: 'paragraph', text: body },
      { type: 'heading', level: 2, text: 'Первые цивилизации' },
      { type: 'list', ordered: false, items: [
        'Месопотамия — первые города и клинопись.',
        'Древний Египет — земледелие в долине Нила.',
        'Долина Инда — города с продуманной планировкой.',
      ] },
      { type: 'heading', level: 2, text: 'Ключевые события' },
      { type: 'table', header: ['Период', 'Регион', 'Событие'], rows: [['ок. 3200 до н. э.', 'Шумер', 'Появление письменности'], ['ок. 3100 до н. э.', 'Египет', 'Объединение царств']] },
    ],
  });
  await page.getByRole('button', { name: 'Send ↑', exact: true }).click();
  const panel = page.getByTestId('draft-panel');
  await expect(panel).toBeVisible();
  const canvas = page.getByRole('textbox', { name: 'Document body' });
  const input = canvas.locator(':scope > p').first();
  await expect(panel.locator('[contenteditable=true]')).toHaveCount(1);
  await expect(input).toHaveText(body);
  await expect.poll(() => input.evaluate((node) => node.scrollHeight - node.clientHeight)).toBeLessThanOrEqual(1);
  await expect(page.getByTestId('draft-toolbar')).toBeVisible();
  await expect.poll(() => panel.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
  await panel.screenshot({path: info.outputPath('editor.png')});
  await input.evaluate(node => {
    const range = document.createRange();
    range.selectNodeContents(node);
    const sel = window.getSelection()!;
    sel.removeAllRanges();
    sel.addRange(range);
    (node.parentElement as HTMLElement).focus();
  });
  await page.keyboard.insertText('New text');
  await page.getByLabel('Undo', { exact: true }).click();
  await expect(input).toHaveText(body);
  await page.getByLabel('Redo', { exact: true }).click();
  await expect(input).toHaveText('New text');
  await page.getByLabel('Add paragraph', { exact: true }).click();
  await expect(canvas.locator(':scope > p')).toHaveCount(2);
  expect(f.draftCreates).toHaveLength(0);
});

test('nested modal dismissal leaves settings open and the sheet grip supports dragging', async ({
  context, page,
}, info) => {
  await seed(context);
  await fixture(page);
  await page.goto('/');
  await openAccountMenu(page, info.project.name);
  await page.getByRole('button', { name: 'Settings', exact: true }).last().click();
  const settings = page.getByTestId('settings-modal');
  await expect(settings).toHaveCSS('opacity', '1');
  const close = settings.getByRole('button', { name: 'Close dialog' });
  expect((await close.boundingBox())!.width).toBeGreaterThanOrEqual(44);
  await page.screenshot({ path: info.outputPath('settings.png') });
  await settings.getByRole('button', { name: 'Calendar timezone' }).click();
  const zones = page.getByTestId('timezone-modal');
  await expect(zones).toHaveCSS('opacity', '1');
  await expect(zones.getByLabel('Search timezones')).toBeVisible();
  await page.screenshot({ path: info.outputPath('zones.png') });
  await page.keyboard.press('Escape');
  await expect(zones).toHaveCount(0);
  await expect(settings).toBeVisible();
  if (info.project.name === 'mobile-web') {
    const grip = (await settings.getByTestId('sheet-grip').boundingBox())!;
    const x = grip.x + grip.width / 2;
    const y = grip.y + grip.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + 120, { steps: 10 });
    await expect.poll(async () => (await settings.boundingBox())!.y).toBeGreaterThan(grip.y + 60);
    await page.mouse.up();
  } else {
    await close.click();
  }
  await expect(settings).toHaveCount(0);
});

test('settings keeps the same bounds across tabs', async ({ context, page }, info) => {
  await seed(context);
  await fixture(page);
  await page.goto('/');
  await openAccountMenu(page, info.project.name);
  await page.getByRole('button', { name: 'Settings', exact: true }).last().click();
  const settings = page.getByTestId('settings-modal');
  const button = (name: string) => settings.getByRole('button', { name, exact: true });
  await expect(settings).toHaveCSS('opacity', '1');
  await expect(button('Connections')).toBeVisible();
  const bounds = await settings.boundingBox();
  const mobile = info.project.name === 'mobile-web';
  if (!mobile) expect(bounds).toMatchObject({ width: 740, height: 620 });
  for (const tab of ['OpenRouter key', 'Connections', 'Data & account', 'Your account']) {
    await button(tab).click();
    await expect(button('Calendar timezone')).toHaveCount(0);
    expect(await settings.boundingBox()).toEqual(bounds);
    await button(mobile ? 'Back to settings' : 'General').click();
    await expect(button('Calendar timezone')).toBeVisible();
    expect(await settings.boundingBox()).toEqual(bounds);
  }
});

test('reduced motion keeps settings and confirmation toast static', async ({ context, page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await seed(context);
  await fixture(page);
  await page.goto('/');
  await openAccountMenu(page);
  await page.getByRole('button', { name: 'Settings', exact: true }).last().click();
  const panel = page.getByTestId('settings-modal');
  await expect(panel).toHaveCSS('opacity', '1');
  await panel.getByRole('button', { name: 'Dark', exact: true }).click();
  const toast = page.getByTestId('toast');
  await expect(toast).toHaveText('Appearance updated.');
  const samples = await toast.evaluate(async (element) => {
    const frames = [];
    for (let i = 0; i < 5; i++) {
      await new Promise(requestAnimationFrame);
      const style = getComputedStyle(element);
      frames.push([Number(style.opacity), new DOMMatrix(style.transform).m41]);
    }
    return frames;
  });
  expect(samples).toEqual(Array(5).fill([1, 0]));
  await expect(toast).toHaveCount(0);
});

test('a document tool shows a localized activity label without text skeletons', async ({ context, page }) => {
  await seed(context);
  const f = await fixture(page, 'Synthetic result', 'ru');
  const finish = Promise.withResolvers<void>();
  await page.route(`http://localhost:3001/v1/runs/${runId}/events**`, async (route) => {
    await finish.promise;
    await route.fallback();
  });
  await page.route(`http://localhost:3001/v1/runs/${runId}`, async (route) => {
    const snapshot = f.snapshot();
    if (snapshot.run?.status === 'completed') return route.fallback();
    return route.fulfill({ json: { data: {
      ...snapshot,
      run: { ...snapshot.run, status: 'running' },
      tool_calls: [{ id: 'tool-1', name: 'draft_document', status: 'executing', arguments: {} }],
    } } });
  });
  await page.goto('/');
  const input = page.getByRole('textbox').first();
  await input.fill('Create a document');
  await page.getByRole('button', { name: /Send ↑|Отправить/ }).last().click();
  try {
    await expect(page.getByTestId('reply-activity')).toHaveText('Готовлю документ…');
    await expect(page.getByTestId('thinking-skeleton-line')).toHaveCount(0);
  } finally {
    finish.resolve();
  }
  await expect(page.getByText('Synthetic result')).toBeVisible();
  await expect(page.getByTestId('reply-activity')).toHaveCount(0);
});

test('image generation replaces thinking lines through photo decode and reveal', async ({
  context,
  page,
}, info) => {
  await seed(context);
  await page.emulateMedia({
    colorScheme: 'dark',
    reducedMotion: info.project.name === 'desktop' ? 'no-preference' : 'reduce',
  });
  const f = await fixture(page, 'Synthetic answer with a photo\n\nФайл: generated-123123123123.png', 'en', [], 'image');
  const decode = Promise.withResolvers<void>();
  await page.route('https://synthetic.supabase.co/preview.png', async (route) => {
    await decode.promise;
    await route.fulfill({
      headers: { 'Access-Control-Allow-Origin': '*' },
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="180"><rect width="300" height="180" fill="#709bbd"/><circle cx="200" cy="90" r="44" fill="#ffd791"/><path d="M0 250L140 107L300 240V300H0Z" fill="#215574"/></svg>',
    });
  });
  const finish = Promise.withResolvers<void>();
  await page.route(`http://localhost:3001/v1/runs/${runId}/events**`, async (route) => {
    await finish.promise;
    await route.fallback();
  });
  await page.route(`http://localhost:3001/v1/runs/${runId}`, async (route) => {
    const snapshot = f.snapshot();
    if (snapshot.run?.status === 'completed') return route.fallback();
    return route.fulfill({
      json: {
        data: {
          ...snapshot,
          run: { ...snapshot.run, status: 'running' },
          tool_calls: [
            { id: 'tool-1', name: 'generate_image', status: 'executing', arguments: {} },
          ],
        },
      },
    });
  });
  await page.goto('/');
  await page.getByLabel('Message', { exact: true }).fill('Create a photo of a seaside cottage');
  await page.getByRole('button', { name: 'Send ↑', exact: true }).click();
  const preview = page.getByTestId('image-generation');
  try {
    await expect(preview).toBeInViewport();
    await expect(page.getByText('Creating image…')).toBeVisible();
    await expect(page.getByTestId('thinking-brain')).toHaveCount(0);
    await expect(preview.locator('canvas')).toBeVisible();
    if (info.project.name === 'desktop') {
      const frames = await preview.locator('canvas').evaluate(async (canvas) => {
        const ctx = (canvas as HTMLCanvasElement).getContext('webgl')!;
        const draw = ctx.drawArrays.bind(ctx);
        let draws = 0;
        ctx.drawArrays = (...args: Parameters<typeof draw>) => { draws++; draw(...args); };
        const start = performance.now();
        for (let i = 0; i < 45; i++) await new Promise(requestAnimationFrame);
        ctx.drawArrays = draw;
        const elapsed = performance.now() - start;
        // Render both sides of the wrap with the actual shader, without waiting two minutes.
        const phase = ctx.getUniformLocation(ctx.getParameter(ctx.CURRENT_PROGRAM), 't');
        function pixels(turn: number) {
          ctx.uniform1f(phase, turn);
          draw(ctx.TRIANGLES, 0, 3);
          const data = new Uint8Array(560 * 560 * 4);
          ctx.readPixels(0, 0, 560, 560, ctx.RGBA, ctx.UNSIGNED_BYTE, data);
          return data;
        }
        const first = pixels(0);
        const last = pixels(2 * Math.PI);
        const middle = pixels(Math.PI);
        const difference = (data: Uint8Array) =>
          data.reduce((sum, value, i) => sum + Math.abs(value - first[i]!), 0) / data.length;
        return { draws, elapsed, seam: difference(last), motion: difference(middle) };
      });
      await info.attach('generation-frames', {body: JSON.stringify(frames), contentType:'application/json'});
      console.log('generation frames',frames);
      expect(frames.draws).toBeGreaterThanOrEqual(44);
      expect(frames.seam).toBeLessThan(0.1);
      expect(frames.motion).toBeGreaterThan(5);
    }
    await expect(page.getByTestId('thinking-skeleton-line')).toHaveCount(0);
    await page.screenshot({ path: info.outputPath('image-preview.png') });
  } finally {
    finish.resolve();
  }
  await expect(page.getByText(/Synthetic answer with/)).toBeVisible();
  await expect(preview).toBeVisible();
  await expect(page.getByText(/generated-123123123123/)).toHaveCount(0);
  await expect(page.getByTestId('thinking-skeleton-line')).toHaveCount(0);
  await expect(page.getByTestId('attachment-photo-skeleton')).toHaveCount(0);
  decode.resolve();
  await expect(page.getByText('Creating image…')).toHaveCount(0);
  if (info.project.name === 'desktop') {
    await expect(preview).toBeVisible();
    await expect(preview).toHaveCSS('height', '168px');
    await expect.poll(() => preview.locator('canvas').evaluate((canvas) => {
      const gl = (canvas as HTMLCanvasElement).getContext('webgl')!;
      const program = gl.getParameter(gl.CURRENT_PROGRAM);
      return gl.getUniform(program, gl.getUniformLocation(program, 'sampled')) &&
        gl.getUniform(program, gl.getUniformLocation(program, 'progress')) > 0.35;
    }), {intervals: [50]}).toBe(true);
    await page.screenshot({ path: info.outputPath('reveal.png') });
  }
  await expect(preview).toHaveCount(0);
  await expect(page.getByTestId('attachment-card')).toHaveCount(1);
  await page.getByTestId('attachment-card').click();
  await expect(page.getByTestId('viewer-photo')).toBeVisible();
  await expect(page.getByTestId('photo-viewer')).toHaveCSS('width', page.viewportSize()!.width + 'px');
  await expect.poll(async () => {
    const box = await page.getByTestId('viewer-photo').boundingBox();
    return box && box.width / box.height;
  }).toBeCloseTo(300 / 180, 2);
  await page.screenshot({path: info.outputPath('full-photo.png'), animations:'disabled'});
  await page.getByRole('button', {name:'Close image'}).click();
  await expect(page.getByTestId('photo-viewer')).toHaveCount(0);
});

test('draft conflict allows copy, reload, another save and discard without retry', async ({
  context,
  page,
}) => {
  await seed(context);
  const f = await fixture(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Choose model' }).click();
  await page.getByRole('button', { name: /Synthetic Model Tools supported/ }).click();
  await page.getByLabel('Message', { exact: true }).fill('Create a PDF');
  f.addDraft({
    id: 'conflict',
    title: 'Original',
    format: 'pdf',
    blocks: [{ type: 'paragraph', text: 'Synthetic text' }],
  });
  await page.getByRole('button', { name: 'Send ↑', exact: true }).click();
  const panel = page.getByTestId('draft-panel');
  const title = page.getByLabel('Draft title');
  await expect(title).toHaveValue('Original');
  f.updateDraftElsewhere('conflict');
  await panel.getByRole('radio', { name: 'DOCX' }).click();
  await title.fill('Local title');
  await panel.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(panel.getByText('Draft was updated')).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Create file' })).toBeDisabled();
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await panel.getByText('Copy local text').click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toContain('Local title');
  await panel.getByText('Reload draft').click();
  await expect(title).toHaveValue('Remote title');
  await expect(panel.getByRole('radio', { name: 'PDF' })).toBeChecked();
  await title.fill('Saved after reload');
  await expect.poll(() => f.draftPatches.length).toBe(2);
  await expect(panel.getByText('Saved', { exact: true })).toBeVisible();
  f.updateDraftElsewhere('conflict');
  await title.fill('Discard me');
  await panel.getByText('Close without saving').click();
  await expect(panel).toHaveCount(0);
  expect(f.draftPatches).toHaveLength(3);
  expect(f.draftCreates).toHaveLength(0);
});

test('canvas selection spans paragraphs and Enter exits a list without a blank bullet', async ({
  context,
  page,
}) => {
  await seed(context);
  const f = await fixture(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Choose model' }).click();
  await page.getByRole('button', { name: /Synthetic Model Tools supported/ }).click();
  await page
    .getByLabel('Message', { exact: true })
    .fill('Create a Word document about ancient history');
  f.addDraft({
    id: 'draft-selection',
    title: 'History',
    format: 'docx',
    blocks: [
      { type: 'paragraph', text: 'Egypt' },
      { type: 'paragraph', text: 'Rome' },
    ],
  });
  await page.getByRole('button', { name: 'Send ↑', exact: true }).click();
  const canvas = page.getByRole('textbox', { name: 'Document body' });
  await canvas.focus();
  await canvas.evaluate((node) => {
    const ps = node.querySelectorAll('p');
    window.getSelection()!.setBaseAndExtent(ps[0]!.firstChild!, 0, ps[1]!.firstChild!, 4);
  });
  await page.getByLabel('Bulleted list', { exact: true }).click();
  await expect(canvas.locator('li')).toHaveText(['Egypt', 'Rome']);
  await canvas.locator('li p').last().click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await expect(canvas.locator('li')).toHaveCount(3);
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('Next section');
  await expect(canvas.locator('li')).toHaveText(['Egypt', 'Rome']);
  await expect(canvas.locator('ul + p')).toHaveText('Next section');
  await expect.poll(() => JSON.stringify(f.draftPatches.at(-1))).toContain('Next section');
});

test('legacy unavailable widgets leave saved text readable', async ({ context, page }) => {
  await seed(context);
  const f = await fixture(page);
  const missing = { id: 'widget-0', type: 'unavailable', props: {} };
  f.setCompletedWidget({ version: 1, blocks: [missing] });
  await page.goto(`/chat/${chatId}`);
  await expect(page.getByTestId('chat-thread-scroll').getByText('Synthetic widget')).toBeVisible();
  f.setCompletedWidget({ version: 1, blocks: [missing, {
    id: 'markdown-1', type: 'markdown', props: { text: 'Surviving explanation' },
  }] });
  await page.reload();
  await expect(page.getByText('Surviving explanation')).toBeVisible();
  await expect(page.getByText('Interactive block unavailable.')).toHaveCount(0);
});

test('draft format persists without creating a file and applies the last choice on create', async ({ context, page }) => {
  await seed(context);
  const f = await fixture(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Choose model' }).click();
  await page.getByRole('button', { name: /Synthetic Model Tools supported/ }).click();
  await page.getByLabel('Message', { exact: true }).fill('Create a Word report');
  f.addDraft({
    id: 'format-choice', title: 'History', format: 'docx',
    blocks: [{ type: 'paragraph', text: 'Nile Valley' }],
  });
  await page.getByRole('button', { name: 'Send ↑', exact: true }).click();
  const panel = page.getByTestId('draft-panel');
  const docx = panel.getByRole('radio', { name: 'DOCX' });
  const pdf = panel.getByRole('radio', { name: 'PDF' });
  await expect(docx).toBeChecked();
  await pdf.click();
  await expect(pdf).toBeChecked();
  await panel.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(panel).toHaveCount(0);
  expect(f.draftPatches.at(-1)).toMatchObject({ format: 'pdf' });
  expect(f.draftCreates).toHaveLength(0);
  await page.getByTestId('draft-link').click();
  await expect(pdf).toBeChecked();
  await expect(panel.getByText('Nile Valley')).toBeVisible();
  await expect(panel).toHaveScreenshot('draft.png', visualOptions);
  await docx.click();
  await panel.getByRole('button', { name: 'Create file' }).click();
  await expect(panel.getByText('File created')).toBeVisible();
  await expect(panel.getByRole('radio')).toHaveCount(0);
  await expect(panel.getByText('DOCX', { exact: true })).toBeVisible();
  expect(f.draftPatches.at(-1)).toMatchObject({ format: 'docx' });
  expect(f.draftCreates).toEqual(['format-choice']);
});

const visualOptions = {
  animations: 'disabled', caret: 'hide', scale: 'css', maxDiffPixelRatio: 0.001,
} as const;

for (const locale of ['en', 'ru'] as const) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`UI-18 chat and panels ${locale} ${scheme}`, async ({ context, page }, info) => {
      await seed(context);
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      await fixture(page, undefined, locale);
      await page.goto('/');
      const model = page.getByRole('button', { name: locale === 'ru' ? 'Выбрать модель' : 'Choose model' });
      await expect(model).toBeVisible();
      await expect(page.getByText(/Synthetic\?/).first()).toBeVisible();
      const prefix = locale + '-' + scheme;
      await expect(page).toHaveScreenshot(prefix + '-home.png', visualOptions);
      await model.click();
      const picker = page.getByTestId(info.project.name === 'desktop' ? 'model-popover' : 'dialog-panel');
      await expect(picker.getByText('Synthetic Model', { exact: true }).first()).toBeVisible();
      await expect(picker).toHaveScreenshot(prefix + '-models.png', visualOptions);
      await page.keyboard.press('Escape');
      await expect(picker).toHaveCount(0);
      await openAccountMenu(page);
      await page.getByRole('button', { name: locale === 'ru' ? 'Настройки' : 'Settings', exact: true }).last().click();
      await expect(page.getByTestId('settings-modal')).toHaveScreenshot(prefix + '-settings.png', visualOptions);
    });
  }
}

test('UI-18 search distinguishes pending, failure and empty results', async ({ context, page }, info) => {
  await seed(context);
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'light' });
  await fixture(page);
  const gate = Promise.withResolvers<void>();
  let failed = true;
  await page.route('**/v1/search/messages**', async (route) => {
    await gate.promise;
    if (failed) return route.fulfill({ status: 503, json: {} });
    return route.fulfill({ json: { data: [] } });
  });
  await page.goto('/');
  if (info.project.name === 'mobile-web') {
    await page.getByRole('button', { name: 'Open conversation history' }).click();
  }
  await page.getByRole('button', { name: 'Search conversation history' }).click();
  const panel = page.getByTestId('search-modal');
  await panel.getByLabel('Search chats and messages').fill('absent');
  await expect(panel.getByText('Searching…')).toBeVisible();
  await expect(panel.getByText('No matching chats.')).toHaveCount(0);
  await expect(panel).toHaveScreenshot('search-loading.png', visualOptions);
  gate.resolve();
  await expect(panel.getByText('Some results could not be loaded.')).toBeVisible();
  await expect(panel.getByText('No matching chats.')).toHaveCount(0);
  await expect(panel).toHaveScreenshot('search-error.png', visualOptions);
  failed = false;
  await panel.getByRole('button', { name: 'Try again' }).click();
  await expect(panel.getByText('No matching chats.')).toBeVisible();
});

test('UI-11 tablet sheets dismiss back to the model trigger and leave the draft intact', async ({ context, page }) => {
  await seed(context);
  await fixture(page);
  await page.setViewportSize({ width: 820, height: 900 });
  await page.goto('/');
  const input = page.getByLabel('Message', { exact: true });
  await input.fill('Keep this draft');
  const model = page.getByRole('button', { name: 'Choose model' });
  await model.focus();
  await page.keyboard.press('Enter');
  const sheet = page.getByTestId('dialog-panel');
  await expect(sheet.getByTestId('sheet-grip')).toBeVisible();
  await expect(sheet).toHaveCSS('opacity', '1');
  const bounds = (await sheet.boundingBox())!;
  expect(bounds.width).toBeCloseTo(820, 0);
  expect(bounds.y + bounds.height).toBeCloseTo(900, 0);
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(model).toBeFocused();
  await expect(input).toHaveValue('Keep this draft');
});

test('UI-13 offline state preserves input and allows sending after recovery', async ({ context, page }) => {
  await seed(context);
  await fixture(page);
  await page.goto('/');
  const input = page.getByLabel('Message', { exact: true });
  const send = page.getByRole('button', { name: 'Send ↑', exact: true });
  await input.fill('Stay here');
  await expect(send).toBeEnabled();
  await context.setOffline(true);
  try {
    await expect(page.getByText('Connection unavailable. Check your network.')).toBeVisible();
    await expect(send).toBeDisabled();
    await expect(input).toHaveValue('Stay here');
  } finally {
    await context.setOffline(false);
  }
  await expect(send).toBeEnabled();
  await expect(page.getByText('Connection unavailable. Check your network.')).toHaveCount(0);
});

test('UI-15 reopens a draft at its last scroll position', async ({ context, page }) => {
  await seed(context);
  const api = await fixture(page);
  await page.goto('/');
  api.addDraft({
    id: 'draft-scroll-position', title: 'Field notes', format: 'docx',
    blocks: Array.from({ length: 42 }, (_, index) => ({ type: 'paragraph', text: 'Entry ' + index })),
  });
  await page.getByLabel('Message', { exact: true }).fill('Draft notes');
  await page.getByRole('button', { name: 'Send ↑', exact: true }).click();
  const scroll = page.getByTestId('draft-scroll');
  await scroll.evaluate((node) => { node.scrollTop = 320; });
  await expect.poll(() => scroll.evaluate(node => node.scrollTop)).toBe(320);
  await page.getByTestId('draft-panel').getByRole('button', { name: 'Back', exact: true }).click();
  await expect(scroll).toHaveCount(0);
  await page.getByTestId('draft-link').click();
  await expect.poll(() => scroll.evaluate(node => node.scrollTop)).toBe(320);
});

for (const motion of ['reduce', 'no-preference'] as const) {
  test('UI-17 streamed text respects ' + motion, async ({ context, page }) => {
    await seed(context);
    await page.emulateMedia({ reducedMotion: motion });
    const text = 'Начало ' + '👋 hello '.repeat(60) + 'конец';
    const api = await fixture(page, text);
    const finish = Promise.withResolvers<void>();
    await page.route('**/v1/runs/*/events**', async (route) => {
      await finish.promise;
      return route.fallback();
    });
    await page.route('**/v1/runs/' + runId, async (route) => {
      const current = api.snapshot();
      return route.fulfill({ json: { data: {
        ...current,
        run: { ...current.run, status: 'running' },
        assistant_message: { ...current.assistant_message, content: text },
      } } });
    });
    await page.goto('/');
    await page.getByLabel('Message', { exact: true }).fill('Test streaming');
    await page.evaluate(() => {
      const samples: string[] = [];
      const observer = new MutationObserver(() => {
        const value = document.querySelector('[data-testid="assistant-message-body"]')?.textContent;
        if (!value || samples.at(-1) === value) return;
        samples.push(value);
        if (value.includes('конец')) observer.disconnect();
      });
      observer.observe(document.body, { childList: true, characterData: true, subtree: true });
      Object.assign(window, { samples });
    });
    try {
      await page.getByRole('button', { name: 'Send ↑', exact: true }).click();
      await expect(page.getByTestId('assistant-message-body')).toContainText('конец');
      const samples = await page.evaluate(() => (window as Window & { samples?: string[] }).samples!);
      const partial = samples.filter(value => value.startsWith('Начало') && !value.includes('конец'));
      if (motion === 'reduce') expect(partial).toHaveLength(0);
      else expect(partial.length).toBeGreaterThan(1);
      expect(samples.every(value => value.isWellFormed())).toBe(true);
    } finally {
      finish.resolve();
    }
  });
}

async function openRetryPrompt(context: BrowserContext, page: Page) {
  await seed(context);
  const api = await fixture(page, 'Synthetic explanation', 'en', [], false, true);
  await page.goto('/');
  await page.getByLabel('Message', { exact: true }).fill('Дай мне задание');
  await page.getByRole('button', { name: 'Send ↑', exact: true }).click();
  await expect(page.getByTestId('prep-steps')).toBeVisible();
  const retry = page.getByRole('button', { name: 'Retry last response' });
  await retry.click();
  const start = page.getByRole('button', { name: 'Start new attempt' });
  await expect(start).toBeVisible();
  return { retry, start, api };
}

test('H02 retry ignores clicks during dismissal and consumes a double confirmation once', async ({
  context,
  page,
}) => {
  const { retry, start, api } = await openRetryPrompt(context, page);
  const release = Promise.withResolvers<void>();
  const keys: string[] = [];
  await page.route('**/v1/messages/' + userId + '/retry', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    keys.push(route.request().headers()['idempotency-key']!);
    await release.promise;
    await route.fulfill({ status: 202, json: { data: { run: api.snapshot().run } } });
  });
  try {
    // Exercise the retained button directly while the dialog is animating out.
    await start.evaluate((button) => {
      const dialog = button.closest('[data-testid="dialog-panel"]')!;
      dialog.querySelector<HTMLElement>('[aria-label="Close dialog"]')!.click();
      (button as HTMLElement).click();
    });
    await expect(start).toHaveCount(0);
    expect(keys).toHaveLength(0);
    await retry.click();
    await start.evaluate(async (button) => {
      (button as HTMLElement).click();
      await new Promise((resolve) => setTimeout(resolve, 80));
      (button as HTMLElement).click();
    });
    await expect.poll(() => keys.length).toBe(1);
    await expect(start).toHaveCount(0);
    await expect(retry).toBeDisabled();
    expect(keys).toHaveLength(1);
  } finally {
    release.resolve();
  }
  await expect(retry).toBeEnabled();
  expect(keys).toHaveLength(1);
});

test('H02 retry reuses the key and prep after an uncertain result and reload', async ({
  context,
  page,
}) => {
  const { retry, start, api } = await openRetryPrompt(context, page);
  const attempts: { key: string; body: unknown }[] = [];
  await page.route('**/v1/messages/' + userId + '/retry', async (route) => {
    const request = route.request();
    if (request.method() !== 'POST') return route.fallback();
    attempts.push({ key: request.headers()['idempotency-key']!, body: request.postDataJSON() });
    if (attempts.length === 1)
      return route.fulfill({ status: 503, json: { error: { message: 'Attempt not confirmed' } } });
    return route.fulfill({ status: 202, json: { data: { run: api.snapshot().run } } });
  });
  await start.click();
  await expect(page.getByText('Attempt not confirmed', { exact: true })).toBeVisible();
  expect(attempts[0]?.key).toMatch(/^[0-9a-f-]{36}$/);
  expect(attempts[0]?.body).toMatchObject({ prep: { goal: 'Team' } });
  await page.reload();
  await retry.click();
  await start.click();
  await expect.poll(() => attempts.length).toBe(2);
  expect(attempts[1]).toEqual(attempts[0]);
  await expect(start).toHaveCount(0);
  await retry.click();
  await start.click();
  await expect.poll(() => attempts.length).toBe(3);
  expect(attempts[2]?.key).not.toBe(attempts[1]?.key);
});

test('H03 stale deletion preserves the current draft and needs a new confirmation', async ({ context, page }) => {
  await seed(context);
  const f = await fixture(page);
  f.setCompletedWidget(undefined);
  let current = 1;
  const versions: string[] = [];
  await page.route('**/v1/conversations/' + chatId, async (route) => {
    const req = route.request();
    if (req.method() === 'GET') return route.fulfill({ json: { data: {
      id: chatId, title: 'Review ' + current, model_id: 'synthetic/model',
      enabled_tools: [], version: current, created_at: time, updated_at: time,
    } } });
    if (req.method() !== 'DELETE') return route.fallback();
    versions.push(req.headers()['if-match'] ?? '');
    if (versions.length === 1) {
      current++;
      return route.fulfill({ status: 409, json: { error: { code: 'VERSION_CONFLICT', message: 'Conflict' } } });
    }
    return route.fulfill({ status: 202, json: { data: { deletion_status: 'scheduled' } } });
  });
  await page.goto('/chat/' + chatId);
  const message = page.getByLabel('Message', { exact: true });
  await message.fill('Save my work');
  async function confirmDelete() {
    await page.getByRole('button', { name: 'Conversation menu' }).click();
    await page.getByRole('button', { name: 'Delete conversation', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete conversation', exact: true }).click();
  }
  await confirmDelete();
  await expect(page.getByText('This conversation changed. Review it before deleting it.')).toBeVisible();
  expect(versions).toEqual(['"1"']);
  await expect(message).toHaveValue('Save my work');
  await confirmDelete();
  await expect(page).toHaveURL(/\/$/);
  expect(versions).toEqual(['"1"', '"2"']);
  await expect(message).toHaveValue('');
});

test('H02 a lost first acknowledgement keeps its operation identity after reload', async ({ context, page }) => {
  await seed(context);
  await fixture(page);
  const attempts: { key?: string; body: unknown }[] = [];
  await page.route('**/v1/conversations/*/messages', async (route) => {
    const req = route.request();
    if (req.method() !== 'POST') return route.fallback();
    attempts.push({ key: req.headers()['idempotency-key'], body: req.postDataJSON() });
    if (attempts.length > 1) return route.fallback();
    return route.fulfill({ status: 503, json: { error: { code: 'UNAVAILABLE', message: 'Please retry' } } });
  });
  await page.goto('/');
  const input = page.getByLabel('Message', { exact: true });
  const send = page.getByRole('button', { name: 'Send ↑', exact: true });
  await input.fill('Keep one copy');
  await send.click();
  await expect(page.getByText('Please retry', { exact: true })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(chatId + '$'));
  await page.reload();
  await expect(input).toHaveValue('Keep one copy');
  await send.click();
  await expect(page.getByText(/Synthetic answer with/)).toBeVisible();
  expect(attempts[0]?.key).toBeTruthy();
  expect(attempts).toHaveLength(2);
  expect(attempts[1]).toEqual(attempts[0]);
});

test('H06 existing chat waits for the selected model and saved budget before sending', async ({ context, page }) => {
  await seed(context);
  const f = await fixture(page);
  f.setCompletedWidget(undefined);
  const ready = Promise.withResolvers<void>();
  const budget = Promise.withResolvers<void>();
  const saving = Promise.withResolvers<void>();
  const versions: string[] = [];
  await page.route('**/v1/conversations/' + chatId, async (route) => {
    if (route.request().method() === 'GET') await ready.promise;
    if (route.request().method() === 'PATCH') {
      saving.resolve();
      await budget.promise;
    }
    return route.fallback();
  });
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().endsWith('/messages')) versions.push(r.headers()['if-match'] ?? '');
  });
  await page.goto('/chat/' + chatId);
  const input = page.getByLabel('Message', { exact: true });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const send = button('Send ↑');
  await input.fill('Stay within the limit');
  try {
    await expect(button('Choose model')).toBeDisabled();
    await expect(send).toBeDisabled();
    await input.press('Enter');
    expect(f.submissions).toHaveLength(0);
  } finally { ready.resolve(); }
  await expect(button('Choose model')).toContainText('Synthetic Model');
  await expect(send).toBeEnabled();
  await button('Conversation menu').click();
  await button('Work tools').click();
  await button('Cost & limits').click();
  await page.getByLabel('Run budget USD').fill('0.01');
  await button('Save run budget').click();
  await saving.promise;
  try {
    await button('Close work tools').click();
    await expect(send).toBeDisabled();
    await input.press('Enter');
    await expect(input).toHaveValue('Stay within the limit');
    expect(versions).toEqual([]);
  } finally { budget.resolve(); }
  await send.click();
  await expect.poll(() => versions).toEqual(['"2"']);
});

test('M07 rapid theme changes use successive versions and preserve the final choice', async ({ context, page }) => {
  await seed(context);
  await fixture(page);
  let theme = 'system';
  let version = 1;
  const writes: string[] = [];
  const first = Promise.withResolvers<void>();
  await page.route('**/v1/profile', async (route) => {
    const req = route.request();
    if (req.method() === 'PATCH') {
      writes.push(req.headers()['if-match'] ?? '');
      if (writes.length === 1) await first.promise;
      theme = req.postDataJSON().theme;
      version++;
    }
    return route.fulfill({ json: { data: {
      id: owner, display_name: 'Synthetic Test User', theme, timezone: 'UTC', locale: 'en',
      version, generative_ui: false, created_at: time, updated_at: time,
    } } });
  });
  await page.goto('/settings');
  const light = page.getByRole('button', { name: 'Light', exact: true });
  await page.getByRole('button', { name: 'Dark', exact: true }).click();
  try {
    await expect.poll(() => writes.length).toBe(1);
    await light.click();
  } finally { first.resolve(); }
  await expect(light).toHaveAttribute('aria-pressed', 'true');
  expect(writes).toEqual(['"1"', '"2"']);
  expect(theme).toBe('light');
  await page.reload();
  await expect(light).toHaveAttribute('aria-pressed', 'true');
});

test('H05 search context belongs only to its chat across history, sidebar and home', async ({ context, page }) => {
  await seed(context);
  const f = await fixture(page);
  f.setCompletedWidget(undefined);
  const secondId = randomUUID();
  const second = {
    id: secondId, title: 'Second workspace chat', model_id: 'synthetic/model',
    enabled_tools: [], version: 1, created_at: time, updated_at: time,
  };
  const row = {
    id: userId, conversation_id: chatId, run_id: null, seq: '0',
    role: 'user', content: 'Search target in A', status: 'complete', file_ids: [], created_at: time,
  };
  await page.route('**/v1/conversations**', async (route) => {
    const url = new URL(route.request().url());
    const respond = (data: unknown) => route.fulfill({ json: { data, next_cursor: null } });
    if (url.pathname === '/v1/conversations' && !url.searchParams.has('pinned')) return respond([second]);
    const base = '/v1/conversations/' + secondId;
    if (url.pathname === base || url.pathname === base + '/seen') return respond(second);
    if (url.pathname === base + '/messages') return respond([{
      ...row, id: randomUUID(), conversation_id: secondId, content: 'Message in B',
    }]);
    if (url.pathname.startsWith(base + '/')) return respond([]);
    return route.fallback();
  });
  await page.route('**/v1/messages/*/context', (route) =>
    route.fulfill({ json: { data: [row, { ...row, id: randomUUID(), conversation_id: secondId, content: 'Wrong context' }] } }),
  );
  const target = page.getByText('Search target in A', { exact: true });
  const secondRow = page.getByText('Message in B', { exact: true });
  await page.goto('/chat/' + chatId + '?message=' + userId);
  await expect(target).toBeVisible();
  await expect(page.getByText('Wrong context', { exact: true })).toHaveCount(0);
  await page.evaluate((id) => {
    history.pushState(null, '', '/chat/' + id);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, secondId);
  await expect(secondRow).toBeVisible();
  await expect(target).toHaveCount(0);
  await page.goBack();
  await expect(target).toBeVisible();
  await page.goForward();
  await expect(secondRow).toBeVisible();
  await expect(target).toHaveCount(0);
  await page.goBack();
  await expect(target).toBeVisible();
  async function sidebarButton(name: string) {
    if (test.info().project.name === 'mobile-web')
      await page.getByRole('button', { name: 'Open conversation history' }).click();
    await page.getByRole('button', { name, exact: true }).click();
  }
  await sidebarButton(second.title);
  await expect(secondRow).toBeVisible();
  await expect(target).toHaveCount(0);
  await sidebarButton('New conversation');
  await expect(page.getByText(/What are we doing today/)).toBeVisible();
  await expect(target).toHaveCount(0);
  await expect(secondRow).toHaveCount(0);
});

test('H05 a new conversation drops the project from the preceding link', async ({ context, page }) => {
  await seed(context);
  const f = await fixture(page);
  await page.goto('/?project=' + randomUUID());
  if (test.info().project.name === 'mobile-web')
    await page.getByRole('button', { name: 'Open conversation history' }).click();
  await page.getByRole('button', { name: 'New conversation', exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.getByLabel('Message', { exact: true }).fill('No project selected');
  await page.getByRole('button', { name: 'Send ↑', exact: true }).click();
  await expect.poll(() => f.submissions.length).toBe(1);
  expect(f.chatPatches.some((patch) => 'project_id' in patch)).toBe(false);
});

test('H07 delayed profile preserves a restored and edited draft, focus and selection', async ({ context, page }) => {
  await seed(context);
  await fixture(page);
  await page.addInitScript((id) => {
    sessionStorage.setItem('composer-drafts:' + id, JSON.stringify({ home: 'Before editing' }));
  }, owner);
  const release = Promise.withResolvers<void>();
  await page.route('**/v1/profile', async (route) => {
    await release.promise;
    await route.fallback();
  });
  await page.goto('/');
  const input = page.getByLabel('Message', { exact: true });
  try {
    await expect(input).toHaveValue('Before editing');
    await input.fill('My first words');
    await input.evaluate((element: HTMLTextAreaElement) => element.setSelectionRange(3, 8));
  } finally { release.resolve(); }
  await expect(page.getByText(/What are we doing today, Synthetic/)).toBeVisible();
  await expect(input).toHaveValue('My first words');
  await expect(input).toBeFocused();
  expect(await input.evaluate((element: HTMLTextAreaElement) => [element.selectionStart, element.selectionEnd])).toEqual([3, 8]);
});

test('M14 storage quota keeps the latest draft in this tab across navigation', async ({ context, page }) => {
  await seed(context);
  const f = await fixture(page);
  f.setCompletedWidget(undefined);
  await page.goto('/chat/' + chatId);
  const input = page.getByLabel('Message', { exact: true });
  await input.fill('Older saved draft');
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await page.evaluate(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (this === sessionStorage && key.startsWith('composer-draft'))
        throw new DOMException('Full', 'QuotaExceededError');
      original.call(this, key, value);
    };
  });
  await input.fill('Retain these new words');
  await expect(page.getByText(/Your draft is only in memory/)).toBeVisible();
  await expect(input).toBeFocused();
  await page.evaluate(() => {
    history.pushState(null, '', '/');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page.getByText(/What are we doing today/)).toBeVisible();
  await page.goBack();
  await expect(input).toHaveValue('Retain these new words');
});

async function libraryFixture(context: BrowserContext, page: Page) {
  await seed(context);
  await fixture(page);
  const api = await workspaceFixture(page);
  const plan = randomUUID();
  const notes = randomUUID();
  const common = { version: 1, project_id: null, created_at: time, updated_at: time };
  api.documents.push(
    { ...common, id: plan, title: 'Plan', content: 'Original plan' },
    { ...common, id: notes, title: 'Notes', content: 'Original notes' },
  );
  await page.goto('/workspace?document=' + plan);
  const body = page.getByLabel('Document content', { exact: true });
  const title = page.getByLabel('Document title', { exact: true });
  const save = page.getByRole('button', { name: 'Save version', exact: true });
  await expect(body).toHaveValue('Original plan');
  return { api, plan, notes, title, body, save };
}

test('H08 Library retains typing during save and uses the acknowledged version next', async ({
  context,
  page,
}) => {
  const { api, plan, title, body, save } = await libraryFixture(context, page);
  const release = Promise.withResolvers<void>();
  const versions: string[] = [];
  await page.route('**/v1/documents/' + plan, async (route) => {
    if (route.request().method() !== 'PATCH') return route.fallback();
    versions.push(route.request().headers()['if-match']!);
    await release.promise;
    await route.fallback();
  });
  await body.fill('First revision');
  try {
    await save.click();
    await expect.poll(() => versions.length).toBe(1);
    await body.fill('Newer text');
    await title.fill('Newer title');
  } finally { release.resolve(); }
  await expect(page.getByText('Document · version 2', { exact: true })).toBeVisible();
  await expect(body).toHaveValue('Newer text');
  await expect(title).toHaveValue('Newer title');
  await expect(page.getByText('Unsaved changes', { exact: true })).toBeVisible();
  await save.click();
  await expect(page.getByText('Document · version 3', { exact: true })).toBeVisible();
  expect(versions).toEqual(['"1"', '"2"']);
  expect(api.documents[0]).toMatchObject({ title: 'Newer title', content: 'Newer text' });
  await expect(page.getByText('Unsaved changes', { exact: true })).toHaveCount(0);
});

test('H08 late save cannot switch Notes to Plan and each draft survives section changes', async ({
  context,
  page,
}) => {
  const { plan, notes, body, save } = await libraryFixture(context, page);
  const release = Promise.withResolvers<void>();
  const started = Promise.withResolvers<void>();
  await page.route('**/v1/documents/' + plan, async (route) => {
    if (route.request().method() !== 'PATCH') return route.fallback();
    started.resolve();
    await release.promise;
    await route.fallback();
  });
  const select = (name: string) => page.getByRole('button', { name, exact: true }).click();
  try {
    await body.fill('Submitted plan');
    await save.click();
    await started.promise;
    await body.fill('Later plan');
    await select('Notes');
    await expect(body).toHaveValue('Original notes');
    await body.fill('Later notes');
  } finally { release.resolve(); }
  await expect(page.getByText('v2', { exact: true })).toBeVisible();
  await expect(body).toHaveValue('Later notes');
  await expect(page).toHaveURL(new RegExp('document=' + notes));
  await select('Plan');
  await expect(body).toHaveValue('Later plan');
  await expect(page.getByText('Document · version 2', { exact: true })).toBeVisible();
  await switchWorkspace(page, 'Scheduled');
  await expect(page).toHaveURL(/workspace\?tab=schedules$/);
  await expect(page.getByTestId('schedules-empty')).toBeVisible();
  await switchWorkspace(page, 'Library');
  await select('Notes');
  await expect(body).toHaveValue('Later notes');
});

test('H08 version conflict keeps the local text until explicit reload', async ({ context, page }) => {
  const { api, plan, body, save } = await libraryFixture(context, page);
  await page.route('**/v1/documents/' + plan, (route) => {
    if (route.request().method() !== 'PATCH') return route.fallback();
    Object.assign(api.documents[0]!, { content: 'Remote update', version: 2 });
    return route.fulfill({ status: 409, json: { error: { code: 'VERSION_CONFLICT', message: 'Conflict' } } });
  });
  await body.fill('My local update');
  await save.click();
  await expect(page.getByText('Conflict', { exact: true })).toBeVisible();
  await expect(save).toBeDisabled();
  await expect(body).toHaveValue('My local update');
  await page.getByRole('button', { name: 'Reload draft' }).click();
  await expect(body).toHaveValue('Remote update');
  await expect(save).toBeEnabled();
});

test('L02 Workspace reflects the active section in the URL and Back returns to chat', async ({
  context,
  page,
}) => {
  await seed(context);
  await fixture(page);
  await page.goto('/');
  await expect(page.getByLabel('Message', { exact: true })).toBeVisible();
  await switchWorkspace(page, 'Projects');
  await expect(page).toHaveURL(/workspace\?tab=projects$/);
  await expect(page.getByTestId('projects-empty')).toBeVisible();
  for (const [label, tab] of [
    ['Library', 'documents'], ['Scheduled', 'schedules'], ['Notifications', 'notifications'],
  ] as const) {
    await switchWorkspace(page, label);
    await expect(page).toHaveURL(new RegExp('workspace\\?tab=' + tab + '$'));
    await expect(page.getByTestId(tab + '-empty')).toBeVisible();
    await page.reload();
    await expect(page.getByTestId(tab + '-empty')).toBeVisible();
  }
  await page.goBack();
  await expect(page.getByLabel('Message', { exact: true })).toBeVisible();
});

test('H05 a delayed search context cannot repopulate the home page', async ({ context, page }) => {
  await seed(context);
  const f = await fixture(page);
  f.setCompletedWidget(undefined);
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const finished = Promise.withResolvers<void>();
  await page.route('**/v1/messages/*/context', async (route) => {
    started.resolve();
    await release.promise;
    try {
      await route.fulfill({ json: { data: [{
        id: userId, conversation_id: chatId, run_id: null, seq: '0',
        role: 'user', content: 'Late search result', status: 'complete', file_ids: [], created_at: time,
      }] } });
    } finally { finished.resolve(); }
  });
  await page.goto('/chat/' + chatId + '?message=' + userId);
  await started.promise;
  const greeting = page.getByText(/What are we doing today/);
  try {
    await page.evaluate(() => {
      history.pushState(null, '', '/');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await expect(greeting).toBeVisible();
  } finally { release.resolve(); }
  await finished.promise;
  await page.getByLabel('Message', { exact: true }).fill('Independent draft');
  await expect(greeting).toBeVisible();
  await expect(page.getByText('Late search result')).toHaveCount(0);
});

test('H04 switches the whole turn and reconciles a completed remote turn without an orphan reply', async ({
  context, page,
}) => {
  await seed(context);
  const base = await fixture(page);
  base.setCompletedWidget(undefined);
  const turn = (seq: number, content: string, answer: string) => {
    const run = {
      id: randomUUID(), conversation_id: chatId, user_message_id: randomUUID(),
      assistant_message_id: randomUUID(), status: 'completed', last_event_seq: '3',
      model_id: 'synthetic/model', attempt: 1, version: 1, created_at: time, finished_at: time,
      usage: { input_tokens: null, output_tokens: null, cost_usd: null, cost_status: 'unknown' },
    };
    const common = {
      conversation_id: chatId, run_id: run.id, status: 'complete', file_ids: [], created_at: time,
    };
    const user = { ...common, id: run.user_message_id, seq: String(seq), role: 'user', content };
    const reply = {
      ...common, id: run.assistant_message_id, user_message_id: user.id,
      seq: String(seq + 1), role: 'assistant', content: answer,
    };
    return { run, user, reply };
  };
  const a = turn(1, 'Two plus two?', 'Four');
  const b = turn(3, 'Three plus three?', 'Six');
  const remote = turn(5, 'Remote question', 'Remote answer');
  let active = a;
  let edited = false;
  let extra = false;
  let holdHistory = false;
  const history = Promise.withResolvers<void>();
  const snapshot = Promise.withResolvers<void>();
  await page.route('http://localhost:3001/**', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fallback();
    const path = new URL(req.url()).pathname;
    const respond = (data: unknown) => route.fulfill({ json: { data } });
    if (path === `/v1/messages/${a.user.id}/edit`) {
      expect(req.postDataJSON().text).toBe(b.user.content);
      active = b;
      edited = true;
      return respond({ run: b.run });
    }
    if (path === `/v1/messages/${b.user.id}/select-variant`) {
      expect(req.postDataJSON().message_id).toBe(a.user.id);
      active = a;
      return respond({ active_leaf_branch_id: randomUUID() });
    }
    if (path === `/v1/conversations/${chatId}/messages`) {
      if (holdHistory) await history.promise;
      const branch = edited
        ? { count: 2, index: active === a ? 1 : 2, message_ids: [a.user.id, b.user.id] }
        : undefined;
      return respond([{ ...active.user, branch }, active.reply, ...(extra ? [remote.user, remote.reply] : [])]);
    }
    if (path === `/v1/conversations/${chatId}/runs`)
      return respond(extra ? [remote.run, active.run] : [active.run]);
    const current = [a, b, remote].find((item) => path === `/v1/runs/${item.run.id}`);
    if (!current) return route.fallback();
    await respond({ run: current.run, assistant_message: current.reply, tool_calls: [], approvals: [], sources: [] });
    if (holdHistory) snapshot.resolve();
  });
  const questions = page.getByTestId('user-message-bubble');
  const replies = page.getByTestId('assistant-message-body');
  const retry = page.getByRole('button', { name: 'Retry last response' });
  await page.goto('/chat/' + chatId);
  await expect(replies).toHaveText('Four');
  await page.getByRole('button', { name: 'Edit message', exact: true }).click();
  await page.getByLabel('Edited message', { exact: true }).fill(b.user.content);
  await page.getByRole('button', { name: 'Save & regenerate', exact: true }).click();
  await expect(questions).toHaveText(b.user.content);
  await expect(replies).toHaveText('Six');
  await expect(retry).toBeVisible();
  await page.getByRole('button', { name: 'Previous version' }).click();
  await expect(questions).toHaveText(a.user.content);
  await expect(replies).toHaveText('Four');
  await expect(retry).toBeVisible();
  holdHistory = true;
  try {
    await page.reload();
    await snapshot.promise;
    await expect(replies).toHaveCount(0);
    await expect(retry).toHaveCount(0);
  } finally {
    holdHistory = false;
    history.resolve();
  }
  await expect(replies).toHaveText('Four');
  await expect(retry).toBeVisible();
  extra = true;
  await expect(questions).toHaveText([a.user.content, remote.user.content], { timeout: 15_000 });
  await expect(replies).toHaveText(['Four', 'Remote answer']);
  await expect(retry).toHaveCount(1);
});

test('H09 meeting slots never use a partially edited timezone or a superseded request', async ({ context, page }) => {
  await seed(context);
  const f = await fixture(page);
  f.setCompletedWidget(undefined);
  await workspaceFixture(page);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const pending = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  let count = 0;
  await page.route('**/v1/meetings/slots', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    if (++count === 2) {
      pending.resolve();
      await finish.promise;
    }
    await route.fallback();
  });
  await page.goto('/chat/' + chatId);
  await page.getByRole('button', { name: 'Conversation menu', exact: true }).click();
  await page.getByRole('button', { name: 'Work tools', exact: true }).click();
  await page.getByRole('button', { name: 'Meeting times', exact: true }).click();
  await page.getByLabel('Meeting search start', { exact: true }).fill('2026-11-12T09:00:00Z');
  await page.getByLabel('Meeting search end', { exact: true }).fill('2026-11-12T18:00:00Z');
  const zone = page.getByLabel('Meeting timezone', { exact: true });
  const find = page.getByRole('button', { name: 'Find meeting times', exact: true });
  const slot = page.getByRole('button', { name: /2026/ });
  await zone.fill('UTC');
  await find.click();
  await expect(slot).toBeVisible();
  for (const invalid of ['', 'UT', 'Europe/']) {
    await zone.fill(invalid);
    await expect(slot).toHaveCount(0);
    await expect(page.getByText('Enter a valid time zone', { exact: false })).toBeVisible();
    await expect(find).toBeDisabled();
  }
  await zone.fill('America/New_York');
  await find.click();
  await pending.promise;
  await zone.fill('Europe/Warsaw');
  await page.getByLabel('Meeting duration minutes', { exact: true }).fill('15');
  finish.resolve();
  await expect(slot).toHaveCount(0);
  await find.click();
  await expect(slot).toHaveText(/1:00 PM|13:00/);
  await slot.click();
  await expect(page.getByLabel('Message', { exact: true })).toHaveValue(/timezone Europe\/Warsaw/);
  expect(errors).toEqual([]);
  expect(count).toBe(3);
  expect(f.submissions).toHaveLength(0);
});

test('H10 a long question keeps all answers reachable in portrait and landscape', async ({ context, page }) => {
  await seed(context);
  await page.setViewportSize({ width: 320, height: 568 });
  const f = await fixture(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Choose model' }).click();
  await page.getByRole('button', { name: /Synthetic Model Tools supported/ }).click();
  await page.getByLabel('Message', { exact: true }).fill('Write a report');
  await page.getByRole('button', { name: 'Send ↑', exact: true }).click();
  await expect(page.getByText(/Synthetic answer with/)).toBeVisible();
  f.askQuestion({
    id: 'long', run_id: runId, tool_call_id: 'tool-synthetic',
    questions: [{
      id: 'format', text: 'Which format should the report use? '.repeat(8), allow_custom: true,
      options: [1, 2, 3, 4].map((n) => ({
        label: n + ' Weekly overview and detailed explanation for the whole department team',
        description: 'Give me a table of sales, changes and details. '.repeat(3),
      })),
    }],
    status: 'pending', expires_at: new Date(Date.now() + 3600_000).toISOString(),
  });
  await page.reload();
  const dock = page.getByTestId('agent-question-dock');
  const pick = page.getByTestId('agent-question-option');
  const answer = dock.getByRole('button', { name: 'Answer', exact: true });
  await expect(dock).toBeInViewport({ ratio: 0.99 });
  await pick.first().click();
  await expect(pick.first()).toHaveAttribute('aria-checked', 'true');
  await page.setViewportSize({ width: 568, height: 320 });
  await expect(dock).toBeInViewport({ ratio: 0.99 });
  await pick.last().focus();
  await expect(pick.last()).toBeInViewport();
  await page.keyboard.press('Space');
  await expect(pick.last()).toHaveAttribute('aria-checked', 'true');
  await expect(answer).toBeInViewport({ ratio: 0.99 });
  await answer.click();
  await expect.poll(() => f.answers).toEqual([{ answers: [{ question_id: 'format', option_index: 3 }] }]);
});

test('M05 draft resize preserves chat space, text, selection, scroll and pending save', async ({
  context,
  page,
}) => {
  await seed(context);
  const api = await fixture(page);
  const resize = (width: number) => page.setViewportSize({ width, height: 900 });
  const release = Promise.withResolvers<void>();
  await page.route('**/v1/document-drafts/resize', async (route) => {
    if (route.request().method() === 'PATCH') await release.promise;
    await route.fallback();
  });
  await resize(1440);
  await page.goto('/');
  api.addDraft({
    id: 'resize', title: 'Field notes', format: 'docx',
    blocks: Array.from({ length: 42 }, (_, index) => ({ type: 'paragraph', text: 'Entry ' + index })),
  });
  const composer = page.getByLabel('Message', { exact: true });
  await composer.fill('Draft notes');
  await page.getByRole('button', { name: 'Send ↑', exact: true }).click();
  const panel = page.getByTestId('draft-panel');
  const handle = page.getByTestId('draft-panel-resize');
  const scroll = page.getByTestId('draft-scroll');
  const title = page.getByLabel('Draft title');
  const body = page.getByRole('textbox', { name: 'Document body' });
  const selection = () => page.evaluate(() => window.getSelection()?.toString());
  const panelWidth = () => panel.evaluate((element) => element.getBoundingClientRect().width);
  await expect(title).toHaveValue('Field notes');
  await expect.poll(panelWidth).toBe(720);
  const bounds = (await handle.boundingBox())!;
  const y = bounds.y + bounds.height / 2;
  await page.mouse.move(bounds.x + bounds.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(bounds.x - 280, y, { steps: 10 });
  await page.mouse.up();
  await expect.poll(panelWidth).toBe(800);
  try {
    await title.fill('Edited while resizing');
    await body.focus();
    await page.keyboard.insertText('New body text. ');
    await expect(body).toContainText('New body text.');
    await body.evaluate(async (node) => {
      (node as HTMLElement).focus();
      const text = node.querySelectorAll('p')[10]!.firstChild!;
      window.getSelection()!.setBaseAndExtent(text, 0, text, 5);
      node.closest('[data-testid="draft-scroll"]')!.scrollTop = 320;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    await expect.poll(selection).toBe('Entry');
    for (const width of [1024, 1023, 1024, 820, 1440]) {
      await resize(width);
      await expect(handle).toHaveCount(width === 1440 ? 1 : 0);
      await expect(page.getByTestId('sheet-grip')).toHaveCount(width < 1024 ? 1 : 0);
      await expect(title).toHaveValue('Edited while resizing');
      await expect(body).toContainText('New body text.');
      await expect.poll(selection).toBe('Entry');
      await expect.poll(() => scroll.evaluate((node) => node.scrollTop)).toBe(320);
      await expect.poll(() => composer.evaluate((node) => node.clientWidth)).toBeGreaterThan(150);
      await expect.poll(() => panel.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
    }
    await expect.poll(panelWidth).toBe(800);
    await resize(1280);
    await expect.poll(panelWidth).toBe(640);
    await resize(1440);
    await expect.poll(panelWidth).toBe(800);
    await expect(panel.getByLabel('Undo', { exact: true })).toBeEnabled();
  } finally { release.resolve(); }
  await expect(panel.getByText('Saved', { exact: true })).toBeVisible();
  expect(api.draftPatches).toHaveLength(1);
  expect(api.draftPatches[0]).toMatchObject({ title: 'Edited while resizing' });
});

test('M04 distinguishes partial conversation failures from an empty or missing chat', async ({
  context, page,
}) => {
  await seed(context);
  const base = await fixture(page);
  base.setCompletedWidget(undefined);
  let failed: 'details' | 'messages' | 'missing' | null = 'details';
  await page.route(`http://localhost:3001/v1/conversations/${chatId}**`, async (route) => {
    const req = route.request();
    if (req.method() !== 'GET') return route.fallback();
    const path = new URL(req.url()).pathname;
    const metadata = path === `/v1/conversations/${chatId}`;
    if (metadata && failed === 'missing')
      return route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND', message: 'Conversation not found' } } });
    if ((metadata && failed === 'details') || (path.endsWith('/messages') && failed === 'messages'))
      return route.fulfill({ status: 503, json: { error: { code: 'UNAVAILABLE', message: 'Please retry' } } });
    return route.fallback();
  });
  const reply = page.getByTestId('assistant-message-body');
  const missing = page.getByTestId('conversation-missing');
  const retry = page.getByRole('button', { name: 'Try again', exact: true });
  await page.goto('/chat/' + chatId);
  await expect(page.getByText('Could not load conversation details.')).toBeVisible();
  await expect(missing).toHaveCount(0);
  await expect(reply).toContainText('Synthetic widget');
  const original = await reply.elementHandle();
  failed = null;
  await retry.click();
  await expect(page.getByRole('button', { name: 'Choose model', exact: true })).toBeEnabled();
  expect(await reply.evaluate((row, before) => row === before, original)).toBe(true);
  failed = 'messages';
  await page.reload();
  await expect(page.getByText('Could not load messages.')).toBeVisible();
  await expect(page.getByText(/What are we doing today/)).toHaveCount(0);
  await expect(missing).toHaveCount(0);
  failed = null;
  await retry.click();
  await expect(reply).toContainText('Synthetic widget');
  failed = 'missing';
  await page.reload();
  await expect(missing).toBeVisible();
  await expect(reply).toHaveCount(0);
  await expect(retry).toHaveCount(0);
});

test('M04 offers key and Google setup only after confirming the disconnected state', async ({
  context, page,
}) => {
  await seed(context);
  await fixture(page);
  const keyGate = Promise.withResolvers<void>();
  const googleGate = Promise.withResolvers<void>();
  let keyReady = false;
  let googleReady = false;
  await page.route('http://localhost:3001/**', async (route) => {
    const req = route.request();
    if (req.method() !== 'GET') return route.fallback();
    const path = new URL(req.url()).pathname;
    if (path === '/v1/credentials/openrouter') {
      await keyGate.promise;
      if (keyReady) return route.fulfill({ json: { data: {
        configured: false, source: null, has_personal_key: false, version: 0,
        last_four: null, status: 'missing', validated_at: null,
      } } });
    } else if (path === '/v1/integrations/google') {
      await googleGate.promise;
      if (googleReady) return route.fulfill({ json: { data: {
        status: 'disconnected', account_email: null, capabilities: { gmail: false, calendar: false }, version: 0,
      } } });
    } else return route.fallback();
    return route.fulfill({ status: 503, json: { error: { code: 'UNAVAILABLE', message: 'Please retry' } } });
  });
  const setup = page.getByRole('button', { name: 'Add your OpenRouter key to send a message' });
  const retry = page.getByRole('button', { name: 'Try again', exact: true });
  await page.goto('/');
  try {
    await expect(page.getByLabel('Message', { exact: true })).toBeVisible();
    await expect(setup).toHaveCount(0);
  } finally { keyGate.resolve(); }
  await expect(page.getByText('Could not check the OpenRouter key.')).toBeVisible();
  await expect(setup).toHaveCount(0);
  keyReady = true;
  await retry.click();
  await expect(setup).toBeVisible();
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Connections', exact: true }).click();
  const connect = page.getByRole('button', { name: 'Connect', exact: true });
  const disconnected = page.getByText('Not connected', { exact: true });
  try {
    await expect(page.getByText('Checking Google connections…')).toBeVisible();
    await expect(connect).toHaveCount(0);
    await expect(disconnected).toHaveCount(0);
  } finally { googleGate.resolve(); }
  await expect(page.getByText('Could not check Google connections.')).toBeVisible();
  await expect(connect).toHaveCount(0);
  await expect(disconnected).toHaveCount(0);
  googleReady = true;
  await retry.click();
  await expect(connect).toHaveCount(2);
  await expect(disconnected).toHaveCount(2);
});

test('M04 a null key status preserves the draft and allows recovery without a blind write', async ({
  context, page,
}) => {
  await seed(context);
  await fixture(page);
  let valid = false;
  await page.route('http://localhost:3001/v1/credentials/openrouter', (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({ json: { data: valid ? {
          configured: false, source: null, has_personal_key: false, version: 2,
          last_four: null, status: 'missing', validated_at: null,
        } : null } })
      : route.fallback(),
  );
  const failure = page.getByText('Could not check the OpenRouter key.', { exact: true });
  const retry = page.getByRole('button', { name: 'Try again', exact: true });
  const setup = page.getByRole('button', { name: 'Add your OpenRouter key to send a message' });
  await page.goto('/');
  const field = page.getByLabel('Message', { exact: true });
  await field.fill('Keep this draft');
  await expect(failure).toBeVisible();
  await expect(setup).toHaveCount(0);
  valid = true;
  await retry.click();
  await expect(setup).toBeVisible();
  await expect(field).toHaveValue('Keep this draft');

  valid = false;
  await page.goto('/onboarding/key');
  await expect(failure).toBeVisible();
  const key = page.getByLabel('OpenRouter API key', { exact: true });
  const save = page.getByRole('button', { name: 'Save and continue' });
  await key.fill('synthetic');
  await expect(save).toBeDisabled();
  valid = true;
  await retry.click();
  await expect(save).toBeEnabled();
  await expect(key).toHaveValue('synthetic');
});

test('M06 history traps Tab and restores each nested opener without activating the chat', async ({ context, page }) => {
  await page.setViewportSize({ width: 820, height: 900 });
  await seed(context);
  const f = await fixture(page);
  await page.goto('/');
  const input = page.getByLabel('Message', { exact: true });
  await input.fill('Stay in the composer');
  const opener = page.getByRole('button', { name: 'Open conversation history' });
  await opener.focus();
  await page.keyboard.press('Enter');
  const panel = page.getByTestId('drawer-panel');
  const account = panel.getByRole('button', { name: 'Synthetic Test User', exact: true });
  const first = panel.getByRole('button').first();
  await expect(first).toBeFocused();
  await expect(page.getByTestId('history-trigger').evaluate((node) => !!node.closest('[inert]'))).resolves.toBe(true);
  await page.keyboard.press('Shift+Tab');
  await expect(account).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(first).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Enter');
  const sheet = page.getByTestId('popover-menu');
  const settings = sheet.getByRole('button', { name: 'Settings', exact: true });
  await expect(settings).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(sheet.getByRole('button', { name: 'Sign out', exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(settings).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(panel).toBeVisible();
  await expect(account).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(opener).toBeFocused();
  await expect(input).toHaveValue('Stay in the composer');
  expect(f.submissions).toHaveLength(0);
});

test('M06 desktop account disclosure supports arrows, Escape, moving away and dialog focus return', async ({ context, page }) => {
  await page.setViewportSize({ width: 1320, height: 900 });
  await seed(context);
  await fixture(page);
  await page.goto('/');
  const account = page.getByRole('button', { name: 'Synthetic Test User', exact: true });
  const menu = page.getByTestId('popover-menu');
  const settings = menu.getByRole('button', { name: 'Settings', exact: true });
  const signOut = menu.getByRole('button', { name: 'Sign out', exact: true });
  await account.focus();
  await page.keyboard.press('Enter');
  await expect(settings).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(menu.getByRole('button', { name: 'Connections', exact: true })).toBeFocused();
  await page.keyboard.press('End');
  await expect(signOut).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(settings).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(account).toBeFocused();
  await expect(menu).toHaveCount(0);
  await page.keyboard.press('ArrowUp');
  await expect(signOut).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(menu).toHaveCount(0);
  await expect(account).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(settings).toBeFocused();
  const input = page.getByLabel('Message', { exact: true });
  await input.focus();
  await expect(menu).toHaveCount(0);
  await expect(input).toBeFocused();
  await account.click();
  await settings.click();
  await expect(page.getByTestId('settings-modal')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('settings-modal')).toHaveCount(0);
  await expect(account).toBeFocused();
});

async function chatWithFiles(context: BrowserContext, page: Page, names: string[]) {
  await seed(context);
  const api = await fixture(page);
  api.setCompletedWidget(undefined);
  const files = names.map((filename) => ({
    id: randomUUID(), conversation_id: chatId, filename, byte_size: 128,
    detected_mime: filename.endsWith('.pdf') ? 'application/pdf' : 'image/png',
    status: 'ready', version: 1, created_at: time,
  }));
  const messages = files.map((file, index) => ({
    id: randomUUID(), conversation_id: chatId, run_id: null, seq: String(index + 1),
    role: 'assistant', content: '', status: 'complete', file_ids: [file.id], created_at: time,
  }));
  await page.route('**/v1/conversations/' + chatId + '/files', (route) =>
    route.fulfill({ json: { data: files } }));
  await page.route('**/v1/conversations/' + chatId + '/messages**', (route) =>
    route.fulfill({ json: { data: messages, next_cursor: null } }));
  return files;
}

test('M02 documents request a private URL only on click and report missing files', async ({ context, page }) => {
  const files = await chatWithFiles(context, page, Array.from({ length: 14 }, (_, n) => n + '.pdf'));
  const requests: string[] = [];
  await page.route('**/v1/files/*/download', (route) => {
    requests.push(new URL(route.request().url()).pathname);
    return route.fulfill({ status: 404, json: {
      error: { code: 'ATTACHMENT_UNAVAILABLE', message: 'Attachment temporarily unavailable' },
    } });
  });
  await page.goto('/chat/' + chatId);
  const cards = page.getByRole('button', { name: /^Download \d+\.pdf$/ });
  await expect(cards).toHaveCount(14);
  expect(requests).toEqual([]);
  await cards.last().click();
  await expect(page.getByTestId('attachment-unavailable')).toContainText('Attachment temporarily unavailable');
  expect(requests).toEqual(['/v1/files/' + files[13]!.id + '/download']);
});

test('M02 photo retry recovers from 503 and decode error, then ignores late viewer after navigation', async ({
  context,
  page,
}) => {
  await chatWithFiles(context, page, ['coast.png']);
  let mode: 'unavailable' | 'decode' | 'ready' | 'open' = 'unavailable';
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const finished = Promise.withResolvers<void>();
  await page.route('**/v1/files/*/download', async (route) => {
    if (mode === 'unavailable') return route.fulfill({ status: 503, json: {} });
    if (mode === 'open') {
      started.resolve();
      await release.promise;
    }
    await route.fulfill({ json: { data: {
      url: 'http://localhost:3001/synthetic/' + mode + '.png',
      expires_at: new Date(Date.now() + 300_000).toISOString(),
    } } });
    if (mode === 'open') finished.resolve();
  });
  let decodes = 0;
  await page.route('**/synthetic/*.png', (route) => {
    const broken = route.request().url().endsWith('/decode.png');
    if (broken) decodes++;
    return route.fulfill({
      contentType: 'image/png',
      body: broken ? 'not an image' : Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j0O0AAAAASUVORK5CYII=',
        'base64',
      ),
    });
  });
  await page.goto('/chat/' + chatId);
  const retry = page.getByRole('button', { name: 'Retry image' });
  await expect(retry).toBeVisible();
  await expect(page.getByTestId('attachment-photo-skeleton')).toHaveCount(0);
  mode = 'decode';
  await retry.click();
  await expect.poll(() => decodes).toBeGreaterThan(0);
  await expect(retry).toBeEnabled();
  mode = 'ready';
  await retry.click();
  await expect(page.getByRole('img', { name: 'coast.png' })).toBeVisible();
  await expect(page.getByTestId('attachment-photo-skeleton')).toHaveCount(0);
  mode = 'open';
  try {
    await page.getByRole('button', { name: 'Open attachment coast.png' }).click();
    await started.promise;
    if (test.info().project.name === 'mobile-web')
      await page.getByRole('button', { name: 'Open conversation history' }).click();
    await page.getByRole('button', { name: 'New conversation', exact: true }).click();
    await expect(page.getByText(/What are we doing today/)).toBeVisible();
  } finally { release.resolve(); }
  await finished.promise;
  await page.getByLabel('Message', { exact: true }).fill('New conversation');
  await expect(page.getByTestId('photo-viewer')).toHaveCount(0);
});

test('H11 M01 one snapshot per opening and a stable reading anchor on prepend', async ({ context, page }) => {
  await seed(context);
  const f = await fixture(page);
  f.setCompletedWidget(undefined);
  const rows = Array.from({ length: 100 }, (_, i) => ({
    id: randomUUID(), conversation_id: chatId, run_id: i >= 98 ? runId : null, seq: String(i + 1),
    role: i % 2 ? 'assistant' : 'user', status: 'complete', file_ids: [], created_at: time,
    content: 'Entry ' + (i + 1) + '\n\n' + 'Long synthetic paragraph. '.repeat(15),
  }));
  const run = {
    id: runId, conversation_id: chatId, user_message_id: rows[98]!.id,
    assistant_message_id: rows[99]!.id, status: 'completed', last_event_seq: '3',
    model_id: 'synthetic/model', attempt: 1, version: 1, created_at: time, finished_at: time,
    usage: { input_tokens: null, output_tokens: null, cost_usd: null, cost_status: 'unknown' },
  };
  const history = Promise.withResolvers<void>();
  const earlier = Promise.withResolvers<void>();
  let snapshots = 0, seen = 0, loads = 0;
  const hidden: string[] = [];
  await page.route('http://localhost:3001/**', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fallback();
    const url = new URL(req.url());
    if (url.pathname === '/v1/runs/' + runId) {
      snapshots++;
      return route.fulfill({ json: { data: {
        run, assistant_message: rows[99], tool_calls: [], approvals: [], sources: [],
      } } });
    }
    if (url.pathname.endsWith('/runs')) {
      expect(url.searchParams.get('limit')).toBe('1');
      return route.fulfill({ json: { data: [run] } });
    }
    if (url.pathname.endsWith('/messages')) {
      if (url.searchParams.has('before_seq')) {
        loads++;
        await earlier.promise;
        return route.fulfill({ json: { data: rows.slice(0, 50), next_cursor: null } });
      }
      await history.promise;
      return route.fulfill({ json: { data: rows.slice(50), next_cursor: '51' } });
    }
    if (url.pathname.endsWith('/seen')) {
      seen++;
      expect(req.postDataJSON()).toEqual({ run_id: runId });
    }
    if (['/v1/projects', '/v1/documents'].includes(url.pathname)) hidden.push(req.url());
    await route.fallback();
  });
  const messages = page.getByTestId('chat-message');
  await page.goto('/chat/' + chatId);
  try {
    await expect.poll(() => snapshots).toBe(1);
    await expect(messages).toHaveCount(0);
    expect(seen).toBe(0);
  } finally { history.resolve(); }
  await expect(messages).toHaveCount(50);
  const thread = page.getByTestId('chat-thread-scroll');
  await expect.poll(() => thread.evaluate((node) =>
    Math.abs(node.scrollHeight - node.clientHeight - node.scrollTop),
  )).toBeLessThanOrEqual(2);
  await thread.evaluate((node) => { node.scrollTop = 0; });
  await expect(page.getByTestId('jump-latest')).toBeVisible();
  const anchor = messages.filter({ hasText: 'Entry 51' });
  const y = (await anchor.boundingBox())!.y;
  const load = page.getByRole('button', { name: 'Load earlier messages' });
  try {
    await load.evaluate((button: HTMLElement) => { button.click(); button.click(); });
    await expect(load).toBeDisabled();
  } finally { earlier.resolve(); }
  await expect(messages).toHaveCount(100);
  expect(Math.abs((await anchor.boundingBox())!.y - y)).toBeLessThanOrEqual(2);
  expect({ snapshots, seen, loads, hidden }).toEqual({ snapshots: 1, seen: 1, loads: 1, hidden: [] });
});

test('M13 Admin debounces user lookup, pages explicitly and acts on the selected ID', async ({
  context,
  page,
}) => {
  await seed(context);
  await fixture(page);
  const key = randomUUID();
  await page.route('**/v1/profile', (route) => route.fulfill({ json: { data: {
    id: owner, display_name: 'Synthetic admin', is_admin: true, locale: 'en', theme: 'system', version: 1,
  } } }));
  await page.route('**/v1/admin/openrouter-keys', (route) => route.fulfill({ json: { data: [{
    id: key, label: 'Synthetic key', last_four: 'test', assigned_users_count: 0,
    validated_at: time, created_at: time, version: 1,
  }] } }));
  const items = Array.from({ length: 200 }, (_, index) => ({
    id: randomUUID(), display_name: 'Member ' + index, email: 'member' + index + '@example.test',
    created_at: time, conversations_count: 0, total_cost_usd: '0.00', has_personal_key: false,
    managed_key: null, key_priority: 'personal', key_source: 'missing',
  }));
  const requests: string[] = [];
  const writes: { method: string; path: string; key?: string }[] = [];
  const late = Promise.withResolvers<void>();
  await page.route('**/v1/admin/users**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (req.method() === 'OPTIONS') return route.fallback();
    if (req.method() !== 'GET') {
      writes.push({ method: req.method(), path: url.pathname, key: req.postDataJSON()?.managed_key_id });
      return route.fulfill({ json: { data: {} } });
    }
    const search = url.searchParams.get('query') ?? '';
    const start = Number(url.searchParams.get('cursor') ?? 0);
    requests.push(search + '/' + start);
    if (search === 'old') await late.promise;
    return route.fulfill({ json: {
      data: search === 'old' ? [] : items.slice(start, start + 50),
      next_cursor: start + 50 < items.length ? String(start + 50) : null,
    } });
  });
  await page.goto('/admin');
  const search = page.getByLabel('Search by name or email');
  const rows = page.getByTestId('admin-user');
  await expect(rows).toHaveCount(50);
  expect(requests).toEqual(['/0']);
  if (test.info().project.name === 'mobile-web') {
    const width = page.viewportSize()!.width;
    expect((await rows.first().boundingBox())!.width).toBeGreaterThanOrEqual(width - 50);
    expect((await search.boundingBox())!.width).toBeGreaterThanOrEqual(width - 50);
  }
  await rows.first().getByRole('button', { name: 'Delete', exact: true }).click();
  try {
    await search.fill('old');
    await expect.poll(() => requests).toEqual(['/0', 'old/0']);
    await search.fill('');
    await search.pressSequentially('example', { delay: 85 });
    await expect(rows).toHaveCount(50);
    await expect(page.getByRole('button', { name: 'Confirm delete' })).toHaveCount(0);
    expect(requests).toEqual(['/0', 'old/0', 'example/0']);
  } finally { late.resolve(); }
  await page.getByRole('button', { name: 'Show more' }).click();
  await expect(rows).toHaveCount(100);
  expect(requests.at(-1)).toBe('example/50');
  const last = rows.last();
  await last.getByRole('button', { name: 'Assign' }).click();
  const dialog = page.getByTestId('assign-key-dialog');
  await expect(dialog).toContainText('Member 99');
  await dialog.getByRole('button', { name: 'Synthetic key' }).click();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await last.getByRole('button', { name: 'Delete', exact: true }).click();
  await last.getByRole('button', { name: 'Confirm delete' }).click();
  const path = '/v1/admin/users/' + items[99]!.id;
  await expect.poll(() => writes).toEqual([
    { method: 'PATCH', path: path + '/openrouter-key', key },
    { method: 'DELETE', path },
  ]);
});

test('M13 model search still finds an entry on a later catalog page', async ({ context, page }) => {
  await seed(context);
  await fixture(page);
  const cursors: (string | null)[] = [];
  await page.route('**/v1/models**', (route) => {
    const cursor = new URL(route.request().url()).searchParams.get('cursor');
    cursors.push(cursor);
    const row = { supports_tools: true, supports_images: true, context_length: 32000 };
    return route.fulfill({ json: {
      data: cursor ? [{ ...row, id: 'later/model', name: 'Later catalog entry' }]
        : Array.from({ length: 100 }, (_, i) => ({ ...row, id: 'first/' + i, name: 'Synthetic ' + i })),
      next_cursor: cursor ? null : 'next',
    } });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Choose model' }).click();
  await page.getByLabel('Search models', { exact: true }).fill('Later catalog');
  await expect(page.getByRole('button', { name: /Later catalog entry/ })).toBeVisible();
  expect(cursors).toEqual([null, 'next']);
});

test('C01 a stalled refresh cannot block logout or overwrite a later login', async ({ context, page }) => {
  const { other, tabs, switchAccount } = await accountTabs(context, page);
  const started = Promise.withResolvers<void>();
  const response = Promise.withResolvers<void>();
  const revoked: string[] = [];
  for (const tab of tabs) {
    await tab.route('**/v1/auth/logout', (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      revoked.push(route.request().postDataJSON().refresh_token);
      return route.fulfill({ json: { data: { ok: true } } });
    });
  }
  await page.route('**/v1/auth/refresh', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    started.resolve();
    await response.promise;
    await route.fulfill({ json: { data: {
      ...session(), access_token: 'late-first', refresh_token: 'late-rotation',
    } } });
  });
  await page.route('**/v1/profile', async (route) => {
    if (route.request().method() !== 'GET' || route.request().headers().authorization === 'Bearer synthetic-second')
      return route.fallback();
    return route.fulfill({ status: 401, json: {} });
  });
  try {
    await page.reload();
    await started.promise;
    await openAccountMenu(other);
    await other.getByRole('button', { name: 'Sign out', exact: true }).click();
    for (const tab of tabs)
      await expect(tab.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
    await switchAccount();
  } finally { response.resolve(); }
  await expect.poll(() => revoked).toContain('late-rotation');
  for (const tab of tabs) {
    await tab.evaluate(() => window.dispatchEvent(new Event('pageshow')));
    await expect(tab.getByText('What are we doing today, Example?', { exact: true })).toBeVisible();
    expect(await tab.evaluate(() => JSON.parse(localStorage.getItem('ai-chat-auth')!).access_token))
      .toBe('synthetic-second');
  }
});

test('M11 status labels remain visible with forced colors and keyboard focus', async ({ context, page }) => {
  await seed(context);
  await fixture(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route('**/v1/notices', (route) => route.request().method() === 'GET'
    ? route.fulfill({ json: { data: [{ id: randomUUID(), read_at: null }] } })
    : route.fallback());
  await page.emulateMedia({ colorScheme: 'dark', forcedColors: 'active' });
  await page.goto('/');
  const tools = page.getByRole('button', { name: 'Choose tools', exact: true });
  const badge = page.getByRole('button', { name: 'Notifications' }).getByText('1', { exact: true });
  await expect(tools.getByText('Tools', { exact: true })).toBeVisible();
  await expect(badge).toBeVisible();
  await tools.focus();
  await expect(tools).toBeFocused();
  for (const label of [badge, tools.getByText('Tools', { exact: true })]) {
    expect(await label.evaluate((node) => {
      const foreground = getComputedStyle(node).color;
      const background = getComputedStyle(node.parentElement!).backgroundColor;
      return matchMedia('(forced-colors: active)').matches && foreground !== background;
    })).toBe(true);
  }
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Web research' })).toBeVisible();
});

for (const language of ['en', 'ru'] as const) {
  test(`M10 reviews Gmail and Calendar in ${language} without translating user data`, async ({
    context, page,
  }) => {
    await seed(context);
    const f = await fixture(page, undefined, language);
    f.setCompletedWidget(undefined);
    const ru = language === 'ru';
    const decisions: unknown[] = [];
    const mail = {
      to: [{ name: 'Today', address: 'demo@example.com' }], cc: [], bcc: [],
      subject: 'Open draft Saved', body_text: 'Review project notes',
    };
    const event = {
      title: 'Calendar defaults', start: '2026-07-14T22:30:00Z', end: '2026-07-14T23:30:00Z',
      attendees: mail.to, timezone: 'Europe/Warsaw', description: 'All attendees',
    };
    const ids = [randomUUID(), randomUUID(), randomUUID()];
    const expiry = new Date(Date.now() + 3600000).toISOString();
    let revision: typeof mail | null = null;
    await page.route('http://localhost:3001/**', async (route) => {
      const req = route.request();
      if (req.method() === 'OPTIONS') return route.fallback();
      const path = new URL(req.url()).pathname;
      const respond = (data: unknown) => route.fulfill({ json: { data } });
      if (path === `/v1/approvals/${ids[0]}/revise`) {
        const body = req.postDataJSON();
        expect(body.args_hash).toBe('original');
        revision = body.arguments;
        return respond({ id: ids[1], args_hash: 'revised' });
      }
      if (path.endsWith('/decision')) {
        decisions.push(req.postDataJSON());
        return respond({ approval: { status: 'approved' } });
      }
      const calendar = decisions.length === 1;
      const done = decisions.length === 2;
      const args = calendar ? event : revision ?? mail;
      const approval = {
        id: ids[calendar ? 2 : revision ? 1 : 0],
        tool_name: calendar ? 'create_calendar_event' : 'send_mail',
        run_id: runId, tool_call_id: ids[0], args_hash: calendar ? 'event' : revision ? 'revised' : 'original',
        status: 'pending', expires_at: expiry, arguments: args,
        structured_preview: {
          ...args, google_account: 'account@example.com',
          ...(calendar ? { calendar: 'primary', notifications: 'All attendees', reminders: 'Calendar defaults' } : {}),
        },
      };
      const run = {
        id: runId, conversation_id: chatId, user_message_id: userId, assistant_message_id: assistantId,
        status: done ? 'failed' : 'waiting_approval', error_code: done ? 'TOOL_OUTCOME_UNKNOWN' : null,
        last_event_seq: String(decisions.length + (revision ? 2 : 1)),
        usage: { input_tokens: null, output_tokens: null, cost_usd: null, cost_status: 'unknown' },
      };
      const common = { conversation_id: chatId, run_id: runId, created_at: time, file_ids: [] };
      const reply = {
        ...common, id: assistantId, role: 'assistant', seq: '2', content: '', status: done ? 'failed' : 'pending',
      };
      if (path === `/v1/conversations/${chatId}/messages`) return respond([
        { ...common, id: userId, seq: '1', role: 'user', content: 'Synthetic review', status: 'complete' }, reply,
      ]);
      if (path === `/v1/conversations/${chatId}/runs`) return respond([run]);
      if (path === `/v1/runs/${runId}`) return respond({
        run, assistant_message: reply, approvals: done ? [] : [approval], tool_calls: [], sources: [],
      });
      if (path === `/v1/runs/${runId}/events`)
        return route.fulfill({ contentType: 'text/event-stream', body: ': keepalive\n\n' });
      return route.fallback();
    });

    await page.goto('/chat/' + chatId);
    const text = (value: string) => page.getByText(value, { exact: true });
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    await expect(text(ru ? 'Проверьте письмо перед отправкой' : 'Review email before sending')).toBeVisible();
    for (const label of ru ? ['Кому', 'Скрытая копия', 'Тема', 'Текст письма'] : ['To', 'Bcc', 'Subject', 'Body text'])
      await expect(text(label)).toBeVisible();
    await expect(text('Today <demo@example.com>')).toBeVisible();
    await expect(text(mail.subject)).toBeVisible();
    await expect(text(mail.body_text)).toBeVisible();
    await button(ru ? 'Редактировать действие' : 'Edit proposal').click();
    await page.getByLabel(ru ? 'Изменить поле «Тема»' : 'Edit subject', { exact: true }).fill('Edited subject');
    await button(ru ? 'Сохранить исправленное действие' : 'Save revised proposal').click();
    await expect(text('Edited subject')).toBeVisible();
    expect(revision).toEqual({ ...mail, subject: 'Edited subject' });
    expect(decisions).toEqual([]);
    const confirm = button(ru ? 'Подтвердить действие' : 'Confirm action');
    await confirm.click();
    await expect(text(ru ? 'Проверьте новое событие календаря' : 'Review new calendar event')).toBeVisible();
    await expect(text(ru ? 'Часовой пояс' : 'Time zone')).toBeVisible();
    await expect(text(ru ? 'Основной календарь' : 'Primary calendar')).toBeVisible();
    await expect(page.getByText(ru ? /15 июля 2026.*00:30:00.*Europe\/Warsaw/ : /July 15, 2026.*12:30:00.*Europe\/Warsaw/)).toBeVisible();
    if (ru) {
      await expect(text('Все участники')).toBeVisible();
      await expect(text(event.description)).toBeVisible();
      await expect(text(event.title)).toBeVisible();
    }
    await confirm.click();
    await expect(page.getByText(ru ? /Результат неизвестен.*проверьте его в сервисе/ : /The outcome is unknown/)).toBeVisible();
    expect(decisions).toEqual([
      { decision: 'approve', args_hash: 'revised' },
      { decision: 'approve', args_hash: 'event' },
    ]);
  });
}

test('L01 icon buttons share full separated targets and keyboard and hover hints', async ({ context, page }) => {
  await seed(context);
  const api = await fixture(page);
  api.setCompletedWidget(undefined);
  const mobile = page.viewportSize()!.width < uiTokens.desktop;
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const hint = page.getByTestId('action-tooltip');
  async function check(name: string) {
    const target = button(name);
    await expect(target).toHaveCSS('width', uiTokens.target + 'px');
    await expect(target).toHaveCSS('height', uiTokens.target + 'px');
    await target.focus();
    await expect(hint).toHaveText(name);
    await expect(hint).toBeInViewport({ ratio: 1 });
    return (await target.boundingBox())!;
  }
  await page.goto('/chat/' + chatId);
  await expect(button('Copy message')).toBeVisible();
  await page.keyboard.press('Tab');
  const copy = await check('Copy message');
  await page.keyboard.press('Tab');
  await expect(hint).toHaveText('Share response');
  const share = (await button('Share response').boundingBox())!;
  expect(copy.x + copy.width).toBeLessThanOrEqual(share.x);
  if (!mobile) {
    await page.mouse.move(0, 0);
    await page.getByLabel('Message', { exact: true }).focus();
    await button('Copy message').hover();
    await expect(hint).toHaveText('Copy message');
    await page.mouse.move(0, 0);
    await expect(hint).toHaveCount(0);
  }
  await page.goto('/workspace?tab=projects');
  await page.keyboard.press('Tab');
  if (mobile) {
    const back = await check('Back to conversations');
    const open = await check('Open conversation history');
    expect(open.x + open.width).toBeLessThanOrEqual(back.x);
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('drawer-panel').getByRole('button').first()).toBeFocused();
    await expect(page.getByTestId('drawer-panel')).toBeInViewport({ ratio: 1 });
  }
  const search = await check('Search conversation history');
  expect((await hint.boundingBox())!.x).toBeGreaterThanOrEqual(search.x - 1);
  const brand = button("it's kawasaki, bitches").getByText("it's kawasaki, bitches", { exact: true });
  await expect(brand.evaluate((node) => node.scrollWidth <= node.clientWidth)).resolves.toBe(true);
  const toggle = await check(mobile ? 'Close conversation history' : 'Collapse conversation sidebar');
  expect(search.x + search.width).toBeLessThanOrEqual(toggle.x);
  await page.keyboard.press('Enter');
  if (mobile) {
    await expect(button('Open conversation history')).toBeFocused();
  } else {
    await expect(page.getByTestId('conversation-sidebar')).toHaveCSS('width', '52px');
    await page.keyboard.press('Tab');
    await check('Search conversation history');
    await check('Expand conversation sidebar');
  }
});

test('L01 Workspace history renames and requires a fresh confirmation after stale delete', async ({ context, page }) => {
  await seed(context);
  await fixture(page);
  const mobile = page.viewportSize()!.width < uiTokens.desktop;
  const record = {
    id: chatId, title: 'Review chat', model_id: 'synthetic/model',
    enabled_tools: [], version: 1, created_at: time, updated_at: time,
  };
  let deleted = false;
  const versions: string[] = [];
  await page.route('**/v1/conversations?**', (route) => {
    const pinned = new URL(route.request().url()).searchParams.has('pinned');
    return route.fulfill({ json: { data: deleted || pinned ? [] : [record], next_cursor: null } });
  });
  await page.route('**/v1/conversations/' + chatId, async (route) => {
    const req = route.request();
    if (req.method() === 'GET') return route.fulfill({ json: { data: record } });
    if (!['PATCH', 'DELETE'].includes(req.method())) return route.fallback();
    versions.push(req.method() + ' ' + req.headers()['if-match']);
    if (req.method() === 'PATCH') {
      record.title = req.postDataJSON().title;
      record.version++;
      return route.fulfill({ json: { data: record } });
    }
    if (record.version === 2) {
      record.title = 'New work';
      record.version++;
      return route.fulfill({ status: 409, json: { error: { code: 'VERSION_CONFLICT', message: 'Conflict' } } });
    }
    deleted = true;
    return route.fulfill({ status: 202, json: { data: { deletion_status: 'scheduled' } } });
  });
  await page.goto('/workspace?tab=projects');
  const history = page.getByTestId(mobile ? 'conversation-drawer' : 'conversation-sidebar');
  const open = page.getByRole('button', { name: 'Open conversation history' });
  if (mobile) await open.click();
  async function choose(title: string, action: 'Rename' | 'Delete') {
    const more = history.getByRole('button', { name: 'Actions for ' + title, exact: true });
    await more.focus();
    await page.keyboard.press('Enter');
    const menu = page.getByTestId('popover-menu');
    await expect(menu.getByRole('menuitem')).toHaveText(['Pin', 'Rename', 'Delete']);
    await menu.getByRole('menuitem', { name: action, exact: true }).click();
    await expect(menu).toHaveCount(0);
  }
  await choose('Review chat', 'Rename');
  const input = page.getByLabel('Conversation title', { exact: true });
  await expect(input).toHaveValue('Review chat');
  await input.fill('Renamed chat');
  await page.getByRole('button', { name: 'Save title' }).click();
  await expect(input).toHaveCount(0);
  await choose('Renamed chat', 'Delete');
  const confirm = page.getByRole('dialog').getByRole('button', { name: 'Delete conversation', exact: true });
  await confirm.click();
  await expect(page.getByText('This conversation changed. Review it before deleting it.')).toBeVisible();
  expect(versions).toEqual(['PATCH "1"', 'DELETE "2"']);
  await expect(confirm).toHaveCount(0);
  if (mobile) await open.click();
  else await expect(history.getByRole('button', { name: 'Actions for New work' })).toBeFocused();
  await choose('New work', 'Delete');
  await expect(page.getByTestId('dialog-panel').getByText('New work', { exact: true })).toBeVisible();
  await confirm.click();
  await expect(history.getByText('Your conversations will appear here.')).toBeVisible();
  await expect(page).toHaveURL(/\/workspace\?tab=projects/);
  expect(versions).toEqual(['PATCH "1"', 'DELETE "2"', 'DELETE "3"']);
});

test('M12 switching motion on a live page settles the drawer and keeps later opens instant', async ({
  page, context,
}) => {
  await page.setViewportSize({ width: 820, height: 900 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await seed(context);
  await fixture(page);
  await page.goto('/');
  const opener = page.getByTestId('history-trigger');
  const drawer = page.getByTestId('drawer-panel');
  const sample = () => drawer.evaluate(async (panel) => {
    const left: number[] = [];
    for (let frame = 0; frame < 6; frame++) {
      await new Promise(requestAnimationFrame);
      left.push(panel.getBoundingClientRect().left);
    }
    return left;
  });
  await opener.focus();
  await page.keyboard.press('Enter');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(drawer).toBeVisible();
  expect(await sample()).toEqual([0, 0, 0, 0, 0, 0]);
  await page.keyboard.press('Escape');
  expect(await sample()).toEqual([0, 0, 0, 0, 0, 0]);
  await expect(drawer).toBeHidden();
  await expect(opener).toBeFocused();
  await page.keyboard.press('Enter');
  expect(await sample()).toEqual([0, 0, 0, 0, 0, 0]);
  await expect(drawer.getByRole('button').first()).toBeFocused();
  await drawer.getByRole('button', { name: 'Synthetic Test User', exact: true }).click();
  await page.getByRole('button', { name: 'Settings', exact: true }).last().click();
  const panel = page.getByTestId('settings-modal');
  await expect(panel).toBeAttached();
  expect(await panel.evaluate((node) => Number(getComputedStyle(node).opacity))).toBe(1);
  await panel.getByRole('button', { name: 'Dark', exact: true }).click();
  const toast = page.getByTestId('toast');
  await expect(toast).toBeAttached();
  expect(await toast.evaluate((node) => {
    const style = getComputedStyle(node);
    return [Number(style.opacity), new DOMMatrix(style.transform).m41];
  })).toEqual([1, 0]);
});

test('M12 missing conversation has no entrance with reduce and stops moving when it changes', async ({
  page, context,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await seed(context);
  await fixture(page);
  await page.route('**/v1/conversations/' + chatId, (route) =>
    route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND', message: 'Conversation not found' } } }),
  );
  await page.goto('/chat/' + chatId);
  const missing = page.getByTestId('conversation-missing');
  await expect(missing).toBeAttached();
  expect(await missing.evaluate((node) => {
    const style = getComputedStyle(node);
    return [Number(style.opacity), new DOMMatrix(style.transform).m42];
  })).toEqual([1, 0]);
  const art = page.getByTestId('missing-chat-art');
  const position = () => art.evaluate((node) => new DOMMatrix(getComputedStyle(node).transform).m42);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect.poll(position).toBeLessThan(-0.1);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect.poll(position).toBe(0);
  expect(await art.evaluate(async (node) => {
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    return new DOMMatrix(getComputedStyle(node).transform).m42;
  })).toBe(0);
});

test('L01 tools cannot delete a chat selected by an earlier conversation menu', async ({ context, page }) => {
  await seed(context);
  const api = await fixture(page);
  api.setCompletedWidget(undefined);
  const next = {
    id: '20000000-0000-4000-8000-000000000033', title: 'Next selected chat', model_id: 'synthetic/model',
    enabled_tools: [], version: 3, created_at: time, updated_at: time,
  };
  await page.route('**/v1/conversations?**', (route) => route.fulfill({ json: {
    data: new URL(route.request().url()).searchParams.has('pinned') ? [] : [next], next_cursor: null,
  } }));
  await page.route('**/v1/conversations/' + next.id, (route) => route.fulfill({ json: { data: next } }));
  await page.route('**/v1/conversations/' + next.id + '/**', (route) =>
    route.fulfill({ json: { data: [], next_cursor: null } }));
  await page.goto('/chat/' + chatId);
  await expect(page.getByRole('button', { name: 'Copy message' })).toBeVisible();
  await page.getByRole('button', { name: 'Conversation menu' }).click();
  await page.getByTestId('dialog-panel').getByRole('button', { name: 'Close dialog' }).click();
  await expect(page.getByTestId('dialog-panel')).toHaveCount(0);
  if (page.viewportSize()!.width < uiTokens.desktop)
    await page.getByRole('button', { name: 'Open conversation history' }).click();
  await page.getByRole('button', { name: next.title, exact: true }).click();
  await expect(page).toHaveURL(new RegExp(next.id + '$'));
  await page.getByRole('button', { name: 'Choose tools' }).click();
  await page.getByRole('button', { name: 'Delete conversation', exact: true }).click();
  await expect(page.getByTestId('dialog-panel').getByText(next.title, { exact: true })).toBeVisible();
});
