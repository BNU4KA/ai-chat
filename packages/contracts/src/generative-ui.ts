import { mapCodes } from './map-codes.ts';
import { z } from 'zod';
import { diagramWidgetSchema, validateDiagram } from './ui-diagram.ts';
import { galleryWidgetSchema, modelGallerySchema } from './ui-media.ts';
import { interactiveWidgetSchema, validateWidget } from './ui-widget.ts';

const cell = z.string().max(240);
const table = z
  .object({
    type: z.literal('comparison_table'),
    props: z
      .object({
        headers: z.array(cell).min(2).max(8),
        rows: z.array(z.array(cell).min(2).max(8)).min(1).max(24),
      })
      .strict(),
  })
  .strict();
const code = z
  .object({
    type: z.literal('code'),
    props: z
      .object({
        language: z
          .string()
          .max(32)
          .regex(/^[a-zA-Z0-9_+#.-]*$/),
        source: z.string().max(6000),
      })
      .strict(),
  })
  .strict();
export const MAX_DEVELOPER_SOURCE_CHARS = 6000;
const developer = z
  .object({
    type: z.literal('developer'),
    props: z
      .object({
        kind: z.enum(['json', 'diff', 'terminal', 'editor']),
        source: z.string().min(1).max(MAX_DEVELOPER_SOURCE_CHARS),
      })
      .strict(),
  })
  .strict();
const entryId = z.string().regex(/^[a-z][a-z0-9_-]{0,31}$/);
const fileTreeEntry = z
  .object({
    id: entryId,
    parent: entryId.optional(),
    kind: z.enum(['file', 'directory']),
    name: z.string().min(1).max(100),
  })
  .strict();
const fileTree = z
  .object({
    type: z.literal('file_tree'),
    props: z
      .object({
        entries: z
          .array(fileTreeEntry)
          .min(1)
          .max(32)
          .refine(validFileTree, 'Invalid file tree hierarchy'),
      })
      .strict(),
  })
  .strict();

const mapLabel = z.string().trim().min(1).max(90).refine(
  (text) => safeText(text) && !displayControl.test(text) && !/[\r\n\t]/.test(text),
);
const mapWidget = z.strictObject({
  type: z.literal('map'),
  props: z.strictObject({
    title: mapLabel,
    routes: z.array(z.array(z.number().int().min(1).max(16)).min(2).max(17)).max(3).optional(),
    markers: z.array(z.strictObject({
      label: mapLabel,
      lat: z.number().min(-85).max(85),
      lon: z.number().min(-180).max(180),
    })).max(16).default([]),
    regions: z.array(z.strictObject({
      label: mapLabel,
      code: z.string().regex(/^[A-Z]{2}(-[0-9]{2})?$/).refine((code) => mapCodes.has(code)),
    })).max(12).default([]),
  }).refine(({ regions, markers, routes }) =>
    (routes ?? []).every((route) =>
      route.every((pin, i) => pin <= markers.length && pin !== route[i - 1]),
    ) &&
    regions.length + markers.length > 0 &&
    new Set(regions.map((r) => r.code)).size === regions.length &&
    !(regions.some((r) => r.code === 'UA') && regions.some((r) => r.code.startsWith('UA-'))),
  ),
});

export const modelUiBlockSchema = z.discriminatedUnion('type', [
  table,
  code,
  developer,
  fileTree,
  interactiveWidgetSchema,
  mapWidget,
  diagramWidgetSchema,
  modelGallerySchema,
]);
export const MAX_UI_WIDGETS = 16;
export const MAX_UI_FRAME_CHARS = 12_000;

const id = z.string().max(32);
export const uiWidgetSchema = z.discriminatedUnion('type', [
  table.extend({ id }),
  code.extend({ id }),
  developer.extend({ id }),
  fileTree.extend({ id }),
  interactiveWidgetSchema.extend({ id }),
  mapWidget.extend({ id }),
  diagramWidgetSchema.extend({ id }),
  galleryWidgetSchema.extend({ id }),
  z.object({ id, type: z.literal('unavailable'), props: z.object({}).strict() }).strict(),
]);
export const uiBlockEventSchema = z
  .object({
    message_id: z.uuid(),
    version: z.literal(1),
    block: uiWidgetSchema,
  })
  .strict();
export const uiDocumentSchema = z
  .object({
    version: z.literal(1),
    blocks: z
      .array(
        z.discriminatedUnion('type', [
          ...uiWidgetSchema.options,
          z.object({ id, type: z.literal('markdown'), props: z.object({ text: z.string() }) }),
        ]),
      )
      .max(MAX_UI_WIDGETS * 2 + 1),
  })
  .strict();

export type ModelUiBlock = z.infer<typeof modelUiBlockSchema>;
export type UiWidget = z.infer<typeof uiWidgetSchema>;
export type UiDocument = z.infer<typeof uiDocumentSchema>;
export type UiBlockEvent = z.infer<typeof uiBlockEventSchema>;

type FileTreeEntry = z.infer<typeof fileTreeEntry>;

export function fileTreeRows(entries: readonly FileTreeEntry[], expanded?: ReadonlySet<string>) {
  const children = new Map<string | undefined, FileTreeEntry[]>();
  for (const entry of entries) {
    const siblings = children.get(entry.parent);
    if (siblings) siblings.push(entry);
    else children.set(entry.parent, [entry]);
  }
  const rows: { entry: FileTreeEntry; depth: number }[] = [];
  const visited = new Set<string>();
  function visit(parent: string | undefined, depth: number) {
    if (depth > 4) return;
    for (const entry of children.get(parent) ?? []) {
      if (visited.has(entry.id)) continue;
      visited.add(entry.id);
      rows.push({ entry, depth });
      if (entry.kind === 'directory' && (!expanded || expanded.has(entry.id)))
        visit(entry.id, depth + 1);
    }
  }
  visit(undefined, 0);
  return rows;
}

const safeText = (value: string) => !value.includes('\0') && !/[\uD800-\uDFFF]/u.test(value);
const displayControl = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u;

function validFileTree(tree: readonly FileTreeEntry[]): boolean {
  const entries = new Map<string, { depth: number; kind: FileTreeEntry['kind'] }>();
  const names = new Set<string>();
  for (const { id, parent, kind, name } of tree) {
    const directory = parent === undefined ? undefined : entries.get(parent);
    const depth = directory ? directory.depth + 1 : 0;
    const sibling = JSON.stringify([parent, name]);
    if (
      entries.has(id) ||
      names.has(sibling) ||
      depth > 4 ||
      (parent !== undefined && directory?.kind !== 'directory') ||
      name !== name.trim() ||
      name === '.' ||
      name === '..' ||
      /[\\/\t\n]/u.test(name) ||
      displayControl.test(name) ||
      !safeText(name)
    )
      return false;
    entries.set(id, { depth, kind });
    names.add(sibling);
  }
  return true;
}

function boundedJson(source: string): string | null {
  try {
    JSON.parse(source);
  } catch {
    return null;
  }
  const tokens = source.match(/"(?:[^"\\]|\\.)*"|[{}[\],:]|[^\s{}[\],:"]+/g) ?? [];
  if (tokens.length > 512) return null;
  const indent = (depth: number) => `\n${'  '.repeat(depth)}`;
  let depth = 0;
  let result = '';
  for (const [index, token] of tokens.entries()) {
    if (token === '{' || token === '[') {
      if (++depth > 8) return null;
      const empty = tokens[index + 1] === (token === '{' ? '}' : ']');
      result += token + (empty ? '' : indent(depth));
    } else if (token === '}' || token === ']') {
      const empty = tokens[index - 1] === (token === '}' ? '{' : '[');
      depth--;
      result += (empty ? '' : indent(depth)) + token;
    } else {
      result += token === ',' ? token + indent(depth) : token === ':' ? ': ' : token;
    }
    if (result.length > MAX_DEVELOPER_SOURCE_CHARS) return null;
  }
  return result;
}

