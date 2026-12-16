import { parseModelUiBlock } from './generative-ui.ts';
import { expect, it } from 'vitest';

const quiz = {
  type: 'quiz',
  title: 'Семья',
  question: 'Кто стоит сразу ниже босса?',
  choices: ['Консильери', 'Underboss', 'Солдат'],
  answer: 1,
  correct: 'Верно.',
  wrong: 'Нет.',
  score: 'Счёт',
  again: 'Ещё раз',
};

function scoreOf(label: string): unknown {
  const block = parseModelUiBlock(quiz);
  if (block?.type !== 'interactive') throw new Error('quiz');
  const button = block.props.nodes.find((node) => node.type === 'button' && node.label === label);
  if (button?.type !== 'button') throw new Error('button');
  const token = button.set.find((item) => item.key === 'score')?.value[0];
  return token?.type === 'literal' ? token.value : null;
}

it('turns a compact quiz into one scored question', () => {
  const block = parseModelUiBlock(quiz);
  expect(block?.type).toBe('interactive');
  if (block?.type !== 'interactive') return;
  expect(block.props.title).toBe('Семья');
  expect(block.props.summary).toBe(quiz.question);
  expect(block.props.nodes.filter((node) => node.type === 'button')).toHaveLength(3);
  expect(scoreOf('Underboss')).toBe(1);
  expect(scoreOf('Консильери')).toBe(0);
  expect(scoreOf('Солдат')).toBe(0);
  expect(parseModelUiBlock({ ...quiz, answer: 3 })).toBeNull();
  expect(parseModelUiBlock({ ...quiz, choices: ['A', 'A', 'B'] })).toBeNull();
  expect(parseModelUiBlock({ ...quiz, note: 'extra' })?.type).toBe('interactive');
});
