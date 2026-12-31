import { expect, it } from 'vitest';
import { revealFrame, revealInterval, splitStreamTail } from './smooth-text';

it('paces bursts, accelerates on completion and never splits an emoji pair', () => {
  const text = 'a😀b';
  expect(revealFrame(1, text, 16, true)).toBe(3);
  expect(revealFrame(100, text, 16, false)).toBe(text.length);
  const burst = 'x'.repeat(1000);
  expect(revealFrame(0, burst, 16, true)).toBeLessThan(revealFrame(0, burst, 16, false));
  let shown = 0;
  for (let frame = 0; frame < 20; frame++) shown = revealFrame(shown, burst, 16, false);
  expect(shown).toBe(burst.length);
});

it('isolates the newest word without changing the streamed text', () => {
  expect(splitStreamTail('A smooth response ')).toEqual(['A smooth ', 'response ']);
  expect(splitStreamTail('Привет')).toEqual(['', 'Привет']);
  expect(splitStreamTail('これはとても長い日本語の文章です')).toEqual([
    'これはと',
    'ても長い日本語の文章です',
  ]);
  expect(splitStreamTail('')).toEqual(['', '']);
  const emoji = '🍃'.repeat(500);
  expect(splitStreamTail(emoji)).toEqual(['🍃'.repeat(488), '🍃'.repeat(12)]);
});

it('coalesces large bursts without changing the cadence for short messages', () => {
  expect(revealInterval(100)).toBeLessThan(16);
  expect(revealInterval(5000)).toBeGreaterThan(revealInterval(100));
  expect(revealInterval(15000)).toBeLessThan(80);
});
