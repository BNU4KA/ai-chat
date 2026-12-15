import { MAX_UI_FRAME_CHARS } from '@ai-chat/contracts';
import { createUiStream, decodeUiFrame, type UiPiece } from './ui-stream.ts';

export const STRUCTURED_UI_SCHEMA = {
  type: 'object',
  properties: { segments: { type: 'array', items: { type: 'string' } } },
  required: ['segments'],
  additionalProperties: false,
};

export const STRUCTURED_UI_INSTRUCTION =
  'Return a JSON object with a segments array of strings. Each string is either a Markdown paragraph (include its trailing newlines), one complete <ui>JSON</ui> frame, or the final suggestions line. Put each frame in its own string. Do not wrap the response in a Markdown fence.';

const HEADER = '{"segments":[';
const MAX_RECORD_CHARS = 6 * (MAX_UI_FRAME_CHARS + '<ui>'.length) + 2;
const MAX_RECORDS = 128;
const unavailable: UiPiece = { kind: 'widget', block: null };
const whitespace = /^[ \t\r\n]$/;

function decodeRecord(raw: string): UiPiece {
  try {
    const text = JSON.parse(raw) as string;
    if (!text.startsWith('<ui>')) return { kind: 'text', text };
    return { kind: 'widget', block: decodeUiFrame(text.slice('<ui>'.length)) };
  } catch {
    return unavailable;
  }
}

export function createStructuredUiStream() {
  let state: 'header' | 'first' | 'record' | 'string' | 'separator' | 'close' | 'done' | 'failed' =
    'header';
  let headerIndex = 0;
  let leading = '';
  let raw = '';
  let escaped = false;
  let count = 0;
  let fallback: ReturnType<typeof createUiStream> | undefined;

  return {
    push(chunk: string): UiPiece[] {
      if (fallback) return fallback.push(chunk);
      const pieces: UiPiece[] = [];
      for (let i = 0; i < chunk.length && state !== 'failed'; i++) {
        const char = chunk[i]!;
        if (state !== 'string' && whitespace.test(char)) {
          if (state === 'header' && headerIndex === 0) {
            if (leading.length === 128) {
              fallback = createUiStream();
              return fallback.push(leading + chunk.slice(i));
            }
            leading += char;
          } else if (state === 'header' && headerIndex > 1 && headerIndex < '{"segments"'.length) {
            state = 'failed';
            pieces.push(unavailable);
          }
          continue;
        }
        if (state === 'header' && headerIndex === 0 && char !== '{') {
          fallback = createUiStream();
          return fallback.push(leading + chunk.slice(i));
        }
        if (state === 'header' && char === HEADER[headerIndex]) {
          if (++headerIndex === HEADER.length) state = 'first';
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
            pieces.push(decodeRecord(raw));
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
      return state === 'done' || state === 'failed' || (state === 'header' && !headerIndex)
        ? []
        : [unavailable];
    },
  };
}