const quizText = z.string().trim().min(1);
const quizFrameSchema = z
  .object({
    type: z.literal('quiz'),
    title: quizText.max(80).optional(),
    question: quizText.max(240),
    choices: z.array(quizText.max(80)).min(3).max(4),
    answer: z.number().int().min(0).max(3),
    correct: quizText.max(160).optional(),
    wrong: quizText.max(160).optional(),
    score: quizText.max(40).optional(),
    again: quizText.max(40).optional(),
  })
  .refine(
    (quiz) =>
      quiz.answer < quiz.choices.length && new Set(quiz.choices).size === quiz.choices.length,
  );

function quizWidget(value: unknown): unknown | null {
  const quiz = quizFrameSchema.safeParse(value);
  if (!quiz.success) return null;
  const read = (key: string) => ({ type: 'read' as const, key });
  const literal = (item: boolean | number) => ({ type: 'literal' as const, value: item });
  const op = (name: 'not' | 'eq' | 'and') => ({ type: 'op' as const, op: name });
  const item = quiz.data;
  const nodes: unknown[] = item.choices.map((label, index) => ({
    id: `c${index}`,
    type: 'button',
    label,
    enabled: [read('answered'), op('not')],
    set: [
      { key: 'answered', value: [literal(true)] },
      { key: 'score', value: [literal(index === item.answer ? 1 : 0)] },
    ],
  }));
  if (item.correct) {
    nodes.push({
      id: 'yes',
      type: 'text',
      text: item.correct,
      when: [read('score'), literal(1), op('eq')],
    });
  }
  if (item.wrong) {
    nodes.push({
      id: 'no',
      type: 'text',
      text: item.wrong,
      when: [read('answered'), read('score'), literal(0), op('eq'), op('and')],
    });
  }
  nodes.push(
    {
      id: 'mark',
      type: 'metric',
      label: item.score ?? 'Score',
      value: [read('score')],
      suffix: '/1',
    },
    { id: 'again', type: 'reset', label: item.again ?? 'Again' },
  );
  return {
    type: 'interactive',
    props: {
      title: item.title ?? 'Quiz',
      summary: item.question,
      state: [
        { key: 'answered', type: 'boolean', initial: false },
        { key: 'score', type: 'number', min: 0, max: 1, initial: 0 },
      ],
      nodes,
    },
  };
}

