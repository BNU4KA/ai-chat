import { File, Paths } from 'expo-file-system';

interface PendingWrite {
  raw: string;
  purge: boolean;
  retries: number;
  timer?: ReturnType<typeof setTimeout>;
}

const pending = new Map<string, PendingWrite>();
const limit = 32_000;
const file = (owner: string, slot: number) =>
  new File(Paths.document, `generative-ui-v1-${encodeURIComponent(owner)}.${slot}.json`);

function latest(owner: string) {
  const snapshots = [0, 1].flatMap((slot) => {
    const stored = file(owner, slot);
    if (!stored.exists || stored.size > limit + 24) return [];
    const text = stored.textSync();
    const newline = text.indexOf('\n');
    const generation = Number(text.slice(0, newline));
    const raw = text.slice(newline + 1);
    if (newline < 1 || !Number.isSafeInteger(generation) || generation < 1 || raw.length > limit)
      return [];
    try {
      return Array.isArray(JSON.parse(raw)) ? [{ slot, generation, raw }] : [];
    } catch {
      return [];
    }
  });
  return snapshots.sort((a, b) => b.generation - a.generation).at(0);
}

export function readWidgetStorage(owner: string, maxLength: number): string | undefined {
  const raw = pending.get(owner)?.raw ?? latest(owner)?.raw;
  return raw !== undefined && raw.length <= maxLength ? raw : undefined;
}

export function writeWidgetStorage(owner: string, raw: string, purge = false) {
  const previous = pending.get(owner);
  clearTimeout(previous?.timer);
  const write = { raw, purge: purge || !!previous?.purge, retries: 0 };
  pending.set(owner, write);
  if (purge) commit(owner);
  else schedule(owner, write, 250);
}

function schedule(owner: string, write: PendingWrite, delay: number) {
  write.timer = setTimeout(() => commit(owner), delay);
}

function remove(owner: string, slot: number) {
  const stored = file(owner, slot);
  if (stored.exists) stored.delete();
}

function commit(owner: string) {
  const write = pending.get(owner);
  if (!write) return;
  clearTimeout(write.timer);
  try {
    let current: ReturnType<typeof latest> = undefined;
    try {
      current = latest(owner);
    } catch (error) {
      if (!write.purge || write.raw !== '[]') throw error;
      try {
        remove(owner, 0);
      } finally {
        remove(owner, 1);
      }
    }
    const slot = current?.slot === 0 ? 1 : 0;
    const next = file(owner, slot);
    next.create({ overwrite: true });
    next.writeSync(`${(current?.generation ?? 0) + 1}\n${write.raw}`);
    if (write.purge) remove(owner, 1 - slot);
    pending.delete(owner);
  } catch {
    if (++write.retries <= 3) schedule(owner, write, 500 * write.retries);
  }
}

export function flushWidgetState() {
  for (const owner of pending.keys()) commit(owner);
}

export function deleteWidgetStorage(owner: string) {
  writeWidgetStorage(owner, '[]', true);
}
