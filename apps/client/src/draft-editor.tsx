'use dom';

import { useLayoutEffect, useRef, useState } from 'react';
import type { DOMProps } from 'expo/dom';
import { documentContentSchema, type DocumentBlock } from '@ai-chat/contracts';
import { EditorState, Selection, TextSelection, type Command } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { baseKeymap } from 'prosemirror-commands';
import { keymap } from 'prosemirror-keymap';
import {
  appendCanvas,
  canvasEnter,
  currentKind,
  editRow,
  formatSelection,
  fromCanvas,
  removeSelected,
  toCanvas,
} from './canvas-document';
import { paths, type Icon } from './draft-icons';
import { translate } from './locale-core';

export type DraftCursor = {
  head: number;
  anchor: number;
  top: number;
  focus: 'body' | 'title' | null;
  titleStart: number;
  titleEnd: number;
};

interface Props {
  dom?: DOMProps;
  initialPosition: DraftCursor | null;
  onPosition: (cursor: DraftCursor) => Promise<void>;
  title: string;
  blocks: DocumentBlock[];
  revision: number;
  canUndo: boolean;
  canRedo: boolean;
  onTitle: (value: string) => Promise<void>;
  onChange: (value: DocumentBlock[]) => Promise<void>;
  onHistory: (type: 'undo' | 'redo') => Promise<void>;
  locked: boolean;
  language: 'en' | 'ru';
  palette: Record<'text' | 'muted' | 'border' | 'surface' | 'raised' | 'info', string>;
}

const formats = [
  ['paragraph', 'Paragraph'],
  ['heading', 'Heading'],
  ['bullet', 'Bulleted list'],
  ['numbered', 'Numbered list'],
] as const;

