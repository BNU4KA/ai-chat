import { ui } from './ui-tokens';
import { ModalPanel } from './modal-panel';
import { useEffect, useMemo, useState, useRef } from 'react';
import { BackHandler, Platform, ScrollView, View, useWindowDimensions } from 'react-native';
import { useQueryClient, useQuery } from '@tanstack/react-query';
import { workflowPrompts } from '@ai-chat/contracts';
import { Text } from './locale-ui';
import { useTheme } from './theme';
import { useCredential } from './queries';
import { api, json } from './api';
import { Button, Copy, Field, Panel, ErrorNotice, Choice, TabBar } from './ui';
import { DocumentEditor, useProjects, useDocuments, useDocument, MoreDocuments, type Document } from './workspace';
import type { Conversation, Message, Run } from './types';
import { DocumentDrafts } from './document-drafts';

export function ChatExtras({
  saveSettings,
  settingsBusy,
  chat,
  messages,
  getDraft,
  fileIds,
  onDraft,
  running,
  documentSeed,
  open: controlledOpen,
  onOpenChange,
  onOpenDraft,
}: {
  chat?: Conversation;
  saveSettings: (chat: Conversation, update: () => Promise<void>) => Promise<void>;
  settingsBusy: boolean;
  messages: Message[];
  getDraft: () => string;
  fileIds: string[];
  onDraft: (s: string) => void;
  running: boolean;
  documentSeed?: { text: string; key: string };
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onOpenDraft?: (draftId: string) => void;
}) {
  const dimensions = useWindowDimensions(),
    wide = dimensions.width >= ui.desktop,
    { colors: c } = useTheme();
  const cache = useQueryClient();
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen ?? internalOpen;
  function setOpen(next: boolean) {
    setInternalOpen(next);
    onOpenChange?.(next);
  }
  const [tab, setTab] = useState('context'),
    [error, setError] = useState<unknown>(),
    [busy, setBusy] = useState(false),
    [note, setNote] = useState(''),
    [through, setThrough] = useState('0'),
    [budget, setBudget] = useState(''),
    [docId, setDocId] = useState<string>(),
    [estimate, setEstimate] = useState<Record<string, unknown> | null>(null);
  const projects = useProjects(open && tab === 'context');
  const docs = useDocuments(open && tab === 'documents');
  const selectedDoc = useDocument(open && tab === 'documents' ? docId : undefined);
  const doc = selectedDoc.data;
  const [meeting, setMeeting] = useState(() => ({
    from: '', to: '', timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    duration: '30', buffer: '15', workStart: '9', workEnd: '18',
  }));
  const { from, to, timezone, duration, buffer, workStart, workEnd } = meeting;
  const formatter = useMemo(() => {
    if (!timezone) return null;
    try {
      return new Intl.DateTimeFormat(undefined, {
        timeZone: timezone, year: 'numeric', month: 'numeric', day: 'numeric',
        hour: 'numeric', minute: '2-digit',
      });
    } catch {
      return null;
    }
  }, [timezone]);
  type Slots = { start: string; end: string }[];
  const [results, setResults] = useState<{ timezone: string; slots: Slots }>();
  const search = useRef<AbortController | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<unknown>();
  useEffect(() => () => search.current?.abort(), []);
  function updateMeeting(changes: Partial<typeof meeting>) {
    search.current?.abort();
    setSearching(false);
    setResults(undefined);
    setSearchError(undefined);
    setMeeting((prev) => ({ ...prev, ...changes }));
  }
  async function findTimes() {
    if (!formatter || !from || !to) return;
    search.current?.abort();
    const controller = new AbortController();
    const { signal } = controller;
    search.current = controller;
    setSearching(true);
    setSearchError(undefined);
    setResults(undefined);
    try {
      const { slots } = await api<{ slots: Slots }>('/v1/meetings/slots', {
        ...json('POST', {
          time_min: from, time_max: to, timezone,
          duration_minutes: Number(duration), buffer_minutes: Number(buffer),
          work_start: Number(workStart), work_end: Number(workEnd),
        }),
        signal,
      });
      if (!signal.aborted) setResults({ timezone, slots });
    } catch (e) {
      if (!signal.aborted) setSearchError(e);
    } finally {
      if (!signal.aborted) setSearching(false);
    }
  }
  useEffect(() => {
    setNote(chat?.context_note ?? '');
    setThrough(chat?.context_through_seq ?? '0');
    setBudget(chat?.budget_usd ?? '');
  }, [chat?.id, chat?.version, chat?.context_note, chat?.context_through_seq, chat?.budget_usd]);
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
  useEffect(() => {
    if (!open || !wide) return;
    if (Platform.OS === 'web') {
      const close = (event: KeyboardEvent) => {
        if (event.key === 'Escape' && !document.querySelector('[aria-modal="true"]')) {
          event.preventDefault();
          setOpen(false);
        }
      };
      window.addEventListener('keydown', close);
      return () => window.removeEventListener('keydown', close);
    }
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      setOpen(false);
      return true;
    });
    return () => subscription.remove();
  }, [open, wide]);
  function draftAndClose(text: string) {
    onDraft(text);
    setOpen(false);
  }
  const credential = useCredential();
  const last = messages.at(-1);
  const contextAdvice = useQuery({
    queryKey: ['context-advice', chat?.id, chat?.version, last?.id],
    queryFn: ({ signal }) =>
      api<{ input_tokens_estimated: number; context_length: number | null }>(
        `/v1/conversations/${chat!.id}/estimate`,
        { ...json('POST', { text: '', file_ids: [] }), signal },
      ),
    enabled: !!chat && !!last && last.status !== 'pending' &&
      !running && !settingsBusy && !!credential.data?.configured,
    staleTime: 30000,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const lastSaved = useRef('');
  useEffect(() => {
    if (!documentSeed || lastSaved.current === documentSeed.key) return;
    lastSaved.current = documentSeed.key;
    setBusy(true);
    void api<Document>(
      '/v1/documents',
      json('POST', {
        title: 'Saved response',
        content: documentSeed.text,
        project_id: chat?.project_id ?? null,
      }),
    )
      .then((d) => {
        cache.setQueryData(['document', d.id], d);
        setDocId(d.id);
        setTab('documents');
        setOpen(true);
        void cache.invalidateQueries({ queryKey: ['documents'] });
      })
      .catch(setError)
      .finally(() => setBusy(false));
  }, [documentSeed?.key]);
  async function patch(body: unknown) {
    if (!chat) return;
    await saveSettings(chat, async () => {
      const value = await api<Conversation>(
        `/v1/conversations/${chat.id}`,
        json('PATCH', body, chat.version),
      );
      cache.setQueryData(['conversation', chat.id], value);
    });
  }
  const longContext =
    !open &&
    !!contextAdvice.data?.context_length &&
    contextAdvice.data.input_tokens_estimated > contextAdvice.data.context_length * 0.7;

  if (wide && !open && !longContext) return null;

  const content = (open || longContext) && (
    <View
      style={{
        paddingHorizontal: 16,
        paddingTop: open ? 12 : 56,
        paddingBottom: 6,
        gap: 8,
        ...(open && !wide
          ? { flex: 1 }
          : open
            ? {
                position: 'absolute',
                top: 52,
                bottom: 0,
                right: 0,
                width: 420,
                zIndex: 25,
                backgroundColor: c.background,
                borderLeftWidth: 1,
                borderColor: c.border,
              }
            : {}),
      }}
    >
      {longContext && (
        <Panel style={{ maxWidth: 768, width: '100%', alignSelf: 'center', padding: 14 }}>
          <Copy small>
            This conversation is getting long. Review a context note to keep room for the next
            answer.
          </Copy>
          <View style={{ flexDirection: 'row' }}>
            <Button
              secondary
              onPress={() => {
                setTab('context');
                setOpen(true);
              }}
            >
              Review context
            </Button>
          </View>
        </Panel>
      )}
      {open && (
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 10, paddingBottom: 16 }}>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
            }}
          >
            <Copy>Work tools</Copy>
            <Button quiet secondary onPress={() => setOpen(false)}>
              Close work tools
            </Button>
          </View>
          <TabBar
            label="Work tools sections"
            value={tab}
            onChange={setTab}
            items={[
              { value: 'context', label: 'Context & project' },
              { value: 'documents', label: 'Documents' },
              { value: 'drafts', label: 'Drafts' },
              { value: 'workflows', label: 'Workflows' },
              { value: 'budget', label: 'Cost & limits' },
              { value: 'meetings', label: 'Meeting times' },
            ]}
          />
          <ErrorNotice error={error} />
          {tab === 'context' && (
            <Panel>
              <Copy>Project context</Copy>
              <Choice
                disabled={!chat || settingsBusy || running || busy}
                selected={!chat?.project_id}
                onPress={() => void act(() => patch({ project_id: null }))}
              >
                No project
              </Choice>
              {projects.data?.map((p) => (
                <Choice
                  key={p.id}
                  disabled={!chat || settingsBusy || running || busy}
                  selected={chat?.project_id === p.id}
                  onPress={() => void act(() => patch({ project_id: p.id }))}
                >
                  {p.name}
                </Choice>
              ))}
              {!chat && <Copy small>Send a first message to attach this chat to a project.</Copy>}
              <Copy>Reviewed context note</Copy>
              <Copy small muted>
                Keep goals, constraints, decisions and open questions. Messages through the selected
                boundary are replaced by this note in future model requests; originals remain in
                history. Keep the latest turn in full.
              </Copy>
              <Button
                secondary
                disabled={!messages.length}
                onPress={() => {
                  const lastUser = messages.filter((m) => m.role === 'user').at(-1);
                  const older = messages.filter(
                    (m) => BigInt(m.seq) < BigInt(lastUser?.seq ?? '0') && m.status !== 'pending',
                  );
                  setThrough(older.at(-1)?.seq ?? '0');
                  setNote(
                    older
                      .slice(-20)
                      .map((m) => `${m.role}: ${m.content.slice(0, 900)}`)
                      .join('\n\n')
                      .slice(0, 22000),
                  );
                }}
              >
                Prepare excerpts for review
              </Button>
              <Field
                accessibilityLabel="Reviewed context note"
                placeholder="Review and edit the context to retain"
                multiline
                value={note}
                onChangeText={setNote}
                style={{ minHeight: 150, textAlignVertical: 'top' }}
              />
              <Field
                accessibilityLabel="Context boundary sequence"
                placeholder="Last covered message sequence"
                value={through}
                onChangeText={setThrough}
                keyboardType="number-pad"
              />
              <Button
                disabled={!chat || settingsBusy || running || busy || !note.trim()}
                onPress={() =>
                  void act(() => saveSettings(chat!, async () => {
                    await api(
                      `/v1/conversations/${chat!.id}/compact`,
                      json('POST', { note, through_seq: through }, chat!.version),
                    );
                    await cache.invalidateQueries({ queryKey: ['conversation', chat!.id] });
                  }))
                }
              >
                Use reviewed note
              </Button>
              {chat?.context_note && (
                <Button
                  secondary
                  disabled={settingsBusy || running || busy}
                  onPress={() =>
                    void act(() => saveSettings(chat!, async () => {
                      await api(
                        `/v1/conversations/${chat.id}/compact`,
                        json('DELETE', undefined, chat.version),
                      );
                      await cache.invalidateQueries({ queryKey: ['conversation', chat.id] });
                    }))
                  }
                >
                  Restore full context
                </Button>
              )}
            </Panel>
          )}
          {tab === 'documents' && (
            <>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                {docs.data?.map((d) => (
                  <Button key={d.id} secondary onPress={() => setDocId(d.id)}>
                    {d.title}
                  </Button>
                ))}
              </View>
              <MoreDocuments list={docs} />
              <ErrorNotice error={docs.error ?? selectedDoc.error} />
              {docId && selectedDoc.isPending && <Copy>Loading…</Copy>}
              {doc ? (
                <DocumentEditor
                  key={doc.id}
                  document={doc}
                  onRefine={draftAndClose}
                />
              ) : docId ? null : (
                <Copy>Save a response as a document or create one in Projects & tasks.</Copy>
              )}
            </>
          )}
          {tab === 'drafts' && chat && (
            <DocumentDrafts conversationId={chat.id} onOpen={(id) => onOpenDraft?.(id)} />
          )}
          {tab === 'workflows' && (
            <Panel>
              {Object.entries(workflowPrompts).map(([key, prompt]) => (
                <Button key={key} secondary onPress={() => draftAndClose(prompt)}>
                  {
                    {
                      meeting: 'Prepare for a meeting',
                      research: 'Compare and research',
                      day: 'Plan my day',
                      weekly: 'Weekly review',
                    }[key]!
                  }
                </Button>
              ))}
              <Copy small muted>
                Review the instruction and enable the needed tools before sending.
              </Copy>
              <Button
                secondary
                disabled={!chat || settingsBusy || running || busy}
                onPress={() => void act(() => patch({ research_mode: !chat?.research_mode }))}
              >
                {chat?.research_mode ? 'Research mode: on' : 'Research mode: off'}
              </Button>
            </Panel>
          )}
          {tab === 'budget' && (
            <Panel>
              <Field
                accessibilityLabel="Run budget USD"
                placeholder="Maximum estimated USD per run (empty: no cap)"
                value={budget}
                onChangeText={setBudget}
                keyboardType="decimal-pad"
              />
              <Button
                disabled={!chat || settingsBusy || running || busy}
                onPress={() => void act(() => patch({ budget_usd: budget.trim() || null }))}
              >
                Save run budget
              </Button>
              <Button
                secondary
                disabled={!chat || busy}
                onPress={() =>
                  void act(async () =>
                    setEstimate(
                      await api(
                        `/v1/conversations/${chat!.id}/estimate`,
                        json('POST', { text: getDraft(), file_ids: fileIds }),
                      ),
                    ),
                  )
                }
              >
                Estimate current draft
              </Button>
              {estimate && (
                <>
                  <Copy small>
                    Estimated input: {String(estimate.input_tokens_estimated)} tokens · context{' '}
                    {String(estimate.context_length ?? 'unknown')}
                  </Copy>
                  <Copy small>
                    Estimated first response: ${String(estimate.cost_usd_estimated ?? 'unknown')}
                  </Copy>
                </>
              )}
              <Copy small muted>
                Draft estimates exclude tool results and project material. The worker checks each
                model request with its current context before submission. Provider charges may
                differ from catalog estimates. Unknown prices block capped tasks.
              </Copy>
            </Panel>
          )}
          {tab === 'meetings' && (
            <Panel>
              <Copy>Find free time on your primary calendar</Copy>
              <Field
                accessibilityLabel="Meeting search start"
                placeholder="Start, with timezone offset: 2026-11-12T09:00:00+01:00"
                value={from}
                onChangeText={(from) => updateMeeting({ from })}
              />
              <Field
                accessibilityLabel="Meeting search end"
                placeholder="End, with timezone offset"
                value={to}
                onChangeText={(to) => updateMeeting({ to })}
              />
              <Field
                accessibilityLabel="Meeting timezone"
                placeholder="Timezone"
                value={timezone}
                onChangeText={(timezone) => updateMeeting({ timezone })}
              />
              {!formatter && (
                <Text accessibilityRole="alert" style={{ color: c.danger }}>
                  Enter a valid time zone, such as Europe/Warsaw.
                </Text>
              )}
              <Field
                accessibilityLabel="Meeting duration minutes"
                placeholder="Duration in minutes"
                value={duration}
                onChangeText={(duration) => updateMeeting({ duration })}
              />
              <Field
                accessibilityLabel="Meeting buffer minutes"
                placeholder="Buffer in minutes"
                value={buffer}
                onChangeText={(buffer) => updateMeeting({ buffer })}
              />
              <Field
                accessibilityLabel="Working day start hour"
                placeholder="Working day starts at hour"
                value={workStart}
                onChangeText={(workStart) => updateMeeting({ workStart })}
              />
              <Field
                accessibilityLabel="Working day end hour"
                placeholder="Working day ends at hour"
                value={workEnd}
                onChangeText={(workEnd) => updateMeeting({ workEnd })}
              />
              <Button
                disabled={busy || searching || !formatter || !from || !to}
                onPress={() => void findTimes()}
              >
                Find meeting times
              </Button>
              <Copy small muted>
                Checks your calendar only. Attendee availability is not checked. Creating a meeting
                requires a separate confirmation.
              </Copy>
              <ErrorNotice error={searchError} />
              {results?.slots.length === 0 && <Copy>No free time in this range.</Copy>}
              {formatter && results?.slots.map((s) => (
                <Button
                  key={s.start}
                  secondary
                  onPress={() =>
                    draftAndClose(
                      `Prepare a calendar event from ${s.start} to ${s.end}, timezone ${results.timezone}. Ask me for the title and participants before proposing the action.`,
                    )
                  }
                >
                  {formatter.format(new Date(s.start))}
                </Button>
              ))}
            </Panel>
          )}
        </ScrollView>
      )}
    </View>
  );
  if (wide) return content;
  return (
    <>
      {longContext && content}
      <ModalPanel visible={open} close={() => setOpen(false)} tall>
        {content}
      </ModalPanel>
    </>
  );
}

