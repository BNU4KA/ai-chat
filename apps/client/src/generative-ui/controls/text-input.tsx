import { useCallback } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from '../../typography';
import { useTheme } from '../../theme';
import { Field } from '../../ui';
import { useWidgetInputFocus } from '../input-focus';

interface WidgetTextInputProps {
  label: string;
  value: string;
  maxLength: number;
  multiline?: boolean;
  onChange: (value: string) => void;
}

export function WidgetTextInput({
  label,
  value,
  maxLength,
  multiline,
  onChange,
}: WidgetTextInputProps) {
  const { colors } = useTheme();
  const { focus, blur } = useWidgetInputFocus();
  const change = useCallback(
    (text: string) => onChange(multiline ? text.replace(/\r\n?/g, '\n') : text),
    [multiline, onChange],
  );
  return (
    <View style={styles.field}>
      <Text style={{ color: colors.text }}>{label}</Text>
      <Field
        accessibilityLabel={label}
        autoComplete="off"
        autoCorrect={false}
        spellCheck={false}
        multiline={multiline}
        maxLength={maxLength}
        value={value}
        onChangeText={change}
        onFocus={focus}
        onBlur={blur}
        style={multiline ? styles.multiline : undefined}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: 4 },
  multiline: { height: 96, textAlignVertical: 'top' },
});
