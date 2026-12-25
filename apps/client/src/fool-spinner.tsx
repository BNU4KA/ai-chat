import { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Platform,
  StyleSheet,
  View,
  type DimensionValue,
  type ViewStyle,
} from 'react-native';
import { androidType } from './typography';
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
      style={[{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }, style]}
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
          <Path d="M12 3a9 9 0 0 1 9 9" stroke={c.text} strokeWidth={2.2} strokeLinecap="round" />
        </Svg>
      </Animated.View>
    </View>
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

const brainPath =
  'M12 5a3 3 0 0 0-5.9-.7A4 4 0 0 0 3.5 10a4.5 4.5 0 0 0 .7 7.6A4 4 0 0 0 12 18V5a3 3 0 0 1 5.9-.7 4 4 0 0 1 2.6 5.7 4.5 4.5 0 0 1-.7 7.6A4 4 0 0 1 12 18M6.1 4.3Q6 6.6 8 7M17.9 4.3Q18 6.6 16 7M3.5 10Q5 9 6.5 10M20.5 10Q19 9 17.5 10M4.2 17.6Q4 15 7 15M19.8 17.6Q20 15 17 15M12 9Q12 12 9.5 12.5M12 9Q12 12 14.5 12.5';

export function ActivityLabel({ label }: { label: string }) {
  const paused = useMotionPaused();
  const { colors: c } = useTheme();
  const { t } = useLocale();
  const text = t(label);
  const phase = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (Platform.OS === 'web' || paused) return;
    const sweep = Animated.loop(
      Animated.timing(phase, {
        toValue: 1,
        duration: 1800,
        easing: Easing.linear,
        useNativeDriver: true,
        isInteraction: false,
      }),
    );
    sweep.start();
    return () => sweep.stop();
  }, [paused, phase]);

  const nativeMotion = Platform.OS !== 'web' && !paused;
  const brain = label === 'Thinking' && (
    <Animated.View
      testID="thinking-brain"
      aria-hidden
      style={{
        marginLeft: 6,
        opacity: nativeMotion
          ? phase.interpolate({
              inputRange: [0, 0.35, 0.59, 0.87, 1],
              outputRange: [0.7, 0.7, 1, 0.7, 0.7],
            })
          : 0.7,
        transform: nativeMotion
          ? [
              {
                scale: phase.interpolate({
                  inputRange: [0, 0.35, 0.59, 0.87, 1],
                  outputRange: [1, 1, 1.12, 1, 1],
                }),
              },
            ]
          : undefined,
      }}
    >
      <Svg width={18} height={18} viewBox="0 0 24 24">
        <Path
          d={brainPath}
          stroke={c.text}
          strokeWidth={1.7}
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
      </Svg>
    </Animated.View>
  );

  if (!nativeMotion) {
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start' }}>
        <Text
          testID="reply-activity"
          accessibilityLiveRegion="polite"
          translate={false}
          style={{
            alignSelf: 'flex-start',
            fontSize: 14,
            lineHeight: 22,
            color: c.muted,
            ...(Platform.OS === 'web' && !paused ? { '--activity-ink': c.text } : {}),
          }}
        >
          {text}
        </Text>
        {brain}
      </View>
    );
  }

  // Animate opacity on separate native views while announcing the phrase only once.
  const letters = Array.from(text);
  return (
    <View
      testID="reply-activity"
      accessible
      accessibilityLabel={text}
      accessibilityLiveRegion="polite"
      style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' }}
    >
      {letters.map((letter, index) => {
        const peak = 0.18 + (index / letters.length) * 0.56;
        return (
          <Animated.Text
            key={index}
            accessible={false}
            style={[
              androidType,
              {
                fontSize: 14,
                lineHeight: 22,
                color: c.text,
                opacity: phase.interpolate({
                  inputRange: [peak - 0.18, peak, peak + 0.18],
                  outputRange: [0.68, 1, 0.68],
                  extrapolate: 'clamp',
                }),
              },
            ]}
          >
            {letter}
          </Animated.Text>
        );
      })}
      {brain}
    </View>
  );
}

export function ChatThreadSkeleton() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    // Avoid flashing seven animated placeholders on a fast history response.
    const timer = setTimeout(() => setVisible(true), 120);
    return () => clearTimeout(timer);
  }, []);
  return visible ? <ThreadPlaceholders /> : null;
}

function ThreadPlaceholders() {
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
