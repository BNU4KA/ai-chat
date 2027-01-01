import { expect, it, vi } from 'vitest';
import { cleanTitle, DEFAULT_TITLE_MODEL, generateChatTitle } from './chat-title.ts';
import { scriptedModel } from './scripted.ts';

const result = { text: 'Coastal cycling routes', toolCalls: [], finishReason: 'stop' };

it('keeps only complete, untruncated titles, including non-Latin scripts and internal quotes', () => {
  expect(cleanTitle({ ...result, text: ' «Маршруты   по Туле.» ' })).toBe('Маршруты по Туле');
  expect(cleanTitle({ ...result, text: 'Анализ «Войны и мира»' })).toBe('Анализ «Войны и мира»');
  expect(cleanTitle({ ...result, text: '京都の自転車旅行' })).toBe('京都の自転車旅行');
  for (const text of [
    'Рисунок',
    'Маршруты по Туле и',
    'Cycling routes in',
    'City breaks…',
    'Trip...',
    'Title: City breaks',
    'Trip planning\nMore details',
    'City ' + '🌐'.repeat(56),
  ])
    expect(cleanTitle({ ...result, text })).toBeNull();
  expect(cleanTitle({ ...result, truncated: true })).toBeNull();
  for (const finishReason of ['length', 'content_filter', 'error', 'tool_calls', null])
    expect(cleanTitle({ ...result, finishReason })).toBeNull();
});

it('uses one bounded request per title and lets custom title models choose their own effort', async () => {
  const model = scriptedModel([{ text: result.text }, { text: result.text }]);
  const complete = vi.spyOn(model, 'complete');
  const exchange = { firstUser: 'Plan my trip', firstAssistant: '🌐'.repeat(1002) };
  for (const id of [DEFAULT_TITLE_MODEL, 'custom/model'])
    expect(await generateChatTitle(model, id, 'test', exchange)).toBe(result.text);
  expect(complete).toHaveBeenCalledTimes(2);
  expect(complete.mock.calls[0]?.[0]).toMatchObject({
    model: DEFAULT_TITLE_MODEL,
    reasoningEffort: 'low',
    tools: [],
    modelCalls: 0,
    messages: [
      { role: 'system' },
      {
        role: 'user',
        content: JSON.stringify({ user: exchange.firstUser, reply: '🌐'.repeat(1000) }),
      },
    ],
  });
  expect(complete.mock.calls[1]?.[0]).not.toHaveProperty('reasoningEffort');
});
