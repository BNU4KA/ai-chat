import { Children, useCallback, useState, type ReactNode } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { Text } from '../typography';
import { ui } from '../ui-tokens';
import { useTheme } from '../theme';

interface GroupLayoutProps {
  id: string;
  label?: string;
  layout?: 'stack' | 'columns';
  children: ReactNode;
}

export function WidgetGroupLayout({ id, label, layout, children }: GroupLayoutProps) {
  const { colors } = useTheme();
  const [wide, setWide] = useState(false);
  const onLayout = useCallback((event: LayoutChangeEvent) => {
    setWide(event.nativeEvent.layout.width >= 440);
  }, []);
  const columns = layout === 'columns';
  return (
    <View onLayout={columns ? onLayout : undefined} style={styles.group}>
      {!!label && (
        <Text accessibilityRole="header" style={[styles.label, { color: colors.text }]}>
          {label}
        </Text>
      )}
      {columns ? (
        <View testID={`widget-group-${id}`} style={[styles.items, wide && styles.columns]}>
          {Children.map(children, (child) => (
            <View style={[styles.item, wide && styles.column]}>{child}</View>
          ))}
        </View>
      ) : (
        children
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: ui.gap.medium, minWidth: 0 },
  label: { fontSize: ui.type.body, fontWeight: '600' },
  items: { gap: 12, minWidth: 0 },
  columns: { flexDirection: 'row', flexWrap: 'wrap' },
  item: { minWidth: 0 },
  column: { flexBasis: '45%', flexGrow: 1 },
});
