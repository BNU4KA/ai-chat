import { canonicalJson, MAX_UI_FRAME_CHARS, MAX_UI_WIDGETS } from '@ai-chat/contracts';
import { createUiStream, decodeUiFrame, type UiPiece } from './ui-stream.ts';

const PRIMARY_BLOCK = {
  comparison: 'comparison_table',
  diagram: 'diagram',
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
          properties: { kind: { type: 'string', enum: ['text'] } },
          required: ['kind'],
          additionalProperties: false,
        },
        ...Object.entries(PRIMARY_BLOCK).map(([kind, type]) => ({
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
      ],
    },
    ...STRUCTURED_SEGMENTS_SCHEMA.properties,
  },
  required: ['presentation', 'segments'],
};

export const STRUCTURED_SEGMENTS_INSTRUCTION =
  'Return a JSON object with a segments array of strings. Each string is either a Markdown paragraph (include its trailing newlines), one complete <ui>JSON</ui> frame, or the final suggestions line. Put each frame in its own string. Do not wrap the response in a Markdown fence.';

export const STRUCTURED_UI_INSTRUCTION = [
  STRUCTURED_SEGMENTS_INSTRUCTION,
  'Before drafting segments, choose the top-level presentation first. Choose diagram for explanations organized around relationships or boundaries, comparison for alternatives with multiple criteria, interactive for a task that benefits from changing inputs or practicing, or text when plain prose is clearer. A rich choice must provide its matching primary frame inside presentation; do not repeat it in segments.',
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

function decodeRecord(raw: string): UiPiece[] {
  try {
    const text: unknown = JSON.parse(raw);
    if (typeof text !== 'string') return [unavailable];
    // Some providers merge prose and standalone frames into one JSON segment.
    if (!text.includes(FRAME_START)) return [{ kind: 'text', text }];
    if (text.startsWith(FRAME_START)) {
      const block = decodeUiFrame(text.slice(FRAME_START.length));
      if (block) return [{ kind: 'widget', block }];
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

function decodePresentation(raw: string): UiPiece[] {
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object' || Array.isArray(value) || !('kind' in value))
      return [unavailable];
    if (value.kind === 'text' && Object.keys(value).length === 1) return [];
    if (
      (value.kind !== 'comparison' && value.kind !== 'diagram' && value.kind !== 'interactive') ||
      Object.keys(value).length !== 2 ||
      !('frame' in value) ||
      typeof value.frame !== 'string' ||
      !value.frame.startsWith(FRAME_START)
    )
      return [unavailable];
    const block = decodeUiFrame(value.frame.slice(FRAME_START.length));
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
  let primary: string | undefined;
  let fallback: ReturnType<typeof createUiStream> | undefined;

  function finishPresentation() {
    const pieces = oversized ? [unavailable] : decodePresentation(raw);
    const first = pieces[0];
    if (first?.kind === 'widget' && first.block) primary = canonicalJson(first.block);
    raw = '';
    return pieces;
  }

  return {
    push(chunk: string): UiPiece[] {
      if (fallback) return fallback.push(chunk);
      const pieces: UiPiece[] = [];
      for (let i = 0; i < chunk.length && state !== 'failed'; i++) {
        const char = chunk[i]!;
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
            for (const piece of decodeRecord(raw)) {
              if (
                primary &&
                piece.kind === 'widget' &&
                piece.block &&
                canonicalJson(piece.block) === primary
              )
                continue;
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
      return pieces;
    },
    finish(): UiPiece[] {
      if (fallback) return fallback.finish();
      return state === 'done' || state === 'failed' || state === 'start' ? [] : [unavailable];
    },
  };
}
