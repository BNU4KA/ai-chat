import { Schema, type Node as DocNode } from 'prosemirror-model';
import { Selection, TextSelection, type Command, type EditorState } from 'prosemirror-state';
import { setBlockType } from 'prosemirror-commands';
import {
  bulletList,
  orderedList,
  listItem,
  liftListItem,
  splitListItem,
  wrapRangeInList,
} from 'prosemirror-schema-list';
import type { DocumentBlock } from '@ai-chat/contracts';
import { blankTable, type BlockKind } from './draft-blocks';

// The editable schema mirrors the export contract. Model strings are always text nodes.
export const canvasSchema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: {
      group: 'block',
      content: 'text*',
      toDOM: () => ['p', 0],
      parseDOM: [{ tag: 'p' }],
    },
    heading: {
      group: 'block',
      content: 'text*',
      attrs: { level: { default: 1 } },
      toDOM: (node) => ['h' + node.attrs.level, 0],
      parseDOM: [1, 2, 3].map((level) => ({ tag: 'h' + level, attrs: { level } })),
    },
    bullet: { ...bulletList, group: 'block', content: 'item+' },
    numbered: { ...orderedList, group: 'block', content: 'item+' },
    item: { ...listItem, content: 'paragraph+' },
    table: {
      group: 'block',
      isolating: true,
      content: 'header row*',
      toDOM: () => ['div', { class: 'canvas-grid' }, ['table', ['tbody', 0]]],
      parseDOM: [{ tag: 'table' }],
    },
    header: {
      content: 'cell+',
      toDOM: () => ['tr', { class: 'canvas-header' }, 0],
      parseDOM: [{ tag: 'tr.canvas-header' }],
    },
    row: { content: 'cell*', toDOM: () => ['tr', 0], parseDOM: [{ tag: 'tr' }] },
    cell: { content: 'text*', isolating: true, toDOM: () => ['td', 0], parseDOM: [{ tag: 'td' }] },
    text: {},
  },
});
const nodes = canvasSchema.nodes;
const textNode = (kind: string, value: string) =>
  canvasSchema.node(kind, null, value ? canvasSchema.text(value) : undefined);

export function toCanvas(blocks: DocumentBlock[]) {
  return canvasSchema.node(
    'doc',
    null,
    blocks.length
      ? blocks.map((block) => {
          switch (block.type) {
            case 'paragraph':
              return textNode('paragraph', block.text);
            case 'heading':
              return canvasSchema.node(
                'heading',
                { level: block.level },
                block.text ? canvasSchema.text(block.text) : undefined,
              );
            case 'list':
              return canvasSchema.node(
                block.ordered ? 'numbered' : 'bullet',
                null,
                (block.items.length ? block.items : ['']).map((item) =>
                  canvasSchema.node('item', null, textNode('paragraph', item)),
                ),
              );
            case 'table':
              return canvasSchema.node(
                'table',
                null,
                [block.header, ...block.rows].map((row, i) =>
                  canvasSchema.node(
                    i ? 'row' : 'header',
                    null,
                    row.map((cell) => textNode('cell', cell)),
                  ),
                ),
              );
          }
        })
      : [textNode('paragraph', '')],
  );
}

function strings(node: DocNode) {
  const values: string[] = [];
  node.forEach((child) => values.push(child.textBetween(0, child.content.size, '\n')));
  return values;
}

export function fromCanvas(doc: DocNode): DocumentBlock[] {
  const blocks: DocumentBlock[] = [];
  doc.forEach((block) => {
    switch (block.type.name) {
      case 'heading':
        blocks.push({ type: 'heading', level: block.attrs.level, text: block.textContent });
        break;
      case 'paragraph':
        blocks.push({ type: 'paragraph', text: block.textContent });
        break;
      case 'bullet':
      case 'numbered': {
        const items = strings(block);
        for (let i = 0; i < items.length; i += 100)
          blocks.push({
            type: 'list',
            ordered: block.type.name === 'numbered',
            items: items.slice(i, i + 100),
          });
        break;
      }
      case 'table': {
        const rows: string[][] = [];
        block.forEach((row, _, index) => {
          if (index) rows.push(strings(row));
        });
        blocks.push({ type: 'table', header: strings(block.firstChild!), rows });
        break;
      }
    }
  });
  return blocks;
}

