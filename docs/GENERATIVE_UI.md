# Generative UI

## GUI-01: Streaming vertical slice

Migration `0018_enable_generative_ui_by_default.sql` turns **Generative UI** on
for existing profiles and enables it by default for new profiles. Users can
turn it off in Settings → General; the preference syncs across devices.
A new run (including a manual retry) copies the current choice
into its server-owned run snapshot, so changing the switch never changes an active
run or the rendering of saved responses. The off path does not add a component
catalog or ask for structured model output.

The initial catalog includes Markdown, a comparison table, and a code block.
The existing model adapter may produce ordinary Markdown alongside standalone
single-line frames:

```text
Here are the options:
<ui>{"type":"comparison_table","props":{"headers":["Option","Value"],"rows":[["A","1"]]}}</ui>
<ui>{"type":"code","props":{"language":"js","source":"const a = 1;\nconsole.log(a);"}} </ui>
```

In each frame, the `</ui>` marker must follow the single JSON value; whitespace
around that value is allowed. The runtime generates the catalog from the shared
schemas in `packages/contracts/src/generative-ui.ts`. The adapter remains responsible
for provider transport and ordinary tool calls, separate from UI framing. The model
does not supply executable code or renderer identifiers beyond the schema allowlist.
Code content is displayed as inert text.

## Storage and events

History and run snapshots optionally include `assistant_message.ui` (the same `ui`
field on a history message). Version 1 has ordered `blocks` with server-assigned IDs
stable within the message. The initial block kinds are `markdown`, `comparison_table`,
`code`, and `unavailable`. The normal `content` field remains a Markdown projection
for older clients, unsupported document versions, export, and model history.

- `message.delta` appends text as before. After the first UI block, normal deltas also
  append to or start a Markdown block. A `projection_only: true` delta appends only
  to legacy `content`.
- `message.ui.block` contains `{ message_id, version: 1, block }`. First commit the
  preceding text, then publish the block and its projection delta in that order.
  Blocks and projection changes are persisted in the same transaction as the events.
- A terminal event may carry the final `ui` document after removing a suggestions
  suffix. A reconnect uses an owner-scoped snapshot whose cursor and message are
  read together; replay ignores duplicate sequences and reloads on gaps.
- A malformed or unknown frame becomes an inert fallback, without preventing later
  text from rendering. Frames are capped at 12,000 characters, with at most 16
  non-Markdown widgets per message.

## Development and rollout

Run migration `0016_generative_ui.sql` before updating the API and worker. Existing
messages need no backfill; the new columns are additive. No new credentials or
services are required for GUI-01. Use `pnpm test`, `pnpm test:integration` with a
disposable PostgreSQL instance, and `pnpm test:e2e --grep 'Generative UI'`.

The enabled path sends extra input tokens for the catalog. Output cost depends on
whether structured blocks replace prose and how much data they carry; do not assume
a fixed multiplier. Cost comparisons need live measurements using the same model,
input and context.

## GUI-02A: Interactive widgets and diagrams

Version 1 now also accepts `interactive` and `diagram`. Both use the same SSE
events, IDs, storage, and Markdown projection; no additional migration is needed.
The model catalog is generated from the shared schemas and instructs the model to
choose widgets only when they help explain the answer.

An interactive block declares bounded number, boolean, and choice fields in `state`,
optional `derived` expressions in dependency order, and a list of `nodes`.
`parent` points to an earlier `group`, and `when` controls visibility. Sliders and
`number_input` nodes bind to numeric fields; toggles bind to booleans. A `choice`
node binds to a choice field with 2–8 labeled options with distinct integer
values. Expressions may read the selected number. The same allowlist applies
to button writes and restored choices. Web renders a select, while native
renders an accessible option list. Exact numeric input commits on blur or
submit and accepts a dot or comma decimal separator. Invalid input does not
change the last accepted value. Metrics, progress indicators, and bar/line/area
charts bind to expressions. Buttons atomically apply a list of writes if every
value satisfies its field constraints. A reset restores defaults; an optional
event log shows at most 20 accepted button, toggle, or choice actions. No
interaction calls the model or a privileged endpoint.

