import { ui } from '../ui-tokens';
import { useMemo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../typography';
import { useTheme } from '../theme';

export interface TabNavigationProps {
  label: string;
  prefix: string;
  options: readonly { id: string; label: string }[];
  active: string;
  onSelect: (id: string) => void;
}

export function WidgetTabNavigation({
  label,
  prefix,
  options,
  active,
  onSelect,
}: TabNavigationProps) {
  const { colors } = useTheme();
  const tabs = useMemo(
    () => options.map((option) => ({ ...option, press: () => onSelect(option.id) })),
    [options, onSelect],
  );
  return (
    <View accessibilityRole="tablist" accessibilityLabel={label} style={styles.tabs}>
      {tabs.map((tab) => (
        <Pressable
          key={tab.id}
          nativeID={`${prefix}-tab-${tab.id}`}
          accessibilityRole="tab"
          accessibilityState={{ selected: tab.id === active }}
          style={[
            styles.tab,
            {
              borderColor: tab.id === active ? colors.info : colors.border,
              backgroundColor: tab.id === active ? colors.infoSoft : colors.control,
            },
          ]}
          onPress={tab.press}
        >
          <Text style={{ color: colors.text }}>{tab.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  tabs: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tab: {
    minHeight: 44,
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: ui.radius.pill,
    paddingHorizontal: 10,
    maxWidth: '100%',
  },
});
