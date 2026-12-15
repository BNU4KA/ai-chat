import { evaluateWidget, parseModelUiBlock, validateWidget } from '@ai-chat/contracts';
import { expect, it } from 'vitest';
import {
  activityCharts,
  bookingForm,
  calculator,
  checklist,
  costScatter,
  draftForm,
  handover,
  planComparison,
  quiz,
  releaseGuide,
  simulator,
} from './examples';
import { clearWidgetState, restoreWidget, saveWidget } from './persistence';
import { readWidgetStorage, writeWidgetStorage } from './persistence-storage';
import { initialWidgetState, updateWidget, widgetRows, widgetSubmission, widgetValues } from './state';
import { parseWidgetNumber } from './controls/number-value';

it('previews only explicitly selected form fields and rejects arbitrary widget tool requests', () => {
  const submit = {
    id: 'preview', type: 'submit', label: 'Review form', prompt: 'Summarize this form', fields: ['share'],
  } as const;
  const draft = {
    id: 'review', type: 'create_mail_draft',
    args: { to: [{ address: 'synthetic@example.test' }], subject: 'Subject', body_text: 'Draft' },
  };
  const parse = (nodes: unknown[]) => parseModelUiBlock({
    type: 'interactive',
    props: {
      title: 'Review form', summary: 'Synthetic form', nodes,
      state: [
        { key: 'share', type: 'text', initial: '', maxLength: 30, multiline: true },
        { key: 'private', type: 'text', initial: '', maxLength: 30 },
      ],
      derived: [{ key: 'hidden', value: [{ type: 'read', key: 'private' }] }],
    },
  });
  const parsed = parse([submit, draft]);
  expect(parsed?.type).toBe('interactive');
  if (parsed?.type !== 'interactive') return;
  const action = parsed.props.nodes[0];
  if (action?.type !== 'submit') throw new Error('Expected a submit node');
  const fields = new Map(parsed.props.state.map((field) => [field.key, field]));
  const input = new Map([['share', 'Line 1\nLine 2'], ['private', 'Never submit']]);
  expect(widgetSubmission(action, fields, input)).toBe('Summarize this form\n\n{\n  "share": "Line 1\\nLine 2"\n}');
  expect(widgetSubmission(action, fields, new Map())).toBeUndefined();
  expect(parse([{ ...submit, fields: ['hidden'] }])).toBeNull();
  expect(parse([{ ...submit, fields: ['share', 'share'] }])).toBeNull();
  expect(parse([{ ...draft, type: 'send_mail' }])).toBeNull();
  expect(parse([{ ...draft, approved: true }])).toBeNull();
  expect(parse([{ ...draft, args: { ...draft.args, subject: 'Subject\r\nOther' } }])).toBeNull();
});

it('validates named facts, timeline steps, and badges without accepting arbitrary styles', () => {
  const parse = (nodes: unknown[]) =>
    parseModelUiBlock({ type: 'interactive', props: { ...handover, nodes } });
  expect(parse(handover.nodes)).not.toBeNull();
  const timeline = handover.nodes.find(
    (node) => node.type === 'timeline' && node.appearance === 'steps',
  );
  if (timeline?.type !== 'timeline') throw new Error('Missing timeline');
  expect(parse([{ ...timeline, items: [timeline.items[0], timeline.items[0]] }])).toBeNull();
  expect(parse([{ ...timeline, appearance: 'timeline' }])).toBeNull();
  expect(parse([{ ...timeline, current: [{ type: 'read', key: 'missing' }] }])).toBeNull();
  expect(parse([{ id: 'badge', type: 'badge', label: 'Ready', tone: 'red' }])).toBeNull();
  expect(
    parse([
      {
        id: 'facts',
        type: 'key_value',
        label: 'Facts',
        items: [
          { label: 'Phase', value: 'A' },
          { label: 'Phase ', value: 'B' },
        ],
      },
    ]),
  ).toBeNull();
});

