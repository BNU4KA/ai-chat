import { expect, it } from 'vitest';
import { effortAt, heldEffort, pullDistance, pullReveal } from './chat-gestures';

it('reveals the next chat continuously before and beyond the release threshold', () => {
  expect(pullReveal(-20)).toBe(0);
  expect(pullReveal(0)).toBe(0);
  expect(pullReveal(38)).toBeCloseTo(pullReveal(pullDistance) / 2);
  expect(pullReveal(100)).toBeGreaterThan(pullReveal(pullDistance));
  expect(pullReveal(200)).toBeGreaterThan(pullReveal(150));
  expect(pullReveal(500)).toBeLessThan(1);
});

it('limits the track to the available levels and rounds to the nearest stop', () => {
  expect([-20, 0, 45, 80, 110, 150].map((x) => effortAt(x, 120, 4))).toEqual([0, 0, 1, 2, 3, 3]);
  expect(effortAt(96, 120, 2)).toBe(1);
});

it('supports default, discrete vertical steps, and cancellation away from the picker', () => {
  expect(heldEffort(0, 0, 4)).toBe(0);
  expect(heldEffort(5, -42, 4)).toBe(1);
  expect(heldEffort(-10, -85, 4)).toBe(2);
  expect(heldEffort(5, -250, 4)).toBe(3);
  expect(heldEffort(0, 35, 4)).toBeNull();
  expect(heldEffort(-90, -100, 4)).toBeNull();
});
