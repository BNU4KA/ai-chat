import {
  MAX_UI_FRAME_CHARS,
  evaluateWidget,
  appendUiText,
  appendUiWidget,
  fileTreeRows,
  parseModelUiBlock,
  uiBlockEventSchema,
  uiDocumentSchema,
  widgetMarkdown,
} from '@ai-chat/contracts';
import { expect, it } from 'vitest';
import { COMPACT_UI_INSTRUCTION, createUiStream } from './ui-stream.ts';

const table = {
  type: 'comparison_table',
  props: { headers: ['Option', 'Value'], rows: [['A', '1']] },
} as const;
const frame = `<ui>${JSON.stringify(table)}</ui>`;

it('keeps bounded, inert file hierarchies ordered and enforces parent and name rules', () => {
  const root = { id: 'root', name: 'Root', kind: 'directory' };
  const child = { id: 'child', parent: 'root', name: '<script>', kind: 'file' };
  const sibling = { id: 'sibling', name: 'Readme', kind: 'file' };
  const parse = (entries: unknown[]) =>
    parseModelUiBlock({ type: 'file_tree', props: { entries } });
  const tree = parse([root, sibling, child]);
  if (tree?.type !== 'file_tree') throw new Error('Missing file tree');
  expect(fileTreeRows(tree.props.entries, new Set()).map(({ entry }) => entry.id)).toEqual([
    'root',
    'sibling',
  ]);
  expect(widgetMarkdown({ ...tree, id: 'tree' })).toBe('```text\nRoot/\n  <script>\nReadme\n```');
  expect(parse([child, root])).toBeNull();
  const orphan = { ...tree, id: 'tree', props: { entries: [child] } };
  expect(uiDocumentSchema.safeParse({ version: 1, blocks: [orphan] }).success).toBe(false);
  expect(
    uiBlockEventSchema.safeParse({
      message_id: '00000000-0000-4000-8000-000000000001',
      version: 1,
      block: orphan,
    }).success,
  ).toBe(false);
  expect(parse([root, sibling, { ...child, parent: sibling.id }])).toBeNull();
  expect(parse([root, child, { ...child, id: 'other' }])).toBeNull();
  for (const name of ['.', '..', 'src/foo', 'src\\foo', ' file', 'bad\nname']) {
    expect(parse([root, { ...child, name }])).toBeNull();
  }
  const deep = Array.from({ length: 6 }, (_, index) => ({
    ...root,
    id: `dir${index}`,
    parent: index === 0 ? undefined : `dir${index - 1}`,
  }));
  expect(parse(deep.slice(0, 5))).not.toBeNull();
  expect(parse(deep)).toBeNull();
});

it('formats bounded JSON without changing tokens and keeps developer output inert', () => {
  const json = (source: string) => ({ type: 'developer', props: { kind: 'json', source } });
  const source =
    '{"id":9007199254740993,"__proto__":{},"html":"<script>```</script>","quotes":"\\"[]","same":1,"same":2}';
  const normalized = parseModelUiBlock(json(source));
  expect(normalized).toEqual(
    json(
      '{\n  "id": 9007199254740993,\n  "__proto__": {},\n  "html": "<script>```</script>",\n  "quotes": "\\"[]",\n  "same": 1,\n  "same": 2\n}',
    ),
  );
  if (normalized?.type !== 'developer') throw new Error('Missing developer block');
  expect(widgetMarkdown({ ...normalized, id: 'dev' })).toMatch(/^````json\n/);
  expect(parseModelUiBlock(json('{broken}'))).toBeNull();
  expect(parseModelUiBlock(json(`${'['.repeat(9)}0${']'.repeat(9)}`))).toBeNull();
  expect(parseModelUiBlock(json(JSON.stringify(Array(300).fill(1))))).toBeNull();
  const terminal = (output: string) => ({
    type: 'developer',
    props: { kind: 'terminal', source: output },
  });
  expect(parseModelUiBlock(terminal('A\r\nB'))).toEqual(terminal('A\nB'));
  expect(parseModelUiBlock(terminal('\x1b[31mred'))).toBeNull();
  expect(parseModelUiBlock(terminal('x\n'.repeat(201)))).toBeNull();
});

it('keeps plain text incremental and decodes an entire frame split across arbitrary chunks', () => {
  const parser = createUiStream();
  expect(parser.push('Start')).toEqual([{ kind: 'text', text: 'Start' }]);
  expect(parser.push('\n<u')).toEqual([{ kind: 'text', text: '\n' }]);
  for (const char of frame.slice(2)) expect(parser.push(char)).toEqual([]);
  expect(parser.push('\nEnd')).toEqual([
    { kind: 'widget', block: table },
    { kind: 'text', text: 'End' },
  ]);
  expect(parser.finish()).toEqual([]);
});

it('does not interpret frames inside Markdown code fences', () => {
  const parser = createUiStream();
  const literal = `~~~~json\n${frame}\n~~~\n${frame}\n~~~~\n`;
  expect(parser.push(literal + `${frame}\n`)).toEqual([
    { kind: 'text', text: literal },
    { kind: 'widget', block: table },
  ]);
});

