import { Fragment, useCallback, useMemo, useState } from 'react';
import { Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Circle, Path, Svg, Text as SvgText } from 'react-native-svg';
import { validateDiagram, type UiDiagram } from '@ai-chat/contracts';
import { useTheme } from '../../theme';
import { Button, Copy } from '../../ui';
import {
  DIAGRAM_NODE_HEIGHT,
  DIAGRAM_NODE_WIDTH,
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

const headingProps = Platform.select({ web: { 'aria-level': 2 } });

export function WidgetDiagram({ spec }: DiagramProps) {
  const { colors } = useTheme();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const toggleDetails = useCallback(() => setDetailsOpen((open) => !open), []);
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
      <Text
        accessibilityRole="header"
        {...headingProps}
        style={[styles.title, { color: colors.text }]}
      >
        {spec.title}
      </Text>
      <ScrollView
        horizontal
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.center}
      >
        <View style={{ width: graph.width, height: graph.height }}>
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
                    d={`M ${x} 76 V ${graph.height - 14}`}
                    stroke={colors.subtle}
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
              const y = sequence ? 102 + 38 * index : midpoint.y + (loop ? lane * 0.6 : 0);
              const loopX = from.x + (sequence ? 0 : DIAGRAM_NODE_WIDTH / 2);
              const markerX = loop ? loopX + 21 : midpoint.x;
              const markerY = loop ? y : y - (sequence ? 10 : from.y === to.y ? 18 : 0);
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
                    stroke={colors.muted}
                    strokeWidth={1.5}
                    fill="none"
                  />
                  {!!edge.label && (
                    <>
                      <Circle
                        cx={markerX}
                        cy={markerY}
                        r={9}
                        fill={colors.control}
                        stroke={colors.subtle}
                      />
                      <SvgText
                        x={markerX}
                        y={markerY + 4}
                        textAnchor="middle"
                        fill={colors.text}
                        fontSize={11}
                        fontFamily="sans-serif"
                      >
                        {index + 1}
                      </SvgText>
                    </>
                  )}
                </Fragment>
              );
            })}
          </Svg>
          {spec.nodes.map(({ id, label }) => {
            const point = graph.points.get(id);
            if (!point) return null;
            return (
              <View
                key={id}
                style={[
                  styles.node,
                  {
                    left: point.x - DIAGRAM_NODE_WIDTH / 2,
                    top: point.y - DIAGRAM_NODE_HEIGHT / 2,
                    backgroundColor: colors.raised,
                    borderColor: colors.border,
                  },
                ]}
              >
                <Text numberOfLines={3} style={[styles.nodeText, { color: colors.text }]}>
                  {label}
                </Text>
              </View>
            );
          })}
        </View>
      </ScrollView>
      <View style={styles.details}>
        <Button onPress={toggleDetails} expanded={detailsOpen} secondary quiet>
          {detailsOpen ? 'Hide diagram details' : 'Show diagram details'}
        </Button>
      </View>
      {detailsOpen && (
        <View style={styles.edges}>
          <Copy small muted translate={false}>
            {`Nodes: ${spec.nodes.map(({ label }) => label).join(', ')}`}
          </Copy>
          {spec.edges.map(({ from, to, label }, index) => (
            <Copy key={index} small muted translate={false}>
              {`${label ? `${index + 1}. ` : ''}${labels.get(from)} → ${labels.get(to)}${label ? `: ${label}` : ''}`}
            </Copy>
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  diagram: { gap: 8 },
  title: { fontWeight: '600', fontSize: 16 },
  center: { flexGrow: 1, justifyContent: 'center' },
  node: {
    position: 'absolute',
    width: DIAGRAM_NODE_WIDTH,
    height: DIAGRAM_NODE_HEIGHT,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 10,
    justifyContent: 'center',
  },
  nodeText: { textAlign: 'center', fontSize: 13, lineHeight: 17, fontWeight: '500' },
  details: { alignSelf: 'flex-start' },
  edges: { gap: 4, paddingHorizontal: 10 },
});
