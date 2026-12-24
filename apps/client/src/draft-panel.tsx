import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { PanResponder, Platform, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { DocumentBlock } from '@ai-chat/contracts';
import { api, json } from './api';
import { DraftDocument } from './draft-editor';
import { Pressable, Text } from './locale-ui';
import { useTheme } from './theme';
import type { DocumentDraft } from './types';
import { Button, Copy, ErrorNotice, Field } from './ui';

export const DRAFT_PANEL_WIDTH = 440;
const DRAFT_PANEL_MIN_WIDTH = 360;
const DRAFT_PANEL_MAX_WIDTH = 900;
// Height of the chat header; the panel starts below it so the header never covers its controls.
const HEADER_OFFSET = 52;

export function clampDraftPanelWidth(width: number, windowWidth: number) {
  const max = Math.max(
    DRAFT_PANEL_MIN_WIDTH,
    Math.min(DRAFT_PANEL_MAX_WIDTH, Math.round(windowWidth * 0.7)),
  );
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

export function DraftPanel({
  draftId,
  width,
  onWidthChange,
  onClose,
}: {
  draftId: string;
  width: number;
  onWidthChange: (width: number) => void;
  onClose: () => void;
}) {
  const { colors: c } = useTheme();
  const { width: windowWidth } = useWindowDimensions();
  const wide = windowWidth >= 1024;
  const inset = useSafeAreaInsets();
  const topOffset = HEADER_OFFSET + (inset.top || 0);
  const query = useQuery({
    queryKey: ['document-draft', draftId],
    queryFn: () => api<DocumentDraft>(`/v1/document-drafts/${draftId}`),
  });
  const [resizing, setResizing] = useState(false);
  const latest = useRef({ width, windowWidth, onWidthChange });
  latest.current = { width, windowWidth, onWidthChange };
  const dragStart = useRef(width);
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
        onPanResponderMove: (_, gesture) => {
          const { windowWidth: screen, onWidthChange: change } = latest.current;
          change(clampDraftPanelWidth(dragStart.current - gesture.dx, screen));
        },
        onPanResponderRelease: () => setResizing(false),
        onPanResponderTerminate: () => setResizing(false),
      }),
    [],
  );
  useEffect(() => {
    if (Platform.OS !== 'web' || !wide) return;
    const node = handleRef.current as unknown as HTMLElement | null;
    if (!node?.addEventListener) return;
    let alive = true;
    let stop: (() => void) | null = null;
    const onDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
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
        const { windowWidth: screen, onWidthChange: change } = latest.current;
        change(clampDraftPanelWidth(dragStart.current - (ev.clientX - originX), screen));
      };
      const end = () => {
        node.removeEventListener('pointermove', move);
        node.removeEventListener('pointerup', end);
        node.removeEventListener('pointercancel', end);
        lock.remove();
        stop = null;
        if (alive) setResizing(false);
      };
      stop = end;
      node.addEventListener('pointermove', move);
      node.addEventListener('pointerup', end);
      node.addEventListener('pointercancel', end);
    };
    node.addEventListener('pointerdown', onDown);
    return () => {
      alive = false;
      node.removeEventListener('pointerdown', onDown);
      stop?.();
    };
  }, [wide]);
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
    : { position: 'absolute' as const, top: 0, left: 0, right: 0, bottom: 0 };
  return (
    <View
      testID="draft-panel"
      accessibilityLabel="Document draft"
      style={[shell, { zIndex: 45, backgroundColor: c.background, paddingTop: topOffset }]}
    >
      {query.data ? (
        <DraftEditor key={query.data.id} draft={query.data} onClose={onClose} />
      ) : (
        <Copy muted>{query.error ? String(query.error) : 'Loading draft…'}</Copy>
      )}
      {wide && (
        <View
          ref={handleRef}
          {...resizer.panHandlers}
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
            Platform.OS === 'web' ? ({ cursor: 'col-resize', touchAction: 'none' } as object) : null,
          ]}
        >
          <View style={[styles.grip, { backgroundColor: resizing ? c.info : 'transparent' }]} />
        </View>
      )}
    </View>
  );
}

