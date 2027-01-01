import { offline, watchConnection } from './connection';
import { ModalPanel } from './modal-panel';
import { GestureDetector } from 'react-native-gesture-handler';
import { PullPreview, useNewChatPull } from './new-chat-pull';
import { ui } from './ui-tokens';
import { ModelList } from './model-list';
import { defaultChatModel } from './popular-models';
import { ComposerInput } from './composer-input';
import { EMPTY_SHAPE, sameShape, type ComposerShape } from './composer-shape';
import { useChatNavigation, dismissKeyboardOnNative } from './use-chat-navigation';
import { useChatAttachments } from './use-chat-attachments';
import { useChatSend } from './use-chat-send';
import { accountScope } from './account-scope';
import { useComposerDraft, useChatDrafts } from './use-chat-drafts';
import { Pressable, Text } from './locale-ui';
import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  Keyboard,
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
  type LayoutChangeEvent,
} from 'react-native';
import { KeyboardStickyView } from 'react-native-keyboard-controller';
import Animated, { FadeInDown, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useThreadScroll } from './use-thread-scroll';
import { initialHistoryRows, MessageHistory } from './message-history';
import { ChatScrollView } from './chat-scroll-view';
import { ImageViewer } from './image-viewer';
import { useFocusEffect, useLocalSearchParams, type Href } from 'expo-router';
import { ChatExtras, RunUsage } from './chat-extras';
import { openSource } from './open-source';
import {
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import * as Crypto from 'expo-crypto';
import {
  ALL_TOOLS,
  emptyPrep,
  requestsPractice,
  isInterviewGoal,
  prepSnapshotSchema,
  truncateCodePoints,
  LIMITS,
  type PrepSnapshot,
  type PrepStep,
  type WidgetActionRef,
} from '@ai-chat/contracts';
import { api, apiEnvelope, ApiError, json } from './api';
import { updateFirstTitle, updateSeenActivity } from './conversation-cache';
import { ConversationActionDialog, type ConversationAction } from './conversation-action-dialog';
import { IconButton } from './icon-button';
import { beginPendingSend, finishPendingSend, isSendRejected } from './pending-sends';
import { useAuth } from './auth';
import { useTheme } from './theme';
import { useLocale } from './locale';
import { useCredential, useCapabilities, useModels, useProfile } from './queries';
import { useRun, activeStatus } from './use-run';
import type { RunEvent } from './stream';
import { Button, Copy, ErrorNotice, Field, Panel } from './ui';
import { ConversationMissing } from './conversation-missing';
import { ReadFailure } from './read-failure';
import { Dialog } from './dialog';
import {
  ConversationSidebar,
  useSidebarMotion,
} from './sidebar';
import { ConversationDrawer } from './conversation-drawer';
import { SearchModal } from './search-modal';
import { SettingsModal, type SettingsTab } from './settings-modal';
import { FocusedWidgetInputs } from './generative-ui/input-focus';
import { WidgetActions } from './generative-ui/widget-action';
import { ApprovalCard } from './approval';
import { runErrorMessage } from './action-copy';
import { AgentQuestionDock } from './agent-question';
import { DraftLink, DraftPanel, type DraftPosition } from './draft-panel';
import { PREP_PANEL_WIDTH, PrepPanel } from './prep-panel';
import { PrepSteps } from './prep-steps';
import { Attachment } from './attachment';
import { attachmentLink } from './attachment-link';
import { ComposerFrame } from './composer-frame';
import { GreetingName } from './greeting-name';
import { ChatThreadSkeleton, FoolSpinner } from './fool-spinner';
import { ToolActivity } from './tool-activity';
import { ChatGptIcon } from './chatgpt-icons';
import { haptic } from './motion';
import { ReasoningEffortButton } from './reasoning-effort';
import { EditingDisabled } from './message-actions';
import { MessageRow } from './message-row';
import { runForTail, visibleThread } from './visible-messages';
import { usePinnedChats } from './pinned-chats';
import type { Conversation, Message, Run, FileRecord, Snapshot } from './types';


const HEADER_HEIGHT = 52;

const THREAD_ENTER = FadeInDown.withInitialValues({ transform: [{ translateY: 6 }] }).duration(180);

const styles = StyleSheet.create({
  column: { flex: 1, position: 'relative' },
  header: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: HEADER_HEIGHT,
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    justifyContent: 'space-between',
    zIndex: 60,
  },
  modelLabel: {
    flexShrink: 1,
    fontSize: ui.type.body,
    lineHeight: 22,
    fontWeight: '600',
  },
  greeting: {
    textAlign: 'center',
    fontWeight: '500',
    letterSpacing: -0.4,
  },
  headerChevron: { flexShrink: 0, marginLeft: 'auto' },
  thread: { gap: 20 },
  composer: { width: '100%', alignSelf: 'center', paddingTop: 4, gap: 8 },
  jump: { position: 'absolute', alignSelf: 'center', zIndex: 15 },
  dock: { position: 'absolute', left: 0, right: 0, bottom: 0, zIndex: 50, paddingTop: 20 },
});

const dismissMode =
  Platform.OS === 'ios' ? 'interactive' : Platform.OS === 'web' ? 'none' : 'on-drag';

const conversationSwitches = [
  { key: 'short_replies', label: 'Short replies', icon: 'summary' },
  { key: 'web', label: 'Web research', icon: 'globe' },
  { key: 'files', label: 'Photos & files', icon: 'paperclip' },
  { key: 'gmail', label: 'Gmail', icon: 'edit' },
  { key: 'calendar', label: 'Google Calendar', icon: 'scheduled' },
] as const;
const KNOWN_TOOLS = new Set<string>(ALL_TOOLS);
const missingConversation = (error: unknown) =>
  error instanceof ApiError && error.status === 404 && error.code === 'NOT_FOUND';
const LANGUAGE_HINT =
  'Respond in the same language as the conversation so far (not the language of this instruction).';