// A short model-only form for explanations. Clients receive ordinary, validated tabs.
const panelText = (max: number) => z.string().trim().min(1).max(max)
  .refine((text) => safeText(text) && !displayControl.test(text));
const explainer = z.strictObject({
  type: z.literal('interactive'),
  props: z.strictObject({
    title: panelText(90),
    summary: panelText(240),
    panels: z.array(z.strictObject({ label: panelText(40), text: panelText(320) })).min(2).max(5),
  }),
});

// Only static display fields may survive a rejected explainer. Never project
// actions, hidden nodes, state or expressions from an invalid widget.
const readablePanels = z.strictObject({
  title: panelText(300),
  summary: panelText(2000),
  panels: z.array(z.strictObject({ label: panelText(200), text: panelText(4000) })).min(1).max(24),
});

export function explainerMarkdown(props: unknown): string | null {
  const parsed = readablePanels.safeParse(props);
  if (!parsed.success) return null;
  const { title, summary, panels } = parsed.data;
  const lines = [literalCell(title), literalCell(summary)];
  const seen = new Set<string>();
  for (const panel of panels) {
    const line = '**' + literalCell(panel.label) + '**\n\n' + literalCell(panel.text);
    if (!seen.has(line)) lines.push(line);
    seen.add(line);
  }
  return lines.join('\n\n');
}

function expandPanels(value: unknown) {
  const result = explainer.safeParse(value);
  if (!result.success) return value;
  const { title, summary, panels } = result.data.props;
  return {
    type: 'interactive',
    props: {
      title, summary, state: [],
      nodes: [
        { id: 'views', type: 'group', layout: 'tabs', label: title },
        ...panels.flatMap(({ label, text }, i) => [
          { id: `panel${i}`, type: 'group', parent: 'views', label },
          { id: `body${i}`, type: 'text', parent: `panel${i}`, text },
        ]),
      ],
    },
  };
}

export function parseModelUiBlock(value: unknown): ModelUiBlock | null {
  const quiz = quizWidget(value);
  if (quiz) return parseModelUiBlock(quiz);
  const parsed = modelUiBlockSchema.safeParse(expandPanels(value));
  if (!parsed.success) return null;
  const block = parsed.data;
  if (
    block.type === 'comparison_table' &&
    (block.props.rows.some((row) => row.length !== block.props.headers.length) ||
      [...block.props.headers, ...block.props.rows.flat()].some((cell) => !safeText(cell)))
  )
    return null;
  if (block.type === 'code' && !safeText(block.props.source)) return null;
  if (block.type === 'developer') {
    const source = block.props.source.replace(/\r\n/g, '\n');
    if (!source.trim() || displayControl.test(source) || !safeText(source)) return null;
    const normalized = block.props.kind === 'json' ? boundedJson(source) : source;
    if (normalized === null || normalized.split('\n').length > 200) return null;
    return { ...block, props: { ...block.props, source: normalized } };
  }
  if (block.type === 'interactive' && !validateWidget(block.props)) return null;
  if (block.type === 'diagram' && !validateDiagram(block.props)) return null;
  return block;
}

