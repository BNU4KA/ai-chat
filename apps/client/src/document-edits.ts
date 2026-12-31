import type { Document } from './workspace';

function initial(base: Document) {
  return {
    base,
    title: base.title,
    content: base.content,
    selection: { start: 0, end: 0 },
    replacement: '',
    instruction: '',
    busy: false,
    error: null as unknown,
  };
}
type Edit = ReturnType<typeof initial>;

export function hasEdits(edit: Edit) {
  return edit.title !== edit.base.title || edit.content !== edit.base.content;
}

// Library and Work tools can unmount or reopen the editor while a save is in flight.
// Only retain open editors and outstanding work, for the lifetime of this account.
const sessions = new WeakMap<AbortSignal, Map<string, Editor>>();
interface Editor {
  subscribe: (notify: () => void) => () => void;
  read: () => Edit;
  update: (patch: Partial<Edit>) => void;
  receive: (fresh: Document) => void;
  saved: (submitted: Edit, updated: Document, range: boolean) => void;
}

export function documentEdits(signal: AbortSignal, doc: Document): Editor {
  let documents = sessions.get(signal);
  if (!documents) {
    documents = new Map();
    sessions.set(signal, documents);
  }
  return documents.get(doc.id) ?? makeEditor(signal, documents, doc);
}

export function forgetDocumentEdits(signal: AbortSignal, id: string) {
  sessions.get(signal)?.delete(id);
}

function makeEditor(signal: AbortSignal, documents: Map<string, Editor>, doc: Document) {
  const listeners = new Set<() => void>();
  let value = initial(doc);
  function release() {
    if (!listeners.size && !value.busy && !hasEdits(value) && !value.replacement && !value.instruction)
      documents.delete(doc.id);
  }
  function update(patch: Partial<Edit>) {
    if (signal.aborted) return;
    value = { ...value, ...patch };
    release();
    listeners.forEach((notify) => notify());
  }
  const editor: Editor = {
    subscribe(notify: () => void) {
      documents.set(doc.id, editor);
      listeners.add(notify);
      return () => {
        listeners.delete(notify);
        release();
      };
    },
    read: () => value,
    update,
    receive(fresh: Document) {
      if (fresh.version <= value.base.version || value.busy || hasEdits(value) || value.replacement) return;
      update({ ...initial(fresh), instruction: value.instruction });
    },
    saved(submitted: Edit, base: Document, range: boolean) {
      const replaceContent = value.content === submitted.content;
      const clearSelection = range && replaceContent && value.replacement === submitted.replacement;
      update({
        base,
        busy: false,
        error: null,
        title: !range && value.title === submitted.title ? base.title : value.title,
        content: replaceContent ? base.content : value.content,
        ...(clearSelection ? { selection: { start: 0, end: 0 }, replacement: '' } : {}),
      });
    },
  };
  return editor;
}
