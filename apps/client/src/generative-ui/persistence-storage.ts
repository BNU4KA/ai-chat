const memory = new Map<string, string>();
const ownerKey = (owner: string) => `generative-ui:${owner}`;

export function readWidgetStorage(owner: string, _limit: number): string | null | undefined {
  return typeof sessionStorage === 'undefined'
    ? memory.get(owner)
    : sessionStorage.getItem(ownerKey(owner));
}

export function writeWidgetStorage(owner: string, raw: string, _purge?: boolean) {
  if (typeof sessionStorage === 'undefined') memory.set(owner, raw);
  else sessionStorage.setItem(ownerKey(owner), raw);
}

export function deleteWidgetStorage(owner: string) {
  memory.delete(owner);
  if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem(ownerKey(owner));
}

export function flushWidgetState() {}
