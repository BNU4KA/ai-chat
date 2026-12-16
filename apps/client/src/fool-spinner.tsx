import { useEffect, useRef } from 'react';
import {
  Animated,
  Easing,
  Platform,
  StyleSheet,
  View,
  type DimensionValue,
  type ViewStyle,
} from 'react-native';
import Reanimated, { FadeIn } from 'react-native-reanimated';
import Svg, { Circle, Path } from 'react-native-svg';
import { Text } from './locale-ui';
import { useMotionPaused } from './motion';
import { useTheme } from './theme';
import { useLocale } from './locale';

export function FoolSpinner({
  size = 24,
  label = 'Loading',
  style,
}: {
  size?: number;
  label?: string;
  style?: ViewStyle;
}) {
  const reduced = useMotionPaused();
  const { colors: c } = useTheme();
  const { t } = useLocale();
  const spin = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (Platform.OS === 'web' || reduced) return;
    const animation = Animated.loop(
      Animated.timing(spin, {
        toValue: 1,
        duration: 850,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    animation.start();
    return () => {
      animation.stop();
      spin.setValue(0);
    };
  }, [reduced, spin]);

  const spinnerSize = Math.min(size, 32);

  return (
    <View
      testID="fool-spinner"
      accessibilityRole="progressbar"
      accessibilityLabel={t(label)}
      style={[
        { width: size, height: size, alignItems: 'center', justifyContent: 'center' },
        style,
      ]}
    >
      <Animated.View
        testID="chatgpt-spinner-ring"
        style={
          Platform.OS === 'web'
            ? undefined
            : {
                transform: [
                  {
                    rotate: spin.interpolate({
                      inputRange: [0, 1],
                      outputRange: ['0deg', '360deg'],
                    }),
                  },
                ],
              }
        }
      >
        <Svg width={spinnerSize} height={spinnerSize} viewBox="0 0 24 24" fill="none">
          <Circle cx={12} cy={12} r={9} stroke={c.border} strokeWidth={2.2} />
          <Path
            d="M12 3a9 9 0 0 1 9 9"
            stroke={c.text}
            strokeWidth={2.2}
            strokeLinecap="round"
          />
        </Svg>
      </Animated.View>
    </View>
  );
}

export function ThinkingDot() {
  const reduced = useMotionPaused();
  const { colors: c } = useTheme();
  const scale = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (Platform.OS === 'web' || reduced) return;
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(scale, {
          toValue: 1.28,
          duration: 600,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(scale, {
          toValue: 1,
          duration: 600,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
    );
    animation.start();
    return () => animation.stop();
  }, [reduced, scale]);

  return (
    <Animated.View
      testID="chatgpt-thinking-dot"
      style={{
        width: 12,
        height: 12,
        borderRadius: 6,
        backgroundColor: c.text,
        transform: Platform.OS === 'web' ? undefined : [{ scale }],
      }}
    />
  );
}

const SPARK_PATH =
  'M8 1.15c.4 2.95 1.15 3.9 4.85 6.85-3.7 2.95-4.45 3.9-4.85 6.85-.4-2.95-1.15-3.9-4.85-6.85C6.85 5.05 7.6 4.1 8 1.15Z';

export function AnsweringSpark() {
  const reduced = useMotionPaused();
  const { colors: c } = useTheme();
  const clock = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (Platform.OS === 'web' || reduced) return;
    const animation = Animated.loop(
      Animated.timing(clock, {
        toValue: 1,
        duration: 1350,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    animation.start();
    return () => {
      animation.stop();
      clock.setValue(0);
    };
  }, [clock, reduced]);

  const rotate = clock.interpolate({
    inputRange: [0, 0.38, 0.62, 0.84, 1],
    outputRange: ['0deg', '72deg', '188deg', '300deg', '360deg'],
  });
  const scale = clock.interpolate({
    inputRange: [0, 0.38, 0.62, 0.84, 1],
    outputRange: [0.9, 1.12, 0.74, 1.04, 0.9],
  });
  const opacity = clock.interpolate({
    inputRange: [0, 0.38, 0.62, 0.84, 1],
    outputRange: [0.85, 1, 0.5, 1, 0.85],
  });
  const glint = clock.interpolate({
    inputRange: [0, 0.3, 0.48, 0.62, 1],
    outputRange: [0, 0, 1, 0, 0],
  });
  const glintScale = clock.interpolate({
    inputRange: [0, 0.3, 0.48, 0.62, 1],
    outputRange: [0.4, 0.4, 1, 0.5, 0.4],
  });
  const native = Platform.OS !== 'web' && !reduced;

  return (
    <View
      testID="chat-running-indicator"
      accessibilityRole="progressbar"
      accessibilityLabel="Answering"
      style={sparkStyles.box}
    >
      <Animated.View
        testID="answering-spark"
        style={native ? { opacity, transform: [{ rotate }, { scale }] } : undefined}
      >
        <Svg width={16} height={16} viewBox="0 0 16 16">
          <Path d={SPARK_PATH} fill={c.text} />
        </Svg>
      </Animated.View>
      <Animated.View
        testID="answering-glint"
        style={[
          sparkStyles.glint,
          { backgroundColor: c.text },
          native ? { opacity: glint, transform: [{ scale: glintScale }] } : null,
        ]}
      />
    </View>
  );
}

const sparkStyles = StyleSheet.create({
  box: {
    width: 18,
    height: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  glint: {
    position: 'absolute',
    top: 0,
    right: 0,
    width: 3,
    height: 3,
    borderRadius: 1,
    opacity: 0,
  },
});

const SKELETON_WIDTHS: DimensionValue[] = ['88%', '96%', '62%'];
const SKELETON_ENTERING = FadeIn.duration(240);

export function ThinkingSkeleton() {
  const reduced = useMotionPaused();
  const { colors: c, isDark } = useTheme();
  const pulse = useRef(new Animated.Value(0.55)).current;

  useEffect(() => {
    if (Platform.OS === 'web' || reduced) return;
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 0.95,
          duration: 750,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 0.45,
          duration: 750,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
    );
    animation.start();
    return () => animation.stop();
  }, [pulse, reduced]);

  const webGradient = isDark
    ? 'linear-gradient(90deg, rgba(255,255,255,0.06) 25%, rgba(255,255,255,0.14) 50%, rgba(255,255,255,0.06) 75%)'
    : 'linear-gradient(90deg, rgba(13,13,13,0.06) 25%, rgba(13,13,13,0.12) 50%, rgba(13,13,13,0.06) 75%)';

  return (
    <Reanimated.View
      entering={SKELETON_ENTERING}
      style={{ gap: 10, paddingVertical: 4, maxWidth: 520, width: '100%' }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <ThinkingDot />
        <Text testID="chatgpt-thinking-text" style={{ fontSize: 14, color: c.muted }}>
          Thinking…
        </Text>
      </View>
      <View style={{ gap: 8 }}>
        {SKELETON_WIDTHS.map((width, index) => (
          <Animated.View
            key={index}
            testID="thinking-skeleton-line"
            style={{
              height: 12,
              width,
              borderRadius: 6,
              backgroundColor: isDark ? 'rgba(255,255,255,0.07)' : 'rgba(13,13,13,0.07)',
              opacity: Platform.OS === 'web' ? 1 : pulse,
              ...(Platform.OS === 'web'
                ? ({ backgroundImage: webGradient } as Record<string, unknown>)
                : {}),
            }}
          />
        ))}
      </View>
    </Reanimated.View>
  );
}

export function ChatThreadSkeleton() {
  const { isDark } = useTheme();
  const bg = isDark ? 'rgba(255,255,255,0.07)' : 'rgba(13,13,13,0.07)';
  const webGradient = isDark
    ? 'linear-gradient(90deg, rgba(255,255,255,0.06) 25%, rgba(255,255,255,0.14) 50%, rgba(255,255,255,0.06) 75%)'
    : 'linear-gradient(90deg, rgba(13,13,13,0.06) 25%, rgba(13,13,13,0.12) 50%, rgba(13,13,13,0.06) 75%)';
  const lineStyle = (width: DimensionValue, height = 13, radius = 6) => ({
    height,
    width,
    borderRadius: radius,
    backgroundColor: bg,
    ...(Platform.OS === 'web' ? ({ backgroundImage: webGradient } as Record<string, unknown>) : {}),
  });

  return (
    <View testID="chat-thread-skeleton" style={{ gap: 26, paddingTop: 12 }}>
      <View
        testID="thinking-skeleton-line"
        style={{
          alignSelf: 'flex-end',
          width: '46%',
          maxWidth: 320,
          height: 44,
          borderRadius: 22,
          backgroundColor: bg,
          ...(Platform.OS === 'web'
            ? ({ backgroundImage: webGradient } as Record<string, unknown>)
            : {}),
        }}
      />
      <View style={{ gap: 10, maxWidth: 620 }}>
        <View testID="thinking-skeleton-line" style={lineStyle('92%')} />
        <View testID="thinking-skeleton-line" style={lineStyle('96%')} />
        <View testID="thinking-skeleton-line" style={lineStyle('74%')} />
      </View>
      <View
        testID="thinking-skeleton-line"
        style={{
          alignSelf: 'flex-end',
          width: '34%',
          maxWidth: 240,
          height: 42,
          borderRadius: 22,
          backgroundColor: bg,
          ...(Platform.OS === 'web'
            ? ({ backgroundImage: webGradient } as Record<string, unknown>)
            : {}),
        }}
      />
      <View style={{ gap: 10, maxWidth: 560 }}>
        <View testID="thinking-skeleton-line" style={lineStyle('85%')} />
        <View testID="thinking-skeleton-line" style={lineStyle('58%')} />
      </View>
    </View>
  );
}
