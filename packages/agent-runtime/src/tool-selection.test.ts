import { expect, it } from 'vitest';
import { selectTools } from './tool-selection.ts';

const ports = { draftDocument: async () => ({ ok: false }) };

it.each([
  ['Сделай PDF на основе последних писем', 'gmail', 'search_mail'],
  ['Создай PDF из данных календаря за неделю', 'calendar', 'list_calendar_events'],
  ['Create a PDF using the latest web results', 'web', 'search_web'],
  ['Write a PDF parser in Python', 'files', 'read_file'],
])('preserves authorized tools for %s', (content, group, tool) => {
  const bundle = {
    run: { user_message_id: 'user' },
    messages: [{ id: 'user', content }],
    tools: [], attempts: [], contextNote: '', contextThroughSeq: '0',
  };
  const selection = selectTools(bundle, [group], ports, {});
  expect(selection.requireDraft).toBe(false);
  expect(selection.tools.map(t => t.name)).toContain(tool);
  expect(selectTools(bundle, [], ports, {}).tools.map(t => t.name)).not.toContain(tool);
});
