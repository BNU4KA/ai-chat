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

function notify(session: Session | null) {
  for (const listener of listeners) listener(session);
}

async function writeSession(session: Session | null) {
  if (session) await sessionStorage.setItem(storageKey, JSON.stringify(session));
  else await sessionStorage.removeItem(storageKey);
  notify(session);
}

class AuthRejected extends Error {}

async function postAuth(path: string, body: unknown, signal?: AbortSignal) {
  const response = await fetch(`${apiUrl}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  const payload = (await response.json().catch(() => null)) as {
    data?: Session;
    error?: { message?: string };
  } | null;
  if (response.status === 401) throw new AuthRejected('Sign in again');
  if (!response.ok || !payload?.data) throw new Error(payload?.error?.message ?? 'Sign in again');
  return payload.data;
}

// Only local reads and writes hold this lock. Login and logout must be able
// to supersede a slow refresh in another window.
let localLock = Promise.resolve();
function withSessionLock<T>(work: () => Promise<T>): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.locks)
    return navigator.locks.request(storageKey, work);
  const pending = localLock.then(work);
  localLock = pending.then(
    () => undefined,
    () => undefined,
  );
  return pending;
}

function revoke(refreshToken: string) {
  return fetch(`${apiUrl}/v1/auth/logout`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ refresh_token: refreshToken }),
  }).catch(() => undefined);
}

async function rotate(expectedToken: string) {
  const current = await readSession();
  const changed = { data: { session: null }, error: new Error('Session changed') };
  if (!current) return changed;
  if (current.access_token !== expectedToken) return { data: { session: current }, error: null };
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    const session = await postAuth(
      '/v1/auth/refresh',
      { refresh_token: current.refresh_token },
      controller.signal,
    );
    if (session.user.id !== current.user.id) return changed;
    const saved = await withSessionLock(async () => {
      const stored = await readSession();
      if (stored?.refresh_token !== current.refresh_token) {
        // Logout may have revoked the old token after the server rotated it.
        if (
          stored?.refresh_token !== session.refresh_token &&
          session.refresh_token !== current.refresh_token
        )
          void revoke(session.refresh_token);
        return false;
      }
      await writeSession(session);
      return true;
    });
    return saved ? { data: { session }, error: null } : changed;
  } catch (error) {
    if (error instanceof AuthRejected)
      await withSessionLock(async () => {
        if ((await readSession())?.refresh_token === current.refresh_token)
          await writeSession(null);
      });
    return {
      data: { session: null },
      error: error instanceof Error ? error : new Error('Refresh failed'),
    };
  } finally {
    clearTimeout(timeout);
  }
}

// Each refresh token is single-use. The second tab re-reads the result after
// the first finishes, without blocking changes to the account itself.
function refresh(expectedToken: string) {
  if (typeof navigator !== 'undefined' && navigator.locks)
    return navigator.locks.request(storageKey + '-refresh', () => rotate(expectedToken));
  return rotate(expectedToken);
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
      // Re-read storage instead of applying an old event queued in a background tab.
      const sync = () => {
        try {
          wrapped(parseSession(window.localStorage.getItem(storageKey)));
        } catch {
          wrapped(null);
        }
      };
      const storage = (event: StorageEvent) => {
        if (event.key === storageKey || event.key === null) sync();
      };
      const web = typeof document !== 'undefined' && typeof window !== 'undefined';
      if (web) {
        window.addEventListener('storage', storage);
        window.addEventListener('pageshow', sync);
        window.addEventListener('focus', sync);
      }
      function unsubscribe() {
        listeners.delete(wrapped);
        if (web) {
          window.removeEventListener('storage', storage);
          window.removeEventListener('pageshow', sync);
          window.removeEventListener('focus', sync);
        }
      }
      return { data: { subscription: { unsubscribe } } };
    },
    refreshSession(expectedToken: string) {
      if (inFlight?.token === expectedToken) return inFlight.request;
      const request = refresh(expectedToken).finally(() => {
        if (inFlight?.request === request) inFlight = undefined;
      });
      inFlight = { token: expectedToken, request };
      return request;
    },
    async signOut(expectedToken?: string, expectedOwner?: string) {
      const current = await withSessionLock(async () => {
        const stored = await readSession();
        if (expectedToken && stored?.access_token !== expectedToken) return;
        if (expectedOwner && stored?.user.id !== expectedOwner) return;
        if ((await readSession())?.access_token === stored?.access_token) await writeSession(null);
        return stored;
      });
      if (current) await revoke(current.refresh_token);
    },
    async exchangeLoginCode(loginCode: string) {
      const session = await postAuth('/v1/auth/session', { login_code: loginCode });
      await withSessionLock(() => writeSession(session));
    },
    async signInWithIdToken(idToken: string) {
      const session = await postAuth('/v1/auth/google/id-token', { id_token: idToken });
      await withSessionLock(() => writeSession(session));
    },
    startAutoRefresh() {},
    stopAutoRefresh() {},
  },
};
