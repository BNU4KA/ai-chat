import {
  MAX_UI_FRAME_CHARS,
  modelGallerySchema,
  modelUiBlockSchema,
  parseModelUiBlock,
  z,
  type ModelUiBlock,
} from '@ai-chat/contracts';

const START = '<ui>';
const END = '</ui>';
const [firstBlock, ...otherBlocks] = modelUiBlockSchema.options;
const presentationSchema = z.discriminatedUnion('type', [
  firstBlock,
  ...otherBlocks.filter((option) => option !== modelGallerySchema),
]);

export const IMAGE_SEARCH_UI_INSTRUCTION = [
  'When existing public images are requested or materially improve the answer, you may output one image_gallery frame. Use a short public search phrase; never include private information, conversation details, or URLs.',
  'Use a short public-subject search phrase with no URLs, credentials, private data, or references to attachments, email, or conversations. Do not claim that any image was found. For image creation use the existing tool instead.',
  `Gallery schema: ${JSON.stringify(z.toJSONSchema(modelGallerySchema))}`,
].join(' ');

const UI_FRAME_INSTRUCTION = [
  'Choose useful UI blocks based on the task, even when the user does not name a format. Prefer a comparison table for several options and criteria, or a code block for runnable examples. Use plain Markdown for answers where a block adds no value.',
  'For a useful table, code example, calculator, checklist, simulation or diagram, you may output a standalone line',
  '<ui>JSON</ui> (no indentation, no Markdown fence, escaped newlines inside JSON).',
  'Mix these lines with ordinary Markdown. Keep each frame under 12,000 characters, do not duplicate blocks in prose, and put follow-up suggestions on a separate final line.',
].join(' ');

export const COMPACT_UI_INSTRUCTION = [
  UI_FRAME_INSTRUCTION,
  'Use only these block shapes: {"type":"comparison_table","props":{"headers":["Option","Value"],"rows":[["A","1"]]}} and {"type":"code","props":{"language":"ts","source":"const n = 1;"}}. Use Markdown if another presentation is needed.',
].join(' ');

export const UI_INSTRUCTION = [
  UI_FRAME_INSTRUCTION,
  'Use an interactive calculator or simulation when varying inputs helps answer a what-if question; use a reactive chart when it reveals how the result changes. Offer a quiz or practice checklist only on explicit request. Do not add controls to static explanations. Define writable state first, then derived keys in dependency order. Parents must be earlier groups. Expressions are postfix: read a, read b, then op * means a times b. Keep the summary to one short sentence. For calculators use one slider per adjustable input, one result metric, and only the requested chart. Group related metrics in columns. Avoid repeating values in prose that become stale when controls change.',
  'Use number_input for exact numeric entry. A choice node binds to a choice state field whose distinct numeric option values can be read by expressions; use labels for display.',
  'Use text_input with a text state field for a local draft; set maxLength and optionally multiline on the field. Read text with eq or length (UTF-16 units). Never request secrets. Text is not sent or persisted.',
  'Use choice appearance select for a dropdown, toggle appearance checkbox for a checkbox, and date_input bound to a date field with YYYY-MM-DD initial, min and max. Dates are local and do not schedule anything.',
  'Use data_table for rows that mix plain text with computed cells. Match each row to the headers. Use a group with columns for related items that can appear side by side.',
  'Use key_value for compact named facts, timeline for events in display order, and timeline with appearance steps for an ordered process. Optional current is a one-based step expression. Use badge only for a meaningful status, and make its label descriptive without its color.',
  'Inside widgets, use text appearance heading, quote, or caption when useful; list for a short ordered or unordered list; rich_text for strong, italic, or code spans; and divider only to separate distinct sections. Text and spans are literal, not HTML or Markdown.',
  'Use a chart when available numbers show a trend, distribution, or meaningful comparison. Do not invent data to fill a chart. For scatter, give each point an x expression and a value expression for y, and identify both dimensions. Omit x for other styles.',
  'Use pie for up to 8 distinct non-negative parts of one total. Use heatmap for up to 4 rows by 4 columns: each point has a row name, a label for its column, and a value; omit absent cells and never repeat a row/column pair.',
  'Use developer for a short JSON document (source is serialized JSON), a unified diff, or read-only terminal output. Keep terminal output plain text with no ANSI escapes, and never represent imagined output as an executed command.',
  'Use developer with kind editor only when editing a local draft is useful. Use file_tree for an illustrative hierarchy: entries have unique IDs, a kind, a single name segment, and an optional parent ID of an earlier directory.',
  'Use a labeled group with tabs for alternate views or accordion for optional details. Its direct children must be labeled groups; put their content inside those groups.',
  'Use repeat for at most 8 structured rows and one read-only template. Children reference repeat as parent and may read the keys listed in the same order as each row’s values. Optional where filters rows using those keys. Do not nest repeats or put controls inside them.',
  'Use a compact diagram when requested or when relationships are hard to convey in prose. Always include props.title. Use a single root and parent-to-child tree edges for hierarchies. Keep node labels short enough for a phone. Omit repeated edge labels for obvious hierarchy links. Do not restate a self-contained hierarchy in prose. If explaining it, a child reports to its parent, never the inverse. For example, show which roles manage which resources when defining a permission domain. Use architecture for components and boundaries, sequence for an ordered exchange, or flow for branching steps. Use short node names and label meaningful relationships. Describe details in prose instead of packing them into nodes. Declare nodes before edges, ordered by time for sequence.',
  `Block schemas: ${JSON.stringify(z.toJSONSchema(presentationSchema, { reused: 'ref' }))}`,
].join(' ');

