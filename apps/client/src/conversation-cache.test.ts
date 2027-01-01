import { QueryClient } from '@tanstack/react-query';
import { expect, it } from 'vitest';
import { forgetConversation, updateFirstTitle } from './conversation-cache';
import type { Conversation } from './types';

it('refreshes only provisional titles in history and pinned rows without resetting activity or newer edits', () => {
  const cache = new QueryClient();
  const item: Conversation = {
    id: 'a',
    title: 'Find a route',
    model_id: null,
    version: 1,
    enabled_tools: [],
    activity: 'unread',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  };
  const other = { ...item, id: 'b' };
  const named = { ...item, title: 'Coastal cycling routes' };
  cache.setQueryData(['conversations', ''], {
    pages: [{ data: [other, item] }],
    pageParams: [null],
  });
  cache.setQueryData(['conversations', 'pinned'], [item]);
  updateFirstTitle(cache, { ...named, activity: 'idle' }, item.title);
  expect(cache.getQueryData(['conversations', ''])).toMatchObject({
    pages: [{ data: [other, named] }],
  });
  expect(cache.getQueryData(['conversations', 'pinned'])).toEqual([named]);
  const newer = { ...item, version: 2 };
  cache.setQueryData(['conversations', 'pinned'], [newer]);
  updateFirstTitle(cache, { ...named, title: 'Late result' }, item.title);
  expect(cache.getQueryData(['conversations', 'pinned'])).toEqual([newer]);
  expect(cache.getQueryData(['conversations', ''])).toMatchObject({
    pages: [{ data: [other, named] }],
  });
  cache.clear();
});

it('forgets private rows, snapshots and previews while retaining other conversations', () => {
  const cache = new QueryClient();
  const data = [{ id: 'a' }, { id: 'b' }];
  cache.setQueryData(['conversations', ''], { pages: [{ data }], pageParams: [null] });
  cache.setQueryData(['conversations', 'pinned'], data);
  for (const id of ['a', 'b']) {
    cache.setQueryData(['files', id], [{ id: 'photo-' + id }]);
    cache.setQueryData(['attachment-preview', 'photo-' + id], { url: 'synthetic' });
    cache.setQueryData(['run', 'run-' + id], { run: { conversation_id: id } });
    cache.setQueryData(['message-context', id, 'message-' + id], [{ conversation_id: id }]);
  }
  cache.setQueryData(['search-messages-modal', 'query'], data);
  forgetConversation(cache, 'a');
  expect(cache.getQueryData(['conversations', 'pinned'])).toEqual([{ id: 'b' }]);
  expect(cache.getQueryData(['conversations', ''])).toMatchObject({
    pages: [{ data: [{ id: 'b' }] }],
  });
  for (const [kind, prefix] of [
    ['files', ''],
    ['attachment-preview', 'photo-'],
    ['run', 'run-'],
  ] as const) {
    expect(cache.getQueryData([kind, prefix + 'a'])).toBeUndefined();
    expect(cache.getQueryData([kind, prefix + 'b'])).toBeDefined();
  }
  expect(cache.getQueryData(['message-context', 'a', 'message-a'])).toBeUndefined();
  expect(cache.getQueryData(['message-context', 'b', 'message-b'])).toBeDefined();
  expect(cache.getQueryData(['search-messages-modal', 'query'])).toBeUndefined();
  cache.clear();
});
