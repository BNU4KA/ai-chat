import { useCallback } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../../typography';
import { useTheme } from '../../theme';

export interface CheckboxProps {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

export function WidgetCheckbox({ label, checked, onChange }: CheckboxProps) {
  const { colors } = useTheme();
  const press = useCallback(() => onChange(!checked), [checked, onChange]);
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      accessibilityLabel={label}
      style={styles.checkbox}
      onPress={press}
    >
      <View
        aria-hidden
        style={[
          styles.mark,
          {
            borderColor: checked ? colors.accent : colors.border,
            backgroundColor: checked ? colors.accent : colors.surface,
          },
        ]}
      >
        {checked && <Text style={{ color: colors.accentText }}>✓</Text>}
      </View>
      <Text style={{ flexShrink: 1, color: colors.text }}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  checkbox: { minHeight: 44, gap: 8, flexDirection: 'row', alignItems: 'center' },
  mark: {
    width: 20,
    height: 20,
    borderRadius: 4,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
