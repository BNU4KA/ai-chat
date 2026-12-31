import { LIMITS, emptyPrep, type PrepSnapshot } from '@ai-chat/contracts';
import { afterEach, expect, it, vi } from 'vitest';
import {
  beginPendingSend,
  clearPendingSends,
  finishPendingSend,
  isSendRejected,
} from './pending-sends';

vi.mock('expo-crypto', () => ({
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
  digestStringAsync: async (algorithm: string, value: string) => {
    const bytes = await crypto.subtle.digest(algorithm, new TextEncoder().encode(value));
    return Array.from(new Uint8Array(bytes), (v) => v.toString(16).padStart(2, '0')).join('');
  },
  randomUUID: () => crypto.randomUUID(),
}));

const signal = new AbortController().signal;
const draft = { kind: 'draft' as const, text: 'Private message', fileIds: [crypto.randomUUID()] };
const prep: PrepSnapshot = {
  ...emptyPrep(),
  goal: 'Original plan',
  steps: [{ title: 'Practice', why: 'Review', kind: 'quiz' }],
};

afterEach(() => {
  clearPendingSends('owner');
  clearPendingSends('other');
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('preserves both IDs and the original prep after a lost response, a successful B and a web reload', async () => {
  const store = new Map<string, string>();
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => store.get(key),
    setItem: (key: string, value: string) => store.set(key, value),
    removeItem: (key: string) => store.delete(key),
  });
  const original = await beginPendingSend('owner', 'A', { ...draft, prep }, signal);
  expect(original.key).not.toBe(original.clientId);
  const retry = await beginPendingSend(
    'owner',
    'A',
    { ...draft, prep: { ...prep, steps: [] } },
    signal,
  );
  expect(retry).toEqual(original);
  const other = await beginPendingSend('owner', 'B', draft, signal);
  expect(other.key).not.toBe(original.key);
  finishPendingSend('owner', other.key);
  expect([...store.values()].join('')).not.toContain(draft.text);
  vi.resetModules();
  const reloaded = await import('./pending-sends');
  expect(await reloaded.beginPendingSend('owner', 'A', draft, signal)).toEqual(original);
  reloaded.finishPendingSend('owner', original.key);
  expect(store.size).toBe(0);
  const again = await reloaded.beginPendingSend('owner', 'A', { ...draft, prep }, signal);
  expect(again.key).not.toBe(original.key);
  expect(again.clientId).not.toBe(original.clientId);
});

it('keeps distinct intents separate, including changed prep, widget actions, text and attachments', async () => {
  const send = (intent: Parameters<typeof beginPendingSend>[2]) =>
    beginPendingSend('owner', 'A', intent, signal);
  const fileIds = [...draft.fileIds, crypto.randomUUID()];
  const widget = {
    kind: 'widget' as const,
    text: '',
    fileIds: [],
    action: { message_id: crypto.randomUUID(), block_id: 'widget-1', action_id: 'first' },
  };
  const original = await send({ ...draft, fileIds, prep });
  expect(await send({ ...draft, fileIds: [...fileIds].reverse(), prep })).toEqual(original);
  const operations = [
    original,
    await send({ ...draft, fileIds, prep: { ...prep, mode: 'check' } }),
    await send({ ...draft, fileIds, prep, text: 'Edited' }),
    await send({ ...draft, prep }),
    await send(widget),
    await send({ ...widget, action: { ...widget.action, action_id: 'second' } }),
  ];
  expect(new Set(operations.map((entry) => entry.key)).size).toBe(operations.length);
  expect(await send({ ...draft, fileIds, prep })).toEqual(original);
});

it('ties a paid retry to the preceding assistant response and preserves its first payload', async () => {
  const attempt = { kind: 'retry' as const, messageId: 'original', prep };
  const first = await beginPendingSend('owner', 'A', attempt, signal);
  const repeated = await beginPendingSend('owner', 'A', { ...attempt, prep: null }, signal);
  expect(repeated).toEqual(first);
  const next = await beginPendingSend('owner', 'A', { ...attempt, messageId: 'next' }, signal);
  expect(next.key).not.toBe(first.key);
});

it('isolates chats and owners, invalidates deleted data and ignores a late digest after logout', async () => {
  const first = await beginPendingSend('owner', 'A', draft, signal);
  const second = await beginPendingSend('owner', 'B', draft, signal);
  const other = await beginPendingSend('other', 'A', draft, signal);
  expect(other.key).not.toBe(first.key);
  clearPendingSends('owner', 'A');
  expect((await beginPendingSend('owner', 'A', draft, signal)).key).not.toBe(first.key);
  expect(await beginPendingSend('owner', 'B', draft, signal)).toEqual(second);
  const controller = new AbortController();
  const late = beginPendingSend('owner', 'B', draft, controller.signal);
  controller.abort();
  clearPendingSends('owner');
  await expect(late).rejects.toMatchObject({ name: 'AbortError' });
  expect((await beginPendingSend('owner', 'B', draft, signal)).key).not.toBe(second.key);
  expect(await beginPendingSend('other', 'A', draft, signal)).toEqual(other);
});

it('respects the server replay window even when session storage is disabled', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  const unavailable = () => {
    throw new Error('Storage disabled');
  };
  vi.stubGlobal('sessionStorage', {
    getItem: unavailable,
    setItem: unavailable,
    removeItem: unavailable,
  });
  const first = await beginPendingSend('owner', 'A', draft, signal);
  vi.setSystemTime(first.created + LIMITS.idempotencyMs - 1);
  expect(await beginPendingSend('owner', 'A', draft, signal)).toEqual(first);
  vi.setSystemTime(first.created + LIMITS.idempotencyMs);
  expect((await beginPendingSend('owner', 'A', draft, signal)).key).not.toBe(first.key);
});

it('only discards a pending send on a definitive rejection', () => {
  const failure = (status: number, code: string) => Object.assign(new Error(), { status, code });
  expect(isSendRejected(failure(422, 'VALIDATION_ERROR'))).toBe(true);
  expect(isSendRejected(failure(409, 'REQUEST_IN_PROGRESS'))).toBe(false);
  expect(isSendRejected(failure(409, 'IDEMPOTENCY_CONFLICT'))).toBe(false);
  expect(isSendRejected(failure(408, 'TIMEOUT'))).toBe(false);
  expect(isSendRejected(failure(503, 'UNAVAILABLE'))).toBe(false);
  expect(isSendRejected(new TypeError('Network unavailable'))).toBe(false);
});
