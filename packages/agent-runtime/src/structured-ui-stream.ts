import {
  canonicalJson,
  explainerMarkdown,
  askUserArgsSchema,
  z,
  MAX_UI_FRAME_CHARS,
  MAX_UI_WIDGETS,
  parseModelUiBlock,
} from '@ai-chat/contracts';
import {
  calculatorSchema,
  decodeCalculator,
  hierarchySchema,
  graphSchema,
  decodeGraph,
  decodeHierarchy,
} from './ui-presentations.ts';
import { createUiStream, decodeUiFrame, framePiece, type UiPiece } from './ui-stream.ts';

const PRIMARY_BLOCK = {
  comparison: 'comparison_table',
  diagram: 'diagram',
  map: 'map',
  interactive: 'interactive',
} as const;

export const STRUCTURED_SEGMENTS_SCHEMA = {
  type: 'object',
  properties: { segments: { type: 'array', items: { type: 'string' } } },
  required: ['segments'],
  additionalProperties: false,
};

export const STRUCTURED_UI_SCHEMA = {
  ...STRUCTURED_SEGMENTS_SCHEMA,
  properties: {
    presentation: {
      anyOf: [
        {
          type: 'object',
          properties: {
            kind: { type: 'string', enum: ['explainer'] },
            title: { type: 'string' },
            summary: { type: 'string' },
            panels: {
              type: 'array',
              items: {
                type: 'object',
                properties: { label: { type: 'string' }, text: { type: 'string' } },
                required: ['label', 'text'],
                additionalProperties: false,
              },
            },
          },
          required: ['kind', 'title', 'summary', 'panels'],
          additionalProperties: false,
        },
        calculatorSchema,
        hierarchySchema,
        graphSchema,
        ...Object.entries(PRIMARY_BLOCK)
          .filter(([kind]) => kind !== 'diagram')
          .map(([kind, type]) => ({
            type: 'object',
            properties: {
              kind: { type: 'string', enum: [kind] },
              frame: {
                type: 'string',
                description: `One complete <ui>JSON</ui> frame of type ${type}.`,
              },
            },
            required: ['kind', 'frame'],
            additionalProperties: false,
          })),
        {
          type: 'object',
          properties: {
            kind: { type: 'string', enum: ['text'] },
          },
          required: ['kind'],
          additionalProperties: false,
        },
      ],
    },
    ...STRUCTURED_SEGMENTS_SCHEMA.properties,
  },
  required: ['presentation', 'segments'],
};

// Keep the structured alternative small. IDs are local to the question batch.
const clarification = z.strictObject({
  kind: z.literal('clarification'),
  questions: z.array(z.strictObject({
    text: z.string(),
    options: z.array(z.string()),
  })),
});

export const QUESTION_UI_SCHEMA = {
  ...STRUCTURED_UI_SCHEMA,
  properties: {
    ...STRUCTURED_UI_SCHEMA.properties,
    presentation: {
      anyOf: [
        ...STRUCTURED_UI_SCHEMA.properties.presentation.anyOf,
        z.toJSONSchema(clarification, { target: 'openapi-3.0' }),
      ],
    },
  },
};

export const QUESTION_UI_INSTRUCTION =
  'If a crucial user decision or personal input is missing, use presentation.kind="clarification" with 1–3 questions, each with text and 2–4 short option strings (use [] for a free-text city, date or other open answer), and segments: []. This is the structured equivalent of ask_user. Never return empty text segments instead. If optional details are missing, answer with defaults.';

export const STRUCTURED_SEGMENTS_INSTRUCTION =
  'Return unfenced JSON. Each segments string holds one Markdown paragraph with newlines, one complete <ui>JSON</ui> frame or the final suggestions line.';

export const STRUCTURED_UI_INSTRUCTION = [
  STRUCTURED_SEGMENTS_INSTRUCTION,
  'Decide presentation first, even for brief answers. Use explainer for why/how, causes, stages and contrasting situations. Use a title up to 90 characters, a direct summary up to 240 and 2–4 panels with labels up to 40 and text up to 320 characters. Put extra details in segments. Each tab should expose a different consequence. No frame for explainer.',
  'Use calculator for a numeric estimate or a relationship with adjustable quantities. No frame or chart. Give 1–4 inputs with simple lowercase keys, min < max, positive step and initial set to the supplied value. Use a short result label and unit. postfix is a list of strings with input keys, decimal constants and operators + - * / round in reverse Polish order. Example for area of a square: ["side","side","*"]. Use each input. First calculate expected at the initial values independently in the result unit. Verify the formula includes all unit conversions. State assumptions in summary. Include the numerical answer for the original inputs in segments. Never invent measurements. Use text for trivial arithmetic.',
  'Use hierarchy for reporting lines and simple trees. No frame. List 2–7 key roles in order, one short label per item. First item has parent 0. Every other parent is the one-based position of an earlier item. Distinguish formal from actual authority in prose. For uncertain or complex links prefer a short explanation over guessing.',
  'Diagram: labels (up to 7) and one-based edges. Use interactive for other controls, map for locations, comparison for tradeoffs. These three require a complete <ui>JSON</ui> string in frame. Never repeat it in segments.',
  'For text, put the entire requested work in segments, one short Markdown paragraph per string. Never send just an acknowledgement. Split long answers across multiple segments. For maps use short labels and compact routes, no duplicated coordinates in prose. Honor text-only requests. Always finish with segments, using [] if the presentation answers everything.',
].join(' ');

