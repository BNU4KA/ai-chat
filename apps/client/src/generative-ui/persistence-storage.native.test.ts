import { expect, it, vi } from 'vitest';

const disk = vi.hoisted(() => new Map<string, string>());
const failure = vi.hoisted(() => ({ read: false, write: false, delete: false }));
vi.mock('expo-file-system', () => ({
  Paths: { document: 'documents' },
  File: class {
    constructor(
      _directory: string,
      private name: string,
    ) {}
    get exists() {
      return disk.has(this.name);
    }
    get size() {
      return disk.get(this.name)?.length ?? 0;
    }
    textSync() {
      if (failure.read) throw new Error('File not readable');
      return disk.get(this.name);
    }
    create() {
      disk.set(this.name, '');
    }
    writeSync(raw: string) {
      if (failure.write) {
        disk.set(this.name, raw.slice(0, -2));
        throw new Error('Interrupted write');
      }
      disk.set(this.name, raw);
    }
    delete() {
      if (failure.delete) throw new Error('File not removable');
      disk.delete(this.name);
    }
  },
}));

it('coalesces native writes, restores the latest committed data after restart, and cancels writes on deletion', async () => {
  vi.useFakeTimers();
  try {
    const storage = await import('./persistence-storage.native');
    storage.writeWidgetStorage('alpha', '["first"]');
    storage.writeWidgetStorage('alpha', '["second"]');
    expect(disk.size).toBe(0);
    expect(storage.readWidgetStorage('alpha', 100)).toBe('["second"]');
    vi.advanceTimersByTime(250);
    storage.writeWidgetStorage('beta', '["other"]');
    storage.flushWidgetState();
    expect([...disk.values()]).toEqual(['1\n["second"]', '1\n["other"]']);
    failure.write = true;
    storage.writeWidgetStorage('alpha', '["interrupted"]');
    storage.flushWidgetState();
    vi.clearAllTimers();

    vi.resetModules();
    const restarted = await import('./persistence-storage.native');
    expect(restarted.readWidgetStorage('alpha', 100)).toBe('["second"]');
    expect(restarted.readWidgetStorage('alpha', 2)).toBeUndefined();
    expect(restarted.readWidgetStorage('beta', 100)).toBe('["other"]');
    restarted.writeWidgetStorage('alpha', '["retried"]');
    restarted.flushWidgetState();
    failure.write = false;
    vi.advanceTimersByTime(500);
    expect([...disk.values()]).toContain('2\n["retried"]');
    restarted.writeWidgetStorage('alpha', '["stale"]');
    failure.delete = true;
    restarted.deleteWidgetStorage('alpha');
    expect(restarted.readWidgetStorage('alpha', 100)).toBe('[]');
    expect([...disk.values()]).toContain('3\n[]');
    failure.delete = false;
    vi.runAllTimers();
    expect(restarted.readWidgetStorage('alpha', 100)).toBe('[]');
    expect(restarted.readWidgetStorage('beta', 100)).toBe('["other"]');
    expect([...disk.values()].sort()).toEqual(['1\n["other"]', '4\n[]']);
    failure.read = true;
    restarted.deleteWidgetStorage('beta');
    failure.read = false;
    expect(restarted.readWidgetStorage('beta', 100)).toBe('[]');
  } finally {
    vi.useRealTimers();
    failure.read = false;
    failure.write = false;
    failure.delete = false;
    disk.clear();
  }
});
