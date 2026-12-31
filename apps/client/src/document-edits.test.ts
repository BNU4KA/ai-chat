import { it, expect } from 'vitest';
import { documentEdits, forgetDocumentEdits, hasEdits } from './document-edits';

const source = {
  id: 'plan', title: 'Plan', content: 'One two', project_id: null, version: 1,
  created_at: '2026-01-01T12:00:00Z', updated_at: '2026-01-01T12:00:00Z',
};

it('accepts a saved version without overwriting newer edits in a reopened editor', () => {
  const { signal } = new AbortController();
  const first = documentEdits(signal, source);
  const close = first.subscribe(() => {});
  first.update({ content: 'Submitted' });
  const submitted = first.read();
  first.update({ busy: true });
  close();
  const reopened = documentEdits(signal, source);
  reopened.update({ title: 'New title', content: 'New text' });
  first.saved(submitted, { ...source, version: 2, content: 'Submitted' }, false);
  expect(reopened.read()).toMatchObject({
    title: 'New title', content: 'New text', base: { version: 2, content: 'Submitted' }, busy: false,
  });
  expect(hasEdits(reopened.read())).toBe(true);
});

it('applies a range save without discarding the local title or new replacement', () => {
  const edit = documentEdits(new AbortController().signal, source);
  edit.update({ title: 'New title', replacement: 'Three', selection: { start: 0, end: 3 } });
  const submitted = edit.read();
  edit.update({ replacement: 'Four' });
  edit.saved(submitted, { ...source, version: 2, content: 'Three two' }, true);
  expect(edit.read()).toMatchObject({ title: 'New title', content: 'Three two', replacement: 'Four' });
});

it('protects the original version from background refresh while dirty and accepts a deliberate reload', () => {
  const edit = documentEdits(new AbortController().signal, source);
  const changed = { ...source, content: 'Remote edits', version: 2 };
  edit.update({ content: 'Local edits' });
  edit.receive(changed);
  expect(edit.read()).toMatchObject({ content: 'Local edits', base: { version: 1 } });
  edit.saved(edit.read(), changed, false);
  expect(edit.read()).toMatchObject({ content: 'Remote edits', base: { version: 2 } });
  expect(hasEdits(edit.read())).toBe(false);
});

it('isolates editors by document and account and removes discarded documents', () => {
  const account = new AbortController();
  const draft = documentEdits(account.signal, source);
  const close = draft.subscribe(() => {});
  draft.update({ content: 'Private edits' });
  close();
  expect(documentEdits(account.signal, source).read().content).toBe('Private edits');
  expect(documentEdits(account.signal, { ...source, id: 'notes' }).read().content).toBe('One two');
  expect(documentEdits(new AbortController().signal, source).read().content).toBe('One two');
  forgetDocumentEdits(account.signal, source.id);
  expect(documentEdits(account.signal, source).read().content).toBe('One two');
  account.abort();
  draft.update({ content: 'Late update' });
  expect(draft.read().content).toBe('Private edits');
});