const SEGMENTS_HEADER = '"segments":[';
const PRESENTATION_HEADER = '"presentation":';
const FRAME_START = '<ui>';
const MAX_RECORD_CHARS = 6 * (MAX_UI_FRAME_CHARS + '<ui>'.length) + 2;
const MAX_PRESENTATION_CHARS = MAX_RECORD_CHARS + 128;
const MAX_PRESENTATION_DEPTH = 16;
const MAX_RECORDS = 128;
const unavailable: UiPiece = { kind: 'widget', block: null };
const whitespace = /^[ \t\r\n]$/;

type PanelIdentity = { title: string; summary: string; labels: string[] };

function panelIdentity(block: ReturnType<typeof decodeUiFrame>): PanelIdentity | undefined {
  if (block?.type !== 'interactive' || block.props.state.length) return;
  const { title, summary, nodes } = block.props;
  const root = nodes[0];
  if (root?.type !== 'group' || root.layout !== 'tabs') return;
  const labels = nodes.flatMap((n) =>
    n.type === 'group' && n.parent === root.id && n.label ? [n.label] : [],
  );
  return { title, summary, labels };
}

function decodeRecord(raw: string, panels?: PanelIdentity): UiPiece[] {
  try {
    const text: unknown = JSON.parse(raw);
    if (typeof text !== 'string') return [unavailable];
    if (panels && text.trim() === panels.summary) return [];
    // Some providers merge prose and standalone frames into one JSON segment.
    if (!text.includes(FRAME_START)) return [{ kind: 'text', text }];
    if (text.startsWith(FRAME_START)) {
      const block = decodeUiFrame(text.slice(FRAME_START.length));
      if (block) return [{ kind: 'widget', block }];
      // Recognize an incomplete repeat only for deduplication. Never render the guessed JSON.
      if (panels && text.endsWith(']}</ui>')) {
        const repeat = panelIdentity(decodeUiFrame(text.slice(FRAME_START.length, -5) + '}</ui>'));
        if (
          repeat?.title === panels.title &&
          canonicalJson(repeat.labels) === canonicalJson(panels.labels)
        )
          return [];
      }
    }
    const stream = createUiStream();
    const pieces = [...stream.push(text), ...stream.finish()];
    return pieces.filter((piece) => piece.kind === 'widget').length > MAX_UI_WIDGETS
      ? [unavailable]
      : pieces;
  } catch {
    return [unavailable];
  }
}