Use `text` for literal paragraphs, headings, quotes, and captions through its
optional `appearance` property. A `rich_text` node renders up to 12 literal
spans (800 characters combined) with optional `strong`, `italic`, or `code`
emphasis. A `list` has one to eight literal items and may be `ordered`; a
`divider` separates related groups visually. These nodes accept the same
parent and visibility conditions as other widget content, and never interpret
HTML, link syntax, or Markdown inside their strings.

Groups default to `stack`. With `layout: "columns"` their visible children are
laid out in two columns when the group is at least 440 points wide, and stack
below that width without changing reading order. A `data_table` node defines a
non-blank label, 2–6 non-blank headers, and 1–8 rows matching the header count. Each cell is literal
text or a postfix expression over the widget's values. Failed expressions render
as `—`, and text is escaped before it reaches the existing Markdown table
renderer. On web the horizontal table scroller can receive keyboard focus.
Tables react to local state without changing the saved document;
older clients retain the widget's Markdown summary.

`key_value` shows up to eight named facts, each with a literal value or a
postfix expression. Values are selectable plain text and preserve line breaks
and surrounding whitespace.
`timeline` shows up to eight events in the order supplied, with stable item IDs
and optional captions and time labels. With `appearance: "steps"`, the optional
`current` expression selects a one-based step; earlier steps are complete and
later steps upcoming. Invalid or unavailable values leave statuses unset.
`badge` renders a short literal status with an optional neutral, info, success,
or warning accent. Use a descriptive label so color is not the only signal.

Groups with `layout: "tabs"` or `"accordion"` require a label and 1–6 direct
child groups with distinct labels. Those labels become the controls; put
content inside the child groups. Tabs open the first visible section by default
and support arrow keys, Home, and End on web. If a selected tab becomes
unavailable, the first remaining tab becomes selected and retains its selection
when the other tab returns. On web, if focus was inside the removed tab or
panel, it moves to the remaining selected tab. Accordion sections start
collapsed and can open independently. Inactive panels stay mounted but hidden
from the UI and accessibility tree. Navigation state is transient; widget
inputs keep their usual scope and persistence.

Use a `repeat` node to render one read-only template over 1–8 rows. Give
the node a label and 1–6 unique `keys`, and give every row a stable `id`, a
label, and a `values` array of numbers or booleans in key order. Child
expressions and the optional `where` predicate can read those row-local keys
alongside widget values. Row keys cannot shadow widget values, and are not
visible outside the template. Filtering and recalculation run locally; only
the underlying widget input state is persisted.

The template supports stack and column groups, text, rich text, lists,
dividers, tables, named facts, badges, timelines, metrics, progress, and charts.
Nested repeats, navigation sections, and writable
controls are not permitted. A widget may expand to at most 96 rendered nodes,
including row wrappers, even if a filter would hide some rows.
When filtering removes the last result, the empty message is announced
without moving focus away from the filter.

Use `text_input` with a `text` state field for a single-line draft, or set
`multiline: true` on the field for a textarea. The field declares `initial`
and `maxLength` (1–240). Limits and the `length` operation count UTF-16 code
units; `eq` compares text exactly and numeric operations do not coerce it.
Text stays in the mounted widget, is omitted from saved state and the action
log, and is not sent unless explicitly included in a reviewed submission.
Reset restores the declared initial value; reopening a message does not restore entered text. A button that writes
any saved input cannot read draft text or a derived value that depends on it,
whether in an assignment, its enabled condition or a visibility condition.

`choice` defaults to radio options; `appearance: "select"` uses a dropdown.
`toggle` defaults to a switch; `appearance: "checkbox"` uses a checkbox with
the same boolean binding. `date_input` binds to a `date` field whose `initial`,
`min`, and `max` are inclusive Gregorian `YYYY-MM-DD` dates. Its calendar
uses date-only values regardless of local timezone. Dates are transient like
text, can be compared with `eq`, and do not write to a calendar or book an event.
Transient inputs may drive previews and feedback, but cannot gate the
visibility of controls that change saved fields or reset those fields.

