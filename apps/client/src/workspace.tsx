import { ui } from './ui-tokens';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { transferDraft } from './draft-transfer';
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import * as Clipboard from 'expo-clipboard';
import { Platform, ScrollView, Share, View, useWindowDimensions } from 'react-native';
import { useRouter, useLocalSearchParams, type Href } from 'expo-router';
import { Dialog } from './dialog';
import { ModelList } from './model-list';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  workflowPrompts,
  type z,
  type projectSchema,
  type documentSchema,
  type documentSummarySchema,
  type scheduleSchema,
} from '@ai-chat/contracts';
import { api, ApiError, apiEnvelope, authorizedFetch, json } from './api';
import { accountScope } from './account-scope';
import { documentEdits, forgetDocumentEdits, hasEdits } from './document-edits';
import { useAuth } from './auth';
import { useTheme } from './theme';
import { Button, Copy, ErrorNotice, Field, Panel, Choice } from './ui';
import { Text } from './locale-ui';
import { Markdown } from './markdown';
import { useModels, useCredential, useProfile, useCapabilities } from './queries';
import { useLocale } from './locale';
import { ConversationSidebar, useSidebarMotion } from './sidebar';
import { ConversationDrawer } from './conversation-drawer';
import { IconButton } from './icon-button';
import { ConversationActionDialog, type ConversationAction } from './conversation-action-dialog';
import { usePinnedChats } from './pinned-chats';
import { SearchModal } from './search-modal';
import { EmptySection, SectionAction, SectionItem, SectionFormHeader } from './workspace-section';
import { SettingsModal } from './settings-modal';
import type { Conversation } from './types';
export type Project = z.infer<typeof projectSchema>;
export type Document = z.infer<typeof documentSchema>;
export type Schedule = z.infer<typeof scheduleSchema>;
export function useProjects(enabled: boolean) {
  return useQuery({
    queryKey: ['projects'], enabled,
    queryFn: ({ signal }) => api<Project[]>('/v1/projects', { signal }),
  });
}
export function useDocuments(enabled: boolean) {
  return useInfiniteQuery({
    queryKey: ['documents', 'summary'],
    enabled,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam, signal }) =>
      apiEnvelope<z.infer<typeof documentSummarySchema>[]>(
        '/v1/documents?view=summary' + (pageParam ? '&cursor=' + encodeURIComponent(pageParam) : ''),
        { signal },
      ),
    getNextPageParam: (page) => page.next_cursor ?? undefined,
    select: (result) => result.pages.flatMap((page) => page.data),
  });
}
export function useDocument(id: string | undefined) {
  return useQuery({
    queryKey: ['document', id],
    queryFn: ({ signal }) => api<Document>(`/v1/documents/${id}`, { signal }),
    enabled: !!id,
  });
}
export function MoreDocuments({ list }: { list: ReturnType<typeof useDocuments> }) {
  if (!list.hasNextPage) return null;
  return (
    <Button secondary disabled={list.isFetchingNextPage}
      onPress={() => void list.fetchNextPage({ cancelRefetch: false })}>
      Load more documents
    </Button>
  );
}
export async function exportDocument(doc: Document, format: 'md' | 'html') {
  const { signal } = accountScope();
  const response = await authorizedFetch(`/v1/documents/${doc.id}/export?format=${format}`);
  const text = await response.text();
  if (signal.aborted) return;
  if (Platform.OS === 'web') {
    const url = URL.createObjectURL(
      new Blob([text], { type: format === 'html' ? 'text/html' : 'text/markdown' }),
    );
    const a = window.document.createElement('a');
    a.href = url;
    a.download = `${doc.title.replace(/[^\p{L}\p{N} ._-]/gu, '_')}.${format}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } else await Share.share({ title: doc.title, message: text });
}
export function DocumentEditor({
  document: source,
  onRefine,
}: {
  document: Document;
  onRefine?: (prompt: string) => void;
}) {
  const [{ signal }] = useState(accountScope);
  const [editor] = useState(() => documentEdits(signal, source));
  const edit = useSyncExternalStore(editor.subscribe, editor.read, editor.read);
  const { base: doc, title, content, selection, replacement, instruction, busy, error } = edit;
  const [preview, setPreview] = useState(false);
  const [showVersions, setShowVersions] = useState(false);
  const [copied, setCopied] = useState(false);
  const [actionError, setActionError] = useState<unknown>();
  const conflict = error instanceof ApiError && error.code === 'VERSION_CONFLICT';
  const cache = useQueryClient();
  useLayoutEffect(() => editor.receive(source), [editor, source]);
  const versions = useQuery({
    queryKey: ['document-versions', doc.id, doc.version],
    queryFn: () => api<(Document & { document_id: string })[]>(`/v1/documents/${doc.id}/revisions`),
    enabled: showVersions,
  });
  async function save(mode: 'save' | 'replace' | 'reload' = 'save') {
    const submitted = editor.read();
    if (submitted.busy || signal.aborted) return;
    const range = mode === 'replace';
    const reload = mode === 'reload';
    setCopied(false);
    setActionError(null);
    editor.update({ busy: true, error: reload ? error : null });
    try {
      const updated = await api<Document>(
        range ? `/v1/documents/${doc.id}/replace` : `/v1/documents/${doc.id}`,
        reload ? undefined : json(
          range ? 'POST' : 'PATCH',
          range
            ? {
                ...selection,
                expected: doc.content.slice(selection.start, selection.end),
                replacement,
              }
            : { title, content, project_id: doc.project_id },
          doc.version,
        ),
      );
      if (signal.aborted) return;
      editor.saved(submitted, updated, range);
      const newer = (current?: Document) => current && current.version > updated.version ? current : updated;
      cache.setQueryData<Document>(['document', updated.id], newer);
      void cache.invalidateQueries({ queryKey: ['documents'] });
    } catch (e) {
      if (reload) setActionError(e);
      editor.update({ busy: false, error: reload ? error : e });
    }
  }
  return (
    <Panel testID="document-editor">
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <Copy>Document · version {doc.version}</Copy>
        {hasEdits(edit) && <Copy small muted>Unsaved changes</Copy>}
      </View>
      <Field accessibilityLabel="Document title" value={title} onChangeText={(title) => editor.update({ title })} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <Button quiet secondary onPress={() => setPreview(!preview)}>
          {preview ? 'Edit' : 'Preview'}
        </Button>
        <Button disabled={busy || conflict} onPress={() => void save()}>
          Save version
        </Button>
        <Button quiet secondary onPress={() => setShowVersions(!showVersions)}>
          Versions
        </Button>
        <Button quiet secondary onPress={() => void exportDocument(doc, 'md').catch(setActionError)}>
          Export Markdown
        </Button>
        <Button quiet secondary onPress={() => void exportDocument(doc, 'html').catch(setActionError)}>
          Export HTML
        </Button>
      </View>
      {preview ? (
        <Markdown text={content} />
      ) : (
        <Field
          accessibilityLabel="Document content"
          multiline
          value={content}
          onChangeText={(content) => editor.update({ content })}
          onSelectionChange={(e) => editor.update({ selection: e.nativeEvent.selection })}
          style={{ minHeight: 220, maxHeight: 420, textAlignVertical: 'top', borderRadius: 16 }}
        />
      )}
      {selection.end > selection.start && (
        <>
          <Copy small>Selected passage</Copy>
          <Copy translate={false}>{content.slice(selection.start, selection.end)}</Copy>
          <Field
            accessibilityLabel="Replace selected passage"
            placeholder="Replacement text"
            multiline
            value={replacement}
            onChangeText={(replacement) => editor.update({ replacement })}
          />
          <Button
            secondary
            disabled={busy || conflict || content !== doc.content}
            onPress={() => void save('replace')}
          >
            Replace selection and save
          </Button>
        </>
      )}
      {onRefine && (
        <>
          <Field
            accessibilityLabel="Document revision instruction"
            placeholder="How should the selected passage or document change?"
            value={instruction}
            onChangeText={(instruction) => editor.update({ instruction })}
          />
          <Button
            secondary
            disabled={!instruction.trim()}
            onPress={() =>
              onRefine(
                `Revise the following ${selection.end > selection.start ? 'selected passage' : 'document'} according to my instruction. Return only the revised text.\nInstruction: ${instruction}\n\n${selection.end > selection.start ? content.slice(selection.start, selection.end) : content}`,
              )
            }
          >
            Prepare revision in chat
          </Button>
          <Copy small muted>
            Review the answer, then paste it into the document or selection replacement. Sending
            uses the selected model.
          </Copy>
        </>
      )}
      {showVersions &&
        versions.data?.map((v) => (
          <Button
            key={v.version}
            secondary
            onPress={() => {
              editor.update({ title: v.title, content: v.content, selection: { start: 0, end: 0 } });
              setPreview(false);
            }}
          >
            Load version {v.version} into editor
          </Button>
        ))}
      <ErrorNotice error={actionError ?? error ?? versions.error} />
      {conflict && (
        <>
          <Copy>This draft changed elsewhere. Reload replaces your edits.</Copy>
          <Button quiet onPress={() => void Clipboard.setStringAsync(title + '\n\n' + content).then(setCopied).catch(setActionError)}>
            {copied ? 'Copied' : 'Copy local text'}
          </Button>
          <Button secondary disabled={busy} onPress={() => void save('reload')}>Reload draft</Button>
        </>
      )}
    </Panel>
  );
}
function workspaceTab(tab?: string) {
  if (tab === 'notices') return 'notifications';
  return tab === 'documents' || tab === 'search' || tab === 'schedules' || tab === 'notifications'
    ? tab : 'projects';
}

export default function WorkspacePage() {
  const inset = useSafeAreaInsets();
  const params = useLocalSearchParams<{ document?: string; tab?: string }>();
  const router = useRouter(),
    cache = useQueryClient(),
    auth = useAuth(),
    { colors: c } = useTheme(),
    { language } = useLocale();
  const wide = useWindowDimensions().width >= ui.desktop;
  const [sidebarExpanded, setSidebarExpanded] = useState(true);
  const { columnRef, headerRef } = useSidebarMotion(wide, sidebarExpanded);
  const [drawer, setDrawer] = useState(false);
  const [conversationAction, setConversationAction] = useState<ConversationAction | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState<'general' | 'connections' | null>(null);
  const tab = params.document ? 'documents' : workspaceTab(params.tab);
  const [error, setError] = useState<unknown>(),
    [busy, setBusy] = useState(false);
  const history = useInfiniteQuery({
    queryKey: ['conversations', ''],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      apiEnvelope<Conversation[]>(
        `/v1/conversations?limit=30${pageParam ? '&cursor=' + encodeURIComponent(pageParam) : ''}`,
      ),
    getNextPageParam: (page) => page.next_cursor ?? undefined,
  });
  const projects = useProjects(tab === 'projects' || tab === 'schedules'),
    documents = useDocuments(tab === 'documents'),
    credential = useCredential(),
    models = useModels(tab === 'schedules' && !!credential.data?.configured),
    profile = useProfile(),
    caps = useCapabilities();
  const schedules = useQuery({
    queryKey: ['schedules'],
    enabled: tab === 'schedules',
    queryFn: () => api<Schedule[]>('/v1/schedules'),
    refetchInterval: 10000,
  });
  const notices = useQuery({
    queryKey: ['notices'],
    queryFn: () =>
      api<{ id: string; title: string; conversation_id?: string; read_at: string | null }[]>(
        '/v1/notices',
      ),
    refetchInterval: 10000,
  });
  const [project, setProject] = useState<Project | null>(null),
    [name, setName] = useState(''),
    [memory, setMemory] = useState('');
  const [docTitle, setDocTitle] = useState('');
  const [modelDialog, setModelDialog] = useState(false),
    [modelSearch, setModelSearch] = useState('');
  const sourceDocument = useDocument(params.document);
  const doc = sourceDocument.data;
  const documentRoute = useRef(0);
  useLayoutEffect(() => () => { documentRoute.current++; }, [tab, params.document]);
  const [query, setQuery] = useState(''),
    [search, setSearch] = useState(''),
    [offset, setOffset] = useState(0);
  const results = useQuery({
    queryKey: ['message-search', search, offset],
    queryFn: ({ signal }) =>
      api<{ id: string; conversation_id: string; title: string; snippet: string }[]>(
        `/v1/search/messages?query=${encodeURIComponent(search)}&offset=${offset}`, { signal },
      ),
    enabled: tab === 'search' && !!search,
  });
  const [scheduleTitle, setScheduleTitle] = useState(''),
    [prompt, setPrompt] = useState(''),
    [time, setTime] = useState('09:00'),
    [timezone, setTimezone] = useState('Europe/Warsaw'),
    [weekday, setWeekday] = useState(''),
    [budget, setBudget] = useState('0.10'),
    [model, setModel] = useState(''),
    [tools, setTools] = useState<string[]>([]),
    [scheduleProject, setScheduleProject] = useState<string | null>(null);
  const [creating, setCreating] = useState<'projects' | 'documents' | 'schedules' | null>(null);
  const [historyId, setHistoryId] = useState('');
  const scheduleHistory = useQuery({
    queryKey: ['schedule-history', historyId],
    queryFn: () =>
      api<
        {
          id: string;
          due_at: string;
          status: string;
          error_code?: string;
          conversation_id?: string;
        }[]
      >(`/v1/schedules/${historyId}/history`),
    enabled: tab === 'schedules' && !!historyId,
    refetchInterval: 10000,
  });
  useEffect(() => {
    if (profile.data) setTimezone(profile.data.timezone);
  }, [profile.data]);
  const [shareChat, setShareChat] = useState('');
  const chats = useQuery({
    queryKey: ['project-share-chats'],
    queryFn: () => api<{ id: string; title: string }[]>('/v1/conversations?limit=100'),
    enabled: !!project,
  });
  const chatFiles = useQuery({
    queryKey: ['share-files', shareChat],
    queryFn: () =>
      api<{ id: string; filename: string; status: string; detected_mime: string | null }[]>(
        `/v1/conversations/${shareChat}/files`,
      ),
    enabled: !!shareChat,
  });
  const shares = useQuery({
    queryKey: ['project-files', project?.id],
    queryFn: () => api<{ id: string; filename: string }[]>(`/v1/projects/${project!.id}/files`),
    enabled: !!project,
  });
  async function act(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  const { pinnedIds, pinned, togglePin } = usePinnedChats();
  const conversations = history.data?.pages.flatMap((page) => page.data) ?? [];
  const unreadNotices = (notices.data ?? []).filter((n) => !n.read_at).length;
  const sidebarSection: 'projects' | 'documents' | 'schedules' | 'notices' | 'search' | undefined =
    tab === 'notifications'
      ? 'notices'
      : (tab as 'projects' | 'documents' | 'schedules' | 'search');
  const newProject = {
    label: 'New project',
    onPress: () => {
      setProject(null);
      setName('');
      setMemory('');
      setShareChat('');
      setCreating('projects');
    },
  };
  const newDocument = { label: 'New document', onPress: () => setCreating('documents') };
  const newSchedule = { label: 'New scheduled task', onPress: () => setCreating('schedules') };
  const cancelCreation = () => {
    setCreating(null);
    setError(null);
  };
  const sidebar = (mobile = false) => (
    <ConversationSidebar
      mobile={mobile}
      expanded={mobile || sidebarExpanded}
      activeSection={sidebarSection}
      conversations={conversations}
      pinned={pinned}
      pinnedIds={pinnedIds}
      onToggle={() => {
        if (mobile) setDrawer(false);
        else setSidebarExpanded((v) => !v);
      }}
      onNew={() => {
        setDrawer(false);
        router.replace('/');
      }}
      onOpenSearch={() => {
        setDrawer(false);
        setSearchOpen(true);
      }}
      onSelect={(cid) => {
        setDrawer(false);
        router.replace(`/chat/${cid}`);
      }}
      onTogglePin={(item) => togglePin(item.id)}
      onRename={(target) => {
        setError(null);
        setConversationAction({ mode: 'rename', target });
      }}
      onDelete={(target) => {
        setError(null);
        setConversationAction({ mode: 'delete', target });
      }}
      onWorkspace={(next) => {
        setDrawer(false);
        if (workspaceTab(next) !== tab) router.setParams({ tab: workspaceTab(next), document: undefined });
      }}
      onConnections={() => {
        setDrawer(false);
        setSettingsOpen('connections');
      }}
      onSettings={() => {
        setDrawer(false);
        setSettingsOpen('general');
      }}
      onSignOut={() => {
        setDrawer(false);
        void auth.signOut();
      }}
      displayName={profile.data?.display_name}
      unreadNotices={unreadNotices}
      busy={busy}
      loading={history.isPending}
      loadingMore={history.isFetchingNextPage}
      error={history.error}
      hasMore={!!history.hasNextPage}
      onMore={() => void history.fetchNextPage()}
    />
  );

  return (
    <View style={{ flex: 1, flexDirection: 'row', backgroundColor: c.background }}>
      {wide && (
        <View
          style={{ width: sidebarExpanded ? 260 : 52, flexShrink: 0, zIndex: 20 }}
        >
          <View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 }}>
            {sidebar()}
          </View>
        </View>
      )}
      <View
        importantForAccessibility={!wide && drawer ? 'no-hide-descendants' : 'auto'}
        accessibilityElementsHidden={!wide && drawer}
        style={{ flex: 1, minWidth: 0 }}
      >
        <View
          style={{
            height: 52 + inset.top,
            paddingTop: inset.top,
            paddingHorizontal: wide ? 20 : 12,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            backgroundColor: c.background,
          }}
        >
          {!wide && (
            <IconButton
              testID="history-trigger"
              label="Open conversation history"
              icon="sidebarHidden"
              variant="header"
              expanded={drawer}
              onPress={() => setDrawer(true)}
            />
          )}
          <View ref={headerRef} style={{ flex: 1 }}>
          <Text
            accessibilityRole="header"
            numberOfLines={1}
            style={{
              textAlign: wide ? 'left' : 'center',
              paddingHorizontal: wide ? 0 : 10,
              fontSize: 17,
              fontWeight: '600',
              color: c.text,
            }}
          >
            {{
              projects: 'Projects',
              documents: 'Library',
              search: 'Search messages',
              schedules: 'Scheduled tasks',
              notifications: 'Notifications',
            }[tab] ?? 'Projects'}
          </Text>
          </View>
          {wide ? (
            <Button
              secondary
              quiet
              label="Back to conversations"
              onPress={() => router.replace('/')}
            >
              ← Back
            </Button>
          ) : (
            <IconButton
              label="Back to conversations"
              icon="close"
              variant="header"
              onPress={() => router.replace('/')}
            />
          )}
        </View>

        <View ref={columnRef} style={{ flex: 1 }}>
        <ScrollView
          testID="workspace-content"
          key={tab}
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets
          style={{ flex: 1 }}
          contentContainerStyle={{
            width: '100%',
            maxWidth: 780,
            flexGrow: 1,
            alignSelf: 'center',
            paddingHorizontal: wide ? 24 : 16,
            paddingTop: 8,
            paddingBottom: Math.max(60, inset.bottom + 16),
            gap: 18,
          }}
        >
          <ErrorNotice error={error ?? (tab === 'documents' ? documents.error ?? sourceDocument.error
            : tab === 'projects' || tab === 'schedules' ? projects.error : null)} />
          {tab === 'projects' && (
            <>
              {creating !== 'projects' &&
                projects.isSuccess &&
                (projects.data.length === 0 && !project ? (
                  <EmptySection
                    testID="projects-empty"
                    icon="projects"
                    title="No projects yet"
                    description="Keep related chats, files and decisions together in a project."
                    action={newProject}
                  />
                ) : (
                  <>
                    <SectionAction {...newProject} />
                    <View style={{ gap: 8 }}>
                      {projects.data.map((p) => (
                        <SectionItem
                          icon="projects"
                          key={p.id}
                          title={p.name}
                          detail={p.memory}
                          selected={p.id === project?.id}
                          onPress={() => {
                            setProject(p);
                            setName(p.name);
                            setMemory(p.memory);
                            setShareChat('');
                          }}
                        />
                      ))}
                    </View>
                  </>
                ))}
              {(creating === 'projects' || project) && (
                <Panel>
                  <SectionFormHeader
                    title={project?.name ?? 'New project'}
                    busy={busy}
                    cancel={project ? undefined : cancelCreation}
                  />
                  <Copy small muted>
                    Keep goals, decisions and shared files together. Chats use project memory only
                    after you attach them to that project.
                  </Copy>
                  <Field
                    accessibilityLabel="Project name"
                    placeholder="Project name"
                    value={name}
                    onChangeText={setName}
                  />
                  <Field
                    accessibilityLabel="Project memory"
                    placeholder="Goals, constraints, decisions and open questions"
                    multiline
                    value={memory}
                    onChangeText={setMemory}
                    style={{ minHeight: 180, textAlignVertical: 'top' }}
                  />
                  <Button
                    disabled={busy || !name.trim()}
                    onPress={() =>
                      void act(async () => {
                        const p = await api<Project>(
                          project ? `/v1/projects/${project.id}` : '/v1/projects',
                          json(project ? 'PATCH' : 'POST', { name, memory }, project?.version),
                        );
                        setProject(p);
                        setCreating(null);
                        await cache.invalidateQueries({ queryKey: ['projects'] });
                      })
                    }
                  >
                    Save project
                  </Button>
                  {project && (
                    <>
                      <Button
                        secondary
                        onPress={() =>
                          router.push({ pathname: '/', params: { project: project.id } })
                        }
                      >
                        New chat in project
                      </Button>
                      <Button
                        danger
                        disabled={busy}
                        onPress={() =>
                          void act(async () => {
                            await api(
                              `/v1/projects/${project.id}`,
                              json('DELETE', undefined, project.version),
                            );
                            setProject(null);
                            setName('');
                            setMemory('');
                            await cache.invalidateQueries({ queryKey: ['projects'] });
                          })
                        }
                      >
                        Remove project, keep chats and documents
                      </Button>
                    </>
                  )}
                </Panel>
              )}
              {project && (
                <Panel>
                  <Copy>Explicitly shared files</Copy>
                  <Copy small muted>
                    Removing a share stops future project reads. Deleting the original file or chat
                    also revokes access. Photos must be attached to the chat for visual analysis.
                  </Copy>
                  {shares.data?.map((f) => (
                    <View key={f.id}>
                      <Copy translate={false}>{f.filename}</Copy>
                      <Button
                        secondary
                        onPress={() =>
                          void act(async () => {
                            await api(
                              `/v1/projects/${project.id}/files`,
                              json('POST', { file_id: f.id, remove: true }),
                            );
                            await shares.refetch();
                          })
                        }
                      >
                        Remove share
                      </Button>
                    </View>
                  ))}
                  <Copy small>Choose the original chat</Copy>
                  {chats.data?.map((c) => (
                    <Button
                      key={c.id}
                      secondary={shareChat !== c.id}
                      onPress={() => setShareChat(c.id)}
                    >
                      {c.title}
                    </Button>
                  ))}
                  {chatFiles.data
                    ?.filter((f) => f.status === 'ready')
                    .map((f) => (
                      <Button
                        key={f.id}
                        secondary
                        disabled={busy || shares.data?.some((s) => s.id === f.id)}
                        onPress={() =>
                          void act(async () => {
                            await api(
                              `/v1/projects/${project.id}/files`,
                              json('POST', { file_id: f.id }),
                            );
                            await shares.refetch();
                          })
                        }
                      >
                        Share {f.filename}
                      </Button>
                    ))}
                </Panel>
              )}
            </>
          )}
          {tab === 'documents' && (
            <>
              {creating === 'documents' ? (
                <Panel>
                  <SectionFormHeader title="New document" cancel={cancelCreation} busy={busy} />
                  <Field
                    accessibilityLabel="New document title"
                    placeholder="Document title"
                    value={docTitle}
                    onChangeText={setDocTitle}
                  />
                  <Button
                    disabled={busy || !docTitle.trim()}
                    onPress={() =>
                      void act(async () => {
                        const route = documentRoute.current;
                        const created = await api<Document>(
                          '/v1/documents',
                          json('POST', {
                            title: docTitle,
                            content: '',
                            project_id: project?.id ?? null,
                          }),
                        );
                        cache.setQueryData(['document', created.id], created);
                        if (route === documentRoute.current) {
                          router.setParams({ tab: 'documents', document: created.id });
                          setDocTitle('');
                          setCreating(null);
                        }
                        await cache.invalidateQueries({ queryKey: ['documents'] });
                      })
                    }
                  >
                    Create document
                  </Button>
                </Panel>
              ) : (
                documents.data &&
                (documents.data.length === 0 && !doc ? (
                  <EmptySection
                    testID="documents-empty"
                    icon="library"
                    title="Your library is empty"
                    description="Create a document or save a response from a chat to find it here."
                    action={newDocument}
                  />
                ) : (
                  <>
                    <SectionAction {...newDocument} />
                    <View style={{ gap: 8 }}>
                      {documents.data.map((d) => (
                        <SectionItem
                          key={d.id}
                          icon="library"
                          title={d.title}
                          detail={'v' + d.version}
                          selected={doc?.id === d.id}
                          onPress={() => router.setParams({ tab: 'documents', document: d.id })}
                        />
                      ))}
                    </View>
                    <MoreDocuments list={documents} />
                  </>
                ))
              )}
              {params.document && !doc && sourceDocument.isPending && <Copy>Loading…</Copy>}
              {doc && (
                <>
                  <DocumentEditor
                    key={doc.id}
                    document={doc}
                    onRefine={(draft) => {
                      if (profile.data?.id) transferDraft(profile.data.id, 'home', draft);
                      router.push('/');
                    }}
                  />
                  <Button
                    danger
                    disabled={busy}
                    onPress={() =>
                      void act(async () => {
                        const route = documentRoute.current;
                        const { signal } = accountScope();
                        await api(
                          `/v1/documents/${doc.id}`,
                          json('DELETE', undefined, doc.version),
                        );
                        forgetDocumentEdits(signal, doc.id);
                        if (route === documentRoute.current)
                          router.setParams({ tab: 'documents', document: undefined });
                        cache.removeQueries({ queryKey: ['document', doc.id] });
                        cache.removeQueries({ queryKey: ['document-versions', doc.id] });
                        await cache.invalidateQueries({ queryKey: ['documents'] });
                      })
                    }
                  >
                    Delete document and versions
                  </Button>
                </>
              )}
            </>
          )}
          {tab === 'search' && (
            <>
              <Field
                accessibilityLabel="Search message content"
                placeholder="Search all message text"
                value={query}
                onChangeText={setQuery}
                onSubmitEditing={() => {
                  setSearch(query.trim());
                  setOffset(0);
                }}
              />
              <Button
                disabled={!query.trim()}
                onPress={() => {
                  setSearch(query.trim());
                  setOffset(0);
                }}
              >
                Search messages
              </Button>
              <ErrorNotice error={results.error} />
              {results.data?.map((r) => (
                <Panel key={r.id}>
                  <Copy>{r.title}</Copy>
                  <Copy translate={false}>{r.snippet}</Copy>
                  <Button
                    secondary
                    onPress={() =>
                      router.push({
                        pathname: '/chat/[id]',
                        params: { id: r.conversation_id, message: r.id },
                      })
                    }
                  >
                    Open matching message
                  </Button>
                </Panel>
              ))}
              {results.data?.length === 0 && <Copy>No matching messages.</Copy>}
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {offset > 0 && (
                  <Button secondary onPress={() => setOffset(Math.max(0, offset - 30))}>
                    Previous results
                  </Button>
                )}
                {results.data?.length === 30 && (
                  <Button secondary onPress={() => setOffset(offset + 30)}>
                    More results
                  </Button>
                )}
              </View>
            </>
          )}
          {tab === 'schedules' && (
            <>
              {creating === 'schedules' ? (
                <Panel>
                  <SectionFormHeader
                    title="New scheduled task"
                    cancel={cancelCreation}
                    busy={busy}
                  />
                  <Copy small muted>
                    Runs continue on the server. Results and confirmation requests appear in
                    Notifications. External actions still need your approval.
                  </Copy>
                  <Field
                    accessibilityLabel="Scheduled task title"
                    placeholder="Task title"
                    value={scheduleTitle}
                    onChangeText={setScheduleTitle}
                  />
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    {Object.entries(workflowPrompts).map(([key, value]) => (
                      <Button key={key} secondary onPress={() => setPrompt(value)}>
                        {
                          {
                            meeting: 'Prepare for a meeting',
                            research: 'Compare and research',
                            day: 'Plan my day',
                            weekly: 'Weekly review',
                          }[key]
                        }
                      </Button>
                    ))}
                  </View>
                  <Field
                    accessibilityLabel="Scheduled task instruction"
                    placeholder="What should the assistant do?"
                    multiline
                    value={prompt}
                    onChangeText={setPrompt}
                    style={{ minHeight: 120 }}
                  />
                  <Field
                    accessibilityLabel="Schedule local time"
                    placeholder="HH:MM"
                    value={time}
                    onChangeText={setTime}
                  />
                  <Field
                    accessibilityLabel="Schedule timezone"
                    placeholder="Time zone, e.g. Europe/Warsaw"
                    value={timezone}
                    onChangeText={setTimezone}
                  />
                  <Copy small>Repeat</Copy>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                    {[
                      'Daily',
                      'Sunday',
                      'Monday',
                      'Tuesday',
                      'Wednesday',
                      'Thursday',
                      'Friday',
                      'Saturday',
                    ].map((label, index) => (
                      <Choice
                        key={label}
                        selected={weekday === (index === 0 ? '' : String(index - 1))}
                        onPress={() => setWeekday(index === 0 ? '' : String(index - 1))}
                      >
                        {label}
                      </Choice>
                    ))}
                  </View>
                  <Field
                    accessibilityLabel="Budget per scheduled run"
                    placeholder="Maximum estimated USD per run"
                    value={budget}
                    onChangeText={setBudget}
                    keyboardType="decimal-pad"
                  />
                  <Copy small>Model (explicit choice)</Copy>
                  <Button
                    secondary
                    label="Choose scheduled model"
                    onPress={() => setModelDialog(true)}
                  >
                    {models.data?.find((m) => m.id === model)?.name ?? 'Choose model'}
                  </Button>
                  <ErrorNotice error={models.error} />
                  <Dialog
                    title="Choose model"
                    visible={modelDialog}
                    close={() => setModelDialog(false)}
                  >
                    <Field
                      accessibilityLabel="Search models"
                      placeholder="Search models"
                      value={modelSearch}
                      onChangeText={setModelSearch}
                    />
                    <ModelList
                      models={(models.data ?? []).filter((m) =>
                        (m.name + ' ' + m.id).toLowerCase().includes(modelSearch.toLowerCase()),
                      )}
                      selected={model || null}
                      onSelect={(m) => {
                        setModel(m.id);
                        setModelDialog(false);
                      }}
                    />
                  </Dialog>
                  <Copy small>Tools</Copy>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    {['web', 'files', 'gmail', 'calendar'].map((g) => (
                      <Choice
                        key={g}
                        disabled={
                          caps.data?.tools[g as keyof typeof caps.data.tools] !== 'available'
                        }
                        selected={tools.includes(g)}
                        onPress={() =>
                          setTools(tools.includes(g) ? tools.filter((v) => v !== g) : [...tools, g])
                        }
                      >
                        {
                          {
                            web: 'Web research',
                            files: 'Photos & files',
                            gmail: 'Gmail',
                            calendar: 'Google Calendar',
                          }[g]
                        }
                      </Choice>
                    ))}
                  </View>
                  <Copy small>Project</Copy>
                  <Choice selected={!scheduleProject} onPress={() => setScheduleProject(null)}>
                    No project
                  </Choice>
                  {projects.data?.map((p) => (
                    <Choice
                      key={p.id}
                      selected={scheduleProject === p.id}
                      onPress={() => setScheduleProject(p.id)}
                    >
                      {p.name}
                    </Choice>
                  ))}
                  <Button
                    disabled={busy || !model || !prompt.trim() || !scheduleTitle.trim()}
                    onPress={() =>
                      void act(async () => {
                        await api(
                          '/v1/schedules',
                          json('POST', {
                            title: scheduleTitle,
                            prompt,
                            model_id: model,
                            enabled_tools: tools,
                            project_id: scheduleProject,
                            timezone,
                            local_time: time,
                            weekday: weekday === '' ? null : Number(weekday),
                            budget_usd: budget,
                          }),
                        );
                        setScheduleTitle('');
                        setPrompt('');
                        await schedules.refetch();
                        setCreating(null);
                      })
                    }
                  >
                    Create scheduled task
                  </Button>
                  <Copy small muted>
                    Daily or weekly. A missed period is coalesced into one run. The budget guards
                    estimated model submissions; provider billing may differ.
                  </Copy>
                </Panel>
              ) : (
                schedules.isSuccess &&
                (schedules.data.length === 0 ? (
                  <EmptySection
                    testID="schedules-empty"
                    icon="scheduled"
                    title="No scheduled tasks yet"
                    description="Schedule a daily or weekly task and get the results in Notifications."
                    action={newSchedule}
                  />
                ) : (
                  <SectionAction {...newSchedule} />
                ))
              )}
              <ErrorNotice error={schedules.error} />
              {schedules.data?.map((s) => (
                <Panel key={s.id}>
                  <Text style={{ fontWeight: '600', fontSize: ui.type.body, color: c.text }}>
                    {s.title} ·{' '}
                    {s.paused
                      ? 'Paused'
                      : new Date(s.next_at).toLocaleString(language === 'ru' ? 'ru-RU' : 'en-US', {
                          timeZone: s.timezone,
                        })}
                  </Text>
                  <Copy small muted>
                    {s.timezone} · {s.local_time} · ${s.budget_usd}/run
                  </Copy>
                  {s.last_error && <Copy>{s.last_error}</Copy>}
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    <Button
                      secondary
                      disabled={busy}
                      onPress={() =>
                        void act(async () => {
                          await api(
                            `/v1/schedules/${s.id}`,
                            json('PATCH', { paused: !s.paused }, s.version),
                          );
                          await schedules.refetch();
                        })
                      }
                    >
                      {s.paused ? 'Resume' : 'Pause'}
                    </Button>
                    <Button secondary onPress={() => setHistoryId(historyId === s.id ? '' : s.id)}>
                      Run history
                    </Button>
                    <Button
                      danger
                      quiet
                      disabled={busy}
                      onPress={() =>
                        void act(async () => {
                          await api(`/v1/schedules/${s.id}`, json('DELETE', undefined, s.version));
                          await schedules.refetch();
                        })
                      }
                    >
                      Delete schedule
                    </Button>
                  </View>
                  {historyId === s.id &&
                    scheduleHistory.data?.map((h) => (
                      <View key={h.id}>
                        <Copy small>
                          {h.due_at} · {h.status} {h.error_code ?? ''}
                        </Copy>
                        {h.conversation_id && (
                          <Button
                            secondary
                            onPress={() => router.push(`/chat/${h.conversation_id}`)}
                          >
                            Open task
                          </Button>
                        )}
                      </View>
                    ))}
                </Panel>
              ))}
            </>
          )}
          {tab === 'notifications' && (
            <>
              <ErrorNotice error={notices.error} />
              {notices.isSuccess && notices.data.length === 0 && (
                <EmptySection
                  testID="notifications-empty"
                  icon="bell"
                  title="No notifications yet"
                  description="Results from your scheduled tasks will appear here."
                />
              )}
              {notices.data?.map((n) => (
                <Panel key={n.id}>
                  <Copy>
                    {n.read_at ? '' : '● '}
                    {n.title}
                  </Copy>
                  <Button
                    secondary
                    onPress={() =>
                      void act(async () => {
                        await api(`/v1/notices/${n.id}/read`, json('POST', {}));
                        await notices.refetch();
                        if (n.conversation_id) router.push(`/chat/${n.conversation_id}`);
                      })
                    }
                  >
                    {n.conversation_id ? 'Open result' : 'Mark read'}
                  </Button>
                </Panel>
              ))}
            </>
          )}
        </ScrollView>
        </View>
      </View>

      {!wide && (
        <ConversationDrawer open={drawer} onOpenChange={setDrawer}>
          {sidebar(true)}
        </ConversationDrawer>
      )}
      <ConversationActionDialog
        action={conversationAction}
        close={() => setConversationAction(null)}
        onDeleted={(deleted) => setShareChat((current) => current === deleted ? '' : current)}
        onConflict={(error) => {
          setDrawer(false);
          setError(error);
        }}
      />
      <SearchModal
        visible={searchOpen}
        close={() => setSearchOpen(false)}
        conversations={conversations}
        onSelectChat={(cid) => router.replace(`/chat/${cid}`)}
        onSelectMessage={(cid, mid) =>
          router.push({ pathname: '/chat/[id]', params: { id: cid, message: mid } } as Href)
        }
        onNewChat={() => router.replace('/')}
      />
      <SettingsModal
        visible={!!settingsOpen}
        close={() => setSettingsOpen(null)}
        initialTab={settingsOpen ?? 'general'}
      />
    </View>
  );
}
