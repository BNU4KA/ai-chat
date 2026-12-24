export const pullDistance = 76;
export const effortStep = 44;

export function pullProgress(dx: number, dy: number) {
  if (Math.abs(dx) > 48) return 0;
  return Math.max(0, Math.min(1, -dy / pullDistance));
}

export function effortAt(x: number, width: number, count: number) {
  const ratio = Math.max(0, Math.min(1, x / Math.max(1, width)));
  return Math.round(ratio * (count - 1));
}

export function heldEffort(dx: number, dy: number, count: number) {
  if (Math.abs(dx) > 80 || dy > 28) return null;
  return Math.min(count - 1, Math.max(0, Math.round(-dy / effortStep)));
}