function decodePresentation(raw: string): UiPiece[] | string {
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object' || Array.isArray(value) || !('kind' in value))
      return [unavailable];
    if (value.kind === 'clarification') {
      const parsed = clarification.safeParse(value);
      if (!parsed.success) return [unavailable];
      const args = askUserArgsSchema.safeParse({
        questions: parsed.data.questions.map(({ text, options }, i) => ({
          id: `q${i + 1}`,
          text,
          options: options.map((label) => ({ label })),
        })),
      });
      return args.success
        ? [{ kind: 'question', arguments: JSON.stringify(args.data) }]
        : [unavailable];
    }
    if (value.kind === 'diagram' && !('frame' in value)) {
      // Some providers reserve the graph slot but place its content in segments.
      if (
        'labels' in value &&
        Array.isArray(value.labels) &&
        value.labels.length === 0 &&
        'edges' in value &&
        Array.isArray(value.edges) &&
        value.edges.length === 0
      )
        return 'diagram';
      return [{ kind: 'widget', block: decodeGraph(value) }];
    }
    if (value.kind === 'hierarchy') return [{ kind: 'widget', block: decodeHierarchy(value) }];
    if (value.kind === 'calculator') {
      const block = decodeCalculator(value);
      // A provider may supply a separate valid widget later. Keep the invalid
      // calculation inert and defer its unavailable notice until the stream ends.
      return block ? [{ kind: 'widget', block }] : 'interactive';
    }
    if (value.kind === 'explainer') {
      if (
        Object.keys(value).length !== 4 ||
        !('title' in value) ||
        !('summary' in value) ||
        !('panels' in value)
      )
        return [unavailable];
      const props = { title: value.title, summary: value.summary, panels: value.panels };
      const block = parseModelUiBlock({ type: 'interactive', props });
      if (block) return [{ kind: 'widget', block }];
      const text = explainerMarkdown(props);
      return text ? [{ kind: 'text', text }] : [unavailable];
    }
    if (value.kind === 'text') {
      // Older responses store every paragraph in segments.
      if (Object.keys(value).length === 1) return [];
      if (Object.keys(value).length === 2 && 'answer' in value && typeof value.answer === 'string') {
        return value.answer.trim() ? decodeRecord(JSON.stringify(value.answer)) : [];
      }
      return [unavailable];
    }
    if (
      (value.kind !== 'comparison' &&
        value.kind !== 'diagram' &&
        value.kind !== 'map' &&
        value.kind !== 'interactive') ||
      Object.keys(value).length !== 2 ||
      !('frame' in value) ||
      typeof value.frame !== 'string'
    )
      return [unavailable];
    // A provider can accidentally include the outer JSON delimiter in the frame string.
    // Accept only that delimiter after a complete tag, never extra content.
    const frame = value.frame.trim().replace(/<\/ui>"\s*}\s*,?$/, '</ui>');
    // Some providers put only a kind in frame and send the real block in segments.
    if (frame === 'none' || frame === value.kind || (value.kind === 'diagram' && frame === 'tree'))
      return PRIMARY_BLOCK[value.kind];
    const block = frame.startsWith(FRAME_START)
      ? decodeUiFrame(frame.slice(FRAME_START.length))
      : frame.startsWith('{')
        ? decodeUiFrame(frame + '</ui>')
        : null;
    if (!block && value.kind === 'interactive') {
      const fallback = framePiece(frame.startsWith(FRAME_START) ? frame.slice(4) : frame + '</ui>');
      if (fallback.kind === 'text') return [fallback];
    }
    return block?.type === PRIMARY_BLOCK[value.kind] ? [{ kind: 'widget', block }] : [unavailable];
  } catch {
    return [unavailable];
  }
}

