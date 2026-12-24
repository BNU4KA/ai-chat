import { useCallback, type ChangeEvent, type CSSProperties } from 'react';
import { useTheme } from '../../theme';
import type { ChoiceProps } from './choice';

const group: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr)',
  overflowWrap: 'anywhere',
  gap: 4,
};
const control: CSSProperties = {
  minHeight: 44,
  minWidth: 0,
  width: '100%',
  border: '1px solid',
  borderRadius: 12,
  paddingInline: 10,
  font: 'inherit',
};

export function WidgetChoice({ label, options, value, onChange }: ChoiceProps) {
  const { colors } = useTheme();
  const change = useCallback(
    (event: ChangeEvent<HTMLSelectElement>) => {
      const option = options[event.currentTarget.selectedIndex];
      if (option) onChange(option.value);
    },
    [onChange, options],
  );
  return (
    <label style={{ ...group, color: colors.text }}>
      <span>{label}</span>
      <select
        value={value}
        onChange={change}
        style={{
          ...control,
          color: colors.text,
          borderColor: colors.border,
          background: colors.surface,
        }}
      >
        {options.map((option) => (
          <option value={option.value} key={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}
