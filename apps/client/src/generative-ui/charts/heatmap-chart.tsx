import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '../../typography';
import { useTheme } from '../../theme';
import type { ChartPoint } from './chart';

interface HeatmapChartProps {
  label: string;
  points: readonly ChartPoint[];
}

const nativeCell = Platform.select({ web: false, default: true });

export function WidgetHeatmapChart({ label, points }: HeatmapChartProps) {
  const { colors } = useTheme();
  const rows = new Map<string, Map<string, number | undefined>>();
  const columns = [...new Set(points.map((point) => point.label))];
  const values = points.flatMap(({ value }) => (value === undefined ? [] : [value]));
  const minimum = Math.min(...values);
  const maximum = Math.max(...values);
  for (const point of points) {
    if (point.row === undefined) continue;
    const row = rows.get(point.row) ?? new Map<string, number | undefined>();
    row.set(point.label, point.value);
    rows.set(point.row, row);
  }
  const textColor = { color: colors.text };
  return (
    <ScrollView
      horizontal
      contentContainerStyle={{ flexGrow: 1 }}
      tabIndex={Platform.OS === 'web' ? 0 : undefined}
      accessibilityLabel={label}
      keyboardShouldPersistTaps="handled"
    >
      <View
        role="table"
        accessibilityLabel={label}
        style={[styles.grid, { minWidth: (columns.length + 1) * 84 }]}
      >
        <View role="row" style={styles.row}>
          <View role="columnheader" accessibilityLabel="Row" style={styles.cell} />
          {columns.map((column) => (
            <Text key={column} role="columnheader" style={[styles.cell, styles.header, textColor]}>
              {column}
            </Text>
          ))}
        </View>
        {[...rows].map(([row, cells]) => (
          <View key={row} role="row" style={styles.row}>
            <Text role="rowheader" style={[styles.cell, styles.header, textColor]}>
              {row}
            </Text>
            {columns.map((column) => {
              const value = cells.get(column);
              const displayValue = value === undefined ? '—' : Number(value.toPrecision(8));
              const opacity =
                value === undefined
                  ? 0
                  : maximum === minimum
                    ? 0.25
                    : 0.1 + ((value - minimum) / (maximum - minimum)) * 0.28;
              return (
                <View
                  key={column}
                  role="cell"
                  accessible={nativeCell || undefined}
                  accessibilityLabel={
                    nativeCell
                      ? `${row}, ${column}: ${value === undefined ? 'No data' : displayValue}`
                      : undefined
                  }
                  style={styles.cell}
                >
                  <View
                    aria-hidden
                    style={[styles.shade, { backgroundColor: colors.info, opacity }]}
                  />
                  <Text style={textColor}>{displayValue}</Text>
                </View>
              );
            })}
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  grid: { flexGrow: 1, gap: 3 },
  row: { flexDirection: 'row', gap: 3 },
  cell: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 5,
    paddingHorizontal: 3,
    alignItems: 'center',
    textAlign: 'center',
  },
  header: { fontWeight: '600' },
  shade: { ...StyleSheet.absoluteFill, borderRadius: 4 },
});
