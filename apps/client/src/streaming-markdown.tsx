import { useLayoutEffect, useRef, useState } from 'react';
import { Markdown } from './markdown';
import { useMotionPaused } from './motion';
import { revealFrame } from './smooth-text';

interface StreamingMarkdownProps {
  text: string;
  streaming: boolean;
  revealImmediately?: boolean;
  onCitation?: (id: string) => void;
}

export function StreamingMarkdown({
  text,
  streaming,
  revealImmediately = false,
  onCitation,
}: StreamingMarkdownProps) {
  const motionPaused = useMotionPaused();
  const reduced = motionPaused || revealImmediately;
  const [shown, setShown] = useState(streaming && !reduced ? 0 : text.length);

  const target = useRef({ text, streaming });
  const queued = !reduced && shown < text.length;
  useLayoutEffect(() => {
    target.current = { text, streaming };
    if (reduced || shown > text.length) setShown(text.length);
  }, [text, streaming, reduced, shown]);

  // Incoming chunks update the goal without restarting a pending frame.
  useLayoutEffect(() => {
    if (!queued) return;
    let last = performance.now();
    let frame = requestAnimationFrame(tick);
    function tick(now: number) {
      const elapsed = now - last;
      if (elapsed >= 14) {
        const next = target.current;
        setShown((cur) => revealFrame(cur, next.text, elapsed, next.streaming));
        last = now;
      }
      frame = requestAnimationFrame(tick);
    }
    return () => cancelAnimationFrame(frame);
  }, [queued]);

  const active = !reduced && (streaming || shown < text.length);
  return (
    <Markdown text={active ? text.slice(0, shown) : text} streaming={active} onCitation={onCitation} />
  );
}