export function PassageActions({
  text,
  open,
  onClose,
  onDraft,
}: {
  text: string;
  open: boolean;
  onClose: () => void;
  onDraft: (s: string) => void;
}) {
  const [passage, setPassage] = useState('');
  useEffect(() => {
    if (!open || Platform.OS !== 'web') return;
    const selected = window.getSelection()?.toString();
    if (selected && text.includes(selected)) setPassage(selected);
  }, [open, text]);

  if (!open) return null;
  return (
    <View style={{ gap: 8, marginTop: 4 }}>
      <Field
        accessibilityLabel="Selected response passage"
        placeholder="Select or paste the passage to work with"
        multiline
        value={passage}
        onChangeText={setPassage}
      />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
        {['Explain', 'Shorten', 'Check'].map((action) => (
          <Button
            key={action}
            secondary
            onPress={() => {
              onDraft(
                `${action} the following passage${action === 'Check' ? ' using sources; distinguish supported claims, contradictions and uncertainty' : ''}. Respond in the same language as the passage (not the language of this instruction):\n\n${passage.trim() || text}`,
              );
              onClose();
            }}
          >
            {action}
          </Button>
        ))}
        <Button secondary quiet onPress={onClose}>
          Close
        </Button>
      </View>
      <Copy small muted>
        Creates a draft. Review before sending.
      </Copy>
    </View>
  );
}

export function RunUsage({ run }: { run?: Run }) {
  const { colors: c } = useTheme();
  if (!run || (run.usage.input_tokens == null && run.usage.output_tokens == null)) return null;
  return (
    <Text style={{ fontSize: 11, color: c.subtle }}>
      Input {run.usage.input_tokens ?? '?'} · output {run.usage.output_tokens ?? '?'} tokens ·{' '}
      {run.usage.cost_status} cost{' '}
      {run.usage.cost_usd == null ? 'unknown' : `$${run.usage.cost_usd}`}
    </Text>
  );
}
