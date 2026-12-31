import { accountScope } from './account-scope';
import { offline } from './connection';
import { useRef, type RefObject, type Dispatch, type SetStateAction } from 'react';
import { Platform } from 'react-native';
import { useQueryClient, type InfiniteData } from '@tanstack/react-query';
import * as Crypto from 'expo-crypto';
import type { PrepSnapshot, WidgetActionRef } from '@ai-chat/contracts';
import { api, json } from './api';
import { haptic } from './motion';
import { uploadPicked } from './upload';
import { readComposerDraft, writeComposerDraft, writeRetryAttachments } from './composer-drafts';
import { beginPendingSend, finishPendingSend, hasPendingSend, isSendRejected } from './pending-sends';
import type { ComposerDraft } from './use-chat-drafts';
import { dismissKeyboardOnNative, type ChatNavigation } from './use-chat-navigation';
import type { Conversation, Message, Run, FileRecord } from './types';
type MessagePage = { data: Message[]; next_cursor?: string | null };

export function useChatSend(
  nav: ChatNavigation,
  composer: ComposerDraft,
  options: {
    pendingSettings: RefObject<Set<string>>;
    version?: number;
    running: boolean;
    uploading: boolean;
    signedIn: boolean;
    configured: boolean;
    modelReady: boolean;
    widgetModelError?: string;
    setBusy: (busy: boolean) => void;
    setError: (e: unknown) => void;
    prep: PrepSnapshot | null;
    setPrep: Dispatch<SetStateAction<PrepSnapshot | null>>;
    stickRef: RefObject<boolean>;
    setAtBottom: (value: boolean) => void;
    setComposerExpanded: (value: boolean) => void;
    waitFilesReady: (chat: string, ids: string[]) => Promise<void>;
    awaitingDraft: RefObject<string | null>;
  },
) {
  const cache = useQueryClient();
  const { id, activeId, navigation, setActiveId, setOptimisticSend, ensureChat } = nav;
  const {
    owner: draftOwner,
    draftSlot,
    draftRef,
    setDraft,
    submittedSlot,
    selectedFiles,
    setSelectedFiles,
    localFiles,
    setLocalFiles,
  } = composer;
  const {
    pendingSettings,
    running,
    uploading,
    signedIn,
    configured,
    modelReady,
    widgetModelError,
    setBusy,
    setError,
    prep,
    setPrep,
    stickRef,
    setAtBottom,
    setComposerExpanded,
    waitFilesReady,
    awaitingDraft,
  } = options;
  const { signal } = accountScope();
  const sentKeys = useRef(new Map<string, string>());
  const sending = useRef(false);
  async function send(
    override?: string,
    widget?: { conversationId: string; action?: WidgetActionRef },
    prepSnapshot?: PrepSnapshot | null,
  ) {
    const overridden = override !== undefined;
    const toolAction = widget?.action;
    const outgoingText = override ?? draftRef.current;
    const outgoingFiles = overridden ? [] : selectedFiles;
    const outgoingLocal = overridden ? [] : localFiles;
    if (
      signal.aborted ||
      !draftOwner ||
      offline() ||
      (id && pendingSettings.current.has(id)) ||
      sending.current ||
      running ||
      uploading ||
      (widget && (!signedIn || widget.conversationId !== activeId)) ||
      !configured ||
      (!widget && !modelReady) ||
      (widget && !toolAction && widgetModelError) ||
      (!toolAction && !outgoingText.trim() && !outgoingFiles.length && !outgoingLocal.length)
    )
      return false;
    sending.current = true;
    nav.clearMessageTarget();
    setBusy(true);
    setError(null);
    dismissKeyboardOnNative();

    let draftSlotId = activeId ?? 'home';
    let attachmentSlot = id ?? draftSlotId;
    const epoch = navigation.current;
    haptic();
    const optimisticId = Crypto.randomUUID();
    const user: Message = {
      id: optimisticId,
      conversation_id: id ?? '',
      run_id: null,
      seq: '0',
      role: 'user',
      content: outgoingText,
      status: 'pending',
      file_ids: outgoingFiles,
      created_at: new Date().toISOString(),
    };
    const assistant: Message = {
      ...user,
      id: `${optimisticId}:assistant`,
      role: 'assistant',
      content: '',
      file_ids: [],
    };
    setPrep((current) => (current ? { ...current, steps: [] } : null));
    setOptimisticSend({ navigation: epoch, usesDraft: !overridden, user, assistant });
    stickRef.current = true;
    setAtBottom(true);
    if (!overridden) {
      submittedSlot.current = draftSlotId;
      if (draftOwner) {
        writeComposerDraft(draftOwner, draftSlotId, outgoingText);
        writeRetryAttachments(draftOwner, attachmentSlot, {
          selected: outgoingFiles,
          local: outgoingLocal,
        });
      }
      setDraft('');
      setSelectedFiles([]);
      setLocalFiles([]);
      setComposerExpanded(false);
    }
    const uploadedIds: string[] = [];
    let targetId = widget?.conversationId ?? id;
    let pendingKey: string | undefined;
    try {
      targetId ??= await ensureChat();
      const version = options.version ?? cache.getQueryData<Conversation>(['conversation', targetId])?.version;
      const messageKey = ['messages', targetId] as const;
      const runsKey = ['runs', targetId] as const;
      await Promise.all([
        cache.cancelQueries({ queryKey: messageKey, exact: true }),
        cache.cancelQueries({ queryKey: runsKey, exact: true }),
      ]);
      if (signal.aborted) return false;
      for (const local of outgoingLocal) {
        const file = await uploadPicked(local, targetId, signal);
        uploadedIds.push(file.id);
        cache.setQueryData(['files', targetId], (old: FileRecord[] | undefined) => [
          file,
          ...(old ?? []).filter((item) => item.id !== file.id),
        ]);
      }
      const fileIds = [...outgoingFiles, ...uploadedIds];
      await waitFilesReady(targetId, fileIds);
      if (signal.aborted) return false;
      const saved = await beginPendingSend(
        draftOwner,
        targetId,
        {
          kind: widget ? 'widget' : overridden ? 'shortcut' : 'draft',
          text: outgoingText,
          fileIds,
          action: toolAction,
          prep: prepSnapshot === undefined ? prep : prepSnapshot,
        },
        signal,
      );
      if (signal.aborted) return false;
      pendingKey = saved.key;
      // Reloading during the first POST must reopen the allocated chat, not
      // allocate another conversation and send the home draft a second time.
      if (!activeId && navigation.current === epoch) {
        if (!overridden) {
          submittedSlot.current = targetId;
          writeComposerDraft(draftOwner, targetId, outgoingText);
          writeComposerDraft(draftOwner, 'home', '');
          if (attachmentSlot !== targetId) writeRetryAttachments(draftOwner, attachmentSlot);
          draftSlotId = attachmentSlot = targetId;
        }
        setActiveId(targetId);
        if (Platform.OS === 'web' && typeof window !== 'undefined') {
          window.history.replaceState(null, '', `/chat/${targetId}`);
        }
      }
      if (!overridden)
        writeRetryAttachments(draftOwner, attachmentSlot, { selected: saved.fileIds, local: [] });
      const { message, run } = await api<{ message: Message; run: Run }>(
        `/v1/conversations/${targetId}/messages`,
        json(
          'POST',
          {
            client_message_id: saved.clientId,
            text: outgoingText,
            file_ids: saved.fileIds,
            widget_action: toolAction,
            ...(saved.prep ? { prep: saved.prep } : {}),
          },
          version,
          saved.key,
        ),
      );
      if (signal.aborted || !hasPendingSend(draftOwner, saved.key)) return false;
      await Promise.all([
        cache.cancelQueries({ queryKey: messageKey, exact: true }),
        cache.cancelQueries({ queryKey: runsKey, exact: true }),
      ]);
      if (signal.aborted || !hasPendingSend(draftOwner, saved.key)) return false;
      finishPendingSend(draftOwner, saved.key);
      const tail = cache.getQueryData<InfiniteData<MessagePage>>(messageKey)?.pages[0]?.data.at(-1);
      const answerSeq = BigInt(message.seq) + 1n;
      if (tail && BigInt(tail.seq) > answerSeq) {
        // A replayed acknowledgement can predate the current branch or turn.
        // Never insert it into the newest page or promote its run.
        void cache.invalidateQueries({ queryKey: runsKey });
      } else {
        if (navigation.current === epoch) awaitingDraft.current = run.id;
        sentKeys.current.set(message.id, user.id);
        sentKeys.current.set(run.assistant_message_id, assistant.id);
        const queued: Message = {
          ...assistant,
          id: run.assistant_message_id,
          user_message_id: run.user_message_id,
          conversation_id: targetId,
          run_id: run.id,
          seq: String(answerSeq),
          created_at: run.created_at,
        };
        cache.setQueryData<InfiniteData<MessagePage, string | null>>(messageKey, (old) => {
          const [current, ...earlier] = old?.pages ?? [];
          const data = [...(current?.data ?? [])];
          for (const row of [message, queued]) {
            if (!data.some((item) => item.id === row.id)) data.push(row);
          }
          data.sort((a, b) => (BigInt(a.seq) < BigInt(b.seq) ? -1 : 1));
          return { pages: [{ ...current, data }, ...earlier], pageParams: old?.pageParams ?? [null] };
        });
        cache.setQueryData(runsKey, (old: Run[] | undefined) => [
          old?.find((item) => item.id === run.id) ?? run,
          ...(old ?? []).filter((item) => item.id !== run.id),
        ]);
      }
      setOptimisticSend(null);
      const originalDraftHidden =
        navigation.current === epoch || draftSlot.current !== draftSlotId || !draftRef.current;
      if (!overridden && draftOwner) {
        if (originalDraftHidden && readComposerDraft(draftOwner, draftSlotId) === outgoingText)
          writeComposerDraft(draftOwner, draftSlotId, '');
        writeRetryAttachments(draftOwner, attachmentSlot);
      }
      void cache.invalidateQueries({ queryKey: messageKey });
      void cache.invalidateQueries({ queryKey: ['conversations'] });
      return true;
    } catch (e) {
      if (signal.aborted || (pendingKey && !hasPendingSend(draftOwner, pendingKey))) return false;
      if (targetId && e instanceof Error && 'code' in e && e.code === 'VERSION_CONFLICT')
        void cache.invalidateQueries({ queryKey: ['conversation', targetId] });
      if (pendingKey && isSendRejected(e)) finishPendingSend(draftOwner, pendingKey);
      setOptimisticSend(null);
      if (!overridden) {
        const selected = [...outgoingFiles, ...uploadedIds];
        const local = outgoingLocal.slice(uploadedIds.length);
        const restoreSlot =
          draftSlotId === 'home' && navigation.current !== epoch
            ? (targetId ?? draftSlotId)
            : draftSlotId;
        if (draftOwner) {
          if (attachmentSlot !== restoreSlot) writeRetryAttachments(draftOwner, attachmentSlot);
          writeRetryAttachments(draftOwner, restoreSlot, { selected, local });
          if (!readComposerDraft(draftOwner, restoreSlot))
            writeComposerDraft(draftOwner, restoreSlot, outgoingText);
          if (
            restoreSlot !== draftSlotId &&
            (draftSlot.current !== draftSlotId || !draftRef.current) &&
            readComposerDraft(draftOwner, draftSlotId) === outgoingText
          )
            writeComposerDraft(draftOwner, draftSlotId, '');
        }
        if (
          draftSlot.current === restoreSlot &&
          (restoreSlot !== 'home' || navigation.current === epoch)
        ) {
          if (!draftRef.current) setDraft(outgoingText);
          setSelectedFiles((old) => [...new Set([...selected, ...old])]);
          setLocalFiles((old) => [...local, ...old]);
        }
      }
      if (navigation.current === epoch) {
        setError(e);
      }
      return false;
    } finally {
      submittedSlot.current = null;
      setBusy(false);
      sending.current = false;
    }
  }

  return { send, sentKeys };
}