Expressions are postfix JSON instructions. For example, to double `quantity`:

```json
[
  { "type": "read", "key": "quantity" },
  { "type": "literal", "value": 2 },
  { "type": "op", "op": "*" }
]
```

Only the operations in `packages/contracts/src/ui-widget.ts` are available.
There is no JavaScript execution, property access, or looping. Limits include 12
writable and 12 derived keys, 32 nodes, five nesting levels, 32 operations per
expression, and 16 points per chart. Invalid arithmetic produces no usable value;
invalid writes leave state unchanged. Bar, line, and area charts use labeled
categories. A `scatter` chart instead requires an `x` expression alongside each
point's `value` expression for y. Both coordinates react to local state; a point
with a missing or non-numeric coordinate is skipped in the plot and its values
remain available in the text legend. Other chart styles reject `x`.

Use `pie` for up to eight distinctly labeled parts of a whole. Positive numeric
values determine the slices; zero stays in the legend and negative or undefined
values are unavailable. The legend lists values and their shares without relying
on color alone. Use `heatmap` for up to four rows and four columns. Each point
uses `row` for its row and `label` for its column; row/column pairs are unique
and their order follows first appearance. The numeric value determines the shade
relative to the visible range. Missing or undefined cells show `—`. Only
heatmaps accept `row`. Pie categories and heatmap row and column names must be
non-blank and have no leading or trailing whitespace. On native, a heatmap cell
includes its row and column names in its accessibility label. Both chart styles
can bind values to widget expressions.

The standalone `developer` block accepts `{ kind, source }`. `json` validates
serialized JSON and formats it without changing literals, precision, key order,
or duplicate keys. `diff` highlights unified diff headers and added/removed
lines. `terminal` displays plain output, with no ANSI control sequences. All
three use the existing selectable code surface and user-initiated copy button.
They have a fenced Markdown fallback; they do not execute code or commands.
The source and normalized result are limited to 6,000 characters, with at most
200 display lines. JSON additionally has an eight-level nesting limit and a
512-token limit. CRLF is normalized and disallowed control characters are
rejected.

The `developer` kind `editor` offers a local plain-text code draft with copy and
reset. Draft edits are never executed, persisted, sent to the model, or written
back to the message. Reopening or reloading the message restores the original
source. The editor caps drafts at 6,000 characters, with no restriction on
programming language.

A `file_tree` block declares up to 32 entries in `props.entries`. Each entry
has a unique `id`, a single `name` segment, `kind` (`file` or `directory`), and
an optional `parent` naming an earlier directory. Nesting is limited to five
levels including the root. Paths, dot segments, and duplicate sibling names
are rejected. Folders expand locally, and leaves are inert text; the tree has
no connection to the device or backend filesystem. The Markdown fallback is a
fenced, indented outline.

A diagram declares a `kind` (`flow`, `architecture`, `sequence`, `tree`, `state`,
or `network`), up to 12 nodes with unique IDs, and up to 20 edges between declared nodes. The
client computes layout and renders trusted SVG primitives with a textual
description of all nodes and connections. Model-supplied SVG, HTML, and scripts
are not accepted. Undefined chart values keep their categories and break line and
area segments. Slider stops include both endpoints even when the range is not
divisible by the step.

Graph layout measures the response column. A hierarchy that would shrink below 80%
uses an indented outline with the root first and every edge label alongside its child.
Graphs with cycles, multiple parents or parallel edges keep their full topology in a
fit-to-width overview. Full size enables horizontal panning. Text details remain
available at both sizes. Heatmaps scroll within the widget when the values need more room.

For custom drawings, use `diagram` with `kind: "vector"`, a title (up to 64
characters), a plain-text description of what the drawing conveys (up to 400
characters), and an integer canvas size of 32–512 units per side. Supply
1–24 shapes in drawing order: `rect` (`x`, `y`,
`width`, `height`), `circle` (`x`, `y`, `radius`), `line` (`from`, `to`), or
`polygon` (`points`, 3–12). Use integer coordinates inside the canvas;
line endpoints and polygon vertices are `{ x, y }` objects. Each shape takes
a `tone` (`neutral`, `accent`, `info`, or `success`) resolved by the theme.
Raw SVG, paths, URLs, scripts, styles, and extra shape attributes are not
accepted. The title and equivalent description stay visible and appear in
the Markdown fallback. Assistive technology reads the text, not the shapes.