export function appendUiText(document: UiDocument, delta: string): UiDocument {
  if (!delta) return document;
  const last = document.blocks.at(-1);
  if (last?.type === 'markdown')
    return {
      ...document,
      blocks: [
        ...document.blocks.slice(0, -1),
        { ...last, props: { text: last.props.text + delta } },
      ],
    };
  return {
    ...document,
    blocks: [
      ...document.blocks,
      { id: `markdown-${document.blocks.length}`, type: 'markdown', props: { text: delta } },
    ],
  };
}

export function appendUiWidget(
  document: UiDocument | undefined,
  prefix: string,
  block: UiWidget,
): UiDocument {
  const base = document ?? appendUiText({ version: 1, blocks: [] }, prefix);
  return base.blocks.some(({ id }) => id === block.id) ||
    base.blocks.filter(({ type }) => type !== 'markdown').length >= MAX_UI_WIDGETS
    ? base
    : { ...base, blocks: [...base.blocks, block] };
}

function literalCell(text: string): string {
  return text.replace(/[\r\n]+/g, ' ').replace(/[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~]/g, '\\$&');
}

export function markdownTable(
  headers: readonly string[],
  rows: readonly (readonly string[])[],
): string {
  const row = (cells: readonly string[]) => `| ${cells.join(' | ')} |`;
  return [
    row(headers.map(literalCell)),
    row(headers.map(() => '---')),
    ...rows.map((cells) => row(cells.map(literalCell))),
  ].join('\n');
}

function fencedSource(language: string, source: string): string {
  const longest = Math.max(2, ...Array.from(source.matchAll(/`+/g), ([run]) => run.length));
  const fence = '`'.repeat(longest + 1);
  return `${fence}${language}\n${source}\n${fence}`;
}

export function widgetMarkdown(block: UiWidget): string {
  if (block.type === 'unavailable') return 'Interactive block unavailable.';
  if (block.type === 'map') {
    const { title, markers, regions } = block.props;
    return [
      literalCell(title), '',
      ...regions.map((r) => `- ${literalCell(r.label)} (${r.code})`),
      ...(block.props.routes ?? []).map((route) =>
        route.map((pin) => literalCell(markers[pin - 1]!.label)).join(' → '),
      ),
      ...markers.map((m) => `- ${literalCell(m.label)} (${m.lat}, ${m.lon})`),
    ].join('\n');
  }
  if (block.type === 'image_gallery') return `Image gallery: ${literalCell(block.props.title)}`;
  if (block.type === 'interactive') {
    const { title, summary, nodes, state } = block.props;
    const lines = [literalCell(title), literalCell(summary)];
    // Preserve every static tab for follow-up questions, copy and export.
    // Never project hidden conditional content such as quiz answers.
    const root = nodes[0];
    if (!state.length && root?.type === 'group' && root.layout === 'tabs' && !root.when) {
      for (const panel of nodes) {
        if (panel.type !== 'group' || panel.parent !== root.id || panel.when || !panel.label) continue;
        for (const child of nodes) {
          if (child.type === 'text' && child.parent === panel.id && !child.when)
            lines.push(`${literalCell(panel.label)} — ${literalCell(child.text)}`);
        }
      }
    }
    return lines.join('\n\n');
  }
  if (block.type === 'diagram') {
    if (block.props.kind === 'vector')
      return `${literalCell(block.props.title)}\n\n${literalCell(block.props.description)}`;
    const labels = new Map(block.props.nodes.map(({ id, label }) => [id, label]));
    const edges = block.props.edges.map(
      ({ from, to, label }) =>
        `- ${literalCell(labels.get(from) ?? from)} → ${literalCell(labels.get(to) ?? to)}${label ? `: ${literalCell(label)}` : ''}`,
    );
    return [literalCell(block.props.title), '', ...edges].join('\n');
  }
  if (block.type === 'comparison_table') {
    const { headers, rows } = block.props;
    return markdownTable(headers, rows);
  }
  if (block.type === 'file_tree')
    return fencedSource(
      'text',
      fileTreeRows(block.props.entries)
        .map(
          ({ entry, depth }) =>
            `${'  '.repeat(depth)}${entry.name}${entry.kind === 'directory' ? '/' : ''}`,
        )
        .join('\n'),
    );
  const language = block.type === 'developer' ? block.props.kind : block.props.language;
  return fencedSource(language, block.props.source);
}
