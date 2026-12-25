import { ModalPanel } from './modal-panel';
import { GestureDetector } from 'react-native-gesture-handler';
import { PullPreview, useNewChatPull } from './new-chat-pull';
import { ui } from './ui-tokens';
import { ModelList } from './model-list';
import { ComposerInput, type ComposerHandle } from './composer-input';
import { EMPTY_SHAPE, sameShape, type ComposerShape } from './composer-shape';
import {
  readComposerDraft,
  readRetryAttachments,
  writeComposerDraft,
  writeRetryAttachments,
  type HeldFile,
} from './composer-drafts';
import { consumeDraft } from './draft-transfer';
import { Pressable, Text } from './locale-ui';
import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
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
import { LayoutAnimationConfig, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChatScrollView } from './chat-scroll-view';
import { ImageViewer } from './image-viewer';
import { useRouter, useLocalSearchParams, type Href } from 'expo-router';
import { ChatExtras, RunUsage } from './chat-extras';
import { openSource } from './open-source';
import {
  useInfiniteQuery,
  useQuery,
  useQueryClient,
  type InfiniteData,
} from '@tanstack/react-query';
import * as Crypto from 'expo-crypto';
import {
  ALL_TOOLS,
  emptyPrep,
  requestsPractice,
  isInterviewGoal,
  prepSnapshotSchema,
  type PrepSnapshot,
  type PrepStep,
  type WidgetActionRef,
} from '@ai-chat/contracts';
import { api, apiEnvelope, json } from './api';
import { useAuth } from './auth';
import { useTheme } from './theme';
import { useLocale } from './locale';
import { useCredential, useCapabilities, useModels, useProfile } from './queries';
import { useRun, activeStatus } from './use-run';
import type { RunEvent } from './stream';
import { Button, Copy, ErrorNotice, Field, Panel } from './ui';
import { ConversationMissing } from './conversation-missing';
import { Dialog } from './dialog';
import {
  ConversationSidebar,
  useSidebarTransition,
} from './sidebar';
import { ConversationDrawer } from './conversation-drawer';
import { SearchModal } from './search-modal';
import { SettingsModal, type SettingsTab } from './settings-modal';
import { FocusedWidgetInputs } from './generative-ui/input-focus';
import { clearWidgetState } from './generative-ui/persistence';
import { WidgetActions } from './generative-ui/widget-action';
import { ApprovalCard } from './approval';
import { AgentQuestionDock } from './agent-question';
import { clampDraftPanelWidth, DraftLink, DraftPanel } from './draft-panel';
import { PREP_PANEL_WIDTH, PrepPanel } from './prep-panel';
import { PrepSteps } from './prep-steps';
import { Attachment } from './attachment';
import { ComposerFrame } from './composer-frame';
import { GreetingName } from './greeting-name';
import { ChatThreadSkeleton, FoolSpinner } from './fool-spinner';
import { ChatGptIcon } from './chatgpt-icons';
import { haptic } from './motion';
import { ReasoningEffortButton } from './reasoning-effort';
import { MessageRow } from './message-row';
import { collapseAttempts } from './visible-messages';
import { usePinnedChats } from './pinned-chats';
import { pickedFromBrowserFile } from './upload-allow';
import { pickFile, pickFromCamera, pickFromLibrary, uploadPicked } from './upload';
import type { Conversation, DocumentDraft, Message, Run, FileRecord, Snapshot } from './types';

type MessagePage = { data: Message[]; next_cursor?: string | null };
type OptimisticSend = { navigation: number; usesDraft: boolean; user: Message; assistant: Message };

const HEADER_HEIGHT = 52;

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

// On web, Keyboard.dismiss blurs the focused input, so taps and scrolls in the thread
// would take focus away from the composer while an answer streams.
const dismissKeyboardOnNative = () => {
  if (Platform.OS !== 'web') Keyboard.dismiss();
};
const dismissMode =
  Platform.OS === 'ios' ? 'interactive' : Platform.OS === 'web' ? 'none' : 'on-drag';

function draftFromTool(tool: { name: string; safe_result?: unknown }) {
  if (tool.name !== 'draft_document' && tool.name !== 'create_document') return null;
  const data = (tool.safe_result as { data?: { draft_id?: unknown; title?: unknown; format?: unknown } } | null)?.data;
  if (typeof data?.draft_id !== 'string' || typeof data.title !== 'string') return null;
  return { id: data.draft_id, title: data.title, format: String(data.format ?? 'docx') };
}