Widget inputs are kept per account, conversation, message, and block. Web uses
session storage and restores inputs after reload in the same tab. iOS and Android
store the same bounded input snapshot in the app's local document directory,
with debounced writes, bounded retries, and flush attempts on app-state changes.
Two alternating generations preserve the last valid snapshot if a write is
interrupted. An abrupt termination can lose an input that has not been flushed
yet. Restored fields are validated against the current block; derived values are recalculated and
the event log is not persisted. Conversation deletion clears its widget inputs,
and signing out or changing accounts clears the outgoing account's inputs.
If the store cannot be read during conversation deletion, cleanup attempts to
clear all widget inputs for that account. Persistent filesystem failures can
prevent durable cleanup; pending cleanup masks the previous snapshot in the
running app while retries are attempted.
The server persists block definitions independently of the local input state.

The development-only `/ui-playground` demonstrates a calculator, simulator, quiz,
checklist, all six graph diagrams, a vector drawing, and local-only previews
for form submission and draft approval. To extend the catalog,
update the shared discriminated schema and semantic validator first, add the
trusted client renderer and Markdown projection, then add a playground example
and a test at the appropriate boundary.

### Reviewed widget actions

A `submit` node declares a `label`, `prompt`, and optionally up to eight
distinct `fields` identifying declared input keys. With no fields, it is a
plain follow-up; with fields, the preview shows the exact prompt and selected
values that will be sent as one normal chat message. Typing, opening or
cancelling a preview, and reloading do not submit a message. Unlisted values
and derived values are excluded. Explicitly sent data follows chat history and
provider-context rules, while the widget drafts themselves remain transient.

The only direct server intention is `create_mail_draft`. It carries fixed
`args` (`to` with one to five addresses, `subject`, and `body_text`), no dynamic
bindings. The chat previews the values and sends only a reference to the saved
message, block and node. The server verifies that the completed assistant
message belongs to the active branch of this conversation, resolves the
allowlisted intention from stored data, and checks that Gmail is enabled and
connected. The worker rechecks the grant and uses the existing exact-argument
approval card. The draft stays unsent, and this action does not call a model.
Missing grants, stale or foreign references, and raw tool or authorization
fields are rejected. Rendering, input changes and widget visibility confer
no permission to write.

Native-device, live-provider, and production verification remain separate
from the automated web checks. Direct local-model routing remains deferred.

### OpenRouter output modes

