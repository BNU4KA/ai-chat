import { useEffect, useState } from 'react';
import { Animated, Easing, Platform, StyleSheet, View } from 'react-native';
import { useMotionPaused } from './motion';
import Svg, { Path } from 'react-native-svg';
import * as SplashScreen from 'expo-splash-screen';

// Android 12+ uses the system animated vector. iOS animates Expo's loading view.
const legacyAndroid = Platform.OS === 'android' && Number(Platform.Version) < 31;

export function LaunchSplash({ ready }: { ready: boolean }) {
  return legacyAndroid ? <LegacySplash ready={ready} /> : <NativeSplash ready={ready} />;
}

function NativeSplash({ ready }: { ready: boolean }) {
  const reduced = useMotionPaused();
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    SplashScreen.setOptions({ fade: !reduced, duration: reduced ? 0 : 160 });
  }, [reduced]);
  useEffect(() => {
    if (ready) {
      SplashScreen.hide();
      return;
    }
    const timer = setTimeout(() => {
      SplashScreen.hide();
      setExpired(true);
    }, 3000);
    return () => clearTimeout(timer);
  }, [ready]);
  // Tell the Android activity when the ready tree has actually mounted.
  return Platform.OS === 'android' && (ready || expired) ? (
    <View nativeID="launch-content-ready" pointerEvents="none" style={StyleSheet.absoluteFill} />
  ) : null;
}

const CYCLE = 860;
const SPARK =
  'M100 0 C112 70 130 88 200 100 C130 112 112 130 100 200 C88 130 70 112 0 100 C70 88 88 70 100 0Z';

function Star({ phase, small = false }: { phase: Animated.Value; small?: boolean }) {
  const inputRange = small ? [0, 0.24, 0.49, 0.7, 0.88, 1] : [0, 0.13, 0.32, 0.54, 0.74, 1];
  const size = small ? 54 : 90;
  const scale = phase.interpolate({ inputRange, outputRange: [1, 1.12, 0.58, 1.17, 0.94, 1] });
  const rotate = phase.interpolate({
    inputRange,
    outputRange: [0, -9, 45, 99, 87, 90].map((angle) => `${small ? -angle : angle}deg`),
  });
  return (
    <Animated.View
      style={[small ? styles.small : styles.large, { transform: [{ scale }, { rotate }] }]}
    >
      <Svg width={size} height={size} viewBox="0 0 200 200">
        <Path d={SPARK} fill="white" />
      </Svg>
    </Animated.View>
  );
}

function LegacySplash({ ready }: { ready: boolean }) {
  const reduced = useMotionPaused();
  const [phase] = useState(() => new Animated.Value(0));
  const [opacity] = useState(() => new Animated.Value(1));
  const [laidOut, setLaidOut] = useState(false);
  const [played, setPlayed] = useState(false);
  const [expired, setExpired] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (done) return;
    const timeout = setTimeout(() => {
      void SplashScreen.hideAsync();
      setExpired(true);
    }, 3000);
    return () => clearTimeout(timeout);
  }, [done]);

  useEffect(() => {
    if (!laidOut || done) return;
    void SplashScreen.hideAsync();
    if (reduced) return;
    const animation = Animated.loop(
      Animated.timing(phase, {
        toValue: 1,
        duration: CYCLE,
        easing: Easing.linear,
        useNativeDriver: true,
        isInteraction: false,
      }),
    );
    animation.start();
    const timer = setTimeout(() => setPlayed(true), CYCLE);
    return () => {
      clearTimeout(timer);
      animation.stop();
    };
  }, [laidOut, done, reduced, phase]);

  const dismiss = expired || (laidOut && ready && (reduced || played));
  useEffect(() => {
    if (!dismiss || done) return;
    const fade = Animated.timing(opacity, {
      toValue: 0,
      duration: reduced ? 0 : 200,
      useNativeDriver: true,
    });
    fade.start(({ finished }) => {
      if (finished) setDone(true);
    });
    return () => fade.stop();
  }, [dismiss, done, opacity, reduced]);

  if (done) return null;
  return (
    <Animated.View
      accessibilityViewIsModal
      onLayout={() => setLaidOut(true)}
      style={[styles.cover, { opacity }]}
    >
      <View style={styles.logo}>
        <Star phase={phase} />
        <Star phase={phase} small />
      </View>
    </Animated.View>
  );
}

// Match the native splash artwork at 160 logical pixels.
const styles = StyleSheet.create({
  cover: {
    ...StyleSheet.absoluteFill,
    backgroundColor: '#000',
    alignItems: 'center',
    justifyContent: 'center',
  },
  logo: { width: 160, height: 160 },
  large: { position: 'absolute', left: 47.5, top: 23.5 },
  small: { position: 'absolute', left: 24.5, top: 83 },
});