const conversationSwitches = [
  { key: 'short_replies', label: 'Short replies', icon: 'summary' },
  { key: 'web', label: 'Web research', icon: 'globe' },
  { key: 'files', label: 'Photos & files', icon: 'paperclip' },
  { key: 'gmail', label: 'Gmail', icon: 'edit' },
  { key: 'calendar', label: 'Google Calendar', icon: 'scheduled' },
] as const;
const KNOWN_TOOLS = new Set<string>(ALL_TOOLS);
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
      <Text style={{ flex: 1, fontSize: 13, color: c.text }} numberOfLines={1} translate={false}>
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
  const { colors: c, isDark } = useTheme();
  const { language, t } = useLocale();
  const width = useWindowDimensions().width;
  const wide = width >= 1024;
  const [actionWidth, setActionWidth] = useState(wide ? 134 : 74);
  const inset = useSafeAreaInsets();
  const sidebarTransition = useSidebarTransition();
  const [drawer, setDrawer] = useState(false);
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
  const [workToolsOpen, setWorkToolsOpen] = useState(false);
  const [openDraftId, setOpenDraftId] = useState<string | null>(null);
  const [draftWidth, setDraftWidth] = useState<number | null>(null);
  const openDraftWidth = draftWidth ?? clampDraftPanelWidth(width / 2, width);
  const openDraft = useCallback((draftId: string) => {
    setWorkToolsOpen(false);
    setOpenDraftId(draftId);
  }, []);
  const [sidebarExpanded, setSidebarExpanded] = useState(true);
  const [searchModalOpen, setSearchModalOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab | null>(null);
  const [passageOpenId, setPassageOpenId] = useState<string | null>(null);
  const draftRef = useRef('');
  const draftSlot = useRef(activeId ?? 'home');
  const [homeShortReplies, setHomeShortReplies] = useState(true);
  const [homeTools, setHomeTools] = useState<Conversation['enabled_tools'] | null>(null);
  const [localFiles, setLocalFiles] = useState<HeldFile[]>([]);
  const composerInput = useRef<ComposerHandle>(null);
  const [shape, setShape] = useState<ComposerShape>(EMPTY_SHAPE);
  const onShapeChange = useCallback(
    (next: ComposerShape) => setShape((prev) => (sameShape(prev, next) ? prev : next)),
    [],
  );
  const setDraft = useCallback((text: string) => {
    draftRef.current = text;
    composerInput.current?.setText(text);
  }, []);
  const currentSend = optimisticSend?.navigation === navigation.current ? optimisticSend : null;
  const submittedSlot = useRef<string | null>(null);
  const sentKeys = useRef(new Map<string, string>());
  const [error, setError] = useState<unknown>(null);
  const pendingSettings = useRef(0);
  const [savingSettings, setSavingSettings] = useState(false);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const canSendRef = useRef(false);
  const [composerFocused, setComposerFocused] = useState(false);
  const [composerExpanded, setComposerExpanded] = useState(false);
  const [dialog, setDialog] = useState<
    'attach' | 'models' | 'tools' | 'rename' | 'delete' | 'retry' | 'files' | null
  >(null);
  const [targetChat, setTargetChat] = useState<Conversation | null>(null);
  const [modelSearch, setModelSearch] = useState('');
  const [title, setTitle] = useState('');
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [selectedFiles, setSelectedFiles] = useState<string[]>([]);
  const [atBottom, setAtBottom] = useState(true);
  const stickRef = useRef(true);
  const scrollY = useRef(0);
  const scrollHeight = useRef(0);
  const upwardTravel = useRef(0);
  const following = useRef(false);
  const [focusedWidgetInputs] = useState(() => new Set<string>());
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const pending = useRef<{ body: string; key: string; clientId: string } | null>(null);
  const sending = useRef(false);
  const profile = useProfile();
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

  useEffect(() => {
    const owner = profile.data?.id;
    const next = activeId ?? 'home';
    const promoting = draftSlot.current === 'home' && isLocallyCreated;
    if (owner && draftSlot.current !== next && submittedSlot.current !== draftSlot.current)
      writeComposerDraft(owner, draftSlot.current, draftRef.current);
    draftSlot.current = next;
    if (promoting) {
      if (owner) {
        writeComposerDraft(owner, next, draftRef.current);
        writeComposerDraft(owner, 'home', '');
      }
      return;
    }
    const transferred = owner ? consumeDraft(owner, next) : null;
    if (owner && transferred) writeComposerDraft(owner, next, transferred);
    setDraft(owner ? (transferred ?? readComposerDraft(owner, next)) : '');
    const restored = owner ? readRetryAttachments(owner, next) : undefined;
    setSelectedFiles(restored?.selected ?? []);
    setLocalFiles(restored?.local ?? []);
    setError(null);
    setEditingMessageId(null);
    setPassageOpenId(null);
    stickRef.current = true;
    scrollY.current = scrollHeight.current = upwardTravel.current = 0;
    setAtBottom(true);
  }, [activeId, profile.data?.id, setDraft, isLocallyCreated]);

  useEffect(() => {
    setOpenDraftId(null);
    setWorkToolsOpen(false);
  }, [activeId]);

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
    queryFn: () => api<Conversation>(`/v1/conversations/${id}`),
    enabled: !!id,
    refetchInterval: 30000,
  });
  const messages = useInfiniteQuery({
    queryKey: ['messages', id],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      apiEnvelope<Message[]>(
        `/v1/conversations/${id}/messages?tail=true&limit=50${pageParam ? '&before_seq=' + pageParam : ''}`,
      ),
    getNextPageParam: (page) => page.next_cursor ?? undefined,
    enabled: !!id && !currentSend,
  });
  const runs = useQuery({
    queryKey: ['runs', id],
    queryFn: () => api<Run[]>(`/v1/conversations/${id}/runs?limit=30`),
    enabled: !!id && !currentSend,
    refetchInterval: 10000,
  });
  const documentDrafts = useQuery({
    queryKey: ['document-drafts', id],
    queryFn: () => api<DocumentDraft[]>(`/v1/conversations/${id}/document-drafts`),
    enabled: !!id,
  });
  const files = useQuery({
    queryKey: ['files', id],
    queryFn: () => api<FileRecord[]>(`/v1/conversations/${id}/files`),
    enabled: !!id,
    refetchInterval: (query) =>
      query.state.data?.some((file) => file.status === 'pending_upload' || file.status === 'processing')
        ? 1500
        : 30000,
  });
  const targetMessage = useQuery({
    queryKey: ['message-context', params.message],
    queryFn: () => api<Message[]>(`/v1/messages/${params.message}/context`),
    enabled: !!params.message,
  });

  const latest = runs.data?.[0];
  const [prep, setPrep] = useState<PrepSnapshot | null>(null);
  const [prepCollapsed, setPrepCollapsed] = useState(true);
  const [prepSheet, setPrepSheet] = useState(false);
  const seenChat = useRef<string | null>(null);
  const seenChatReady = useRef(false);
  const chatIdRef = useRef(id);
  chatIdRef.current = id;
  const onRunEvent = useCallback((event: RunEvent) => {
    if (event.type !== 'run.completed') return;
    if (String(event.payload.conversation_id ?? '') !== (chatIdRef.current ?? '')) return;
    const parsed = prepSnapshotSchema.safeParse(event.payload.prep);
    if (!parsed.success) return;
    setPrep((local) =>
      local?.mode === 'coach' && parsed.data.mode === 'check' ? { ...parsed.data, mode: 'coach' } : parsed.data,
    );
  }, []);
  const snapshot = useRun(latest?.id, onRunEvent);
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
  const followBottom = useCallback(() => {
    if (following.current || !stickRef.current || params.message || focusedWidgetInputs.size) return;
    if (composerFocused && !busy && !running) return;
    following.current = true;
    scroll.current?.scrollToEnd({ animated: false });
    following.current = false;
  }, [params.message, focusedWidgetInputs, composerFocused, busy, running]);

  // The terminal event can arrive before the tool snapshot. Keep watching
  // this run until its draft arrives, without reopening closed or historic drafts.
  const awaitingDraft = useRef<string | null>(null);
  const draftRun = snapshot.data?.run;
  const latestDraft = snapshot.data?.tool_calls.map(draftFromTool).find(Boolean);
  useEffect(() => {
    if (latestDraft?.id && id && draftRun?.conversation_id === id)
      void cache.invalidateQueries({ queryKey: ['document-drafts', id] });
  }, [cache, id, latestDraft?.id, draftRun?.conversation_id]);
  useEffect(() => {
    if (!id || !latest || latest.conversation_id !== id) return;
    if (running) awaitingDraft.current = latest.id;
    if (awaitingDraft.current !== latest.id || draftRun?.id !== latest.id ||
        draftRun.status !== 'completed') return;
    const saved = documentDrafts.data?.find((draft) =>
      draft.assistant_message_id === latest.assistant_message_id);
    const draftId = saved?.id ?? latestDraft?.id;
    if (!draftId) return;
    awaitingDraft.current = null;
    if (saved?.status !== 'created') openDraft(draftId);
  }, [id, latest, running, draftRun, latestDraft?.id, documentDrafts.data, openDraft]);

  const draftsByMessage = new Map<string, Pick<DocumentDraft, 'id' | 'title' | 'format' | 'status' | 'file_id'>>();
  for (const draft of documentDrafts.data ?? []) {
    if (draft.assistant_message_id && !draftsByMessage.has(draft.assistant_message_id))
      draftsByMessage.set(draft.assistant_message_id, draft);
  }
  if (latestDraft && draftRun && draftRun.conversation_id === id &&
      !draftsByMessage.has(draftRun.assistant_message_id)) {
    draftsByMessage.set(draftRun.assistant_message_id, {
      ...latestDraft, format: latestDraft.format === 'pdf' ? 'pdf' : 'docx', status: 'draft', file_id: null,
    });
  }

  useEffect(() => {
    if (!id || running) return;
    void api(`/v1/conversations/${id}/seen`, { method: 'POST' })
      .then(() => cache.invalidateQueries({ queryKey: ['conversations'] }))
      .catch(() => undefined);
  }, [id, running, cache]);
  const retryTargetId = snapshot.data?.run.assistant_message_id ?? latest?.assistant_message_id;
  const currentModel = models.data?.find(
    (model) => model.id === (chat.data?.model_id ?? homeModel),
  );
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
  const visibleMessages = useMemo(() => {
    const list =
      messages.data?.pages
        .slice()
        .reverse()
        .flatMap((page) => page.data) ?? [];
    const merged = list.map((message) => (message.id === liveMessage?.id ? liveMessage : message));
    if (liveMessage && !merged.some((message) => message.id === liveMessage.id))
      merged.push(liveMessage);
    if (targetMessage.data) {
      for (const m of targetMessage.data) if (!merged.some((v) => v.id === m.id)) merged.push(m);
      merged.sort((a, b) => (BigInt(a.seq) < BigInt(b.seq) ? -1 : 1));
    }
    return collapseAttempts(merged);
  }, [messages.data, liveMessage, targetMessage.data]);

  const lastMessage = visibleMessages.at(-1);
  const showPractice = useMemo(() => !!prep?.steps.length && requestsPractice(
    visibleMessages.findLast(message => message.role === 'user')?.content ?? '',
  ), [prep, visibleMessages]);
  const replySuggestions =
    lastMessage?.role === 'assistant' && lastMessage.status === 'complete'
      ? (lastMessage.suggestions ?? [])
      : [];
  const isHome = !activeId && !visibleMessages.length && !currentSend;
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
      if (params.project) {
        const attached = await api<Conversation>(
          `/v1/conversations/${value.id}`,
          json('PATCH', { project_id: params.project }, value.version),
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
    const owner = profile.data?.id;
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

  async function patch(body: Partial<Conversation>, explicitTarget?: Conversation | null) {
    const target = explicitTarget ?? chat.data;
    if (!target) {
      if (body.model_id) setHomeModel(body.model_id);
      if (body.enabled_tools) setHomeTools(body.enabled_tools);
      if (body.short_replies !== undefined) setHomeShortReplies(body.short_replies);
      if (!body.enabled_tools && body.short_replies === undefined) setDialog(null);
      return;
    }
    pendingSettings.current++;
    setSavingSettings(true);
    try {
      const value = await api<Conversation>(
        `/v1/conversations/${target.id}`,
        json('PATCH', body, target.version),
      );
      cache.setQueryData(['conversation', target.id], value);
      void cache.invalidateQueries({ queryKey: ['conversations'] });
      if (chatIdRef.current !== id) return;
      setTargetChat(null);
      if (!body.enabled_tools && body.short_replies === undefined) setDialog(null);
    } catch (e) {
      setError(e);
      if (target.id === chatIdRef.current) await chat.refetch();
    } finally {
      if (--pendingSettings.current === 0) setSavingSettings(false);
    }
  }

  async function waitFilesReady(chatId: string, fileIds: string[]) {
    if (!fileIds.length) return;
    const deadline = Date.now() + 90_000;
    while (Date.now() < deadline) {
      const fresh = await api<FileRecord[]>(`/v1/conversations/${chatId}/files`);
      cache.setQueryData(['files', chatId], fresh);
      const failed = fileIds.find((fileId) => fresh.find((file) => file.id === fileId)?.status === 'failed');
      if (failed) throw new Error('Could not read file');
      if (fileIds.every((fileId) => fresh.some((file) => file.id === fileId && file.status === 'ready')))
        return;
      await new Promise((resolve) => setTimeout(resolve, 800));
    }
    throw new Error('Wait until every attachment is ready');
  }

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
      pendingSettings.current ||
      sending.current ||
      running ||
      uploading ||
      (widget && (!auth.session || widget.conversationId !== activeId)) ||
      !credential.data?.configured ||
      !(chat.data?.model_id ?? homeModel) ||
      (!widget && (incompatible || imageIncompatible || !fileReady)) ||
      (widget && !toolAction && widgetModelError) ||
      (!toolAction && !outgoingText.trim() && !outgoingFiles.length && !outgoingLocal.length)
    )
      return false;
    sending.current = true;
    setBusy(true);
    setError(null);
    dismissKeyboardOnNative();
    const draftOwner = profile.data?.id;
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
    setPrep(current => current ? { ...current, steps: [] } : null);
    setOptimisticSend({ navigation: epoch, usesDraft: !overridden, user, assistant });
    stickRef.current = true;
    setAtBottom(true);
    if (!overridden) {
      submittedSlot.current = draftSlotId;
      if (draftOwner) {
        writeComposerDraft(draftOwner, draftSlotId, outgoingText);
        writeRetryAttachments(draftOwner, attachmentSlot, { selected: outgoingFiles, local: outgoingLocal });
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
        data.sort((a, b) => BigInt(a.seq) < BigInt(b.seq) ? -1 : 1);
        return { pages: [{ ...tail, data }, ...earlier], pageParams: old?.pageParams ?? [null] };
      });
      cache.setQueryData(runsKey, (old: Run[] | undefined) => [
        old?.find((item) => item.id === run.id) ?? run,
        ...(old ?? []).filter((item) => item.id !== run.id),
      ]);
      setOptimisticSend(null);
      const originalDraftHidden = navigation.current === epoch || draftSlot.current !== draftSlotId || !draftRef.current;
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
        const restoreSlot = draftSlotId === 'home' && navigation.current !== epoch
          ? (targetId ?? draftSlotId)
          : draftSlotId;
        if (draftOwner) {
          if (attachmentSlot !== restoreSlot) writeRetryAttachments(draftOwner, attachmentSlot);
          writeRetryAttachments(draftOwner, restoreSlot, { selected, local });
          if (!readComposerDraft(draftOwner, restoreSlot)) writeComposerDraft(draftOwner, restoreSlot, outgoingText);
          if (restoreSlot !== draftSlotId && (draftSlot.current !== draftSlotId || !draftRef.current)
            && readComposerDraft(draftOwner, draftSlotId) === outgoingText)
            writeComposerDraft(draftOwner, draftSlotId, '');
        }
        if (draftSlot.current === restoreSlot && (restoreSlot !== 'home' || navigation.current === epoch)) {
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

  async function retry() {
    if (pendingSettings.current) return;
    setDialog(null);
    const user = [...visibleMessages].reverse().find((message) => message.role === 'user');
    if (!user) return;
    setBusy(true);
    try {
      await api(
        `/v1/messages/${user.id}/retry`,
        json('POST', prep ? { prep } : {}, undefined, Crypto.randomUUID()),
      );
      await cache.invalidateQueries({ queryKey: ['runs', id] });
      await cache.invalidateQueries({ queryKey: ['messages', id] });
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  const startEdit = useCallback((messageId: string) => setEditingMessageId(messageId), []);
  const selectVariant = useCallback(
    async (messageId: string, variantId: string) => {
      if (!id) return;
      setError(null);
      try {
        await api(`/v1/messages/${messageId}/select-variant`, {
          ...json('POST', { message_id: variantId }),
        });
        haptic();
        await cache.invalidateQueries({ queryKey: ['messages', id] });
      } catch (e) {
        setError(e);
      }
    },
    [cache, id],
  );
  const cancelEdit = useCallback(() => setEditingMessageId(null), []);
  const submitEdit = useCallback(
    async (messageId: string, text: string) => {
      if (!id || pendingSettings.current) return false;
      setError(null);
      try {
        const value = await api<{ run: Run }>(
          `/v1/messages/${messageId}/edit`,
          json('POST', { text }, undefined, Crypto.randomUUID()),
        );
        haptic();
        cache.setQueryData(['runs', id], (old: Run[] | undefined) => [value.run, ...(old ?? [])]);
        setEditingMessageId(null);
        setAtBottom(true);
        void cache.invalidateQueries({ queryKey: ['messages', id] });
        return true;
      } catch (e) {
        setError(e);
        return false;
      }
    },
    [cache, id],
  );
  const openRetry = useCallback(() => setDialog('retry'), []);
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
  const openFile = useCallback(
    (fileId: string) => {
      const known = cache
        .getQueryData<FileRecord[]>(['files', id])
        ?.find((file) => file.id === fileId);
      void api<{ url: string }>(`/v1/files/${fileId}/download`)
        .then((value) => {
          if (known?.detected_mime?.startsWith('image/'))
            setViewer({ url: value.url, name: known.filename });
          else void Linking.openURL(value.url);
        })
        .catch((error: unknown) => {
          if (error instanceof Error && 'code' in error && error.code === 'ATTACHMENT_UNAVAILABLE')
            setError(new Error('Attachment temporarily unavailable'));
          else setError(error);
        });
    },
    [cache, id],
  );
  const scrollToHighlight = useCallback((y: number) => {
    scroll.current?.scrollTo({ y: Math.max(0, y - 30), animated: false });
  }, []);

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
      if (epoch === navigation.current && !activeId && Platform.OS === 'web' && typeof window !== 'undefined') {
        window.history.replaceState(null, '', `/chat/${chatId}`);
      }
    } catch (e) {
      if (epoch === navigation.current) setError(e);
    } finally {
      setUploading(false);
    }
  }

  async function removeChat() {
    const target = targetChat ?? chat.data;
    if (!target) return;
    try {
      await api(`/v1/conversations/${target.id}`, json('DELETE', undefined, target.version));
      if (target.id === id) void createChat();
      if (auth.session?.user.id) clearWidgetState(auth.session.user.id, target.id);
      cache.removeQueries({ queryKey: ['conversation', target.id], exact: true });
      cache.removeQueries({ queryKey: ['messages', target.id], exact: true });
      setDialog(null);
      setTargetChat(null);
      await cache.invalidateQueries({ queryKey: ['conversations'] });
    } catch (e) {
      setError(e);
    }
  }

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
  const onComposerText = useCallback(
    (text: string) => {
      const owner = profile.data?.id;
      if (owner) writeComposerDraft(owner, activeId ?? 'home', text);
    },
    [activeId, profile.data?.id],
  );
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
  const getDraft = useCallback(() => draftRef.current, []);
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
      onRename: (item: Conversation) => {
        setTargetChat(item);
        setTitle(item.title);
        setDialog('rename');
      },
      onDelete: (item: Conversation) => {
        setTargetChat(item);
        setDialog('delete');
      },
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

  const fileReady = selectedFiles.every((fileId) =>
    files.data?.some((file) => file.id === fileId && file.status === 'ready'),
  );
  const attachmentCount = selectedFiles.length + localFiles.length;
  const canSendReply =
    !savingSettings &&
    !busy &&
    !uploading &&
    !!credential.data?.configured &&
    !!(chat.data?.model_id ?? homeModel) &&
    !incompatible &&
    !imageIncompatible &&
    fileReady &&
    !localFiles.length;
  const canSend = canSendReply && (shape.hasText || selectedFiles.length > 0);
  canSendRef.current = canSend;
  const removeAttachment = useCallback((key: string) => {
    setSelectedFiles((previous) => previous.filter((fileId) => fileId !== key));
    setLocalFiles((previous) => previous.filter((file) => file.key !== key));
    const owner = profile.data?.id;
    if (!owner) return;
    for (const slot of new Set([draftSlot.current, id ?? draftSlot.current])) {
      const saved = readRetryAttachments(owner, slot);
      if (saved) writeRetryAttachments(owner, slot, {
        selected: saved.selected.filter((fileId) => fileId !== key),
        local: saved.local.filter((file) => file.key !== key),
      });
    }
  }, [id, profile.data?.id]);

  const webEnabled = activeTools.includes('web');
  const webAvailable = capabilities.data?.tools.web === 'available';
  const multilineComposer = shape.multiline || attachmentCount > 0;
  const stackedComposer = multilineComposer || composerExpanded || (!wide && shape.hasText);

  const attachBtn = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Attach photos or files"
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
        <FoolSpinner size={20} label="Uploading attachment" />
      ) : (
        <ChatGptIcon name="plus" size={20} color={c.text} />
      )}
    </Pressable>
  );

  const toolsBtn = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Choose tools"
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
            fontSize: 13,
            fontWeight: '500',
            color: webEnabled && webAvailable ? c.info : c.muted,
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
      {!credential.data?.configured && (
        <Button secondary onPress={() => router.push('/onboarding/key')}>
          Add your OpenRouter key to send a message
        </Button>
      )}
      {incompatible && (
        <ErrorNotice error={toolError} />
      )}
      <ErrorNotice error={error} />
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

      {snapshot.data?.questions?.[0] && <AgentQuestionDock question={snapshot.data.questions[0]} />}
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
              <Text translate={false} numberOfLines={1} style={{ fontSize: 14, color: c.text }}>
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
              {!!id && !!currentModel?.reasoning_efforts?.length && (
                <ReasoningEffortButton
                  key={JSON.stringify([id, currentModel.id, currentModel.reasoning_efforts])}
                  efforts={currentModel.reasoning_efforts}
                  value={chat.data?.reasoning_effort && currentModel.reasoning_efforts.includes(chat.data.reasoning_effort)
                    ? chat.data.reasoning_effort : null}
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

  const loadingThread =
    !!id &&
    createdChat?.id !== id &&
    !visibleMessages.length &&
    !currentSend &&
    (chat.isPending || messages.isPending);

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
  const modelLabel = (currentModel?.name ?? 'Claude Haiku 5.5').replace(
    /^(Google|OpenAI|Anthropic): /,
    '',
  );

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
          style={[
            { width: sidebarExpanded ? 260 : 52, flexShrink: 0, zIndex: 20 },
            sidebarTransition,
          ]}
        >
          <View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 }}>
            {sidebar()}
          </View>
        </View>
      )}

      <View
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
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Open conversation history"
                onPress={() => setDrawer(true)}
                style={({ hovered, pressed }) => ({
                  width: 36,
                  height: 36,
                  borderRadius: ui.radius.pill,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: hovered || pressed ? c.hover : wide ? 'transparent' : c.control,
                })}
              >
                <ChatGptIcon name="sidebarHidden" size={18} color={c.muted} />
              </Pressable>
            )}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Choose model"
              onPress={() => setDialog(dialog === 'models' ? null : 'models')}
              style={({ hovered, pressed }) => ({
                height: 38,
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
              onPress={() => {
                if (prepBlocked) return;
                if (wide) setPrepCollapsed((value) => !value);
                else setPrepSheet((value) => !value);
              }}
              style={({ hovered, pressed }) => ({
                height: 36,
                paddingHorizontal: wide ? 10 : 9,
                borderRadius: ui.radius.pill,
                alignItems: 'center',
                justifyContent: 'center',
                opacity: prepBlocked ? 0.4 : 1,
                backgroundColor: hovered || pressed ? c.hover : wide ? 'transparent' : c.control,
              })}
            >
              {wide ? (
                <Text style={{ fontSize: 13, fontWeight: '600', color: c.text }}>Progress</Text>
              ) : (
                <ChatGptIcon name="progress" size={18} color={c.text} />
              )}
            </Pressable>
            {!!id && visibleMessages.length > 0 && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Summarize chat"
                disabled={running || busy}
                onPress={summarize}
                style={({ hovered, pressed }) => ({
                  height: 36,
                  paddingHorizontal: wide ? 10 : 9,
                  borderRadius: ui.radius.pill,
                  alignItems: 'center',
                  justifyContent: 'center',
                  opacity: running || busy ? 0.4 : 1,
                  backgroundColor: hovered || pressed ? c.hover : wide ? 'transparent' : c.control,
                })}
              >
                {wide ? (
                  <Text style={{ fontSize: 13, fontWeight: '600', color: c.text }}>Summarize</Text>
                ) : (
                  <ChatGptIcon name="summary" size={18} color={c.text} />
                )}
              </Pressable>
            )}
            {!!id && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Conversation menu"
                onPress={() => {
                  setTargetChat(chat.data ?? null);
                  setDialog('tools');
                }}
                style={({ hovered, pressed }) => ({
                  width: 36,
                  height: 36,
                  borderRadius: ui.radius.pill,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: hovered || pressed ? c.hover : wide ? 'transparent' : c.control,
                })}
              >
                <ChatGptIcon name="dots" size={17} color={c.muted} />
              </Pressable>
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
                    fontSize: 14,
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
                  selected={chat.data?.model_id ?? homeModel}
                  onSelect={(model) => void patch({ model_id: model.id })}
                />
              </ScrollView>
            </View>
          </>
        )}

        <ChatExtras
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

        <View style={styles.column}>
          {isHome ? (
              <ScrollView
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
          ) : (
            <>
              <GestureDetector gesture={pull.pan}>
                <View style={styles.column} collapsable={false}>
              <ChatScrollView
                {...pull.handlers}
                ref={scroll}
                testID="chat-thread-scroll"
                style={styles.column}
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
                  const near = y + n.layoutMeasurement.height >= n.contentSize.height - 100;
                  // Web can clamp scrollTop while a streaming widget changes height.
                  // A layout correction is not a request to stop following the answer.
                  const shrink = Platform.OS === 'web'
                    ? Math.max(0, scrollHeight.current - n.contentSize.height) : 0;
                  const delta = scrollY.current - y - shrink;
                  upwardTravel.current = delta < 0 ? 0 : upwardTravel.current + delta;
                  const movedUp = upwardTravel.current > 8;
                  scrollHeight.current = n.contentSize.height;
                  scrollY.current = y;
                  if (near) {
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
                    params.message ||
                    (composerFocused && !busy && !running)
                  ) {
                    if (atBottom) setAtBottom(false);
                  }
                }}
                scrollEventThrottle={16}
                onContentSizeChange={followBottom}
              >
              <Pressable
                accessible={false}
                onLayout={followBottom}
                onPress={dismissKeyboardOnNative}
                style={[styles.thread, Platform.OS === 'web' ? ({ userSelect: 'text' } as object) : null]}
              >
                {messages.hasNextPage && (
                  <Button secondary disabled={!!currentSend} onPress={() => void messages.fetchNextPage()}>
                    Load earlier messages
                  </Button>
                )}
                {id && chat.isError && (
                  <ConversationMissing onBack={() => void createChat()} />
                )}
                {loadingThread && <ChatThreadSkeleton />}
                {!loadingThread && !chat.isError && !rows.length && (
                  <View style={{ paddingVertical: wide ? 80 : 40, alignItems: 'center', gap: 14 }}>
                    {greetingText}
                  </View>
                )}
              <WidgetActions.Provider value={widgetActions}>
              <FocusedWidgetInputs.Provider value={focusedWidgetInputs}>
              <LayoutAnimationConfig skipEntering={loadingThread}>
              {rows.map((message) => {
                const draft = draftsByMessage.get(message.id);
                return (
                  <Fragment key={sentKeys.current.get(message.id) ?? message.id}>
                    <MessageRow
                      message={message}
                      files={files.data}
                      highlighted={params.message === message.id}
                      editing={editingMessageId === message.id}
                      canRetry={!running && message.id === retryTargetId}
                      busy={busy || running}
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
              {showPractice && prep && prep.stepsEnabled && prep.steps.length > 0 && !running && rows.at(-1)?.role === 'assistant' && (
                <PrepSteps
                  key={prep.steps.map((step) => `${step.kind}:${step.title}`).join('\n')}
                  steps={prep.steps}
                  disabled={busy || running}
                  onAttempt={attempt}
                />
              )}
              </LayoutAnimationConfig>
              </FocusedWidgetInputs.Provider>
              </WidgetActions.Provider>

              {(snapshot.data?.tool_calls ?? [])
                .filter(
                  (tool) =>
                    KNOWN_TOOLS.has(tool.name) &&
                    (running || tool.status === 'unknown' || tool.status === 'failed'),
                )
                .map((tool) => {
                  const active = tool.status === 'executing' || tool.status === 'pending';
                  const failed = tool.status === 'failed' || tool.status === 'unknown';
                  return (
                    <View
                      key={tool.id}
                      testID="tool-activity-pill"
                      style={{
                        alignSelf: 'flex-start',
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 8,
                        paddingHorizontal: 12,
                        paddingVertical: 6,
                        borderRadius: 9999,
                        backgroundColor: c.raised,
                        borderWidth: 1,
                        borderColor: failed ? c.danger : c.borderSubtle,
                      }}
                    >
                      {active ? (
                        <View
                          testID="chatgpt-thinking-dot"
                          style={{
                            width: 7,
                            height: 7,
                            borderRadius: 4,
                            backgroundColor: c.info,
                          }}
                        />
                      ) : (
                        <ChatGptIcon
                          name={failed ? 'close' : 'check'}
                          size={12}
                          color={failed ? c.danger : c.muted}
                        />
                      )}
                      <Text
                        style={{
                          fontSize: 12.5,
                          color: failed ? c.danger : c.muted,
                          fontWeight: '500',
                        }}
                      >
                        {tool.name.replaceAll('_', ' ')} · {tool.status}
                      </Text>
                      {tool.status === 'unknown' && (
                        <Text style={{ fontSize: 12, color: c.danger }}>
                          Outcome unconfirmed. Check the provider before trying again.
                        </Text>
                      )}
                    </View>
                  );
                })}
              {snapshot.data?.approvals.map((approval) => (
                <ApprovalCard key={approval.id} approval={approval} />
              ))}
              <RunUsage run={snapshot.data?.run} />
              {snapshot.data?.run.error_code && (
                <ErrorNotice
                  error={new Error(snapshot.data.run.error_code.replaceAll('_', ' ').toLowerCase())}
                />
              )}
              <ErrorNotice error={messages.error ?? runs.error} />
              </Pressable>
            </ChatScrollView>
                </View>
              </GestureDetector>
              {pull.preview && (
                <PullPreview {...pull.preview} top={headerOffset} bottom={dockHeight + 16}>
                  {greeting}
                </PullPreview>
              )}

            {!atBottom && (
              <View style={[styles.jump, { bottom: dockHeight + 12 }]}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Jump to latest ↓"
                  onPress={() => {
                    stickRef.current = true;
                    setAtBottom(true);
                    scroll.current?.scrollToEnd({ animated: true });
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
              <Text style={{ fontSize: 16, color: c.text }}>{label}</Text>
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
            selected={chat.data?.model_id ?? homeModel}
            onSelect={(model) => void patch({ model_id: model.id })}
          />
        </Dialog>
      )}

      <Dialog
        title="Tools & conversation"
        visible={dialog === 'tools'}
        close={() => setDialog(null)}
      >
        <Text style={{ fontSize: 13, color: c.muted, lineHeight: 19, marginBottom: 4 }}>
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
                    <Text style={{ fontSize: 14, fontWeight: '500', color: c.text }}>{label}</Text>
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
                <Text style={{ fontSize: 14, color: c.text }}>Conversation files</Text>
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
                <Text style={{ fontSize: 14, color: c.text }}>Work tools</Text>
              </View>
              <ChatGptIcon name="chevronRight" size={15} color={c.muted} />
            </Pressable>

            {!!(targetChat ?? chat.data) && (
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  const current = targetChat ?? chat.data;
                  if (current) togglePin(current.id);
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
                <Text style={{ fontSize: 14, color: c.text }}>
                  {pinnedIds.includes((targetChat ?? chat.data)!.id)
                    ? 'Unpin conversation'
                    : 'Pin conversation'}
                </Text>
              </Pressable>
            )}

            <Pressable
              accessibilityRole="button"
              onPress={() => {
                const current = targetChat ?? chat.data;
                setTitle(current?.title ?? '');
                setDialog('rename');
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
              <Text style={{ fontSize: 14, color: c.text }}>Rename conversation</Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              onPress={() => setDialog('delete')}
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
              <Text style={{ fontSize: 14, color: c.danger, fontWeight: '500' }}>
                Delete conversation
              </Text>
            </Pressable>
          </View>
        )}
      </Dialog>

      <Dialog
        title="Rename conversation"
        visible={dialog === 'rename'}
        close={() => {
          setTargetChat(null);
          setDialog(null);
        }}
      >
        <Field accessibilityLabel="Conversation title" value={title} onChangeText={setTitle} />
        <Button
          disabled={!title.trim()}
          onPress={() => void patch({ title: title.trim() }, targetChat)}
        >
          Save title
        </Button>
      </Dialog>

      <Dialog
        title="Delete conversation?"
        visible={dialog === 'delete'}
        close={() => {
          setTargetChat(null);
          setDialog(null);
        }}
      >
        <Copy>
          Tasks will stop and this conversation and its documents will be removed. Private upload
          links may take up to two hours to expire before physical cleanup finishes.
        </Copy>
        <Button danger onPress={() => void removeChat()}>
          Delete conversation
        </Button>
      </Dialog>

      <Dialog title="Retry response?" visible={dialog === 'retry'} close={() => setDialog(null)}>
        <Copy>
          This starts a new model request using your OpenRouter balance. The previous attempt stays
          in history.
        </Copy>
        <Button onPress={() => void retry()}>Start new attempt</Button>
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
