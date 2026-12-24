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
    const request = vi.fn().mockResolvedValue(
      Response.json({ data: session('first') }, { status: operation === 'failed refresh' ? 401 : 200 }),
    );
    vi.stubGlobal('fetch', request);
    if (operation === 'logout') await supabase.auth.signOut('first');
    else expect((await supabase.auth.refreshSession('first')).data.session).toBeNull();
    expect(request).toHaveBeenCalledOnce();
    expect(sessionStorage.setItem).not.toHaveBeenCalled();
    expect(sessionStorage.removeItem).not.toHaveBeenCalled();
  },
);
