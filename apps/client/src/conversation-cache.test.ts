import { QueryClient } from '@tanstack/react-query';
import { expect, it } from 'vitest';
import { forgetConversation } from './conversation-cache';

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
