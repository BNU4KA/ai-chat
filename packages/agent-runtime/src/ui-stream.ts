import {
  MAX_UI_FRAME_CHARS,
  explainerMarkdown,
  askUserArgsSchema,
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
  'For a real geographic map, prefer a sourced map page. An image_gallery may supplement that link for existing public maps, but never treat an unverified preview as current. Never use vector shapes to invent geographic borders.',
  'Use a short public-subject search phrase with no URLs, credentials, private data, or references to attachments, email, or conversations. Do not claim that any image was found. For image creation use the existing tool instead.',
  `Gallery schema: ${JSON.stringify(z.toJSONSchema(modelGallerySchema))}`,
].join(' ');

const ROUTE_INSTRUCTION = 'For itineraries use a map with stops matching the text and props.routes: [[1,2,3]] (one-based marker indexes in travel order, up to 3 alternatives). Schematic only. Omit for unrelated places.';
const MAP_INSTRUCTION = [
  'Show known locations on interactive maps, including follow-ups. Example: {"type":"map","props":{"title":"Portugal","regions":[{"code":"PT","label":"Portugal"}],"markers":[{"label":"Lisbon","lat":38.72,"lon":-9.14}]}}.',
  'Use 1–16 known markers (lat ±85, lon ±180) and/or 1–12 distinct regions (ISO alpha-2 countries or UA-NN subdivisions, never UA with UA-NN). Never invent coordinates or shade whole regions for partial control. For changing boundaries link a dated verified source alongside a neutral locator map.',
  ROUTE_INSTRUCTION,
].join(' ');

const UI_FRAME_INSTRUCTION = [
  'Choose by what the user needs to understand. For why/how questions show the mechanism through contrasting conditions or stages in interactive panels. For estimates with variable inputs give the answer at the supplied values and a working slider. Prefer simple controls over decorative charts. For hierarchies show a tree, for location relationships a map, and for side-by-side attributes a table. Do not make up inputs or evidence.',
  'Default to one useful visual or interactive block for substantive explanations, decisions and comparisons, even without an explicit request. Answer the question in its summary or one short sentence. Let the block replace prose, including in short reply mode.',
  'Use plain text for quick facts, greetings, translations, simple corrections, confirmations and explicit text-only requests. Respect the requested format. Skip redundant widgets and do not repeat an unchanged widget on follow-ups. No unsolicited exercises, quizzes or tasks.',
  'Write each block on a standalone line <ui>JSON</ui> (no indentation or Markdown fence, escaped newlines, under 12,000 characters). Put citations in adjacent Markdown, follow-up suggestions on a separate final line.',
].join(' ');

const PANELS = 'For distinct scenarios or stages use this interactive shorthand with 2–5 uniquely labeled panels of plain text. Put the conclusion in summary and show a concrete consequence in each panel. Example: {"type":"interactive","props":{"title":"Cache","summary":"A cache saves repeated work.","panels":[{"label":"First visit","text":"Fetch the page and store a copy."},{"label":"Return visit","text":"Reuse the copy while it is fresh."}]}}';
const SLIDER = 'For quantities or what-if questions let the user change a meaningful input and see the result. Use known data or clearly labeled illustrative assumptions. Example: {"type":"interactive","props":{"title":"Distance","summary":"At 60 km/h, distance grows with time.","state":[{"key":"hours","type":"number","min":1,"max":8,"initial":2}],"nodes":[{"id":"time","type":"slider","key":"hours","label":"Hours"},{"id":"result","type":"metric","label":"Distance","suffix":"km","value":[{"type":"read","key":"hours"},{"type":"literal","value":60},{"type":"op","op":"*"}]}]}}';
const DIAGRAM = 'Show connections, processes and hierarchies with flow, sequence or tree diagrams. Example: {"type":"diagram","props":{"kind":"flow","title":"Delivery","nodes":[{"id":"a","label":"Order"},{"id":"b","label":"Dispatch"}],"edges":[{"from":"a","to":"b"}]}}';
const TABLE_CODE = 'Compare criteria side by side: {"type":"comparison_table","props":{"headers":["Option","Value"],"rows":[["A","1"]]}}. Code: {"type":"code","props":{"language":"ts","source":"const n = 1;"}}.';

