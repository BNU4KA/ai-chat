import { expect, it, vi } from 'vitest';
import type { Snapshot } from './types';
import { applyRunEvent } from './use-run';

vi.mock('./api', () => ({ api: vi.fn() }));

it.each([
  ['question.required', 'waiting_input'],
  ['approval.required', 'waiting_approval'],
])('updates the matching tool immediately on %s', (type, status) => {
  const snapshot = {
    run: { id: 'run', last_event_seq: '1', status: 'running' },
    assistant_message: {},
    approvals: [],
    tool_calls: [
      { id: 'previous', status: 'succeeded' },
      { id: 'current', status: 'executing' },
    ],
  } as unknown as Snapshot;
  const next = applyRunEvent(snapshot, {
    type, seq: '2', run_id: 'run', payload: { tool_call_id: 'current' },
  });
  expect(next.tool_calls.map(tool => tool.status)).toEqual(['succeeded', status]);
});
