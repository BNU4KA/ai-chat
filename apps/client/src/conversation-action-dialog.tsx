import { useLayoutEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { accountScope } from './account-scope';
import { api, ApiError, json } from './api';
import { writeComposerDraft, writeRetryAttachments } from './composer-drafts';
import { forgetConversation } from './conversation-cache';
import { Dialog } from './dialog';
import { clearWidgetState } from './generative-ui/persistence';
import { useLocale } from './locale';
import { clearPendingSends } from './pending-sends';
import type { Conversation } from './types';
import { Button, Copy, ErrorNotice, Field } from './ui';

export type ConversationAction = { mode: 'rename' | 'delete'; target: Conversation };

export function ConversationActionDialog({
  action, close, onConflict, onDeleted, saveSettings, saving,
}: {
  action: ConversationAction | null;
  close: () => void;
  onConflict: (error: Error) => void;
  onDeleted: (id: string) => void;
  saving?: boolean;
  saveSettings?: (target: Conversation, update: () => Promise<void>) => Promise<void>;
}) {
  const cache = useQueryClient();
  const { t } = useLocale();
  const [title, setTitle] = useState('');
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const current = useRef(action);
  useLayoutEffect(() => {
    current.current = action;
    setError(undefined);
    setTitle(action?.target.title ?? '');
    return () => { current.current = null; };
  }, [action]);

  async function submit() {
    const { owner, signal } = accountScope();
    if (!action || !owner || saving || pending.current || current.current !== action) return;
    const { mode, target } = action;
    const path = '/v1/conversations/' + target.id;
    pending.current = true;
    setBusy(true);
    setError(undefined);
    try {
      if (mode === 'delete') {
        await api(path, json('DELETE', undefined, target.version));
        if (signal.aborted) return;
        onDeleted(target.id);
        clearWidgetState(owner, target.id);
        clearPendingSends(owner, target.id);
        writeComposerDraft(owner, target.id, '');
        writeRetryAttachments(owner, target.id);
        forgetConversation(cache, target.id);
      } else {
        const rename = async () => {
          signal.throwIfAborted();
          const saved = await api<Conversation>(path, json('PATCH', { title: title.trim() }, target.version));
          if (!signal.aborted) cache.setQueryData(['conversation', target.id], saved);
        };
        // A rename in chat shares the guard used by tools and model changes.
        if (saveSettings) await saveSettings(target, rename);
        else {
          await cache.cancelQueries({ queryKey: ['conversation', target.id] });
          await rename();
        }
      }
      if (signal.aborted) return;
      if (mode === 'delete' || !saveSettings) void cache.invalidateQueries({ queryKey: ['conversations'] });
      for (const kind of ['message-search', 'project-share-chats', 'search-chats-modal'])
        void cache.invalidateQueries({ queryKey: [kind] });
      if (current.current === action) close();
    } catch (e) {
      if (signal.aborted) return;
      if (e instanceof ApiError && e.code === 'VERSION_CONFLICT') {
        void cache.invalidateQueries({ queryKey: ['conversation', target.id] });
        void cache.invalidateQueries({ queryKey: ['conversations'] });
        if (current.current !== action) return;
        close();
        onConflict(mode === 'delete'
          ? new Error(t('This conversation changed. Review it before deleting it.')) : e);
      } else if (current.current === action) setError(e);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  const deleting = action?.mode === 'delete';
  return (
    <Dialog
      title={deleting ? 'Delete conversation?' : 'Rename conversation'}
      visible={!!action}
      close={close}
    >
      {deleting ? (
        <>
          <Copy translate={false}>{action.target.title}</Copy>
          <Copy>
            Tasks will stop and this conversation and its documents will be removed. Private upload
            links may take up to two hours to expire before physical cleanup finishes.
          </Copy>
        </>
      ) : (
        <Field accessibilityLabel="Conversation title" value={title} onChangeText={setTitle} editable={!busy} />
      )}
      <ErrorNotice error={error} />
      <Button danger={deleting} disabled={busy || saving || (!deleting && !title.trim())} onPress={() => void submit()}>
        {deleting ? 'Delete conversation' : 'Save title'}
      </Button>
    </Dialog>
  );
}
