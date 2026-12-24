import type { UiDiagram } from '@ai-chat/contracts';

type GraphDiagram = Exclude<UiDiagram, { kind: 'vector' }>;

interface Point {
  x: number;
  y: number;
}

export const DIAGRAM_NODE_WIDTH = 156;
export const DIAGRAM_NODE_HEIGHT = 64;

export function diagramLayout(spec: GraphDiagram) {
  const points = new Map<string, Point>();
  const horizontal = 184;
  if (spec.kind === 'sequence') {
    spec.nodes.forEach(({ id }, index) =>
      points.set(id, { x: horizontal / 2 + index * horizontal, y: 44 }),
    );
    return {
      points,
      width: spec.nodes.length * horizontal + 24,
      height: 111 + spec.edges.length * 38,
    };
  }
  if (spec.kind === 'network') {
    const radius = Math.max(110, spec.nodes.length * 28);
    const width = radius * 2 + horizontal + 40;
    const height = radius * 2 + 96;
    spec.nodes.forEach(({ id }, index) => {
      const angle = (index / spec.nodes.length - 0.25) * Math.PI * 2;
      points.set(id, {
        x: width / 2 + radius * Math.cos(angle),
        y: height / 2 + radius * Math.sin(angle),
      });
    });
    return { points, width: width + 24, height };
  }

  const seen = new Set<string>();
  const levels: string[][] = [];
  function visit(roots: string[]) {
    let frontier = roots.filter((root) => !seen.has(root));
    while (frontier.length) {
      levels.push(frontier);
      frontier.forEach((id) => seen.add(id));
      const following = new Set<string>();
      for (const edge of spec.edges)
        if (frontier.includes(edge.from) && !seen.has(edge.to)) following.add(edge.to);
      frontier = [...following];
    }
  }
  const incoming = new Set(spec.edges.map(({ to }) => to));
  visit(spec.nodes.filter(({ id }) => !incoming.has(id)).map(({ id }) => id));
  for (const { id } of spec.nodes) visit([id]);
  const width = Math.max(...levels.map((level) => horizontal * level.length)) + 40;
  levels.forEach((level, row) => {
    level.forEach((id, column) =>
      points.set(id, {
        x: (width - (level.length - 1) * horizontal) / 2 + column * horizontal,
        y: 44 + row * 106,
      }),
    );
  });
  return { points, width, height: (levels.length - 1) * 106 + 88 };
}

export function diagramArrow(start: Point, end: Point, control?: Point) {
  const tangent = control ?? start;
  const angle = Math.atan2(end.y - tangent.y, end.x - tangent.x);
  const wing = (direction: number) => ({
    x: end.x - 7 * Math.cos(angle + direction),
    y: end.y - 7 * Math.sin(angle + direction),
  });
  const a = wing(0.55);
  const b = wing(-0.55);
  const line = control ? `Q ${control.x} ${control.y}` : 'L';
  return `M ${start.x} ${start.y} ${line} ${end.x} ${end.y} M ${a.x} ${a.y} L ${end.x} ${end.y} L ${b.x} ${b.y}`;
}

export function diagramEdgeMidpoint(start: Point, end: Point, offset: number): Point {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const length = Math.hypot(dx, dy) || 1;
  return {
    x: (start.x + end.x) / 2 - (dy / length) * offset,
    y: (start.y + end.y) / 2 + (dx / length) * offset,
  };
}

export function diagramEdge(start: Point, end: Point, offset = 0) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const inset = Math.min(
    DIAGRAM_NODE_WIDTH / 2 / Math.abs(dx),
    DIAGRAM_NODE_HEIGHT / 2 / Math.abs(dy),
    0.48,
  );
  return diagramArrow(
    { x: start.x + dx * inset, y: start.y + dy * inset },
    { x: end.x - dx * inset, y: end.y - dy * inset },
    offset ? diagramEdgeMidpoint(start, end, 2 * offset) : undefined,
  );
}

export function diagramLanes(edges: GraphDiagram['edges']) {
  const groups = new Map<string, number[]>();
  edges.forEach(({ from, to }, index) => {
    const key = [from, to].sort().join(':');
    const group = groups.get(key);
    if (group) group.push(index);
    else groups.set(key, [index]);
  });
  const lanes = new Array<number>(edges.length).fill(0);
  for (const group of groups.values()) {
    group.forEach((index, order) => {
      lanes[index] = (order - (group.length - 1) / 2) * Math.min(16, 48 / group.length);
    });
  }
  return lanes;
}

// A narrow outline is lossless only for directed forests. Keep cross-links,
// self-loops and repeated edges on the graph canvas.
export function diagramOutline(spec: GraphDiagram) {
  if (spec.kind === 'sequence' || spec.kind === 'network') return null;
  const incoming = new Map(spec.edges.map((edge) => [edge.to, edge]));
  if (incoming.size !== spec.edges.length) return null;
  const rows: { id: string; depth: number; relation?: string }[] = [];
  function visit(id: string, depth: number) {
    rows.push({ id, depth, relation: incoming.get(id)?.label });
    for (const edge of spec.edges) if (edge.from === id) visit(edge.to, depth + 1);
  }
  for (const node of spec.nodes) if (!incoming.has(node.id)) visit(node.id, 0);
  return rows.length === spec.nodes.length ? rows : null;
}
