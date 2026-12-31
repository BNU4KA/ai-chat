import { Pressable, View } from 'react-native';
import type { UiWidget } from '@ai-chat/contracts';
import { useTheme } from '../theme';
import { Text } from '../typography';

const palette = [
  '#329c90',
  '#5689dc',
  '#e59749',
  '#a681ce',
  '#dc7587',
  '#96ad49',
  '#50afce',
  '#bf885b',
  '#d2bb49',
  '#8182c6',
  '#c464af',
  '#67ac74',
];

export function mapHeight(width: number) {
  return Math.min(380, Math.max(250, width * 0.62));
}

export function mapEntries(spec: Extract<UiWidget, { type: 'map' }>['props']) {
  return [
    ...spec.regions.map(({ label, code }, i) => ({ label, code, color: palette[i]!, pin: 0 })),
    ...spec.markers.map(({ label, lon, lat }, i) => ({
      label: label.replace(new RegExp(`^${i + 1}[.)]\\s+`), '') || label,
      lon,
      lat,
      color: undefined,
      pin: i + 1,
    })),
  ];
}

// Keep the same line wrapping while the atlas loads, including on narrow screens.
export function MapLegend({
  entries,
  selected,
  focus,
}: {
  entries: ReturnType<typeof mapEntries>;
  selected?: number;
  focus?: (index: number) => void;
}) {
  const { colors: c } = useTheme();
  return (
    <View
      aria-hidden={!focus}
      style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, opacity: focus ? 1 : 0 }}
    >
      {entries.map(({ label, color, pin }, i) => (
        <Pressable
          key={i}
          accessibilityRole="button"
          accessibilityState={{ selected: selected === i }}
          aria-pressed={selected === i}
          disabled={!focus}
          onPress={() => focus?.(i)}
          style={{
            flexDirection: 'row',
            maxWidth: '100%',
            alignItems: 'center',
            gap: 8,
            paddingHorizontal: 10,
            paddingVertical: 8,
            minHeight: 40,
            borderRadius: 14,
            backgroundColor: selected === i ? c.selected : c.raised,
          }}
        >
          {pin ? (
            <Text
              style={{
                color: c.accentText,
                backgroundColor: c.text,
                width: 21,
                lineHeight: 21,
                textAlign: 'center',
                borderRadius: 11,
                overflow: 'hidden',
                fontSize: 12,
              }}
            >
              {pin}
            </Text>
          ) : (
            <View style={{ width: 13, height: 13, borderRadius: 4, backgroundColor: color }} />
          )}
          <Text style={{ color: c.text, fontSize: 14, flexShrink: 1 }}>{label}</Text>
        </Pressable>
      ))}
    </View>
  );
}
