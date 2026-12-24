import { evaluateWidget, parseModelUiBlock, z, type WidgetExpression } from '@ai-chat/contracts';

// Keep the provider schema small. The widget contract enforces field names,
// ranges, step sizes, expression lengths and label limits before display.
const calculator = z.strictObject({
  kind: z.enum(['calculator']),
  title: z.string(),
  summary: z.string(),
  inputs: z.array(
    z.strictObject({
      key: z.string(),
      label: z.string(),
      min: z.number(),
      max: z.number(),
      initial: z.number(),
      step: z.number(),
    }),
  ),
  result: z.string(),
  unit: z.string(),
  expected: z.number(),
  postfix: z.array(z.string()),
});

function embeddedSchema(shape: z.ZodObject) {
  const schema = z.toJSONSchema(shape);
  delete schema.$schema;
  return schema;
}

export const calculatorSchema = embeddedSchema(calculator);

const hierarchy = z.strictObject({
  kind: z.enum(['hierarchy']),
  title: z.string(),
  items: z.array(z.strictObject({ label: z.string(), parent: z.number() })),
});

export const hierarchySchema = embeddedSchema(hierarchy);

export function decodeHierarchy(value: unknown) {
  const parsed = hierarchy.safeParse(value);
  if (!parsed.success) return null;
  const { title, items } = parsed.data;
  if (items.length < 2 || items.length > 12 || items[0]?.parent !== 0) return null;
  // One-based backward references guarantee a single connected tree with no cycles.
  if (
    items.some(
      ({ parent, label }, i) =>
        !label.trim() || !Number.isInteger(parent) || (i > 0 && (parent < 1 || parent > i)),
    )
  )
    return null;
  return parseModelUiBlock({
    type: 'diagram',
    props: {
      kind: 'tree',
      title,
      nodes: items.map(({ label }, i) => ({ id: 'n' + (i + 1), label })),
      edges: items.slice(1).map(({ parent }, i) => ({ from: 'n' + parent, to: 'n' + (i + 2) })),
    },
  });
}

export function decodeCalculator(value: unknown) {
  const parsed = calculator.safeParse(value);
  if (!parsed.success) return null;
  const { title, summary, inputs, result, unit, postfix } = parsed.data;
  if (inputs.length < 1 || inputs.length > 4 || postfix.length > 32) return null;
  const initial = new Map(inputs.map((i) => [i.key, i.initial]));
  const unused = new Set(initial.keys());
  const expression: WidgetExpression = [];
  for (const token of postfix) {
    if (initial.has(token)) {
      unused.delete(token);
      expression.push({ type: 'read', key: token });
    } else if (/^-?\d+(?:\.\d+)?$/.test(token)) {
      expression.push({ type: 'literal', value: Number(token) });
    } else if (
      token === '+' ||
      token === '-' ||
      token === '*' ||
      token === '/' ||
      token === 'round'
    ) {
      expression.push({ type: 'op', op: token });
    } else return null;
  }
  const actual = evaluateWidget(expression, initial);
  const { expected } = parsed.data;
  // Allow normal rounding to the supplied precision, but never silently rescale units.
  const tolerance = Math.max(
    Math.abs(expected) * 0.001,
    Number.isInteger(expected) && expected !== 0 ? 0.5 : 0.005,
  );
  if (unused.size || typeof actual !== 'number' || Math.abs(actual - expected) > tolerance)
    return null;
  return parseModelUiBlock({
    type: 'interactive',
    props: {
      title,
      summary,
      state: inputs.map(({ key, min, max, initial }) => ({
        type: 'number',
        key,
        min,
        max,
        initial,
      })),
      nodes: [
        ...inputs.map(({ key, label, step }, i) => ({
          id: 'input' + i,
          type: 'slider',
          key,
          label,
          step,
        })),
        { type: 'metric', id: 'result', label: result, suffix: unit, value: expression },
      ],
    },
  });
}

const graph = z.strictObject({
  kind: z.enum(['diagram']),
  title: z.string(),
  layout: z.enum(['network', 'flow', 'architecture', 'sequence', 'state']),
  labels: z.array(z.string()),
  edges: z.array(z.strictObject({ from: z.number(), to: z.number(), label: z.string() })),
});

export const graphSchema = embeddedSchema(graph);

export function decodeGraph(value: unknown) {
  const parsed = graph.safeParse(value);
  if (!parsed.success) return null;
  const { title, layout, labels, edges } = parsed.data;
  if (labels.length > 12 || edges.length > 20 || labels.some((label) => !label.trim())) return null;
  return parseModelUiBlock({
    type: 'diagram',
    props: {
      kind: layout,
      title,
      nodes: labels.map((label, i) => ({ id: 'n' + (i + 1), label })),
      edges: edges.map(({ from, to, label }) => ({
        from: 'n' + from,
        to: 'n' + to,
        ...(label ? { label } : {}),
      })),
    },
  });
}
