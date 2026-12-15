import { expect, it } from 'vitest';
import { sliderScale } from './slider-value';

it('preserves the end stop and visits its nearest lower stop on both platforms', () => {
  const scale = sliderScale(0, 10, 3);
  expect(scale.at(scale.indexOf(9) + 1)).toBe(10);
  expect(scale.at(scale.indexOf(10))).toBe(10);
  expect(scale.at(scale.indexOf(10) - 1)).toBe(9);
  const fractional = sliderScale(0.1, 0.4, 0.1);
  expect(fractional.last).toBe(3);
  expect(fractional.at(2)).toBe(0.3);
});
