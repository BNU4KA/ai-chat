import { Fragment, useMemo } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Path, Rect, Svg, Text as SvgText } from 'react-native-svg';
import { validateDiagram, type UiDiagram } from '@ai-chat/contracts';
import { useTheme } from '../../theme';
import { Copy } from '../../ui';
import {
  diagramArrow,
  diagramEdge,
  diagramEdgeMidpoint,
  diagramLanes,
  diagramLayout,
} from './layout';
import { WidgetVector } from './vector';

interface DiagramProps {
  spec: UiDiagram;
}

function shortLabel(text: string) {
  const points = Array.from(text);
  return points.length > 16 ? `${points.slice(0, 15).join('')}…` : text;
}

export function WidgetDiagram({ spec }: DiagramProps) {
  const { colors } = useTheme();
  const graph = useMemo(
    () => (spec.kind !== 'vector' && validateDiagram(spec) ? diagramLayout(spec) : null),
    [spec],
  );
  const labels = useMemo(
    () => new Map(spec.kind === 'vector' ? [] : spec.nodes.map(({ id, label }) => [id, label])),
    [spec],
  );
  const lanes = useMemo(() => (spec.kind === 'vector' ? [] : diagramLanes(spec.edges)), [spec]);
  if (spec.kind === 'vector') return <WidgetVector spec={spec} />;
  if (!graph)
    return (
      <Copy small muted>
        Interactive block unavailable.
      </Copy>
    );
  const sequence = spec.kind === 'sequence';
  return (
    <View style={styles.diagram} testID={`generative-ui-diagram-${spec.kind}`}>
      <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
        {spec.title}
      </Text>
      <ScrollView horizontal>
        <Svg
          aria-hidden
          width={graph.width}
          height={graph.height}
          viewBox={`0 0 ${graph.width} ${graph.height}`}
        >
          {sequence &&
            spec.nodes.map(({ id }) => {
              const x = graph.points.get(id)?.x;
              return x === undefined ? null : (
                <Path
                  key={id}
                  d={`M ${x} 48 V ${graph.height - 14}`}
                  stroke={colors.border}
                  strokeDasharray="4 4"
                />
              );
            })}
          {spec.edges.map((edge, index) => {
            const from = graph.points.get(edge.from);
            const to = graph.points.get(edge.to);
            if (!from || !to) return null;
            const loop = edge.from === edge.to;
            const lane = lanes[index] ?? 0;
            const offset = edge.from < edge.to ? lane : -lane;
            const midpoint = diagramEdgeMidpoint(from, to, sequence ? 0 : offset);
            const y = sequence ? 76 + 38 * index : midpoint.y + (loop ? lane * 0.6 : 0);
            const labelY =
              !sequence && !loop && Math.abs(from.y - to.y) > Math.abs(from.x - to.x)
                ? (from.y + to.y) / 2 + lane
                : y;
            const loopX = from.x + (sequence ? 0 : 53);
            const loopPath = `M ${loopX} ${y - 10} C ${loopX + 26} ${y - 10}, ${loopX + 26} ${y + 10}, ${loopX} ${y + 10} M ${loopX + 5} ${y + 6} L ${loopX} ${y + 10} L ${loopX + 5} ${y + 14}`;
            return (
              <Fragment key={index}>
                <Path
                  d={
                    loop
                      ? loopPath
                      : sequence
                        ? diagramArrow({ x: from.x, y }, { x: to.x, y })
                        : diagramEdge(from, to, offset)
                  }
                  stroke={colors.accent}
                  strokeWidth={1.5}
                  fill="none"
                />
                {!!edge.label && (
                  <SvgText
                    x={loop ? loopX + 18 : midpoint.x}
                    y={labelY - (loop ? 14 : 7)}
                    textAnchor="middle"
                    fill={colors.muted}
                    fontSize={10}
                  >
                    {shortLabel(edge.label)}
                  </SvgText>
                )}
              </Fragment>
            );
          })}
          {spec.nodes.map(({ id, label }) => {
            const point = graph.points.get(id);
            if (!point) return null;
            return (
              <Fragment key={id}>
                <Rect
                  x={point.x - 53}
                  y={point.y - 17}
                  width={106}
                  height={34}
                  rx={8}
                  fill={colors.surface}
                  stroke={colors.border}
                />
                <SvgText
                  x={point.x}
                  y={point.y + 4}
                  textAnchor="middle"
                  fill={colors.text}
                  fontSize={11}
                >
                  {shortLabel(label)}
                </SvgText>
              </Fragment>
            );
          })}
        </Svg>
      </ScrollView>
      <View style={styles.edges}>
        <Text style={{ color: colors.muted }}>
          {`Nodes: ${spec.nodes.map(({ label }) => label).join(', ')}`}
        </Text>
        {spec.edges.map(({ from, to, label }, index) => (
          <Text key={index} style={{ color: colors.muted }}>
            {`${labels.get(from)} → ${labels.get(to)}${label ? `: ${label}` : ''}`}
          </Text>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  diagram: { gap: 8 },
  title: { fontWeight: '700' },
  edges: { gap: 3 },
});
