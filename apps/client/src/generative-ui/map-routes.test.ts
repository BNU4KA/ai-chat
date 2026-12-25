import { expect, it } from 'vitest';
import { previousRoute } from './map-routes';

const markers = ['Варшава', 'Берлин', 'Париж'].map((label) => ({ label }));

it('recovers the order of every known pin from a single explicit itinerary', () => {
  expect(previousRoute(markers, 'На машине: Париж → Берлин → Познань → Варшава.')).toEqual([
    [3, 2, 1],
  ]);
});

it.each([
  'Варшава, Берлин, Париж',
  'Варшава → Париж',
  'Варшава → Берлин → Париж\nПариж → Берлин → Варшава',
  'Варшава → Берлинец → Париж',
])('does not connect unrelated or ambiguous markers in %s', (text) => {
  expect(previousRoute(markers, text)).toEqual([]);
});
