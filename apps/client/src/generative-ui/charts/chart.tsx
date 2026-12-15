import { StyleSheet, Text, View } from 'react-native';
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
  const scaleX = (x: number) => 16 + (maxX === minX ? 144 : ((x - minX) / (maxX - minX)) * 288);
  const step = 304 / points.length;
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
      <Svg aria-hidden width="100%" height={144} viewBox="0 0 320 144">
        <Path d={`M 8 ${baseline} H 312`} stroke={colors.border} />
        {scatter && <Path d={`M ${scaleX(0)} 8 V 132`} stroke={colors.border} />}
        {pairs.map(({ x, value, index }) => (
          <Circle key={index} cx={scaleX(x)} cy={toY(value)} r={4} fill={colors.accent} />
        ))}
        {mode === 'area' && area.length > 0 && (
          <Path d={area.join(' ')} fill={colors.accent} fillOpacity={0.2} />
        )}
        {mode !== 'bar' && path.length > 0 && (
          <Path d={path.join(' ')} fill="none" stroke={colors.accent} strokeWidth={2} />
        )}
        {mode !== 'bar' &&
          segments.map(
            ([point, next]) =>
              point &&
              !next && (
                <Circle key={point.index} cx={point.x} cy={point.y} r={2} fill={colors.accent} />
              ),
          )}
        {mode === 'bar' &&
          points.map(({ value }, index) =>
            value === undefined ? null : (
              <Rect
                key={index}
                x={toX(index) - step / 3}
                y={Math.min(toY(value), baseline)}
                width={(step * 2) / 3}
                height={Math.abs(toY(value) - baseline)}
                rx={2}
                fill={colors.accent}
              />
            ),
          )}
      </Svg>
      <View style={styles.labels}>
        {points.map((point, index) => (
          <Text key={index} style={{ color: colors.muted }}>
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
  chart: { gap: 4 },
  label: { fontWeight: '600' },
  labels: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
});
