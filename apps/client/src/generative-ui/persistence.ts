import { isWidgetValue, type WidgetSpec, type WidgetValue } from '@ai-chat/contracts';
import { initialWidgetState, type WidgetState } from './state';
import { deleteWidgetStorage, readWidgetStorage, writeWidgetStorage } from './persistence-storage';

const limit = 32_000;

function read(owner: string): Map<string, unknown> {
  const raw = readWidgetStorage(owner, limit);
  const records = new Map<string, unknown>();
  if (!raw || raw.length > limit) return records;
  try {
    const value: unknown = JSON.parse(raw);
    if (Array.isArray(value)) {
      for (const entry of value as unknown[]) {
        if (Array.isArray(entry) && typeof entry[0] === 'string') records.set(entry[0], entry[1]);
      }
    }
  } catch {
    return records;
  }
  return records;
}

export function restoreWidget(owner: string, slot: string, spec: WidgetSpec): WidgetState {
  const initial = initialWidgetState(spec);
  let saved: unknown;
  try {
    saved = read(owner).get(slot);
  } catch {
    return initial;
  }
  if (!Array.isArray(saved)) return initial;
  const values = new Map(initial.values);
  for (const entry of saved) {
    if (!Array.isArray(entry)) continue;
    const [key, value] = entry as [unknown, unknown];
    const field = spec.state.find((field) => field.key === key);
    if (field && typeof value !== 'string' && isWidgetValue(field, value))
      values.set(field.key, value);
  }
  return { ...initial, values };
}

export function saveWidget(owner: string, slot: string, values: ReadonlyMap<string, WidgetValue>) {
  try {
    const records = read(owner);
    records.delete(slot);
    const saved = [...values].filter(([, value]) => typeof value !== 'string');
    if (saved.length) records.set(slot, saved);
    write(owner, [...records.entries()].slice(-40));
  } catch {
    return;
  }
}

function write(owner: string, records: [string, unknown][], purge?: boolean) {
  let stored = JSON.stringify(records);
  while (stored.length > limit && records.length > 1) {
    records.shift();
    stored = JSON.stringify(records);
  }
  if (stored.length <= limit) writeWidgetStorage(owner, stored, purge);
}

export function clearWidgetState(owner: string, conversationId?: string) {
  try {
    if (conversationId) {
      let current: Map<string, unknown>;
      try {
        current = read(owner);
      } catch {
        deleteWidgetStorage(owner);
        return;
      }
      const records = [...current].filter(([slot]) => !slot.startsWith(`${conversationId}:`));
      if (records.length === current.size) return;
      if (records.length) {
        write(owner, records, true);
        return;
      }
    }
    deleteWidgetStorage(owner);
  } catch {
    return;
  }
}
