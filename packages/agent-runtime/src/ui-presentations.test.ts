import { evaluateWidget } from '@ai-chat/contracts';
import { expect, it } from 'vitest';
import { decodeCalculator, decodeHierarchy } from './ui-presentations.ts';
import { createStructuredUiStream } from './structured-ui-stream.ts';

const input = { key: 'side', label: 'Side', min: 1, max: 10, initial: 2, step: 1 };
const calculator = {
  kind: 'calculator',
  title: 'Square',
  summary: 'Area grows quadratically.',
  inputs: [input],
  result: 'Area',
  unit: 'm²',
  expected: 4,
  postfix: ['side', 'side', '*'],
};

it('commits a working calculator before any optional chart and preserves it on truncation', () => {
  const opening = '{"presentation":' + JSON.stringify(calculator);
  const stream = createStructuredUiStream();
  const pieces = [...opening].flatMap((c) => stream.push(c));
  expect(pieces).toHaveLength(1);
  const piece = pieces[0]!;
  if (piece.kind !== 'widget' || piece.block?.type !== 'interactive')
    throw new Error('Missing calculator');
  const metric = piece.block.props.nodes.find((node) => node.type === 'metric')!;
  expect(evaluateWidget(metric.value, new Map([['side', 2]]))).toBe(4);
  expect(evaluateWidget(metric.value, new Map([['side', 4]]))).toBe(16);
  expect(stream.push(',"segments":["<ui>{')).toEqual([]);
  expect(stream.finish()).toEqual([{ kind: 'widget', block: null }]);
});

it.each([
  { inputs: [{ ...input, step: 0 }] },
  { inputs: [{ ...input, initial: 20 }] },
  { inputs: [input, input] },
  { inputs: [input, { ...input, key: 'unused' }] },
  { postfix: ['side', '0', '/'] },
  { postfix: ['side', 'other', '*'] },
  { postfix: ['side', '+'] },
  { postfix: ['side', 'side'] },
  { postfix: ['side', 'alert(1)'] },
  { postfix: ['side', ...Array(32).fill('round')] },
  { expected: 4000 },
  { action: 'submit' },
])('rejects invalid calculator input %j', (invalid) => {
  expect(decodeCalculator({ ...calculator, ...invalid })).toBeNull();
});

const tree = {
  kind: 'hierarchy',
  title: 'Team',
  items: [
    { label: 'Manager', parent: 0 },
    { label: 'Lead', parent: 1 },
    { label: 'Engineer', parent: 2 },
  ],
};
it('turns backward parent indexes into a compact connected tree', () => {
  const raw = JSON.stringify({ presentation: tree, segments: [] });
  expect(createStructuredUiStream().push(raw)).toMatchObject([
    {
      kind: 'widget',
      block: {
        type: 'diagram',
        props: {
          kind: 'tree',
          edges: [
            { from: 'n1', to: 'n2' },
            { from: 'n2', to: 'n3' },
          ],
        },
      },
    },
  ]);
  for (const parent of [0, -1, 1.5, 3, 10]) {
    expect(
      decodeHierarchy({ ...tree, items: [...tree.items.slice(0, 2), { label: 'X', parent }] }),
    ).toBeNull();
  }
});

it('accepts a compact network and rejects edges outside the declared labels', () => {
  const opening = (to: number) =>
    JSON.stringify({
      presentation: {
        kind: 'diagram',
        title: 'Request',
        layout: 'flow',
        labels: ['Browser', 'Server'],
        edges: [{ from: 1, to, label: 'GET' }],
      },
      segments: [],
    });
  expect(createStructuredUiStream().push(opening(2))).toMatchObject([
    { kind: 'widget', block: { type: 'diagram', props: { edges: [{ from: 'n1', to: 'n2' }] } } },
  ]);
  for (const index of [0, 1.5, 3])
    expect(createStructuredUiStream().push(opening(index))).toEqual([
      { kind: 'widget', block: null },
    ]);
});

it('preserves prose on a unit mismatch and uses a separately valid fallback only once', () => {
  const invalid = { ...calculator, expected: 4000 };
  const alternate = decodeCalculator(calculator);
  const read = (segments: string[]) => {
    const stream = createStructuredUiStream();
    return stream.push(JSON.stringify({ presentation: invalid, segments })).concat(stream.finish());
  };
  expect(read(['Check units.'])).toEqual([
    { kind: 'text', text: 'Check units.' },
    { kind: 'widget', block: null },
  ]);
  expect(read([`<ui>${JSON.stringify(alternate)}</ui>`])).toEqual([
    { kind: 'widget', block: alternate },
  ]);
});

it('resolves an empty primary diagram only when a valid replacement arrives', () => {
  const opening = { kind: 'diagram', title: 'Team', layout: 'network', labels: [], edges: [] };
  const block = decodeHierarchy(tree);
  const read = (segments: string[]) => {
    const s = createStructuredUiStream();
    return s.push(JSON.stringify({ presentation: opening, segments })).concat(s.finish());
  };
  expect(read([])).toEqual([{ kind: 'widget', block: null }]);
  expect(read([`<ui>${JSON.stringify(block)}</ui>`])).toEqual([{ kind: 'widget', block }]);
});
