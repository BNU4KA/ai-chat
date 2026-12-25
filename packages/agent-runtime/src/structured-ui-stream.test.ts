import { askUserArgsSchema, outputTokenBudget, estimateTokens, widgetMarkdown } from '@ai-chat/contracts';
import { expect, it } from 'vitest';
import { createStructuredUiStream, STRUCTURED_UI_SCHEMA } from './structured-ui-stream.ts';
import { planUiOutput } from './ui-output.ts';
import { COMPACT_UI_INSTRUCTION, MINIMAL_UI_INSTRUCTION, UI_INSTRUCTION } from './ui-stream.ts';

const table = {
  type: 'comparison_table',
  props: { headers: ['Option', 'Value'], rows: [['A', '1']] },
};

const diagram = {
  type: 'diagram',
  props: {
    kind: 'architecture',
    title: 'Access boundaries',
    nodes: [
      { id: 'issuer', label: 'Issuer {admin}' },
      { id: 'domain', label: 'Service "domain"' },
    ],
    edges: [{ from: 'issuer', to: 'domain', label: 'Assigns rights' }],
  },
};

const interactive = {
  type: 'interactive',
  props: {
    title: 'Settings',
    summary: 'Adjust the level.',
    state: [{ key: 'level', type: 'number', initial: 1, min: 0, max: 10 }],
    nodes: [{ id: 'input', type: 'slider', key: 'level', label: 'Level', step: 1 }],
  },
};

function frame(block: unknown) {
  return `<ui>${JSON.stringify(block)}</ui>`;
}

it.each([
  ['comparison', table],
  ['diagram', diagram],
  [
    'map',
    {
      type: 'map',
      props: { title: 'Portugal', markers: [], regions: [{ label: 'Portugal', code: 'PT' }] },
    },
  ],
  ['interactive', interactive],
] as const)('emits the chosen %s block as soon as the opening closes', (kind, block) => {
  const stream = createStructuredUiStream();
  const opening = `{ \n "presentation" : ${JSON.stringify({ kind, frame: frame(block) })}`;
  expect([...opening].flatMap((character) => stream.push(character))).toEqual([
    { kind: 'widget', block },
  ]);
  expect(stream.push(', "segments":["Explanation."]}')).toEqual([
    { kind: 'text', text: 'Explanation.' },
  ]);
  expect(stream.finish()).toEqual([]);
});

it.each([
  { kind: 'diagram' },
  { kind: 'diagram', frame: frame(table) },
  { kind: 'diagram', frame: '<ui>not JSON</ui>' },
  { kind: 'diagram', frame: `<ui>${'a'.repeat(100_000)}</ui>` },
  { kind: 'unknown', frame: frame(diagram) },
  { kind: 'text', frame: frame(diagram) },
  'not an object',
  null,
])('keeps the explanation when the primary presentation is invalid', (presentation) => {
  const stream = createStructuredUiStream();
  expect(stream.push(JSON.stringify({ presentation, segments: ['Still readable.'] }))).toEqual([
    { kind: 'widget', block: null },
    { kind: 'text', text: 'Still readable.' },
  ]);
  expect(stream.finish()).toEqual([]);
});

it('allows a plain presentation and does not fabricate a block on a tool-only turn', () => {
  const stream = createStructuredUiStream();
  expect(stream.push('{"presentation":{"kind":"text"},"segments":["A definition."]}')).toEqual([
    { kind: 'text', text: 'A definition.' },
  ]);
  expect(stream.finish()).toEqual([]);
  expect(createStructuredUiStream().finish()).toEqual([]);
});

