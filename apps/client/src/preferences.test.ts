import { QueryClient } from '@tanstack/react-query';
import { expect, it, vi } from 'vitest';
import { saveProfilePreferences } from './queries';
import { api } from './api';
import { bindAccount } from './account-scope';
import type { Profile } from './types';

vi.mock('./api', () => ({
  api: vi.fn(),
  json: (_: string, patch: unknown, version: number) => ({ patch, version }),
}));

it('coalesces queued theme writes without losing another setting or reusing its version', async () => {
  const cache = new QueryClient();
  bindAccount('A');
  const current = { id: 'A', theme: 'system', version: 1 } as Profile;
  cache.setQueryData(['profile'], current);
  vi.mocked(api).mockReset()
    .mockResolvedValueOnce({ ...current, version: 2, locale: 'ru' })
    .mockResolvedValueOnce({ ...current, version: 3, locale: 'ru', theme: 'light' });
  await Promise.all([
    saveProfilePreferences(cache, current, { locale: 'ru' }),
    saveProfilePreferences(cache, current, { theme: 'dark' }),
    saveProfilePreferences(cache, current, { theme: 'light' }),
  ]);
  expect(vi.mocked(api).mock.calls.map((call) => call[1])).toEqual([
    { patch: { locale: 'ru' }, version: 1 },
    { patch: { theme: 'light' }, version: 2 },
  ]);
  expect(cache.getQueryData(['profile'])).toMatchObject({ version: 3, locale: 'ru', theme: 'light' });
  cache.clear();
});

it('stops queued profile writes on an account change', async () => {
  const cache = new QueryClient();
  const current = { id: 'A', theme: 'system', version: 1 } as Profile;
  cache.setQueryData(['profile'], current);
  bindAccount('A');
  vi.mocked(api).mockReset();
  const result = saveProfilePreferences(cache, current, { theme: 'dark' });
  bindAccount('B');
  await expect(result).rejects.toThrow();
  expect(api).not.toHaveBeenCalled();
  cache.clear();
});
