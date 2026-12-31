import { credentialSchema } from '@ai-chat/contracts';
import { accountScope } from './account-scope';
import {useInfiniteQuery,useQuery,type QueryClient} from '@tanstack/react-query';
import {api,apiEnvelope,json} from './api';
import type {Profile,Capabilities,Model} from './types';
export const useProfile=(enabled=true)=>useQuery({queryKey:['profile'],queryFn:()=>api<Profile>('/v1/profile'),enabled});
export const useCredential = () => useQuery({
  queryKey: ['credential'],
  queryFn: async ({ signal }) => {
    const result = credentialSchema.safeParse(await api<unknown>('/v1/credentials/openrouter', { signal }));
    if (!result.success) throw new Error('Could not check the OpenRouter key.');
    return result.data;
  },
});

// A profile has one version across all settings. Serialize writes per account
// cache and replace queued changes to the same preference with the newest one.
type Preference = 'theme' | 'timezone' | 'locale' | 'generative_ui';
type ProfileQueue = { tail: Promise<void>; latest: Map<string, symbol> };
const preferenceQueues = new WeakMap<QueryClient, ProfileQueue>();

export function saveProfilePreferences(
  cache: QueryClient,
  before: Profile,
  patch: Partial<Pick<Profile, Preference>>,
) {
  const { signal, owner } = accountScope();
  const field = Object.keys(patch).sort().join(',');
  const queue = preferenceQueues.get(cache) ?? { tail: Promise.resolve(), latest: new Map<string, symbol>() };
  preferenceQueues.set(cache, queue);
  const intent = Symbol();
  queue.latest.set(field, intent);
  const save = queue.tail.then(async () => {
    signal.throwIfAborted();
    if (queue.latest.get(field) !== intent) return;
    const current = cache.getQueryData<Profile>(['profile']);
    if (!current || current.id !== before.id || current.id !== owner)
      throw new Error('Account changed. Please try again.');
    const updated = await api<Profile>('/v1/profile', json('PATCH', patch, current.version));
    signal.throwIfAborted();
    const result = cache.setQueryData<Profile>(['profile'], (value) =>
      value?.id === owner && updated.id === owner && value.version <= updated.version ? updated : value,
    );
    return queue.latest.get(field) === intent ? result : undefined;
  });
  // Expose the failure immediately. Subsequent writes wait for the refreshed version.
  queue.tail = save.then(() => undefined, async () => {
    if (!signal.aborted) await cache.invalidateQueries({ queryKey: ['profile'] });
  });
  return save;
}

export type AdminKey = {
  id: string;
  label: string;
  last_four: string;
  version: number;
  validated_at: string;
  created_at: string;
  assigned_users_count: number;
};
export type AdminUser = {
  id: string;
  email: string | null;
  display_name: string | null;
  avatar_url: string | null;
  created_at: string;
  deletion_requested_at: string | null;
  key_source: 'personal' | 'managed' | 'missing';
  key_priority: 'personal' | 'server';
  has_personal_key: boolean;
  managed_key: { id: string; label: string; last_four: string } | null;
  conversations_count: number;
  total_cost_usd: string;
};
export const useAdminKeys = (enabled: boolean) =>
  useQuery({
    queryKey: ['admin-keys'],
    queryFn: () => api<AdminKey[]>('/v1/admin/openrouter-keys'),
    enabled,
  });
export const useAdminUsers = (query: string, enabled: boolean) =>
  useInfiniteQuery({
    // Detach the old observer as soon as the search box changes, before debounce settles.
    queryKey: ['admin-users', enabled ? query : null],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam, signal }) =>
      apiEnvelope<AdminUser[]>(
        `/v1/admin/users?query=${encodeURIComponent(query)}&limit=50` +
          (pageParam ? '&cursor=' + encodeURIComponent(pageParam) : ''),
        { signal },
      ),
    getNextPageParam: (page) => page.next_cursor ?? undefined,
    enabled,
  });
export const createAdminKey = (label: string, apiKey: string) =>
  api<AdminKey>('/v1/admin/openrouter-keys', json('POST', { label, api_key: apiKey }));
export const deleteAdminKey = (id: string) =>
  api<void>(`/v1/admin/openrouter-keys/${id}`, json('DELETE'));
export const assignAdminKey = (
  userId: string,
  managedKeyId: string | null,
  keyPriority: 'personal' | 'server',
) =>
  api<AdminUser>(
    `/v1/admin/users/${userId}/openrouter-key`,
    json('PATCH', { managed_key_id: managedKeyId, key_priority: keyPriority }),
  );
export const deleteAdminUser = (id: string) =>
  api<{ deletion_status: string }>(`/v1/admin/users/${id}`, json('DELETE'));
export const useCapabilities=()=>useQuery({queryKey:['capabilities'],queryFn:()=>api<Capabilities>('/v1/capabilities'),refetchInterval:60000});
export const useModels=(enabled=true)=>useQuery({queryKey:['models'],queryFn:async()=>{let cursor:string|null=null;const models:Model[]=[];do{const page:{data:Model[];next_cursor?:string|null}=await apiEnvelope<Model[]>('/v1/models?limit=100'+(cursor?'&cursor='+encodeURIComponent(cursor):''));models.push(...page.data);cursor=page.next_cursor??null;}while(cursor);return models;},enabled,staleTime:60000});
