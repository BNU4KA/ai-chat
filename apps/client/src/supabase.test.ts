import { afterEach, expect, it, vi } from 'vitest';
import { supabase } from './supabase';
import { sessionStorage } from './session-storage';

vi.mock('./session-storage', () => ({
  sessionStorage: { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() },
}));

const session = (id: string) => ({
  access_token: id,
  refresh_token: 'refresh-' + id,
  user: { id, email: null },
});

afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

it.each(['refresh', 'failed refresh', 'logout'])(
  'a late %s cannot replace or clear the next local session',
  async (operation) => {
    vi.mocked(sessionStorage.getItem)
      .mockResolvedValueOnce(JSON.stringify(session('first')))
      .mockResolvedValue(JSON.stringify(session('second')));
    const request = vi
      .fn()
      .mockResolvedValue(
        Response.json(
          { data: session('first') },
          { status: operation === 'failed refresh' ? 401 : 200 },
        ),
      );
    vi.stubGlobal('fetch', request);
    if (operation === 'logout') await supabase.auth.signOut('first');
    else expect((await supabase.auth.refreshSession('first')).data.session).toBeNull();
    expect(request).toHaveBeenCalledOnce();
    expect(sessionStorage.setItem).not.toHaveBeenCalled();
    expect(sessionStorage.removeItem).not.toHaveBeenCalled();
  },
);

it('shares a single rotation between simultaneous expired requests', async () => {
  vi.mocked(sessionStorage.getItem).mockResolvedValue(JSON.stringify(session('first')));
  const next = { ...session('first'), access_token: 'new', refresh_token: 'rotated' };
  const request = vi.fn().mockResolvedValue(Response.json({ data: next }));
  vi.stubGlobal('fetch', request);
  const results = await Promise.all(
    Array.from({ length: 6 }, () => supabase.auth.refreshSession('first')),
  );
  expect(results.every((result) => result.data.session?.access_token === 'new')).toBe(true);
  expect(request).toHaveBeenCalledOnce();
  expect(sessionStorage.setItem).toHaveBeenCalledOnce();
});

it.each([0, 429, 503, 401])('only clears a rejected refresh (status %i)', async (status) => {
  vi.mocked(sessionStorage.getItem).mockResolvedValue(JSON.stringify(session('first')));
  vi.stubGlobal(
    'fetch',
    status
      ? vi.fn().mockResolvedValue(new Response(null, { status }))
      : vi.fn().mockRejectedValue(new TypeError('offline')),
  );
  expect((await supabase.auth.refreshSession('first')).error).toBeTruthy();
  expect(sessionStorage.removeItem).toHaveBeenCalledTimes(status === 401 ? 1 : 0);
});
