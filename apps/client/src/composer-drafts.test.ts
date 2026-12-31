import { afterEach, expect, it, vi } from 'vitest';
import {
  clearComposerDrafts,
  draftStorageFailed,
  flushComposerDrafts,
  readComposerDraft,
  readRetryAttachments,
  watchDraftFailures,
  writeComposerDraft,
  writeRetryAttachments,
} from './composer-drafts';

const store = new Map<string, string>();

afterEach(() => {
  store.clear();
  clearComposerDrafts();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete (globalThis as { sessionStorage?: Storage }).sessionStorage;
});

function installSession() {
  (globalThis as { sessionStorage?: Storage }).sessionStorage = {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value);
    },
    removeItem: (key) => {
      store.delete(key);
    },
    clear: () => store.clear(),
    key: (index) => [...store.keys()][index] ?? null,
    get length() {
      return store.size;
    },
  } as Storage;
}

it('keeps each chat draft for the browser session and drops it when empty', () => {
  installSession();
  writeComposerDraft('owner', 'home', 'Hello');
  writeComposerDraft('owner', 'chat-1', 'From the other chat');
  expect(readComposerDraft('owner', 'home')).toBe('Hello');
  expect(readComposerDraft('owner', 'chat-1')).toBe('From the other chat');
  expect(readComposerDraft('other', 'home')).toBe('');
  writeComposerDraft('owner', 'home', '');
  expect(readComposerDraft('owner', 'home')).toBe('');
  expect(readComposerDraft('owner', 'chat-1')).toBe('From the other chat');
  clearComposerDrafts('owner');
  expect(readComposerDraft('owner', 'chat-1')).toBe('');
});

it('debounces only the edited slot and flushes before the page goes away', () => {
  vi.useFakeTimers();
  vi.stubGlobal('document', {});
  installSession();
  const set = vi.spyOn(sessionStorage, 'setItem');
  for (const text of ['A', 'AB', 'ABC']) writeComposerDraft('owner', 'A', text, true);
  expect(readComposerDraft('owner', 'A')).toBe('ABC');
  expect(set).not.toHaveBeenCalled();
  vi.advanceTimersByTime(180);
  expect(set).toHaveBeenCalledOnce();
  writeComposerDraft('owner', 'B', 'another', true);
  flushComposerDrafts('owner');
  vi.runAllTimers();
  expect(set).toHaveBeenCalledTimes(2);
  expect(set.mock.calls.at(-1)?.[1]).toBe('another');
  clearComposerDrafts();
  expect(readComposerDraft('owner', 'B')).toBe('another');
});

it('retains the newest version in memory after quota failure and warns only once', () => {
  installSession();
  const warn = vi.fn();
  const unsubscribe = watchDraftFailures(warn);
  writeComposerDraft('owner', 'A', 'old');
  vi.spyOn(sessionStorage, 'setItem').mockImplementation(() => {
    throw new Error('QuotaExceededError');
  });
  try {
    writeComposerDraft('owner', 'A', 'new');
    writeComposerDraft('owner', 'A', 'new');
    expect(readComposerDraft('owner', 'A')).toBe('new');
    expect(draftStorageFailed('owner', 'A')).toBe(true);
    expect(draftStorageFailed('owner', 'B')).toBe(false);
    expect(warn).toHaveBeenCalledExactlyOnceWith('owner');
    writeComposerDraft('owner', 'A', '');
    expect(draftStorageFailed('owner', 'A')).toBe(false);
  } finally {
    unsubscribe();
  }
});

it('does not resurrect a deleted or signed-out draft from a timer or an older bag', () => {
  vi.useFakeTimers();
  vi.stubGlobal('document', {});
  installSession();
  store.set('composer-drafts:owner', JSON.stringify({ A: 'before', B: 'keep' }));
  expect(readComposerDraft('owner', 'A')).toBe('before');
  writeComposerDraft('owner', 'A', 'pending', true);
  writeComposerDraft('owner', 'A', '');
  vi.runAllTimers();
  clearComposerDrafts();
  expect(readComposerDraft('owner', 'A')).toBe('');
  expect(readComposerDraft('owner', 'B')).toBe('keep');
  writeComposerDraft('other', 'A', 'other');
  writeComposerDraft('owner', 'B', 'pending', true);
  clearComposerDrafts('owner');
  vi.runAllTimers();
  clearComposerDrafts();
  expect(readComposerDraft('owner', 'B')).toBe('');
  expect(readComposerDraft('other', 'A')).toBe('other');
});

it('keeps drafts in memory when session storage is unavailable', () => {
  writeComposerDraft('owner', 'home', 'Native');
  expect(readComposerDraft('owner', 'home')).toBe('Native');
  clearComposerDrafts('owner');
  expect(readComposerDraft('owner', 'home')).toBe('');
});

it('restores uploaded attachment IDs after a reload without persisting local file details', () => {
  installSession();
  const selected = [crypto.randomUUID()];
  const local = [
    { key: 'local', name: 'Private.txt', mime: 'text/plain', blob: new Blob(['content']) },
  ];
  writeRetryAttachments('owner', 'A', { selected, local });
  writeRetryAttachments('owner', 'B', { selected, local: [] });
  expect(readRetryAttachments('owner', 'A')).toEqual({ selected, local });
  expect([...store.values()].join('')).not.toContain('Private.txt');
  clearComposerDrafts(); // Drop in-memory references, as on reload.
  expect(readRetryAttachments('owner', 'A')).toEqual({ selected, local: [] });
  expect(readRetryAttachments('other', 'A')).toBeUndefined();
  writeRetryAttachments('owner', 'A');
  expect(readRetryAttachments('owner', 'A')).toBeUndefined();
  expect(readRetryAttachments('owner', 'B')).toEqual({ selected, local: [] });
  clearComposerDrafts('owner');
  expect(store.size).toBe(0);
});
