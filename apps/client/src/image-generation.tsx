'use dom';

import type { DOMProps } from 'expo/dom';
import { useEffect, useRef } from 'react';

interface Props {
  dom?: DOMProps;
  dark: boolean;
  paused: boolean;
  ready: boolean;
  onRevealed: () => Promise<void>;
}

const size = 560;
const clamp = (x: number) => Math.min(1, Math.max(0, x));

// Rasterize the warped RGB screens once. Leave room around the edges for drift.
function halftone(dark: boolean) {
  const tile = document.createElement('canvas');
  tile.width = tile.height = size + 160;
  const ctx = tile.getContext('2d')!;
  ctx.fillStyle = dark ? '#4a4e59' : '#cdd2df';
  ctx.fillRect(0, 0, tile.width, tile.height);
  ctx.globalCompositeOperation = dark ? 'lighter' : 'multiply';
  ctx.globalAlpha = 0.62;
  const inks = dark ? ['#a22234', '#1d993b', '#273ca7'] : ['#ef8a91', '#86daae', '#8e9df7'];
  inks.forEach((ink, channel) => {
    ctx.fillStyle = ink;
    ctx.beginPath();
    for (let row = -4; row < 90; row++) {
      const v = row / 66;
      const shift = 0.021 * Math.sin(8 * v) + (channel - 1) * 0.004;
      for (let col = -4; col < 90; col++) {
        const u = col / 66;
        const x = size * (u + shift + 0.014 * Math.cos(9 * u - 5 * v));
        const y =
          size * (v + 0.026 * Math.sin(9 * u + channel * 0.12) + 0.013 * Math.sin(11 * v - 4 * u));
        ctx.moveTo(x + 2.25, y);
        ctx.arc(x, y, 2.25, 0, Math.PI * 2);
      }
    }
    ctx.fill();
  });
  return tile;
}

// The opaque right side erases the cover. The second layer lights its leading edge.
function wave(rim: boolean) {
  const strip = document.createElement('canvas');
  strip.width = size + 320;
  strip.height = size;
  const ctx = strip.getContext('2d')!;
  for (let y = 0; y < size; y++) {
    const v = y / size;
    const x = 160 + 54 * Math.sin(13 * v) + 32 * Math.cos(21 * v) + 16 * Math.sin(34 * v);
    const gradient = ctx.createLinearGradient(x - 42, 0, x + 48, 0);
    gradient.addColorStop(0, 'rgba(255,255,255,0)');
    if (rim) gradient.addColorStop(0.55, 'rgba(255,255,255,.55)');
    gradient.addColorStop(1, rim ? 'rgba(255,255,255,0)' : 'white');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, y, strip.width, 1);
  }
  return strip;
}

function createPainter(ctx: CanvasRenderingContext2D, dark: boolean) {
  const texture = halftone(dark);
  const mask = wave(false);
  const light = wave(true);
  const base = dark ? '#181818' : '#f0f0f2';
  const shade = ctx.createLinearGradient(-230, 0, 230, 0);
  shade.addColorStop(0, base);
  shade.addColorStop(0.5, base + '00');
  shade.addColorStop(1, base);

  return (time: number, progress: number) => {
    const phase = (time * Math.PI) / 3.4;
    ctx.save();
    ctx.translate(size / 2, size / 2);
    ctx.rotate(0.09 * Math.sin(phase));
    ctx.drawImage(
      texture,
      -texture.width / 2 + 25 * Math.sin(phase),
      -texture.height / 2 + 22 * Math.cos(phase),
    );
    ctx.restore();

    ctx.save();
    ctx.translate(size / 2, size / 2);
    ctx.rotate(phase - 0.72);
    ctx.translate(240 * Math.sin(phase * 2), 0);
    ctx.fillStyle = shade;
    ctx.fillRect(-720, -720, 1440, 1440);
    ctx.restore();
    if (progress === 0) return;
    const left = size - mask.width * progress;
    ctx.globalCompositeOperation = 'destination-out';
    ctx.drawImage(mask, left, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(light, left, 0);
  };
}

export default function ImageGeneration({ dark, paused, ready, onRevealed }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const paint = useRef<ReturnType<typeof createPainter> | null>(null);
  const start = useRef(0);
  const finish = useRef(onRevealed);
  finish.current = onRevealed;
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d');
    paint.current = ctx ? createPainter(ctx, dark) : null;
  }, [dark]);
  useEffect(() => {
    const draw = paint.current;
    if (!draw || (ready && paused)) {
      if (ready) void finish.current();
      return;
    }
    const now = performance.now();
    if (!start.current) start.current = now;
    let frame = 0;
    function tick(t: number) {
      const progress = ready ? clamp((t - now) / 820) : 0;
      draw!((t - start.current) / 1000, progress * progress * (3 - 2 * progress));
      if (progress === 1) void finish.current();
      else if (!paused) frame = requestAnimationFrame(tick);
    }
    tick(now);
    return () => cancelAnimationFrame(frame);
  }, [dark, paused, ready]);
  return (
    <canvas
      ref={canvas}
      width={size}
      height={size}
      style={{ position: 'absolute', inset: 0, display: 'block', width: '100%', height: '100%' }}
    />
  );
}