it('validates real calendar dates within bounds and leaves them transient', () => {
  const parsed = parseModelUiBlock({ type: 'interactive', props: bookingForm });
  if (parsed?.type !== 'interactive') throw new Error('Missing valid booking form');
  const spec = parsed.props;
  const dateCondition = [
    { type: 'read', key: 'pickup' },
    { type: 'literal', value: '2024-02-29' },
    { type: 'op', op: 'eq' },
  ];
  const accepts = (nodes: unknown[]) =>
    parseModelUiBlock({ type: 'interactive', props: { ...spec, nodes } }) !== null;
  expect(
    accepts([
      {
        id: 'checkbox',
        type: 'toggle',
        appearance: 'checkbox',
        label: 'Reminder',
        key: 'reminder',
        when: dateCondition,
      },
    ]),
  ).toBe(false);
  expect(
    accepts([
      { id: 'dates', type: 'group', when: dateCondition },
      { id: 'clear', parent: 'dates', type: 'reset', label: 'Reset pickup' },
    ]),
  ).toBe(false);
  expect(accepts([{ id: 'hint', type: 'text', text: 'Leap day', when: dateCondition }])).toBe(true);
  const initial = initialWidgetState(spec);
  const select = (value: string) =>
    updateWidget(spec, initial, {
      nodeId: 'pickup_date',
      value,
      resetRevision: 0,
    });
  for (const invalid of ['2024-02-30', '2024-2-29', '2024-02-26', '2024-03-04']) {
    expect(select(invalid)).toBe(initial);
  }
  const updated = select('2024-02-29');
  expect(updated.values.get('pickup')).toBe('2024-02-29');
  expect(updated.events).toEqual([]);
  const state = spec.state.map((field) =>
    field.type === 'date' ? { ...field, min: '2024-02-30' } : field,
  );
  expect(parseModelUiBlock({ type: 'interactive', props: { ...spec, state } })).toBeNull();
  const owner = 'date-test-owner';
  const slot = 'a:b:c';
  saveWidget(owner, slot, updated.values);
  expect(readWidgetStorage(owner, 32_000)).not.toContain('2024-02-29');
  expect(restoreWidget(owner, slot, spec).values.get('pickup')).toBe('2024-02-28');
  clearWidgetState(owner);
});

it('allows draft-dependent previews but prevents button actions from persisting draft data', () => {
  const read = (key: string) => ({ type: 'read', key });
  const condition = [read('title'), { type: 'literal', value: '' }, { type: 'op', op: 'eq' }];
  const derived = [
    { key: 'length', value: [read('note'), { type: 'op', op: 'length' }] },
    { key: 'proxy', value: [read('length')] },
  ];
  const accepts = (nodes: unknown[]) =>
    parseModelUiBlock({
      type: 'interactive',
      props: {
        ...draftForm,
        state: [
          ...draftForm.state,
          { key: 'result', type: 'number', initial: 0, min: 0, max: 240 },
        ],
        derived,
        nodes,
      },
    }) !== null;
  const button = {
    type: 'button',
    id: 'apply',
    label: 'Apply',
    set: [{ key: 'result', value: [{ type: 'literal', value: 1 }] }],
  };
  expect(accepts([button])).toBe(true);
  expect(accepts([{ ...button, set: [{ key: 'result', value: [read('proxy')] }] }])).toBe(false);
  expect(accepts([{ ...button, enabled: condition }])).toBe(false);
  expect(
    accepts([
      { type: 'group', id: 'outer', when: condition },
      { type: 'group', id: 'inner', parent: 'outer' },
      { ...button, parent: 'inner' },
    ]),
  ).toBe(false);
  const localWrite = { key: 'title', value: [read('note')] };
  expect(accepts([{ ...button, set: [localWrite] }])).toBe(true);
  expect(accepts([{ ...button, set: [...button.set, localWrite] }])).toBe(false);
});