export function createStructuredUiStream() {
  let state:
    | 'start'
    | 'header'
    | 'presentation'
    | 'answer'
    | 'answerEnd'
    | 'afterPresentation'
    | 'first'
    | 'record'
    | 'string'
    | 'separator'
    | 'close'
    | 'done'
    | 'failed' = 'start';
  let header: string | undefined;
  let headerIndex = 0;
  let leading = '';
  let raw = '';
  let escaped = false;
  let quoted = false;
  let depth = 0;
  let oversized = false;
  let count = 0;
  let previousText = '';
  // Older providers put all prose in one JSON string. Decode only complete
  // escapes and keep a dangling high surrogate across transport boundaries.
  let escapeSequence = '';
  let prose = '';
  function emitProse(pieces: UiPiece[], final = false) {
    const hold = !final && /[\uD800-\uDBFF]$/.test(prose);
    const text = hold ? prose.slice(0, -1) : prose;
    if (text) {
      pieces.push({ kind: 'text', text });
      previousText = text;
    }
    prose = hold ? prose.slice(-1) : '';
  }
  let primary: string | undefined;
  let placeholder: string | undefined;
  let panels: PanelIdentity | undefined;
  let fallback: ReturnType<typeof createUiStream> | undefined;

  function finishPresentation() {
    const pieces = oversized ? [unavailable] : decodePresentation(raw);
    raw = '';
    if (typeof pieces === 'string') {
      placeholder = pieces;
      return [];
    }
    const last = pieces.at(-1);
    if (last?.kind === 'text') previousText = last.text;
    const first = pieces[0];
    if (first?.kind === 'widget' && first.block) {
      primary = canonicalJson(first.block);
      panels = panelIdentity(first.block);
    }
    return pieces;
  }

  return {
    push(chunk: string): UiPiece[] {
      if (fallback) return fallback.push(chunk);
      const pieces: UiPiece[] = [];
      for (let i = 0; i < chunk.length && state !== 'failed'; i++) {
        const char = chunk[i]!;
        if (state === 'answer') {
          if (escapeSequence) {
            escapeSequence += char;
            if (escapeSequence[1] === 'u' && escapeSequence.length < 6) continue;
            try {
              prose += JSON.parse('"' + escapeSequence + '"');
            } catch {
              emitProse(pieces);
              pieces.push(unavailable);
              state = 'failed';
            }
            escapeSequence = '';
          } else if (char === '\\') escapeSequence = char;
          else if (char === '"') {
            emitProse(pieces, true);
            state = 'answerEnd';
          } else if (char < ' ') {
            emitProse(pieces);
            pieces.push(unavailable);
            state = 'failed';
          } else prose += char;
          continue;
        }
        if (state !== 'string' && state !== 'presentation' && whitespace.test(char)) {
          if (state === 'start') {
            if (leading.length === 128) {
              fallback = createUiStream();
              return fallback.push(leading + chunk.slice(i));
            }
            leading += char;
          } else if (
            state === 'header' &&
            (headerIndex === 1 ||
              (header && headerIndex > 0 && headerIndex <= header.indexOf('"', 1)))
          ) {
            state = 'failed';
            pieces.push(unavailable);
          }
          continue;
        }
        if (state === 'start') {
          if (char !== '{') {
            fallback = createUiStream();
            return fallback.push(leading + chunk.slice(i));
          }
          state = 'header';
        } else if (state === 'header') {
          if (!header && headerIndex === 1) {
            header = char === 'p' ? PRESENTATION_HEADER : SEGMENTS_HEADER;
          }
          if (char !== (header ?? SEGMENTS_HEADER)[headerIndex]) {
            state = 'failed';
            pieces.push(unavailable);
          } else if (++headerIndex === header?.length) {
            state = header === PRESENTATION_HEADER ? 'presentation' : 'first';
          }
        } else if (state === 'presentation') {
          if (!quoted && depth === 0 && char === ',') {
            pieces.push(...finishPresentation());
            header = SEGMENTS_HEADER;
            headerIndex = 0;
            state = 'header';
            continue;
          }
          if (!oversized) {
            if (raw.length < MAX_PRESENTATION_CHARS) raw += char;
            else {
              oversized = true;
              raw = '';
            }
          }
          if (!quoted && char === '"' && raw.length < 256 &&
              /^\s*\{\s*"kind"\s*:\s*"text"\s*,\s*"answer"\s*:\s*"$/.test(raw)) {
            raw = '';
            depth = 0;
            state = 'answer';
            continue;
          }
          if (quoted) {
            if (!escaped && char === '"') quoted = false;
            escaped = !escaped && char === '\\';
          } else if (char === '"') {
            quoted = true;
          } else if (char === '{' || char === '[') {
            if (++depth > MAX_PRESENTATION_DEPTH) {
              state = 'failed';
              pieces.push(unavailable);
            }
          } else if (char === '}' || char === ']') {
            depth--;
            if (depth < 0) {
              raw = '';
              state = 'failed';
              pieces.push(unavailable);
            } else if (depth === 0) {
              pieces.push(...finishPresentation());
              state = 'afterPresentation';
            }
          }
        } else if (state === 'answerEnd' && char === '}') {
          state = 'afterPresentation';
        } else if (state === 'afterPresentation' && char === ',') {
          header = SEGMENTS_HEADER;
          headerIndex = 0;
          state = 'header';
        } else if (
          (state === 'first' || state === 'record') &&
          char === '"' &&
          count < MAX_RECORDS
        ) {
          raw = '"';
          state = 'string';
        } else if (state === 'string' && raw.length < MAX_RECORD_CHARS) {
          raw += char;
          if (!escaped && char === '"') {
            // Each record is a Markdown paragraph, not a transport chunk.
            // Preserve explicit line breaks, including list and code formatting.
            const records = decodeRecord(raw, panels);
            const first = records[0];
            if (previousText && first?.kind === 'text' && first.text.trim() &&
                !/\n[ \t]*$/.test(previousText) && !/^[ \t]*[\r\n]/.test(first.text)) {
              first.text = '\n\n' + first.text;
            }
            for (const piece of records) {
              if (placeholder && piece.kind === 'widget' && piece.block?.type === placeholder) {
                primary = canonicalJson(piece.block);
                placeholder = undefined;
                previousText = '';
                pieces.push(piece);
                continue;
              }
              if (
                primary &&
                piece.kind === 'widget' &&
                piece.block &&
                canonicalJson(piece.block) === primary
              )
                continue;
              if (piece.kind !== 'text') previousText = '';
              else if (piece.text) previousText = piece.text;
              pieces.push(piece);
            }
            raw = '';
            count++;
            state = 'separator';
          } else {
            escaped = !escaped && char === '\\';
          }
        } else if ((state === 'separator' || state === 'first') && char === ']') {
          state = 'close';
        } else if (state === 'separator' && char === ',') {
          state = 'record';
        } else if (state === 'close' && char === '}') {
          state = 'done';
        } else {
          raw = '';
          state = 'failed';
          pieces.push(unavailable);
        }
      }
      if (state === 'answer') emitProse(pieces);
      return pieces;
    },
    finish(): UiPiece[] {
      if (fallback) return fallback.finish();
      // A completed primary is already committed. Missing optional trailing prose
      // does not invalidate it or justify appending another unavailable widget.
      if (state === 'afterPresentation' && primary) return [];
      return (state === 'done' && !placeholder) || state === 'failed' || state === 'start'
        ? []
        : [unavailable];
    },
  };
}
