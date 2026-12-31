// Work in elapsed time so a 120 Hz screen and a busy JS thread keep the same pace.
export function revealFrame(current: number, text: string, elapsed: number, streaming: boolean) {
  const gap = text.length - current;
  if (gap <= 0) return text.length;
  const fraction = 1 - Math.exp(-elapsed / (streaming ? 110 : 48));
  const step = Math.max(1, Math.round(elapsed / (streaming ? 15 : 5)), Math.ceil(gap * fraction));
  let end = Math.min(text.length, current + step);
  // A cut between UTF-16 surrogate halves would flash a replacement glyph.
  if (end < text.length && /[\uDC00-\uDFFF]/.test(text.charAt(end))) end++;
  return end;
}

export function splitStreamTail(value: string): [string, string] {
  // Only the last twelve code points can be animated. Bound the regex even
  // for a long URL or a paragraph without whitespace.
  const tail = value.slice(-26).match(/(\S+\s*)$/u)?.[1] ?? '';
  const points = Array.from(tail);
  const suffix = points.length > 12 ? points.slice(-12).join('') : tail;
  return [value.slice(0, value.length - suffix.length), suffix];
}
// Keep short answers fluid. For large bursts, let several frames coalesce
// before reconciling another group of Markdown nodes.
export function revealInterval(length: number) {
  return length < 1200 ? 14 : length < 4000 ? 28 : length < 10000 ? 45 : 64;
}
