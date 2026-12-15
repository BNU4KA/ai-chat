import { createContext, useCallback, useContext, useRef, useState, type ComponentRef } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { type WidgetActionRef, type WidgetNode } from '@ai-chat/contracts';
import { Text, type Pressable } from '../locale-ui';
import { useTheme } from '../theme';
import { Button, Copy } from '../ui';

export interface WidgetActionScope {
  conversationId: string;
  messageId: string;
  blockId: string;
}

export const WidgetActions = createContext<{
  disabled: boolean;
  textError?: string;
  submit: (conversationId: string, text: string, action?: WidgetActionRef) => Promise<boolean>;
} | null>(null);

interface WidgetActionProps {
  node: Extract<WidgetNode, { type: 'submit' | 'create_mail_draft' }>;
  scope?: WidgetActionScope;
  text?: string;
}

export function WidgetAction({ node, scope, text }: WidgetActionProps) {
  const [preview, setPreview] = useState<string>();
  const reviewRef = useRef<ComponentRef<typeof Pressable>>(null);
  const handler = useContext(WidgetActions);
  const { colors } = useTheme();
  const textColor = { color: colors.text };
  const draft = node.type === 'create_mail_draft';
  const textError = draft ? undefined : handler?.textError;
  const review = useCallback(
    () => setPreview(node.type === 'create_mail_draft' ? JSON.stringify(node.args, null, 2) : text),
    [node, text],
  );
  const cancel = useCallback(() => {
    setPreview(undefined);
    const target = reviewRef.current;
    if (Platform.select({ web: true }) && target && 'focus' in target && typeof target.focus === 'function')
      target.focus();
  }, []);
  const confirm = useCallback(async () => {
    if (!handler || handler.disabled || textError || !scope || preview === undefined) return;
    const action = draft
      ? { message_id: scope.messageId, block_id: scope.blockId, action_id: node.id }
      : undefined;
    if (await handler.submit(scope.conversationId, draft ? '' : preview, action)) setPreview(undefined);
  }, [handler, scope, preview, draft, node.id, textError]);

  if (!scope || !handler) return null;
  return (
    <View style={styles.review}>
      <Button
        ref={reviewRef}
        secondary
        expanded={preview !== undefined}
        disabled={handler.disabled || (!draft && !text)}
        onPress={review}
      >
        {draft ? (
          'Review Gmail draft'
        ) : (
          <Text translate={false} style={textColor}>
            {node.label}
          </Text>
        )}
      </Button>
      {preview !== undefined && (
        <>
          <Copy small muted>
            {draft
              ? 'Review these values. The draft is created only after you approve the Gmail action.'
              : textError ?? 'This message will be saved in the conversation and sent to the model.'}
          </Copy>
          <Text
            selectable
            translate={false}
            accessibilityLiveRegion="polite"
            style={[styles.preview, textColor]}
          >
            {preview}
          </Text>
          <View style={styles.buttons}>
            <Button secondary onPress={cancel}>
              Cancel
            </Button>
            <Button disabled={handler.disabled || !!textError} onPress={confirm}>
              {draft ? 'Request Gmail approval' : 'Send message'}
            </Button>
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  review: { gap: 8 },
  preview: { fontSize: 15, lineHeight: 23 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
