import { haptic } from './motion';
import { ui, fileRow } from './ui-tokens';
import { ModalPanel } from './modal-panel';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type RefObject,
  type ReactNode,
  type ComponentRef,
} from 'react';
import { PanResponder, Platform, StyleSheet, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Clipboard from 'expo-clipboard';
import { DOCUMENT_FORMATS, documentPlainText, type DocumentBlock } from '@ai-chat/contracts';
import { accountScope } from './account-scope';
import { api, ApiError, json } from './api';
import { DraftDocument, type DraftCursor } from './deferred-features';
import { useLocale } from './locale';
import { Pressable, Text } from './locale-ui';
import { useTheme } from './theme';
import type { DocumentDraft } from './types';
import { Button, Copy, ErrorNotice } from './ui';
import { DraftControl, DraftIcon } from './draft-controls';
import { draftHistory } from './draft-history';

const CHAT_MIN_WIDTH = 380;
const DRAFT_PANEL_MIN_WIDTH = 400;
const DRAFT_PANEL_MAX_WIDTH = 900;
// Height of the chat header; the panel starts below it so the header never covers its controls.
const HEADER_OFFSET = 52;

export function clampDraftPanelWidth(width: number, availableWidth: number) {
  const max = Math.min(DRAFT_PANEL_MAX_WIDTH, Math.floor(availableWidth - CHAT_MIN_WIDTH));
  // An overlay occupies no space in the chat column.
  if (max < DRAFT_PANEL_MIN_WIDTH) return 0;
  return Math.min(max, Math.max(DRAFT_PANEL_MIN_WIDTH, Math.round(width)));
}

type SaveState = 'saved' | 'unsaved' | 'saving' | 'error' | 'created';

const statusText: Record<SaveState, string> = {
  saved: 'Saved',
  unsaved: 'Unsaved changes',
  saving: 'Saving…',
  error: 'Could not save',
  created: 'File created',
};

export type DraftPosition = DraftCursor & { id: string };

export function DraftPanel({
  position,
  draftId,
  width,
  onWidthChange,
  onClose,
}: {
  position: RefObject<DraftPosition | null>;
  draftId: string;
  width: number;
  onWidthChange: (width: number) => void;
  onClose: () => void;
}) {
  const { colors: c } = useTheme();
  const [leaving, setLeaving] = useState(false);
  const wide = width > 0 && !leaving;
  const inset = useSafeAreaInsets();
  const topOffset = HEADER_OFFSET + (inset.top || 0);
  const query = useQuery({
    queryKey: ['document-draft', draftId],
    queryFn: () => api<DocumentDraft>(`/v1/document-drafts/${draftId}`),
  });
  const [resizing, setResizing] = useState(false);
  const latest = useRef({ width, onWidthChange });
  latest.current = { width, onWidthChange };
  const dragStart = useRef(width);
  const nextWidth = useRef(width);
  const frame = useRef<number | null>(null);
  const resize = useCallback((dx: number) => {
    nextWidth.current = dragStart.current - dx;
    if (frame.current !== null) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      latest.current.onWidthChange(nextWidth.current);
    });
  }, []);
  useLayoutEffect(() => {
    if (!wide) setResizing(false);
    return () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      frame.current = null;
    };
  }, [wide]);
  const handleRef = useRef<ComponentRef<typeof View>>(null);
  const resizer = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onShouldBlockNativeResponder: () => true,
        onPanResponderGrant: () => {
          dragStart.current = latest.current.width;
          setResizing(true);
        },
        onPanResponderMove: (_, gesture) => resize(gesture.dx),
        onPanResponderRelease: () => setResizing(false),
        onPanResponderTerminate: () => setResizing(false),
      }),
    [resize],
  );
  useEffect(() => {
    if (Platform.OS !== 'web' || !wide) return;
    const node = handleRef.current as unknown as HTMLElement | null;
    if (!node?.addEventListener) return;
    let alive = true;
    let stop: (() => void) | null = null;
    const onDown = (event: PointerEvent) => {
      if (event.button !== 0 || stop) return;
      event.preventDefault();
      event.stopPropagation();
      node.setPointerCapture(event.pointerId);
      const originX = event.clientX;
      dragStart.current = latest.current.width;
      const lock = document.createElement('style');
      lock.textContent = 'body * { user-select: none !important; }';
      document.head.append(lock);
      setResizing(true);
      const move = (ev: PointerEvent) => {
        ev.preventDefault();
        resize(ev.clientX - originX);
      };
      const end = () => {
        node.removeEventListener('pointermove', move);
        node.removeEventListener('pointerup', end);
        node.removeEventListener('pointercancel', end);
        node.removeEventListener('lostpointercapture', end);
        lock.remove();
        stop = null;
        if (alive) setResizing(false);
      };
      stop = end;
      node.addEventListener('pointermove', move);
      node.addEventListener('pointerup', end);
      node.addEventListener('pointercancel', end);
      node.addEventListener('lostpointercapture', end);
    };
    node.addEventListener('pointerdown', onDown);
    return () => {
      alive = false;
      node.removeEventListener('pointerdown', onDown);
      stop?.();
    };
  }, [wide, resize, query.data?.id]);
  const dismiss = wide ? onClose : () => setLeaving(true);
  const editorClose = useRef<(() => Promise<void>) | null>(null);
  const shell = wide
    ? {
        position: 'absolute' as const,
        top: 0,
        right: 0,
        bottom: 0,
        width,
        borderLeftWidth: 1,
        borderColor: c.border,
      }
    : { flex: 1 };
  function panel(children: ReactNode) {
    const content = (
      <View
        testID="draft-panel"
        accessibilityLabel="Document draft"
        style={[
          shell,
          { zIndex: 45, backgroundColor: c.surface, paddingTop: wide ? topOffset : 0 },
        ]}
      >
        {children}
        {wide && (
          <View
            ref={handleRef}
            {...(Platform.OS === 'web' ? {} : resizer.panHandlers)}
            testID="draft-panel-resize"
            accessibilityRole="separator"
            accessibilityLabel="Resize draft panel"
            style={[
              {
                position: 'absolute',
                top: 0,
                bottom: 0,
                left: -8,
                width: 16,
                zIndex: 2,
                alignItems: 'center',
                justifyContent: 'center',
              },
              Platform.OS === 'web'
                ? ({ cursor: 'col-resize', touchAction: 'none' } as object)
                : null,
            ]}
          >
            <View style={[styles.grip, { backgroundColor: resizing ? c.info : 'transparent' }]} />
          </View>
        )}
      </View>
    );
    return wide ? (
      content
    ) : (
      <ModalPanel
        visible={!leaving}
        onHidden={onClose}
        tall
        desktopStyle={{ maxWidth: 820, height: '88%' }}
        close={() => (editorClose.current ? void editorClose.current() : dismiss())}
      >
        {content}
      </ModalPanel>
    );
  }
  // Keep history, pending saves and validation above the dock/modal boundary.
  return query.data ? (
    <DraftEditor
      key={query.data.id}
      position={position}
      draft={query.data}
      onClose={dismiss}
      editorClose={editorClose}
      panel={panel}
    />
  ) : panel(
    <View style={styles.bar}>
      <DraftControl icon="back" label="Back" onPress={dismiss} />
      <Copy muted>{query.error ? String(query.error) : 'Loading draft…'}</Copy>
    </View>,
  );
}