export function currentKind(state: EditorState) {
  const { $from } = state.selection;
  return $from.depth ? $from.node(1).type.name : '';
}

export const canvasEnter: Command = (state, dispatch) => {
  const { $from, empty } = state.selection;
  if ($from.parent.type === nodes.cell) return true;
  if ($from.depth < 2 || $from.node(-1).type !== nodes.item) return false;
  return empty && !$from.parent.content.size
    ? liftListItem(nodes.item!)(state, dispatch)
    : splitListItem(nodes.item!)(state, dispatch);
};

export function formatSelection(kind: BlockKind): Command {
  return (state, dispatch) => {
    const current = currentKind(state);
    const list = current === 'bullet' || current === 'numbered';
    if (current === 'table') return false;
    const target = nodes[kind]!;
    if (kind === 'bullet' || kind === 'numbered') {
      if (!list) {
        const { from, to } = state.selection;
        const tr = state.tr.setBlockType(from, to, nodes.paragraph!);
        const range = tr.selection.$from.blockRange(tr.selection.$to);
        if (!range || !wrapRangeInList(tr, range, target)) return false;
        dispatch?.(tr.scrollIntoView());
        return true;
      }
      if (kind === current) return liftListItem(nodes.item!)(state, dispatch);
      dispatch?.(state.tr.setNodeMarkup(state.selection.$from.before(1), target));
      return true;
    }
    if (list)
      return liftListItem(nodes.item!)(state, (tr) => {
        const lifted = state.apply(tr);
        if (kind === 'heading')
          tr.setBlockType(lifted.selection.from, lifted.selection.to, target, { level: 1 });
        dispatch?.(tr);
      });
    const level = current === 'heading' ? (state.selection.$from.parent.attrs.level % 3) + 1 : 1;
    return setBlockType(target, kind === 'heading' ? { level } : null)(state, dispatch);
  };
}

export function appendCanvas(kind: 'paragraph' | 'table'): Command {
  return (state, dispatch) => {
    const block =
      kind === 'table' ? toCanvas([blankTable()]).firstChild! : textNode('paragraph', '');
    const end = state.doc.content.size;
    const tr = state.tr.insert(end, block);
    dispatch?.(tr.setSelection(Selection.near(tr.doc.resolve(end + 1))).scrollIntoView());
    return true;
  };
}

export const removeSelected: Command = (state, dispatch) => {
  const { $from, empty } = state.selection;
  if (!empty) {
    dispatch?.(state.tr.deleteSelection());
    return true;
  }
  if (!$from.depth) return false;
  const depth =
    $from.depth > 1 && $from.node(2).type === nodes.item && $from.node(1).childCount > 1 ? 2 : 1;
  dispatch?.(state.tr.delete($from.before(depth), $from.after(depth)));
  return true;
};

export function editRow(add: boolean): Command {
  return (state, dispatch) => {
    const { $from } = state.selection;
    if (currentKind(state) !== 'table' || $from.depth < 2) return false;
    const table = $from.node(1);
    if (!add) {
      if ($from.index(1) === 0 || table.childCount <= 2) return false;
      dispatch?.(state.tr.delete($from.before(2), $from.after(2)));
      return true;
    }
    if (table.childCount > 200) return false;
    const pos = $from.after(2);
    const tr = state.tr.insert(
      pos,
      canvasSchema.node(
        'row',
        null,
        strings(table.firstChild!).map(() => textNode('cell', '')),
      ),
    );
    dispatch?.(tr.setSelection(TextSelection.create(tr.doc, pos + 2)).scrollIntoView());
    return true;
  };
}