The worker uses the pinned catalog capability from run creation. With
Generative UI enabled, a fresh `structured_outputs` capability enables
[OpenRouter's strict `json_schema` streaming request](https://openrouter.ai/docs/guides/features/structured-outputs)
with parameter-aware routing. When the selector fits the full or compact catalog, the response begins
with a `presentation` object and then carries a `segments` array of Markdown
strings and individual V1 frames. The model selects a presentation before drafting the explanation.
The `explainer` kind carries title, summary and panels directly, avoiding a
second JSON encoding. It expands to the same validated tabs as the shorthand.
When a static explanation exceeds display limits, the worker can retain its
validated title, summary and panels as escaped Markdown. Rejected frames do
not displace valid text or count as successful answers on their own. An empty
response fails without an automatic second provider call. Legacy unavailable
blocks use the saved text if present.
A `calculator` specifies one to four controls and a bounded postfix expression.
The runtime checks its initial result against the supplied expected value before
emitting a V1 widget. This checks internal consistency only. A `hierarchy` uses
parent indexes and a `diagram` uses labels and indexed edges. Both expand into
validated diagrams. The decoder still accepts legacy diagram frames.
The `comparison`, `map` and `interactive` kinds require a primary
`frame` matching the requested type. The `text` kind carries no frame.
A valid primary block streams when the opening closes. A placeholder or
rejected calculator may be superseded by a valid subsequent block in the same
response. Never infer missing data from truncated JSON. Preserve valid prose.
Tool calls are still streamed separately through the normal approval path.
Incompatible or unverified models use the framed text protocol without
changing providers. The compact catalog includes a working reactive slider, diagram,
map, table, code and tab examples. When less space remains, the minimal catalog
retains tabs, a marker map, table and code. Use segments alone when the selector
does not fit, then framed text, then ordinary Markdown. No extra model call is made.

### Explanations by default

When enabled, prefer one useful block for substantive explanations and decisions
without waiting for a format request. Give the answer in the summary. Let users
vary a meaningful input, explore scenarios or follow a process. Use plain answers
for quick facts, greetings and text-only requests. Keep practice opt-in. The model
chooses the presentation. Short replies still limit explanatory prose.

The model can use a shorthand for two to five distinct plain-text views.

```text
<ui>{"type":"interactive","props":{"title":"Cache","summary":"A cache saves repeated work.","panels":[{"label":"First visit","text":"Fetch and store the page."},{"label":"Return visit","text":"Reuse the fresh copy."}]}}</ui>
```

The parser expands this form to validated V1 tabs before persistence.
The client renders static, title-matched text explainers as disclosure rows
with the first section expanded. Each row expands and collapses independently.
Multiple explanations can remain open together. Stored widgets
use the same rendering path. Stateful tabs retain their keyboard navigation. The parser accepts
no actions or expressions in panels. Plain text projection retains the static
views for future messages and exports. Conditional content stays out of that
projection.

### OpenRouter live probe

Export an authorized sandbox `OPENROUTER_API_KEY` locally, then run:

```sh
node scripts/probe-openrouter-ui.ts MODEL_ID
```

The probe makes four potentially billable streaming requests: one plain prompt
and one comparison prompt, each with the same model and synthetic context with
the UI catalog off and on. It uses the chat's OpenRouter adapter, UI prompt
and frame parser without tools, credentials from user accounts, or database
writes. It prints provider-reported input/output tokens, per-pair token
differences, estimated cost when available, and counts of streamed text
chunks and valid/invalid UI blocks.
It does not print prompts, responses, or the key and does not retry failed
requests. Compare each prompt pair separately. The comparison prompt should
produce a `comparison_table` before the stream ends in UI mode; a plain
Markdown answer remains valid but does not demonstrate structured rendering.
The probe selects the format using the current model catalog. This checks
provider behavior rather than running the full client/worker application.

## GUI-03: Trusted image search

On an opted-in run with Web enabled, the model may propose one
`{"type":"image_gallery","props":{"title":"Fern fronds","query":"fern frond closeup"}}`
when existing public images are requested or materially improve the answer.
The query is a short public phrase, not a URL; it must not include private
information or conversation details. The worker must also have
`IMAGE_SEARCH_ENABLED=true`, `TAVILY_API_KEY`, and the existing private
local object storage configuration. Without them chat still works and no image
search starts. Apply `0017_ui_image_galleries.sql` before deploying the API
and worker. When rolling back, leave the additive migration, disable
`IMAGE_SEARCH_ENABLED`, and allow queued gallery jobs and their outbox records
to drain. Keep the gallery-aware cleanup code while private gallery objects
remain; the older worker would delete their message metadata without deleting
the objects.

The UI block publishes only the title and an opaque gallery ID. The same
transaction creates a durable worker job. Tavily receives one basic semantic
search, limited to 20 queued galleries per account per UTC day and 200 stored
galleries per account. Duplicate
worker deliveries do not repeat the search; an abandoned or expired job
degrades to unavailable rather than making an uncertain second provider
request. Provider search submissions and reported Tavily credits are logged
separately from model usage, without search terms or URLs. These credits are
not part of OpenRouter token accounting. Image generation remains on the existing
`generate_image` tool and its accounting path.

Only provider results can become download candidates. The worker resolves
and pins a public address for each HTTPS connection and repeats validation
on redirect. It considers at most six candidates, accepts at most three
images, enforces connection deadlines and a 3 MiB input limit, and decodes
only matching JPEG, PNG, GIF or WebP raster bytes (up to 8 megapixels and
4,096 pixels on either side). It stores freshly encoded static JPEG previews
at up to 900 pixels per side with input metadata removed. SVG, documents and
embeds are not fetched by the client or rendered. Attribution names the
publisher host when supplied and the image host otherwise; captions may be
provider-generated. A result is not proof of reuse rights.

Authenticated gallery endpoints are scoped to the owner, message and gallery.
The client polls metadata while a search is pending, then fetches fresh
signed previews only after **Show images**. Failed previews can be retried
without issuing a new search. A temporary metadata refresh failure keeps
open images visible. An unavailable status or an authorization or not-found
response removes them. Chat/account deletion blocks access and purges preview
objects with the rest of the private files. Already issued signed URLs have
the same short lifetime as other private file links.

### Responsive rendering and provider variations

The structured stream accepts standalone UI frames surrounded by Markdown in
one segment, including when a provider sends only the segments array. Fenced
examples stay literal. A segment that expands beyond the document widget limit
is rejected. The decoder drops exact repetitions of the primary presentation
after validation. A tree with an omitted title gets a localized generic heading.
The decoder normalizes constant numeric chart coordinates into literal expressions
and accepts complete JSON frames with missing tags or a leaked closing delimiter.
When only a type placeholder arrives, a matching subsequent widget can fulfill it.
A complete primary survives a missing trailing segments array. A malformed panel
repeat matching the primary title and ordered labels can be suppressed, never rendered.
Invalid relationships, unknown properties and incomplete widget payloads remain invalid.

Diagrams and interactive blocks share the chat card surface, heading and spacing.
A wide, single-root, three-level tree groups children under their parents in
columns based on measured space. Narrow layouts stack the branches. Other wide
forests use indented rows. Full size and textual details remain available.
Cartesian charts measure their own column. Short series align the captions with
the data points. Longer series and scatter data use a wrapping legend. Generated
tables with two or three short columns share available width. Tables with long
values keep intrinsic widths and local keyboard scrolling.

## Geographic reference maps

The `map` frame accepts a title and at least one marker or region. Markers use
numeric latitude (−85 to 85) and longitude (−180 to 180). Regions use a supported
two-letter country code or a Ukrainian subdivision code such as UA-46. Do not mix
UA and its subdivisions. A frame accepts up to 16 markers and 12 distinct regions.
Only local geometry can be drawn. The model cannot specify tiles, paths or URLs.
The structured primary presentation kind is `map`. The same frame works in a
Markdown stream. Plain text export keeps the coordinates, codes and labels.

```text
<ui>{"type":"map","props":{"title":"Portugal","regions":[{"code":"PT","label":"Portugal"}],"markers":[{"label":"Lisbon","lat":38.72,"lon":-9.14}]}}</ui>
```

The client renders a simplified Web Mercator atlas in SVG with a tappable legend,
numbered markers, zoom, drag and reset. Initial country framing uses the largest
polygon by bounding area. Small islands may be omitted. This is a general
reference map without streets or live political, military or weather overlays.
Use a separately verified dated source for changing boundaries.

To rebuild, download `ne_50m_admin_0_countries.geojson` and
`ne_10m_admin_1_states_provinces.geojson` from the public-domain
[Natural Earth repository](https://github.com/nvkelso/natural-earth-vector/tree/master/geojson).
Run `python3 scripts/build-atlas.py ne_50m_admin_0_countries.geojson ne_10m_admin_1_states_provinces.geojson`
from the repository root. Regenerate the client atlas and contract code set together.

### Structured response completion

For `{"kind":"text"}`, put the full Markdown answer in `segments`, one short
paragraph per string. Each complete paragraph streams independently. Legacy
`answer` strings following the text selector stream as decoded characters,
holding incomplete escapes across chunks. A provider length stop keeps
committed text, marks the run failed, and never executes unfinished calls.
Empty terminal replies without a tool call are provider errors. A retry is manual.
