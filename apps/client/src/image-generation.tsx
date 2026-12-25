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

// A moving band lights three slightly offset halftone screens. The canvas
// only paints the cover. The attachment and its signed URL stay in React Native.
function paint(ctx: CanvasRenderingContext2D, time: number, reveal: number, dark: boolean) {
  const phase = (time * Math.PI) / 2.8;
  const dx = Math.cos(phase);
  const dy = Math.sin(phase);
  const offset = 0.46 * Math.sin(2 * phase);
  const base = dark ? '#181818' : '#f0f0f2';
  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);
  const band = ctx.createLinearGradient(
    size * (0.5 - dx),
    size * (0.5 - dy),
    size * (0.5 + dx),
    size * (0.5 + dy),
  );
  const glow = dark ? '177,187,209' : '104,111,147';
  band.addColorStop(0.31 + offset / 2, `rgba(${glow},0)`);
  band.addColorStop(0.5 + offset / 2, `rgba(${glow},0.35)`);
  band.addColorStop(0.69 + offset / 2, `rgba(${glow},0)`);
  const fade = clamp(1 - reveal * 6);
  ctx.globalAlpha = fade;
  ctx.fillStyle = band;
  ctx.fillRect(0, 0, size, size);

  const edge = (y: number) =>
    1.24 -
    1.5 * reveal +
    0.09 * Math.sin(13 * y + 5 * reveal) +
    0.045 * Math.cos(21 * y - 7 * reveal) +
    0.025 * Math.sin(34 * y);
  ctx.globalCompositeOperation = dark ? 'lighter' : 'multiply';
  const inks = dark ? ['#a22234', '#1d993b', '#273ca7'] : ['#ef8a91', '#86daae', '#8e9df7'];
  for (let channel = 0; channel < 3; channel++) {
    ctx.fillStyle = inks[channel]!;
    for (let row = -4; row < 70; row++) {
      const v = row / 66;
      const boundary = edge(v);
      const shift = 0.021 * Math.sin(8 * v + phase) + (channel - 1) * 0.004;
      for (let col = -4; col < 70; col++) {
        const u = col / 66;
        const x = u + shift + 0.014 * Math.cos(9 * u - 5 * v + phase);
        const y =
          v +
          0.026 * Math.sin(9 * u + phase + channel * 0.12) +
          0.013 * Math.sin(11 * v - 4 * u - phase);
        const distance =
          (x - 0.5) * dx + (y - 0.5) * dy - offset + 0.045 * Math.sin(7 * y + 6 * x + phase);
        const intensity = Math.max(
          fade * (1 - Math.abs(distance) * 2.65),
          (1 - fade) * (1 - Math.abs(x - boundary) * 6),
        );
        if (intensity <= 0) continue;
        ctx.globalAlpha = 0.68 * intensity * intensity;
        ctx.beginPath();
        ctx.arc(x * size, y * size, 2.25, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  if (!reveal) return;

  // Clear a feathered, irregular front from right to left over the decoded photo.
  for (let y = 0; y < size; y += 2) {
    const x = edge(y / size) * size;
    const mask = ctx.createLinearGradient(x - 36, 0, x + 46, 0);
    mask.addColorStop(0, 'transparent');
    mask.addColorStop(1, 'white');
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = mask;
    ctx.fillRect(0, y, size, 2);
    const rim = ctx.createLinearGradient(x - 24, 0, x + 54, 0);
    rim.addColorStop(0, 'rgba(255,255,255,0)');
    rim.addColorStop(0.45, 'rgba(255,255,255,.55)');
    rim.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = rim;
    ctx.fillRect(0, y, size, 2);
  }
}

export default function ImageGeneration({ dark, paused, ready, onRevealed }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const start = useRef(0);
  const finish = useRef(onRevealed);
  finish.current = onRevealed;
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d');
    if (!ctx || (ready && paused)) {
      if (ready) void finish.current();
      return;
    }
    const now = performance.now();
    if (!start.current) start.current = now;
    let frame = 0;
    let previous = -Infinity;
    function tick(t: number) {
      const progress = ready ? clamp((t - now) / 820) : 0;
      if (progress === 1) {
        void finish.current();
        return;
      }
      if (t - previous >= (ready ? 15 : 31)) {
        paint(ctx!, (t - start.current) / 1000, progress, dark);
        previous = t;
      }
      if (!paused) frame = requestAnimationFrame(tick);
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
