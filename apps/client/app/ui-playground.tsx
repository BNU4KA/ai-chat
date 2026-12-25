import { SafeAreaView } from 'react-native-safe-area-context';
import { useCallback, useMemo, useState } from 'react';
import { Redirect } from 'expo-router';
import { ScrollView, StyleSheet } from 'react-native';
import type { UiDocument, WidgetSpec } from '@ai-chat/contracts';
import {
  activityCharts,
  architecture,
  bookingForm,
  calculator,
  checklist,
  costScatter,
  draftForm,
  handover,
  planComparison,
  quiz,
  releaseGuide,
  sequence,
  simulator,
} from '../src/generative-ui/examples';
import { InteractiveWidget } from '../src/generative-ui/interactive-widget';
import { GenerativeResponse } from '../src/generative-ui/response';
import { WidgetActions } from '../src/generative-ui/widget-action';
import { useTheme } from '../src/theme';
import { Copy } from '../src/ui';

const reviewDemo: WidgetSpec = {
  title: 'Reviewed actions',
  summary: 'Preview an answer or a draft. The playground never contacts a provider.',
  state: [{ key: 'note', type: 'text', initial: '', maxLength: 80 }],
  nodes: [
    { id: 'note_input', type: 'text_input', label: 'Demo note', key: 'note' },
    {
      id: 'form',
      type: 'submit',
      label: 'Review demo note',
      prompt: 'Summarize this note',
      fields: ['note'],
    },
    {
      id: 'draft',
      type: 'create_mail_draft',
      args: {
        to: [{ address: 'demo@example.test' }],
        subject: 'Demo',
        body_text: 'This example stays in the playground.',
      },
    },
  ],
};
const reviewScope = { conversationId: 'playground', messageId: 'demo', blockId: 'review' };

const demo: UiDocument = {
  version: 1,
  blocks: [
    { id: 'markdown-0', type: 'markdown', props: { text: '# Generative UI playground' } },
    ...[calculator, simulator, quiz, checklist].map((props, index) => ({
      id: `widget-${index}`,
      type: 'interactive' as const,
      props,
    })),
    { id: 'widget-plans', type: 'interactive', props: planComparison },
    { id: 'widget-scatter', type: 'interactive', props: costScatter },
    { id: 'widget-activity', type: 'interactive', props: activityCharts },
    { id: 'widget-guide', type: 'interactive', props: releaseGuide },
    { id: 'widget-brief', type: 'interactive', props: draftForm },
    { id: 'widget-booking', type: 'interactive', props: bookingForm },
    { id: 'widget-handover', type: 'interactive', props: handover },
    {
      id: 'widget-4',
      type: 'comparison_table',
      props: { headers: ['Input', 'Output'], rows: [['Quantity', 'Cost']] },
    },
    {
      id: 'widget-5',
      type: 'code',
      props: { language: 'js', source: 'const total = quantity * price;' },
    },
    { id: 'widget-6', type: 'unavailable', props: {} },
    {
      id: 'gallery-unavailable',
      type: 'image_gallery',
      props: { title: 'Image gallery (no provider in playground)', gallery_id: null },
    },
    {
      id: 'developer-json',
      type: 'developer',
      props: {
        kind: 'json',
        source: '{\n  "status": "ready",\n  "ports": [\n    80,\n    443\n  ]\n}',
      },
    },
    {
      id: 'developer-diff',
      type: 'developer',
      props: {
        kind: 'diff',
        source:
          '--- a/config.sql\n+++ b/config.sql\n@@ -1,2 +1,2 @@\n--- Old comment\n-timeout = 5\n+++ New value\n+timeout = 10',
      },
    },
    {
      id: 'developer-terminal',
      type: 'developer',
      props: { kind: 'terminal', source: 'Example output:\n12 checks passed\n<ready> \n\n' },
    },
    {
      id: 'developer-editor',
      type: 'developer',
      props: { kind: 'editor', source: 'const timeout = 5;' },
    },
    {
      id: 'developer-tree',
      type: 'file_tree',
      props: {
        entries: [
          { id: 'src', kind: 'directory', name: 'src' },
          { id: 'readme', kind: 'file', name: 'README.md' },
          { id: 'server', parent: 'src', kind: 'directory', name: 'server' },
          { id: 'assets', parent: 'src', kind: 'directory', name: 'assets' },
          { id: 'router', parent: 'server', kind: 'file', name: 'router.ts' },
        ],
      },
    },
    ...[
      architecture,
      sequence,
      ...(['flow', 'tree', 'state', 'network'] as const).map((kind) => ({
        ...architecture,
        title: `${kind} example`,
        kind,
      })),
    ].map((props, index) => ({ id: `diagram-${index}`, type: 'diagram' as const, props })),
    {
      id: 'diagram-vector',
      type: 'diagram',
      props: {
        kind: 'vector',
        title: 'Mountain sunrise',
        description: 'The sun rises behind two peaks above a horizontal trail.',
        width: 240,
        height: 128,
        shapes: [
          { type: 'rect', x: 8, y: 8, width: 224, height: 112, tone: 'neutral' },
          { type: 'circle', x: 152, y: 43, radius: 21, tone: 'info' },
          {
            type: 'polygon',
            points: [
              { x: 32, y: 94 },
              { x: 94, y: 37 },
              { x: 156, y: 94 },
            ],
            tone: 'accent',
          },
          {
            type: 'polygon',
            points: [
              { x: 113, y: 94 },
              { x: 170, y: 55 },
              { x: 209, y: 94 },
            ],
            tone: 'success',
          },
          { type: 'line', from: { x: 32, y: 104 }, to: { x: 209, y: 104 }, tone: 'accent' },
        ],
      },
    },
  ],
};

export default function UiPlayground() {
  const { colors } = useTheme();
  const [reviewed, setReviewed] = useState(false);
  const submit = useCallback(async () => {
    setReviewed(true);
    return true;
  }, []);
  const actions = useMemo(() => ({ disabled: false, submit }), [submit]);
  if (!__DEV__) return <Redirect href="/" />;
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
      <ScrollView
        style={{ backgroundColor: colors.background }}
        contentContainerStyle={styles.content}
      >
        <GenerativeResponse text="" ui={demo} pending={false} />
        <WidgetActions.Provider value={actions}>
          <InteractiveWidget spec={reviewDemo} actionScope={reviewScope} />
          {reviewed && <Copy>Demo confirmed locally. No request was sent.</Copy>}
        </WidgetActions.Provider>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  content: { width: '100%', maxWidth: 720, alignSelf: 'center', padding: 18 },
});
