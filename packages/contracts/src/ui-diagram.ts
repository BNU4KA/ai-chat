import { z } from 'zod';

const id = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,23}$/);
const label = z.string().min(1).max(64);

const graph = z
  .object({
    title: label,
    kind: z.enum(['flow', 'architecture', 'sequence', 'tree', 'state', 'network']),
    nodes: z.array(z.object({ id, label }).strict()).min(2).max(12),
    edges: z
      .array(z.object({ from: id, to: id, label: label.optional() }).strict())
      .min(1)
      .max(20),
  })
  .strict();

const coordinate = z.int().min(0).max(512);
const size = z.int().min(1).max(512);
const point = z.object({ x: coordinate, y: coordinate }).strict();
const tone = z.enum(['neutral', 'accent', 'info', 'success']);
const shape = z.discriminatedUnion('type', [
  point.extend({ type: z.literal('rect'), width: size, height: size, tone }),
  point.extend({ type: z.literal('circle'), radius: size, tone }),
  z.object({ type: z.literal('line'), from: point, to: point, tone }).strict(),
  z.object({ type: z.literal('polygon'), points: z.array(point).min(3).max(12), tone }).strict(),
]);
const vectorText = (limit: number) =>
  z
    .string()
    .min(1)
    .max(limit)
    .regex(/^[^\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069\uD800-\uDFFF]+$/u)
    .refine((text) => text === text.trim());

const vector = z
  .object({
    kind: z.literal('vector'),
    title: vectorText(64),
    description: vectorText(400).describe(
      'Plain-text equivalent of the drawing for accessibility.',
    ),
    width: z.int().min(32).max(512),
    height: z.int().min(32).max(512),
    shapes: z.array(shape).min(1).max(24),
  })
  .strict()
  .refine(({ width, height, shapes }) => {
    const inside = ({ x, y }: z.infer<typeof point>) =>
      x >= 0 && x <= width && y >= 0 && y <= height;
    return shapes.every((primitive) => {
      switch (primitive.type) {
        case 'line':
          return inside(primitive.from) && inside(primitive.to);
        case 'polygon':
          return primitive.points.every(inside);
        case 'rect':
          return inside({ x: primitive.x + primitive.width, y: primitive.y + primitive.height });
        case 'circle':
          return (
            inside({ x: primitive.x - primitive.radius, y: primitive.y - primitive.radius }) &&
            inside({ x: primitive.x + primitive.radius, y: primitive.y + primitive.radius })
          );
      }
    });
  }, 'Vector geometry exceeds the canvas')
  .describe('Use for custom drawings made of typed shapes. Keep all geometry within the canvas.');

export const diagramWidgetSchema = z
  .object({ type: z.literal('diagram'), props: z.discriminatedUnion('kind', [graph, vector]) })
  .strict();

export type UiDiagram = z.infer<typeof diagramWidgetSchema>['props'];

export function validateDiagram(spec: UiDiagram): boolean {
  if (spec.kind === 'vector') return vector.safeParse(spec).success;
  const ids = new Set(spec.nodes.map((node) => node.id));
  const texts = [
    spec.title,
    ...spec.nodes.map(({ label }) => label),
    ...spec.edges.map(({ label }) => label ?? ''),
  ];
  return (
    ids.size === spec.nodes.length &&
    texts.every((text) => !text.includes('\0') && !/[\uD800-\uDFFF]/u.test(text)) &&
    spec.edges.every(({ from, to }) => ids.has(from) && ids.has(to))
  );
}
