import { z } from 'zod';

const key = z.string().regex(/^[a-z][a-z0-9_]{0,23}$/);
const scalar = z.union([z.number().min(-1e9).max(1e9), z.boolean()]);
const fieldText = z.string().max(240);
const isoDate = z.string().regex(/^[1-9]\d{3}-\d{2}-\d{2}$/);
const value = z.union([scalar, fieldText]);
const label = z.string().min(1).max(120);
const operators = [
  '+',
  '-',
  '*',
  '/',
  'min',
  'max',
  'round',
  '<',
  '>',
  'eq',
  'and',
  'or',
  'not',
  'number',
  'length',
] as const;
const instruction = z.discriminatedUnion('type', [
  z.object({ type: z.literal('literal'), value }).strict(),
  z.object({ type: z.literal('read'), key }).strict(),
  z.object({ type: z.literal('op'), op: z.enum(operators) }).strict(),
]);
const expression = z.array(instruction).min(1).max(32);
const tableCell = z.union([z.string().max(120), expression]);
const nonBlankLabel = label.regex(/\S/);
const base = { id: key, parent: key.optional(), when: expression.optional() };
const draftIntent = z
  .object({
    to: z.array(z.object({ address: z.email().max(254) }).strict()).min(1).max(5),
    subject: z.string().max(200).regex(/^[^\r\n]*$/),
    body_text: z.string().max(2000),
  })
  .strict();

export const widgetActionRefSchema = z
  .object({ message_id: z.uuid(), block_id: z.string().regex(/^widget-\d{1,2}$/), action_id: key })
  .strict();

