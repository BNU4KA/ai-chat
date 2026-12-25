import { expect, it } from 'vitest';
import { imageCaption } from './image-caption';

it('removes generated photo metadata without removing the caption', () => {
  expect(imageCaption('Файл: generated-123123123123.png')).toBe('');
  expect(imageCaption('A pier.\n\n**File:** `generated-123-edited.jpg`')).toBe('A pier.');
  expect(imageCaption('Файл: generated-123.we', true)).toBe('');
});

it('keeps ordinary filenames and references in sentences', () => {
  for (const text of [
    'File: budget.pdf',
    'Файл: beach.png',
    'Use generated-123.png as a reference.',
  ])
    expect(imageCaption(text)).toBe(text);
});
