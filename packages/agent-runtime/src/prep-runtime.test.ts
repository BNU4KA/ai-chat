import { emptyPrep, prepContextMessage } from '@ai-chat/contracts';
import { expect, it } from 'vitest';
import { prepSystemText } from './execute.ts';

it('keeps the plan out of the behavior prompt and marks a missing snapshot as a new plan', () => {
  const prompt = prepSystemText();
  expect(prompt).toContain('Do not restore a removed topic');
  expect(prompt).toContain('Do not perform the step');
  expect(prompt).toContain('"type":"quiz"');
  expect(prompt).not.toMatch(/arrays|dynamic programming|массивы/i);
  expect(prepContextMessage(null)).toMatch(/not progress/i);
  expect(prepContextMessage(emptyPrep())).toContain('"topics":[]');
});