const node = z.discriminatedUnion('type', [
  z
    .object({
      ...base,
      type: z.literal('group'),
      label: label.optional(),
      layout: z.enum(['stack', 'columns', 'tabs', 'accordion']).optional(),
    })
    .strict(),
  z
    .object({
      ...base,
      type: z.literal('text'),
      text: z.string().min(1).max(800),
      appearance: z.enum(['paragraph', 'heading', 'quote', 'caption']).optional(),
    })
    .strict()
    .refine(
      ({ appearance, text }) => appearance !== 'heading' || !!text.trim(),
      'Heading must not be blank',
    ),
  z
    .object({
      ...base,
      type: z.literal('rich_text'),
      spans: z
        .array(
          z
            .object({
              text: z.string().min(1).max(240),
              emphasis: z.enum(['strong', 'italic', 'code']).optional(),
            })
            .strict(),
        )
        .min(1)
        .max(12),
    })
    .strict(),
  z
    .object({
      ...base,
      type: z.literal('list'),
      ordered: z.boolean().optional(),
      items: z.array(z.string().min(1).max(240)).min(1).max(8),
    })
    .strict(),
  z.object({ ...base, type: z.literal('divider') }).strict(),
  z
    .object({
      ...base,
      type: z.literal('badge'),
      label: nonBlankLabel,
      tone: z.enum(['neutral', 'info', 'success', 'warning']).optional(),
    })
    .strict(),
  z
    .object({
      ...base,
      type: z.literal('repeat'),
      label: nonBlankLabel,
      keys: z.array(key).min(1).max(6),
      rows: z
        .array(
          z
            .object({
              id: key,
              label: nonBlankLabel,
              values: z.array(scalar).min(1).max(6),
            })
            .strict(),
        )
        .min(1)
        .max(8),
      where: expression.optional(),
    })
    .strict(),
  z
    .object({
      ...base,
      type: z.literal('slider'),
      label,
      key,
      step: z.number().min(0.001).max(1e9).optional(),
    })
    .strict(),
  z
    .object({
      ...base,
      type: z.literal('toggle'),
      label,
      key,
      appearance: z.enum(['switch', 'checkbox']).optional(),
    })
    .strict(),
  z.object({ ...base, type: z.literal('number_input'), label, key }).strict(),
  z.object({ ...base, type: z.literal('text_input'), label: nonBlankLabel, key }).strict(),
  z.object({ ...base, type: z.literal('date_input'), label: nonBlankLabel, key }).strict(),
  z
    .object({
      ...base,
      type: z.literal('choice'),
      label,
      key,
      appearance: z.enum(['radio', 'select']).optional(),
    })
    .strict(),
  z
    .object({
      ...base,
      type: z.literal('data_table'),
      label: nonBlankLabel,
      headers: z.array(nonBlankLabel).min(2).max(6),
      rows: z.array(z.array(tableCell).min(2).max(6)).min(1).max(8),
    })
    .strict(),
  z
    .object({
      ...base,
      type: z.literal('key_value'),
      label: nonBlankLabel,
      items: z
        .array(z.object({ label: nonBlankLabel, value: tableCell }).strict())
        .min(1)
        .max(8),
    })
    .strict(),
  z
    .object({
      ...base,
      type: z.literal('timeline'),
      label: nonBlankLabel,
      appearance: z.enum(['timeline', 'steps']).optional(),
      current: expression.optional(),
      items: z
        .array(
          z
            .object({
              id: key,
              label: nonBlankLabel,
              detail: z.string().min(1).max(240).optional(),
              at: nonBlankLabel.optional(),
            })
            .strict(),
        )
        .min(1)
        .max(8),
    })
    .strict(),
  z
    .object({
      ...base,
      type: z.literal('metric'),
      label,
      value: expression,
      suffix: z.string().max(20).optional(),
    })
    .strict(),
  z
    .object({
      ...base,
      type: z.literal('progress'),
      label,
      value: expression,
      max: z.number().min(0.001).max(1e9),
    })
    .strict(),
  z
    .object({
      ...base,
      type: z.literal('chart'),
      label,
      style: z.enum(['bar', 'line', 'area', 'scatter', 'pie', 'heatmap']),
      points: z
        .array(
          z
            .object({
              label,
              value: expression,
              x: expression.optional(),
              row: nonBlankLabel.optional(),
            })
            .strict(),
        )
        .min(2)
        .max(16),
    })
    .strict(),
  z
    .object({
      ...base,
      type: z.literal('button'),
      label,
      enabled: expression.optional(),
      set: z
        .array(z.object({ key, value: expression }).strict())
        .min(1)
        .max(8),
    })
    .strict(),
  z.object({ ...base, type: z.literal('reset'), label }).strict(),
  z.object({ ...base, type: z.literal('log'), label }).strict(),
  z
    .object({
      ...base,
      type: z.literal('submit'),
      label: nonBlankLabel,
      prompt: z.string().min(1).max(400).regex(/\S/),
      fields: z.array(key).max(8).optional(),
    })
    .strict()
    .describe('A reviewed follow-up. Include only form fields needed for the next message.'),
  z.object({ ...base, type: z.literal('create_mail_draft'), args: draftIntent }).strict()
    .describe('Offer an unsent Gmail draft only when requested. A separate exact-argument approval is required.'),
]);
const field = z.discriminatedUnion('type', [
  z
    .object({
      key,
      type: z.literal('number'),
      initial: z.number(),
      min: z.number(),
      max: z.number(),
    })
    .strict(),
  z.object({ key, type: z.literal('boolean'), initial: z.boolean() }).strict(),
  z.object({ key, type: z.literal('date'), initial: isoDate, min: isoDate, max: isoDate }).strict(),
  z
    .object({
      key,
      type: z.literal('text'),
      initial: fieldText,
      maxLength: z.number().int().min(1).max(240),
      multiline: z.boolean().optional(),
    })
    .strict(),
  z
    .object({
      key,
      type: z.literal('choice'),
      initial: z.number().int().min(-1e9).max(1e9),
      options: z
        .array(
          z
            .object({
              value: z.number().int().min(-1e9).max(1e9),
              label,
            })
            .strict(),
        )
        .min(2)
        .max(8),
    })
    .strict(),
]);

export const interactiveWidgetSchema = z
  .object({
    type: z.literal('interactive'),
    props: z
      .object({
        title: label,
        summary: z.string().min(1).max(400),
        state: z.array(field).max(12),
        derived: z
          .array(z.object({ key, value: expression }).strict())
          .max(12)
          .optional(),
        nodes: z.array(node).min(1).max(32),
      })
      .strict(),
  })
  .strict();

