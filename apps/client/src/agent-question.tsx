import { ui } from './ui-tokens';
import { useRef, useState, useSyncExternalStore } from 'react';
import { ScrollView, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useKeyboardState } from 'react-native-keyboard-controller';
import { useQueryClient } from '@tanstack/react-query';
import { api, json } from './api';
import { useLocale } from './locale';
import { Pressable, Text } from './locale-ui';
import { useTheme } from './theme';
import type { AgentQuestionItem } from './types';
import { Panel, Button, Copy, ErrorNotice, Field } from './ui';

type Choice = { kind: 'option'; index: number } | { kind: 'custom'; text: string };

function customText(choice: Choice | undefined): string {
  return choice?.kind === 'custom' ? choice.text : '';
}

function subscribeViewport(update: () => void) {
  const viewport = typeof window !== 'undefined' && window.visualViewport;
  if (!viewport) return () => {};
  viewport.addEventListener('resize', update);
  return () => viewport.removeEventListener('resize', update);
}
const viewportHeight = () =>
  typeof window === 'undefined' ? undefined : window.visualViewport?.height;

// Shown above the composer. Questions are asked one at a time; the answers are sent together at the end.
export function AgentQuestionDock({ question }: { question: AgentQuestionItem }) {
  const { t } = useLocale();
  const cache = useQueryClient();
  const { colors: c } = useTheme();
  const [step, setStep] = useState(0);
  const [choices, setChoices] = useState<Record<string, Choice | undefined>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const submitting = useRef(false);
  const windowSize = useWindowDimensions();
  const inset = useSafeAreaInsets();
  const keyboard = useKeyboardState((state) => state.height);
  const viewport = useSyncExternalStore(subscribeViewport, viewportHeight, () => undefined);
  // On web the visual viewport already excludes the keyboard. Leave room for
  // the chat header and a single-line composer below the answer controls.
  const available = (viewport ?? windowSize.height - keyboard) - inset.top - inset.bottom;
  const maxHeight = Math.max(136, available - 144);
  const total = question.questions.length;
  const item = question.questions[Math.min(step, total - 1)]!;
  const choice = choices[item.id];
  const answeredCurrent =
    choice?.kind === 'option' || (choice?.kind === 'custom' && choice.text.trim().length > 0);
  const last = step >= total - 1;

  async function send(body: unknown) {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError(null);
    try {
      await api(`/v1/questions/${question.id}/answer`, json('POST', body));
      await cache.invalidateQueries({ queryKey: ['run'] });
      await cache.invalidateQueries({ queryKey: ['messages'] });
    } catch (e) {
      setError(e);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  function submit() {
    void send({
      answers: question.questions.map((entry) => {
        const picked = choices[entry.id];
        if (picked?.kind === 'option') return { question_id: entry.id, option_index: picked.index };
        return { question_id: entry.id, custom_text: customText(picked).trim() };
      }),
    });
  }

  return (
    <Panel
      style={{ maxHeight }}
      testID="agent-question-dock"
      accessibilityLabel={t('Question from the assistant')}
    >
      <ScrollView
        key={item.id}
        testID="agent-question-scroll"
        keyboardShouldPersistTaps="handled"
        nestedScrollEnabled
        style={{ flexGrow: 0, flexShrink: 1 }}
        contentContainerStyle={{ gap: ui.gap.medium }}
      >
        <View
          style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
        >
          <Copy small muted>
            {item.options.length
              ? 'The assistant needs your choice'
              : 'The assistant needs your input'}
          </Copy>
          <Text style={{ fontSize: ui.type.caption, color: c.muted }}>
            {Math.min(step + 1, total)} / {total}
          </Text>
        </View>
        <Text
          translate={false}
          style={{ fontSize: ui.type.label, fontWeight: '600', color: c.text }}
        >
          {item.text}
        </Text>
        {item.options.map((option, index) => {
          const selected = choice?.kind === 'option' && choice.index === index;
          return (
            <Pressable
              key={index}
              testID="agent-question-option"
              accessibilityRole="radio"
              aria-checked={selected}
              accessibilityState={{ checked: selected, disabled: busy }}
              accessibilityLabel={option.label}
              disabled={busy}
              onPress={() =>
                setChoices((old) => ({ ...old, [item.id]: { kind: 'option', index } }))
              }
              style={({ hovered, pressed }) => ({
                minHeight: ui.target,
                paddingHorizontal: 12,
                borderRadius: ui.radius.row,
                borderWidth: 1,
                borderColor: selected ? c.info : c.border,
                backgroundColor: selected
                  ? c.infoSoft
                  : hovered || pressed
                    ? c.hover
                    : 'transparent',
                justifyContent: 'center',
              })}
            >
              <Text translate={false} style={{ fontSize: ui.type.action, color: c.text }}>
                {option.label}
              </Text>
              {option.description ? (
                <Text translate={false} style={{ fontSize: ui.type.caption, color: c.muted }}>
                  {option.description}
                </Text>
              ) : null}
            </Pressable>
          );
        })}
        {item.allow_custom && (
          <Field
            accessibilityLabel={`Your own answer to ${item.text}`}
            placeholder={item.options.length ? 'Or write your own answer' : 'Your answer'}
            value={customText(choice)}
            onChangeText={(text) =>
              setChoices((old) => ({ ...old, [item.id]: { kind: 'custom', text } }))
            }
            editable={!busy}
            maxLength={1000}
          />
        )}
        <ErrorNotice error={error} />
      </ScrollView>
      <View style={{ flexDirection: 'row', gap: 8, justifyContent: 'flex-end' }}>
        <Button secondary disabled={busy} onPress={() => void send({ skip: true })}>
          Skip
        </Button>
        {last ? (
          <Button
            disabled={busy || question.questions.some((entry) => !isAnswered(choices[entry.id]))}
            onPress={submit}
          >
            Answer
          </Button>
        ) : (
          <Button disabled={busy || !answeredCurrent} onPress={() => setStep((value) => value + 1)}>
            Next
          </Button>
        )}
      </View>
    </Panel>
  );
}

function isAnswered(choice: Choice | undefined): boolean {
  return choice?.kind === 'option' || (choice?.kind === 'custom' && choice.text.trim().length > 0);
}
