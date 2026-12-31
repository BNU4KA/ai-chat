import MarkdownIt from 'markdown-it';

const parser = new MarkdownIt({ html: false, linkify: false, breaks: true });
export type Token = ReturnType<typeof parser.parse>[number];

type Block = { start: number; end: number; tokens: Token[] };
type Frame = { text: string; blocks: Block[]; references: boolean };

// Use the parser's top-level boundaries. Blank lines alone are not a safe
// split inside a fence, a loose list, a block quote or an indented code block.
function parseFrom(text: string, offset: number) {
  const source = text.slice(offset);
  const env: Parameters<typeof parser.parse>[1] = {};
  const tokens = parser.parse(source, env);
  const lines = [offset];
  for (const newline of source.matchAll(/\r\n?|\n/g))
    lines.push(offset + newline.index + newline[0].length);
  const blocks: Block[] = [];
  let first = 0;
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]!;
    if (token.level !== 0 || !token.map || token.nesting < 0) continue;
    const start = lines[token.map[0]]!;
    const previous = blocks.at(-1);
    if (previous) {
      previous.end = start;
      previous.tokens = tokens.slice(first, i);
    }
    blocks.push({ start, end: text.length, tokens: [] });
    first = i;
  }
  const last = blocks.at(-1);
  if (last) last.tokens = tokens.slice(first);
  return { text, blocks, references: !!env.references };
}

export function markdownFrame(text: string, streaming: boolean, previous?: Frame): Frame {
  const append = previous && !previous.references && text.startsWith(previous.text);
  // Keep the last two blocks live so a partially typed delimiter can still
  // change the preceding paragraph. Always reparse the whole finished answer.
  const resume = append && streaming ? Math.max(0, previous.blocks.length - 2) : 0;
  const offset = resume ? previous!.blocks[resume]!.start : 0;
  const frame = parseFrom(text, offset);
  // A definition at the end can resolve a link anywhere above it.
  if (frame.references) return offset ? parseFrom(text, 0) : frame;
  if (!append) return frame;
  for (let i = 0; i < frame.blocks.length; i++) {
    const old = previous.blocks[resume + i];
    const next = frame.blocks[i]!;
    if (
      old?.start === next.start &&
      old.end === next.end &&
      old.tokens[0]?.type === next.tokens[0]?.type
    )
      frame.blocks[i] = old;
  }
  if (resume) frame.blocks = previous.blocks.slice(0, resume).concat(frame.blocks);
  return frame;
}
