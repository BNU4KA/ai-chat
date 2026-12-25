import { useMemo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../../typography';
import { useTheme } from '../../theme';

export interface ChoiceProps {
  label: string;
  options: readonly { label: string; value: number }[];
  value: number;
  onChange: (value: number) => void;
}

export function WidgetChoice({ label, options, value, onChange }: ChoiceProps) {
  const { colors } = useTheme();
  const choices = useMemo(
    () => options.map((option) => ({ ...option, press: () => onChange(option.value) })),
    [options, onChange],
  );
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.group}>
      <Text style={{ color: colors.text }}>{label}</Text>
      {choices.map((option) => {
        const checked = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityState={{ checked }}
            accessibilityLabel={option.label}
            style={[styles.option, { borderColor: checked ? colors.accent : colors.border }]}
            onPress={option.press}
          >
            <Text style={{ color: colors.text }}>
              {checked ? `◉ ${option.label}` : `○ ${option.label}`}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: 4 },
  option: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 10, padding: 10, minHeight: 44 },
});
