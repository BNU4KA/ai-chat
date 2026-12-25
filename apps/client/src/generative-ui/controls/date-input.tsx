import { useCallback, useState } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type ViewProps,
} from 'react-native';
import { Text } from '../../typography';
import { useTheme } from '../../theme';
import { Button } from '../../ui';
import { useWidgetInputFocus } from '../input-focus';

interface DateInputProps {
  label: string;
  value: string;
  min: string;
  max: string;
  onChange: (value: string) => void;
}

const weekdays = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const web = Platform.select({ web: true, default: false });
const monthFormat = new Intl.DateTimeFormat('en', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const dayFormat = new Intl.DateTimeFormat('en', { dateStyle: 'full', timeZone: 'UTC' });
const monthOf = (date: string) => date.slice(0, 7);
const parseUtc = (date: string) => new Date(`${date}T00:00:00Z`);

function moveMonth(month: string, delta: number) {
  const first = parseUtc(`${month}-01`);
  first.setUTCMonth(first.getUTCMonth() + delta);
  return monthOf(first.toISOString());
}

export function WidgetDateInput({ label, value, min, max, onChange }: DateInputProps) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(() => monthOf(value));
  const [within, setWithin] = useState(false);
  useWidgetInputFocus(open && (!web || within));
  const enter = useCallback(() => setWithin(true), []);
  const leave = useCallback<NonNullable<ViewProps['onBlur']>>((event) => {
    if (
      event.currentTarget instanceof HTMLElement &&
      'relatedTarget' in event &&
      event.relatedTarget instanceof Node &&
      event.currentTarget.contains(event.relatedTarget)
    )
      return;
    setWithin(false);
  }, []);
  const focusProps = web ? { onFocus: enter, onBlur: leave } : undefined;
  const toggle = useCallback(() => {
    if (!open) setMonth(monthOf(value));
    setOpen(!open);
  }, [open, value]);
  const previous = useCallback(
    () => setMonth((current) => (current > monthOf(min) ? moveMonth(current, -1) : current)),
    [min],
  );
  const next = useCallback(
    () => setMonth((current) => (current < monthOf(max) ? moveMonth(current, 1) : current)),
    [max],
  );
  const first = parseUtc(`${month}-01`);
  const dayCount = new Date(
    Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0),
  ).getUTCDate();
  const leading = first.getUTCDay();
  const textColor = { color: colors.text };
  return (
    <View style={styles.field} {...focusProps}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${value}`}
        aria-expanded={open}
        onPress={toggle}
        style={[styles.trigger, { borderColor: colors.border }]}
      >
        <Text style={textColor}>{`${label}: ${value}`}</Text>
      </Pressable>
      {open && (
        <ScrollView horizontal keyboardShouldPersistTaps="handled">
          <View style={styles.calendar}>
            <View style={styles.controls}>
              <Button
                secondary
                label="Previous month"
                onPress={previous}
                disabled={month <= monthOf(min)}
              >
                ‹
              </Button>
              <Text accessibilityLiveRegion="polite" style={textColor}>
                {monthFormat.format(first)}
              </Text>
              <Button secondary label="Next month" onPress={next} disabled={month >= monthOf(max)}>
                ›
              </Button>
            </View>
            <View style={styles.days}>
              {weekdays.map((day) => (
                <View key={day} aria-hidden style={styles.cell}>
                  <Text style={{ color: colors.muted }}>{day}</Text>
                </View>
              ))}
              {Array.from({ length: leading }, (_, index) => (
                <View key={`empty-${index}`} style={styles.cell} />
              ))}
              {Array.from({ length: dayCount }, (_, index) => {
                const day = index + 1;
                const date = `${month}-${String(day).padStart(2, '0')}`;
                const selected = date === value;
                const disabled = date < min || date > max;
                const select = () => onChange(date);
                return (
                  <Pressable
                    key={date}
                    accessibilityRole="button"
                    accessibilityLabel={dayFormat.format(parseUtc(date))}
                    accessibilityState={{ selected, disabled }}
                    {...(web ? { 'aria-pressed': selected } : undefined)}
                    disabled={disabled}
                    onPress={select}
                    style={[
                      styles.cell,
                      selected && { backgroundColor: colors.accent },
                      disabled && styles.disabled,
                    ]}
                  >
                    <Text style={selected ? { color: colors.accentText } : textColor}>{day}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: 6 },
  trigger: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 10,
  },
  calendar: { width: 308 },
  controls: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  days: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
  disabled: { opacity: 0.45 },
});
