import { onlineManager } from '@tanstack/react-query';

let unavailable = false;
const subscribers = new Set<() => void>();

export function reportConnection(failed: boolean) {
  if (unavailable === failed) return;
  unavailable = failed;
  subscribers.forEach((notify) => notify());
}

export function offline() {
  return !onlineManager.isOnline() ||
    (typeof navigator !== 'undefined' && navigator.onLine === false);
}

export function disconnected() {
  return unavailable || offline();
}

export function watchConnection(notify: () => void) {
  subscribers.add(notify);
  const unsubscribe = onlineManager.subscribe((online) => {
    if (online) unavailable = false;
    notify();
  });
  return () => {
    subscribers.delete(notify);
    unsubscribe();
  };
}
