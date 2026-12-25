import { StyleSheet, View } from 'react-native';
import { Text } from '../../typography';
import { Circle, Path, Svg } from 'react-native-svg';
import { useTheme } from '../../theme';
import type { ChartPoint } from './chart';

interface PieChartProps {
  points: readonly ChartPoint[];
}

const palette = [
  '#0072b2',
  '#e69f00',
  '#009e73',
  '#cc79a7',
  '#d55e00',
  '#56b4e9',
  '#785ef0',
  '#8b6914',
];
const circumference = 2 * Math.PI;

function position(angle: number) {
  return `${72 + 60 * Math.sin(angle)} ${72 - 60 * Math.cos(angle)}`;
}

export function WidgetPieChart({ points }: PieChartProps) {
  const { colors } = useTheme();
  const values = points.map(({ value }) => (value !== undefined && value >= 0 ? value : undefined));
  const total = values.reduce<number>((sum, value) => sum + (value ?? 0), 0);
  let end = 0;
  return (
    <>
      {total > 0 ? (
        <Svg aria-hidden width="100%" height={144} viewBox="0 0 144 144">
          {values.map((value, index) => {
            if (!value) return null;
            const start = end;
            const angle = (value / total) * circumference;
            end += angle;
            if (start === end) return null;
            const fill = palette[index];
            return angle >= circumference ? (
              <Circle key={index} cx={72} cy={72} r={60} fill={fill} />
            ) : (
              <Path
                key={index}
                d={`M 72 72 L ${position(start)} A 60 60 0 0 1 ${position(start + angle / 2)} A 60 60 0 0 1 ${position(end)} Z`}
                fill={fill}
                stroke={colors.background}
              />
            );
          })}
        </Svg>
      ) : (
        <Text style={{ color: colors.muted }}>No positive values to plot.</Text>
      )}
      <View style={styles.legend}>
        {points.map(({ label }, index) => {
          const value = values[index];
          return (
            <View key={label} style={styles.entry}>
              <View aria-hidden style={[styles.swatch, { backgroundColor: palette[index] }]} />
              <Text style={[styles.legendText, { color: colors.text }]}>
                {`${label}: ${value === undefined ? '—' : Number(value.toPrecision(8))}${value !== undefined && total > 0 ? ` (${Number(((value / total) * 100).toPrecision(3))}%)` : ''}`}
              </Text>
            </View>
          );
        })}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  entry: { flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: '100%' },
  legendText: { flexShrink: 1, minWidth: 0 },
  swatch: { width: 10, height: 10, borderRadius: 2, flexShrink: 0 },
});
