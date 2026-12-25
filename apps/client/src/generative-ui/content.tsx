import type { CSSProperties } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { Text } from '../typography';
import type { WidgetNode } from '@ai-chat/contracts';
import { useTheme } from '../theme';

interface ContentProps {
  node: Extract<WidgetNode, { type: 'text' | 'rich_text' | 'list' | 'divider' | 'badge' }>;
}

const web = Platform.select({ web: true, default: false });
const headingProps = Platform.select({ web: { 'aria-level': 3 } });
const webListStyle: CSSProperties = {
  margin: 0,
  paddingInlineStart: 24,
  lineHeight: 1.55,
  overflowWrap: 'anywhere',
};

export function WidgetContent({ node }: ContentProps) {
  const { colors } = useTheme();
  const textColor = { color: colors.text };
  switch (node.type) {
    case 'text': {
      const { appearance } = node;
      return (
        <Text
          accessibilityRole={appearance === 'heading' ? 'header' : undefined}
          {...(appearance === 'heading' ? headingProps : undefined)}
          style={[
            textColor,
            appearance === 'heading' && styles.heading,
            appearance === 'quote' && [styles.quote, { borderColor: colors.border }],
            appearance === 'caption' && [styles.caption, { color: colors.muted }],
          ]}
        >
          {node.text}
        </Text>
      );
    }
    case 'rich_text':
      return (
        <Text style={textColor}>
          {node.spans.map(({ text, emphasis }, index) => (
            <Text key={index} style={emphasis && styles[emphasis]}>
              {text}
            </Text>
          ))}
        </Text>
      );
    case 'list':
      if (web) {
        const List = node.ordered ? 'ol' : 'ul';
        const listStyle = { ...webListStyle, color: colors.text };
        return (
          <List style={listStyle}>
            {node.items.map((item, index) => (
              <li key={index}>{item}</li>
            ))}
          </List>
        );
      }
      return (
        <View role="list" style={styles.list}>
          {node.items.map((item, index) => (
            <View key={index} role="listitem" style={styles.item}>
              <Text aria-hidden={!node.ordered} style={textColor}>
                {node.ordered ? `${index + 1}.` : '•'}
              </Text>
              <Text style={[styles.itemText, textColor]}>{item}</Text>
            </View>
          ))}
        </View>
      );
    case 'divider':
      return <View aria-hidden style={[styles.divider, { backgroundColor: colors.border }]} />;
    case 'badge': {
      const tone = node.tone ?? 'neutral';
      const mark = {
        neutral: colors.muted,
        info: colors.info,
        success: colors.success,
        warning: colors.danger,
      };
      return (
        <View
          style={[styles.badge, { borderColor: colors.border, backgroundColor: colors.control }]}
        >
          <View aria-hidden style={[styles.badgeMark, { backgroundColor: mark[tone] }]} />
          <Text style={[styles.badgeLabel, textColor]}>{node.label}</Text>
        </View>
      );
    }
  }
}

const styles = StyleSheet.create({
  heading: { fontSize: 17, fontWeight: '600' },
  quote: { borderStartWidth: 3, paddingStart: 10, fontStyle: 'italic' },
  caption: { fontSize: 12 },
  strong: { fontWeight: '700' },
  italic: { fontStyle: 'italic' },
  code: { fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }) },
  list: { gap: 5 },
  item: { flexDirection: 'row', gap: 8 },
  itemText: { flex: 1, minWidth: 0 },
  divider: { height: StyleSheet.hairlineWidth },
  badge: {
    alignSelf: 'flex-start',
    maxWidth: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 16,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  badgeMark: { width: 7, height: 7, borderRadius: 4, flexShrink: 0 },
  badgeLabel: { fontWeight: '600', flexShrink: 1, minWidth: 0 },
});
