import { useCallback, useMemo } from 'react';
import { ScrollView, StyleSheet, Switch, View } from 'react-native';
import {
  emptyPrep,
  movePrepTopic,
  removePrepTopic,
  type PrepSnapshot,
  type PrepStatus,
} from '@ai-chat/contracts';
import { Pressable, Text } from './locale-ui';
import { useTheme } from './theme';

export const PREP_PANEL_WIDTH = 300;

const STATUS_LABEL: Record<PrepStatus, string> = {
  not_started: 'Not started',
  in_progress: 'In progress',
  mastered: 'Mastered',
};

interface PrepPanelProps {
  snapshot: PrepSnapshot | null;
  busy: boolean;
  onChange: (snapshot: PrepSnapshot) => void;
  onEnterCheck: () => void;
  onExitCheck: () => void;
  onClose: () => void;
}

export function PrepPanel({ snapshot, busy, onChange, onEnterCheck, onExitCheck, onClose }: PrepPanelProps) {
  const { colors: c } = useTheme();
  const value = snapshot ?? emptyPrep();
  const currentId = useMemo(
    () => value.topics.find((topic) => topic.status === 'in_progress')?.id,
    [value.topics],
  );
  const move = useCallback(
    (index: number, direction: -1 | 1) => {
      if (!snapshot) return;
      onChange(movePrepTopic(snapshot, index, direction));
    },
    [onChange, snapshot],
  );
  const remove = useCallback(
    (id: string) => {
      if (!snapshot) return;
      onChange(removePrepTopic(snapshot, id));
    },
    [onChange, snapshot],
  );
  const toggleSteps = useCallback(
    (enabled: boolean) => onChange({ ...value, stepsEnabled: enabled, steps: enabled ? value.steps : [] }),
    [onChange, value],
  );
  return (
    <View style={[styles.panel, { backgroundColor: c.background, borderColor: c.border }]}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: c.text }]}>Progress</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Close progress" onPress={onClose} style={styles.close}>
          <Text style={{ color: c.muted }}>Close</Text>
        </Pressable>
      </View>
      <View style={styles.switchRow}>
        <Text style={{ color: c.text, flex: 1 }}>Next steps</Text>
        <Switch
          accessibilityLabel="Next steps"
          disabled={busy}
          value={value.stepsEnabled}
          onValueChange={toggleSteps}
        />
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={value.mode === 'check' ? 'Exit check' : 'Start check'}
        disabled={value.mode !== 'check' && (busy || (!value.goal && value.topics.length === 0))}
        onPress={value.mode === 'check' ? onExitCheck : onEnterCheck}
        style={[styles.check, { borderColor: c.border, backgroundColor: c.raised, opacity: busy ? 0.5 : 1 }]}
      >
        <Text style={{ color: c.text }}>{value.mode === 'check' ? 'Exit check' : 'Start check'}</Text>
      </Pressable>
      {value.mode === 'check' && value.criteria.length > 0 && (
        <View style={styles.criteria}>
          {value.criteria.map((item) => (
            <Text key={item} style={{ color: c.muted, fontSize: 12 }}>{item}</Text>
          ))}
        </View>
      )}
      <Text style={[styles.section, { color: c.muted }]}>Summary</Text>
      {value.summary ? (
        <Text translate={false} style={[styles.summary, { color: c.text }]}>{value.summary}</Text>
      ) : (
        <Text style={[styles.summary, { color: c.text }]}>The plan appears when you set a goal in the chat.</Text>
      )}
      <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
        {value.topics.map((topic, index) => (
          <View key={topic.id} style={[styles.topic, { borderColor: c.border }]}>
            <View style={styles.topicText}>
              <Text translate={false} style={{ color: c.text }}>{topic.title}</Text>
              <Text style={{ color: c.muted, fontSize: 12 }}>
                {topic.id === currentId ? 'Current' : STATUS_LABEL[topic.status]}
              </Text>
              <Text style={{ color: c.muted, fontSize: 12 }}>
                {'Level '}
                <Text translate={false} style={{ color: c.muted, fontSize: 12 }}>{String(topic.mastery)}</Text>
              </Text>
            </View>
            <View style={styles.topicActions}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Move topic up"
                disabled={busy || index === 0}
                onPress={() => move(index, -1)}
                style={styles.iconButton}
              >
                <Text style={{ color: busy || index === 0 ? c.subtle : c.text }}>↑</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Move topic down"
                disabled={busy || index === value.topics.length - 1}
                onPress={() => move(index, 1)}
                style={styles.iconButton}
              >
                <Text style={{ color: busy || index === value.topics.length - 1 ? c.subtle : c.text }}>↓</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Remove topic"
                disabled={busy}
                onPress={() => remove(topic.id)}
                style={styles.iconButton}
              >
                <Text style={{ color: busy ? c.subtle : c.danger }}>✕</Text>
              </Pressable>
            </View>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { flex: 1, borderLeftWidth: 1, paddingHorizontal: 14, paddingBottom: 24 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 36 },
  title: { fontSize: 16, fontWeight: '600' },
  close: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 4 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 },
  check: { minHeight: 40, borderWidth: 1, borderRadius: 10, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  criteria: { marginTop: 8, gap: 2 },
  section: { fontSize: 12, fontWeight: '600', marginTop: 16, marginBottom: 4 },
  summary: { fontSize: 14, lineHeight: 20 },
  list: { flex: 1, marginTop: 12 },
  listContent: { gap: 8, paddingBottom: 96 },
  topic: { borderWidth: 1, borderRadius: 10, padding: 8, flexDirection: 'row', gap: 8, alignItems: 'center' },
  topicText: { flex: 1, gap: 2 },
  topicActions: { flexDirection: 'row', alignItems: 'center' },
  iconButton: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
});
