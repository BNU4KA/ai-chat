import {
  evaluateWidget,
  isWidgetValue,
  type WidgetNode,
  type WidgetSpec,
  type WidgetValue,
  type WidgetValues,
} from '@ai-chat/contracts';

export interface WidgetState {
  values: WidgetValues;
  events: readonly string[];
  resetRevision: number;
}

export interface WidgetEvent {
  nodeId: string;
  value?: WidgetValue;
  resetRevision?: number;
}

export function initialWidgetState(spec: WidgetSpec): WidgetState {
  return {
    values: new Map(spec.state.map((field) => [field.key, field.initial])),
    events: [],
    resetRevision: 0,
  };
}

export function widgetValues(spec: WidgetSpec, state: WidgetState): WidgetValues {
  if (!spec.derived?.length) return state.values;
  const values = new Map(state.values);
  for (const expression of spec.derived) {
    const value = evaluateWidget(expression.value, values);
    if (value !== undefined) values.set(expression.key, value);
  }
  return values;
}

export function visibleWidgetNode(node: WidgetNode, values: WidgetValues): boolean {
  return !node.when || evaluateWidget(node.when, values) === true;
}

export function widgetSubmission(
  node: Extract<WidgetNode, { type: 'submit' }>,
  fields: ReadonlyMap<string, WidgetSpec['state'][number]>,
  values: WidgetValues,
) {
  const entries: [string, WidgetValue][] = [];
  for (const key of node.fields ?? []) {
    const field = fields.get(key);
    const value = values.get(key);
    if (!field || !isWidgetValue(field, value)) return undefined;
    entries.push([key, value]);
  }
  return entries.length
    ? `${node.prompt}\n\n${JSON.stringify(Object.fromEntries(entries), null, 2)}`
    : node.prompt;
}

export function widgetRows(node: Extract<WidgetNode, { type: 'repeat' }>, values: WidgetValues) {
  return node.rows.flatMap((row) => {
    const bindings = new Map(values);
    node.keys.forEach((key, index) => {
      const value = row.values[index];
      if (value !== undefined) bindings.set(key, value);
    });
    if (node.where && evaluateWidget(node.where, bindings) !== true) return [];
    return [{ id: row.id, label: row.label, bindings }];
  });
}

export function updateWidget(
  spec: WidgetSpec,
  state: WidgetState,
  event: WidgetEvent,
): WidgetState {
  const node = spec.nodes.find(({ id }) => id === event.nodeId);
  if (!node) return state;
  const values = widgetValues(spec, state);
  let ancestor: WidgetNode | undefined = node;
  for (let level = 0; ancestor; level++) {
    if (level >= 5 || !visibleWidgetNode(ancestor, values)) return state;
    const parent: string | undefined = ancestor.parent;
    ancestor = parent ? spec.nodes.find(({ id }) => id === parent) : undefined;
  }
  if (node.type === 'reset')
    return { ...initialWidgetState(spec), resetRevision: state.resetRevision + 1 };
  if (
    node.type !== 'slider' &&
    node.type !== 'toggle' &&
    node.type !== 'button' &&
    node.type !== 'number_input' &&
    node.type !== 'text_input' &&
    node.type !== 'date_input' &&
    node.type !== 'choice'
  )
    return state;
  if (node.type === 'button' && node.enabled && evaluateWidget(node.enabled, values) !== true)
    return state;
  if (
    (node.type === 'number_input' || node.type === 'text_input' || node.type === 'date_input') &&
    event.resetRevision !== state.resetRevision
  )
    return state;
  if (
    (node.type === 'choice' || node.type === 'text_input' || node.type === 'date_input') &&
    state.values.get(node.key) === event.value
  )
    return state;

  const changes =
    node.type === 'button'
      ? node.set.map(({ key, value }) => [key, evaluateWidget(value, values)] as const)
      : [[node.key, event.value] as const];
  const next = new Map(state.values);
  for (const [key, value] of changes) {
    const field = spec.state.find((field) => field.key === key);
    if (!field || !isWidgetValue(field, value)) return state;
    next.set(key, value);
  }
  const events =
    node.type === 'slider' ||
    node.type === 'number_input' ||
    node.type === 'text_input' ||
    node.type === 'date_input'
      ? state.events
      : [...state.events.slice(-19), node.label];
  return { ...state, values: next, events };
}
