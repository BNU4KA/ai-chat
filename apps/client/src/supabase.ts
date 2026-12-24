import { sessionStorage } from './session-storage';

const apiUrl = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3001';

export type Session = {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  expires_at: number;
  token_type: 'bearer';
  user: { id: string; email: string | null };
};

const storageKey = 'ai-chat-auth';
const listeners = new Set<(session: Session | null) => void>();

export const authConfigured = Boolean(apiUrl);

function parseSession(raw: string | null): Session | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Session;
    if (!value?.access_token || !value.refresh_token || !value.user?.id) return null;
    return value;
  } catch {
    return null;
  }
}

async function readSession() {
  return parseSession(await sessionStorage.getItem(storageKey));
}

async function writeSession(session: Session | null) {
  if (session) await sessionStorage.setItem(storageKey, JSON.stringify(session));
  else await sessionStorage.removeItem(storageKey);
  for (const listener of listeners) listener(session);
}

async function postAuth(path: string, body: unknown) {
  const response = await fetch(`${apiUrl}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const payload = (await response.json().catch(() => null)) as { data?: Session; error?: { message?: string } } | null;
  if (!response.ok || !payload?.data) throw new Error(payload?.error?.message ?? 'Sign in again');
  return payload.data;
}

export const supabase = {
  auth: {
    async getSession() {
      return { data: { session: await readSession() } };
    },
    onAuthStateChange(listener: (_event: string, session: Session | null) => void) {
      const wrapped = (session: Session | null) => listener('session', session);
      listeners.add(wrapped);
      return { data: { subscription: { unsubscribe: () => listeners.delete(wrapped) } } };
    },
    async refreshSession(expectedToken?: string) {
      const current = await readSession();
      if (!current || (expectedToken && current.access_token !== expectedToken)) return { data: { session: null }, error: new Error('Sign in again') };
      try {
        const session = await postAuth('/v1/auth/refresh', { refresh_token: current.refresh_token });
        if (session.user.id !== current.user.id || (await readSession())?.access_token !== current.access_token)
          return { data: { session: null }, error: new Error('Session changed') };
        await writeSession(session);
        return { data: { session }, error: null };
      } catch (error) {
        if ((await readSession())?.access_token === current.access_token) await writeSession(null);
        return { data: { session: null }, error: error instanceof Error ? error : new Error('Sign in again') };
      }
    },
    async signOut(expectedToken?: string) {
      const current = await readSession();
      if (expectedToken && current?.access_token !== expectedToken) return;
      if (current) {
        await fetch(`${apiUrl}/v1/auth/logout`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ refresh_token: current.refresh_token }),
        }).catch(() => undefined);
      }
      if ((await readSession())?.access_token === current?.access_token) await writeSession(null);
    },
    async exchangeLoginCode(loginCode: string) {
      const session = await postAuth('/v1/auth/session', { login_code: loginCode });
      await writeSession(session);
    },
    async signInWithIdToken(idToken: string) {
      const session = await postAuth('/v1/auth/google/id-token', { id_token: idToken });
      await writeSession(session);
    },
    startAutoRefresh() {},
    stopAutoRefresh() {},
  },
};
