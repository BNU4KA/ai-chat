import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../../typography';
import { useTheme } from '../../theme';
import { useWidgetInputFocus } from '../input-focus';
import { WidgetChoice, type ChoiceProps } from './choice';

export function WidgetSelectInput({ label, options, value, onChange }: ChoiceProps) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  useWidgetInputFocus(open);
  const selectedLabel = options.find((option) => option.value === value)?.label ?? '';
  const toggle = useCallback(() => setOpen((current) => !current), []);
  const select = useCallback(
    (next: number) => {
      onChange(next);
      setOpen(false);
    },
    [onChange],
  );
  return (
    <View style={styles.field}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${selectedLabel}`}
        aria-expanded={open}
        onPress={toggle}
        style={[styles.trigger, { borderColor: colors.border }]}
      >
        <Text style={{ color: colors.text }}>{`${label}: ${selectedLabel}`}</Text>
      </Pressable>
      {open && <WidgetChoice label={label} options={options} value={value} onChange={select} />}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: 5 },
  trigger: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 10,
  },
});
