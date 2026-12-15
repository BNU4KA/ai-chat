import { useCallback, useMemo, type ChangeEvent } from 'react';
import { sliderScale, type SliderProps } from './slider-value';

const style = { width: '100%', minHeight: 36 };

export function WidgetSlider({ label, min, max, step, value, onChange }: SliderProps) {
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
      style={style}
    />
  );
}