it('bounds malformed opening depth and handles truncated opening records', () => {
  const deep = createStructuredUiStream();
  expect(deep.push(`{"presentation":${'['.repeat(17)}`)).toEqual([{ kind: 'widget', block: null }]);
  expect(deep.finish()).toEqual([]);
  const truncated = createStructuredUiStream();
  expect(truncated.push('{"presentation":{"kind":"diagram","frame":"<ui>')).toEqual([]);
  expect(truncated.finish()).toEqual([{ kind: 'widget', block: null }]);
});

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
  expect(planUiOutput(100_000, true)?.responseSchema).toBe(STRUCTURED_UI_SCHEMA);
  expect(Object.keys(STRUCTURED_UI_SCHEMA.properties)).toEqual(['presentation', 'segments']);
  expect(
    STRUCTURED_UI_SCHEMA.properties.presentation.anyOf.map(({ required }) => required),
  ).toEqual([
    ['kind', 'title', 'summary', 'panels'],
    ['kind', 'title', 'summary', 'inputs', 'result', 'unit', 'expected', 'postfix'],
    ['kind', 'title', 'items'],
    ['kind', 'title', 'layout', 'labels', 'edges'],
    ['kind', 'frame'],
    ['kind', 'frame'],
    ['kind', 'frame'],
    ['kind'],
  ]);
  expect(
    planUiOutput(estimateTokens([UI_INSTRUCTION]) - 1, true)?.responseSchema?.required,
  ).toEqual(['presentation', 'segments']);
  expect(
    planUiOutput(estimateTokens([COMPACT_UI_INSTRUCTION]) + 700, true)?.responseSchema?.required,
  ).toEqual(['segments']);
  expect(planUiOutput(100_000, false)?.responseSchema).toBeUndefined();
  expect(planUiOutput(estimateTokens([COMPACT_UI_INSTRUCTION]), true)?.instruction).toBe(
    COMPACT_UI_INSTRUCTION,
  );
  expect(planUiOutput(100, true)).toBeUndefined();
});

it('extracts standalone frames merged with prose while protecting fenced examples', () => {
  const stream = createStructuredUiStream();
  const example = '~~~json\n' + frame(table) + '\n~~~\n';
  const raw = JSON.stringify({ segments: [example + 'Before\n\n' + frame(table) + '\n\nAfter'] });
  expect([...raw].flatMap((character) => stream.push(character))).toEqual([
    { kind: 'text', text: example + 'Before\n\n' },
    { kind: 'widget', block: table },
    { kind: 'text', text: '\nAfter' },
  ]);
  expect(stream.finish()).toEqual([]);
});

it('does not expose malformed frame contents embedded in a paragraph', () => {
  const stream = createStructuredUiStream();
  expect(stream.push(JSON.stringify({ segments: ['Before\n<ui>{invalid}</ui>\nAfter'] }))).toEqual([
    { kind: 'text', text: 'Before\n' },
    { kind: 'widget', block: null },
    { kind: 'text', text: 'After' },
  ]);
});

it('suppresses an exact primary frame replay while preserving distinct comparisons', () => {
  const other = { ...table, props: { ...table.props, rows: [['B', '2']] } };
  const raw = JSON.stringify({
    presentation: { kind: 'comparison', frame: frame(table) },
    segments: [frame(table), 'Details', frame(other)],
  });
  const stream = createStructuredUiStream();
  expect([...raw].flatMap((character) => stream.push(character))).toEqual([
    { kind: 'widget', block: table },
    { kind: 'text', text: 'Details' },
    { kind: 'widget', block: other },
  ]);
});

it('recovers a missing tree title without accepting a dangling edge', () => {
  const tree = { ...diagram, props: { ...diagram.props, kind: 'tree', title: undefined } };
  const broken = { ...tree, props: { ...tree.props, edges: [{ from: 'issuer', to: 'missing' }] } };
  const raw = JSON.stringify({
    presentation: { kind: 'diagram', frame: frame(tree) },
    segments: [frame(broken)],
  });
  expect(createStructuredUiStream().push(raw)).toEqual([
    { kind: 'widget', block: { ...tree, props: { ...tree.props, title: 'Diagram' } } },
    { kind: 'widget', block: null },
  ]);
});

