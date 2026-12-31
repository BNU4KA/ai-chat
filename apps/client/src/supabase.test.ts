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

function storeFirstSession() {
  let stored: string | null = JSON.stringify(session('first'));
  vi.mocked(sessionStorage.getItem).mockImplementation(async () => stored);
  vi.mocked(sessionStorage.setItem).mockImplementation(async (_, value) => {
    stored = value;
  });
  vi.mocked(sessionStorage.removeItem).mockImplementation(async () => {
    stored = null;
  });
}

function delayFirstRequest() {
  const started = Promise.withResolvers<void>();
  const response = Promise.withResolvers<Response>();
  const request = vi.fn().mockImplementationOnce(() => {
    started.resolve();
    return response.promise;
  });
  vi.stubGlobal('fetch', request);
  return { request, started: started.promise, respond: response.resolve };
}

it('clears local access during refresh and revokes a late rotation without Web Locks', async () => {
  storeFirstSession();
  vi.stubGlobal('navigator', {});
  const { request, started, respond } = delayFirstRequest();
  request.mockResolvedValue(Response.json({ data: { ok: true } }));
  const refresh = supabase.auth.refreshSession('first');
  await started;
  await supabase.auth.signOut(undefined, 'first');
  expect((await supabase.auth.getSession()).data.session).toBeNull();
  const next = { ...session('first'), access_token: 'fresh', refresh_token: 'rotated' };
  respond(Response.json({ data: next }));
  expect((await refresh).data.session).toBeNull();
  expect(request).toHaveBeenCalledTimes(3);
  expect(request).toHaveBeenLastCalledWith(
    expect.stringMatching(/\/v1\/auth\/logout$/),
    expect.objectContaining({ body: JSON.stringify({ refresh_token: 'rotated' }) }),
  );
  expect((await supabase.auth.getSession()).data.session).toBeNull();
});

it('clears local access before logout completes and refuses a later refresh', async () => {
  storeFirstSession();
  const { request, started, respond } = delayFirstRequest();
  const logout = supabase.auth.signOut(undefined, 'first');
  await started;
  try {
    expect((await supabase.auth.getSession()).data.session).toBeNull();
    expect((await supabase.auth.refreshSession('first')).data.session).toBeNull();
    expect(request).toHaveBeenCalledOnce();
  } finally {
    respond(Response.json({ data: { ok: true } }));
    await logout;
  }
  expect((await supabase.auth.getSession()).data.session).toBeNull();
});

it('keeps a new login during logout and ignores stale sign-out actions from the old owner', async () => {
  storeFirstSession();
  const { request, started, respond } = delayFirstRequest();
  request.mockResolvedValueOnce(Response.json({ data: session('second') }));
  const logout = supabase.auth.signOut(undefined, 'first');
  await started;
  try {
    await supabase.auth.exchangeLoginCode('synthetic-second');
    expect((await supabase.auth.getSession()).data.session).toEqual(session('second'));
  } finally {
    respond(Response.json({ data: { ok: true } }));
    await logout;
  }
  await supabase.auth.signOut(undefined, 'first');
  expect((await supabase.auth.getSession()).data.session).toEqual(session('second'));
  expect(request).toHaveBeenCalledTimes(2);
  expect(sessionStorage.removeItem).toHaveBeenCalledOnce();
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