it('binds bounded text locally without logging or persisting drafts', () => {
  const parsed = parseModelUiBlock({ type: 'interactive', props: draftForm });
  if (parsed?.type !== 'interactive') throw new Error('Missing valid form');
  const spec = parsed.props;
  const start = initialWidgetState(spec);
  const event = { nodeId: 'title_input', resetRevision: 0 };
  for (const value of ['one\ntwo', '\0', 'a'.repeat(41), true]) {
    expect(updateWidget(spec, start, { ...event, value })).toBe(start);
  }
  const title = updateWidget(spec, start, { ...event, value: 'Draft title' });
  const note = updateWidget(spec, title, {
    nodeId: 'note_input',
    resetRevision: 0,
    value: 'one\ntwo',
  });
  const values = widgetValues(spec, note);
  expect(values.get('title')).toBe('Draft title');
  expect(values.get('note')).toBe('one\ntwo');
  expect(
    evaluateWidget(
      [
        { type: 'read', key: 'note' },
        { type: 'op', op: 'length' },
      ],
      values,
    ),
  ).toBe(7);
  expect(
    evaluateWidget(
      [
        { type: 'literal', value: '123' },
        { type: 'op', op: 'number' },
      ],
      values,
    ),
  ).toBeUndefined();
  expect(note.events).toEqual([]);
  const reset = updateWidget(spec, note, { nodeId: 'brief_reset' });
  expect(reset.values).toEqual(start.values);
  expect(updateWidget(spec, reset, { ...event, value: 'stale' })).toBe(reset);
  const owner = 'text-fixture-owner';
  const slot = 'a:b:c';
  const mixed = {
    ...spec,
    state: [...spec.state, { key: 'flag', type: 'boolean' as const, initial: false }],
  };
  saveWidget(owner, slot, new Map([...values, ['flag', true]]));
  expect(readWidgetStorage(owner, 32_000)).toBe(JSON.stringify([[slot, [['flag', true]]]]));
  writeWidgetStorage(
    owner,
    JSON.stringify([
      [
        slot,
        [
          ['title', 'injected'],
          ['flag', true],
        ],
      ],
    ]),
  );
  expect([...restoreWidget(owner, slot, mixed).values]).toEqual([
    ['title', ''],
    ['note', ''],
    ['flag', true],
  ]);
  clearWidgetState(owner);
});

it('accepts bounded literal content inside widgets but rejects malformed or oversized spans', () => {
  const parse = (nodes: unknown[]) =>
    parseModelUiBlock({ type: 'interactive', props: { ...releaseGuide, nodes } });
  expect(parse(releaseGuide.nodes)).not.toBeNull();
  const span = {
    id: 'rich',
    type: 'rich_text',
    spans: [{ text: '<img src="https://invalid.test">' }],
  };
  expect(parse([span])).not.toBeNull();
  expect(parse([{ ...span, spans: [{ text: 'click', emphasis: 'link' }] }])).toBeNull();
  expect(parse([{ ...span, spans: [{ text: ' \t ' }] }])).toBeNull();
  expect(parse([{ ...span, spans: Array(4).fill({ text: 'a'.repeat(210) }) }])).toBeNull();
  expect(parse([{ id: 'list', type: 'list', items: ['  '] }])).toBeNull();
  expect(parse([{ id: 'text', type: 'text', text: 'literal', appearance: 'html' }])).toBeNull();
  expect(parse([{ id: 'text', type: 'text', text: ' \n\t', appearance: 'heading' }])).toBeNull();
  expect(parse([{ id: 'text', type: 'text', text: ' \n\t' }])).not.toBeNull();
});