it.each([true, false])(
  'keeps interactive explanations within each context budget (structured %s)',
  (structured) => {
    for (const budget of [
      estimateTokens([MINIMAL_UI_INSTRUCTION]),
      1800,
      4000,
      10000,
      32000,
      100000,
    ]) {
      const plan = planUiOutput(budget, structured, true)!;
      expect(estimateTokens([plan.instruction]) + plan.schemaTokens).toBeLessThanOrEqual(budget);
      expect(plan.instruction).toContain('"panels"');
      if (budget >= 4000) expect(plan.instruction).toContain('"type":"slider"');
      if (budget >= 10000 && structured) expect(plan.responseSchema).toBe(STRUCTURED_UI_SCHEMA);
      const example = plan.instruction.match(/Example: (\{"type":"interactive".*?\]\}\})/)!;
      const frame = '<ui>' + example[1] + '</ui>';
      const stream = plan.createStream();
      const response =
        plan.responseSchema === STRUCTURED_UI_SCHEMA
          ? JSON.stringify({ presentation: { kind: 'interactive', frame }, segments: [] })
          : plan.responseSchema
            ? JSON.stringify({ segments: [frame] })
            : frame;
      const pieces = [...response].flatMap((char) => stream.push(char)).concat(stream.finish());
      expect(pieces).toHaveLength(1);
      const piece = pieces[0]!;
      if (piece.kind !== 'widget' || piece.block?.type !== 'interactive')
        throw new Error('Missing tabs');
      expect(piece.block.props.nodes[0]).toMatchObject({ layout: 'tabs' });
      const text = widgetMarkdown({ ...piece.block, id: 'widget-0' });
      expect(text).toContain('First visit');
      expect(text).toContain('Reuse the copy');
    }
  },
);

it('streams an explainer without nested JSON and validates all panels', () => {
  const panel = { label: 'Start', text: 'At rest' };
  const presentation = {
    kind: 'explainer',
    title: 'Motion',
    summary: 'Compare stages',
    panels: [panel, { label: 'End', text: 'Moving' }],
  };
  const read = (opening: unknown) => {
    const stream = createStructuredUiStream();
    const raw = JSON.stringify({ presentation: opening, segments: [] });
    return [...raw].flatMap((char) => stream.push(char)).concat(stream.finish());
  };
  expect(read(presentation)).toMatchObject([{ kind: 'widget', block: { type: 'interactive' } }]);
  expect(read({ ...presentation, panels: [panel, panel] })).toEqual([
    { kind: 'text', text: ['Motion', 'Compare stages', '**' + panel.label + '**', panel.text].join('\n\n') },
  ]);
  for (const invalid of [
    { ...presentation, panels: [{ ...panel, action: 'send' }] },
    { ...presentation, action: 'send' },
  ])
    expect(read(invalid)).toEqual([{ kind: 'widget', block: null }]);
});

it('recovers a delayed map once and never fills in a missing tree', () => {
  const map = {
    type: 'map',
    props: { title: 'Town', regions: [], markers: [{ label: 'A', lat: 1, lon: 2 }] },
  };
  const stream = createStructuredUiStream();
  const raw = JSON.stringify({
    presentation: { kind: 'map', frame: 'map' },
    segments: ['Town', frame(map), frame(map)],
  });
  expect([...raw].flatMap((c) => stream.push(c)).concat(stream.finish())).toEqual([
    { kind: 'text', text: 'Town' },
    { kind: 'widget', block: map },
  ]);
  const truncated = createStructuredUiStream();
  expect(truncated.push('{"presentation":{"kind":"diagram","frame":"tree"}   ')).toEqual([]);
  expect(truncated.finish()).toEqual([{ kind: 'widget', block: null }]);
});

it('accepts a complete bare JSON frame only if the type and content validate', () => {
  for (const kind of ['diagram', 'comparison']) {
    const raw = JSON.stringify({
      presentation: { kind, frame: JSON.stringify(table) },
      segments: [],
    });
    expect(createStructuredUiStream().push(raw)).toEqual([
      { kind: 'widget', block: kind === 'diagram' ? null : table },
    ]);
  }
});

it('accepts a complete primary with a leaked envelope delimiter but rejects trailing payloads', () => {
  for (const suffix of ['"},', '"},extra']) {
    const raw = JSON.stringify({
      presentation: { kind: 'comparison', frame: frame(table) + suffix },
      segments: [],
    });
    expect(createStructuredUiStream().push(raw)).toEqual([
      { kind: 'widget', block: suffix.endsWith(',') ? table : null },
    ]);
  }
  const stream = createStructuredUiStream();
  const presentation = JSON.stringify({ kind: 'comparison', frame: frame(table) });
  expect(stream.push(`{"presentation":${presentation}  `)).toEqual([
    { kind: 'widget', block: table },
  ]);
  expect(stream.finish()).toEqual([]);
});

