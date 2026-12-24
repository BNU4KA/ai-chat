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

it('distinguishes requested illustrations from sourced geographic maps in both reply modes', () => {
  for (const short of [true, false]) {
    const prompt = prepSystemText(short);
    expect(prompt).toContain('use generate_image when available');
    expect(prompt).toContain('use search_web when available to find a relevant map');
    expect(prompt).toContain('Source IDs are scoped to this run');
  }
});

it('matches search instructions to actual tool availability in both reply modes', () => {
  for (const short of [true, false]) {
    const offline = prepSystemText(short, false);
    const online = prepSystemText(short, true);
    expect(offline).toContain('Web search is unavailable this turn');
    expect(offline).toContain('Answer stable questions');
    expect(offline).not.toContain('call search_web now');
    expect(online).toContain('call search_web now');
    expect(online).not.toContain('Web search is unavailable this turn');
    for (const prompt of [offline, online]) expect(prompt).toContain('Never end with a promise');
  }
});
