import { describe, expect, it } from 'vitest';
import type { DocumentBlock } from '@ai-chat/contracts';
import {
  addListItem,
  addTableRow,
  appendBlock,
  blankParagraph,
  patchListItem,
  patchTableCell,
  removeBlockAt,
  removeListItem,
  removeTableRow,
  setBlockKind,
} from './draft-blocks';

const paragraph: DocumentBlock = { type: 'paragraph', text: 'One\nTwo' };
const heading: DocumentBlock = { type: 'heading', level: 1, text: 'Title' };

describe('draft blocks', () => {
  it('turns a paragraph into a heading, list, or back into text', () => {
    expect(setBlockKind(paragraph, 'heading')).toEqual({ type: 'heading', level: 1, text: 'One Two' });
    expect(setBlockKind(heading, 'heading')).toEqual({ type: 'heading', level: 2, text: 'Title' });
    expect(setBlockKind({ type: 'heading', level: 3, text: 'Title' }, 'heading')).toEqual({
      type: 'heading',
      level: 1,
      text: 'Title',
    });
    expect(setBlockKind(paragraph, 'bullet')).toEqual({
      type: 'list',
      ordered: false,
      items: ['One', 'Two'],
    });
    expect(setBlockKind({ type: 'list', ordered: false, items: ['One', 'Two'] }, 'numbered')).toEqual({
      type: 'list',
      ordered: true,
      items: ['One', 'Two'],
    });
    expect(setBlockKind({ type: 'list', ordered: true, items: ['One'] }, 'paragraph')).toEqual({
      type: 'paragraph',
      text: 'One',
    });
  });

  it('keeps the same block when the kind does not change', () => {
    expect(setBlockKind(paragraph, 'paragraph')).toBe(paragraph);
    const list: DocumentBlock = { type: 'list', ordered: false, items: ['One'] };
    expect(setBlockKind(list, 'bullet')).toBe(list);
  });

  it('edits list items and keeps one empty item', () => {
    const list: DocumentBlock = { type: 'list', ordered: false, items: ['One'] };
    const empty: DocumentBlock = { type: 'list', ordered: false, items: [''] };
    expect(patchListItem(list, 0, 'Two')).toEqual({ type: 'list', ordered: false, items: ['Two'] });
    expect(addListItem(list, 0)).toEqual({ type: 'list', ordered: false, items: ['One', ''] });
    expect(removeListItem(empty, 0)).toBe(empty);
    const single: DocumentBlock = { type: 'list', ordered: true, items: ['Only'] };
    expect(removeListItem(single, 0)).toEqual({ type: 'list', ordered: true, items: [''] });
  });

  it('edits table cells and rows', () => {
    const table: DocumentBlock = { type: 'table', header: ['A', 'B'], rows: [['1', '2']] };
    expect(patchTableCell(table, -1, 1, 'C')).toEqual({
      type: 'table',
      header: ['A', 'C'],
      rows: [['1', '2']],
    });
    expect(patchTableCell(table, 0, 0, '9')).toEqual({
      type: 'table',
      header: ['A', 'B'],
      rows: [['9', '2']],
    });
    expect(addTableRow(table)).toEqual({
      type: 'table',
      header: ['A', 'B'],
      rows: [
        ['1', '2'],
        ['', ''],
      ],
    });
    expect(removeTableRow(table, 0)).toBe(table);
  });

  it('flattens a table into a paragraph', () => {
    const table: DocumentBlock = {
      type: 'table',
      header: ['Item', 'Value'],
      rows: [['a', '1']],
    };
    expect(setBlockKind(table, 'paragraph')).toEqual({
      type: 'paragraph',
      text: 'Item | Value\na | 1',
    });
  });

  it('removes a block and keeps a blank paragraph when it is the last one', () => {
    const blocks = [heading, paragraph];
    expect(removeBlockAt(blocks, 0)).toEqual([paragraph]);
    expect(removeBlockAt([paragraph], 0)).toEqual([blankParagraph()]);
    expect(appendBlock([heading], blankParagraph())).toEqual([heading, blankParagraph()]);
  });
});
