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
  const tail = value.match(/(\S+\s*)$/u)?.[1] ?? '';
  const points = Array.from(tail);
  const suffix = points.length > 12 ? points.slice(-12).join('') : tail;
  return [value.slice(0, value.length - suffix.length), suffix];
}
