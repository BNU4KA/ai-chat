import { useCallback, useLayoutEffect, useRef, type ComponentRef } from 'react';
import { Platform, type ScrollView } from 'react-native';
import { motionPaused, watchMotion } from './motion';

export function useThreadScroll(
  thread: string | undefined,
  ready: boolean,
  canFollow: () => boolean,
) {
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const allowed = useRef(canFollow);
  const frame = useRef<number | null>(null);
  const cancel = useCallback(() => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
  }, []);

  useLayoutEffect(() => {
    allowed.current = canFollow;
    if (!canFollow()) cancel();
  });

  const followBottom = useCallback(() => {
    const view = scroll.current;
    if (!view || !allowed.current() || frame.current !== null) return;
    if (Platform.OS !== 'web') {
      view.scrollToEnd({ animated: ready && !motionPaused() });
      return;
    }
    const node = view as unknown as HTMLElement;
    if (!ready || motionPaused()) {
      node.scrollTop = node.scrollHeight;
      return;
    }
    // One moving target for tokens, widgets and dock resizes. Use elapsed time
    // so the response curve is the same at 60 and 120 Hz.
    let previous = performance.now();
    let last = node.scrollTop;
    const step = (now: number) => {
      frame.current = null;
      const y = node.scrollTop;
      const end = node.scrollHeight - node.clientHeight;
      if (!allowed.current() || y < last - 1 || end <= y) return;
      const remaining = (end - y) * Math.exp(-Math.max(0, now - previous) / 48);
      if (remaining < 2 || motionPaused()) {
        node.scrollTop = end;
        return;
      }
      previous = now;
      node.scrollTop = Math.min(end, Math.max(y + 1, end - remaining));
      last = node.scrollTop;
      frame.current = requestAnimationFrame(step);
    };
    if (node.scrollHeight - node.clientHeight > last) frame.current = requestAnimationFrame(step);
  }, [ready]);

  // Land directly on the latest page, even when two cached chats have equal heights.
  useLayoutEffect(() => {
    const view = scroll.current;
    if (!view || !ready) return;
    if (allowed.current()) view.scrollToEnd({ animated: false });
    if (Platform.OS !== 'web')
      return watchMotion(() => {
        if (motionPaused() && allowed.current()) view.scrollToEnd({ animated: false });
      });
    const node = view as unknown as HTMLElement;
    const entrance = thread && !motionPaused()
      ? node.animate?.([{ opacity: 0.35, translate: '0 6px' }, { opacity: 1, translate: '0 0' }],
          { duration: 180, easing: 'cubic-bezier(0.2, 0, 0, 1)' })
      : undefined;
    // Changing the preference should finish a running animation without
    // replaying the entrance or moving a user who has scrolled into history.
    const unsubscribe = watchMotion(() => {
      if (!motionPaused()) return;
      entrance?.cancel();
      if (frame.current !== null) {
        cancel();
        if (allowed.current()) node.scrollTop = node.scrollHeight;
      }
    });
    // Padding under the composer changes the border box, but may leave the
    // content box observed by React Native Web unchanged.
    const resize = new ResizeObserver(followBottom);
    resize.observe(node);
    if (node.firstElementChild) resize.observe(node.firstElementChild, { box: 'border-box' });
    const wheel = (event: WheelEvent) => {
      if (event.deltaY < 0) cancel();
    };
    node.addEventListener('wheel', wheel, { passive: true });
    node.addEventListener('touchstart', cancel, { passive: true });
    return () => {
      cancel();
      unsubscribe();
      resize.disconnect();
      entrance?.cancel();
      node.removeEventListener('wheel', wheel);
      node.removeEventListener('touchstart', cancel);
    };
  }, [thread, ready, cancel, followBottom]);

  const jump = useCallback(() => {
    cancel();
    if (Platform.OS === 'web' && allowed.current()) followBottom();
    else scroll.current?.scrollToEnd({ animated: Platform.OS !== 'web' && !motionPaused() });
  }, [cancel, followBottom]);

  return { scroll, followBottom: Platform.OS === 'web' ? undefined : followBottom, jump };
}
