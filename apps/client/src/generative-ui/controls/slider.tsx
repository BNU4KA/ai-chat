import { useCallback, useMemo, useState } from 'react';
import {
  StyleSheet,
  View,
  type AccessibilityActionEvent,
  type GestureResponderEvent,
  type LayoutChangeEvent,
} from 'react-native';
import { useTheme } from '../../theme';
import { sliderScale, type SliderProps } from './slider-value';

const actions = [{ name: 'increment' }, { name: 'decrement' }] as const;
const acceptTouch = () => true;

export function WidgetSlider({ label, min, max, step, value, onChange }: SliderProps) {
  const { colors } = useTheme();
  const [width, setWidth] = useState(0);
  const scale = useMemo(() => sliderScale(min, max, step), [min, max, step]);
  const index = scale.indexOf(value);
  const onLayout = useCallback(
    (event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width),
    [],
  );
  const touch = useCallback(
    (event: GestureResponderEvent) => {
      if (width > 0)
        onChange(scale.at(Math.round((scale.last * event.nativeEvent.locationX) / width)));
    },
    [scale, onChange, width],
  );
  const adjust = useCallback(
    (event: AccessibilityActionEvent) => {
      if (event.nativeEvent.actionName === 'increment') onChange(scale.at(index + 1));
      if (event.nativeEvent.actionName === 'decrement') onChange(scale.at(index - 1));
    },
    [scale, index, onChange],
  );
  const progress = (index / scale.last) * width;
  return (
    <View
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ min, max, now: value, text: String(value) }}
      accessibilityActions={actions}
      onAccessibilityAction={adjust}
      onLayout={onLayout}
      onStartShouldSetResponder={acceptTouch}
      onResponderGrant={touch}
      onResponderMove={touch}
      style={styles.target}
    >
      <View pointerEvents="none" style={[styles.track, { backgroundColor: colors.border }]} />
      <View
        pointerEvents="none"
        style={[styles.track, styles.progress, { width: progress, backgroundColor: colors.accent }]}
      />
      <View
        pointerEvents="none"
        style={[
          styles.thumb,
          { left: Math.max(0, Math.min(width - 18, progress - 9)), backgroundColor: colors.accent },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  target: { height: 44, justifyContent: 'center' },
  track: { height: 4, borderRadius: 2 },
  progress: { position: 'absolute', left: 0 },
  thumb: { position: 'absolute', width: 18, height: 18, borderRadius: 9 },
});
