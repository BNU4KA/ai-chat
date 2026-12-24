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
