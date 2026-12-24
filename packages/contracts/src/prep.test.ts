import { expect, it } from 'vitest';
import {
  emptyPrep,
  focusPrepTopic,
  hideModelSuffix,
  mergePrep,
  movePrepTopic,
  peelAnswerSuffix,
  removePrepTopic,
  resolveAnswerPrep,
  type PrepSnapshot,
  type PrepTopic,
} from './prep.ts';

function topic(id: string, title: string, status: PrepTopic['status'] = 'not_started', mastery = 0): PrepTopic {
  return { id, title, status, mastery };
}

function plan(topics: PrepTopic[], extra: Partial<PrepSnapshot> = {}): PrepSnapshot {
  return { ...emptyPrep(), goal: 'Algorithms', topics, ...extra };
}

const proposal = {
  goal: 'Algorithms',
  summary: 'One\nTwo\nThree\nFour\nFive\nSix',
  steps: [
    { title: 'Solve one', why: 'Practice the pattern', kind: 'mini_task' as const },
    { title: 'Quiz', why: 'Check recall', kind: 'quiz' as const },
  ],
  criteria: ['complexity', 'clarity'],
};

it('keeps a deleted topic out until the user names it', () => {
  const base = removePrepTopic(plan([topic('a', 'Arrays'), topic('s', 'Strings')]), 's');
  const kept = mergePrep(
    base,
    { ...proposal, topics: [topic('a', 'Arrays', 'in_progress', 20), topic('s', 'Strings'), topic('t', 'Trees')] },
    'How do arrays work?',
  );
  expect(kept?.topics.map((item) => item.title)).toEqual(['Arrays']);
  expect(kept?.removed).toContain('strings');
  expect(
    mergePrep(base, { ...proposal, topics: [topic('a', 'Arrays'), topic('r', 'Ray')] }, 'How do arrays work?')
      ?.topics.map((item) => item.title),
  ).toEqual(['Arrays']);
  const restored = mergePrep(
    base,
    { ...proposal, topics: [topic('a', 'Arrays'), topic('', 'Strings'), topic('t', 'Trees')] },
    'Let us add strings',
  );
  expect(restored?.topics.map((item) => item.title)).toEqual(['Arrays', 'Strings']);
  expect(restored?.removed).not.toContain('strings');
});

it('applies the panel order and then inserts named topics', () => {
  const base = movePrepTopic(plan([topic('a', 'Arrays'), topic('g', 'Graphs')]), 0, 1);
  expect(base.topics.map((item) => item.id)).toEqual(['g', 'a']);
  const merged = mergePrep(
    base,
    {
      ...proposal,
      topics: [topic('a', 'Arrays', 'in_progress', 4), topic('s', 'Strings'), topic('t', 'Trees'), topic('g', 'Graphs', 'not_started', 9)],
    },
    'Add trees and strings',
  );
  expect(merged?.topics.map((item) => item.title)).toEqual(['Graphs', 'Arrays', 'Strings', 'Trees']);
  expect(merged?.topics.find((item) => item.id === 'a')?.mastery).toBe(4);
  expect(merged?.topics.find((item) => item.id === 'g')?.mastery).toBe(9);
});

it('starts a fresh plan from the proposal and clamps the summary', () => {
  const merged = mergePrep(
    emptyPrep(),
    { ...proposal, topics: [topic('a', 'Arrays'), topic('s', 'Strings')] },
    'Give me practice tasks for an interview',
  );
  expect(merged?.topics.map((item) => item.status)).toEqual(['in_progress', 'not_started']);
  expect(merged?.summary.split('\n')).toHaveLength(5);
  expect(merged?.steps).toHaveLength(2);
});

it('drops steps when the switch is off and keeps the snapshot when the block is missing', () => {
  const base = plan([topic('a', 'Arrays', 'in_progress')], { stepsEnabled: false, summary: 'Keep' });
  const merged = mergePrep(base, { ...proposal, topics: [topic('a', 'Arrays', 'mastered', 80)] }, 'Next');
  expect(merged?.steps).toEqual([]);
  expect(merged?.summary.split('\n')).toHaveLength(5);
  expect(merged?.topics[0]?.status).toBe('mastered');
  expect(resolveAnswerPrep('Just the answer.', base, 'Next')?.prep).toEqual(base);
});

it('forgets a practice attempt when the answer is merged', () => {
  const base = plan([topic('a', 'Arrays', 'in_progress')], {
    practice: { title: 'Name the roles', kind: 'mini_task' },
  });
  const merged = mergePrep(base, { ...proposal, topics: [topic('a', 'Arrays', 'in_progress', 10)] }, 'Commission then boss');
  expect(merged?.practice).toBeNull();
});

it('focuses one topic and leaves mastered topics in place', () => {
  const base = plan([
    topic('a', 'Arrays', 'in_progress', 10),
    topic('b', 'Strings', 'mastered', 80),
    topic('c', 'Trees'),
  ]);
  const focused = focusPrepTopic(base, 'c');
  expect(focused.topics.map((item) => item.status)).toEqual(['not_started', 'mastered', 'in_progress']);
  expect(focusPrepTopic(focused, 'c')).toBe(focused);
  expect(focusPrepTopic(base, 'missing')).toBe(base);
});

it('strips prep and suggestions in either order', () => {
  const block = '<prep>{"goal":"Graphs","topics":[{"id":"g","title":"Graphs","status":"in_progress","mastery":1}],"summary":"Done","steps":[]}</prep>';
  const first = peelAnswerSuffix(`Answer\n${block}\n<suggestions>["Next"]</suggestions>`);
  expect(first.content).toBe('Answer');
  expect(first.suggestions).toEqual(['Next']);
  expect(first.proposal?.goal).toBe('Graphs');
  const second = peelAnswerSuffix(`Answer\n<suggestions>["Next"]</suggestions>\n${block}`);
  expect(second.content).toBe('Answer');
  expect(second.suggestions).toEqual(['Next']);
  expect(hideModelSuffix('Answer\n<prep>{"goal"')).toBe('Answer');
});

it('allows practice cards only for a direct request on the current turn', () => {
  const suffix = '<prep>' + JSON.stringify({ ...proposal, topics: [] }) + '</prep>';
  for (const prompt of [
    'Дай мне 3 задачи',
    'Дай задачку',
    'Составь упражнения',
    'Quiz me',
    'Give me some practice tasks',
  ]) {
    expect(resolveAnswerPrep(suffix, null, prompt).prep?.steps).toHaveLength(2);
  }
  const base = plan([], { steps: proposal.steps });
  for (const prompt of [
    'От чего формируется название семьи?',
    'Что такое задача?',
    'Дай ответ на задачу',
    'Show my existing tasks',
    'Give me solutions to these problems',
    'Не давай задания',
    'Explain “give me tasks”',
    'No exercises please',
  ]) {
    expect(resolveAnswerPrep(suffix, base, prompt).prep?.steps).toEqual([]);
    expect(resolveAnswerPrep('Answer', base, prompt).prep?.steps).toEqual([]);
  }
});
