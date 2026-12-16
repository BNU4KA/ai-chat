import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { PrepStep, PrepStepKind } from '@ai-chat/contracts';
import { Pressable, Text } from './locale-ui';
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
  onUse?: (title: string) => void;
}

export function PrepSteps({ steps, disabled = false, timed = true, onUse }: PrepStepsProps) {
  const { colors: c } = useTheme();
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
        const body = (
          <>
            <Text style={[styles.kind, { color: c.muted }]}>{KIND_LABEL[step.kind]}</Text>
            <Text translate={false} style={{ color: c.text }}>{step.title}</Text>
            <Text translate={false} style={{ color: c.muted }}>{step.why}</Text>
            {timed && step.kind === 'daily_task' && (
              <Text translate={left !== 0} style={{ color: c.text }}>{left === 0 ? 'Time is up' : clock(left)}</Text>
            )}
          </>
        );
        const card = [styles.card, { borderColor: c.border, backgroundColor: c.raised, opacity: disabled ? 0.6 : 1 }];
        if (!onUse) return <View key={`${step.kind}:${step.title}`} style={card}>{body}</View>;
        return (
          <Pressable
            key={`${step.kind}:${step.title}`}
            accessibilityRole="button"
            accessibilityLabel="Use this step"
            disabled={disabled}
            onPress={() => onUse(step.title)}
            style={card}
          >
            {body}
          </Pressable>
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
  card: { borderWidth: 1, borderRadius: 12, padding: 12, gap: 4 },
  kind: { fontSize: 12, fontWeight: '600' },
});
