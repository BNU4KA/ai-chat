import type { PickedFile } from './upload-allow';
import { LIMITS, z } from '@ai-chat/contracts';

export type HeldFile = PickedFile & { key: string };
export type DraftAttachments = { selected: string[]; local: HeldFile[] };

const memory = new Map<string, string>();
const retryAttachments = new Map<string, DraftAttachments>();
const legacy = new Map<string, Record<string, string>>();
const pending = new Map<
  string,
  { owner: string; slot: string; timer: ReturnType<typeof setTimeout> }
>();
const failed = new Set<string>();
const listeners = new Set<(owner: string) => void>();

function bagKey(owner: string) {
  return `composer-drafts:${owner}`;
}

function filesKey(owner: string) {
  return `composer-file-ids:${owner}`;
}

function slotKey(owner: string, slot: string) {
  return `${owner}:${slot}`;
}

function storage(): Storage | null {
  try {
    return globalThis.sessionStorage ?? null;
  } catch {
    return null;
  }
}

function readBag<T>(key: string, valid: (value: unknown) => value is T): Record<string, T> {
  const store = storage();
  if (!store) return {};
  try {
    const parsed = JSON.parse(store.getItem(key) ?? '{}') as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    return Object.fromEntries(
      Object.entries(parsed).filter((entry): entry is [string, T] => valid(entry[1])),
    );
  } catch {
    return {};
  }
}

// Existing tabs may still have the original single bag. Read it once, then
// retire each entry after that slot is written independently.
function legacyDrafts(owner: string) {
  let bag = legacy.get(owner);
  if (!bag) {
    bag = readBag(bagKey(owner), (value) => typeof value === 'string');
    legacy.set(owner, bag);
  }
  return bag;
}

const fileIds = z.array(z.uuid()).max(LIMITS.attachmentsPerMessage);
function attachmentBag(owner: string) {
  return readBag(filesKey(owner), (value): value is string[] => fileIds.safeParse(value).success);
}

function writeBag(key: string, bag: Record<string, unknown>) {
  const store = storage();
  if (!store) return;
  try {
    if (Object.keys(bag).length === 0) store.removeItem(key);
    else store.setItem(key, JSON.stringify(bag));
  } catch {
    return;
  }
}

export function readComposerDraft(owner: string, slot: string): string {
  const id = slotKey(owner, slot);
  const cached = memory.get(id);
  if (cached !== undefined) return cached;
  try {
    const text = storage()?.getItem(`composer-draft:${id}`) ?? legacyDrafts(owner)[slot] ?? '';
    memory.set(id, text);
    return text;
  } catch {
    return '';
  }
}

export function watchDraftFailures(listener: (owner: string) => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function draftStorageFailed(owner: string, slot: string) {
  return failed.has(slotKey(owner, slot));
}

function persist(owner: string, slot: string) {
  const id = slotKey(owner, slot);
  const text = memory.get(id);
  const key = `composer-draft:${id}`;
  try {
    const store = storage();
    if (!store) {
      if (typeof document === 'undefined') return;
      throw new Error('Storage disabled');
    }
    if (text) store.setItem(key, text);
    else store.removeItem(key);
    const bag = legacyDrafts(owner);
    if (Object.hasOwn(bag, slot)) {
      delete bag[slot];
      writeBag(bagKey(owner), bag);
    }
    if (failed.delete(id)) for (const listener of listeners) listener(owner);
  } catch {
    if (!text || failed.has(id)) return;
    failed.add(id);
    for (const listener of listeners) listener(owner);
  }
}

export function writeComposerDraft(owner: string, slot: string, text: string, defer = false) {
  const id = slotKey(owner, slot);
  memory.set(id, text);
  const previous = pending.get(id);
  if (previous) {
    clearTimeout(previous.timer);
    pending.delete(id);
  }
  if (!defer || !text || typeof document === 'undefined') {
    persist(owner, slot);
    return;
  }
  const timer = setTimeout(() => {
    pending.delete(id);
    persist(owner, slot);
  }, 160);
  pending.set(id, { owner, slot, timer });
}

export function flushComposerDrafts(owner: string) {
  for (const [id, entry] of pending) {
    if (entry.owner !== owner) continue;
    clearTimeout(entry.timer);
    pending.delete(id);
    persist(owner, entry.slot);
  }
}

export function readRetryAttachments(owner: string, slot: string) {
  const cached = retryAttachments.get(slotKey(owner, slot));
  if (cached) return cached;
  const selected = attachmentBag(owner)[slot];
  return selected ? { selected, local: [] } : undefined;
}

export function writeRetryAttachments(owner: string, slot: string, found?: DraftAttachments) {
  const key = slotKey(owner, slot);
  if (found && (found.selected.length || found.local.length)) retryAttachments.set(key, found);
  else retryAttachments.delete(key);
  // Only ready server identifiers can survive a reload, never local file data or URIs.
  const bag = attachmentBag(owner);
  if (found?.selected.length) bag[slot] = found.selected;
  else if (bag[slot]) delete bag[slot];
  else return;
  writeBag(filesKey(owner), bag);
}

export function clearComposerDrafts(owner?: string) {
  for (const [id, entry] of pending) {
    if (owner && entry.owner !== owner) continue;
    clearTimeout(entry.timer);
    pending.delete(id);
  }
  if (!owner) {
    memory.clear();
    retryAttachments.clear();
    legacy.clear();
    failed.clear();
    return;
  }
  legacy.delete(owner);
  for (const drafts of [memory, retryAttachments, failed]) {
    for (const key of drafts.keys()) {
      if (key.startsWith(`${owner}:`)) drafts.delete(key);
    }
  }
  writeBag(bagKey(owner), {});
  writeBag(filesKey(owner), {});
  const store = storage();
  if (!store) return;
  try {
    const prefix = `composer-draft:${owner}:`;
    for (let i = store.length - 1; i >= 0; i--) {
      const key = store.key(i);
      if (key?.startsWith(prefix)) store.removeItem(key);
    }
  } catch {
    // The browser may have revoked access since the last write.
  }
}
