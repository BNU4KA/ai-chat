export interface SliderProps {
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (value: number) => void;
}

export function sliderScale(min: number, max: number, step: number) {
  const steps = (max - min) / step;
  const last = Math.max(1, Math.ceil(Number(steps.toPrecision(15))));
  const at = (index: number) =>
    index <= 0
      ? min
      : index >= last
        ? max
        : Math.min(max, Number((min + index * step).toPrecision(15)));
  const indexOf = (value: number) => {
    const index = Math.max(0, Math.min(last - 1, Math.round((value - min) / step)));
    return value >= max || max - value < Math.abs(value - at(index)) ? last : index;
  };
  return { last, at, indexOf };
}
