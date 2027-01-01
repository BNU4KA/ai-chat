import type { InfiniteData, QueryClient } from '@tanstack/react-query';
import type { Conversation, DocumentDraft, FileRecord, Snapshot } from './types';

type Page = { data: Conversation[]; next_cursor?: string | null };

export function forgetConversation(cache: QueryClient, id: string) {
  const files = cache.getQueryData<FileRecord[]>(['files', id]) ?? [];
  const fileIds = new Set(files.map((file) => file.id));
  const owned = new Set([
    'conversation',
    'messages',
    'message-context',
    'runs',
    'files',
    'document-drafts',
    'share-files',
    'context-advice',
  ]);
  cache.removeQueries({
    predicate: ({ queryKey: [kind, key], state }) => {
      if (owned.has(String(kind))) return key === id;
      if (kind === 'run' || kind === 'evidence')
        return (state.data as Snapshot | undefined)?.run.conversation_id === id;
      if (kind === 'document-draft')
        return (state.data as DocumentDraft | undefined)?.conversation_id === id;
      if (kind === 'attachment-preview') return fileIds.has(String(key));
      return kind === 'search-chats-modal' || kind === 'search-messages-modal';
    },
  });
  const without = (items: Conversation[]) => items.filter((item) => item.id !== id);
  cache.setQueryData<Conversation[]>(
    ['conversations', 'pinned'],
    (items) => items && without(items),
  );
  cache.setQueryData<InfiniteData<Page>>(
    ['conversations', ''],
    (list) =>
      list && {
        ...list,
        pages: list.pages.map((page) => ({ ...page, data: without(page.data) })),
      },
  );
}

function updateLists(cache: QueryClient, merge: (item: Conversation) => Conversation) {
  cache.setQueryData<Conversation[]>(['conversations', 'pinned'], (items) => items?.map(merge));
  cache.setQueryData<InfiniteData<Page>>(['conversations', ''], (list) => list && {
    ...list, pages: list.pages.map((page) => ({ ...page, data: page.data.map(merge) })),
  });
}

// A seen acknowledgment can arrive after a title or settings change. Only
// copy its activity flag and keep newer conversation versions intact.
export function updateSeenActivity(cache: QueryClient, seen: Conversation) {
  updateLists(cache, (item) =>
    item.id === seen.id && item.version <= seen.version && item.activity !== seen.activity
      ? { ...item, activity: seen.activity } : item);
}

export function updateFirstTitle(cache: QueryClient, fresh: Conversation, fallback: string) {
  updateLists(cache, (item) =>
    item.id === fresh.id && item.version <= fresh.version && item.title === fallback
      ? { ...item, title: fresh.title } : item);
}
