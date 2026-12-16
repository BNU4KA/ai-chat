import { useCallback, useMemo } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import {
  emptyPrep,
  focusPrepTopic,
  movePrepTopic,
  removePrepTopic,
  type PrepSnapshot,
  type PrepStatus,
  type PrepStep,
} from '@ai-chat/contracts';
import { Pressable, Text } from './locale-ui';
import { PrepSteps } from './prep-steps';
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
  onAttempt: (step: PrepStep, answer: string) => void;
}

export function PrepPanel({
  snapshot,
  busy,
  onChange,
  onEnterCheck,
  onExitCheck,
  onClose,
  onAttempt,
}: PrepPanelProps) {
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
  const focus = useCallback(
    (id: string) => {
      if (!snapshot) return;
      onChange(focusPrepTopic(snapshot, id));
    },
    [onChange, snapshot],
  );
  const toggleSteps = useCallback(
    (enabled: boolean) => onChange({ ...value, stepsEnabled: enabled, steps: enabled ? value.steps : [] }),
    [onChange, value],
  );
  const checking = value.mode === 'check';
  return (
    <View style={[styles.panel, { backgroundColor: c.background }]}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: c.text }]}>Progress</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Close progress" onPress={onClose} style={styles.close}>
          <Text style={{ color: c.muted }}>Close</Text>
        </Pressable>
      </View>
      <View style={styles.modes}>
        <Pressable
          accessibilityRole="switch"
          accessibilityLabel="Next steps"
          accessibilityState={{ checked: value.stepsEnabled }}
          disabled={busy}
          onPress={() => toggleSteps(!value.stepsEnabled)}
          style={[
            styles.chip,
            {
              borderColor: value.stepsEnabled ? c.info : c.border,
              backgroundColor: value.stepsEnabled ? c.infoSoft : c.raised,
              opacity: busy ? 0.5 : 1,
            },
          ]}
        >
          <View style={[styles.dot, { backgroundColor: value.stepsEnabled ? c.info : c.subtle }]} />
          <Text style={{ color: c.text }}>Next steps</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={checking ? 'Exit check' : 'Start check'}
          disabled={!checking && (busy || (!value.goal && value.topics.length === 0))}
          onPress={checking ? onExitCheck : onEnterCheck}
          style={[
            styles.chip,
            styles.chipGrow,
            {
              borderColor: checking ? c.info : c.border,
              backgroundColor: checking ? c.infoSoft : c.raised,
              opacity: busy && !checking ? 0.5 : 1,
            },
          ]}
        >
          <Text style={{ color: checking ? c.info : c.text }}>{checking ? 'Exit check' : 'Start check'}</Text>
        </Pressable>
      </View>
      {checking && value.criteria.length > 0 && (
        <View style={styles.criteria}>
          {value.criteria.map((item) => (
            <View key={item} style={[styles.criterion, { backgroundColor: c.raised }]}>
              <Text style={{ color: c.muted, fontSize: 12 }}>{item}</Text>
            </View>
          ))}
        </View>
      )}
      {value.goal ? (
        <Text translate={false} numberOfLines={2} style={[styles.goal, { color: c.muted }]}>{value.goal}</Text>
      ) : null}
      <View style={[styles.note, { borderColor: c.info, backgroundColor: c.raised }]}>
        {value.summary ? (
          <Text translate={false} style={[styles.summary, { color: c.text }]}>{value.summary}</Text>
        ) : (
          <Text style={[styles.summary, { color: c.muted }]}>The plan appears when you set a goal in the chat.</Text>
        )}
      </View>
      <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
        {value.topics.map((topic, index) => {
          const current = topic.id === currentId;
          return (
            <View
              key={topic.id}
              style={[
                styles.topic,
                {
                  borderColor: current ? c.info : c.border,
                  backgroundColor: current ? c.infoSoft : c.raised,
                  opacity: busy ? 0.7 : 1,
                },
              ]}
            >
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={current ? 'Current' : 'Make current'}
                disabled={busy || current}
                onPress={() => focus(topic.id)}
                style={styles.topicTop}
              >
                <Text translate={false} style={[styles.topicTitle, { color: c.text }]}>{topic.title}</Text>
                <Text style={[styles.status, { color: current ? c.info : topic.status === 'mastered' ? c.success : c.muted }]}>
                  {current ? 'Current' : STATUS_LABEL[topic.status]}
                </Text>
              </Pressable>
              <View style={[styles.track, { backgroundColor: c.border }]}>
                <View style={[styles.fill, { width: `${topic.mastery}%`, backgroundColor: current ? c.info : c.success }]} />
              </View>
              <Text style={{ color: c.muted, fontSize: 12 }}>
                {'Level '}
                <Text translate={false} style={{ color: c.muted, fontSize: 12 }}>{String(topic.mastery)}</Text>
              </Text>
              {current && value.stepsEnabled && value.steps.length > 0 && (
                <PrepSteps steps={value.steps} disabled={busy} timed={false} onAttempt={onAttempt} />
              )}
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
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { flex: 1, paddingHorizontal: 12, paddingBottom: 24, gap: 10 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 36 },
  title: { fontSize: 16, fontWeight: '600' },
  close: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 4 },
  modes: { flexDirection: 'row', gap: 8 },
  chip: {
    minHeight: 36,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  chipGrow: { flex: 1 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  criteria: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  criterion: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 4 },
  goal: { fontSize: 13, lineHeight: 18 },
  note: { borderLeftWidth: 2, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10 },
  summary: { fontSize: 14, lineHeight: 20 },
  list: { flex: 1 },
  listContent: { gap: 8, paddingBottom: 96 },
  topic: { borderWidth: 1, borderRadius: 16, padding: 12, gap: 8 },
  topicTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 },
  topicTitle: { flex: 1, fontSize: 15, fontWeight: '600', lineHeight: 20 },
  status: { fontSize: 12, fontWeight: '600' },
  track: { height: 4, borderRadius: 2, overflow: 'hidden' },
  fill: { height: 4, borderRadius: 2 },
  topicActions: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-end' },
  iconButton: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
});
