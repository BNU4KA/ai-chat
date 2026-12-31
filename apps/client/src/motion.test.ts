import { afterEach, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({
  Platform: { OS: 'web' },
  AppState: {
    currentState: 'active',
    addEventListener:
      vi.fn<(_: string, callback: (state: string) => void) => { remove: () => void }>(),
  },
  AccessibilityInfo: {
    isReduceMotionEnabled: vi.fn<() => Promise<boolean>>(),
    addEventListener:
      vi.fn<(_: string, callback: (value: boolean) => void) => { remove: () => void }>(),
  },
}));
vi.mock('react-native', () => native);
vi.mock('expo-haptics', () => ({}));
vi.mock('react-native-reanimated', () => ({ useReducedMotion: () => false }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
  vi.resetModules();
});

it('shares a media query and a visibility listener, including when the page loads hidden', async () => {
  native.Platform.OS = 'web';
  const media = Object.assign(new EventTarget(), { matches: false });
  const doc = Object.assign(new EventTarget(), {
    visibilityState: 'hidden',
    documentElement: { toggleAttribute: vi.fn(), removeAttribute: vi.fn() },
  });
  const matchMedia = vi.fn(() => media);
  vi.stubGlobal('window', { matchMedia });
  vi.stubGlobal('document', doc);
  const changes = vi.spyOn(media, 'addEventListener');
  const visibility = vi.spyOn(doc, 'addEventListener');
  const { motionPaused, watchMotion } = await import('./motion');
  const updates: boolean[] = [];
  const stop = watchMotion(() => updates.push(!!motionPaused()));
  const other = vi.fn();
  const unsubscribe = watchMotion(other);
  expect(matchMedia).toHaveBeenCalledOnce();
  expect(changes).toHaveBeenCalledOnce();
  expect(visibility).toHaveBeenCalledOnce();
  doc.visibilityState = 'visible';
  doc.dispatchEvent(new Event('visibilitychange'));
  media.matches = true;
  media.dispatchEvent(new Event('change'));
  unsubscribe();
  media.matches = false;
  media.dispatchEvent(new Event('change'));
  stop();
  doc.visibilityState = 'hidden';
  doc.dispatchEvent(new Event('visibilitychange'));
  media.dispatchEvent(new Event('change'));
  expect(updates).toEqual([true, false, true, false]);
  expect(other).toHaveBeenCalledTimes(2);
  expect(doc.documentElement.removeAttribute).toHaveBeenCalledWith('data-motion-hidden');
});

it('ignores a stale native read and checks again on resume, without leaking listeners', async () => {
  native.Platform.OS = 'ios';
  const { AppState, AccessibilityInfo } = native;
  const remove = vi.fn();
  AppState.addEventListener.mockReturnValue({ remove });
  AccessibilityInfo.addEventListener.mockReturnValue({ remove });
  const initial = Promise.withResolvers<boolean>();
  const resume = Promise.withResolvers<boolean>();
  AccessibilityInfo.isReduceMotionEnabled
    .mockReturnValueOnce(initial.promise)
    .mockReturnValueOnce(resume.promise);
  const { motionPaused, watchMotion } = await import('./motion');
  const stop = watchMotion(vi.fn());
  const preference = AccessibilityInfo.addEventListener.mock.calls[0]![1];
  const state = AppState.addEventListener.mock.calls[0]![1];
  preference(true);
  initial.resolve(false);
  await initial.promise;
  expect(motionPaused()).toBe(true);
  AppState.currentState = 'background';
  state('background');
  preference(false);
  expect(motionPaused()).toBe(true);
  AppState.currentState = 'active';
  state('active');
  expect(motionPaused()).toBe(true);
  resume.resolve(true);
  await resume.promise;
  expect(motionPaused()).toBe(true);
  preference(false);
  expect(motionPaused()).toBe(false);
  stop();
  expect(remove).toHaveBeenCalledTimes(2);
});
