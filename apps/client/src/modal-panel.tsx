import { BlurTargetView, BlurView } from 'expo-blur';
import {
  createContext,
  useContext,
  useLayoutEffect,
  useMemo,
  useState,
  useRef,
  type ReactNode,
  type ComponentRef,
  type RefObject,
} from 'react';
import {
  Animated,
  Easing,
  KeyboardAvoidingView,
  Modal,
  PanResponder,
  Platform,
  StyleSheet,
  View,
  useWindowDimensions,
  type ViewProps,
  type ViewStyle,
} from 'react-native';
import { useMotionPaused } from './motion';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Pressable } from './locale-ui';
import { useTheme } from './theme';
import { ui } from './ui-tokens';
import { usePanelFocus } from './overlay-focus';

const Target = createContext<RefObject<ComponentRef<typeof View> | null> | undefined>(undefined);

export function ModalBackground({ children }: { children: ReactNode }) {
  const target = useRef<ComponentRef<typeof View>>(null);
  if (Platform.OS !== 'android') return children;
  return (
    <Target.Provider value={target}>
      <BlurTargetView ref={target} style={{ flex: 1 }}>
        {children}
      </BlurTargetView>
    </Target.Provider>
  );
}

export function ModalPanel({
  visible,
  close,
  children,
  testID,
  closeLabel = 'Close dialog',
  onDismiss,
  onHidden,
  tall,
  desktopStyle,
  padding = 0,
  gap = 0,
}: {
  visible: boolean;
  close: () => void;
  children: ReactNode;
  testID?: string;
  closeLabel?: string;
  onDismiss?: () => void;
  onHidden?: () => void;
  tall?: boolean;
  desktopStyle?: ViewStyle;
  padding?: number;
  gap?: number;
}) {
  const { colors: c, isDark } = useTheme();
  const target = useContext(Target);
  const inset = useSafeAreaInsets();
  const sheet = useWindowDimensions().width < ui.desktop;
  const reduced = useMotionPaused();
  const progress = useRef(new Animated.Value(0)).current;
  const drag = useRef(new Animated.Value(0)).current;
  const [present, setPresent] = useState(visible);
  const panel = useRef<ComponentRef<typeof View>>(null);
  usePanelFocus(panel, visible);
  // Preserve the last contents and anchor while the parent clears its selection.
  const last = useRef({ children: visible ? children : null, desktopStyle });
  const hidden = useRef(onHidden);
  useLayoutEffect(() => {
    hidden.current = onHidden;
    if (visible) last.current = { children, desktopStyle };
  });
  const showing = visible || present;
  useLayoutEffect(() => {
    if (!showing) return;
    if (visible) {
      setPresent(true);
      drag.setValue(0);
    }
    const finish = () => {
      if (!visible) {
        last.current = { children: null, desktopStyle: undefined };
        setPresent(false);
        hidden.current?.();
      }
    };
    if (reduced) {
      progress.setValue(visible ? 1 : 0);
      finish();
      return;
    }
    const animation = Animated.timing(progress, {
      toValue: visible ? 1 : 0,
      duration: visible ? ui.motion.enter : ui.motion.exit,
      easing: visible ? Easing.out(Easing.cubic) : Easing.in(Easing.quad),
      useNativeDriver: true,
    });
    animation.start(({ finished }) => {
      if (finished) finish();
    });
    return () => animation.stop();
  }, [visible, showing, progress, drag, reduced]);

  const translateY = useMemo(() => {
    const offset = progress.interpolate({
      inputRange: [0, 1],
      outputRange: [sheet ? 96 : 10, 0],
    });
    return sheet ? Animated.add(offset, drag) : offset;
  }, [sheet, drag, progress]);
  // The iOS picker relies on the native dismissal callback.
  if (!showing && !onDismiss) return null;

  return (
    <Modal
      visible={showing}
      transparent
      animationType="none"
      presentationStyle="overFullScreen"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={visible ? close : undefined}
      onDismiss={onDismiss}
    >
      <KeyboardAvoidingView
        pointerEvents={visible ? 'auto' : 'none'}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1, paddingTop: sheet ? inset.top : 0 }}
      >
        <Animated.View style={[StyleSheet.absoluteFill, { opacity: progress }]}>
          {Platform.OS !== 'web' && (
            <BlurView
              pointerEvents="none"
              intensity={32}
              blurReductionFactor={1.5}
              tint={isDark ? 'dark' : 'light'}
              blurTarget={target}
              blurMethod="dimezisBlurViewSdk31Plus"
              style={StyleSheet.absoluteFill}
            />
          )}
          <Pressable
            testID="modal-backdrop"
            accessibilityLabel={closeLabel}
            onPress={close}
            style={[
              StyleSheet.absoluteFill,
              {
                backgroundColor: isDark ? 'rgba(0,0,0,0.48)' : 'rgba(0,0,0,0.32)',
                ...(Platform.OS === 'web'
                  ? { backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)' }
                  : {}),
              },
            ]}
          />
        </Animated.View>
        <View
          pointerEvents="box-none"
          style={{
            flex: 1,
            justifyContent: sheet ? 'flex-end' : 'center',
            alignItems: 'center',
            padding: sheet ? 0 : 16,
          }}
        >
          <Animated.View
            ref={panel}
            testID={testID}
            accessibilityViewIsModal
            onAccessibilityEscape={close}
            style={[
              {
                width: '100%',
                backgroundColor: c.surface,
                borderColor: c.border,
                overflow: 'hidden',
                padding,
                gap,
                opacity: progress,
                transform: [{ translateY }],
              },
              sheet
                ? {
                    maxHeight: '94%',
                    height: tall ? '94%' : undefined,
                    borderTopLeftRadius: ui.radius.sheet,
                    borderTopRightRadius: ui.radius.sheet,
                    borderTopWidth: StyleSheet.hairlineWidth,
                    paddingTop: ui.gap.page,
                    paddingBottom: Math.max(inset.bottom, padding, 16),
                    paddingLeft: padding + inset.left,
                    paddingRight: padding + inset.right,
                  }
                : {
                    maxWidth: 480,
                    maxHeight: '88%',
                    borderRadius: ui.radius.sheet,
                    borderWidth: 1,
                    ...(Platform.OS === 'web' ? { boxShadow: ui.floatingShadow } : {}),
                    ...(visible ? desktopStyle : last.current.desktopStyle),
                  },
            ]}
          >
            {showing && (visible ? children : last.current.children)}
            {sheet && showing && (
              <SheetGrip drag={drag} reduced={reduced} close={close} mayVeto={!!onHidden} />
            )}
          </Animated.View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

