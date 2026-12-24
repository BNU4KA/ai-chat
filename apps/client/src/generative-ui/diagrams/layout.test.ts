import { parseModelUiBlock, widgetMarkdown } from '@ai-chat/contracts';
import { expect, it } from 'vitest';
import { architecture, sequence } from '../examples';
import { diagramEdge, diagramEdgeMidpoint, diagramLanes, diagramLayout, diagramOutline } from './layout';

it('lays out architecture by layers and sequence by participant in deterministic order', () => {
  const graph = diagramLayout(architecture);
  expect(graph.points.get('api')!.y).toBeGreaterThan(graph.points.get('client')!.y);
  expect(graph.points.get('store')!.y).toBeGreaterThan(graph.points.get('api')!.y);
  const timeline = diagramLayout(sequence);
  expect(timeline.points.get('store')!.x).toBeGreaterThan(timeline.points.get('client')!.x);
  expect(timeline.points.get('store')!.y).toBe(timeline.points.get('api')!.y);
  expect(diagramEdge(graph.points.get('client')!, graph.points.get('api')!)).not.toMatch(
    /NaN|Infinity/,
  );
});

it('assigns distinct label positions and curves to parallel and reverse edges', () => {
  const a = { x: 40, y: 30 };
  const b = { x: 140, y: 50 };
  const lanes = diagramLanes([
    { from: 'a', to: 'b' },
    { from: 'b', to: 'a' },
    { from: 'a', to: 'b' },
  ]);
  expect(lanes).toEqual([-16, 0, 16]);
  expect(diagramEdgeMidpoint(a, b, lanes[0]!)).not.toEqual(diagramEdgeMidpoint(b, a, -lanes[1]!));
  expect(diagramEdge(a, b, lanes[2])).toContain(' Q ');
});

it('validates diagram endpoints and bounds cycles without accepting SVG markup', () => {
  expect(
    parseModelUiBlock({
      type: 'diagram',
      props: { ...architecture, edges: [{ from: 'api', to: 'missing' }] },
    }),
  ).toBeNull();
  expect(
    parseModelUiBlock({ type: 'diagram', props: { ...architecture, svg: '<svg />' } }),
  ).toBeNull();
  const cyclic = {
    ...architecture,
    edges: [...architecture.edges, { from: 'store', to: 'client', label: 'Again' }],
  };
  expect(diagramOutline(cyclic)).toBeNull();
  expect(diagramOutline(sequence)).toBeNull();
  expect(diagramLayout(cyclic).points.size).toBe(3);
  expect(widgetMarkdown({ type: 'diagram', id: 'diagram-0', props: cyclic })).toContain(
    'Store → Client: Again',
  );
});

it('keeps the root and every relationship readable in a wide mobile hierarchy', () => {
  const edges = Array.from({ length: 6 }, (_, i) => ({
    from: 'root',
    to: 'n' + i,
    label: 'Role ' + i,
  }));
  const nodes = [...edges.map(({ to }) => ({ id: to, label: to })), { id: 'root', label: 'Head' }];
  const spec = { kind: 'tree' as const, title: 'Team', nodes, edges };
  const rows = diagramOutline(spec);
  expect(rows?.[0]?.id).toBe('root');
  expect(rows?.slice(1).map((row) => row.relation)).toEqual(edges.map((edge) => edge.label));
  expect(diagramOutline({ ...spec, edges: [...edges, edges[0]!] })).toBeNull();
});
