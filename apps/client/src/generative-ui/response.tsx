import { WidgetMap } from '../deferred-features';
import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { hideModelSuffix, uiDocumentSchema, widgetMarkdown } from '@ai-chat/contracts';
import { useAuth } from '../auth';
import { Copy } from '../ui';
import { CodeBlock, Markdown } from '../markdown';
import { StreamingMarkdown } from '../streaming-markdown';
import { WidgetCodeEditor } from './code-editor';
import { WidgetDiagram } from './diagrams/diagram';
import { WidgetFileTree } from './file-tree';
import { ImageGallery } from './image-gallery';
import { InteractiveWidget } from './interactive-widget';

interface ResponseProps {
  text: string;
  ui: unknown;
  pending: boolean;
  scope?: string;
  actionsEnabled?: boolean;
  onCitation?: (id: string) => void;
}

export function GenerativeResponse({
  text,
  ui,
  pending,
  scope,
  actionsEnabled,
  onCitation,
}: ResponseProps) {
  const ownerId = useAuth().session?.user.id;
  const [conversationId, messageId] = scope?.split(':') ?? [];
  const document = useMemo(() => ui == null ? undefined : uiDocumentSchema.safeParse(ui).data, [ui]);
  const blocks = document?.blocks.filter(block => block.type !== 'unavailable') ?? [
    { type: 'markdown', id: 'markdown-0', props: { text } } as const,
  ];

  if (!blocks.length) {
    const saved = hideModelSuffix(text).replace(/^Interactive block unavailable\.$/gm, '').trim();
    if (saved) return <Copy translate={false}>{saved}</Copy>;
    return pending ? null : <Copy muted>This answer could not be displayed. Please retry your message.</Copy>;
  }
  return (
    <View style={styles.blocks}>
      {blocks.map((block, index) => {
        if (block.type === 'markdown') {
          const streaming = pending && index === blocks.length - 1;
          return (
            <StreamingMarkdown
              key={block.id}
              text={hideModelSuffix(block.props.text)}
              streaming={streaming}
              revealImmediately={index < blocks.length - 1}
              onCitation={onCitation}
            />
          );
        }
        if (block.type === 'interactive') {
          return (
            <InteractiveWidget
              key={`${ownerId ?? ''}:${scope ?? ''}:${block.id}`}
              spec={block.props}
              ownerId={ownerId}
              storageSlot={scope ? `${scope}:${block.id}` : undefined}
              actionScope={
                actionsEnabled && !pending && ownerId && conversationId && messageId
                  ? { conversationId, messageId, blockId: block.id }
                  : undefined
              }
            />
          );
        }
        if (block.type === 'map') {
          const prior = blocks[index - 1];
          return (
            <WidgetMap
              key={block.id}
              spec={block.props}
              priorText={prior?.type === 'markdown' ? prior.props.text : ''}
            />
          );
        }
        if (block.type === 'diagram') return <WidgetDiagram key={block.id} spec={block.props} />;
        if (block.type === 'image_gallery') {
          return (
            <ImageGallery
              key={`${ownerId ?? ''}:${messageId ?? ''}:${block.id}`}
              id={block.props.gallery_id}
              title={block.props.title}
              owner={ownerId}
              message={messageId}
            />
          );
        }
        return (
          <View key={block.id} testID={`generative-ui-${block.type}`}>
            {block.type === 'developer' ? (
              block.props.kind === 'editor' ? (
                <WidgetCodeEditor
                  key={`${ownerId ?? ''}:${scope ?? ''}`}
                  source={block.props.source}
                />
              ) : (
                <CodeBlock
                  language={block.props.kind}
                  content={block.props.source}
                  preserveWhitespace
                />
              )
            ) : block.type === 'file_tree' ? (
              <WidgetFileTree
                key={`${ownerId ?? ''}:${scope ?? ''}`}
                entries={block.props.entries}
              />
            ) : (
              <Markdown
                text={widgetMarkdown(block)}
                generatedTable={block.type === 'comparison_table'}
              />
            )}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({ blocks: { gap: 8 } });
