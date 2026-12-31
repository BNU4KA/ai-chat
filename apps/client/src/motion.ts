import { useSyncExternalStore } from 'react';
import { AccessibilityInfo, AppState, Platform } from 'react-native';
import * as Haptics from 'expo-haptics';
import { useReducedMotion } from 'react-native-reanimated';

const media =
  Platform.OS === 'web' && typeof window !== 'undefined'
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : undefined;
const listeners = new Set<() => void>();
let stopWatching: (() => void) | undefined;
let nativeReduced: boolean | undefined;
let resuming = false;

export function motionPaused() {
  if (Platform.OS === 'web')
    return !media || media.matches || document.visibilityState === 'hidden';
  if (resuming || (AppState.currentState != null && AppState.currentState !== 'active')) return true;
  return nativeReduced;
}

function listen() {
  const notify = () => listeners.forEach((listener) => listener());
  if (Platform.OS === 'web' && !media) return () => {};
  if (media) {
    const visibility = () => {
      document.documentElement.toggleAttribute(
        'data-motion-hidden',
        document.visibilityState === 'hidden',
      );
      notify();
    };
    media.addEventListener('change', notify);
    document.addEventListener('visibilitychange', visibility);
    visibility();
    return () => {
      media.removeEventListener('change', notify);
      document.removeEventListener('visibilitychange', visibility);
      document.documentElement.removeAttribute('data-motion-hidden');
    };
  }
  // An older async read must never undo a newer accessibility event, including
  // when the user changes the setting in another app and then returns.
  let revision = 0;
  const setReduced = (value: boolean) => {
    revision++;
    resuming = false;
    nativeReduced = value;
    notify();
  };
  const refresh = () => {
    const ticket = ++revision;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => {
        if (ticket === revision) setReduced(value);
      })
      .catch(() => {
        if (ticket !== revision || !resuming) return;
        resuming = false;
        notify();
      });
  };
  const preference = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
  const state = AppState.addEventListener('change', (next) => {
    if (next === 'active') {
      resuming = true;
      refresh();
    }
    notify();
  });
  refresh();
  return () => {
    revision++;
    resuming = false;
    preference.remove();
    state.remove();
  };
}

export function watchMotion(notify: () => void) {
  listeners.add(notify);
  if (listeners.size === 1) stopWatching = listen();
  return () => {
    listeners.delete(notify);
    if (!listeners.size) {
      stopWatching?.();
      stopWatching = undefined;
    }
  };
}

const inactive = () => true;
const skip = () => () => {};

export function useMotionPaused(enabled = true) {
  // Reanimated exposes the launch-time value synchronously. Use it only until
  // the first native read completes. Static content needs no subscription.
  const initial = useReducedMotion();
  return (
    useSyncExternalStore(
      enabled ? watchMotion : skip,
      enabled ? motionPaused : inactive,
      inactive,
    ) ?? initial
  );
}

export function haptic() {
  if (Platform.OS !== 'ios' && Platform.OS !== 'android') return;
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
}
