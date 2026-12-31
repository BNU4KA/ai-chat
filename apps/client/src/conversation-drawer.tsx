import { memo, startTransition, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { BackHandler, Platform, StyleSheet, View, useWindowDimensions } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { Pressable } from './locale-ui';
import { useLocale } from './locale';
import { useMotionPaused } from './motion';
import { ownsKeyboard, usePanelFocus } from './overlay-focus';

export interface ConversationDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}

const DURATION = 240;
const EASING = Easing.bezier(0.2, 0, 0, 1);
const FLING_VELOCITY = 450;

// Keep the outgoing list still while the selected chat is being mounted.
const DrawerContents = memo(
  function DrawerContents({ children }: { children: ReactNode; closing: boolean }) {
    return children;
  },
  (_, next) => next.closing,
);

export function ConversationDrawer({ open, onOpenChange, children }: ConversationDrawerProps) {
  const { width } = useWindowDimensions();
  const panelWidth = Math.min(300, width - 48);
  const reduced = useMotionPaused();
  const duration = reduced ? 0 : DURATION;
  const progress = useSharedValue(open ? 1 : 0);
  const start = useSharedValue(0);
  const [mounted, setMounted] = useState(open);
  const [prepared, setPrepared] = useState(false);
  const background = useDeferredValue(children);
  const { t } = useLocale();
  const root = useRef<ComponentRef<typeof View>>(null);
  const panel = useRef<ComponentRef<typeof View>>(null);
  usePanelFocus(panel, open);

  useEffect(() => {
    // Pre-render the first page after initial navigation, outside the tap handler.
    const timer = setTimeout(() => startTransition(() => setPrepared(true)), 350);
    return () => clearTimeout(timer);
  }, []);

  useLayoutEffect(() => {
    if (!duration) {
      progress.value = open ? 1 : 0;
      setMounted(open);
      return;
    }
    if (open) setMounted(true);
    progress.value = withTiming(open ? 1 : 0, { duration, easing: EASING }, (finished) => {
      if (finished && !open) scheduleOnRN(setMounted, false);
    });
  }, [open, duration, progress]);

  useLayoutEffect(() => {
    if (Platform.OS !== 'web') {
      if (!open) return;
      const back = BackHandler.addEventListener('hardwareBackPress', () => {
        onOpenChange(false);
        return true;
      });
      return () => back.remove();
    }
    const layer = root.current as unknown as HTMLElement;
    const content = panel.current as unknown as HTMLElement;
    // Keep a pre-rendered or exiting list out of the tab order. The separate
    // swipe target must still accept gestures while the drawer is closed.
    content.inert = !open;
    if (!open || !layer.parentElement) return;
    const opener = layer.parentElement.querySelector<HTMLElement>('[data-testid="history-trigger"]');
    const previous = document.activeElement;
    const restore = previous instanceof HTMLElement && previous !== document.body ? previous : opener;
    const behind = Array.from(layer.parentElement.children).filter(
      (item): item is HTMLElement => item !== layer && item instanceof HTMLElement && !item.inert,
    );
    for (const item of behind) item.inert = true;
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || !ownsKeyboard(content)) return;
      event.preventDefault();
      event.stopPropagation();
      onOpenChange(false);
    };
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('keydown', key);
      for (const item of behind) item.inert = false;
      // React restores the previously focused element during the mutation
      // phase. Wait until the exiting panel is inert before returning focus.
      queueMicrotask(() => {
        if (layer.isConnected && !content.inert) return;
        if (restore?.isConnected && (layer.contains(document.activeElement) || document.activeElement === document.body))
          restore.focus({ preventScroll: true });
      });
    };
  }, [open, onOpenChange]);

  const panConfig = useMemo(() => ({
    activeOffsetX: [-12, 12] as [number, number],
    failOffsetY: [-16, 16] as [number, number],
    onActivate: () => {
      'worklet';
      start.value = progress.value;
      scheduleOnRN(setMounted, true);
    },
    onUpdate: (event: { translationX: number }) => {
      'worklet';
      progress.value = Math.min(1, Math.max(0, start.value + event.translationX / panelWidth));
    },
    onDeactivate: (event: { velocityX: number }) => {
      'worklet';
      const next =
        event.velocityX > FLING_VELOCITY ||
        (event.velocityX > -FLING_VELOCITY && progress.value > 0.5);
      // A changed target is animated by the open effect. Only settle a
      // cancelled swipe here, otherwise two timing curves start in succession.
      if (next !== open) {
        scheduleOnRN(onOpenChange, next);
        return;
      }
      progress.value = withTiming(next ? 1 : 0, { duration, easing: EASING }, (finished) => {
        if (finished && !next) scheduleOnRN(setMounted, false);
      });
    },
  }), [duration, onOpenChange, open, panelWidth, progress, start]);
  const edgePan = usePanGesture(panConfig);
  const panelPan = usePanGesture(panConfig);

  const shown = open || mounted;
  const panelStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: (progress.value - 1) * panelWidth }],
  }));
  const backdropStyle = useAnimatedStyle(() => ({
    opacity: progress.value,
  }));

  return (
    <View ref={root} pointerEvents="box-none" style={styles.root} collapsable={false}>
      {!open && (
        <GestureDetector gesture={edgePan}>
          <View testID="sidebar-edge-swipe" style={styles.edge} />
        </GestureDetector>
      )}
      <Animated.View pointerEvents={open ? 'auto' : 'none'} style={[styles.backdrop, !shown && styles.hidden, backdropStyle]}>
        <Pressable
          testID="drawer-backdrop"
          tabIndex={-1}
          disabled={!open}
          accessibilityRole="button"
          accessibilityLabel="Dismiss conversation history"
          onPress={() => onOpenChange(false)}
          style={styles.fill}
        />
      </Animated.View>
      <GestureDetector gesture={panelPan}>
        <Animated.View
          ref={panel}
          testID="drawer-panel"
          role="dialog"
          aria-modal={open}
          accessibilityLabel={t('Conversation history')}
          onAccessibilityEscape={() => onOpenChange(false)}
          accessibilityViewIsModal={open}
          accessibilityElementsHidden={!open}
          importantForAccessibility={open ? 'auto' : 'no-hide-descendants'}
          style={[styles.panel, { width: panelWidth }, !shown && styles.hidden, panelStyle]}
        >
          {(shown || prepared) && (
            <DrawerContents closing={!open && mounted}>
              {shown ? children : background}
            </DrawerContents>
          )}
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { ...StyleSheet.absoluteFill, zIndex: 80 },
  fill: { flex: 1 },
  hidden: { display: 'none' },
  edge: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 24, zIndex: 40 },
  backdrop: {
    ...StyleSheet.absoluteFill,
    zIndex: 45,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
  },
  panel: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    zIndex: 50,
    boxShadow: '6px 0 20px rgba(0, 0, 0, 0.22)',
  },
});
