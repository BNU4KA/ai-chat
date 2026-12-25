import { useState } from 'react';
import { ui } from '../../ui-tokens';
import { StyleSheet, View } from 'react-native';
import { Text } from '../../typography';
import { Circle, Path, Rect, Svg } from 'react-native-svg';
import { useTheme } from '../../theme';
import { WidgetHeatmapChart } from './heatmap-chart';
import { WidgetPieChart } from './pie-chart';

export interface ChartPoint {
  label: string;
  value: number | undefined;
  x?: number;
  row?: string;
}

interface ChartProps {
  label: string;
  mode: 'bar' | 'line' | 'area' | 'scatter' | 'pie' | 'heatmap';
  points: readonly ChartPoint[];
}

function formatValue(value: number | undefined) {
  return value === undefined ? '—' : Number(value.toPrecision(8));
}

export function WidgetChart({ label, mode, points }: ChartProps) {
  const { colors } = useTheme();
  const [width, setWidth] = useState(320);
  const heading = (
    <Text accessibilityRole="header" style={[styles.label, { color: colors.text }]}>
      {label}
    </Text>
  );
  if (mode === 'pie' || mode === 'heatmap')
    return (
      <View style={styles.chart} testID="widget-chart">
        {heading}
        {mode === 'pie' ? (
          <WidgetPieChart points={points} />
        ) : (
          <WidgetHeatmapChart label={label} points={points} />
        )}
      </View>
    );

  const scatter = mode === 'scatter';
  const pairs = scatter
    ? points.flatMap(({ x, value }, index) =>
        x === undefined || value === undefined ? [] : [{ x, value, index }],
      )
    : [];
  const numbers = scatter
    ? pairs.map(({ value }) => value)
    : points.flatMap(({ value }) => (value === undefined ? [] : [value]));
  const min = Math.min(0, ...numbers);
  const max = Math.max(0, ...numbers);
  const toY = (value: number) => 126 - ((value - min) / (max - min || 1)) * 112;
  const baseline = toY(0);
  const xs = pairs.map(({ x }) => x);
  const minX = Math.min(0, ...xs);
  const maxX = Math.max(0, ...xs);
  const scaleX = (x: number) =>
    16 + (maxX === minX ? 0.5 : (x - minX) / (maxX - minX)) * (width - 32);
  const step = (width - 16) / points.length;
  const barWidth = Math.min(72, step * 0.58);
  const aligned = !scatter && step >= 80;
  const toX = (index: number) => 8 + (index + 0.5) * step;
  const segments: { index: number; x: number; y: number }[][] = [];
  points.forEach(({ value }, index) => {
    if (scatter || value === undefined) return;
    const point = { index, x: toX(index), y: toY(value) };
    const last = segments.at(-1);
    if (last?.at(-1)?.index === index - 1) last.push(point);
    else segments.push([point]);
  });
  const path = segments.map((segment) =>
    segment.map(({ x, y }, i) => `${i ? 'L' : 'M'} ${x} ${y}`).join(' '),
  );
  const area = segments.map(
    (segment, i) =>
      `${path[i]} L ${segment.at(-1)!.x} ${baseline} L ${segment[0]!.x} ${baseline} Z`,
  );
  return (
    <View style={styles.chart} testID="widget-chart">
      {heading}
      <View onLayout={(e) => setWidth(Math.max(40, Math.floor(e.nativeEvent.layout.width)))}>
        <Svg aria-hidden width="100%" height={144} viewBox={`0 0 ${width} 144`}>
          {[14, 42, 70, 98, 126].map(
            (y) =>
              Math.abs(y - baseline) > 2 && (
                <Path
                  key={y}
                  d={`M 8 ${y} H ${width - 8}`}
                  stroke={colors.border}
                  strokeDasharray="3 5"
                />
              ),
          )}
          <Path d={`M 8 ${baseline} H ${width - 8}`} stroke={colors.border} />
          {scatter && <Path d={`M ${scaleX(0)} 8 V 132`} stroke={colors.border} />}
          {pairs.map(({ x, value, index }) => (
            <Circle key={index} cx={scaleX(x)} cy={toY(value)} r={4} fill={colors.info} />
          ))}
          {mode === 'area' && area.length > 0 && (
            <Path d={area.join(' ')} fill={colors.info} fillOpacity={0.2} />
          )}
          {mode !== 'bar' && path.length > 0 && (
            <Path
              d={path.join(' ')}
              fill="none"
              stroke={colors.info}
              strokeWidth={2.5}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}
          {mode !== 'bar' &&
            segments.map(
              ([point, next]) =>
                point &&
                !next && (
                  <Circle key={point.index} cx={point.x} cy={point.y} r={2} fill={colors.info} />
                ),
            )}
          {mode === 'bar' &&
            points.map(({ value }, index) =>
              value === undefined ? null : (
                <Rect
                  key={index}
                  x={toX(index) - barWidth / 2}
                  y={Math.min(toY(value), baseline)}
                  width={barWidth}
                  height={Math.abs(toY(value) - baseline)}
                  rx={Math.min(7, barWidth / 2)}
                  fill={colors.info}
                />
              ),
            )}
        </Svg>
      </View>
      <View style={aligned ? styles.aligned : styles.labels}>
        {points.map((point, index) => (
          <Text
            key={index}
            style={[styles.point, aligned && styles.column, { color: colors.muted }]}
          >
            {scatter
              ? `${point.label}: x ${formatValue(point.x)}, y ${formatValue(point.value)}`
              : `${point.label}: ${formatValue(point.value)}`}
          </Text>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  chart: { gap: 10 },
  label: { fontWeight: '600', fontSize: ui.type.label },
  aligned: { flexDirection: 'row', paddingHorizontal: 8 },
  point: {
    maxWidth: '100%',
    fontSize: ui.type.caption,
    lineHeight: 18,
    fontVariant: ['tabular-nums'],
  },
  column: { flex: 1, textAlign: 'center', paddingHorizontal: 3 },
  labels: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
});
