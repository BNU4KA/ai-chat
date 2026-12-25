import { useEffect, useId, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Path, RadialGradient, Stop } from 'react-native-svg';
import { LARGE_PHOTO } from './attachment';
import { Text } from './locale-ui';
import { useMotionPaused } from './motion';

const lights = [
  { x: 95, y: 121, color: '#417fff' },
  { x: 304, y: 141, color: '#9154ff' },
  { x: 261, y: 339, color: '#eb65b5' },
  { x: 116, y: 302, color: '#24c5dd' },
];
const stars = [
  [28, 72],
  [44, 131],
  [82, 43],
  [108, 78],
  [148, 32],
  [190, 62],
  [237, 49],
  [253, 113],
  [204, 129],
  [71, 108],
  [127, 52],
  [219, 94],
] as const;

export function ImageGeneration() {
  const paused = useMotionPaused();
  const id = useId().replace(/:/g, '');
  const phase = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (paused) return;
    const loop = Animated.loop(
      Animated.timing(phase, {
        toValue: 1,
        duration: 12000,
        easing: Easing.linear,
        useNativeDriver: true,
        isInteraction: false,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [paused, phase]);

  return (
    <View testID="image-generation" style={styles.frame} pointerEvents="none">
      <Animated.View
        style={[
          styles.sky,
          {
            transform: [
              {
                rotate: phase.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }),
              },
            ],
          },
        ]}
      >
        <Svg width="100%" height="100%" viewBox="0 0 400 400">
          <Defs>
            {lights.map(({ color }, i) => (
              <RadialGradient key={color} id={id + i} cx="50%" cy="50%" r="50%">
                <Stop offset="0" stopColor={color} stopOpacity={0.88} />
                <Stop offset="1" stopColor={color} stopOpacity={0} />
              </RadialGradient>
            ))}
          </Defs>
          {lights.map(({ x, y, color }, i) => (
            <Circle key={color} cx={x} cy={y} r={142} fill={`url(#${id}${i})`} />
          ))}
        </Svg>
      </Animated.View>
      <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" viewBox="0 0 280 280">
        <Defs>
          <LinearGradient id={id + 'mist'} x1="0%" y1="0%" x2="0%" y2="100%">
            <Stop offset="0" stopColor="#ffffff" stopOpacity={0.36} />
            <Stop offset="1" stopColor="#d5ddff" stopOpacity={0} />
          </LinearGradient>
        </Defs>
        {stars.map(([x, y], i) => (
          <Circle key={x} cx={x} cy={y} r={i % 3 === 0 ? 1.4 : 0.8} fill="white" opacity={0.65} />
        ))}
        <Path d="M0 176 C88 282 171 163 280 215 V280 H0Z" fill={`url(#${id}mist)`} />
        <Path d="M0 224 C100 144 169 292 280 164 V280 H0Z" fill={`url(#${id}mist)`} />
        <Path d="M0 253 C126 176 199 284 280 214 V280 H0Z" fill={`url(#${id}mist)`} />
      </Svg>
      <Animated.View
        style={{
          transform: [
            {
              scale: phase.interpolate({
                inputRange: [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1],
                outputRange: [1, 0.8, 1, 0.8, 1, 0.8, 1, 0.8, 1],
              }),
            },
          ],
        }}
      >
        <Svg width={52} height={52} viewBox="0 0 52 52">
          <Path
            fill="white"
            d="M22 6 Q24 25 43 27 Q24 29 22 48 Q20 29 1 27 Q20 25 22 6 M42 1 Q43 9 51 10 Q43 11 42 19 Q41 11 33 10 Q41 9 42 1"
          />
        </Svg>
      </Animated.View>
      <Text accessibilityLiveRegion="polite" style={styles.label}>
        Creating image…
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    width: LARGE_PHOTO,
    maxWidth: '100%',
    aspectRatio: 1,
    borderRadius: 16,
    backgroundColor: '#111431',
    overflow: 'hidden',
    alignSelf: 'flex-start',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  sky: { position: 'absolute', width: '144%', height: '144%', top: '-22%', left: '-22%' },
  label: { color: '#ffffff', fontSize: 15, fontWeight: '500' },
});
