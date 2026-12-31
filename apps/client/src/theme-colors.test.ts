import { expect, it } from 'vitest';
import { dark, light } from './theme-colors';

function rgb(hex: string) {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
}

function luminance(channels: number[]) {
  const [r, g, b] = channels.map((component) => {
    const v = component / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrast(text: string, background: string, tint?: string) {
  let base = rgb(background);
  if (tint) {
    const rgba = tint.slice(5, -1).split(',').map(Number);
    const alpha = rgba[3]!;
    base = base.map((value, i) => Math.round(rgba[i]! * alpha + value * (1 - alpha)));
  }
  const a = luminance(rgb(text)) + 0.05;
  const b = luminance(base) + 0.05;
  return Math.max(a, b) / Math.min(a, b);
}

for (const [mode, colors] of Object.entries({ light, dark })) {
  it('M11 keeps small status text legible in ' + mode + ' mode', () => {
    for (const base of [colors.composer, colors.raised, colors.surface, colors.control]) {
      expect(contrast(colors.infoText, base, colors.infoSoft)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(colors.successText, base, colors.successSoft)).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(colors.badgeText, colors.badge)).toBeGreaterThanOrEqual(4.5);
  });
}
