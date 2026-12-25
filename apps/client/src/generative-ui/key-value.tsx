import { Platform, StyleSheet, View } from 'react-native';
import { Text } from '../typography';
import { useTheme } from '../theme';

interface KeyValueProps {
  label: string;
  pairs: readonly { label: string; value: string }[];
}

const web = Platform.select({ web: true, default: false });
const headingProps = Platform.select({ web: { 'aria-level': 3 } });

export function WidgetKeyValue({ label, pairs }: KeyValueProps) {
  const { colors } = useTheme();
  const textColor = { color: colors.text };
  const borderColor = { borderColor: colors.border };
  return (
    <View style={styles.group}>
      <Text accessibilityRole="header" {...headingProps} style={[styles.heading, textColor]}>
        {label}
      </Text>
      <View role="table" accessibilityLabel={label}>
        {pairs.map((pair) => (
          <View
            key={pair.label}
            role="row"
            accessible={web ? undefined : true}
            accessibilityLabel={web ? undefined : `${pair.label}: ${pair.value}`}
            style={[styles.row, borderColor]}
          >
            <Text role="rowheader" style={[styles.label, textColor]}>
              {pair.label}
            </Text>
            <Text role="cell" selectable style={[styles.value, textColor]}>
              {pair.value}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: 5, minWidth: 0 },
  heading: { fontWeight: '600' },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 12,
    paddingVertical: 6,
  },
  label: { flexBasis: '36%', minWidth: 0, flexShrink: 1, fontWeight: '600' },
  value: { flex: 1, minWidth: 0 },
});
