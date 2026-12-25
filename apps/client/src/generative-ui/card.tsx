import type { ReactNode } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { Text } from '../typography';
import { useTheme } from '../theme';
import { ui } from '../ui-tokens';

interface CardProps {
  title: string;
  summary?: string;
  testID: string;
  children: ReactNode;
}

export function WidgetCard({ title, summary, testID, children }: CardProps) {
  const { colors } = useTheme();
  return (
    <View
      testID={testID}
      style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}
    >
      <View style={styles.heading}>
        <Text
          accessibilityRole="header"
          {...Platform.select({ web: { 'aria-level': 2 } })}
          style={[styles.title, { color: colors.text }]}
        >
          {title}
        </Text>
        {!!summary && <Text style={[styles.summary, { color: colors.muted }]}>{summary}</Text>}
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    width: '100%',
    minWidth: 0,
    padding: ui.gap.large,
    gap: ui.gap.large,
    borderWidth: 1,
    borderRadius: ui.radius.card,
  },
  heading: { gap: 4 },
  title: { fontSize: ui.type.title, lineHeight: 24, fontWeight: '600', letterSpacing: -0.3 },
  summary: { fontSize: ui.type.label, lineHeight: 21 },
});
