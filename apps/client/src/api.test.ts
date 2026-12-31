import { beforeEach, expect, it, vi } from 'vitest';
const { auth, fetcher } = vi.hoisted(() => ({
  auth: { getSession: vi.fn(), refreshSession: vi.fn(), signOut: vi.fn() },
  fetcher: vi.fn(),
}));
vi.mock('./supabase', () => ({ supabase: { auth } }));
vi.mock('expo/fetch', () => ({ fetch: fetcher }));
import { bindAccount } from './account-scope';
import { authorizedFetch } from './api';

const session = (id: string, token = id) => ({
  data: { session: { user: { id }, access_token: token } },
});
beforeEach(() => {
  bindAccount('first');
  vi.resetAllMocks();
  fetcher.mockResolvedValueOnce(new Response(null, { status: 401 }));
  auth.getSession.mockResolvedValueOnce(session('first'));
});
it('does not refresh or replay a write after an account switch', async () => {
  auth.getSession.mockResolvedValue(session('second'));
  await expect(authorizedFetch('/v1/account', { method: 'DELETE' })).rejects.toMatchObject({
    code: 'SESSION_CHANGED',
  });
  expect(auth.refreshSession).not.toHaveBeenCalled();
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it('rechecks the owner after refresh and before retry', async () => {
  auth.getSession.mockResolvedValueOnce(session('first')).mockResolvedValue(session('second'));
  auth.refreshSession.mockResolvedValue(session('first', 'new'));
  await expect(authorizedFetch('/v1/profile')).rejects.toMatchObject({ code: 'SESSION_CHANGED' });
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(auth.signOut).not.toHaveBeenCalled();
});
it('allows a single retry with the same account', async () => {
  auth.getSession.mockResolvedValue(session('first', 'new'));
  fetcher.mockResolvedValueOnce(new Response('ok'));
  expect((await authorizedFetch('/v1/profile')).status).toBe(200);
  expect(fetcher.mock.calls[1]?.[1].headers.get('authorization')).toBe('Bearer new');
});

it('reports transport loss, ignores cancellation and clears the banner on recovery', async () => {
  const { disconnected, watchConnection } = await import('./connection');
  const notify = vi.fn();
  const unsubscribe = watchConnection(notify);
  auth.getSession.mockResolvedValue(session('first'));
  fetcher
    .mockReset()
    .mockRejectedValueOnce(new TypeError('cancelled'))
    .mockRejectedValueOnce(new TypeError('network unavailable'))
    .mockResolvedValueOnce(new Response('ok'));
  try {
    await expect(authorizedFetch('/v1/profile', { signal: AbortSignal.abort() })).rejects.toThrow();
    expect(disconnected()).toBe(false);
    await expect(authorizedFetch('/v1/profile')).rejects.toThrow();
    expect(disconnected()).toBe(true);
    await authorizedFetch('/v1/profile');
    expect(disconnected()).toBe(false);
    expect(notify).toHaveBeenCalledTimes(2);
  } finally {
    unsubscribe();
  }
});

it('blocks the very first write if another tab replaced the stored account', async () => {
  auth.getSession.mockReset().mockResolvedValue(session('second'));
  await expect(authorizedFetch('/v1/conversations', { method: 'POST' })).rejects.toMatchObject({
    code: 'SESSION_CHANGED',
  });
  expect(fetcher).not.toHaveBeenCalled();
});

it('cancels the old request even if the original user signs back in', async () => {
  fetcher.mockReset().mockImplementation((_url, init) => {
    bindAccount('second');
    bindAccount('first');
    expect(init.signal.aborted).toBe(true);
    return Promise.resolve(new Response('stale'));
  });
  await expect(authorizedFetch('/v1/profile')).rejects.toMatchObject({ code: 'SESSION_CHANGED' });
});
