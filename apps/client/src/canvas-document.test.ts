import { EditorState, TextSelection, type Command } from 'prosemirror-state';
import { expect, it } from 'vitest';
import { documentContentSchema, type DocumentBlock } from '@ai-chat/contracts';
import { canvasEnter, editRow, formatSelection, fromCanvas, toCanvas } from './canvas-document';

function apply(state: EditorState, command: Command) {
  let next = state;
  expect(
    command(state, (tr) => {
      next = state.apply(tr);
    }),
  ).toBe(true);
  next.doc.check();
  return next;
}

it('round trips the existing file format, including tables and literal text', () => {
  const blocks: DocumentBlock[] = [
    { type: 'heading', level: 2, text: 'History' },
    { type: 'paragraph', text: 'One\nTwo <script>literal</script>' },
    { type: 'list', ordered: true, items: ['Egypt', 'Rome'] },
    { type: 'table', header: ['Year', 'Event'], rows: [['1', 'Text']] },
  ];
  const doc = toCanvas(blocks);
  expect(fromCanvas(doc)).toEqual(blocks);
  let cell = 0;
  doc.descendants((node, pos) => {
    if (node.type.name === 'cell') cell = pos + 1;
  });
  const state = EditorState.create({ doc, selection: TextSelection.create(doc, cell) });
  const added = apply(state, editRow(true));
  expect(fromCanvas(added.doc).at(-1)).toMatchObject({
    rows: [
      ['1', 'Text'],
      ['', ''],
    ],
  });
  expect(fromCanvas(apply(added, editRow(false)).doc)).toEqual(blocks);
});

it('formats a single selection across paragraphs and exits an empty list item', () => {
  const doc = toCanvas([
    { type: 'paragraph', text: 'One' },
    { type: 'paragraph', text: 'Two' },
  ]);
  const start = EditorState.create({ doc, selection: TextSelection.create(doc, 2, 8) });
  const list = apply(start, formatSelection('bullet'));
  expect(fromCanvas(list.doc)).toEqual([{ type: 'list', ordered: false, items: ['One', 'Two'] }]);
  const end = TextSelection.atEnd(list.doc);
  const added = apply(list.apply(list.tr.setSelection(end)), canvasEnter);
  const finished = apply(added, canvasEnter);
  expect(fromCanvas(finished.doc)).toEqual([
    { type: 'list', ordered: false, items: ['One', 'Two'] },
    { type: 'paragraph', text: '' },
  ]);
  expect(documentContentSchema.safeParse({ blocks: fromCanvas(finished.doc) }).success).toBe(true);
});

it('deletes across a heading and a paragraph without dropping surrounding text', () => {
  const doc = toCanvas([
    { type: 'heading', level: 2, text: 'ABC' },
    { type: 'paragraph', text: 'DEF' },
  ]);
  const state = EditorState.create({ doc, selection: TextSelection.create(doc, 2, 8) });
  expect(state.apply(state.tr.deleteSelection()).doc.textContent).toBe('AF');
});

it('turns a heading and following paragraph into a single numbered list', () => {
  const doc = toCanvas([
    { type: 'heading', level: 2, text: 'Nile' },
    { type: 'paragraph', text: 'Delta' },
  ]);
  const start = EditorState.create({ doc, selection: TextSelection.create(doc, 1, 10) });
  expect(fromCanvas(apply(start, formatSelection('numbered')).doc)).toEqual([
    { type: 'list', ordered: true, items: ['Nile', 'Delta'] },
  ]);
});
