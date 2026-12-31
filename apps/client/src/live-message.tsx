import { useMotionPaused } from './motion';
import Animated, { FadeIn } from 'react-native-reanimated';
import { ui as tokens } from './ui-tokens';
import { StyleSheet, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { imageCaption } from './image-caption';
import { Attachment } from './attachment';
import { ActivityLabel } from './fool-spinner';
import { GenerativeResponse } from './generative-ui/response';
import { useTheme } from './theme';
import { runQuery } from './use-run';
import type { FileRecord, Snapshot } from './types';
import type { UiDocument } from '@ai-chat/contracts';

export interface LiveMessageContentProps {
  runId: string | null;
  scope: string;
  fileIds: string[];
  files?: FileRecord[];
  onOpenFile: (id: string) => void;
  text: string;
  ui?: UiDocument;
  pending: boolean;
  actionsEnabled?: boolean;
  onCitation?: (id: string) => void;
}

const selectMessage = (snapshot: Snapshot) => ({
  ...snapshot.assistant_message,
  waiting: ['waiting_input', 'waiting_approval'].includes(snapshot.run.status),
  writingDocument:
    snapshot.run.status === 'running' &&
    snapshot.tool_calls.some(
      (tool) =>
        ['draft_document', 'create_document', 'edit_document'].includes(tool.name) &&
        ['pending', 'executing'].includes(tool.status),
    ),
  images: snapshot.tool_calls.flatMap((tool) => {
    if (tool.name !== 'generate_image' && tool.name !== 'edit_image') return [];
    if (snapshot.run.status === 'running' && ['pending', 'executing'].includes(tool.status))
      return [{ key: tool.id, id: '', generated: true }];
    const result = tool.safe_result as { data?: { file_id?: unknown } } | undefined;
    const id = result?.data?.file_id;
    return tool.status === 'succeeded' && typeof id === 'string'
      ? [{ key: tool.id, id, generated: true }]
      : [];
  }),
});

export function LiveMessageContent({
  files,
  fileIds,
  onOpenFile,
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
  const rawText = pending ? live?.content || text : text;
  const rawUi = pending ? (live?.ui ?? ui) : ui;

  // Only a reply mounted in flight should animate. History uses normal attachments.
  const reduced = useMotionPaused(pending);
  const [startedPending] = useState(pending);
  const images = startedPending ? (live?.images ?? []) : [];
  const attachments = fileIds.map(
    (id) => images.find((image) => image.id === id) ?? { key: id, id, generated: false },
  );
  for (const image of images) {
    if (!image.id || !fileIds.includes(image.id)) attachments.push(image);
  }
  const hasPhoto =
    images.length > 0 ||
    fileIds.some((id) => {
      const file = files?.find((item) => item.id === id);
      return !file || file.detected_mime?.startsWith('image/');
    });
  const content = hasPhoto ? imageCaption(rawText, pending) : rawText;
  let document = rawUi;
  if (hasPhoto && rawUi) {
    const blocks = rawUi.blocks
      .map((block) =>
        block.type === 'markdown'
          ? { ...block, props: { text: imageCaption(block.props.text, pending) } }
          : block,
      )
      .filter((block) => block.type !== 'markdown' || block.props.text);
    document = blocks.length ? { ...rawUi, blocks } : undefined;
  }
  const hasBody = !!content || !!document;
  const thinking = pending && !live?.waiting && !attachments.length;
  if (!hasBody && !attachments.length && !pending) return null;
  const showLabel = thinking && (!hasBody || live?.writingDocument);
  return (
    <View style={styles.content}>
      {hasBody && (
        <Animated.View
          entering={
            startedPending && !reduced ? FadeIn.duration(tokens.motion.feedback) : undefined
          }
        >
          <GenerativeResponse
            text={content}
            ui={document}
            pending={pending}
            scope={scope}
            actionsEnabled={actionsEnabled}
            onCitation={onCitation}
          />
        </Animated.View>
      )}
      {showLabel && (
        <ActivityLabel label={live?.writingDocument ? 'Preparing document…' : 'Thinking'} />
      )}
      {thinking && !showLabel && (
        <View testID="streaming-cursor" style={[styles.cursor, { backgroundColor: c.text }]} />
      )}
      {attachments.map(({ id, key, generated }) => (
        <Attachment
          key={key}
          id={id}
          large
          generated={generated}
          file={files?.find((file) => file.id === id)}
          onOpen={() => onOpenFile(id)}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  content: { gap: 6 },
  cursor: { width: 10, height: 10, borderRadius: 5 },
});
