import { expect, it } from 'vitest';
import { choseDocumentFormat, requestsDocumentDraft } from './document-request.ts';

it('requires a draft only for creation or a contextual format choice', () => {
  expect(requestsDocumentDraft('Word, краткий обзор', 'создай файл', 'Word или PDF?')).toBe(true);
  expect(requestsDocumentDraft('Сделай конспект в PDF')).toBe(true);
  expect(requestsDocumentDraft('Create a Word document')).toBe(true);
  expect(requestsDocumentDraft('Word, краткий обзор')).toBe(false);
  expect(requestsDocumentDraft('Напиши код для PDF')).toBe(false);
  expect(requestsDocumentDraft('Как создать файл Word?')).toBe(false);
  expect(requestsDocumentDraft('Сделай обзор про Word')).toBe(false);
  expect(requestsDocumentDraft('Create a word puzzle')).toBe(false);
  expect(choseDocumentFormat('создай файл', [{ selected: 'Word (.docx)' }])).toBe(true);
  expect(choseDocumentFormat('создай файл', [])).toBe(false);
});

it.each([
  'Write a PDF parser in Python',
  'Создай PDF из данных календаря за неделю',
  'Сделай PDF на основе последних писем',
  'Create a PDF using the latest web results',
  'Подготовь отчёт в Word и отдельно перечисли основные выводы в чате',
  'Create a Word document and show the summary',
])('leaves tool selection open for %s', (prompt) => {
  expect(requestsDocumentDraft(prompt)).toBe(false);
  expect(requestsDocumentDraft('PDF', prompt, 'Word or PDF?')).toBe(false);
  expect(choseDocumentFormat(prompt, [{ selected: 'PDF' }])).toBe(false);
});
