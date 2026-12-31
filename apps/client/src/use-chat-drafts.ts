import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api';
import type { DocumentDraft, Run, Snapshot } from './types';
import { clampDraftPanelWidth } from './draft-panel';
import type { ComposerHandle } from './composer-input';
import {
  readComposerDraft,
  readRetryAttachments,
  flushComposerDrafts,
  draftStorageFailed,
  watchDraftFailures,
  writeComposerDraft,
  type HeldFile,
} from './composer-drafts';
import { consumeDraft } from './draft-transfer';

export function useComposerDraft(routeId: string | undefined, owner: string | undefined) {
  const draftRef = useRef('');
  const draftSlot = useRef(routeId ?? 'home');
  const [localFiles, setLocalFiles] = useState<HeldFile[]>([]);
  const composerInput = useRef<ComposerHandle>(null);
  const setDraft = useCallback((text: string) => {
    draftRef.current = text;
    composerInput.current?.setText(text);
  }, []);
  const submittedSlot = useRef<string | null>(null);
  const [selectedFiles, setSelectedFiles] = useState<string[]>([]);
  const getDraft = useCallback(() => draftRef.current, []);
  const storageFailed = useSyncExternalStore(
    watchDraftFailures,
    () => !!owner && draftStorageFailed(owner, draftSlot.current),
    () => false,
  );
  useEffect(() => {
    if (!owner || typeof document === 'undefined') return;
    const flush = () => flushComposerDrafts(owner);
    const onVisibilityChange = () => {
      if (document.hidden) flush();
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      flush();
    };
  }, [owner]);

  const onComposerText = useCallback(
    (text: string) => {
      if (owner) writeComposerDraft(owner, draftSlot.current, text, true);
    },
    [owner],
  );
  const restore = useCallback(
    (activeId: string | undefined, isLocallyCreated: boolean) => {
      const next = activeId ?? 'home';
      const promoting = draftSlot.current === 'home' && isLocallyCreated;
      if (owner && draftSlot.current !== next && submittedSlot.current !== draftSlot.current)
        writeComposerDraft(owner, draftSlot.current, draftRef.current);
      draftSlot.current = next;
      if (promoting) {
        // A first send already moved the submitted draft to this chat. The
        // visible composer is intentionally empty until the POST settles.
        if (owner && submittedSlot.current !== next) {
          writeComposerDraft(owner, next, draftRef.current);
          writeComposerDraft(owner, 'home', '');
        }
        return false;
      }
      const transferred = owner ? consumeDraft(owner, next) : null;
      if (owner && transferred) writeComposerDraft(owner, next, transferred);
      setDraft(owner ? (transferred ?? readComposerDraft(owner, next)) : '');
      const restored = owner ? readRetryAttachments(owner, next) : undefined;
      setSelectedFiles(restored?.selected ?? []);
      setLocalFiles(restored?.local ?? []);

      return true;
    },
    [owner, setDraft],
  );
  return {
    owner,
    storageFailed,
    draftRef,
    draftSlot,
    submittedSlot,
    composerInput,
    getDraft,
    setDraft,
    onComposerText,
    restore,
    selectedFiles,
    setSelectedFiles,
    localFiles,
    setLocalFiles,
  };
}
export type ComposerDraft = ReturnType<typeof useComposerDraft>;

function draftFromTool(tool: { name: string; safe_result?: unknown }) {
  if (tool.name !== 'draft_document' && tool.name !== 'create_document') return null;
  const data = (
    tool.safe_result as { data?: { draft_id?: unknown; title?: unknown; format?: unknown } } | null
  )?.data;
  if (typeof data?.draft_id !== 'string' || typeof data.title !== 'string') return null;
  return { id: data.draft_id, title: data.title, format: String(data.format ?? 'docx') };
}

export function useChatDrafts(
  id: string | undefined,
  activeId: string | undefined,
  width: number,
  availableWidth: number,
  latest: Run | undefined,
  snapshot: Snapshot | undefined,
  running: boolean,
) {
  const cache = useQueryClient();
  const [workToolsOpen, setWorkToolsOpen] = useState(false);
  const [openDraftId, setOpenDraftId] = useState<string | null>(null);
  const [preferredWidth, setPreferredWidth] = useState<number | null>(null);
  const openDraftWidth = clampDraftPanelWidth(preferredWidth ?? width / 2, availableWidth);
  const setDraftWidth = useCallback((requested: number) => {
    const next = clampDraftPanelWidth(requested, availableWidth);
    if (next) setPreferredWidth(next);
  }, [availableWidth]);
  const openDraft = useCallback((draftId: string) => {
    setWorkToolsOpen(false);
    setOpenDraftId(draftId);
  }, []);
  useEffect(() => {
    setOpenDraftId(null);
    setWorkToolsOpen(false);
  }, [activeId]);
  const documentDrafts = useQuery({
    queryKey: ['document-drafts', id],
    queryFn: () => api<DocumentDraft[]>(`/v1/conversations/${id}/document-drafts`),
    enabled: !!id,
  });
  // The terminal event can arrive before the tool snapshot. Keep watching
  // this run until its draft arrives, without reopening closed or historic drafts.
  const awaitingDraft = useRef<string | null>(null);
  const draftRun = snapshot?.run;
  const latestDraft = snapshot?.tool_calls.map(draftFromTool).find(Boolean);
  useEffect(() => {
    if (latestDraft?.id && id && draftRun?.conversation_id === id)
      void cache.invalidateQueries({ queryKey: ['document-drafts', id] });
  }, [cache, id, latestDraft?.id, draftRun?.conversation_id]);
  useEffect(() => {
    if (!id || !latest || latest.conversation_id !== id) return;
    if (running) awaitingDraft.current = latest.id;
    if (
      awaitingDraft.current !== latest.id ||
      draftRun?.id !== latest.id ||
      draftRun.status !== 'completed'
    )
      return;
    const saved = documentDrafts.data?.find(
      (draft) => draft.assistant_message_id === latest.assistant_message_id,
    );
    const draftId = saved?.id ?? latestDraft?.id;
    if (!draftId) return;
    awaitingDraft.current = null;
    if (saved?.status !== 'created') openDraft(draftId);
  }, [id, latest, running, draftRun, latestDraft?.id, documentDrafts.data, openDraft]);

  const draftsByMessage = new Map<
    string,
    Pick<DocumentDraft, 'id' | 'title' | 'format' | 'status' | 'file_id'>
  >();
  for (const draft of documentDrafts.data ?? []) {
    if (draft.assistant_message_id && !draftsByMessage.has(draft.assistant_message_id))
      draftsByMessage.set(draft.assistant_message_id, draft);
  }
  if (
    latestDraft &&
    draftRun &&
    draftRun.conversation_id === id &&
    !draftsByMessage.has(draftRun.assistant_message_id)
  ) {
    draftsByMessage.set(draftRun.assistant_message_id, {
      ...latestDraft,
      format: latestDraft.format === 'pdf' ? 'pdf' : 'docx',
      status: 'draft',
      file_id: null,
    });
  }

  return {
    workToolsOpen,
    setWorkToolsOpen,
    openDraftId,
    setOpenDraftId,
    openDraftWidth,
    setDraftWidth,
    openDraft,
    awaitingDraft,
    draftsByMessage,
  };
}
