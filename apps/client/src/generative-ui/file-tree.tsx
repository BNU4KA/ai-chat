import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../typography';
import { fileTreeRows, type UiWidget } from '@ai-chat/contracts';
import { useTheme } from '../theme';

type FileTreeProps = Extract<UiWidget, { type: 'file_tree' }>['props'];

export function WidgetFileTree({ entries }: FileTreeProps) {
  const { colors } = useTheme();
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const toggle = useCallback((id: string) => {
    setExpanded((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);
  const parents = new Set(entries.map(({ parent }) => parent));
  const textColor = { color: colors.text };
  return (
    <View style={[styles.tree, { borderColor: colors.border }]}>
      <Text accessibilityRole="header" style={[styles.title, textColor]}>
        File tree
      </Text>
      {fileTreeRows(entries, expanded).map(({ entry, depth }) => {
        const indent = { marginStart: depth * 12 };
        if (entry.kind === 'file' || !parents.has(entry.id)) {
          return (
            <Text
              key={entry.id}
              accessibilityLabel={
                entry.kind === 'directory' ? `${entry.name}, empty directory` : undefined
              }
              selectable
              style={[styles.file, indent, textColor]}
            >
              {entry.kind === 'directory' ? `${entry.name}/` : entry.name}
            </Text>
          );
        }
        const open = expanded.has(entry.id);
        const onPress = () => toggle(entry.id);
        return (
          <Pressable
            key={entry.id}
            accessibilityRole="button"
            accessibilityLabel={entry.name}
            aria-expanded={open}
            onPress={onPress}
            style={[styles.directory, indent]}
          >
            <Text aria-hidden style={{ color: colors.muted }}>
              {open ? '▾' : '▸'}
            </Text>
            <Text style={[styles.name, textColor]}>{entry.name}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  tree: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 10, padding: 10 },
  title: { fontWeight: '600', marginBottom: 4 },
  file: { paddingVertical: 6, paddingStart: 18 },
  directory: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6 },
  name: { flexShrink: 1, minWidth: 0 },
});
