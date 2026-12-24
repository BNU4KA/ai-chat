import { emptyPrep, prepContextMessage } from '@ai-chat/contracts';
import { expect, it } from 'vitest';
import { prepSystemText } from './execute.ts';

it('only adds the short reply limits and detail override when enabled', () => {
  const normal = prepSystemText(false);
  expect(prepSystemText()).toBe(prepSystemText(true));
  for (const rule of ['1–10 words', '1–3 short sentences', 'at most 60 words', 'ignore these length limits']) {
    expect(prepSystemText()).toContain(rule);
    expect(normal).not.toContain(rule);
  }
  expect(prepSystemText()).toContain(normal);
});

it('keeps the plan out of the behavior prompt and marks a missing snapshot as a new plan', () => {
  const prompt = prepSystemText();
  expect(prompt).toContain('Do not restore a removed topic');
  expect(prompt).toContain('Do not perform the step');
  expect(prompt).toContain('"type":"quiz"');
  expect(prompt).not.toMatch(/arrays|dynamic programming|массивы/i);
  expect(prepContextMessage(null)).toMatch(/not progress/i);
  expect(prepContextMessage(emptyPrep())).toContain('"topics":[]');
});
