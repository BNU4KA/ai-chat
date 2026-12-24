import { useCallback, type ChangeEvent, type CSSProperties } from 'react';
import { useTheme } from '../../theme';
import type { CheckboxProps } from './checkbox';

const labelStyle: CSSProperties = {
  minHeight: 44,
  overflowWrap: 'anywhere',
  display: 'flex',
  alignItems: 'center',
  gap: 8,
};
const inputStyle: CSSProperties = { width: 20, height: 20, margin: 0, flexShrink: 0 };

export function WidgetCheckbox({ label, checked, onChange }: CheckboxProps) {
  const { colors } = useTheme();
  const change = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      onChange(event.currentTarget.checked);
    },
    [onChange],
  );
  const styledLabel = { ...labelStyle, color: colors.text };
  const styledInput = { ...inputStyle, accentColor: colors.accent };
  return (
    <label style={styledLabel}>
      <input type="checkbox" checked={checked} onChange={change} style={styledInput} />
      {label}
    </label>
  );
}