it('validates pie categories and bounded heatmap coordinates', () => {
  const pie = activityCharts.nodes.find((node) => node.type === 'chart' && node.style === 'pie');
  const heat = activityCharts.nodes.find(
    (node) => node.type === 'chart' && node.style === 'heatmap',
  );
  if (pie?.type !== 'chart' || heat?.type !== 'chart') throw new Error('Missing chart examples');
  const accepts = (node: unknown) =>
    parseModelUiBlock({ type: 'interactive', props: { ...activityCharts, nodes: [node] } }) !==
    null;
  expect(accepts(pie)).toBe(true);
  expect(accepts(heat)).toBe(true);
  expect(accepts({ ...heat, style: 'bar' })).toBe(false);
  expect(accepts({ ...heat, points: [...heat.points, heat.points[0]] })).toBe(false);
  expect(
    accepts({
      ...heat,
      points: [...heat.points, { ...heat.points[0], row: 'API ', label: 'Monday ' }],
    }),
  ).toBe(false);
  expect(
    accepts({ ...heat, points: heat.points.map(({ label, value }) => ({ label, value })) }),
  ).toBe(false);
  expect(
    accepts({
      ...heat,
      points: Array.from({ length: 5 }, (_, i) => ({ ...heat.points[0], row: `Row ${i}` })),
    }),
  ).toBe(false);
  expect(accepts({ ...pie, points: [pie.points[0], pie.points[0]] })).toBe(false);
  for (const label of [' ', 'API ']) {
    expect(accepts({ ...pie, points: [pie.points[0], { ...pie.points[1], label }] })).toBe(false);
  }
  expect(
    accepts({
      ...pie,
      points: Array.from({ length: 9 }, (_, i) => ({ ...pie.points[0], label: `Slice ${i}` })),
    }),
  ).toBe(false);
});

it('allows x bindings only for scatter charts and rejects missing or undeclared coordinates', () => {
  const chart = costScatter.nodes.find((node) => node.type === 'chart');
  if (!chart || chart.type !== 'chart') throw new Error('Missing scatter example');
  const accepts = (node: unknown) =>
    parseModelUiBlock({ type: 'interactive', props: { ...costScatter, nodes: [node] } }) !== null;
  expect(accepts(chart)).toBe(true);
  expect(accepts({ ...chart, style: 'line' })).toBe(false);
  expect(
    accepts({ ...chart, points: chart.points.map(({ label, value }) => ({ label, value })) }),
  ).toBe(false);
  expect(
    accepts({
      ...chart,
      points: chart.points.map((point) => ({ ...point, x: [{ type: 'read', key: 'missing' }] })),
    }),
  ).toBe(false);
});

it('composes valid nested widgets and updates derived values without mutating state', () => {
  for (const props of [calculator, checklist, planComparison, quiz, simulator])
    expect(parseModelUiBlock({ type: 'interactive', props })).not.toBeNull();
  const before = initialWidgetState(calculator);
  const after = updateWidget(calculator, before, { nodeId: 'quantity_input', value: 4 });
  expect(widgetValues(calculator, before).get('total')).toBe(20);
  expect(widgetValues(calculator, after).get('total')).toBe(40);
  expect(updateWidget(calculator, after, { nodeId: 'quantity_input', value: 20 })).toBe(after);
  expect(updateWidget(calculator, after, { nodeId: 'reset' })).toEqual({
    ...before,
    resetRevision: 1,
  });
});

it('rejects invalid expressions, parent cycles, excessive nodes, and unsafe keys', () => {
  const value = new Map([['zero', 0]]);
  expect(
    evaluateWidget(
      [
        { type: 'literal', value: 1 },
        { type: 'read', key: 'zero' },
        { type: 'op', op: '/' },
      ],
      value,
    ),
  ).toBeUndefined();
  expect(
    evaluateWidget(
      [
        { type: 'literal', value: true },
        { type: 'op', op: 'round' },
      ],
      value,
    ),
  ).toBeUndefined();
  expect(
    evaluateWidget(
      Array.from({ length: 33 }, () => ({ type: 'literal', value: true })),
      value,
    ),
  ).toBeUndefined();
  expect(
    validateWidget({ ...calculator, nodes: [{ id: 'cycle', type: 'group', parent: 'cycle' }] }),
  ).toBe(false);
  expect(
    validateWidget({
      ...calculator,
      derived: [{ key: 'loop', value: [{ type: 'read', key: 'loop' }] }],
    }),
  ).toBe(false);
  expect(
    parseModelUiBlock({
      type: 'interactive',
      props: { ...calculator, nodes: Array(33).fill(calculator.nodes[0]) },
    }),
  ).toBeNull();
  expect(
    parseModelUiBlock({
      type: 'interactive',
      props: { ...calculator, state: [{ ...calculator.state[0], key: '__proto__' }] },
    }),
  ).toBeNull();
});