function LocalFileChip({ name, onRemove }: { name: string; onRemove: () => void }) {
  const { colors: c } = useTheme();
  return (
    <View
      style={{
        maxWidth: 240,
        minHeight: 36,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingLeft: 10,
        paddingRight: 4,
        borderWidth: 1,
        borderColor: c.border,
        borderRadius: 12,
        backgroundColor: c.raised,
      }}
    >
      <Text style={{ flex: 1, fontSize: ui.type.caption, color: c.text }} numberOfLines={1} translate={false}>
        {name}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Remove ${name}`}
        onPress={onRemove}
        style={{ width: 28, height: 28, alignItems: 'center', justifyContent: 'center' }}
      >
        <ChatGptIcon name="close" size={14} color={c.muted} />
      </Pressable>
    </View>
  );
}

export function ChatWorkspace({ id: routeId }: { id?: string }) {
  const auth = useAuth();
  const params = useLocalSearchParams<{ draft?: string; project?: string; message?: string }>();
  const [documentSeed, setDocumentSeed] = useState<{ text: string; key: string }>();
  const profile = useProfile();
  const [error, setError] = useState<unknown>(null);
  const composerDraft = useComposerDraft(routeId, auth.session?.user.id);
  const { draftRef, composerInput, setDraft, getDraft, onComposerText, restore,
    localFiles, selectedFiles, setSelectedFiles } = composerDraft;
  const nav = useChatNavigation(routeId, params, composerDraft, setError);
  const { messageTarget, clearMessageTarget } = nav;
  const { router, id, activeId, createdChat, currentSend, createChat, openChat, drawer, setDrawer,
    homeModel, setHomeModel, homeShortReplies, setHomeShortReplies, homeTools, setHomeTools } = nav;
  const cache = useQueryClient();
  const { colors: c, isDark } = useTheme();
  const { language, t } = useLocale();
  const width = useWindowDimensions().width;
  const wide = width >= ui.desktop;
  const [actionWidth, setActionWidth] = useState(wide ? 134 : 74);
  const inset = useSafeAreaInsets();
  const [dockHeight, setDockHeight] = useState(120);
  const [columnMinWidth, setColumnMinWidth] = useState(0);
  const desktopColumn = { width: '60%' as const, minWidth: columnMinWidth };
  const dockPadding = useSharedValue(136);
  const onDockLayout = useCallback(
    (event: LayoutChangeEvent) => {
      // The dock spans the space left after the sidebar and any open panels.
      setColumnMinWidth(Math.min(876, Math.max(0, event.nativeEvent.layout.width - 32)));
      const next = Math.round(event.nativeEvent.layout.height);
      dockPadding.value = next + 16;
      setDockHeight((prev) => (prev === next ? prev : next));
    },
    [dockPadding],
  );
  const stickyOffset = useMemo(() => ({ closed: 0, opened: inset.bottom }), [inset.bottom]);
  const headerOffset = HEADER_HEIGHT + inset.top;
  const fades = useMemo(
    () => ({
      dock: { backgroundImage: `linear-gradient(to bottom, ${c.background}00 0%, ${c.background} 28%)` },
      headerFade: { backgroundImage: `linear-gradient(to bottom, ${c.background}, ${c.background}00)` },
    }),
    [c.background],
  );
  const [sidebarExpanded, setSidebarExpanded] = useState(true);
  const sidebarWidth = sidebarExpanded ? 260 : 52;
  const { columnRef, headerRef } = useSidebarMotion(wide, sidebarExpanded);
  const [searchModalOpen, setSearchModalOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab | null>(null);
  const [passageOpenId, setPassageOpenId] = useState<string | null>(null);
  const [shape, setShape] = useState<ComposerShape>(EMPTY_SHAPE);
  const onShapeChange = useCallback(
    (next: ComposerShape) => setShape((prev) => (sameShape(prev, next) ? prev : next)),
    [],
  );
  const pendingSettings = useRef(new Set<string>());
  const [savingChats, setSavingChats] = useState<ReadonlySet<string>>(() => new Set());
  const savingSettings = !!id && savingChats.has(id);
  const pendingBranches = useRef(new Set<string>());
  const [switchingChats, setSwitchingChats] = useState<ReadonlySet<string>>(() => new Set());
  const [sending, setBusy] = useState(false);
  const busy = sending || (!!id && switchingChats.has(id));
  const canSendRef = useRef(false);
  const [composerFocused, setComposerFocused] = useState(false);
  const [composerExpanded, setComposerExpanded] = useState(false);
  const [dialog, setDialog] = useState<
    'attach' | 'models' | 'tools' | 'retry' | 'files' | null
  >(null);
  const [modelSearch, setModelSearch] = useState('');
  const [conversationAction, setConversationAction] = useState<ConversationAction | null>(null);
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const { uploading, waitFilesReady, onPasteFile, onAttachPress, attachment, launchAttachment,
    onDropFiles, removeAttachment } = useChatAttachments(nav, composerDraft, setError, setDialog);
  const [atBottom, setAtBottom] = useState(true);
  const stickRef = useRef(true);
  const scrollY = useRef(0);
  const scrollHeight = useRef(0);
  const upwardTravel = useRef(0);
  const [focusedWidgetInputs] = useState(() => new Set<string>());
  const { pinnedIds, pinned, togglePin } = usePinnedChats();
  const credential = useCredential();
  const capabilities = useCapabilities();
  const models = useModels(!!credential.data?.configured);
  const notices = useQuery({
    queryKey: ['notices'],
    queryFn: () => api<{ id: string; read_at: string | null }[]>('/v1/notices'),
    refetchInterval: 30000,
    retry: false,
  });
  const unreadNotices = (notices.data ?? []).filter((n) => !n.read_at).length;
  const isLocallyCreated = !!activeId && activeId === createdChat?.id;

  useLayoutEffect(() => {
    if (!restore(activeId, isLocallyCreated)) return;
    setError(null);
    setEditingMessageId(null);
    setPassageOpenId(null);
    stickRef.current = true;
    scrollY.current = scrollHeight.current = upwardTravel.current = 0;
    setAtBottom(true);
  }, [activeId, restore, isLocallyCreated]);


  // Global Cmd/Ctrl+K search shortcut & Escape to dismiss model popover
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchModalOpen((v) => !v);
      } else if (e.key === 'Escape' && wide && dialog === 'models' && !document.querySelector('[aria-modal="true"]')) {
        e.preventDefault();
        setDialog(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dialog, wide]);

  const history = useInfiniteQuery({
    queryKey: ['conversations', ''],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      apiEnvelope<Conversation[]>(
        `/v1/conversations?limit=30${pageParam ? '&cursor=' + encodeURIComponent(pageParam) : ''}`,
      ),
    getNextPageParam: (page) => page.next_cursor ?? undefined,
    refetchInterval: 30000,
  });
  const chat = useQuery({
    queryKey: ['conversation', id],
    queryFn: ({ signal }) => api<Conversation>(`/v1/conversations/${id}`, { signal }),
    enabled: !!id,
    retry: (count, error) => count < 1 && !missingConversation(error),
    refetchInterval: (query) => missingConversation(query.state.error) ? false : 30000,
  });
  const pageSize = Platform.OS !== 'web' && !wide && !messageTarget ? 12 : 50;
  const messages = useInfiniteQuery({
    queryKey: ['messages', id],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam, signal }) =>
      apiEnvelope<Message[]>(
        `/v1/conversations/${id}/messages?tail=true&limit=${pageSize}${pageParam ? '&before_seq=' + pageParam : ''}`,
        { signal },
      ),
    getNextPageParam: (page) => page.next_cursor ?? undefined,
    enabled: !!id && !currentSend,
  });
  const runs = useQuery({
    queryKey: ['runs', id],
    queryFn: ({ signal }) => api<Run[]>(`/v1/conversations/${id}/runs?limit=1`, { signal }),
    enabled: !!id && !currentSend,
    refetchInterval: 10000,
  });
  const files = useQuery({
    queryKey: ['files', id],
    queryFn: ({ signal }) => api<FileRecord[]>(`/v1/conversations/${id}/files`, { signal }),
    enabled: !!id,
    refetchInterval: (query) =>
      query.state.data?.some((file) => file.status === 'pending_upload' || file.status === 'processing')
        ? 1500
        : 30000,
  });
  const targetMessage = useQuery({
    queryKey: ['message-context', id, messageTarget],
    queryFn: async ({ signal }) => {
      if (!id || !messageTarget) return [];
      const rows = await api<Message[]>(`/v1/messages/${encodeURIComponent(messageTarget)}/context`, { signal });
      if (!rows.some((row) => row.id === messageTarget && row.conversation_id === id)) return [];
      return rows.filter((row) => row.conversation_id === id);
    },
    enabled: !!id && !!messageTarget,
  });
  useEffect(() => {
    if (messageTarget && (targetMessage.isError || targetMessage.data?.length === 0))
      clearMessageTarget();
  }, [messageTarget, targetMessage.isError, targetMessage.data, clearMessageTarget]);

  const missing = missingConversation(chat.error);
  const newest = missing ? undefined : runs.data?.[0];
  const tail = messages.data?.pages[0]?.data.at(-1);
  const latest = runForTail(tail, newest);
  const staleHistory = !missing && !!messages.data && !!runs.data && !currentSend && !latest && !!(newest || tail?.run_id);
  useEffect(() => {
    // Polling may first discover a run after it has already finished, without
    // a terminal stream event. Reconcile once per poll, including after errors.
    if (!id || !staleHistory) return;
    for (const kind of ['messages', 'conversation', 'message-context'])
      void cache.invalidateQueries({ queryKey: [kind, id] }, { cancelRefetch: false });
  }, [cache, id, staleHistory, runs.dataUpdatedAt]);
  const [prep, setPrep] = useState<PrepSnapshot | null>(null);
  const [prepCollapsed, setPrepCollapsed] = useState(true);
  const [prepSheet, setPrepSheet] = useState(false);
  const seenChat = useRef<string | null>(null);
  const seenChatReady = useRef(false);
  const chatIdRef = useRef(id);
  chatIdRef.current = id;
  const onRunEvent = useCallback((event: RunEvent) => {
    if (event.type !== 'run.completed' || event.run_id !== latest?.id) return;
    if (String(event.payload.conversation_id ?? '') !== (chatIdRef.current ?? '')) return;
    const parsed = prepSnapshotSchema.safeParse(event.payload.prep);
    if (!parsed.success) return;
    setPrep((local) =>
      local?.mode === 'coach' && parsed.data.mode === 'check' ? { ...parsed.data, mode: 'coach' } : parsed.data,
    );
  }, [latest?.id]);
  const incoming = useRun(newest?.id, onRunEvent);
  const snapshot = latest ? incoming : { data: undefined, reconnecting: false };
  const running = !!latest && activeStatus(snapshot.data?.run.status ?? latest.status);
  useEffect(() => {
    const next = id ?? null;
    if (seenChatReady.current && seenChat.current !== next) {
      setPrep(null);
      setPrepCollapsed(true);
      setPrepSheet(false);
    }
    seenChat.current = next;
    seenChatReady.current = true;
  }, [id]);
  const { workToolsOpen, setWorkToolsOpen, openDraftId, setOpenDraftId, openDraftWidth,
    setDraftWidth, openDraft, awaitingDraft, draftsByMessage } =
    useChatDrafts(id, activeId, width, wide ? width - sidebarWidth : 0, latest, snapshot.data, running);
  const marked = useRef<string | null>(null);
  const pendingReply = (snapshot.data?.assistant_message ?? tail)?.status === 'pending';
  const completedRun = !running && !pendingReply && !currentSend && !missing ? latest?.id : undefined;
  const first = messages.data?.pages[0]?.data[0];
  const firstFinished = completedRun && latest?.status === 'completed' && latest.finished_at
    ? Date.parse(latest.finished_at) : 0;
  const titleSeed = useMemo(() =>
    firstFinished && first?.seq === '1' && first.id === latest?.user_message_id
      ? truncateCodePoints(first.content.trim(), LIMITS.titleCodePoints) : '',
  [first, firstFinished, latest?.user_message_id]);
  useEffect(() => {
    // The title job starts after the terminal event. Recheck only this recent
    // first exchange while it still has the provisional first-message title.
    if (!id || !titleSeed || !firstFinished || chat.data?.title !== titleSeed) return;
    const age = Math.max(0, Date.now() - firstFinished);
    const timers = [2000, 6000, 16000].filter((ms) => ms > age).map((ms) => setTimeout(async () => {
      if (pendingSettings.current.has(id)) return;
      const queryKey = ['conversation', id];
      await cache.refetchQueries({ queryKey, exact: true, type: 'active' }, { cancelRefetch: false });
      const fresh = cache.getQueryData<Conversation>(queryKey);
      if (fresh && fresh.id === id && fresh.title !== titleSeed)
        updateFirstTitle(cache, fresh, titleSeed);
    }, ms - age));
    return () => timers.forEach(clearTimeout);
  }, [cache, id, firstFinished, titleSeed, chat.data?.title]);
  useEffect(() => {
    if (!id || !completedRun || marked.current === completedRun) return;
    marked.current = completedRun;
    void api<Conversation>(`/v1/conversations/${id}/seen`, json('POST', { run_id: completedRun }))
      .then((seen) => {
        if (seen.id === id && marked.current === completedRun) updateSeenActivity(cache, seen);
      })
      .catch(() => {
        if (marked.current === completedRun) marked.current = null;
      });
  }, [id, completedRun, cache, runs.dataUpdatedAt]);
  const retryTargetId = snapshot.data?.run.assistant_message_id ?? latest?.assistant_message_id;
  const settingsReady = !id || (!staleHistory && chat.isSuccess && chat.data?.id === id);
  const menuTarget = chat.data?.id === id ? chat.data : undefined;
  const selectedModel = id ? chat.data?.model_id ?? null : homeModel;
  const currentModel = models.data?.find((model) => model.id === selectedModel);
  const effort = id ? chat.data?.reasoning_effort : nav.homeEffort;
  const activeTools =
    chat.data?.enabled_tools ??
    homeTools ??
    (['web', ...(capabilities.data?.tools.files === 'available' ? (['files'] as const) : [])] as Conversation['enabled_tools']);
  const incompatible =
    !!currentModel && !currentModel.supports_tools && activeTools.length > 0;
  const historyHasPhotos = (files.data ?? []).some(
    (file) => file.detected_mime?.startsWith('image/') && listHasFile(file.id),
  );
  const photoError = 'This model cannot see photos. Choose a model with photo support.';
  const toolError = 'This model does not support the selected tools. Choose another model or turn off tools.';
  const widgetModelError = incompatible
    ? toolError
    : historyHasPhotos && currentModel && !currentModel.supports_images
      ? photoError
      : undefined;
  const imageIncompatible =
    !!currentModel &&
    !currentModel.supports_images &&
    (historyHasPhotos || localFiles.some((file) => file.mime.startsWith('image/')) ||
      (files.data ?? []).some(
        (file) =>
          file.detected_mime?.startsWith('image/') &&
          selectedFiles.includes(file.id),
      ));

  function listHasFile(fileId: string) {
    return (
      messages.data?.pages.some((page) =>
        page.data.some((message) => message.file_ids.includes(fileId)),
      ) ?? false
    );
  }

  const liveMessage = snapshot.data?.assistant_message;
  const visibleMessages = useMemo(
    () => missing ? [] : visibleThread(messages.data?.pages, liveMessage, targetMessage.data),
    [missing, messages.data, liveMessage, targetMessage.data],
  );

  const lastMessage = visibleMessages.at(-1);
  const showPractice = useMemo(() => !!prep?.steps.length && requestsPractice(
    visibleMessages.findLast(message => message.role === 'user')?.content ?? '',
  ), [prep, visibleMessages]);
  const replySuggestions =
    lastMessage?.role === 'assistant' && lastMessage.status === 'complete'
      ? (lastMessage.suggestions ?? [])
      : [];
  const isHome = !activeId && !visibleMessages.length && !currentSend;
  const threadFailed = chat.isError || messages.isError || runs.isError;
  const threadReady = chat.isSuccess && messages.isSuccess && runs.isSuccess && !staleHistory;
  const loadingThread =
    !!id &&
    createdChat?.id !== id &&
    !visibleMessages.length &&
    !currentSend &&
    !threadFailed && !threadReady;

  // Keep the optimistic thread mounted when its server ID arrives.
  const threadKey = isLocallyCreated ? undefined : activeId;
  const { scroll, followBottom, jump } = useThreadScroll(
    threadKey, !isHome && !loadingThread,
    () => stickRef.current && !messageTarget && !focusedWidgetInputs.size &&
      (!composerFocused || busy || running),
  );
  // The outgoing sheet retains its input until the final frame. Mount the
  // compact input afterwards so they never share a live imperative ref.
  const showComposerSheet = composerExpanded && !isHome;
  const [composerInSheet, setComposerInSheet] = useState(false);
  useLayoutEffect(() => {
    if (showComposerSheet) setComposerInSheet(true);
  }, [showComposerSheet]);
  const suggestionsVisible = !busy && !running && !shape.hasText && replySuggestions.length > 0;
  const firstName = (profile.data?.display_name ?? '').trim().split(/\s+/)[0] || '';
  const homeGreetingPrefix = language === 'ru' ? 'Что будем делать сегодня' : 'What are we doing today';
  const homeGreetingNode = firstName ? (
    <>
      {homeGreetingPrefix}, <GreetingName name={firstName} />?
    </>
  ) : (
    <>{homeGreetingPrefix}?</>
  );



  // All settings that affect the next run share a synchronous guard. Keep
  // unrelated chats usable while an earlier request is still in flight.
  async function saveSettings(target: Conversation, update: () => Promise<void>) {
    const { signal } = accountScope();
    if (pendingSettings.current.has(target.id)) return;
    pendingSettings.current.add(target.id);
    setSavingChats(new Set(pendingSettings.current));
    try {
      await cache.cancelQueries({ queryKey: ['conversation', target.id] });
      signal.throwIfAborted();
      await update();
      void cache.invalidateQueries({ queryKey: ['conversations'] });
    } catch (e) {
      await cache.invalidateQueries({ queryKey: ['conversation', target.id] });
      throw e;
    } finally {
      pendingSettings.current.delete(target.id);
      setSavingChats(new Set(pendingSettings.current));
    }
  }

  async function patch(body: Partial<Conversation>) {
    const target = chat.data;
    if (!settingsReady || busy || uploading) return;
    if (!target) {
      if (id) return;
      if (body.model_id && body.model_id !== homeModel) {
        setHomeModel(body.model_id);
        nav.setHomeEffort(null);
      }
      if (body.reasoning_effort !== undefined) nav.setHomeEffort(body.reasoning_effort);
      if (body.enabled_tools) setHomeTools(body.enabled_tools);
      if (body.short_replies !== undefined) setHomeShortReplies(body.short_replies);
      if (!body.enabled_tools && body.short_replies === undefined) setDialog(null);
      return;
    }
    try {
      await saveSettings(target, async () => {
        const value = await api<Conversation>(
          `/v1/conversations/${target.id}`,
          json('PATCH', body, target.version),
        );
        cache.setQueryData(['conversation', target.id], value);
        if (chatIdRef.current !== id) return;
        if (!body.enabled_tools && body.short_replies === undefined) setDialog(null);
      });
    } catch (e) {
      if (chatIdRef.current === id) setError(e);
    }
  }

  const fileReady = selectedFiles.every((fileId) =>
    files.data?.some((file) => file.id === fileId && file.status === 'ready'),
  );
  const { send, sentKeys } = useChatSend(nav, composerDraft, {
    pendingSettings, version: chat.data?.version, running, uploading, signedIn: !!auth.session,
    configured: settingsReady && !!credential.data?.configured && !!selectedModel,
    modelReady: !incompatible && !imageIncompatible && fileReady, widgetModelError,
    setBusy, setError, prep, setPrep, stickRef, setAtBottom, setComposerExpanded,
    waitFilesReady, awaitingDraft,
  });

  function summarize() {
    void send(
      `Summarize this conversation: the decisions, open questions, and facts established so far. Keep it short. ${LANGUAGE_HINT}`,
    );
  }

  function attempt(step: PrepStep, answer: string) {
    const current = prep ?? emptyPrep();
    const next: PrepSnapshot = { ...current, practice: { title: step.title, kind: step.kind } };
    setPrep(next);
    void send(answer.trim() || t('Quiz me with options.'), undefined, next);
  }

  function enterCheck() {
    const current = prep ?? emptyPrep();
    const topic = current.topics.find((item) => item.status === 'in_progress');
    const next: PrepSnapshot = {
      ...current,
      mode: 'check',
      practice: { title: topic?.title || current.goal || 'Topic', kind: 'quiz' },
      criteria: current.criteria.length
        ? current.criteria
        : isInterviewGoal(current.goal)
          ? ['Complexity of the solution', 'Clarity of the solution']
          : [],
    };
    setPrep(next);
    void send(t('Quiz me with options.'), undefined, next);
  }

  function exitCheck() {
    setPrep((current) => (current ? { ...current, mode: 'coach' } : current));
  }

  async function stop() {
    if (!latest) return;
    try {
      await api(`/v1/runs/${latest.id}/cancel`, json('POST', {}));
      await cache.invalidateQueries({ queryKey: ['run', latest.id] });
    } catch (e) {
      setError(e);
    }
  }

  // The dialog keeps its children during exit, so consume each confirmation synchronously.
  const retryTarget = useRef(retryTargetId);
  const retryPrompt = useRef<{ target: string; sending: boolean } | null>(null);
  const openRetry = useCallback(() => {
    if (!retryTarget.current || retryPrompt.current?.sending) return;
    retryPrompt.current = { target: retryTarget.current, sending: false };
    setDialog('retry');
  }, []);
  function closeRetry() {
    if (!retryPrompt.current?.sending) retryPrompt.current = null;
    setDialog((current) => current === 'retry' ? null : current);
  }
  useLayoutEffect(() => {
    retryTarget.current = retryTargetId;
    if (dialog !== 'retry') {
      if (!retryPrompt.current?.sending) retryPrompt.current = null;
    } else if (running || retryPrompt.current?.target !== retryTargetId) closeRetry();
  }, [dialog, running, retryTargetId]);
  async function retry() {
    const prompt = retryPrompt.current;
    const { owner, signal } = accountScope();
    if (
      !prompt || prompt.sending || prompt.target !== retryTargetId || busy || running ||
      !settingsReady || !latest || !id || pendingSettings.current.has(id) || !owner || owner !== auth.session?.user.id
    ) return;
    prompt.sending = true;
    setDialog(null);
    setError(null);
    setBusy(true);
    let key: string | undefined;
    try {
      const saved = await beginPendingSend(owner, id, { kind: 'retry', messageId: prompt.target, prep }, signal);
      if (signal.aborted) return;
      key = saved.key;
      await api(
        `/v1/messages/${latest.user_message_id}/retry`,
        json('POST', saved.prep ? { prep: saved.prep } : {}, chat.data?.version, key),
      );
      if (signal.aborted) return;
      finishPendingSend(owner, key);
      await Promise.all([
        cache.invalidateQueries({ queryKey: ['runs', id] }),
        cache.invalidateQueries({ queryKey: ['messages', id] }),
      ]);
    } catch (e) {
      if (signal.aborted) return;
      if (key && isSendRejected(e)) finishPendingSend(owner, key);
      if (e instanceof Error && 'code' in e && e.code === 'VERSION_CONFLICT')
        void cache.invalidateQueries({ queryKey: ['conversation', id] });
      if (chatIdRef.current === id) setError(e);
    } finally {
      retryPrompt.current = null;
      if (!signal.aborted) setBusy(false);
    }
  }

  const startEdit = useCallback((messageId: string) => setEditingMessageId(messageId), []);
  const cancelEdit = useCallback(() => setEditingMessageId(null), []);
  const { navigation } = nav;
  const changeBranch = useCallback(
    async (messageId: string, action: { text: string } | { variantId: string }) => {
      if (!id || !settingsReady || pendingSettings.current.has(id) || pendingBranches.current.has(id))
        return false;
      const { signal } = accountScope();
      const epoch = navigation.current;
      const stillHere = () => navigation.current === epoch && chatIdRef.current === id;
      pendingBranches.current.add(id);
      setSwitchingChats(new Set(pendingBranches.current));
      setError(null);
      try {
        if ('text' in action) {
          await api(`/v1/messages/${messageId}/edit`,
            json('POST', { text: action.text }, chat.data?.version, Crypto.randomUUID()));
        } else {
          await api(`/v1/messages/${messageId}/select-variant`,
            json('POST', { message_id: action.variantId }));
        }
        if (signal.aborted) return false;
        if (stillHere()) {
          haptic();
          clearMessageTarget();
          setPrep(null);
          setPrepSheet(false);
          setEditingMessageId(null);
          setPassageOpenId(null);
          if ('text' in action) setAtBottom(true);
        }
        cache.removeQueries({ queryKey: ['message-context', id] });
        await Promise.all(['messages', 'runs', 'conversation'].map((kind) =>
          cache.invalidateQueries({ queryKey: [kind, id] }),
        ));
        return true;
      } catch (e) {
        if (signal.aborted) return false;
        if (e instanceof Error && 'code' in e && e.code === 'VERSION_CONFLICT')
          void cache.invalidateQueries({ queryKey: ['conversation', id] });
        if (stillHere()) setError(e);
        return false;
      } finally {
        pendingBranches.current.delete(id);
        if (!signal.aborted) setSwitchingChats(new Set(pendingBranches.current));
      }
    },
    [cache, id, settingsReady, chat.data?.version, clearMessageTarget, navigation],
  );
  const selectVariant = useCallback(
    (messageId: string, variantId: string) => void changeBranch(messageId, { variantId }),
    [changeBranch],
  );
  const submitEdit = useCallback(
    (messageId: string, text: string) => changeBranch(messageId, { text }),
    [changeBranch],
  );
  const openCitation = useCallback(
    (run: string, id: string) => {
      const source = cache.getQueryData<Snapshot>(['run', run])?.sources.find((s) => s.citation_id === id);
      void openSource(source, async () => {
        const snapshot = await cache.fetchQuery({
          queryKey: ['evidence', run],
          queryFn: () => api<Snapshot>(`/v1/runs/${run}`),
          staleTime: 60_000,
        });
        return snapshot.sources.find((s) => s.citation_id === id);
      }, router, t('No stored source matches this citation.')).catch(setError);
    },
    [cache, router, t],
  );
  const togglePassage = useCallback(
    (messageId: string) => setPassageOpenId((cur) => (cur === messageId ? null : messageId)),
    [],
  );
  const closePassage = useCallback(() => setPassageOpenId(null), []);
  const saveDocument = useCallback(
    (text: string) => setDocumentSeed({ text, key: Crypto.randomUUID() }),
    [],
  );
  const [viewer, setViewer] = useState<{ url: string; name: string } | null>(null);
  const closeViewer = useCallback(() => setViewer(null), []);
  const fileRequest = useRef(0);
  useFocusEffect(useCallback(() => () => {
    fileRequest.current++;
    setViewer(null);
  }, [id]));
  const openFile = useCallback(
    (fileId: string) => {
      const request = ++fileRequest.current;
      const epoch = navigation.current;
      const { signal } = accountScope();
      const current = () => !signal.aborted && request === fileRequest.current &&
        navigation.current === epoch && id === chatIdRef.current;
      const known = cache
        .getQueryData<FileRecord[]>(['files', id])
        ?.find((file) => file.id === fileId);
      // Recheck access for each explicit open, even when a thumbnail is cached.
      void cache.fetchQuery({ ...attachmentLink(fileId), staleTime: 0, retry: false })
        .then((value) => {
          if (!current()) return;
          if (known?.detected_mime?.startsWith('image/'))
            setViewer({ url: value.url, name: known.filename });
          else return Linking.openURL(value.url);
        })
        .catch((error: unknown) => {
          if (!current()) return;
          if (error instanceof Error && 'code' in error && error.code === 'ATTACHMENT_UNAVAILABLE')
            setError(new Error('Attachment temporarily unavailable'));
          else setError(error);
        });
    },
    [cache, id, navigation],
  );
  const scrollToHighlight = useCallback((y: number) => {
    scroll.current?.scrollTo({ y: Math.max(0, y - 30), animated: false });
  }, []);

  const handlers = useRef({
    send,
    createChat,
    openChat,
    togglePin,
    signOut: auth.signOut,
    fetchMore: history.fetchNextPage,
    router,
  });
  useLayoutEffect(() => {
    handlers.current = {
      send,
      createChat,
      openChat,
      togglePin,
      signOut: auth.signOut,
      fetchMore: history.fetchNextPage,
      router,
    };
  });
  const submitComposer = useCallback(() => {
    if (!canSendRef.current) return;
    void handlers.current.send();
  }, []);
  const submitWidget = useCallback(
    (conversationId: string, text: string, action?: WidgetActionRef) =>
      handlers.current.send(text, { conversationId, action }),
    [],
  );
  const widgetActions = useMemo(
    () => ({
      submit: submitWidget,
      disabled: savingSettings || busy || running || uploading || !credential.data?.configured || !chat.data?.model_id,
      textError: widgetModelError,
    }),
    [savingSettings, busy, running, uploading, credential.data?.configured, chat.data?.model_id, submitWidget, widgetModelError],
  );
  const sidebarActions = useMemo(
    () => ({
      closeDrawer: () => setDrawer(false),
      toggleExpanded: () => setSidebarExpanded((value) => !value),
      onNew: () => void handlers.current.createChat(),
      onOpenSearch: () => {
        setDrawer(false);
        setSearchModalOpen(true);
      },
      onSelect: (conversationId: string) => handlers.current.openChat(conversationId),
      onTogglePin: (item: Conversation) => handlers.current.togglePin(item.id),
      onRename: (target: Conversation) => setConversationAction({ mode: 'rename', target }),
      onDelete: (target: Conversation) => setConversationAction({ mode: 'delete', target }),
      onWorkspace: (tab: 'projects' | 'documents' | 'schedules' | 'notices') => {
        setDrawer(false);
        handlers.current.router.push({ pathname: '/workspace', params: { tab } } as Href);
      },
      onConnections: () => {
        setDrawer(false);
        setSettingsTab('connections');
      },
      onSettings: () => {
        setDrawer(false);
        setSettingsTab('general');
      },
      onSignOut: () => {
        setDrawer(false);
        void handlers.current.signOut();
      },
      onMore: () => void handlers.current.fetchMore(),
    }),
    [],
  );

  const attachmentCount = selectedFiles.length + localFiles.length;
  const isOffline = useSyncExternalStore(watchConnection, offline, () => false);
  const canSendReply =
    !isOffline &&
    !savingSettings &&
    !busy &&
    !uploading &&
    !!credential.data?.configured &&
    settingsReady && !!selectedModel &&
    !incompatible &&
    !imageIncompatible &&
    fileReady &&
    !localFiles.length;
  const canSend = canSendReply && (shape.hasText || selectedFiles.length > 0);
  canSendRef.current = canSend;
  const webEnabled = activeTools.includes('web');
  const webAvailable = capabilities.data?.tools.web === 'available';
  const multilineComposer = shape.multiline || attachmentCount > 0;
  const stackedComposer = multilineComposer || composerExpanded || (!wide && shape.hasText);

  const attachBtn = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Attach photos or files"
      hitSlop={4}
      disabled={
        uploading ||
        running ||
        attachmentCount >= 5 ||
        capabilities.data?.tools.files !== 'available'
      }
      onPress={onAttachPress}
      style={({ hovered, pressed }) => ({
        width: 36,
        height: 36,
        borderRadius: 18,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: hovered || pressed ? c.hover : 'transparent',
        opacity:
          uploading ||
          running ||
          attachmentCount >= 5 ||
          capabilities.data?.tools.files !== 'available'
            ? 0.4
            : 1,
      })}
    >
      {uploading ? (
        <FoolSpinner size={ui.icon.primary} label="Uploading attachment" />
      ) : (
        <ChatGptIcon name="plus" size={ui.icon.primary} color={c.text} />
      )}
    </Pressable>
  );

  const toolsBtn = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Choose tools"
      hitSlop={5}
      onPress={() => setDialog('tools')}
      style={({ hovered, pressed }) => ({
        height: 34,
        width: wide ? undefined : 34,
        paddingHorizontal: wide ? 10 : 0,
        borderRadius: 17,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: wide ? 6 : 0,
        backgroundColor:
          webEnabled && webAvailable
            ? c.infoSoft
            : hovered || pressed
              ? c.hover
              : 'transparent',
      })}
    >
      <ChatGptIcon
        name="globe"
        size={15}
        color={webEnabled && webAvailable ? c.info : c.muted}
      />
      {wide && (
        <Text
          style={{
            fontSize: ui.type.caption,
            fontWeight: '500',
            color: webEnabled && webAvailable ? c.infoText : c.muted,
          }}
        >
          Tools
        </Text>
      )}
    </Pressable>
  );

  const actionBtn = running ? (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Stop"
      hitSlop={5}
      onPress={() => void stop()}
      style={({ pressed }) => ({
        width: 34,
        height: 34,
        borderRadius: 17,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: c.accent,
        opacity: pressed ? 0.8 : 1,
      })}
    >
      <ChatGptIcon name="stop" size={14} color={c.accentText} />
    </Pressable>
  ) : (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Send ↑"
      hitSlop={5}
      disabled={!canSend}
      onPress={() => void send()}
      style={({ pressed }) => ({
        width: 34,
        height: 34,
        borderRadius: 17,
        flexShrink: 0,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: canSend ? ui.blue : c.control,
        opacity: pressed && canSend ? 0.8 : 1,
      })}
    >
      <ChatGptIcon
        name="arrowUp"
        size={17}
        color={canSend ? '#ffffff' : c.subtle}
      />
    </Pressable>
  );

  const inputField = (
    <ComposerInput
      ref={composerInput}
      textRef={draftRef}
      readOnly={!!currentSend?.usesDraft}
      expanded={composerExpanded}
      layoutKey={`${wide}:${attachmentCount}`}
      onShapeChange={onShapeChange}
      onSubmit={submitComposer}
      onFocusChange={setComposerFocused}
      onPasteFile={onPasteFile}
      onText={onComposerText}
    />
  );

  const composer = (
    <View style={[styles.composer, wide ? desktopColumn : { paddingHorizontal: 16 }, { paddingBottom: wide ? 14 : 10 }]}>
      {snapshot.reconnecting && (
        <Copy small muted>
          Connection interrupted. Reconnecting…
        </Copy>
      )}
      {credential.isError && (
        <ReadFailure queries={[credential]} message="Could not check the OpenRouter key." />
      )}
      {credential.isSuccess && credential.data.configured === false && (
        <Button secondary onPress={() => router.push('/onboarding/key')}>
          Add your OpenRouter key to send a message
        </Button>
      )}
      {incompatible && (
        <ErrorNotice error={toolError} />
      )}
      <ErrorNotice error={error} />
      {composerDraft.storageFailed && (
        <Text accessibilityLiveRegion="polite" style={{ color: c.muted, fontSize: ui.type.caption }}>
          Your draft is only in memory. Reloading this tab may lose it.
        </Text>
      )}
      {(!!selectedFiles.length || !!localFiles.length) && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {localFiles.map((file) => (
            <LocalFileChip
              key={file.key}
              name={file.name}
              onRemove={() => removeAttachment(file.key)}
            />
          ))}
          {selectedFiles.map((fileId) => (
            <Attachment
              key={fileId}
              id={fileId}
              file={files.data?.find((file) => file.id === fileId)}
              compact
              onRemove={() => removeAttachment(fileId)}
            />
          ))}
        </View>
      )}

      {snapshot.data?.questions?.[0] && <AgentQuestionDock key={snapshot.data.questions[0].id} question={snapshot.data.questions[0]} />}
      {suggestionsVisible && (
        <ScrollView
          horizontal
          keyboardShouldPersistTaps="handled"
          showsHorizontalScrollIndicator={false}
          testID="reply-suggestions"
          contentContainerStyle={{ gap: 8, paddingVertical: 2 }}
        >
          {replySuggestions.map((text) => (
            <Pressable
              key={text}
              accessibilityRole="button"
              accessibilityLabel={`Send reply: ${text}`}
              disabled={!canSendReply}
              onPress={() => {
                if (!canSendReply) return;
                setDraft(text);
                void handlers.current.send();
              }}
              style={({ hovered, pressed }) => ({
                minHeight: wide ? 36 : 44,
                justifyContent: 'center',
                paddingHorizontal: 14,
                borderRadius: 18,
                borderWidth: 1,
                borderColor: c.border,
                backgroundColor: pressed || hovered ? c.hover : c.raised,
                opacity: canSendReply ? 1 : 0.5,
              })}
            >
              <Text translate={false} numberOfLines={1} style={{ fontSize: ui.type.action, color: c.text }}>
                {text}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      )}
      <ComposerFrame
        focused={composerFocused}
        compact={!stackedComposer}
        onDropFiles={
          capabilities.data?.tools.files === 'available' &&
          !uploading &&
          !running &&
          attachmentCount < 5
            ? onDropFiles
            : undefined
        }
      >
        <View style={{ gap: stackedComposer ? 8 : 0, position: 'relative' }}>
          <View
            style={{
              paddingLeft: stackedComposer ? 0 : 40,
              paddingRight: stackedComposer ? 0 : actionWidth + 4,
              minHeight: stackedComposer ? undefined : 36,
              justifyContent: 'center',
            }}
          >
            {inputField}
          </View>
          <View
            pointerEvents="box-none"
            style={
              stackedComposer
                ? { flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'space-between' }
                : {
                    position: 'absolute',
                    left: 0,
                    right: 0,
                    top: 0,
                    bottom: 0,
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }
            }
          >
            {attachBtn}
            <View
              onLayout={(event) => setActionWidth(Math.ceil(event.nativeEvent.layout.width))}
              style={{
                flexDirection: 'row',
                gap: 6,
                alignItems: 'center',
                marginLeft: 'auto',
              }}
            >
              {!!currentModel?.reasoning_efforts?.length && (
                <ReasoningEffortButton
                  key={JSON.stringify([id, currentModel.id, currentModel.reasoning_efforts])}
                  efforts={currentModel.reasoning_efforts}
                  disabled={!settingsReady || savingSettings || busy || uploading}
                  value={effort && currentModel.reasoning_efforts.includes(effort) ? effort : null}
                  wide={wide}
                  onSelect={(next) => void patch({ reasoning_effort: next })}
                />
              )}
              {toolsBtn}
              {(shape.tall || composerExpanded) && (
                <Pressable
                  testID="composer-expand"
                  accessibilityRole="button"
                  accessibilityLabel={composerExpanded ? 'Collapse composer' : 'Expand composer'}
                  onPress={() => setComposerExpanded((v) => !v)}
                  style={({ pressed }) => ({
                    width: 34,
                    height: 34,
                    borderRadius: 17,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: pressed ? c.hover : 'transparent',
                  })}
                >
                  <ChatGptIcon
                    name={composerExpanded ? 'arrowDown' : 'arrowUp'}
                    size={16}
                    color={c.muted}
                  />
                </Pressable>
              )}
              {actionBtn}
            </View>
          </View>
        </View>
      </ComposerFrame>

      {imageIncompatible && (
        <ErrorNotice error={photoError} />
      )}
    </View>
  );

  const conversations = useMemo(
    () => history.data?.pages.flatMap((page) => page.data) ?? [],
    [history.data],
  );

  const sidebar = (mobile = false) => (
    <ConversationSidebar
      mobile={mobile}
      expanded={mobile || sidebarExpanded}
      selectedId={id}
      conversations={conversations}
      pinned={pinned}
      pinnedIds={pinnedIds}
      onToggle={mobile ? sidebarActions.closeDrawer : sidebarActions.toggleExpanded}
      onNew={sidebarActions.onNew}
      onOpenSearch={sidebarActions.onOpenSearch}
      onSelect={sidebarActions.onSelect}
      onTogglePin={sidebarActions.onTogglePin}
      onRename={sidebarActions.onRename}
      onDelete={sidebarActions.onDelete}
      onWorkspace={sidebarActions.onWorkspace}
      onConnections={sidebarActions.onConnections}
      onSettings={sidebarActions.onSettings}
      onSignOut={sidebarActions.onSignOut}
      displayName={profile.data?.display_name}
      unreadNotices={unreadNotices}
      busy={busy || uploading}
      loading={history.isPending}
      loadingMore={history.isFetchingNextPage}
      error={history.error}
      hasMore={!!history.hasNextPage}
      onMore={sidebarActions.onMore}
    />
  );

  const pull = useNewChatPull(
    !wide && !isHome && !loadingThread && !composerExpanded && !uploading &&
      !currentSend && !attachmentCount && !drawer && !composerFocused ? id : undefined,
    () => void createChat(true),
  );
  const greetingText = (
    <Text
      translate={false}
      style={[
        styles.greeting,
        { color: c.greeting, fontSize: wide ? 28 : 24, lineHeight: wide ? 36 : 32 },
        !wide && Platform.OS !== 'web' && { maxWidth: 350 },
      ]}
    >
      {homeGreetingNode}
    </Text>
  );
  const greeting = (
    <Pressable
      accessible={false}
      onPress={dismissKeyboardOnNative}
      style={{
        width: '100%',
        maxWidth: 680,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {greetingText}
    </Pressable>
  );
  const fallbackModel = selectedModel === defaultChatModel.id ? defaultChatModel.name : selectedModel;
  const modelLabel = (currentModel?.name ?? fallbackModel ?? (chat.isPending ? '…' : t('Choose a model'))).replace(
    /^(Google|OpenAI|Anthropic): /,
    '',
  );

  const draftPosition = useRef<DraftPosition | null>(null);
  const prepBlocked = Boolean(openDraftId) || workToolsOpen;
  const showPrepColumn = wide && !prepCollapsed && !prepBlocked;
  const showPrepSheet = !wide && prepSheet && !prepBlocked;
  const rows = currentSend
    ? [
        ...visibleMessages,
        ...[currentSend.user, currentSend.assistant].filter(
          (pendingRow) => !visibleMessages.some((row) => sentKeys.current.get(row.id) === pendingRow.id),
        ),
      ]
    : visibleMessages;

  // Native scroll views contain one wrapped thread. Track its height only
  // when the page prefix changes, independent of streamed text at the end.
  const nativeLayout = useRef<{ thread?: string; first: string; height: number } | null>(null);
  function measureThread(event: LayoutChangeEvent) {
    const first = rows[0]?.id;
    const prev = nativeLayout.current;
    const height = event.nativeEvent.layout.height;
    nativeLayout.current = first ? { thread: threadKey, first, height } : null;
    if (prev && prev.thread === threadKey && prev.first !== first && !messageTarget &&
        rows.some((row) => row.id === prev.first) && height > prev.height) {
      scroll.current?.scrollTo({ y: scrollY.current + height - prev.height, animated: false });
    }
  }

  const prepPanel = (
    <PrepPanel
      snapshot={prep}
      busy={busy || running}
      onChange={setPrep}
      onEnterCheck={enterCheck}
      onExitCheck={exitCheck}
      onAttempt={attempt}
      onClose={() => {
        if (wide) setPrepCollapsed(true);
        setPrepSheet(false);
      }}
    />
  );
  return (
    <View style={{ flex: 1, flexDirection: 'row', backgroundColor: c.background }}>
      {wide && (
        <View
          style={{ width: sidebarWidth, flexShrink: 0, zIndex: 20 }}
        >
          <View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 }}>
            {sidebar()}
          </View>
        </View>
      )}

      <View
        importantForAccessibility={!wide && drawer ? 'no-hide-descendants' : 'auto'}
        accessibilityElementsHidden={!wide && drawer}
        style={{
          flex: 1,
          minWidth: 0,
          paddingRight:
            wide && openDraftId
              ? openDraftWidth
              : wide && workToolsOpen
                ? 420
                : showPrepColumn
                  ? PREP_PANEL_WIDTH
                  : 0,
          position: 'relative',
        }}
      >
        {/* ChatGPT 52px top header */}
        <View
          testID="chat-header"
          style={[
            styles.header,
            {
              height: headerOffset,
              paddingTop: inset.top,
              paddingHorizontal: wide ? 16 : 10,
              backgroundColor: c.background,
            },
          ]}
        >
          <View
            ref={headerRef}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              flex: 1,
              minWidth: 0,
              overflow: 'hidden',
            }}
          >
            {!wide && (
              <IconButton
                testID="history-trigger"
                label="Open conversation history"
                icon="sidebarHidden"
                variant="header"
                size={ui.icon.primary}
                expanded={drawer}
                onPress={() => setDrawer(true)}
              />
            )}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Choose model"
              disabled={!settingsReady || savingSettings || busy || uploading}
              aria-expanded={dialog === 'models'}
              onPress={() => setDialog(dialog === 'models' ? null : 'models')}
              style={({ hovered, pressed }) => ({
                height: ui.target,
                flexGrow: wide ? 0 : 1,
                flexShrink: 1,
                minWidth: 0,
                maxWidth: wide ? 360 : undefined,
                paddingLeft: wide ? 10 : 15,
                paddingRight: wide ? 10 : 9,
                borderRadius: ui.radius.pill,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                backgroundColor:
                  dialog === 'models'
                    ? c.hover
                    : hovered || pressed
                      ? c.hover
                      : wide
                        ? 'transparent'
                        : c.control,
              })}
            >
              <Text
                translate={false}
                numberOfLines={1}
                style={[styles.modelLabel, { color: c.text }]}
              >
                {modelLabel}
              </Text>
              <View style={styles.headerChevron}>
                <ChatGptIcon name="chevronDown" size={15} color={c.muted} />
              </View>
            </Pressable>
          </View>

          <View style={{ flexDirection: 'row', alignItems: 'center', flexShrink: 0, gap: 4 }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Progress"
              disabled={prepBlocked}
              onPress={() => {
                if (prepBlocked) return;
                if (wide) setPrepCollapsed((value) => !value);
                else setPrepSheet((value) => !value);
              }}
              style={({ hovered, pressed }) => ({
                height: ui.target,
                paddingHorizontal: wide ? 10 : 12,
                borderRadius: ui.radius.pill,
                alignItems: 'center',
                justifyContent: 'center',
                opacity: prepBlocked ? 0.4 : 1,
                backgroundColor: hovered || pressed ? c.hover : wide ? 'transparent' : c.control,
              })}
            >
              {wide ? (
                <Text style={{ fontSize: ui.type.caption, fontWeight: '600', color: c.text }}>Progress</Text>
              ) : (
                <ChatGptIcon name="progress" size={ui.icon.primary} color={c.text} />
              )}
            </Pressable>
            {wide && !!id && visibleMessages.length > 0 && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Summarize chat"
                disabled={running || busy}
                onPress={summarize}
                style={({ hovered, pressed }) => ({
                  height: ui.target,
                  paddingHorizontal: wide ? 10 : 12,
                  borderRadius: ui.radius.pill,
                  alignItems: 'center',
                  justifyContent: 'center',
                  opacity: running || busy ? 0.4 : 1,
                  backgroundColor: hovered || pressed ? c.hover : wide ? 'transparent' : c.control,
                })}
              >
                <Text style={{ fontSize: ui.type.caption, fontWeight: '600', color: c.text }}>Summarize</Text>
              </Pressable>
            )}
            {!!id && (
              <IconButton
                label="Conversation menu"
                icon="dots"
                size={ui.icon.primary}
                variant={wide ? 'action' : 'header'}
                onPress={() => setDialog('tools')}
              />
            )}
          </View>
        </View>
        {Platform.OS === 'web' && (
          <View
            pointerEvents="none"
            style={[
              {
                position: 'absolute',
                top: headerOffset,
                left: 0,
                right: 0,
                height: 16,
                zIndex: 59,
              },
              fades.headerFade,
            ]}
          />
        )}

        {/* Top-left floating Model Dropdown Popover (on desktop/wide) */}
        {dialog === 'models' && wide && (
          <>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close dialog"
              onPress={() => setDialog(null)}
              style={[
                StyleSheet.absoluteFill,
                { zIndex: 61 },
                Platform.OS === 'web' ? { backdropFilter: 'blur(8px)' } : null,
              ]}
            />
            <View
              testID="model-popover"
              style={{
                position: 'absolute',
                top: headerOffset,
                left: 16,
                width: 340,
                maxHeight: 430,
                backgroundColor: c.surface,
                borderRadius: ui.radius.bubble,
                borderWidth: 1,
                borderColor: c.border,
                padding: 10,
                gap: 8,
                zIndex: 62,
                ...(Platform.OS === 'web'
                  ? {
                      boxShadow: isDark
                        ? '0 14px 40px rgba(0, 0, 0, 0.55)'
                        : '0 10px 32px rgba(0, 0, 0, 0.14)',
                    }
                  : {}),
              }}
            >
              <View testID="dialog-header">
                <Field
                  accessibilityLabel="Search models"
                  placeholder="Search models"
                  value={modelSearch}
                  onChangeText={setModelSearch}
                  style={{
                    minHeight: 38,
                    borderRadius: ui.radius.card,
                    backgroundColor: c.raised,
                    fontSize: ui.type.action,
                    paddingVertical: 6,
                  }}
                />
              </View>
              <ErrorNotice error={models.error} />
              {models.isPending && credential.data?.configured && (
                <FoolSpinner
                  size={24}
                  label="Loading models"
                  style={{ alignSelf: 'center', marginVertical: 12 }}
                />
              )}
              <ScrollView
                keyboardShouldPersistTaps="handled"
                style={{ flexGrow: 0, flexShrink: 1 }}
              >
                <ModelList
                  showPopular={!modelSearch.trim()}
                  models={(models.data ?? []).filter((m) =>
                    `${m.name} ${m.id}`.toLowerCase().includes(modelSearch.toLowerCase()),
                  )}
                  selected={selectedModel}
                  onSelect={(model) => void patch({ model_id: model.id })}
                />
              </ScrollView>
            </View>
          </>
        )}

        <ChatExtras
          saveSettings={saveSettings}
          settingsBusy={!settingsReady || savingSettings || busy || uploading}
          chat={chat.data}
          messages={visibleMessages}
          getDraft={getDraft}
          fileIds={selectedFiles}
          onDraft={setDraft}
          running={running}
          documentSeed={documentSeed}
          open={workToolsOpen}
          onOpenChange={(next) => {
            if (next) setOpenDraftId(null);
            setWorkToolsOpen(next);
          }}
          onOpenDraft={openDraft}
        />
        {openDraftId && (
          <DraftPanel
            draftId={openDraftId}
            position={draftPosition}
            width={openDraftWidth}
            onWidthChange={setDraftWidth}
            onClose={() => setOpenDraftId(null)}
          />
        )}
        {showPrepColumn && (
          <View
            style={{
              position: 'absolute',
              top: 0,
              right: 0,
              bottom: 0,
              width: PREP_PANEL_WIDTH,
              backgroundColor: c.background,
              zIndex: 44,
              paddingTop: headerOffset,
            }}
          >
            {prepPanel}
          </View>
        )}
        <ModalPanel visible={showPrepSheet} tall close={() => setPrepSheet(false)}>
          {prepPanel}
        </ModalPanel>

        <View ref={columnRef} style={styles.column}>
          {isHome && (
              <ScrollView
                testID="chat-home"
                style={styles.column}
                contentContainerStyle={{
                  flexGrow: 1,
                  justifyContent: 'center',
                  alignItems: 'center',
                  paddingHorizontal: wide ? 24 : 12,
                  paddingTop: headerOffset,
                  paddingBottom: dockHeight + 16,
                }}
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode={dismissMode}
                onScrollBeginDrag={dismissKeyboardOnNative}
              >
                {greeting}
              </ScrollView>
          )}
          {/* Prepare an empty scroll container on web before the first send. */}
          {(!isHome || Platform.OS === 'web') && (
            <>
              <GestureDetector gesture={pull.pan}>
                <Animated.View
                  key={threadKey ?? 'new'}
                  entering={Platform.OS !== 'web' && threadKey ? THREAD_ENTER : undefined}
                  style={[styles.column, isHome && { display: 'none' }]}
                  collapsable={false}
                >
              <ChatScrollView
                {...pull.handlers}
                ref={scroll}
                testID={isHome ? undefined : 'chat-thread-scroll'}
                style={[styles.column, Platform.OS === 'web' && ({ overflowAnchor: 'none' } as object)]}
                keyboardLiftBehavior="whenAtEnd"
                offset={inset.bottom}
                extraContentPadding={dockPadding}
                automaticallyAdjustContentInsets={false}
                contentInsetAdjustmentBehavior="never"
                contentContainerStyle={{
                  ...(wide ? desktopColumn : { width: '100%', paddingHorizontal: 14 }),
                  paddingTop: headerOffset + 16,
                  paddingBottom: Platform.OS === 'web' ? dockHeight + 16 : 16,
                  alignSelf: 'center',
                }}
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode={dismissMode}
                onScrollBeginDrag={(event) => {
                  pull.handlers.onScrollBeginDrag?.(event);
                  dismissKeyboardOnNative();
                }}
                onScroll={(event) => {
                  const n = event.nativeEvent;
                  const y = n.contentOffset.y;
                  pull.onScroll(y);
                  const distance = n.contentSize.height - y - n.layoutMeasurement.height;
                  // Web can clamp scrollTop while a streaming widget changes height.
                  // A layout correction is not a request to stop following the answer.
                  const shrink = Platform.OS === 'web'
                    ? Math.max(0, scrollHeight.current - n.contentSize.height) : 0;
                  const delta = scrollY.current - y - shrink;
                  upwardTravel.current = delta < 0 ? 0 : upwardTravel.current + delta;
                  const movedUp = upwardTravel.current > 8;
                  scrollHeight.current = n.contentSize.height;
                  scrollY.current = y;
                  // Let even short upward gestures pause a streaming reply.
                  if (distance <= 2 || (distance <= 100 && delta < 0)) {
                    upwardTravel.current = 0;
                    stickRef.current = true;
                    if (!atBottom) setAtBottom(true);
                    return;
                  }
                  if (movedUp) {
                    stickRef.current = false;
                    if (atBottom) setAtBottom(false);
                    return;
                  }
                  if (
                    focusedWidgetInputs.size ||
                    messageTarget ||
                    (composerFocused && !busy && !running)
                  ) {
                    if (atBottom) setAtBottom(false);
                  }
                }}
                scrollEventThrottle={16}
                onContentSizeChange={followBottom}
              >
              {!isHome && <Pressable
                onLayout={Platform.OS === 'web' ? undefined : measureThread}
                accessible={false}
                onPress={dismissKeyboardOnNative}
                style={[styles.thread, Platform.OS === 'web' ? ({ userSelect: 'text' } as object) : null]}
              >
                {!missing && messages.hasNextPage && (
                  <Button secondary disabled={!!currentSend || messages.isFetchingNextPage} onPress={() => {
                    stickRef.current = false;
                    setAtBottom(false);
                    void messages.fetchNextPage({ cancelRefetch: false });
                  }}>
                    Load earlier messages
                  </Button>
                )}
                {id && missing && (
                  <ConversationMissing onBack={() => void createChat()} />
                )}
                {loadingThread && <ChatThreadSkeleton />}
                {threadReady && !rows.length && (
                  <View style={{ paddingVertical: wide ? 80 : 40, alignItems: 'center', gap: 14 }}>
                    {greetingText}
                  </View>
                )}
              <WidgetActions.Provider value={widgetActions}>
              <FocusedWidgetInputs.Provider value={focusedWidgetInputs}>
              {rows.length > 0 && (
              <EditingDisabled.Provider value={busy || running || !settingsReady || savingSettings}>
              <MessageHistory scroll={scroll} highlighted={!!messageTarget} initialRows={initialHistoryRows(rows, width)}>
              {rows.map((message) => {
                const draft = draftsByMessage.get(message.id);
                return (
                  <Fragment key={sentKeys.current.get(message.id) ?? message.id}>
                    <MessageRow
                      entering={message.id === currentSend?.user.id || message.id === currentSend?.assistant.id}
                      message={message}
                      files={files.data}
                      highlighted={messageTarget === message.id}
                      editing={editingMessageId === message.id}
                      canRetry={!running && message.id === retryTargetId}
                      busy={message.branch
                        ? busy || running || !settingsReady || savingSettings
                        : (busy || running) && (message.id === editingMessageId || message.id === retryTargetId)}
                      passageOpen={passageOpenId === message.id}
                      onStartEdit={startEdit}
                      onCancelEdit={cancelEdit}
                      onSubmitEdit={submitEdit}
                      onRetry={openRetry}
                      onCitation={openCitation}
                      onTogglePassage={togglePassage}
                      onClosePassage={closePassage}
                      onSaveDocument={saveDocument}
                      onSelectVariant={selectVariant}
                      onDraft={setDraft}
                      onOpenFile={openFile}
                      onHighlightLayout={scrollToHighlight}
                      onError={setError}
                    />
                    {draft && (
                      <DraftLink
                        title={draft.title}
                        format={draft.format}
                        created={draft.status === 'created'}
                        onOpen={() => {
                          if (draft.status === 'created' && draft.file_id) openFile(draft.file_id);
                          else openDraft(draft.id);
                        }}
                      />
                    )}
                  </Fragment>
                );
              })}
              </MessageHistory>
              </EditingDisabled.Provider>
              )}
              {showPractice && prep && prep.stepsEnabled && prep.steps.length > 0 && !running && rows.at(-1)?.role === 'assistant' && (
                <PrepSteps
                  key={prep.steps.map((step) => `${step.kind}:${step.title}`).join('\n')}
                  steps={prep.steps}
                  disabled={busy || running}
                  onAttempt={attempt}
                />
              )}
              </FocusedWidgetInputs.Provider>
              </WidgetActions.Provider>

              {(snapshot.data?.tool_calls ?? [])
                .filter(
                  (tool) =>
                    KNOWN_TOOLS.has(tool.name) &&
                    // The image preview already shows progress. Keep failures visible.
                    !(['generate_image', 'edit_image'].includes(tool.name) &&
                      ['pending', 'executing', 'succeeded'].includes(tool.status)) &&
                    (running || tool.status === 'unknown' || tool.status === 'failed'),
                )
                .map((tool) => <ToolActivity key={tool.id} tool={tool} />)}
              {snapshot.data?.approvals.map((approval) => (
                <ApprovalCard key={approval.id} approval={approval} timezone={profile.data?.timezone} />
              ))}
              <RunUsage run={snapshot.data?.run} />
              {snapshot.data?.run.error_code && (
                <ErrorNotice
                  error={runErrorMessage(snapshot.data.run.error_code, language)}
                />
              )}
              {!missing && threadFailed && (
                <ReadFailure
                  queries={[chat, messages, runs]}
                  message={chat.isError
                    ? 'Could not load conversation details.'
                    : messages.isError
                      ? 'Could not load messages.'
                      : 'Could not load recent activity.'}
                />
              )}
              </Pressable>}
            </ChatScrollView>
                </Animated.View>
              </GestureDetector>
              {pull.preview && (
                <PullPreview {...pull.preview} top={headerOffset} bottom={dockHeight + 16}>
                  {greeting}
                </PullPreview>
              )}

            {!isHome && !atBottom && (
              <View style={[styles.jump, { bottom: dockHeight + 12 }]}>
                <Pressable
                  accessibilityRole="button"
                  testID="jump-latest"
                  accessibilityLabel="Jump to latest ↓"
                  onPress={() => {
                    clearMessageTarget();
                    stickRef.current = true;
                    setAtBottom(true);
                    jump();
                  }}
                  style={({ hovered }) => ({
                    width: 34,
                    height: 34,
                    borderRadius: 17,
                    backgroundColor: hovered ? c.hover : c.raised,
                    borderWidth: 1,
                    borderColor: c.border,
                    alignItems: 'center',
                    justifyContent: 'center',
                    ...(Platform.OS === 'web'
                      ? { boxShadow: '0 2px 10px rgba(0, 0, 0, 0.2)' }
                      : {}),
                  })}
                >
                  <ChatGptIcon name="arrowDown" size={16} color={c.text} />
                </Pressable>
              </View>
            )}
            </>
          )}
          <KeyboardStickyView
            enabled={Platform.OS !== 'web'}
            offset={stickyOffset}
            onLayout={onDockLayout}
            style={[styles.dock, fades.dock, { paddingBottom: inset.bottom }]}
          >
            {!showComposerSheet && !composerInSheet && composer}
          </KeyboardStickyView>
          <ModalPanel
            visible={showComposerSheet}
            onHidden={() => setComposerInSheet(false)}
            testID="composer-expanded-sheet"
            close={() => {
              setComposerExpanded(false);
              Keyboard.dismiss();
            }}
            desktopStyle={{ maxWidth: 876 }}
          >
            {composer}
          </ModalPanel>
        </View>
      </View>

      <ImageViewer url={viewer?.url ?? null} name={viewer?.name ?? ''} onClose={closeViewer} />
      {!wide && (
        <ConversationDrawer open={drawer} onOpenChange={setDrawer}>
          {sidebar(true)}
        </ConversationDrawer>
      )}

      <SearchModal
        visible={searchModalOpen}
        close={() => setSearchModalOpen(false)}
        conversations={conversations}
        onSelectChat={(cid) => openChat(cid)}
        onSelectMessage={(cid, mid) =>
          router.push({ pathname: '/chat/[id]', params: { id: cid, message: mid } } as Href)
        }
        onNewChat={() => void createChat()}
      />

      <SettingsModal
        visible={!!settingsTab}
        close={() => setSettingsTab(null)}
        initialTab={settingsTab ?? 'general'}
      />

      {Platform.OS !== 'web' && (
        <Dialog
          title="Attach photos or files"
          visible={dialog === 'attach'}
          close={() => setDialog(null)}
          onDismiss={launchAttachment}
        >
          {(
            [
              ['camera', 'camera', 'Take photo'],
              ['library', 'photo', 'Photo library'],
              ['file', 'paperclip', 'Choose file'],
            ] as const
          ).map(([source, icon, label]) => (
            <Pressable
              key={source}
              accessibilityRole="button"
              accessibilityLabel={label}
              onPress={() => {
                attachment.current = source;
                setDialog(null);
                if (Platform.OS !== 'ios') requestAnimationFrame(launchAttachment);
              }}
              style={({ pressed }) => ({
                flexDirection: 'row',
                alignItems: 'center',
                gap: 14,
                minHeight: 50,
                paddingHorizontal: 12,
                borderRadius: 14,
                backgroundColor: pressed ? c.hover : c.raised,
              })}
            >
              <ChatGptIcon name={icon} color={c.text} size={21} />
              <Text style={{ fontSize: ui.type.body, color: c.text }}>{label}</Text>
            </Pressable>
          ))}
        </Dialog>
      )}
      {!wide && (
        <Dialog
          title="Choose a model"
          visible={dialog === 'models'}
          close={() => setDialog(null)}
          header={
            <Field
              accessibilityLabel="Search models"
              placeholder="Search models"
              value={modelSearch}
              onChangeText={setModelSearch}
            />
          }
        >
          <ErrorNotice error={models.error} />
          {models.isPending && credential.data?.configured && (
            <FoolSpinner size={24} label="Loading models" />
          )}
          <ModelList
            showPopular={!modelSearch.trim()}
            models={(models.data ?? []).filter((m) =>
              `${m.name} ${m.id}`.toLowerCase().includes(modelSearch.toLowerCase()),
            )}
            selected={selectedModel}
            onSelect={(model) => void patch({ model_id: model.id })}
          />
        </Dialog>
      )}

      <Dialog
        title="Tools & conversation"
        visible={dialog === 'tools'}
        close={() => setDialog(null)}
      >
        <Text style={{ fontSize: ui.type.caption, color: c.muted, lineHeight: 19, marginBottom: 4 }}>
          Changes apply to the next run. Connect Google services in Settings.
        </Text>

        <View
          style={{
            borderRadius: ui.radius.card,
            backgroundColor: c.raised,
            borderWidth: 1,
            borderColor: c.borderSubtle,
            overflow: 'hidden',
          }}
        >
          {conversationSwitches.map(({ key, label, icon }, idx) => {
            const short = key === 'short_replies';
            const enabled = short
              ? id
                ? (chat.data?.short_replies ?? true)
                : homeShortReplies
              : activeTools.includes(key);
            const available = short || capabilities.data?.tools[key] === 'available';
            const disabled =
              savingSettings || (id ? !chat.data : busy || uploading) || (!available && !enabled);
            return (
              <Pressable
                key={key}
                accessibilityRole={short ? 'switch' : 'button'}
                accessibilityLabel={label}
                accessibilityState={{ checked: enabled, disabled }}
                aria-checked={enabled}
                disabled={disabled}
                onPress={() => {
                  haptic();
                  if (short) return void patch({ short_replies: !enabled });
                  void patch({
                    enabled_tools: enabled
                      ? activeTools.filter((g) => g !== key)
                      : [...activeTools, key],
                  });
                }}
                style={({ hovered, pressed }) => ({
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  paddingHorizontal: 14,
                  paddingVertical: 11,
                  borderTopWidth: idx > 0 ? StyleSheet.hairlineWidth : 0,
                  borderTopColor: c.borderSubtle,
                  backgroundColor: !disabled && (hovered || pressed) ? c.hover : 'transparent',
                  opacity: disabled ? 0.5 : 1,
                })}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                  <ChatGptIcon name={icon} size={16} color={c.text} />
                  <View style={{ flex: 1, gap: 1 }}>
                    <Text style={{ fontSize: ui.type.action, fontWeight: '500', color: c.text }}>{label}</Text>
                    {short && (
                      <Text style={{ fontSize: 12, color: c.muted }}>
                        Ask for details when you need them.
                      </Text>
                    )}
                    {!available && (
                      <Text style={{ fontSize: 12, color: c.subtle }}>Not connected</Text>
                    )}
                  </View>
                </View>
                <View
                  style={{
                    width: 38,
                    height: 22,
                    borderRadius: 11,
                    padding: 2,
                    justifyContent: 'center',
                    alignItems: enabled ? 'flex-end' : 'flex-start',
                    backgroundColor: enabled
                      ? c.success
                      : isDark
                        ? 'rgba(255,255,255,0.18)'
                        : '#d4d4d4',
                  }}
                >
                  <View
                    style={{
                      width: 18,
                      height: 18,
                      borderRadius: 9,
                      backgroundColor: '#ffffff',
                    }}
                  />
                </View>
              </Pressable>
            );
          })}
        </View>

        {!!id && (
          <View
            style={{
              borderRadius: ui.radius.card,
              backgroundColor: c.raised,
              borderWidth: 1,
              borderColor: c.borderSubtle,
              overflow: 'hidden',
              marginTop: 4,
            }}
          >
            {!wide && visibleMessages.length > 0 && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Summarize chat"
                disabled={running || busy}
                onPress={() => {
                  setDialog(null);
                  summarize();
                }}
                style={({ hovered, pressed }) => ({
                  flexDirection: 'row', alignItems: 'center', gap: ui.gap.medium,
                  paddingHorizontal: 14, minHeight: ui.target, opacity: running || busy ? 0.45 : 1,
                  backgroundColor: hovered || pressed ? c.hover : 'transparent',
                })}
              >
                <ChatGptIcon name="summary" size={ui.icon.secondary} color={c.muted} />
                <Text style={{ color: c.text, fontSize: ui.type.action }}>Summarize chat</Text>
              </Pressable>
            )}
            <Pressable
              accessibilityRole="button"
              onPress={() => setDialog('files')}
              style={({ hovered, pressed }) => ({
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                paddingHorizontal: 14,
                paddingVertical: 12,
                backgroundColor: hovered || pressed ? c.hover : 'transparent',
              })}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <ChatGptIcon name="library" size={16} color={c.text} />
                <Text style={{ fontSize: ui.type.action, color: c.text }}>Conversation files</Text>
              </View>
              <ChatGptIcon name="chevronRight" size={15} color={c.muted} />
            </Pressable>

            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setDialog(null);
                setWorkToolsOpen((v) => !v);
              }}
              style={({ hovered, pressed }) => ({
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                paddingHorizontal: 14,
                paddingVertical: 12,
                borderTopWidth: StyleSheet.hairlineWidth,
                borderTopColor: c.borderSubtle,
                backgroundColor: hovered || pressed ? c.hover : 'transparent',
              })}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <ChatGptIcon name="sliders" size={16} color={c.text} />
                <Text style={{ fontSize: ui.type.action, color: c.text }}>Work tools</Text>
              </View>
              <ChatGptIcon name="chevronRight" size={15} color={c.muted} />
            </Pressable>

            {!!menuTarget && (
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  togglePin(menuTarget.id);
                  setDialog(null);
                }}
                style={({ hovered, pressed }) => ({
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 10,
                  paddingHorizontal: 14,
                  paddingVertical: 12,
                  borderTopWidth: StyleSheet.hairlineWidth,
                  borderTopColor: c.borderSubtle,
                  backgroundColor: hovered || pressed ? c.hover : 'transparent',
                })}
              >
                <ChatGptIcon name="pin" size={16} color={c.text} />
                <Text style={{ fontSize: ui.type.action, color: c.text }}>
                  {pinnedIds.includes(menuTarget.id)
                    ? 'Unpin conversation'
                    : 'Pin conversation'}
                </Text>
              </Pressable>
            )}

            <Pressable
              accessibilityRole="button"
              disabled={!menuTarget}
              onPress={() => {
                if (menuTarget) sidebarActions.onRename(menuTarget);
                setDialog(null);
              }}
              style={({ hovered, pressed }) => ({
                flexDirection: 'row',
                alignItems: 'center',
                gap: 10,
                paddingHorizontal: 14,
                paddingVertical: 12,
                borderTopWidth: StyleSheet.hairlineWidth,
                borderTopColor: c.borderSubtle,
                backgroundColor: hovered || pressed ? c.hover : 'transparent',
              })}
            >
              <ChatGptIcon name="edit" size={16} color={c.text} />
              <Text style={{ fontSize: ui.type.action, color: c.text }}>Rename conversation</Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              disabled={!menuTarget}
              onPress={() => {
                if (menuTarget) sidebarActions.onDelete(menuTarget);
                setDialog(null);
              }}
              style={({ hovered, pressed }) => ({
                flexDirection: 'row',
                alignItems: 'center',
                gap: 10,
                paddingHorizontal: 14,
                paddingVertical: 12,
                borderTopWidth: StyleSheet.hairlineWidth,
                borderTopColor: c.borderSubtle,
                backgroundColor: hovered || pressed ? c.hover : 'transparent',
              })}
            >
              <ChatGptIcon name="trash" size={16} color={c.danger} />
              <Text style={{ fontSize: ui.type.action, color: c.danger, fontWeight: '500' }}>
                Delete conversation
              </Text>
            </Pressable>
          </View>
        )}
      </Dialog>

      <ConversationActionDialog
        action={conversationAction}
        close={() => setConversationAction(null)}
        saveSettings={saveSettings}
        saving={!!conversationAction && savingChats.has(conversationAction.target.id)}
        onDeleted={(deleted) => { if (deleted === chatIdRef.current) void createChat(); }}
        onConflict={(error) => {
          setDrawer(false);
          setError(error);
        }}
      />

      <Dialog title="Retry response?" visible={dialog === 'retry'} close={closeRetry}>
        <Copy>
          This starts a new model request using your OpenRouter balance. The previous attempt stays
          in history.
        </Copy>
        <Button disabled={!settingsReady || busy || running || savingSettings} onPress={() => void retry()}>Start new attempt</Button>
      </Dialog>

      <Dialog title="Conversation files" visible={dialog === 'files'} close={() => setDialog(null)}>
        {!files.data?.length && <Copy muted>No files attached yet.</Copy>}
        {files.data?.map((file) => (
          <Panel key={file.id}>
            <Copy translate={false}>{file.filename}</Copy>
            <Copy small muted>
              {file.status}
              {file.error_code ? ` · ${file.error_code.replaceAll('_', ' ')}` : ''}
            </Copy>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Button
                secondary
                disabled={
                  file.status !== 'ready' ||
                  selectedFiles.length >= 5 ||
                  selectedFiles.includes(file.id)
                }
                onPress={() => {
                  setSelectedFiles((old) => [...old, file.id]);
                  setDialog(null);
                }}
              >
                Attach
              </Button>
              <Button
                secondary
                onPress={() =>
                  void api(`/v1/files/${file.id}`, json('DELETE', undefined, file.version))
                    .then(() => {
                      setSelectedFiles((old) => old.filter((fid) => fid !== file.id));
                      void cache.invalidateQueries({ queryKey: ['files', id] });
                    })
                    .catch(setError)
                }
              >
                Remove file
              </Button>
            </View>
          </Panel>
        ))}
      </Dialog>
    </View>
  );
}
