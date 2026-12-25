import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Platform, Keyboard } from 'react-native';
import { useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { api, json } from './api';
import { writeComposerDraft, writeRetryAttachments } from './composer-drafts';
import type { Conversation, Message } from './types';
import type { ComposerDraft } from './use-chat-drafts';
type OptimisticSend = { navigation: number; usesDraft: boolean; user: Message; assistant: Message };
// On web, Keyboard.dismiss blurs the focused input, so taps and scrolls in the thread
// would take focus away from the composer while an answer streams.
export const dismissKeyboardOnNative = () => {
  if (Platform.OS !== 'web') Keyboard.dismiss();
};

export function useChatNavigation(
  routeId: string | undefined,
  project: string | undefined,
  composer: ComposerDraft,
  setError: (e: unknown) => void,
) {
  const {
    owner,
    draftRef,
    draftSlot,
    submittedSlot,
    composerInput,
    setDraft,
    setSelectedFiles,
    setLocalFiles,
  } = composer;
  const [createdChat, setCreatedChat] = useState<Conversation | null>(null);
  const [activeId, setActiveId] = useState<string | undefined>(routeId);
  const [optimisticSend, setOptimisticSend] = useState<OptimisticSend | null>(null);
  const navigation = useRef(0);
  const creating = useRef<Promise<string> | null>(null);
  const [homeModel, setHomeModel] = useState('anthropic/claude-haiku-5.5');
  useLayoutEffect(() => {
    navigation.current += 1;
    creating.current = null;
    setCreatedChat(null);
    setOptimisticSend(null);
    setActiveId(routeId);
  }, [routeId]);
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const onPop = () => {
      navigation.current += 1;
      creating.current = null;
      const match = window.location.pathname.match(/^\/chat\/([^/]+)$/);
      setActiveId(match ? decodeURIComponent(match[1]!) : undefined);
      setCreatedChat(null);
      setOptimisticSend(null);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const id = activeId ?? createdChat?.id;
  const router = useRouter();
  const cache = useQueryClient();
  const [drawer, setDrawer] = useState(false);
  const [homeShortReplies, setHomeShortReplies] = useState(true);
  const [homeTools, setHomeTools] = useState<Conversation['enabled_tools'] | null>(null);
  const currentSend = optimisticSend?.navigation === navigation.current ? optimisticSend : null;
  async function ensureChat() {
    if (id) return id;
    if (creating.current) return creating.current;
    const epoch = navigation.current;
    const request = (async () => {
      const value = await api<Conversation>(
        '/v1/conversations',
        json('POST', {
          model_id: homeModel,
          short_replies: homeShortReplies,
          ...(homeTools ? { enabled_tools: homeTools } : {}),
        }),
      );
      if (project) {
        const attached = await api<Conversation>(
          `/v1/conversations/${value.id}`,
          json('PATCH', { project_id: project }, value.version),
        );
        Object.assign(value, attached);
      }
      cache.setQueryData(['conversation', value.id], value);
      if (navigation.current === epoch) setCreatedChat(value);
      void cache.invalidateQueries({ queryKey: ['conversations'] });
      return value.id;
    })();
    creating.current = request;
    try {
      return await request;
    } catch (e) {
      if (creating.current === request) creating.current = null;
      throw e;
    }
  }

  async function createChat(fromPull = false) {
    navigation.current += 1;
    const current = activeId ?? 'home';
    if (owner && current !== 'home' && submittedSlot.current !== current)
      writeComposerDraft(owner, current, draftRef.current);
    if (owner) writeComposerDraft(owner, 'home', '');
    if (owner) writeRetryAttachments(owner, 'home');
    if (fromPull && routeId && Platform.OS !== 'web') {
      router.replace({ pathname: '/', params: { transition: 'instant' } });
      return;
    }
    draftSlot.current = 'home';
    setHomeShortReplies(true);
    creating.current = null;
    setCreatedChat(null);
    setActiveId(undefined);
    setOptimisticSend(null);
    setDraft('');
    setSelectedFiles([]);
    setLocalFiles([]);
    setError(null);
    setDrawer(false);
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.history.replaceState(null, '', '/');
    } else if (routeId) {
      router.replace('/');
    }
    requestAnimationFrame(() => composerInput.current?.focus());
  }

  function openChat(conversationId: string) {
    if (conversationId === activeId) {
      setDrawer(false);
      return;
    }
    navigation.current += 1;
    creating.current = null;
    setCreatedChat(null);
    setOptimisticSend(null);
    setError(null);
    setDrawer(false);
    dismissKeyboardOnNative();
    setActiveId(conversationId);
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.history.replaceState(null, '', `/chat/${conversationId}`);
    } else if (routeId) {
      router.setParams({ id: conversationId });
    }
  }

  return {
    router,
    id,
    activeId,
    createdChat,
    navigation,
    currentSend,
    setOptimisticSend,
    setActiveId,
    ensureChat,
    createChat,
    openChat,
    drawer,
    setDrawer,
    homeModel,
    setHomeModel,
    homeShortReplies,
    setHomeShortReplies,
    homeTools,
    setHomeTools,
  };
}
export type ChatNavigation = ReturnType<typeof useChatNavigation>;
