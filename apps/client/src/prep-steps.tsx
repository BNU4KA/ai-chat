import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { PrepStep, PrepStepKind } from '@ai-chat/contracts';
import { useLocale } from './locale';
import { Pressable, Text, TextInput } from './locale-ui';
import { useTheme } from './theme';

const DAY_MS = 25 * 60 * 1000;

const KIND_LABEL: Record<PrepStepKind, string> = {
  mini_task: 'Mini-task',
  daily_task: 'Task of the day',
  quiz: 'Quiz',
  progress_review: 'Progress review',
};

interface PrepStepsProps {
  steps: PrepStep[];
  disabled?: boolean;
  timed?: boolean;
  onAttempt?: (step: PrepStep, answer: string) => void;
}

export function PrepSteps({ steps, disabled = false, timed = true, onAttempt }: PrepStepsProps) {
  const { colors: c } = useTheme();
  const { t } = useLocale();
  const [open, setOpen] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const daily = timed && steps.some((step) => step.kind === 'daily_task');
  const [now, setNow] = useState(() => Date.now());
  const [started] = useState(() => Date.now());
  useEffect(() => {
    if (!daily) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [daily]);
  const left = Math.max(0, DAY_MS - (now - started));
  return (
    <View style={styles.list} testID="prep-steps">
      {steps.map((step) => {
        const key = `${step.kind}:${step.title}`;
        const expanded = open === key;
        return (
          <View key={key} style={[styles.card, { borderColor: c.border, backgroundColor: c.raised, opacity: disabled ? 0.6 : 1 }]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={KIND_LABEL[step.kind]}
              disabled={disabled || !onAttempt}
              onPress={() => {
                setOpen(expanded ? null : key);
                setDraft('');
              }}
              style={styles.heading}
            >
              <Text style={[styles.kind, { color: c.muted }]}>{KIND_LABEL[step.kind]}</Text>
              <Text translate={false} style={{ color: c.text }}>{step.title}</Text>
              <Text translate={false} style={{ color: c.muted }}>{step.why}</Text>
              {timed && step.kind === 'daily_task' && (
                <Text translate={left !== 0} style={{ color: c.text }}>{left === 0 ? 'Time is up' : clock(left)}</Text>
              )}
            </Pressable>
            {expanded && onAttempt && step.kind === 'quiz' && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Ask with options"
                disabled={disabled}
                onPress={() => onAttempt(step, '')}
                style={[styles.action, { backgroundColor: c.infoSoft }]}
              >
                <Text style={{ color: c.infoText }}>Ask with options</Text>
              </Pressable>
            )}
            {expanded && onAttempt && step.kind !== 'quiz' && (
              <View style={styles.attempt}>
                <TextInput
                  value={draft}
                  onChangeText={setDraft}
                  editable={!disabled}
                  multiline
                  placeholder={t('Your answer')}
                  placeholderTextColor={c.subtle}
                  style={[styles.input, { color: c.text, borderColor: c.border }]}
                />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Check answer"
                  disabled={disabled || !draft.trim()}
                  onPress={() => onAttempt(step, draft.trim())}
                  style={[styles.action, { backgroundColor: c.infoSoft, opacity: draft.trim() ? 1 : 0.5 }]}
                >
                  <Text style={{ color: c.infoText }}>Check answer</Text>
                </Pressable>
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
}

function clock(ms: number): string {
  const total = Math.ceil(ms / 1000);
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

const styles = StyleSheet.create({
  list: { gap: 8, marginTop: 8 },
  card: { borderWidth: 1, borderRadius: 12, padding: 12, gap: 8 },
  heading: { gap: 4 },
  kind: { fontSize: 12, fontWeight: '600' },
  attempt: { gap: 8 },
  input: {
    minHeight: 72,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 15,
    lineHeight: 20,
  },
  action: { minHeight: 36, borderRadius: 999, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
});
