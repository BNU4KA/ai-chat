export const pullDistance = 76;
export const effortStep = 44;

// Keep moving past the release threshold and reserve the last few points for settling.
export function pullReveal(dy: number) {
  const travel = Math.max(0, dy) / pullDistance;
  if (travel <= 1) return 0.6 * travel;
  // Match the initial slope, then ease towards full height without a hard stop.
  return 1 - 0.4 / (1 + 1.5 * (travel - 1));
}

export function effortAt(x: number, width: number, count: number) {
  const ratio = Math.max(0, Math.min(1, x / Math.max(1, width)));
  return Math.round(ratio * (count - 1));
}

export function heldEffort(dx: number, dy: number, count: number) {
  if (Math.abs(dx) > 80 || dy > 28) return null;
  return Math.min(count - 1, Math.max(0, Math.round(-dy / effortStep)));
}
