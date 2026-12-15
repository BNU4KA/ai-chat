import { estimateTokens } from '@ai-chat/contracts';
import { expect, it } from 'vitest';
import { createStructuredUiStream } from './structured-ui-stream.ts';
import { planUiOutput } from './ui-output.ts';
import { COMPACT_UI_INSTRUCTION } from './ui-stream.ts';

const table = {
  type: 'comparison_table',
  props: { headers: ['Option', 'Value'], rows: [['A', '1']] },
};

it('emits complete segments before the enclosing JSON arrives', () => {
  const stream = createStructuredUiStream();
  const lines = [
    '{ \n "segments" : [ ',
    `${JSON.stringify('Start\n"quoted"\\')},`,
    `${JSON.stringify(`<ui>${JSON.stringify(table)}</ui>`)},`,
    `${JSON.stringify('<ui>invalid</ui>')},`,
    '"End"',
  ];
  const pieces = [...lines.join('')].flatMap((character) => stream.push(character));
  expect(pieces).toEqual([
    { kind: 'text', text: 'Start\n"quoted"\\' },
    { kind: 'widget', block: table },
    { kind: 'widget', block: null },
    { kind: 'text', text: 'End' },
  ]);
  expect(stream.push(']}')).toEqual([]);
  expect(stream.finish()).toEqual([]);
});

it('keeps already decoded content and bounds incomplete or oversized records', () => {
  const stream = createStructuredUiStream();
  expect(stream.push('{"segments":["Good","partial')).toEqual([{ kind: 'text', text: 'Good' }]);
  expect(stream.finish()).toEqual([{ kind: 'widget', block: null }]);

  const oversized = createStructuredUiStream();
  expect(oversized.push(`{"segments":["${'a'.repeat(100_000)}`)).toEqual([
    { kind: 'widget', block: null },
  ]);
  expect(oversized.push('","ignored"]}')).toEqual([]);
  expect(oversized.finish()).toEqual([]);
});

it('accepts plain Markdown from a provider that ignores the response format', () => {
  const stream = createStructuredUiStream();
  expect(stream.push(' \n')).toEqual([]);
  expect(stream.push('Plain **Markdown**')).toEqual([
    { kind: 'text', text: ' \nPlain **Markdown**' },
  ]);
  expect(stream.finish()).toEqual([]);
});

it('selects the structured format only when advertised and fits the catalog to the request budget', () => {
  expect(planUiOutput(100_000, true)?.responseSchema).toBeDefined();
  expect(planUiOutput(100_000, false)?.responseSchema).toBeUndefined();
  expect(planUiOutput(estimateTokens([COMPACT_UI_INSTRUCTION]), true)?.instruction).toBe(
    COMPACT_UI_INSTRUCTION,
  );
  expect(planUiOutput(100, true)).toBeUndefined();
});
