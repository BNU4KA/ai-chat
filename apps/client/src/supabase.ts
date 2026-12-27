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

class AuthRejected extends Error {}

async function postAuth(path: string, body: unknown) {
  const response = await fetch(`${apiUrl}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const payload = (await response.json().catch(() => null)) as {
    data?: Session;
    error?: { message?: string };
  } | null;
  if (response.status === 401) throw new AuthRejected('Sign in again');
  if (!response.ok || !payload?.data) throw new Error(payload?.error?.message ?? 'Sign in again');
  return payload.data;
}

// The server consumes each refresh token once. Re-read storage inside the
// browser lock so other tabs can reuse a rotation that just finished.
function withSessionLock<T>(work: () => Promise<T>): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.locks)
    return navigator.locks.request(storageKey, work);
  return work();
}

async function rotate(expectedToken: string) {
  const current = await readSession();
  const changed = { data: { session: null }, error: new Error('Session changed') };
  if (!current) return changed;
  if (current.access_token !== expectedToken) return { data: { session: current }, error: null };
  try {
    const session = await postAuth('/v1/auth/refresh', { refresh_token: current.refresh_token });
    if (
      session.user.id !== current.user.id ||
      (await readSession())?.refresh_token !== current.refresh_token
    )
      return changed;
    await writeSession(session);
    return { data: { session }, error: null };
  } catch (error) {
    if (
      error instanceof AuthRejected &&
      (await readSession())?.refresh_token === current.refresh_token
    )
      await writeSession(null);
    return {
      data: { session: null },
      error: error instanceof Error ? error : new Error('Refresh failed'),
    };
  }
}

let inFlight: { token: string; request: ReturnType<typeof rotate> } | undefined;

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
    refreshSession(expectedToken: string) {
      if (inFlight?.token === expectedToken) return inFlight.request;
      const request = withSessionLock(() => rotate(expectedToken)).finally(() => {
        if (inFlight?.request === request) inFlight = undefined;
      });
      inFlight = { token: expectedToken, request };
      return request;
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
