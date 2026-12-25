import { StyleSheet, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { ImageGeneration } from './image-generation';
import { ThinkingSkeleton } from './fool-spinner';
import { GenerativeResponse } from './generative-ui/response';
import { useTheme } from './theme';
import { runQuery } from './use-run';
import type { Snapshot } from './types';
import type { UiDocument } from '@ai-chat/contracts';

export interface LiveMessageContentProps {
  runId: string | null;
  scope: string;
  text: string;
  ui?: UiDocument;
  pending: boolean;
  actionsEnabled?: boolean;
  onCitation?: (id: string) => void;
}

const selectMessage = (snapshot: Snapshot) => ({
  ...snapshot.assistant_message,
  generating:
    snapshot.run.status === 'running' &&
    snapshot.tool_calls.some(
      (tool) => tool.name === 'generate_image' && ['pending', 'executing'].includes(tool.status),
    ),
});

export function LiveMessageContent({
  runId,
  scope,
  text,
  ui,
  pending,
  actionsEnabled,
  onCitation,
}: LiveMessageContentProps) {
  const { colors: c } = useTheme();
  const live = useQuery({
    ...runQuery(runId ?? undefined),
    enabled: false,
    select: selectMessage,
  }).data;
  const content = pending ? live?.content || text : text;
  const document = pending ? (live?.ui ?? ui) : ui;

  const generating = pending && live?.generating;
  if (!content && !document && generating) return <ImageGeneration />;
  if (!content && !document) return pending ? <ThinkingSkeleton /> : null;
  return (
    <View style={styles.content}>
      <GenerativeResponse
        text={content}
        ui={document}
        pending={pending}
        scope={scope}
        actionsEnabled={actionsEnabled}
        onCitation={onCitation}
      />
      {generating ? (
        <ImageGeneration />
      ) : (
        pending && (
          <View testID="streaming-cursor" style={[styles.cursor, { backgroundColor: c.text }]} />
        )
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  content: { gap: 6 },
  cursor: { width: 10, height: 10, borderRadius: 5 },
});
