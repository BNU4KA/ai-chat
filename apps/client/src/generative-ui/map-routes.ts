// Older maps only stored pins. Recover a single explicit arrow chain in adjacent prose.
// A list of places alone does not imply a trip.
export function previousRoute(markers: { label: string }[], text: string): number[][] {
  if (markers.length < 2 || !text.includes('→')) return [];
  const chains = text.split('\n').filter((line) => line.includes('→'));
  if (chains.length !== 1) return [];
  const labels = markers.map(({ label }) => label.toLowerCase());
  if (new Set(labels).size !== labels.length) return [];
  const stops = chains[0]!.toLowerCase().split('→');
  const route: number[] = [];
  for (const stop of stops) {
    const matches = labels.flatMap((label, index) => {
      const start = stop.indexOf(label);
      if (
        start < 0 ||
        /[\p{L}\p{N}]/u.test((stop[start - 1] ?? '') + (stop[start + label.length] ?? ''))
      )
        return [];
      return [index + 1];
    });
    if (matches.length > 1) return [];
    if (matches.length) route.push(matches[0]!);
  }
  return route.length === labels.length && new Set(route).size === labels.length ? [route] : [];
}
