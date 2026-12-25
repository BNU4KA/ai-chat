import { useCallback, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from '../../typography';
import { useTheme } from '../../theme';
import { Field } from '../../ui';
import { useWidgetInputFocus } from '../input-focus';
import { parseWidgetNumber } from './number-value';

interface NumberInputProps {
  label: string;
  min: number;
  max: number;
  value: number;
  onChange: (value: number) => void;
}

export function WidgetNumberInput({ label, min, max, value, onChange }: NumberInputProps) {
  const { colors } = useTheme();
  const { focus, blur } = useWidgetInputFocus();
  const editing = useRef<string | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  const change = useCallback((text: string) => {
    editing.current = text;
    setDraft(text);
    setInvalid(false);
  }, []);
  const commit = useCallback(() => {
    const text = editing.current;
    if (text === null) return;
    editing.current = null;
    setDraft(null);
    const parsed = parseWidgetNumber(text, min, max);
    setInvalid(parsed === undefined);
    if (parsed !== undefined && parsed !== value) onChange(parsed);
  }, [min, max, onChange, value]);
  const blurAndCommit = useCallback(() => {
    blur();
    commit();
  }, [blur, commit]);

  return (
    <View style={styles.control}>
      <Text style={{ color: colors.text }}>{label}</Text>
      <Field
        accessibilityLabel={label}
        aria-invalid={invalid}
        inputMode={min < 0 ? 'text' : 'decimal'}
        maxLength={32}
        selectTextOnFocus
        value={draft ?? String(value)}
        onChangeText={change}
        onFocus={focus}
        onBlur={blurAndCommit}
        onSubmitEditing={commit}
      />
      {invalid && (
        <Text accessibilityRole="alert" style={{ color: colors.danger }}>
          {`Enter a number from ${min} to ${max}.`}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({ control: { gap: 4 } });
