import { StyleSheet, View } from 'react-native';
import { Text } from '../../typography';
import { useTheme } from '../../theme';
import { ui } from '../../ui-tokens';
import type { diagramOutline } from './layout';

type Rows = NonNullable<ReturnType<typeof diagramOutline>>;

interface OutlineProps {
  rows: Rows;
  labels: ReadonlyMap<string, string>;
  width: number;
}

export function DiagramOutline({ rows, labels, width }: OutlineProps) {
  const { colors } = useTheme();
  const root = rows[0];

  // A single three-level tree can group siblings without hiding any edge.
  if (
    root &&
    rows.slice(1).every((row) => row.depth === 1 || row.depth === 2) &&
    rows.some((row) => row.depth === 2)
  ) {
    const groups: { branch: Rows[number]; children: Rows }[] = [];
    for (const row of rows.slice(1)) {
      if (row.depth === 1) groups.push({ branch: row, children: [] });
      else groups.at(-1)?.children.push(row);
    }
    const columns = Math.max(1, Math.min(groups.length, Math.floor((width + 12) / 210)));
    return (
      <View testID="diagram-outline">
        <View style={[styles.root, { backgroundColor: colors.infoSoft }]}>
          <Text selectable style={[styles.heading, { color: colors.text }]}>
            {labels.get(root.id)}
          </Text>
        </View>
        <View style={[styles.stem, { backgroundColor: colors.subtle }]} />
        <View testID="diagram-branches" style={styles.branches}>
          {groups.map(({ branch, children }) => (
            <View
              key={branch.id}
              style={[
                styles.branch,
                {
                  width: Math.floor((width - (columns - 1) * 12) / columns),
                  backgroundColor: colors.raised,
                },
              ]}
            >
              {!!branch.relation && (
                <Text style={{ color: colors.muted, fontSize: 13 }}>{branch.relation}</Text>
              )}
              <Text selectable style={[styles.heading, { color: colors.text }]}>
                {labels.get(branch.id)}
              </Text>
              {children.map((child) => (
                <View key={child.id} style={[styles.child, { borderColor: colors.border }]}>
                  {!!child.relation && (
                    <Text style={{ color: colors.muted, fontSize: 13 }}>{child.relation}</Text>
                  )}
                  <Text
                    selectable
                    style={{ color: colors.text, fontSize: ui.type.label, lineHeight: 20 }}
                  >
                    {labels.get(child.id)}
                  </Text>
                </View>
              ))}
            </View>
          ))}
        </View>
      </View>
    );
  }
  return (
    <View testID="diagram-outline" style={{ gap: 6 }}>
      {rows.map(({ id, depth, relation }) => (
        <View
          key={id}
          style={{
            marginLeft: Math.min(depth * 14, 70),
            flexDirection: 'row',
            alignItems: 'center',
          }}
        >
          {depth > 0 && <Text style={{ color: colors.muted, width: 22 }}>↳</Text>}
          <View
            style={{
              flex: 1,
              padding: 10,
              borderRadius: ui.radius.row,
              borderWidth: 1,
              borderColor: depth ? colors.border : colors.info,
              backgroundColor: depth ? colors.raised : colors.infoSoft,
            }}
          >
            {!!relation && <Text style={{ color: colors.muted, fontSize: 13 }}>{relation}</Text>}
            <Text selectable style={{ color: colors.text, fontSize: 15, fontWeight: '600' }}>
              {labels.get(id)}
            </Text>
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { padding: 10, alignItems: 'center', borderRadius: ui.radius.row },
  stem: { alignSelf: 'center', width: 1, height: 14 },
  branches: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: ui.gap.medium,
    justifyContent: 'center',
  },
  branch: { padding: ui.gap.medium, borderRadius: ui.radius.row, gap: 4 },
  heading: { fontSize: ui.type.label, fontWeight: '600', lineHeight: 20 },
  child: { borderLeftWidth: 2, paddingLeft: 10, marginLeft: 3 },
});
