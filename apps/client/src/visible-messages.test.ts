import { expect, it } from 'vitest';
import type { Message, Run } from './types';
import { collapseAttempts, runForTail, visibleThread } from './visible-messages';

const m = (id: string, role: Message['role'], user_message_id?: string): Message => ({
  id, role, user_message_id, conversation_id: 'chat', seq: id, run_id: 'run' + id,
  status: 'complete', content: id, file_ids: [], created_at: '',
});

it('collapses only attempts anchored to the same user, including across page boundaries', () => {
  const rows = [
    m('1', 'user'), m('2', 'assistant', '1'), m('3', 'assistant', '1'),
    m('8', 'assistant', '7'), m('9', 'assistant'), m('10', 'user'), m('11', 'user'),
  ];
  expect(collapseAttempts(rows).map((x) => x.id)).toEqual(['1', '3', '8', '9', '10', '11']);
  expect(visibleThread([{ data: rows.slice(2) }, { data: rows.slice(1, 2) }], undefined, rows.slice(0, 3))
    .map((x) => x.id)).toEqual(['1', '3', '8', '9', '10', '11']);
  expect(collapseAttempts([])).toEqual([]);
});

it('waits for the matching history before showing an incoming run or its snapshot', () => {
  const user = m('1', 'user');
  const reply = m('2', 'assistant', '1');
  const other = m('4', 'assistant', '3');
  const run = { id: 'run2', assistant_message_id: '2', conversation_id: 'chat' } as Run;
  expect(runForTail(undefined, run)).toBeUndefined();
  expect(runForTail(other, run)).toBeUndefined();
  expect(runForTail(reply, run)).toBe(run);
  expect(visibleThread(undefined, reply)).toEqual([]);
  expect(visibleThread([{ data: [user, reply] }], other)).toEqual([user, reply]);
  const queued = { ...reply, content: '', status: 'pending' as const };
  expect(visibleThread([{ data: [user, queued] }], reply)).toEqual([user, reply]);
  expect(visibleThread([{ data: [user, reply] }], queued)).toEqual([user, reply]);
});