export default function DraftDocument(props: Props) {
  const { locked, language, palette, revision } = props;
  const t = (text: string) => translate(text, language);
  const host = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLTextAreaElement>(null);
  const editor = useRef<EditorView | null>(null);
  const latest = useRef(props);
  latest.current = props;
  const [limit, setLimit] = useState(false);
  const [active, setActive] = useState('paragraph');
  function fitTitle() {
    const node = title.current;
    if (node) {
      node.style.height = 'auto';
      node.style.height = node.scrollHeight + 'px';
    }
  }
  useLayoutEffect(() => {
    function history(type: 'undo' | 'redo') {
      if (!latest.current.locked) void latest.current.onHistory(type);
      return true;
    }
    const doc = toCanvas(latest.current.blocks);
    const saved = latest.current.initialPosition;
    const view = new EditorView(host.current!, {
      state: EditorState.create({
        doc,
        selection: saved ? TextSelection.between(
          doc.resolve(Math.min(saved.anchor, doc.content.size)),
          doc.resolve(Math.min(saved.head, doc.content.size)),
        ) : undefined,
        plugins: [
          keymap({
            Enter: canvasEnter,
            'Mod-z': () => history('undo'),
            'Mod-Shift-z': () => history('redo'),
            'Mod-y': () => history('redo'),
          }),
          keymap(baseKeymap),
        ],
      }),
      editable: () => !latest.current.locked,
      attributes: { role: 'textbox', 'aria-multiline': 'true', 'aria-label': t('Document body') },
      // The file contract contains text and structure only. Never import arbitrary HTML.
      handleDOMEvents: {
        paste(view, event) {
          if (!event.clipboardData) return false;
          const text = event.clipboardData.getData('text/plain');
          event.preventDefault();
          if (text) view.pasteText(text);
          return true;
        },
      },
      handleDrop: (_view, event, _slice, moved) => !moved && !!event.dataTransfer?.files.length,
      dispatchTransaction(this: EditorView, tr) {
        const next = this.state.apply(tr);
        const blocks = tr.docChanged ? fromCanvas(next.doc) : null;
        if (blocks) {
          const valid = documentContentSchema.safeParse({ blocks }).success;
          setLimit(!valid);
          if (!valid) return;
        }
        this.updateState(next);
        remember(this);
        setActive(currentKind(next));
        if (blocks) void latest.current.onChange(blocks);
      },
    });
    const scroll = host.current!.closest<HTMLElement>('.canvas-scroll')!;
    const heading = title.current!;
    let frame = 0;
    function capture(current: EditorView) {
      const { head, anchor } = current.state.selection;
      void latest.current.onPosition({
        head, anchor, top: scroll.scrollTop,
        focus: document.activeElement === heading ? 'title' : current.hasFocus() ? 'body' : null,
        titleStart: heading.selectionStart,
        titleEnd: heading.selectionEnd,
      });
    }
    function remember(current: EditorView) {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => capture(current));
    }
    const moved = () => remember(view);
    scroll.addEventListener('scroll', moved);
    heading.addEventListener('select', moved);
    heading.addEventListener('input', moved);
    heading.addEventListener('focus', moved);
    view.dom.addEventListener('focus', moved);
    editor.current = view;
    setActive(currentKind(view.state));
    fitTitle();
    if (saved) {
      if (saved.focus === 'body') view.focus();
      if (saved.focus === 'title') {
        heading.focus({ preventScroll: true });
        heading.setSelectionRange(saved.titleStart, saved.titleEnd);
      }
      scroll.scrollTop = saved.top;
    }
    window.addEventListener('resize', fitTitle);
    return () => {
      window.removeEventListener('resize', fitTitle);
      cancelAnimationFrame(frame);
      capture(view);
      scroll.removeEventListener('scroll', moved);
      heading.removeEventListener('select', moved);
      heading.removeEventListener('input', moved);
      heading.removeEventListener('focus', moved);
      view.dom.removeEventListener('focus', moved);
      view.destroy();
      editor.current = null;
    };
  }, []);
  useLayoutEffect(() => {
    editor.current?.setProps({
      editable: () => !locked,
      attributes: { role: 'textbox', 'aria-multiline': 'true', 'aria-label': t('Document body') },
    });
  }, [locked, language]);
  // Only explicit undo, redo or reload may replace the live DOM selection.
  // Normal save acknowledgements can lag behind native typing.
  useLayoutEffect(() => {
    const view = editor.current;
    if (!view || !title.current) return;
    const doc = toCanvas(latest.current.blocks);
    title.current.value = latest.current.title;
    fitTitle();
    if (view.state.doc.eq(doc)) return;
    const point = Math.min(view.state.selection.head, doc.content.size);
    view.updateState(
      EditorState.create({
        doc,
        plugins: view.state.plugins,
        selection: Selection.near(doc.resolve(point)),
      }),
    );
    setActive(currentKind(view.state));
  }, [revision]);

  function run(action: Command) {
    const view = editor.current;
    if (!view || locked) return;
    action(view.state, view.dispatch, view);
    view.focus();
  }
  function button(
    icon: Icon,
    name: string,
    click: () => void,
    disabled = false,
    pressed?: boolean,
  ) {
    return (
      <button
        key={name}
        type="button"
        aria-label={t(name)}
        title={t(name)}
        aria-pressed={pressed}
        disabled={disabled}
        onMouseDown={(e) => e.preventDefault()}
        onClick={click}
      >
        <svg
          width="19"
          height="19"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.85"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d={paths[icon]} />
        </svg>
      </button>
    );
  }
  return (
    <div className="draft-canvas" style={{ color: palette.text, backgroundColor: palette.surface }}>
      <style>{styles}</style>
      {!locked && (
        <div
          className="canvas-tools"
          data-testid="draft-toolbar"
          style={{ borderColor: palette.border }}
        >
          {button('undo', 'Undo', () => void props.onHistory('undo'), !props.canUndo)}
          {button('redo', 'Redo', () => void props.onHistory('redo'), !props.canRedo)}
          <span />
          {formats.map(([kind, name]) =>
            button(
              kind,
              name,
              () => run(formatSelection(kind)),
              active === 'table',
              active === kind,
            ),
          )}
          <span />
          {button('trash', 'Remove block', () => run(removeSelected))}
        </div>
      )}
      {limit && (
        <div role="alert">{t('Edit exceeds the document limits. Try a shorter selection.')}</div>
      )}
      <div className="canvas-scroll" data-testid="draft-scroll">
        <div className="canvas-page">
          <textarea
            ref={title}
            aria-label={t('Draft title')}
            rows={1}
            maxLength={200}
            readOnly={locked}
            defaultValue={props.title}
            placeholder={t('Untitled document')}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                editor.current?.focus();
              }
            }}
            onChange={(e) => {
              const value = e.currentTarget.value.replace(/[\r\n]+/g, ' ');
              e.currentTarget.value = value;
              fitTitle();
              void props.onTitle(value);
            }}
          />
          <div ref={host} />
          {!locked && (
            <div
              className="canvas-add"
              style={{ borderColor: palette.border, color: palette.muted }}
            >
              <button
                aria-label={t('Add paragraph')}
                onClick={() => run(appendCanvas('paragraph'))}
              >
                + {t('Add paragraph')}
              </button>
              <button aria-label={t('Add table')} onClick={() => run(appendCanvas('table'))}>
                + {t('Add table')}
              </button>
              {active === 'table' && (
                <>
                  <button onClick={() => run(editRow(true))}>{t('Add table row')}</button>
                  <button onClick={() => run(editRow(false))}>{t('Remove table row')}</button>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

const styles = `
body:has(> #root > .draft-canvas) {margin:0;overflow:hidden}
#root:has(> .draft-canvas) {height:100vh;height:100dvh}
.draft-canvas {flex:1; height:100%; min-height:0; min-width:0;display:flex;flex-direction:column;font:16px/1.65 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
.draft-canvas * {box-sizing:border-box}
.canvas-scroll {overflow:auto;min-height:0;flex:1;overscroll-behavior:contain}
.canvas-page {width:100%;max-width:760px;margin:auto;padding:28px 6% 80px}
.canvas-tools,.canvas-add {display:flex;align-items:center;gap:3px;flex-shrink:0}
.canvas-tools {overflow-x:auto;justify-content:safe center;padding:5px;border-bottom:1px solid}
.canvas-tools span {height:18px;border-left:1px solid;opacity:.2;margin:0 3px}
.draft-canvas button {cursor:pointer;background:none;color:inherit;border:0;border-radius:9px;min-height:44px;font:inherit}
.canvas-tools button {display:grid;place-items:center;flex:0 0 44px;width:44px}
.draft-canvas button:hover,.draft-canvas button[aria-pressed=true] {background:color-mix(in srgb,currentColor 10%,transparent)}
.draft-canvas button[aria-pressed=true] {color:#479cf7}
.draft-canvas button:focus-visible {outline:2px solid currentColor;outline-offset:-3px}
@media (prefers-reduced-motion:no-preference) {
  .draft-canvas button {transition:background-color 150ms ease,color 150ms ease}
}
.draft-canvas button:disabled {opacity:.3;cursor:default}
.canvas-add {font-size:14px;gap:8px;flex-wrap:wrap;border-top:1px solid;margin-top:18px;padding-top:8px}
.canvas-page textarea {display:block;width:100%;font:inherit;font-weight:700;font-size:28px;line-height:1.28;letter-spacing:-.6px;color:inherit;background:transparent;border:0;resize:none;overflow:hidden;padding:0;margin:0 0 18px;outline:0}
.draft-canvas .ProseMirror {position:relative;white-space:pre-wrap;overflow-wrap:anywhere;outline:none!important;min-height:90px;font:inherit;cursor:text;user-select:text;-webkit-user-select:text}
.draft-canvas .ProseMirror p {margin:0 0 .75em}
.draft-canvas .ProseMirror h1,.draft-canvas .ProseMirror h2,.draft-canvas .ProseMirror h3 {margin:1em 0 .45em;line-height:1.35;font-weight:650;font-size:1.32em}
.draft-canvas .ProseMirror h2 {font-size:1.2em}
.draft-canvas .ProseMirror h3 {font-size:1.08em}
.draft-canvas .ProseMirror ul,.draft-canvas .ProseMirror ol {padding-left:1.55em;margin:.5em 0 1em}
.draft-canvas .ProseMirror li p {margin:0 0 .35em}
.draft-canvas .ProseMirror li {position:relative;padding-left:.2em}
.canvas-grid {overflow-x:auto;margin:1em 0}
.canvas-grid table {border-collapse:collapse;width:100%}
.canvas-grid td {border:1px solid color-mix(in srgb,currentColor 24%,transparent);padding:6px 10px;min-width:110px;vertical-align:top}
.canvas-header {font-weight:600;background:color-mix(in srgb,currentColor 6%,transparent)}
`;