it('discards malformed, unknown, oversized, and truncated frames without dropping later text', () => {
  const parser = createUiStream();
  expect(
    parser.push(
      '<ui>{"type":"iframe","props":{"html":"<script>bad</script>"}}</ui>\n' +
        '<ui>{"type":"comparison_table","props":{"headers":["a","b"],"rows":[["a"]]}}</ui>\n' +
        `<ui>${'a'.repeat(MAX_UI_FRAME_CHARS + 1)}\n` +
        'After\n<ui>{"type":',
    ),
  ).toEqual([
    { kind: 'widget', block: null },
    { kind: 'widget', block: null },
    { kind: 'widget', block: null },
    { kind: 'text', text: 'After\n' },
  ]);
  expect(parser.finish()).toEqual([{ kind: 'widget', block: null }]);
});

it('keeps stable block IDs and escapes widget text in the Markdown projection', () => {
  const code = {
    id: 'widget-0',
    type: 'code' as const,
    props: { language: 'js', source: '```\n<script>literal</script>' },
  };
  const document = appendUiWidget(undefined, 'Intro\n', code);
  const next = appendUiText(appendUiWidget(document, '', code), 'Outro');
  expect(next.blocks.map(({ id }) => id)).toEqual(['markdown-0', 'widget-0', 'markdown-2']);
  expect(widgetMarkdown(code)).toBe('````js\n```\n<script>literal</script>\n````');
  const projection = widgetMarkdown({
    id: 'widget-1',
    type: 'comparison_table',
    props: { headers: ['A', 'B'], rows: [['a | b', '[go](https://example.com)']] },
  });
  expect(projection).toContain('| --- | --- |');
  expect(projection).toContain('| a \\| b | \\[go\\]\\(');
});

it('treats a gallery frame as a search phrase, never a delivery reference', () => {
  const parser = createUiStream();
  const frame = (props: Record<string, unknown>) =>
    `<ui>${JSON.stringify({ type: 'image_gallery', props })}</ui>\n`;
  const publicSearch = { title: 'Fern fronds', query: 'fern frond closeup' };
  expect(parser.push(
    frame({ ...publicSearch, url: 'https://images.example/fern.jpg' }) +
    frame({ ...publicSearch, query: 'https://images.example/fern.jpg' }) +
    frame(publicSearch),
  )).toEqual([
    { kind: 'widget', block: null },
    { kind: 'widget', block: null },
    { kind: 'widget', block: { type: 'image_gallery', props: publicSearch } },
  ]);
});

it('rejects duplicate, excessive or unsafe explainer panels and unexpected actions', () => {
  const panel = { label: 'Before', text: 'Original' };
  const after = { label: 'After', text: 'Updated' };
  const parse = (panels: unknown[]) => parseModelUiBlock({
    type: 'interactive', props: { title: 'Changes', summary: 'What changed', panels },
  });
  expect(parse([panel, after])?.type).toBe('interactive');
  expect(parse([panel])).toBeNull();
  expect(parse([panel, panel])).toBeNull();
  expect(parse([panel, { ...after, text: '\u202etest' }])).toBeNull();
  expect(parse([panel, { ...after, action: 'send' }])).toBeNull();
  expect(parse(Array.from({ length: 6 }, (_, index) => ({ ...panel, label: String(index) })))).toBeNull();
});

it('offers a calculator example with a reactive result in the compact prompt', () => {
  const match = COMPACT_UI_INSTRUCTION.match(/Example: (\{"type":"interactive","props":\{"title":"Distance".*?\}\}) Show connections/);
  const block = parseModelUiBlock(JSON.parse(match![1]!));
  if (block?.type !== 'interactive') throw new Error('Invalid example');
  const metric = block.props.nodes.find((node) => node.type === 'metric')!;
  expect(evaluateWidget(metric.value, new Map([['hours', 2]]))).toBe(120);
  expect(evaluateWidget(metric.value, new Map([['hours', 3]]))).toBe(180);
});

it('normalizes numeric chart points but rejects malformed or unsafe widget data', () => {
  const chart = (value: unknown) => {
    const stream = createUiStream();
    const block = { type: 'interactive', props: {
      title: 'Output', summary: 'Weekly totals', state: [], nodes: [
        { id: 'bars', type: 'chart', label: 'Totals', style: 'bar',
          points: [{ label: 'A', value }, { label: 'B', value: 4 }] },
      ],
    } };
    return stream.push(`<ui>${JSON.stringify(block)}</ui>\n`).concat(stream.finish());
  };
  expect(chart(2)).toMatchObject([{ block: { props: { nodes: [{ points: [
    { value: [{ type: 'literal', value: 2 }] }, { value: [{ type: 'literal', value: 4 }] },
  ] }] } } }]);
  for (const value of ['2', 1e12, null, [{ type: 'read', key: 'missing' }]])
    expect(chart(value)).toEqual([{ kind: 'widget', block: null }]);
});

it('escapes oversized panel prose and never exposes extra action fields', () => {
  const read = (extra: object) => {
    const stream = createUiStream();
    const props = {title:'History',summary:'Overview',panels:[
      {label:'One',text:'[open](https://example.org) '+ 'x'.repeat(330), ...extra},
    ]};
    return stream.push('<ui>'+JSON.stringify({type:'interactive',props})+'</ui>').concat(stream.finish());
  };
  expect(read({})).toMatchObject([{ kind:'text', text:expect.stringContaining('\\[open\\]') }]);
  expect(read({action:'secret'})).toEqual([{kind:'widget',block:null}]);
});
