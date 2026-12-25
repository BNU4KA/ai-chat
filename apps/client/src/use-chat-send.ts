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
import type { ComposerDraft } from './use-chat-drafts';
import { dismissKeyboardOnNative, type ChatNavigation } from './use-chat-navigation';
import type { Message, Run, FileRecord } from './types';
type MessagePage = { data: Message[]; next_cursor?: string | null };

export function useChatSend(
  nav: ChatNavigation,
  composer: ComposerDraft,
  options: {
    pendingSettings: RefObject<number>;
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
  const sentKeys = useRef(new Map<string, string>());
  const pending = useRef<{ body: string; key: string; clientId: string } | null>(null);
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
      offline() ||
      pendingSettings.current ||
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
    setBusy(true);
    setError(null);
    dismissKeyboardOnNative();

    const draftSlotId = activeId ?? 'home';
    const attachmentSlot = id ?? draftSlotId;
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
    try {
      targetId ??= await ensureChat();
      const messageKey = ['messages', targetId] as const;
      const runsKey = ['runs', targetId] as const;
      await Promise.all([
        cache.cancelQueries({ queryKey: messageKey, exact: true }),
        cache.cancelQueries({ queryKey: runsKey, exact: true }),
      ]);
      for (const local of outgoingLocal) {
        const file = await uploadPicked(local, targetId);
        uploadedIds.push(file.id);
        cache.setQueryData(['files', targetId], (old: FileRecord[] | undefined) => [
          file,
          ...(old ?? []).filter((item) => item.id !== file.id),
        ]);
      }
      const fileIds = [...outgoingFiles, ...uploadedIds];
      await waitFilesReady(targetId, fileIds);
      const prepBody = prepSnapshot === undefined ? prep : prepSnapshot;
      const body = JSON.stringify({
        targetId,
        text: outgoingText,
        file_ids: fileIds,
        widget_action: toolAction,
        prep: prepBody,
      });
      if (pending.current?.body !== body)
        pending.current = { body, key: Crypto.randomUUID(), clientId: Crypto.randomUUID() };
      const saved = pending.current;
      const { message, run } = await api<{ message: Message; run: Run }>(
        `/v1/conversations/${targetId}/messages`,
        json(
          'POST',
          {
            client_message_id: saved.clientId,
            text: outgoingText,
            file_ids: fileIds,
            widget_action: toolAction,
            ...(prepBody ? { prep: prepBody } : {}),
          },
          undefined,
          saved.key,
        ),
      );
      pending.current = null;
      await Promise.all([
        cache.cancelQueries({ queryKey: messageKey, exact: true }),
        cache.cancelQueries({ queryKey: runsKey, exact: true }),
      ]);
      if (navigation.current === epoch) awaitingDraft.current = run.id;
      sentKeys.current.set(message.id, user.id);
      sentKeys.current.set(run.assistant_message_id, assistant.id);
      const queued: Message = {
        ...assistant,
        id: run.assistant_message_id,
        conversation_id: targetId,
        run_id: run.id,
        seq: String(BigInt(message.seq) + 1n),
        created_at: run.created_at,
      };
      cache.setQueryData<InfiniteData<MessagePage, string | null>>(messageKey, (old) => {
        const [tail, ...earlier] = old?.pages ?? [];
        const data = [...(tail?.data ?? [])];
        for (const row of [message, queued]) {
          if (!data.some((item) => item.id === row.id)) data.push(row);
        }
        data.sort((a, b) => (BigInt(a.seq) < BigInt(b.seq) ? -1 : 1));
        return { pages: [{ ...tail, data }, ...earlier], pageParams: old?.pageParams ?? [null] };
      });
      cache.setQueryData(runsKey, (old: Run[] | undefined) => [
        old?.find((item) => item.id === run.id) ?? run,
        ...(old ?? []).filter((item) => item.id !== run.id),
      ]);
      setOptimisticSend(null);
      const originalDraftHidden =
        navigation.current === epoch || draftSlot.current !== draftSlotId || !draftRef.current;
      if (!overridden && draftOwner) {
        if (originalDraftHidden && readComposerDraft(draftOwner, draftSlotId) === outgoingText)
          writeComposerDraft(draftOwner, draftSlotId, '');
        writeRetryAttachments(draftOwner, attachmentSlot);
      }
      if (!activeId && navigation.current === epoch) {
        setActiveId(targetId);
        if (Platform.OS === 'web' && typeof window !== 'undefined') {
          window.history.replaceState(null, '', `/chat/${targetId}`);
        }
      }
      void cache.invalidateQueries({ queryKey: messageKey });
      void cache.invalidateQueries({ queryKey: ['conversations'] });
      return true;
    } catch (e) {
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