it('drops an echoed summary and malformed tab repeat only when the title and labels match', () => {
  const props = {
    title: 'Modes',
    summary: 'Switch views.',
    panels: [
      { label: 'One', text: 'First' },
      { label: 'Two', text: 'Second' },
    ],
  };
  const broken = (title: string) =>
    frame({ type: 'interactive', props: { ...props, title } }).replace('}}</ui>', '}</ui>');
  const raw = JSON.stringify({
    presentation: { kind: 'explainer', ...props },
    segments: [props.summary, broken(props.title), broken('Other'), 'More detail.'],
  });
  expect(createStructuredUiStream().push(raw)).toMatchObject([
    { kind: 'widget', block: { type: 'interactive' } },
    { kind: 'widget', block: null },
    { kind: 'text', text: 'More detail.' },
  ]);
});

it('recovers a split DeepSeek ask_user frame without exposing it as a widget', () => {
  const questions = [{ id: 'exam', text: 'Какой экзамен?', options: [{ label: 'ЕГЭ' }, { label: 'IELTS' }] }];
  for (const fields of [{ questions }, { props: { questions } }]) {
    const stream = createStructuredUiStream();
    const raw = JSON.stringify({
      presentation: { kind: 'text' },
      segments: ['Уточню.', `<ui>${JSON.stringify({ type: 'ask_user', ...fields })}</ui>`],
    });
    const pieces = [...Array.from(raw).flatMap((chunk) => stream.push(chunk)), ...stream.finish()];
    expect(pieces).toEqual([
      { kind: 'text', text: 'Уточню.' },
      { kind: 'question', arguments: JSON.stringify({ questions: [{ ...questions[0], allow_custom: true }] }) },
    ]);
  }
});

it('does not interpret other tools, invalid frames or code samples as questions', () => {
  const questions = [{ id: 'a', text: 'Which?', options: [{ label: 'A' }, { label: 'B' }] }];
  for (const frame of [
    { type: 'send_mail', questions },
    { type: 'ask_user', questions, extra: true },
    { type: 'ask_user', questions: [...questions, ...questions] },
    { type: 'ask_user', questions: [] },
  ]) {
    const stream = createStructuredUiStream();
    const raw = JSON.stringify({ segments: [`<ui>${JSON.stringify(frame)}</ui>`] });
    expect([...stream.push(raw), ...stream.finish()]).toEqual([{ kind: 'widget', block: null }]);
  }
  const stream = createStructuredUiStream();
  const code = ['```', `<ui>${JSON.stringify({ type: 'ask_user', questions })}</ui>`, '```'].join('\n');
  expect([...stream.push(JSON.stringify({ segments: [code] })), ...stream.finish()])
    .toEqual([{ kind: 'text', text: code }]);
});

it('offers the clarification schema only when enabled and within the context budget', () => {
  const base = planUiOutput(100000, true)!;
  const enabled = planUiOutput(100000, true, false, true)!;
  expect(JSON.stringify(enabled.responseSchema)).toContain('"clarification"');
  expect(base.responseSchema).toBe(STRUCTURED_UI_SCHEMA);
  const limit = estimateTokens([base.instruction]) + base.schemaTokens;
  expect(planUiOutput(limit, true, false, true)?.responseSchema).toBe(STRUCTURED_UI_SCHEMA);
});

it('validates structured questions against the same limits as ask_user', () => {
  const decode = (options: string[]) => createStructuredUiStream().push(JSON.stringify({
    presentation: { kind: 'clarification', questions: [{ text: 'Which?', options }] },
    segments: [],
  }));
  expect(decode(['A', 'B'])).toEqual([{
    kind: 'question',
    arguments: JSON.stringify({
      questions: [{ id: 'q1', text: 'Which?', options: [{ label: 'A' }, { label: 'B' }], allow_custom: true }],
    }),
  }]);
  for (const options of [[], ['A'], ['A', 'A']]) {
    expect(decode(options)).toEqual([{
      kind: 'question',
      arguments: JSON.stringify({
        questions: [{ id: 'q1', text: 'Which?', options: [], allow_custom: true }],
      }),
    }]);
  }
  expect(decode(['A', 'B', 'C', 'D', 'E'])).toEqual([{ kind: 'widget', block: null }]);
});