// Keep a useful option even when prior turns leave very little context.
export const MINIMAL_UI_INSTRUCTION = [
  'Prefer one helpful block for explanations and comparisons. Keep quick facts and text-only requests plain. No tasks. Use one line <ui>JSON</ui> with citations outside.',
  PANELS, TABLE_CODE,
  ROUTE_INSTRUCTION,
  'Map example: {"type":"map","props":{"title":"Paris","markers":[{"label":"Paris","lat":48.86,"lon":2.35}]}}. Only use known coordinates.',
].join(' ');

export const COMPACT_UI_INSTRUCTION = [
  UI_FRAME_INSTRUCTION, PANELS, SLIDER, DIAGRAM, MAP_INSTRUCTION, TABLE_CODE,
  'Adapt these shapes to the actual question and language. Use only the illustrated block formats.',
].join(' ');

export const UI_INSTRUCTION = [
  UI_FRAME_INSTRUCTION,
  MAP_INSTRUCTION,
  'Use an interactive calculator or simulation when varying inputs helps answer a what-if question; use a reactive chart when it reveals how the result changes. Offer a quiz or practice checklist only on explicit request. Every control must change a visible result or reveal a meaningful alternative. Define writable state first, then derived keys in dependency order. Parents must be earlier groups. Expressions are postfix: read a, read b, then op * means a times b. Keep the summary to one short sentence. For calculators use one slider per adjustable input, one result metric, and no extra chart unless explicitly requested. Finish the calculator before any optional chart in a separate block. Group related metrics in columns. Avoid repeating values in prose that become stale when controls change.',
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
  PANELS, SLIDER,
  'Choose the presentation before writing. Prefer a working control for cause and effect, tabs for alternative scenarios, a diagram for relationships, a chart for trends, a table for criteria or a map for places. Adapt examples to the question and language. Use one focused block by default for these cases. Keep trivial answers plain.',
].join(' ');

export type UiPiece =
  | { kind: 'text'; text: string }
  | { kind: 'question'; arguments: string }
  | { kind: 'widget'; block: ModelUiBlock | null };

// Some providers put ask_user in a display frame. Recognize only this non-writing
// tool, with its exact argument schema, never an arbitrary tool name or prose.
export function framePiece(frame: string): UiPiece {
  const block = decodeUiFrame(frame);
  if (!block && frame.length <= MAX_UI_FRAME_CHARS && frame.trimEnd().endsWith(END)) {
    try {
      const { type, ...fields } = JSON.parse(frame.trimEnd().slice(0, -END.length));
      if (type === 'interactive' && Object.keys(fields).length === 1) {
        const text = explainerMarkdown(fields.props);
        if (text) return { kind: 'text', text: '\n\n' + text + '\n\n' };
      }
      if (type === 'ask_user') {
        const args = Object.keys(fields).length === 1 && 'props' in fields ? fields.props : fields;
        const question = askUserArgsSchema.safeParse(args);
        if (question.success) return { kind: 'question', arguments: JSON.stringify(question.data) };
      }
    } catch {
      // Preserve the existing unavailable placeholder for malformed frames.
    }
  }
  return { kind: 'widget', block };
}

export function decodeUiFrame(frame: string): ModelUiBlock | null {
  const trimmed = frame.trimEnd();
  if (frame.length > MAX_UI_FRAME_CHARS || !trimmed.endsWith(END)) return null;
  try {
    const value = JSON.parse(trimmed.slice(0, -END.length));
    // Supply only a display heading. The full graph must still pass schema and edge validation.
    if (value?.type === 'diagram' && value.props?.kind === 'tree' && value.props.title === undefined)
      value.props.title = 'Diagram';
    // Models often give constant chart coordinates as numbers instead of postfix literals.
    // Normalize only numeric data fields, then validate the entire original widget.
    if (value?.type === 'interactive' && Array.isArray(value.props?.nodes)) {
      for (const node of value.props.nodes) {
        if (node?.type !== 'chart' || !Array.isArray(node.points)) continue;
        for (const point of node.points) {
          for (const key of ['x', 'value']) {
            if (typeof point?.[key] === 'number')
              point[key] = [{ type: 'literal', value: point[key] }];
          }
        }
      }
    }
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
        pieces.push(mode === 'frame' ? framePiece(pending) : { kind: 'widget', block: null });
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
      if (mode === 'frame') return [framePiece(pending)];
      if (mode === 'discard') return [{ kind: 'widget', block: null }];
      return pending ? [{ kind: 'text', text: pending }] : [];
    },
  };
}
