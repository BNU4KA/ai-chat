import { useCallback, type ChangeEvent, type CSSProperties } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme';
import { useWidgetInputFocus } from '../input-focus';
import type { ChoiceProps } from './choice';

const selectStyle: CSSProperties = {
  font: 'inherit',
  width: '100%',
  minHeight: 44,
  border: '1px solid',
  borderRadius: 10,
  paddingInline: 10,
};

export function WidgetSelectInput({ label, options, value, onChange }: ChoiceProps) {
  const { colors, isDark } = useTheme();
  const { focus, blur } = useWidgetInputFocus();
  const change = useCallback(
    (event: ChangeEvent<HTMLSelectElement>) => {
      const option = options.find((item) => String(item.value) === event.currentTarget.value);
      if (option) onChange(option.value);
    },
    [onChange, options],
  );
  const style = {
    ...selectStyle,
    color: colors.text,
    colorScheme: isDark ? 'dark' : 'light',
    backgroundColor: colors.surface,
    borderColor: colors.border,
  };
  return (
    <View style={styles.field}>
      <Text style={{ color: colors.text }}>{label}</Text>
      <select
        aria-label={label}
        value={value}
        onChange={change}
        onFocus={focus}
        onBlur={blur}
        style={style}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </View>
  );
}

const styles = StyleSheet.create({ field: { gap: 5 } });
