import { ModalBackground } from '../src/modal-panel';
import { disconnected, watchConnection } from '../src/connection';
import { Text } from '../src/locale-ui';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { AppState, Platform, StyleSheet, View } from 'react-native';
import { Stack, usePathname, useRouter, useRootNavigationState, type Href } from 'expo-router';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { QueryClient, QueryClientProvider, focusManager } from '@tanstack/react-query';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import * as SystemUI from 'expo-system-ui';
import { AuthProvider, useAuth } from '../src/auth';
import { ThemeProvider, useTheme } from '../src/theme';
import { Loading } from '../src/ui';
import { ToastHost } from '../src/toast';
import { LocaleProvider } from '../src/locale';
import { WebEffects } from '../src/web-effects';
import { useProfile } from '../src/queries';
import { rememberReturnPath, consumeReturnPath } from '../src/return-path';
import { useVisualViewportFrame } from '../src/visual-viewport';

import { ReducedMotionConfig, ReduceMotion, useReducedMotion } from 'react-native-reanimated';
import { useMotionPaused } from '../src/motion';
import { LaunchSplash } from '../src/launch-splash';

if (Platform.OS !== 'web') void SplashScreen.preventAutoHideAsync();

// Reanimated captures the system setting on launch. Apply a single override
// for all layout/entry transitions without subscribing every history row.
function MotionPolicy() {
  const initial = useReducedMotion();
  const paused = useMotionPaused();
  return paused === initial ? null : (
    <ReducedMotionConfig mode={paused ? ReduceMotion.Always : ReduceMotion.Never} />
  );
}

function Navigation() {
  const paused = useMotionPaused(Platform.OS !== 'web');
  const { session, ready, signedOut } = useAuth();
  const offline = useSyncExternalStore(watchConnection, disconnected, () => false);
  const path = usePathname();
  const { colors, isDark, ready: themeReady, setChoice } = useTheme();
  const router = useRouter();
  const navigation = useRootNavigationState();
  const profile = useProfile(!!session);
  const isPublic = path === '/sign-in' || path === '/auth/callback';
  const profileSettled = !session || !profile.isPending;
  const launchReady = themeReady && ready && profileSettled;
  const profileTheme = profile.data?.theme;
  useVisualViewportFrame();

  useEffect(() => {
    if (profileTheme) setChoice(profileTheme);
  }, [profileTheme, setChoice]);
  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(colors.background);
  }, [colors.background]);
  useEffect(() => {
    const s = AppState.addEventListener('change', (state) =>
      focusManager.setFocused(state === 'active'),
    );
    return () => s.remove();
  }, []);
  useEffect(() => {
    if (!ready || !navigation?.key) return;
    if (!session && !isPublic) {
      if (!signedOut) rememberReturnPath(path);
      router.replace('/sign-in');
    } else if (session && path === '/sign-in') router.replace((consumeReturnPath() ?? '/') as Href);
  }, [ready, session, signedOut, isPublic, path, router, navigation?.key]);
  return (
    <SafeAreaProvider>
      <View style={[styles.fill, { backgroundColor: colors.background }]}>
        <WebEffects />
        <StatusBar style={isDark ? 'light' : 'dark'} />
        <ModalBackground>
          <Stack
            key={session?.user.id ?? 'anonymous'}
            screenOptions={{
              headerShown: false,
              contentStyle: { backgroundColor: colors.background },
              animation: Platform.OS === 'web' || paused ? 'none' : 'default',
            }}
          >
            <Stack.Screen
              name="index"
              options={({ route }) => {
                const transition = (route.params as { transition?: string } | undefined)
                  ?.transition;
                return transition === 'instant' ? { animation: 'none' } : {};
              }}
            />
          </Stack>
        </ModalBackground>
        {offline && <Text accessibilityRole="alert" style={{
          backgroundColor: colors.raised, color: colors.text, padding: 8, textAlign: 'center',
        }}>Connection unavailable. Check your network.</Text>}
        <ToastHost />
        {themeReady && (!ready || (!session && !isPublic)) && (
          <View style={StyleSheet.absoluteFill}>
            <Loading />
          </View>
        )}
        {Platform.OS !== 'web' && <LaunchSplash ready={launchReady} />}
      </View>
    </SafeAreaProvider>
  );
}

function AccountCache() {
  const [cache] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { retry: 1, staleTime: 3000, refetchOnWindowFocus: true },
          mutations: { retry: false },
        },
      }),
  );
  useEffect(() => () => cache.clear(), [cache]);
  return (
    <QueryClientProvider client={cache}>
      <LocaleProvider>
        <Navigation />
      </LocaleProvider>
    </QueryClientProvider>
  );
}

function AccountNavigation() {
  const { session } = useAuth();
  return <AccountCache key={session?.user.id ?? 'anonymous'} />;
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={styles.fill}>
      <KeyboardProvider>
        <MotionPolicy />
        <ThemeProvider>
          <AuthProvider>
            <AccountNavigation />
          </AuthProvider>
        </ThemeProvider>
      </KeyboardProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
