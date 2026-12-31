import { expect, it } from 'vitest';
import MarkdownIt from 'markdown-it';
import { markdownFrame, type Token } from './markdown-blocks';

const parser = new MarkdownIt({ html: false, linkify: false, breaks: true });

// Source line numbers in an incrementally parsed tail are local to the tail.
function comparable(tokens: Token[]) {
  return JSON.stringify(tokens, (key, value) => (key === 'map' ? undefined : value));
}

it.each([
  'Title\n---\n\n- a\n  - **child**\n\n- b\n\n  second paragraph\n\nDone',
  'First\n\nSecond\n\n> a\n>\n> 3. nested\n> 4. more\n\n---\n\n## End',
  'a\n\nb\n\n```ts\nlet a = 1\n\n- stays code\n```\n\n    indented\n\n    still code\n\nEnd',
  'x\n\ny\n\nColumn | Value\n:-- | --:\n**a** | 4\ntext | [url](https://example.test)\n\nΩ',
  '[follow][ref]\n\nsecond\n\nthird\n\nfourth\n\n[ref]: https://example.test\n\nEnd',
  '🚀\r\n\r\n**Emphasis**\r\n\r\n2. number\r\n3. number\r\n\r\nA [S1] [S2]',
])('keeps incremental Markdown equivalent to a full parse: %s', (answer) => {
  let frame = markdownFrame('', true);
  for (const point of answer) {
    const text = frame.text + point;
    frame = markdownFrame(text, true, frame);
    expect(comparable(frame.blocks.flatMap((block) => block.tokens)), text).toBe(
      comparable(parser.parse(text, {})),
    );
  }
  const final = markdownFrame(answer, false, frame);
  expect(comparable(final.blocks.flatMap((block) => block.tokens))).toBe(
    comparable(parser.parse(answer, {})),
  );
});

it('preserves completed list and paragraph identities while revealing 15k characters', () => {
  const group =
    '**Phase** and next steps for review.\n\n- Update order details for the **client**.\n- Discuss weekly review with team.\n- Create a **report** on Monday.\n\n';
  const text = group.repeat(100) + 'FINISHED';
  let frame = markdownFrame(text.slice(0, 750), true);
  const initial = frame.blocks.slice(0, -2);
  for (let length = 1500; length < text.length; length += 750) {
    const next = markdownFrame(text.slice(0, length), true, frame);
    expect(frame.blocks.slice(0, -2).every((block, i) => next.blocks[i] === block)).toBe(true);
    frame = next;
  }
  const final = markdownFrame(text, false, frame);
  expect(final.blocks).toHaveLength(201);
  expect(initial.every((block, i) => final.blocks[i] === block)).toBe(true);
  expect(comparable(final.blocks.flatMap((block) => block.tokens))).toBe(
    comparable(parser.parse(text, {})),
  );
});

it('discards the previous prefix when the final answer replaces streamed content', () => {
  const prior = markdownFrame('Old\n\nOld\n\nOld\n\nOld', true);
  const final = markdownFrame('New\n\nNew\n\nNew', false, prior);
  expect(comparable(final.blocks.flatMap((block) => block.tokens))).toBe(
    comparable(parser.parse(final.text, {})),
  );
});