it('validates all transition writes before accepting an action or recording it', () => {
  const before = initialWidgetState(simulator);
  expect(updateWidget(simulator, before, { nodeId: 'stop' })).toBe(before);
  const started = updateWidget(simulator, before, { nodeId: 'start' });
  expect(updateWidget(simulator, started, { nodeId: 'start' })).toBe(started);
  const after = updateWidget(simulator, started, { nodeId: 'stop' });
  expect(after.values.get('running')).toBe(false);
  expect(after.events).toEqual(['Start job', 'Stop job']);
  const invalid = {
    ...quiz,
    nodes: [
      ...quiz.nodes,
      {
        id: 'invalid' as const,
        type: 'button' as const,
        label: 'Invalid',
        set: [
          { key: 'answered', value: [{ type: 'literal' as const, value: true }] },
          { key: 'score', value: [{ type: 'literal' as const, value: 2 }] },
        ],
      },
    ],
  };
  const unanswered = initialWidgetState(invalid);
  expect(updateWidget(invalid, unanswered, { nodeId: 'invalid' })).toBe(unanswered);
});

it('validates table dimensions, headings and expression references', () => {
  const table = {
    id: 'data',
    type: 'data_table',
    label: 'Data',
    headers: ['Label', 'Value'],
    rows: [['Cost', [{ type: 'read', key: 'total' }]]],
  };
  const parse = (patch: Record<string, unknown> = {}) =>
    parseModelUiBlock({
      type: 'interactive',
      props: { ...calculator, nodes: [{ ...table, ...patch }] },
    });
  expect(parse()).not.toBeNull();
  expect(parse({ rows: [['', '']] })).not.toBeNull();
  expect(parse({ label: ' \t ' })).toBeNull();
  expect(parse({ headers: [' \n ', '\t'] })).toBeNull();
  expect(parse({ rows: [['No value']] })).toBeNull();
  expect(parse({ rows: [['Unknown reference', [{ type: 'read', key: 'missing' }]]] })).toBeNull();
  expect(parse({ rows: Array.from({ length: 9 }, () => table.rows[0]) })).toBeNull();
});

it('allows navigation only over bounded labeled section groups', () => {
  const nav = { id: 'planner', type: 'group', label: 'Planner', layout: 'tabs' };
  const group = { id: 'start', parent: 'planner', type: 'group', label: 'Start' };
  const parse = (children: unknown[]) =>
    parseModelUiBlock({ type: 'interactive', props: { ...calculator, nodes: [nav, ...children] } });
  expect(parse([group])).not.toBeNull();
  expect(parse([])).toBeNull();
  expect(parse([{ ...group, label: undefined }])).toBeNull();
  expect(parse([{ id: 'start', parent: 'planner', type: 'text', text: 'Start' }])).toBeNull();
  expect(parse([group, { ...group, id: 'also_start' }])).toBeNull();
  expect(
    parse(Array.from({ length: 7 }, (_, i) => ({ ...group, id: `step_${i}`, label: `Step ${i}` }))),
  ).toBeNull();
});

