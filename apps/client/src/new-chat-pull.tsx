import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Platform, StyleSheet, View, type ScrollViewProps } from 'react-native';
import { usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { ChatGptIcon } from './chatgpt-icons';
import { pullDistance, pullReveal } from './chat-gestures';
import { Text } from './locale-ui';
import { haptic, useMotionPaused } from './motion';
import { useTheme } from './theme';

export function useNewChatPull(chatId: string | undefined, onNew: () => void) {
  const reduced = useMotionPaused();
  const reveal = useSharedValue(0);
  const start = useRef<{ x: number; y: number } | null>(null);
  const armed = useRef(false);
  const revision = useRef(0);
  const pending = useRef<(() => void) | null>(null);
  const [phase, setPhase] = useState<'idle' | 'drag' | 'ready' | 'opening'>('idle');
  const [atTop, setAtTop] = useState(true);

  useLayoutEffect(() => {
    start.current = null;
    armed.current = false;
    reveal.value = 0;
    setPhase('idle');
    return () => {
      revision.current++;
      pending.current = null;
      cancelAnimation(reveal);
    };
  }, [chatId, reveal]);

  useLayoutEffect(() => {
    if (reduced && pending.current) {
      cancelAnimation(reveal);
      pending.current();
    }
  }, [reduced, reveal]);

  function begin(x = 0, y = 0) {
    if (phase === 'opening') return;
    revision.current++;
    pending.current = null;
    cancelAnimation(reveal);
    start.current = { x, y };
    armed.current = false;
  }

  function settled(ticket: number, commit: boolean) {
    if (ticket !== revision.current) return;
    revision.current++;
    pending.current = null;
    if (commit) onNew();
    else setPhase('idle');
  }

  function finish(cancel = false) {
    if (!start.current) return;
    start.current = null;
    const commit = !cancel && armed.current && !!chatId;
    const ticket = ++revision.current;
    if (reduced || (!commit && reveal.value === 0)) {
      settled(ticket, commit);
      return;
    }
    if (commit) setPhase('opening');
    pending.current = () => settled(ticket, commit);
    reveal.value = withTiming(
      commit ? 1 : 0,
      {
        duration: commit ? 210 : 170,
        easing: Easing.out(Easing.cubic),
      },
      (done) => {
        if (done) scheduleOnRN(settled, ticket, commit);
      },
    );
  }

  function update(dx: number, dy: number) {
    if (!start.current) return;
    if (Math.abs(dx) > 48 || dy < -4) return finish(true);
    const ready = dy >= pullDistance;
    if (ready && !armed.current) haptic();
    armed.current = ready;
    const next = ready ? 'ready' : 'drag';
    if (phase !== next) setPhase(next);
    reveal.value = pullReveal(dy);
  }

  // Android clamps scroll offsets at zero. Track a downward pan only at the top.
  const pan = usePanGesture({
    enabled: Platform.OS === 'android' && !!chatId && atTop,
    runOnJS: true,
    activeOffsetY: 10,
    failOffsetY: -5,
    failOffsetX: [-24, 24],
    maxPointers: 1,
    onActivate: () => begin(),
    onUpdate: (event) => update(event.translationX, event.translationY),
    onDeactivate: (event) => finish(event.canceled),
  });

  let handlers: ScrollViewProps = {};
  if (chatId && Platform.OS === 'ios') {
    handlers = {
      alwaysBounceVertical: true,
      onScrollBeginDrag: ({ nativeEvent: e }) => {
        if (e.contentOffset.y <= 0) begin();
      },
      onScrollEndDrag: ({ nativeEvent: e }) => {
        update(0, -e.contentOffset.y);
        finish();
      },
    };
  } else if (chatId && Platform.OS === 'web') {
    handlers = {
      onTouchStart: (event) => {
        const { touches } = event.nativeEvent;
        const point = touches[0];
        if (!point || touches.length !== 1) return finish(true);
        if ((event.currentTarget as unknown as HTMLElement).scrollTop <= 0)
          begin(point.pageX, point.pageY);
      },
      onTouchMove: ({ nativeEvent: e }) => {
        const point = e.touches[0];
        if (!start.current || !point || e.touches.length > 1) return finish(true);
        update(point.pageX - start.current.x, point.pageY - start.current.y);
      },
      onTouchCancel: () => finish(true),
      onTouchEnd: () => finish(),
    };
  }
  return {
    handlers,
    pan,
    onScroll(y: number) {
      if (Platform.OS === 'android' && atTop !== y <= 0) setAtTop(y <= 0);
      if (start.current && Platform.OS === 'ios') update(0, -y);
    },
    preview: chatId && phase !== 'idle' ? { reveal, reduced, ready: phase !== 'drag' } : null,
  };
}

export function PullPreview({
  reveal,
  reduced,
  ready,
  top,
  bottom,
  children,
}: {
  reveal: SharedValue<number>;
  reduced: boolean;
  ready: boolean;
  top: number;
  bottom: number;
  children: ReactNode;
}) {
  const { colors } = useTheme();
  const shade = useAnimatedStyle(() => ({
    opacity: reduced ? 0 : reveal.value * (1 - reveal.value) * 0.8,
  }));
  const sheet = useAnimatedStyle(() => ({
    transform: [{ translateY: `${100 * (1 - reveal.value)}%` }],
    borderTopLeftRadius: 28 * (1 - reveal.value),
    borderTopRightRadius: 28 * (1 - reveal.value),
  }));
  const hint = useAnimatedStyle(() => ({
    opacity: reduced ? 1 : Math.min(1, reveal.value * 8, (1 - reveal.value) * 5),
  }));
  return (
    <View
      pointerEvents="none"
      aria-hidden
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[StyleSheet.absoluteFill, { overflow: 'hidden', zIndex: 10 }]}
    >
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: '#000' }, shade]} />
      <Animated.View
        testID="new-chat-preview"
        style={[
          StyleSheet.absoluteFill,
          reduced
            ? { top }
            : [
                {
                  bottom,
                  backgroundColor: colors.background,
                  justifyContent: 'center',
                  paddingTop: top,
                  paddingHorizontal: 12,
                },
                sheet,
              ],
        ]}
      >
        {!reduced && (
          <>
            {children}
            <View
              style={{
                position: 'absolute',
                top: '100%',
                left: 0,
                right: 0,
                height: bottom,
                backgroundColor: colors.background,
              }}
            />
          </>
        )}
        <Animated.View style={[styles.hint, { backgroundColor: colors.surface }, hint]}>
          <ChatGptIcon name="newChat" color={ready ? colors.info : colors.muted} size={16} />
          <Text style={{ color: colors.text, fontSize: 13 }}>
            {ready ? 'Release for new chat' : 'Pull down for a new chat'}
          </Text>
        </Animated.View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  hint: {
    position: 'absolute',
    top: 12,
    alignSelf: 'center',
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
});
