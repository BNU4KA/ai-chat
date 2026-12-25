import { ui, cardFrame } from './ui-tokens';
import { View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { api } from './api';
import { Pressable, Text } from './locale-ui';
import { useTheme } from './theme';
import { Button, Copy, ErrorNotice } from './ui';
import type { DocumentDraft } from './types';

export function DocumentDrafts({
  conversationId,
  onOpen,
}: {
  conversationId: string;
  onOpen: (draftId: string) => void;
}) {
  const { colors: c } = useTheme();
  const list = useQuery({
    queryKey: ['document-drafts', conversationId],
    queryFn: () => api<DocumentDraft[]>(`/v1/conversations/${conversationId}/document-drafts`),
  });
  const drafts = list.data ?? [];
  return (
    <View style={{ gap: 10 }}>
      {!drafts.length && list.isSuccess && (
        <Copy muted>When the assistant drafts a Word or PDF file, it appears here for review.</Copy>
      )}
      {list.isPending && <Copy muted>Loading…</Copy>}
      {list.isError && <>
        <ErrorNotice error={list.error} />
        <Button secondary disabled={list.isFetching} onPress={() => void list.refetch()}>Try again</Button>
      </>}
      {drafts.map((item) => (
        <Pressable
          key={item.id}
          accessibilityRole="button"
          accessibilityLabel={`Open draft ${item.title}`}
          onPress={() => onOpen(item.id)}
          style={({ hovered, pressed }) => ({
            ...cardFrame,
            minHeight: ui.target,
            borderColor: c.border,
            backgroundColor: pressed || hovered ? c.hover : c.raised,
            gap: 4,
          })}
        >
          <Text translate={false} style={{ fontSize: ui.type.label, fontWeight: '600', color: c.text }}>{item.title}</Text>
          <Text style={{ fontSize: ui.type.caption, color: c.muted }}>
            {item.format.toUpperCase()} · {item.status === 'created' ? 'File created' : 'Draft'}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}