it('isolates repeated row bindings and rejects nested or oversized expansions', () => {
  const repeat = planComparison.nodes.find((node) => node.type === 'repeat')!;
  const initial = initialWidgetState(planComparison);
  const values = widgetValues(planComparison, initial);
  expect(
    widgetRows(repeat, values).map(({ id, bindings }) => [id, bindings.get('unit_price')]),
  ).toEqual([
    ['basic', 9],
    ['team', 15],
  ]);
  expect(values.has('unit_price')).toBe(false);
  const visible = updateWidget(planComparison, initial, { nodeId: 'archived_input', value: true });
  expect(widgetRows(repeat, widgetValues(planComparison, visible)).map(({ id }) => id)).toEqual([
    'basic',
    'team',
    'legacy',
  ]);
  const metric = {
    type: 'metric',
    parent: repeat.id,
    id: 'item_price',
    label: 'Price',
    value: [{ type: 'read', key: 'unit_price' }],
  };
  const parse = (nodes: unknown[]) =>
    parseModelUiBlock({
      type: 'interactive',
      props: { ...planComparison, nodes },
    });
  expect(parse([repeat, metric])).not.toBeNull();
  expect(parse([repeat, { ...metric, parent: undefined }])).toBeNull();
  expect(parse([{ ...repeat, keys: ['seats', 'available'] }, metric])).toBeNull();
  expect(parse([{ ...repeat, rows: [repeat.rows[0], repeat.rows[0]] }, metric])).toBeNull();
  expect(parse([{ ...repeat, keys: ['unit_price'] }, metric])).toBeNull();
  expect(parse([repeat, { ...repeat, parent: repeat.id, id: 'nested' }])).toBeNull();
  expect(
    parse([
      repeat,
      {
        type: 'toggle',
        id: 'forbidden',
        parent: repeat.id,
        label: 'Toggle',
        key: 'include_archived',
      },
    ]),
  ).toBeNull();
  const rows = Array.from({ length: 8 }, (_, i) => ({
    id: `row_${i}`,
    label: 'Plan',
    values: [9, true],
  }));
  const template = Array.from({ length: 11 }, (_, i) => ({ ...metric, id: `metric_${i}` }));
  expect(parse([{ ...repeat, rows }, ...template.slice(1)])).not.toBeNull();
  expect(parse([{ ...repeat, rows }, ...template])).toBeNull();
});

it('accepts finite numeric entries and only declared choice values', () => {
  const initial = initialWidgetState(calculator);
  const parsed = parseWidgetNumber(' 45,5 ', 0, 100);
  const feeEvent = { nodeId: 'fee_input', value: parsed, resetRevision: initial.resetRevision };
  const precise = updateWidget(calculator, initial, feeEvent);
  expect(widgetValues(calculator, precise).get('total')).toBe(65.5);
  expect(precise.events).toEqual([]);
  for (const text of ['11', 'Infinity', '0x6', '1e500', '', '2,5.1'])
    expect(parseWidgetNumber(text, 1, 10)).toBeUndefined();
  expect(updateWidget(calculator, precise, { nodeId: 'budget_input', value: 60 })).toBe(precise);
  const extended = updateWidget(calculator, precise, { nodeId: 'budget_input', value: 100 });
  expect(extended.values.get('budget')).toBe(100);
  expect(updateWidget(calculator, extended, { nodeId: 'budget_input', value: 100 })).toBe(extended);
  const reset = updateWidget(calculator, extended, { nodeId: 'reset' });
  expect(updateWidget(calculator, reset, feeEvent)).toBe(reset);
  expect(
    updateWidget(calculator, reset, { ...feeEvent, resetRevision: reset.resetRevision }).values.get(
      'fee',
    ),
  ).toBe(parsed);
  const state = calculator.state.map((field) =>
    field.type === 'choice' ? { ...field, options: [field.options[0], field.options[0]] } : field,
  );
  expect(parseModelUiBlock({ type: 'interactive', props: { ...calculator, state } })).toBeNull();
});

it('bounds restored state, isolates owners and removes data on sign-out', () => {
  const slot = 'chat:message:widget';
  saveWidget(
    'owner-a',
    slot,
    new Map([
      ['quantity', 6],
      ['price', 1000],
      ['extra', 1],
      ['budget', 60],
    ]),
  );
  expect([...restoreWidget('owner-a', slot, calculator).values]).toEqual([
    ['quantity', 6],
    ['price', 10],
    ['fee', 0],
    ['budget', 50],
  ]);
  expect(restoreWidget('owner-b', slot, calculator)).toEqual(initialWidgetState(calculator));
  expect(restoreWidget('owner-a', 'another-chat:message:widget', calculator)).toEqual(
    initialWidgetState(calculator),
  );
  saveWidget('owner-a', 'another-chat:message:widget', new Map([['quantity', 3]]));
  clearWidgetState('owner-a', 'another-chat');
  expect(restoreWidget('owner-a', 'another-chat:message:widget', calculator)).toEqual(
    initialWidgetState(calculator),
  );
  expect(restoreWidget('owner-a', slot, calculator).values.get('quantity')).toBe(6);
  clearWidgetState('owner-a');
  expect(restoreWidget('owner-a', slot, calculator)).toEqual(initialWidgetState(calculator));
});
