import { expect, it } from 'vitest';
import { parseModelUiBlock, uiWidgetSchema, widgetMarkdown } from './generative-ui.ts';

const marker = { label: 'Lisbon', lat: 38.72, lon: -9.14 };
const region = { code: 'UA-46', label: 'Lviv' };
const map = (props: object) => ({ type: 'map', props: { title: 'Places', ...props } });

it('keeps the map accessible through the stored Markdown fallback', () => {
  const block = parseModelUiBlock(map({ markers: [marker], regions: [region] }));
  const widget = uiWidgetSchema.parse({ ...block, id: 'm' });
  expect(widgetMarkdown(widget)).toContain('Lisbon (38.72, -9.14)');
  expect(widgetMarkdown(widget)).toContain('Lviv (UA-46)');
});

it.each([
  {},
  { markers: [{ ...marker, lat: 86 }] },
  { markers: [{ ...marker, lon: 181 }] },
  { markers: Array(17).fill(marker) },
  { markers: [{ ...marker, label: '\u202eabc' }] },
  { regions: [region, region] },
  { regions: [{ ...region, code: 'UA-99' }] },
  { regions: [region, { code: 'UA', label: 'Ukraine' }] },
  { markers: [marker], tileUrl: 'https://example.com' },
  { regions: [{ ...region, path: 'M1 1L4 2' }] },
])('rejects invalid model and persisted map %j', (props) => {
  expect(parseModelUiBlock(map(props))).toBeNull();
  expect(uiWidgetSchema.safeParse({ ...map(props), id: 'm' }).success).toBe(false);
});

it('preserves ordered route alternatives in stored maps and their Markdown', () => {
  const markers = [
    marker,
    { label: 'Paris', lat: 48.86, lon: 2.35 },
    { label: 'Madrid', lat: 40.41, lon: -3.7 },
  ];
  const routes = [
    [1, 3, 2],
    [1, 2],
  ];
  const block = parseModelUiBlock(map({ markers, routes }));
  const widget = uiWidgetSchema.parse({ ...block, id: 'm' });
  expect(widget).toMatchObject({ props: { routes } });
  expect(widgetMarkdown(widget)).toContain('Lisbon → Madrid → Paris');
});

it.each([[0, 1], [1, 3], [1], [1, 1], [1, 1.5]])('rejects invalid route stops %j', (...route) => {
  const props = { markers: [marker, { ...marker, label: 'Paris' }], routes: [route] };
  expect(parseModelUiBlock(map(props))).toBeNull();
  expect(uiWidgetSchema.safeParse({ ...map(props), id: 'm' }).success).toBe(false);
});
