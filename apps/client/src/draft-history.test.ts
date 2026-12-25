import { expect, it } from 'vitest';
import { draftHistory, type DraftHistory } from './draft-history';

const start: DraftHistory = { past: [], page: { title: 'Title', blocks: [] }, future: [] };

it('restores title and content independently and clears redo after a new edit', () => {
  const renamed = draftHistory(start, { type: 'title', value: 'Plan' });
  const edited = draftHistory(renamed, {
    type: 'blocks', update: () => [{ type: 'paragraph', text: 'Intro' }],
  });
  const undone = draftHistory(edited, { type: 'undo' });
  expect(undone.page).toEqual(renamed.page);
  expect(draftHistory(undone, { type: 'undo' }).page).toEqual(start.page);
  expect(draftHistory(undone, { type: 'redo' })).toEqual(edited);
  expect(draftHistory(undone, { type: 'title', value: 'New' }).future).toEqual([]);
});

it('bounds history and ignores unchanged titles', () => {
  expect(draftHistory(start, { type: 'title', value: 'Title' })).toBe(start);
  let state = start;
  for (let i = 0; i < 80; i++) state = draftHistory(state, { type: 'title', value: String(i) });
  expect(state.past).toHaveLength(50);
});

it('resets undo and redo to the remote version after conflict recovery', () => {
  const local = draftHistory(start, { type: 'title', value: 'Local' });
  const remote = { title: 'Remote', blocks: [] };
  const reloaded = draftHistory({ ...local, future: [start.page] }, { type: 'reload', page: remote });
  expect(reloaded).toEqual({ past: [], page: remote, future: [] });
});