function DraftEditor({ draft, onClose }: { draft: DocumentDraft; onClose: () => void }) {
  const cache = useQueryClient();
  const { colors: c } = useTheme();
  const [title, setTitle] = useState(draft.title);
  const [blocks, setBlocks] = useState(draft.content.blocks);
  const [state, setState] = useState<SaveState>(draft.status === 'created' ? 'created' : 'saved');
  const [version, setVersion] = useState(draft.version);
  const [error, setError] = useState<unknown>(null);
  const versionRef = useRef(draft.version);
  const saved = useRef({ title: draft.title, blocks: JSON.stringify(draft.content.blocks) });
  const chain = useRef<Promise<boolean>>(Promise.resolve(true));
  const [creating, setCreating] = useState(false);
  const locked = state === 'created';
  const dirty = title.trim() !== saved.current.title || JSON.stringify(blocks) !== saved.current.blocks;
  const editBlocks = useCallback((recipe: (current: DocumentBlock[]) => DocumentBlock[]) => {
    setBlocks(recipe);
  }, []);

  function save(nextTitle: string, nextBlocks: DocumentBlock[]): Promise<boolean> {
    const serialized = JSON.stringify(nextBlocks);
    chain.current = chain.current.then(async () => {
      const body = {
        title: nextTitle.trim(),
        content: { blocks: nextBlocks },
      };
      if (body.title === saved.current.title && serialized === saved.current.blocks) return true;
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
        cache.setQueryData(['document-draft', draft.id], next);
        versionRef.current = next.version;
        setVersion(next.version);
        saved.current = { title: next.title, blocks: serialized };
        setError(null);
        setState('saved');
        void cache.invalidateQueries({ queryKey: ['document-drafts', draft.conversation_id] });
        return true;
      } catch (e) {
        setError(e);
        setState('error');
        return false;
      }
    });
    return chain.current;
  }

  useEffect(() => {
    if (locked || !dirty) return;
    setState('unsaved');
    const timer = setTimeout(() => void save(title, blocks), 800);
    return () => clearTimeout(timer);
  }, [title, blocks, locked]);

  // The sidebar and chat gestures can unmount the panel before the debounce fires.
  const flush = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    flush.current = dirty && !locked && !creating ? () => { void save(title, blocks); } : null;
  });
  useLayoutEffect(() => () => flush.current?.(), []);

  async function close() {
    if (dirty && !(await save(title, blocks))) return;
    onClose();
  }

  async function createFile() {
    if (creating) return;
    setCreating(true);
    if (!(await save(title, blocks))) {
      setCreating(false);
      return;
    }
    setState('saving');
    try {
      const created = await api<DocumentDraft>(`/v1/document-drafts/${draft.id}/create`, json('POST', undefined, versionRef.current));
      cache.setQueryData(['document-draft', draft.id], created);
      setVersion(created.version);
      setError(null);
      setState('created');
      void cache.invalidateQueries({ queryKey: ['document-drafts', draft.conversation_id] });
      void cache.invalidateQueries({ queryKey: ['messages', draft.conversation_id] });
      void cache.invalidateQueries({ queryKey: ['document-draft', draft.id] });
    } catch (e) {
      setError(e);
      setState('error');
    } finally {
      setCreating(false);
    }
  }

  return (
    <View style={{ flex: 1 }}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
          paddingHorizontal: 12,
          paddingVertical: 10,
          borderBottomWidth: 1,
          borderColor: c.border,
        }}
      >
        <Button secondary onPress={() => void close()}>
          Back
        </Button>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 12, color: c.muted }}>
            {draft.format.toUpperCase()} · version {version} · {statusText[state]}
          </Text>
        </View>
        {!locked && (
          <Button disabled={creating || state === 'saving'} onPress={() => void createFile()}>
            Create file
          </Button>
        )}
      </View>
      <View style={styles.editor}>
        <ErrorNotice error={error} />
        <Field
          accessibilityLabel="Draft title"
          value={title}
          onChangeText={setTitle}
          editable={!locked && !creating}
          maxLength={200}
        />
        <DraftDocument blocks={blocks} locked={locked || creating} onChange={editBlocks} />
        {locked ? (
          <Copy small muted>
            The file was created from this draft. Ask the assistant for a revised copy to change it.
          </Copy>
        ) : (
          <Copy small muted>
            Edits save automatically. Create file when the document is ready.
          </Copy>
        )}
      </View>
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
        <Text style={[styles.pageLabel, { color: created ? c.success : c.info }]}>
          {format.toUpperCase()}
        </Text>
      </View>
      <View style={styles.linkText}>
        <Text numberOfLines={1} style={[styles.linkTitle, { color: c.text }]}>
          {title}
        </Text>
        <Text style={[styles.linkMeta, { color: c.muted }]}>{created ? 'File ready' : 'Draft'}</Text>
      </View>
      <View
        style={[
          styles.action,
          { backgroundColor: created ? c.accent : c.infoSoft },
        ]}
      >
        <Text style={[styles.actionLabel, { color: created ? c.accentText : c.info }]}>{action}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  grip: { width: 2, flex: 1 },
  editor: { flex: 1, paddingTop: 14, paddingBottom: 14, paddingHorizontal: 14, gap: 12 },
  link: {
    alignSelf: 'flex-start',
    maxWidth: 420,
    minHeight: 72,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingLeft: 10,
    paddingRight: 12,
    paddingVertical: 10,
    borderWidth: 1,
    borderRadius: 16,
  },
  page: {
    width: 44,
    height: 52,
    borderWidth: 1,
    borderRadius: 6,
    borderTopRightRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pageLabel: { fontSize: 10, fontWeight: '800', letterSpacing: 0.4 },
  linkText: { flex: 1, gap: 2, minWidth: 0 },
  linkTitle: { fontSize: 14, fontWeight: '600' },
  linkMeta: { fontSize: 12 },
  action: {
    minHeight: 28,
    paddingHorizontal: 10,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionLabel: { fontSize: 12, fontWeight: '600' },
});
