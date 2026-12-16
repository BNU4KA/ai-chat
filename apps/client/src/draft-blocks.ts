import type { DocumentBlock } from '@ai-chat/contracts';

export type BlockKind = 'paragraph' | 'heading' | 'bullet' | 'numbered';

const HEADING_LIMIT = 300;
const PARAGRAPH_LIMIT = 4000;
const ITEM_LIMIT = 1000;
const CELL_LIMIT = 300;
const LIST_LIMIT = 100;
const ROW_LIMIT = 200;

export function blankParagraph(): DocumentBlock {
  return { type: 'paragraph', text: '' };
}

export function blankTable(): DocumentBlock {
  return { type: 'table', header: ['', ''], rows: [['', '']] };
}

function linesOf(block: DocumentBlock): string[] {
  if (block.type === 'heading' || block.type === 'paragraph') {
    return block.text.length ? block.text.split('\n') : [''];
  }
  if (block.type === 'list') return block.items.length ? block.items : [''];
  const lines = [block.header.join(' | '), ...block.rows.map((row) => row.join(' | '))].filter((line) =>
    line.replace(/\|/g, '').trim(),
  );
  return lines.length ? lines : [''];
}

function clipItems(lines: string[]): string[] {
  const items = lines.slice(0, LIST_LIMIT).map((line) => line.slice(0, ITEM_LIMIT));
  return items.length ? items : [''];
}

export function setBlockKind(block: DocumentBlock, kind: BlockKind): DocumentBlock {
  if (kind === 'heading') {
    if (block.type === 'heading') {
      const level = (block.level >= 3 ? 1 : block.level + 1) as 1 | 2 | 3;
      return { ...block, level };
    }
    return {
      type: 'heading',
      level: 1,
      text: linesOf(block).join(' ').replace(/\s+/g, ' ').trim().slice(0, HEADING_LIMIT),
    };
  }
  if (kind === 'paragraph') {
    if (block.type === 'paragraph') return block;
    return { type: 'paragraph', text: linesOf(block).join('\n').slice(0, PARAGRAPH_LIMIT) };
  }
  const ordered = kind === 'numbered';
  if (block.type === 'list' && block.ordered === ordered) return block;
  const items = clipItems(block.type === 'list' ? block.items : linesOf(block));
  return { type: 'list', ordered, items };
}

function oneLine(text: string, limit: number): string {
  return text.replace(/\s*\n\s*/g, ' ').slice(0, limit);
}

export function patchBlockText(block: DocumentBlock, text: string): DocumentBlock {
  if (block.type === 'heading') {
    const next = oneLine(text, HEADING_LIMIT);
    return next === block.text ? block : { ...block, text: next };
  }
  if (block.type === 'paragraph') {
    const next = text.slice(0, PARAGRAPH_LIMIT);
    return next === block.text ? block : { ...block, text: next };
  }
  return block;
}

export function patchListItem(block: DocumentBlock, index: number, text: string): DocumentBlock {
  if (block.type !== 'list' || index < 0 || index >= block.items.length) return block;
  const next = oneLine(text, ITEM_LIMIT);
  if (block.items[index] === next) return block;
  return { ...block, items: block.items.map((item, i) => (i === index ? next : item)) };
}

export function addListItem(block: DocumentBlock, index: number): DocumentBlock {
  if (block.type !== 'list' || block.items.length >= LIST_LIMIT) return block;
  const items = [...block.items];
  items.splice(Math.min(index + 1, items.length), 0, '');
  return { ...block, items };
}

export function removeListItem(block: DocumentBlock, index: number): DocumentBlock {
  if (block.type !== 'list' || index < 0 || index >= block.items.length) return block;
  if (block.items.length <= 1) return block.items[0] === '' ? block : { ...block, items: [''] };
  return { ...block, items: block.items.filter((_, i) => i !== index) };
}

function paddedRow(width: number, cells: string[]): string[] {
  return Array.from({ length: width }, (_, column) => cells[column] ?? '');
}

export function patchTableCell(
  block: DocumentBlock,
  row: number,
  column: number,
  text: string,
): DocumentBlock {
  if (block.type !== 'table' || column < 0 || column >= block.header.length) return block;
  const value = oneLine(text, CELL_LIMIT);
  if (row < 0) {
    if (block.header[column] === value) return block;
    return { ...block, header: block.header.map((cell, i) => (i === column ? value : cell)) };
  }
  if (row >= block.rows.length) return block;
  const current = paddedRow(block.header.length, block.rows[row] ?? []);
  if (current[column] === value) return block;
  const rows = block.rows.map((cells, i) => {
    if (i !== row) return cells;
    return paddedRow(block.header.length, cells).map((cell, iCell) => (iCell === column ? value : cell));
  });
  return { ...block, rows };
}

export function addTableRow(block: DocumentBlock): DocumentBlock {
  if (block.type !== 'table' || block.rows.length >= ROW_LIMIT) return block;
  return { ...block, rows: [...block.rows, block.header.map(() => '')] };
}

export function removeTableRow(block: DocumentBlock, index: number): DocumentBlock {
  if (block.type !== 'table' || block.rows.length <= 1 || index < 0 || index >= block.rows.length) {
    return block;
  }
  return { ...block, rows: block.rows.filter((_, i) => i !== index) };
}

export function tableRow(block: Extract<DocumentBlock, { type: 'table' }>, index: number): string[] {
  return paddedRow(block.header.length, block.rows[index] ?? []);
}

export function replaceBlock(blocks: DocumentBlock[], index: number, next: DocumentBlock): DocumentBlock[] {
  if (blocks[index] === next) return blocks;
  return blocks.map((block, i) => (i === index ? next : block));
}

export function appendBlock(blocks: DocumentBlock[], block: DocumentBlock): DocumentBlock[] {
  return [...blocks, block];
}

export function removeBlockAt(blocks: DocumentBlock[], index: number): DocumentBlock[] {
  if (blocks.length <= 1) {
    const only = blocks[0];
    if (only?.type === 'paragraph' && only.text === '') return blocks;
    return [blankParagraph()];
  }
  if (index < 0 || index >= blocks.length) return blocks;
  return blocks.filter((_, i) => i !== index);
}
