import type { PickedFile } from './upload-allow';

export type HeldFile = PickedFile & { key: string };
export type DraftAttachments = { selected: string[]; local: HeldFile[] };

const memory = new Map<string, string>();
const retryAttachments = new Map<string, DraftAttachments>();

function bagKey(owner: string) {
  return `composer-drafts:${owner}`;
}

function slotKey(owner: string, slot: string) {
  return `${owner}:${slot}`;
}

function storage(): Storage | null {
  if (typeof sessionStorage === 'undefined') return null;
  return sessionStorage;
}

function readBag(owner: string): Record<string, string> {
  const store = storage();
  if (!store) return {};
  try {
    const parsed = JSON.parse(store.getItem(bagKey(owner)) ?? '{}') as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    return Object.fromEntries(
      Object.entries(parsed).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
    );
  } catch {
    return {};
  }
}

function writeBag(owner: string, bag: Record<string, string>) {
  const store = storage();
  if (!store) return;
  try {
    if (Object.keys(bag).length === 0) store.removeItem(bagKey(owner));
    else store.setItem(bagKey(owner), JSON.stringify(bag));
  } catch {
    return;
  }
}

export function readComposerDraft(owner: string, slot: string): string {
  if (!storage()) return memory.get(slotKey(owner, slot)) ?? '';
  return readBag(owner)[slot] ?? '';
}

export function writeComposerDraft(owner: string, slot: string, text: string) {
  const id = slotKey(owner, slot);
  if (text) memory.set(id, text);
  else memory.delete(id);
  const bag = readBag(owner);
  if (text) bag[slot] = text;
  else delete bag[slot];
  writeBag(owner, bag);
}

export function readRetryAttachments(owner: string, slot: string) {
  return retryAttachments.get(slotKey(owner, slot));
}

export function writeRetryAttachments(owner: string, slot: string, found?: DraftAttachments) {
  const key = slotKey(owner, slot);
  if (found && (found.selected.length || found.local.length)) retryAttachments.set(key, found);
  else retryAttachments.delete(key);
}

export function clearComposerDrafts(owner?: string) {
  if (!owner) {
    memory.clear();
    retryAttachments.clear();
    return;
  }
  for (const drafts of [memory, retryAttachments]) {
    for (const key of drafts.keys()) {
      if (key.startsWith(`${owner}:`)) drafts.delete(key);
    }
  }
  writeBag(owner, {});
}