export type WidgetSpec = z.infer<typeof interactiveWidgetSchema>['props'];
export type WidgetNode = z.infer<typeof node>;
export type WidgetField = z.infer<typeof field>;
export type WidgetExpression = z.infer<typeof expression>;
export type WidgetValue = z.infer<typeof value>;
export type WidgetValues = ReadonlyMap<string, WidgetValue>;
export type WidgetActionRef = z.infer<typeof widgetActionRefSchema>;

const unary = (op: (typeof operators)[number]) =>
  op === 'round' || op === 'not' || op === 'number' || op === 'length';
const validNumber = (value: number) => Number.isFinite(value) && Math.abs(value) <= 1e9;
const safeText = (text: string) => !text.includes('\0') && !/[\uD800-\uDFFF]/u.test(text);
const validInputText = (text: string) =>
  safeText(text) && !/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/u.test(text);
const validDate = (text: string) => {
  if (!/^[1-9]\d{3}-\d{2}-\d{2}$/.test(text)) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === text;
};

function operate(op: (typeof operators)[number], left: WidgetValue, right?: WidgetValue) {
  if (op === 'eq') return typeof left === typeof right ? left === right : undefined;
  if (op === 'not') return typeof left === 'boolean' ? !left : undefined;
  if (op === 'number') return typeof left === 'string' ? undefined : Number(left);
  if (op === 'length') return typeof left === 'string' ? left.length : undefined;
  if (op === 'and' || op === 'or') {
    if (typeof left !== 'boolean' || typeof right !== 'boolean') return undefined;
    return op === 'and' ? left && right : left || right;
  }
  if (typeof left !== 'number') return undefined;
  if (op === 'round') return Math.round(left);
  if (typeof right !== 'number') return undefined;
  switch (op) {
    case '+':
      return left + right;
    case '-':
      return left - right;
    case '*':
      return left * right;
    case '/':
      return right === 0 ? undefined : left / right;
    case 'min':
      return Math.min(left, right);
    case 'max':
      return Math.max(left, right);
    case '<':
      return left < right;
    case '>':
      return left > right;
  }
}

export function evaluateWidget(
  expression: WidgetExpression,
  values: WidgetValues,
): WidgetValue | undefined {
  if (expression.length > 32) return undefined;
  const stack: WidgetValue[] = [];
  for (const token of expression) {
    let value: WidgetValue | undefined;
    if (token.type === 'literal') value = token.value;
    else if (token.type === 'read') value = values.get(token.key);
    else {
      const last = stack.pop();
      if (last === undefined) return undefined;
      if (unary(token.op)) value = operate(token.op, last);
      else {
        const first = stack.pop();
        if (first === undefined) return undefined;
        value = operate(token.op, first, last);
      }
    }
    if (
      value === undefined ||
      (typeof value === 'number' && !validNumber(value)) ||
      (typeof value === 'string' && (value.length > 240 || !validInputText(value)))
    )
      return undefined;
    stack.push(value);
  }
  return stack.length === 1 ? stack[0] : undefined;
}

function expressionUses(expression: WidgetExpression | undefined, names: ReadonlySet<string>) {
  if (!expression) return true;
  let depth = 0;
  for (const token of expression) {
    if (token.type === 'read' && !names.has(token.key)) return false;
    if (token.type === 'literal' && typeof token.value === 'string' && !validInputText(token.value))
      return false;
    if (token.type !== 'op') depth++;
    else if (depth < (unary(token.op) ? 1 : 2)) return false;
    else if (!unary(token.op)) depth--;
  }
  return depth === 1;
}

export function isWidgetValue(field: WidgetField, value: unknown): value is WidgetValue {
  if (field.type === 'boolean') return typeof value === 'boolean';
  if (field.type === 'choice') return field.options.some((option) => option.value === value);
  if (field.type === 'date')
    return (
      typeof value === 'string' && validDate(value) && value >= field.min && value <= field.max
    );
  if (field.type === 'text') {
    return (
      typeof value === 'string' &&
      value.length <= field.maxLength &&
      validInputText(value) &&
      (field.multiline === true || !/[\n\t\u2028\u2029]/u.test(value))
    );
  }
  return (
    typeof value === 'number' && validNumber(value) && value >= field.min && value <= field.max
  );
}

interface NodeScope {
  depth: number;
  reads: ReadonlySet<string>;
  copies?: number;
  transientCondition?: boolean;
}

