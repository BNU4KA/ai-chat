import type { DocumentBlock } from '@ai-chat/contracts';

type Page = { title: string; blocks: DocumentBlock[] };
export type DraftHistory = { past: Page[]; page: Page; future: Page[] };
type Action =
  | { type: 'reload'; page: Page }
  | { type: 'undo' | 'redo' }
  | { type: 'title'; value: string }
  | { type: 'blocks'; update: (blocks: DocumentBlock[]) => DocumentBlock[] };

export function draftHistory(state: DraftHistory, action: Action): DraftHistory {
  const { past, page, future } = state;
  switch (action.type) {
    case 'reload':
      return { past: [], page: action.page, future: [] };
    case 'undo': {
      const previous = past.at(-1);
      return previous ? { past: past.slice(0, -1), page: previous, future: [...future, page] } : state;
    }
    case 'redo': {
      const next = future.at(-1);
      return next ? { past: [...past, page], page: next, future: future.slice(0, -1) } : state;
    }
    default: {
      const next = action.type === 'title'
        ? { ...page, title: action.value }
        : { ...page, blocks: action.update(page.blocks) };
      if (next.title === page.title && next.blocks === page.blocks) return state;
      return { past: [...past.slice(-49), page], page: next, future: [] };
    }
  }
}