function DraftEditor({
  panel,
  position,
  draft,
  onClose,
  editorClose,
}: {
  panel: (children: ReactNode) => ReactNode;
  position: RefObject<DraftPosition | null>;
  draft: DocumentDraft;
  onClose: () => void;
  editorClose: RefObject<(() => Promise<void>) | null>;
}) {
  const cache = useQueryClient();
  // Cleanup can run after the next account has already been bound.
  const [{ signal }] = useState(accountScope);
  const { colors: c } = useTheme();
  const { language } = useLocale();
  const [revision, resetEditor] = useReducer((value: number) => value + 1, 0);
  const [history, dispatch] = useReducer(draftHistory, {
    past: [], page: { title: draft.title, blocks: draft.content.blocks }, future: [],
  });
  const { title, blocks } = history.page;
  const [format, setFormat] = useState(draft.format);
  const [compact, setCompact] = useState(true);
  const [state, setState] = useState<SaveState>(draft.status === 'created' ? 'created' : 'saved');
  const [error, setError] = useState<unknown>(null);
  const conflict = useRef(false);
  const discarded = useRef(false);
  const [reloading, setReloading] = useState(false);
  const [copied, setCopied] = useState(false);
  const versionRef = useRef(draft.version);
  const saved = useRef({ format: draft.format, title: draft.title, blocks: JSON.stringify(draft.content.blocks) });
  const pending = useRef(0);
  const chain = useRef<Promise<boolean>>(Promise.resolve(true));
  const [creating, setCreating] = useState(false);
  const locked = state === 'created';
  const dirty =
    format !== saved.current.format || title.trim() !== saved.current.title || JSON.stringify(blocks) !== saved.current.blocks;
  const editBlocks = useCallback(async (next: DocumentBlock[]) => {
    dispatch({ type: 'blocks', update: () => next });
  }, []);

  function save(nextTitle: string, nextBlocks: DocumentBlock[]): Promise<boolean> {
    const serialized = JSON.stringify(nextBlocks);
    pending.current++;
    chain.current = chain.current.then(async () => {
      if (signal.aborted || conflict.current || discarded.current) return false;
      const body = {
        format,
        title: nextTitle.trim(),
        content: { blocks: nextBlocks },
      };
      if (
        format === saved.current.format &&
        body.title === saved.current.title &&
        serialized === saved.current.blocks
      ) return true;
      if (!body.title || body.content.blocks.length === 0) {
        setError(new Error('A draft needs a title and some text.'));
        setState('error');
        return false;
      }
      setState('saving');
      try {
        const next = await api<DocumentDraft>(
          `/v1/document-drafts/${draft.id}`,
          json('PATCH', body, versionRef.current),
        );
        if (signal.aborted) return false;
        cache.setQueryData(['document-draft', draft.id], next);
        versionRef.current = next.version;
        saved.current = { format: next.format, title: next.title, blocks: serialized };
        setError(null);
        setState('saved');
        void cache.invalidateQueries({ queryKey: ['document-drafts', draft.conversation_id] });
        return true;
      } catch (e) {
        recordError(e);
        return false;
      }
    }).finally(() => { pending.current--; });
    return chain.current;
  }

  useEffect(() => {
    setCopied(false);
    if (locked || creating || conflict.current) return;
    if (!dirty) {
      setState((current) => current === 'unsaved' ? 'saved' : current);
      return;
    }
    setState('unsaved');
    const timer = setTimeout(() => void save(title, blocks), 800);
    return () => clearTimeout(timer);
  }, [title, blocks, format, locked, dirty, creating]);

  // The sidebar and chat gestures can unmount the panel before the debounce fires.
  const flush = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    flush.current =
      (dirty || pending.current > 0) && !locked && !creating
        ? () => {
            void save(title, blocks);
          }
        : null;
  });
  useLayoutEffect(() => () => {
    if (!signal.aborted) flush.current?.();
  }, [signal]);

  function recordError(e: unknown) {
    if (signal.aborted) return;
    if (e instanceof ApiError && e.code === 'VERSION_CONFLICT') conflict.current = true;
    setError(e);
    setState('error');
  }

  async function copyLocal() {
    if (signal.aborted) return;
    try {
      await Clipboard.setStringAsync(title + '\n\n' + documentPlainText(blocks));
      if (!signal.aborted) setCopied(true);
    } catch (e) {
      if (!signal.aborted) setError(e);
    }
  }

  function discard() {
    if (signal.aborted) return;
    discarded.current = true;
    flush.current = null;
    void cache.invalidateQueries({ queryKey: ['document-draft', draft.id] });
    onClose();
  }

  async function reload() {
    if (signal.aborted) return;
    setReloading(true);
    try {
      const latest = await api<DocumentDraft>('/v1/document-drafts/' + draft.id);
      if (signal.aborted) return;
      cache.setQueryData(['document-draft', draft.id], latest);
      versionRef.current = latest.version;
      setFormat(latest.format);
      saved.current = { format: latest.format, title: latest.title, blocks: JSON.stringify(latest.content.blocks) };
      resetEditor();
      dispatch({ type: 'reload', page: { title: latest.title, blocks: latest.content.blocks } });
      conflict.current = false;
      setError(null);
      setState(latest.status === 'created' ? 'created' : 'saved');
      void cache.invalidateQueries({ queryKey: ['document-drafts', draft.conversation_id] });
    } catch (e) {
      if (!signal.aborted) setError(e);
    } finally {
      if (!signal.aborted) setReloading(false);
    }
  }

  async function close() {
    if ((dirty || pending.current > 0) && !(await save(title, blocks))) return;
    if (!signal.aborted) onClose();
  }

  // Backdrop taps must await the same save as the editor's Back button.
  useLayoutEffect(() => {
    editorClose.current = close;
    return () => {
      editorClose.current = null;
    };
  });

  async function createFile() {
    if (signal.aborted || creating) return;
    setCreating(true);
    const success = await save(title, blocks);
    if (signal.aborted) return;
    if (!success) {
      setCreating(false);
      return;
    }
    setState('saving');
    try {
      const created = await api<DocumentDraft>(
        `/v1/document-drafts/${draft.id}/create`,
        json('POST', undefined, versionRef.current),
      );
      if (signal.aborted) return;
      cache.setQueryData(['document-draft', draft.id], created);
      setError(null);
      setState('created');
      void cache.invalidateQueries({ queryKey: ['document-drafts', draft.conversation_id] });
      void cache.invalidateQueries({ queryKey: ['messages', draft.conversation_id] });
      void cache.invalidateQueries({ queryKey: ['document-draft', draft.id] });
    } catch (e) {
      recordError(e);
    } finally {
      if (!signal.aborted) setCreating(false);
    }
  }

  const status = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      {(state === 'saved' || locked) && <DraftIcon icon="check" color={c.success} size={16} />}
      <Text accessibilityLiveRegion="polite" numberOfLines={1} style={{ flexShrink: 1, fontSize: ui.type.caption, color: state === 'error' ? c.danger : c.muted }}>
        {statusText[state]}
      </Text>
    </View>
  );
  return panel(
    <View style={{ flex: 1 }}>
      <View
        onLayout={({ nativeEvent }) => setCompact(nativeEvent.layout.width < 460)}
        style={[styles.bar, { borderColor: c.border }]}
      >
        <DraftControl icon="back" label="Back" onPress={() => void close()} />
        {locked ? (
          <Text translate={false} style={{ color: c.text, fontSize: 12, fontWeight: '700' }}>
            {format.toUpperCase()}
          </Text>
        ) : (
          <View accessibilityRole="radiogroup" accessibilityLabel="File format" style={[styles.formats, { backgroundColor: c.raised, borderColor: c.border }]}>
            {DOCUMENT_FORMATS.map((option) => {
              const selected = format === option;
              return (
                <Pressable
                  key={option}
                  accessibilityRole="radio"
                  accessibilityLabel={option.toUpperCase()}
                  aria-checked={selected}
                  disabled={creating || reloading || conflict.current}
                  onPress={() => { if (!selected) haptic(); setFormat(option); }}
                  style={({ pressed, hovered }) => [styles.format, {
                    backgroundColor: selected ? c.accent : pressed || hovered ? c.hover : 'transparent',
                  }]}
                >
                  <Text translate={false} style={{ color: selected ? c.accentText : c.text, fontSize: 12, fontWeight: '700' }}>
                    {option.toUpperCase()}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        )}
        <View style={{ flex: 1 }}>{!compact && status}</View>
        {!locked && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Create file"
            disabled={conflict.current || creating || state === 'saving'}
            onPress={() => void createFile()}
            style={({ pressed, hovered }) => [styles.create, {
              backgroundColor: c.accent,
              opacity: conflict.current || creating || state === 'saving' ? 0.55 : pressed || hovered ? 0.85 : 1,
            }]}
          >
            <Text style={{ color: c.accentText, fontSize: ui.type.action, fontWeight: '600' }}>
              {creating ? 'Creating…' : 'Create file'}
            </Text>
          </Pressable>
        )}
      </View>
      {compact && <View style={{ alignItems: 'center', paddingTop: 4 }}>{status}</View>}
      {error != null && (
        <View style={{ paddingHorizontal: 18 }}>
          {conflict.current && <Copy>This draft changed elsewhere. Reload replaces your edits.</Copy>}
          <ErrorNotice error={error} />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            <Button quiet onPress={() => void copyLocal()}>{copied ? 'Copied' : 'Copy local text'}</Button>
            {conflict.current && (
              <Button quiet disabled={reloading} onPress={() => void reload()}>Reload draft</Button>
            )}
            <Button quiet danger disabled={reloading} onPress={discard}>Close without saving</Button>
          </View>
        </View>
      )}
      <DraftDocument
        initialPosition={position.current?.id === draft.id ? position.current : null}
        onPosition={async (cursor) => {
          position.current = { id: draft.id, ...cursor };
        }}
        title={title}
        dom={{ style: { flex: 1, backgroundColor: c.surface } }}
        revision={revision}
        language={language}
        palette={{text:c.text,muted:c.muted,border:c.border,surface:c.surface,raised:c.raised,info:c.info}}
        onTitle={async (value) => dispatch({ type: 'title', value })}
        canUndo={!!history.past.length}
        canRedo={!!history.future.length}
        onHistory={async (type) => { dispatch({ type }); resetEditor(); }}
        blocks={blocks}
        locked={locked || creating || reloading}
        onChange={editBlocks}
      />
    </View>
  );
}

interface DraftLinkProps {
  title: string;
  format: string;
  created: boolean;
  onOpen: () => void;
}

export function DraftLink({ title, format, created, onOpen }: DraftLinkProps) {
  const { colors: c } = useTheme();
  const action = created ? 'Download' : 'Review';
  return (
    <Pressable
      testID="draft-link"
      accessibilityRole="button"
      accessibilityLabel={created ? `Open file ${title}` : `Open draft ${title}`}
      onPress={onOpen}
      style={({ hovered, pressed }) => [
        styles.link,
        {
          borderColor: c.border,
          backgroundColor: hovered || pressed ? c.hover : c.surface,
        },
      ]}
    >
      <View style={[styles.page, { borderColor: c.border, backgroundColor: c.raised }]}>
        <Text style={[styles.pageLabel, { color: created ? c.successText : c.infoText }]}>
          {format.toUpperCase()}
        </Text>
      </View>
      <View style={styles.linkText}>
        <Text translate={false} numberOfLines={1} style={[styles.linkTitle, { color: c.text }]}>
          {title}
        </Text>
        <Text style={[styles.linkMeta, { color: c.muted }]}>
          {created ? 'File ready' : 'Draft'}
        </Text>
      </View>
      <View style={[styles.action, { backgroundColor: created ? c.accent : c.infoSoft }]}>
        <Text style={[styles.actionLabel, { color: created ? c.accentText : c.infoText }]}>
          {action}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  grip: { width: 2, flex: 1 },
  bar: {
    flexDirection: 'row', alignItems: 'center', minHeight: 62, gap: ui.gap.tiny, flexWrap: 'wrap',
    paddingLeft: 4, paddingRight: 8, paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth,
  },
  formats: { flexDirection: 'row', borderWidth: 1, borderRadius: 10, padding: 2 },
  format: { minHeight: ui.target, minWidth: 48, borderRadius: 8, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 7 },
  create: { borderRadius: ui.radius.pill, paddingHorizontal: 12, minHeight: ui.target, justifyContent: 'center' },
  link: fileRow,
  page: {
    width: ui.target,
    height: 52,
    borderWidth: 1,
    borderRadius: 6,
    borderTopRightRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pageLabel: { fontSize: 10, fontWeight: '800', letterSpacing: 0.4 },
  linkText: { flex: 1, gap: 2, minWidth: 0 },
  linkTitle: { fontSize: ui.type.action, fontWeight: '600' },
  linkMeta: { fontSize: ui.type.caption },
  action: {
    minHeight: 28,
    paddingHorizontal: 10,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionLabel: { fontSize: 12, fontWeight: '600' },
});
