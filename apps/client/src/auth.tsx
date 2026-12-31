import { clearPendingSends } from './pending-sends';
import { clearComposerDrafts } from './composer-drafts';
import { clearDraftTransfer } from './draft-transfer';
import { clearWidgetState } from './generative-ui/persistence';
import { flushWidgetState } from './generative-ui/persistence-storage';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState, Platform } from 'react-native';
import { supabase, authConfigured, type Session } from './supabase';
import { signInGoogle } from './google-signin';
import { bindAccount } from './account-scope';
import { consumeReturnPath } from './return-path';

type Auth = {
  session: Session | null;
  ready: boolean;
  configured: boolean;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
  signedOut: boolean;
};
const Context = createContext<Auth | null>(null);
export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const previous = useRef<Session | null | undefined>(undefined);
  const [signedOut, setSignedOut] = useState(false);
  useEffect(() => {
    let mounted = true;
    let authEvent = false;
    const update = (next: Session | null) => {
      if (!mounted) return;
      const before = previous.current;
      if (
        before !== undefined &&
        before?.user.id === next?.user.id &&
        before?.access_token === next?.access_token
      )
        return;
      previous.current = next;
      bindAccount(next?.user.id ?? null);
      if (before && before.user.id !== next?.user.id) {
        clearDraftTransfer();
        clearPendingSends(before.user.id);
        clearComposerDrafts(before.user.id);
        clearWidgetState(before.user.id);
        consumeReturnPath();
        setSignedOut(true);
      }
      setSession(next);
      setReady(true);
    };
    void supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!authEvent) update(data.session);
      })
      .catch(() => {
        if (!authEvent) update(null);
      });
    const { data } = supabase.auth.onAuthStateChange((_event, next) => {
      authEvent = true;
      update(next);
    });
    const subscription = AppState.addEventListener('change', (state) => {
      if (Platform.OS !== 'web') {
        flushWidgetState();
        if (state === 'active') supabase.auth.startAutoRefresh();
        else supabase.auth.stopAutoRefresh();
      }
    });
    return () => {
      mounted = false;
      data.subscription.unsubscribe();
      subscription.remove();
    };
  }, []);
  const signOut = async () => {
    if (session) await supabase.auth.signOut(undefined, session.user.id);
  };
  return (
    <Context.Provider
      value={{
        session,
        ready,
        configured: authConfigured,
        signIn: signInGoogle,
        signOut,
        signedOut,
      }}
    >
      {ready && children}
    </Context.Provider>
  );
}
export function useAuth() {
  const value = useContext(Context);
  if (!value) throw new Error('Auth provider missing');
  return value;
}
