import { useCallback, useMemo, type ChangeEvent } from 'react';
import { useTheme } from '../../theme';
import { sliderScale, type SliderProps } from './slider-value';

const style = { width: '100%', minHeight: 44, margin: 0 };

export function WidgetSlider({ label, min, max, step, value, onChange }: SliderProps) {
  const { colors, isDark } = useTheme();
  const scale = useMemo(() => sliderScale(min, max, step), [min, max, step]);
  const change = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      onChange(scale.at(event.currentTarget.valueAsNumber));
    },
    [scale, onChange],
  );
  return (
    <input
      type="range"
      aria-label={label}
      aria-valuetext={String(value)}
      min={0}
      max={scale.last}
      step={1}
      value={scale.indexOf(value)}
      onChange={change}
      style={{
        ...style,
        cursor: 'pointer',
        accentColor: colors.accent,
        colorScheme: isDark ? 'dark' : 'light',
        borderRadius: 12,
      }}
    />
  );
}
