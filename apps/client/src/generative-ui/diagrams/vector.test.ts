import {
  parseModelUiBlock,
  uiBlockEventSchema,
  uiDocumentSchema,
  widgetMarkdown,
} from '@ai-chat/contracts';
import { expect, it } from 'vitest';

const modelBlock = {
  type: 'diagram',
  props: {
    kind: 'vector',
    title: 'Vector overview',
    description: 'A **square** and a [circle](https://example.test/).',
    width: 64,
    height: 64,
    shapes: [{ type: 'rect', x: 0, y: 0, width: 8, height: 8, tone: 'info' }],
  },
};

const block = (props: unknown) => ({ id: 'vector-0', type: 'diagram', props });

it('round trips a vector diagram through model, event and history validation with a literal fallback', () => {
  const parsed = parseModelUiBlock(modelBlock);
  expect(parsed).toEqual(modelBlock);
  const saved = uiDocumentSchema.parse({ version: 1, blocks: [{ ...parsed, id: 'vector-0' }] });
  const event = uiBlockEventSchema.parse({
    message_id: '98b14131-65bb-42ec-b79b-16212f5f8802',
    version: 1,
    block: saved.blocks[0],
  });
  expect(widgetMarkdown(event.block)).toBe(
    'Vector overview\n\nA \\*\\*square\\*\\* and a \\[circle\\]\\(https\\:\\/\\/example\\.test\\/\\)\\.',
  );
});

it('rejects non-primitive input, arbitrary properties, and invalid geometry at all vector boundaries', () => {
  const [rect] = modelBlock.props.shapes;
  const point = { x: 5, y: 5 };
  for (const props of [
    { svg: '<svg><script>alert(1)</script></svg>' },
    { description: ' \t ' },
    { description: 'Ends with a newline.\n' },
    { title: '\uD800' },
    { width: 513 },
    { height: 32.5 },
    { shapes: [] },
    { shapes: Array(25).fill(rect) },
    ...[
      { ...rect, onClick: 'alert(1)' },
      { ...rect, fill: 'url(https://example.test)' },
      { ...rect, tone: 'url(https://example.test)' },
      { ...rect, width: 65 },
      { ...rect, x: Infinity },
      { type: 'circle', x: 4, y: 4, radius: 5, tone: 'info' },
      { type: 'line', from: point, to: { ...point, href: 'https://example.test' }, tone: 'info' },
      { type: 'polygon', points: Array(13).fill(point), tone: 'info' },
      { type: 'polygon', points: [point, point, { x: 60, y: 65 }], tone: 'info' },
      { type: 'path', d: 'M 0 0 L 10 10', tone: 'info' },
      { type: 'image', href: 'https://example.test' },
    ].map((shape) => ({ shapes: [shape] })),
  ]) {
    const invalid = { ...modelBlock.props, ...props };
    expect(parseModelUiBlock({ type: 'diagram', props: invalid })).toBeNull();
    expect(uiDocumentSchema.safeParse({ version: 1, blocks: [block(invalid)] }).success).toBe(
      false,
    );
    expect(
      uiBlockEventSchema.safeParse({
        message_id: '98b14131-65bb-42ec-b79b-16212f5f8802',
        version: 1,
        block: block(invalid),
      }).success,
    ).toBe(false);
  }
});
