import { useCallback, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { api } from './api';
import type { FileRecord } from './types';
import type { ComposerDraft } from './use-chat-drafts';
import type { ChatNavigation } from './use-chat-navigation';
import { readRetryAttachments, writeRetryAttachments } from './composer-drafts';
import { pickedFromBrowserFile } from './upload-allow';
import { pickFile, pickFromCamera, pickFromLibrary, uploadPicked } from './upload';

export function useChatAttachments(
  nav: ChatNavigation,
  composer: ComposerDraft,
  setError: (error: unknown) => void,
  setDialog: (value: 'attach') => void,
) {
  const { navigation, activeId, id, ensureChat } = nav;
  const { owner, draftSlot, selectedFiles, setSelectedFiles, localFiles, setLocalFiles } = composer;
  const cache = useQueryClient();
  const [uploading, setUploading] = useState(false);
  async function waitFilesReady(chatId: string, fileIds: string[]) {
    if (!fileIds.length) return;
    const deadline = Date.now() + 90_000;
    while (Date.now() < deadline) {
      const fresh = await api<FileRecord[]>(`/v1/conversations/${chatId}/files`);
      cache.setQueryData(['files', chatId], fresh);
      const failed = fileIds.find(
        (fileId) => fresh.find((file) => file.id === fileId)?.status === 'failed',
      );
      if (failed) throw new Error('Could not read file');
      if (
        fileIds.every((fileId) =>
          fresh.some((file) => file.id === fileId && file.status === 'ready'),
        )
      )
        return;
      await new Promise((resolve) => setTimeout(resolve, 800));
    }
    throw new Error('Wait until every attachment is ready');
  }

  async function upload(picked?: File, source: 'file' | 'camera' | 'library' = 'file') {
    const epoch = navigation.current;
    setUploading(true);
    setError(null);
    try {
      const chosen = picked
        ? pickedFromBrowserFile(picked)
        : source === 'camera'
          ? await pickFromCamera()
          : source === 'library'
            ? await pickFromLibrary()
            : await pickFile();
      if (!chosen || epoch !== navigation.current) return;
      if (selectedFiles.length + localFiles.length >= 5) return;
      const chatId = await ensureChat();
      if (epoch !== navigation.current) return;
      const file = await uploadPicked(chosen, chatId);
      if (epoch !== navigation.current) return;
      setSelectedFiles((old) => [...old, file.id]);
      cache.setQueryData(['files', chatId], (old: FileRecord[] | undefined) => [
        file,
        ...(old ?? []).filter((item) => item.id !== file.id),
      ]);
      await cache.invalidateQueries({ queryKey: ['files', chatId] });
      if (
        epoch === navigation.current &&
        !activeId &&
        Platform.OS === 'web' &&
        typeof window !== 'undefined'
      ) {
        window.history.replaceState(null, '', `/chat/${chatId}`);
      }
    } catch (e) {
      if (epoch === navigation.current) setError(e);
    } finally {
      setUploading(false);
    }
  }

  const uploadRef = useRef(upload);
  uploadRef.current = upload;
  const onPasteFile = useCallback((file: File) => {
    void uploadRef.current(file);
  }, []);
  const onAttachPress = useCallback(() => {
    if (Platform.OS === 'web') {
      void uploadRef.current();
      return;
    }
    setDialog('attach');
  }, []);
  const attachment = useRef<'camera' | 'library' | 'file' | null>(null);
  const launchAttachment = () => {
    const source = attachment.current;
    attachment.current = null;
    if (source) void uploadRef.current(undefined, source);
  };
  const onDropFiles = useCallback(
    (files: File[]) => {
      void (async () => {
        const epoch = navigation.current;
        let left = 5 - selectedFiles.length - localFiles.length;
        for (const file of files) {
          if (left <= 0 || epoch !== navigation.current) break;
          await uploadRef.current(file);
          left -= 1;
        }
      })();
    },
    [localFiles.length, selectedFiles.length],
  );
  const removeAttachment = useCallback(
    (key: string) => {
      setSelectedFiles((previous) => previous.filter((fileId) => fileId !== key));
      setLocalFiles((previous) => previous.filter((file) => file.key !== key));
      if (!owner) return;
      for (const slot of new Set([draftSlot.current, id ?? draftSlot.current])) {
        const saved = readRetryAttachments(owner, slot);
        if (saved)
          writeRetryAttachments(owner, slot, {
            selected: saved.selected.filter((fileId) => fileId !== key),
            local: saved.local.filter((file) => file.key !== key),
          });
      }
    },
    [id, owner],
  );

  return {
    uploading,
    waitFilesReady,
    onPasteFile,
    onAttachPress,
    attachment,
    launchAttachment,
    onDropFiles,
    removeAttachment,
  };
}