// Only the grip owns this gesture. Lists and text selection keep their responders.
function SheetGrip({
  drag,
  reduced,
  close,
  mayVeto,
}: {
  drag: Animated.Value;
  reduced: boolean;
  close: () => void;
  mayVeto: boolean;
}) {
  const { colors: c } = useTheme();
  const pointer = useRef<{ id: number; y: number } | null>(null);
  const current = useRef(close);
  useLayoutEffect(() => {
    current.current = close;
  });
  const handlers = useMemo<ViewProps>(() => {
    const move = (dy: number) => {
      if (!reduced) drag.setValue(Math.max(0, dy));
    };
    const reset = () => {
      pointer.current = null;
      if (!reduced)
        Animated.timing(drag, {
          toValue: 0,
          duration: ui.motion.feedback,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }).start();
    };
    const release = (dy: number, vy = 0) => {
      if (dy >= 80 || (dy > 20 && vy > 0.7)) {
        current.current();
        if (!mayVeto) return;
      }
      reset();
    };
    if (Platform.OS === 'web')
      return {
        onPointerDown({ nativeEvent: e, currentTarget }) {
          if (!e.isPrimary || e.button !== 0) return;
          if (currentTarget instanceof HTMLElement) currentTarget.setPointerCapture(e.pointerId);
          pointer.current = { id: e.pointerId, y: e.clientY };
        },
        onPointerMove({ nativeEvent: e }) {
          if (pointer.current?.id === e.pointerId) move(e.clientY - pointer.current.y);
        },
        onPointerUp({ nativeEvent: e }) {
          const start = pointer.current;
          if (start?.id !== e.pointerId) return;
          pointer.current = null;
          release(e.clientY - start.y);
        },
        onPointerCancel: reset,
      };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderMove: (_, { dy }) => move(dy),
      onPanResponderRelease: (_, { dy, vy }) => release(dy, vy),
      onPanResponderTerminate: reset,
    }).panHandlers;
  }, [drag, reduced, mayVeto]);
  return (
    <View
      testID="sheet-grip"
      {...handlers}
      style={{
        position: 'absolute',
        top: 0,
        alignSelf: 'center',
        width: 124,
        height: 32,
        alignItems: 'center',
        justifyContent: 'center',
        ...(Platform.OS === 'web' ? { touchAction: 'none' as const } : {}),
      }}
    >
      <View
        style={{ width: 36, height: 4, borderRadius: 2, backgroundColor: c.muted, opacity: 0.45 }}
      />
    </View>
  );
}
