import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { Platform, Keyboard } from 'react-native';
import { useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { api, json } from './api';
import { defaultChatModel } from './popular-models';
import { writeComposerDraft, writeRetryAttachments } from './composer-drafts';
import type { Conversation, Message } from './types';
import type { ComposerDraft } from './use-chat-drafts';
type OptimisticSend = { navigation: number; usesDraft: boolean; user: Message; assistant: Message };
type Destination = { id?: string; project?: string; message?: string };

function destination(id: string | undefined, params: Omit<Destination, 'id'>): Destination {
  return id ? { id, message: params.message } : { project: params.project };
}

function webDestination() {
  const { pathname, searchParams } = new URL(window.location.href);
  const chat = pathname.match(/^\/chat\/([^/]+)\/?$/);
  if (!chat && pathname !== '/') return;
  return destination(chat?.[1], {
    message: searchParams.get('message') || undefined,
    project: searchParams.get('project') || undefined,
  });
}
// On web, Keyboard.dismiss blurs the focused input, so taps and scrolls in the thread
// would take focus away from the composer while an answer streams.
export const dismissKeyboardOnNative = () => {
  if (Platform.OS !== 'web') Keyboard.dismiss();
};

export function useChatNavigation(
  routeId: string | undefined,
  params: Omit<Destination, 'id'>,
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
  const [route, setRoute] = useState(() => destination(routeId, params));
  const { id: activeId, message: messageTarget, project } = route;
  const [optimisticSend, setOptimisticSend] = useState<OptimisticSend | null>(null);
  const navigation = useRef(0);
  const creating = useRef<Promise<string> | null>(null);
  const [homeModel, setHomeModel] = useState(defaultChatModel.id);
  const [homeEffort, setHomeEffort] = useState<Conversation['reasoning_effort']>(null);
  const navigate = useCallback((next: Destination) => {
    navigation.current += 1;
    creating.current = null;
    setCreatedChat(null);
    setOptimisticSend(null);
    setRoute(next);
  }, []);
  const { project: initialProject, message: initialMessage } = params;
  useLayoutEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') {
      navigate(destination(routeId, { project: initialProject, message: initialMessage }));
      return;
    }
    // Local sidebar navigation keeps this workspace mounted. The router's
    // initial params may therefore differ from the current history entry.
    const onPop = () => {
      const next = webDestination();
      if (next) navigate(next);
    };
    onPop();
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [routeId, initialMessage, initialProject, navigate]);
  const clearMessageTarget = useCallback(() => {
    if (!activeId || !messageTarget) return;
    setRoute((current) =>
      current.id === activeId && current.message === messageTarget ? { id: activeId } : current,
    );
    if (Platform.OS === 'web') {
      const current = webDestination();
      if (current?.id === activeId && current.message === messageTarget)
        window.history.replaceState(null, '', `/chat/${activeId}`);
    }
  }, [activeId, messageTarget]);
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
          ...(homeEffort ? { reasoning_effort: homeEffort } : {}),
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
      if (navigation.current === epoch) {
        setCreatedChat(value);
        setHomeEffort(null);
      }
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
    const current = activeId ?? 'home';
    if (owner && current !== 'home' && submittedSlot.current !== current)
      writeComposerDraft(owner, current, draftRef.current);
    if (owner) writeComposerDraft(owner, 'home', '');
    if (owner) writeRetryAttachments(owner, 'home');
    if (fromPull && routeId && Platform.OS !== 'web') {
      navigation.current += 1;
      router.replace({ pathname: '/', params: { transition: 'instant' } });
      return;
    }
    draftSlot.current = 'home';
    setHomeShortReplies(true);
    setHomeEffort(null);
    navigate({});
    setDraft('');
    setSelectedFiles([]);
    setLocalFiles([]);
    setError(null);
    setDrawer(false);
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.history.replaceState(null, '', '/');
    } else if (routeId || project) {
      router.replace('/');
    }
    requestAnimationFrame(() => composerInput.current?.focus());
  }

  function openChat(conversationId: string) {
    if (conversationId === activeId) {
      clearMessageTarget();
      setDrawer(false);
      return;
    }
    navigate({ id: conversationId });
    setError(null);
    setDrawer(false);
    dismissKeyboardOnNative();
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.history.replaceState(null, '', `/chat/${conversationId}`);
    } else if (routeId) {
      router.setParams({ id: conversationId, message: undefined, project: undefined });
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
    setActiveId: (id: string) => setRoute({ id }),
    messageTarget,
    clearMessageTarget,
    ensureChat,
    createChat,
    openChat,
    drawer,
    setDrawer,
    homeModel,
    setHomeModel,
    homeEffort,
    setHomeEffort,
    homeShortReplies,
    setHomeShortReplies,
    homeTools,
    setHomeTools,
  };
}
export type ChatNavigation = ReturnType<typeof useChatNavigation>;