export type UiPiece = { kind: 'text'; text: string } | { kind: 'widget'; block: ModelUiBlock | null };

export function decodeUiFrame(frame: string): ModelUiBlock | null {
  const trimmed = frame.trimEnd();
  if (frame.length > MAX_UI_FRAME_CHARS || !trimmed.endsWith(END)) return null;
  try {
    const value = JSON.parse(trimmed.slice(0, -END.length));
    // Supply only a display heading. The full graph must still pass schema and edge validation.
    if (value?.type === 'diagram' && value.props?.kind === 'tree' && value.props.title === undefined)
      value.props.title = 'Diagram';
    return parseModelUiBlock(value);
  } catch {
    return null;
  }
}

export function createUiStream() {
  let mode: 'prefix' | 'text' | 'frame' | 'discard' = 'prefix';
  let pending = '';
  let lineSample = '';
  let fence: string | undefined;

  function push(chunk: string): UiPiece[] {
    const pieces: UiPiece[] = [];
    function text(next: string) {
      if (!next) return;
      const previous = pieces.at(-1);
      if (previous?.kind === 'text') previous.text += next;
      else pieces.push({ kind: 'text', text: next });
      if (lineSample.length <= 128) lineSample += next.slice(0, 129 - lineSample.length);
    }

    for (let offset = 0; offset < chunk.length;) {
      const newline = chunk.indexOf('\n', offset);
      const end = newline < 0 ? chunk.length : newline;
      let segment = chunk.slice(offset, end);
      offset = newline < 0 ? end : end + 1;
      if (mode === 'prefix' && !fence) {
        const probe = pending + segment.slice(0, START.length - pending.length);
        if (probe === START) {
          mode = 'frame';
          segment = segment.slice(START.length - pending.length);
          pending = '';
        } else if (newline < 0 && START.startsWith(probe) && probe.length < START.length) {
          pending = probe;
          continue;
        }
      }
      if (mode === 'prefix' || mode === 'text') {
        mode = 'text';
        text(pending + segment);
        pending = '';
      } else if (mode === 'frame') {
        if (pending.length + segment.length > MAX_UI_FRAME_CHARS) {
          pending = '';
          mode = 'discard';
        } else {
          pending += segment;
        }
      }
      if (newline < 0) continue;

      if (mode === 'text') {
        const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(lineSample);
        if (marker && !fence && (marker[1]![0] === '~' || !marker[2]!.includes('`'))) {
          fence = marker[1];
        } else if (
          marker &&
          fence &&
          lineSample.length <= 128 &&
          marker[1]!.startsWith(fence) &&
          !marker[2]!.trim()
        ) {
          fence = undefined;
        }
        text('\n');
      } else {
        pieces.push({ kind: 'widget', block: mode === 'frame' ? decodeUiFrame(pending) : null });
      }
      mode = 'prefix';
      pending = '';
      lineSample = '';
    }
    return pieces;
  }

  return {
    push,
    finish(): UiPiece[] {
      if (mode === 'frame') return [{ kind: 'widget', block: decodeUiFrame(pending) }];
      if (mode === 'discard') return [{ kind: 'widget', block: null }];
      return pending ? [{ kind: 'text', text: pending }] : [];
    },
  };
}