it('separates adjacent paragraphs across chunks and preserves explicit Markdown breaks', () => {
  const stream = createStructuredUiStream();
  const raw = JSON.stringify({ segments: ['День 1.', '', 'День 2.', '\n- One\n', '- Two', '<suggestions>[]</suggestions>'] });
  const pieces = [...Array.from(raw).flatMap((char) => stream.push(char)), ...stream.finish()];
  expect(pieces.map((piece) => piece.kind === 'text' ? piece.text : '').join('')).toBe(
    'День 1.\n\nДень 2.\n- One\n- Two\n\n<suggestions>[]</suggestions>',
  );
});

it('streams the required text answer and keeps later paragraphs separate', () => {
  const stream = createStructuredUiStream();
  expect(stream.push('{"presentation":{"kind":"text","answer":"Hello."}')).toEqual([
    { kind: 'text', text: 'Hello.' },
  ]);
  expect(stream.push(',"segments":["More."]}')).toEqual([{ kind: 'text', text: '\n\nMore.' }]);
  expect(stream.finish()).toEqual([]);
});

it('reserves more space on large contexts without exceeding the advertised provider cap', () => {
  expect(outputTokenBudget(100000)).toBe(8192);
  expect(outputTokenBudget(100000, 4096)).toBe(4096);
  expect(outputTokenBudget(100000, 128000)).toBe(50000);
  expect(outputTokenBudget(200000, 128000)).toBe(65536);
  expect(outputTokenBudget(32000)).toBe(4096);
  expect(outputTokenBudget(2000)).toBe(1000);
});

it('rejects a question with neither meaningful choices nor a custom answer field', () => {
  for (const options of [[], [{ label: 'Only' }], [{ label: 'Same' }, { label: 'Same' }]]) {
    expect(askUserArgsSchema.safeParse({
      questions: [{ id: 'city', text: 'City?', options, allow_custom: false }],
    }).success).toBe(false);
  }
});

it('delivers long text by paragraph before the response closes', () => {
  const stream = createStructuredUiStream();
  const paragraph = 'paragraph '.repeat(100);
  expect(stream.push('{"presentation":{"kind":"text"},"segments":[' + JSON.stringify(paragraph)))
    .toEqual([{ kind: 'text', text: paragraph }]);
  for (let i = 0; i < 80; i++)
    expect(stream.push(',' + JSON.stringify(paragraph))).toEqual([{ kind: 'text', text: '\n\n' + paragraph }]);
  expect(stream.push(']}')).toEqual([]);
  expect(stream.finish()).toEqual([]);
});

it('streams legacy answers beyond the frame limit, including split escapes and surrogate pairs', () => {
  const stream = createStructuredUiStream();
  const first = 'a'.repeat(73000);
  expect(stream.push('{"presentation":{ "kind": "text", "answer": "' + first + '\\uD8'))
    .toEqual([{ kind: 'text', text: first }]);
  expect(stream.push('3D\\uDE')).toEqual([]);
  expect(stream.push('00\\n\\"end\\""},"segments":[]}'))
    .toEqual([{ kind: 'text', text: '😀\n"end"' }]);
  expect(stream.finish()).toEqual([]);
});

it('recovers complete static panels outside the interactive display limits as inert text', () => {
  const props = {
    title: 'Древний Египет', summary: 'Долина Нила',
    panels: Array.from({length:6}, (_, i) => ({label: 'Период ' + i, text: 'Описание ' + i})),
  };
  for (const presentation of [
    { kind:'explainer', ...props },
    { kind:'interactive', frame: frame({type:'interactive',props}) },
  ]) {
    const stream=createStructuredUiStream();
    const pieces=stream.push(JSON.stringify({presentation,segments:['More.']})).concat(stream.finish());
    expect(pieces.every(piece => piece.kind === 'text')).toBe(true);
    expect(pieces.map(piece => piece.kind === 'text' ? piece.text : '').join('')).toContain('Описание 5\n\nMore.');
  }
});