const repeatable = new Set<WidgetNode['type']>([
  'group',
  'text',
  'rich_text',
  'list',
  'divider',
  'badge',
  'data_table',
  'key_value',
  'timeline',
  'metric',
  'progress',
  'chart',
]);

export function validateWidget(spec: WidgetSpec) {
  if (!safeText(spec.title) || !safeText(spec.summary)) return false;
  const fields = new Map<string, WidgetField>();
  const names = new Set<string>();
  const transient = new Set<string>();
  const readsTransient = (expression: WidgetExpression | undefined) =>
    expression?.some((token) => token.type === 'read' && transient.has(token.key)) ?? false;
  for (const field of spec.state) {
    if (names.has(field.key) || !isWidgetValue(field, field.initial)) return false;
    if (field.type === 'date' && (!validDate(field.min) || !validDate(field.max))) return false;
    if (
      field.type === 'number' &&
      (!validNumber(field.min) || !validNumber(field.max) || field.min >= field.max)
    )
      return false;
    if (
      field.type === 'choice' &&
      (new Set(field.options.map(({ value }) => value)).size !== field.options.length ||
        field.options.some(({ label }) => !safeText(label)))
    )
      return false;
    fields.set(field.key, field);
    names.add(field.key);
    if (field.type === 'text' || field.type === 'date') transient.add(field.key);
  }
  for (const item of spec.derived ?? []) {
    if (names.has(item.key) || !expressionUses(item.value, names)) return false;
    names.add(item.key);
    if (readsTransient(item.value)) transient.add(item.key);
  }
  const hasSavedFields = spec.state.some(({ key }) => !transient.has(key));
  const root: NodeScope = { depth: 0, reads: names };
  const groups = new Map<string, NodeScope>();
  const sections = new Map<string, Set<string>>();
  const ids = new Set<string>();
  let expanded = 0;
  for (const item of spec.nodes) {
    const scope = item.parent ? groups.get(item.parent) : root;
    if (!scope || scope.depth >= 5 || ids.has(item.id) || !expressionUses(item.when, scope.reads))
      return false;
    const transientCondition = scope.transientCondition || readsTransient(item.when);
    if (
      transientCondition &&
      ((item.type === 'reset' && hasSavedFields) ||
        item.type === 'slider' ||
        item.type === 'toggle' ||
        item.type === 'number_input' ||
        item.type === 'choice')
    )
      return false;
    ids.add(item.id);
    expanded += (scope.copies ?? 1) + (item.type === 'repeat' ? item.rows.length : 0);
    if (expanded > 96 || (scope.copies !== undefined && !repeatable.has(item.type))) return false;
    if ('label' in item && item.label && !safeText(item.label)) return false;
    const siblings = item.parent ? sections.get(item.parent) : undefined;
    if (siblings) {
      if (item.type !== 'group' || !item.label?.trim() || siblings.has(item.label.trim()))
        return false;
      siblings.add(item.label.trim());
      if (siblings.size > 6) return false;
    }
    switch (item.type) {
      case 'group':
        groups.set(item.id, { ...scope, depth: scope.depth + 1, transientCondition });
        if (item.layout === 'tabs' || item.layout === 'accordion') {
          if (scope.copies !== undefined || !item.label?.trim()) return false;
          sections.set(item.id, new Set());
        }
        break;
      case 'repeat': {
        const reads = new Set([...scope.reads, ...item.keys]);
        if (
          reads.size !== scope.reads.size + item.keys.length ||
          new Set(item.rows.map(({ id }) => id)).size !== item.rows.length ||
          item.rows.some((row) => row.values.length !== item.keys.length || !safeText(row.label)) ||
          !expressionUses(item.where, reads)
        )
          return false;
        groups.set(item.id, {
          depth: scope.depth + 1,
          reads,
          copies: item.rows.length,
          transientCondition,
        });
        break;
      }
      case 'text':
        if (!safeText(item.text)) return false;
        break;
      case 'rich_text':
        if (
          !item.spans.some(({ text }) => text.trim()) ||
          item.spans.some(({ text }) => !safeText(text)) ||
          item.spans.reduce((length, { text }) => length + text.length, 0) > 800
        )
          return false;
        break;
      case 'list':
        if (item.items.some((text) => !text.trim() || !safeText(text))) return false;
        break;
      case 'divider':
      case 'badge':
        break;
      case 'slider': {
        const field = fields.get(item.key);
        if (field?.type !== 'number' || (item.step ?? 1) > field.max - field.min) return false;
        break;
      }
      case 'toggle':
        if (fields.get(item.key)?.type !== 'boolean') return false;
        break;
      case 'number_input':
        if (fields.get(item.key)?.type !== 'number') return false;
        break;
      case 'text_input':
        if (fields.get(item.key)?.type !== 'text') return false;
        break;
      case 'date_input':
        if (fields.get(item.key)?.type !== 'date') return false;
        break;
      case 'choice':
        if (fields.get(item.key)?.type !== 'choice') return false;
        break;
      case 'data_table':
        if (
          item.headers.some((header) => !safeText(header)) ||
          item.rows.some(
            (row) =>
              row.length !== item.headers.length ||
              row.some((cell) =>
                typeof cell === 'string' ? !safeText(cell) : !expressionUses(cell, scope.reads),
              ),
          )
        )
          return false;
        break;
      case 'key_value':
        if (
          new Set(item.items.map(({ label }) => label.trim())).size !== item.items.length ||
          item.items.some(
            ({ label, value }) =>
              !safeText(label) ||
              (typeof value === 'string' ? !safeText(value) : !expressionUses(value, scope.reads)),
          )
        )
          return false;
        break;
      case 'timeline':
        if (
          (item.current !== undefined && item.appearance !== 'steps') ||
          !expressionUses(item.current, scope.reads) ||
          new Set(item.items.map(({ id }) => id)).size !== item.items.length ||
          item.items.some(
            ({ label, detail, at }) =>
              !safeText(label) ||
              (detail !== undefined && (!detail.trim() || !safeText(detail))) ||
              (at !== undefined && !safeText(at)),
          )
        )
          return false;
        break;
      case 'metric':
        if (!expressionUses(item.value, scope.reads) || (item.suffix && !safeText(item.suffix)))
          return false;
        break;
      case 'progress':
        if (!expressionUses(item.value, scope.reads)) return false;
        break;
      case 'chart': {
        const heatmap = item.style === 'heatmap';
        const pie = item.style === 'pie';
        if (
          item.points.some(
            (point) =>
              !safeText(point.label) ||
              ((heatmap || pie) && point.label !== point.label.trim()) ||
              !expressionUses(point.value, scope.reads) ||
              (item.style === 'scatter') !== (point.x !== undefined) ||
              heatmap !== (point.row !== undefined) ||
              (point.row !== undefined &&
                (!safeText(point.row) || point.row !== point.row.trim())) ||
              !expressionUses(point.x, scope.reads),
          )
        )
          return false;
        if (heatmap) {
          const rows = new Set(item.points.map(({ row }) => row));
          const columns = new Set(item.points.map(({ label }) => label));
          const cells = new Set(item.points.map(({ row, label }) => JSON.stringify([row, label])));
          if (rows.size > 4 || columns.size > 4 || cells.size !== item.points.length) return false;
        }
        if (
          pie &&
          (item.points.length > 8 ||
            new Set(item.points.map(({ label }) => label)).size !== item.points.length)
        )
          return false;
        break;
      }
      case 'button':
        if (
          !expressionUses(item.enabled, names) ||
          new Set(item.set.map(({ key }) => key)).size !== item.set.length ||
          item.set.some(({ key, value }) => !fields.has(key) || !expressionUses(value, names)) ||
          (item.set.some(({ key }) => !transient.has(key)) &&
            (transientCondition ||
              readsTransient(item.enabled) ||
              item.set.some(({ value }) => readsTransient(value))))
        )
          return false;
        break;
      case 'submit': {
        const keys = item.fields ?? [];
        if (
          !validInputText(item.prompt) ||
          new Set(keys).size !== keys.length ||
          keys.some((key) => !fields.has(key))
        )
          return false;
        break;
      }
      case 'create_mail_draft':
        if (!validInputText(item.args.subject) || !validInputText(item.args.body_text)) return false;
        break;
    }
  }
  return [...sections.values()].every((children) => children.size > 0);
}
