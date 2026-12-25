import type { CSSProperties } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { Text } from '../typography';
import type { WidgetNode } from '@ai-chat/contracts';
import { useTheme } from '../theme';

interface TimelineProps {
  node: Extract<WidgetNode, { type: 'timeline' }>;
  current?: number;
}

const web = Platform.select({ web: true, default: false });
const headingProps = Platform.select({ web: { 'aria-level': 3 } });
const listStyle: CSSProperties = { margin: 0, paddingInlineStart: 24, overflowWrap: 'anywhere' };

export function WidgetTimeline({ node, current }: TimelineProps) {
  const { colors } = useTheme();
  const active =
    current !== undefined &&
    Number.isInteger(current) &&
    current >= 1 &&
    current <= node.items.length
      ? current
      : undefined;
  const textColor = { color: colors.text };
  const muted = { color: colors.muted };
  const rows = node.items.map((item, index) => {
    const number = index + 1;
    const status =
      active === undefined
        ? undefined
        : number === active
          ? 'Current step'
          : number < active
            ? 'Complete'
            : 'Upcoming';
    const content = (
      <View style={styles.entry}>
        <Text style={[styles.label, textColor]}>{item.label}</Text>
        {item.at && <Text style={muted}>{item.at}</Text>}
        {item.detail && <Text style={textColor}>{item.detail}</Text>}
        {status && <Text style={status === 'Current step' ? textColor : muted}>{status}</Text>}
      </View>
    );
    return web ? (
      <li key={item.id} aria-current={number === active ? 'step' : undefined}>
        {content}
      </li>
    ) : (
      <View
        key={item.id}
        role="listitem"
        accessible
        accessibilityLabel={[`${number}. ${item.label}`, item.at, item.detail, status]
          .filter(Boolean)
          .join('. ')}
        style={styles.nativeRow}
      >
        <Text style={muted}>{`${number}.`}</Text>
        {content}
      </View>
    );
  });
  const orderedStyle = { ...listStyle, color: colors.text };
  return (
    <View style={styles.container}>
      <Text accessibilityRole="header" {...headingProps} style={[styles.label, textColor]}>
        {node.label}
      </Text>
      {web ? (
        <ol aria-label={node.label} style={orderedStyle}>
          {rows}
        </ol>
      ) : (
        <View role="list" accessibilityLabel={node.label}>
          {rows}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 5, minWidth: 0 },
  entry: { flex: 1, minWidth: 0, gap: 2, paddingBottom: 8 },
  label: { fontWeight: '600' },
  nativeRow: { flexDirection: 'row', gap: 8 },
});
