import {
  LIMITS,
  canonicalJson,
  prepSnapshotSchema,
  z,
  type PrepSnapshot,
  type WidgetActionRef,
} from '@ai-chat/contracts';
import * as Crypto from 'expo-crypto';

type Intent = { prep?: PrepSnapshot | null } & (
  | { kind: 'retry'; messageId: string }
  | {
      kind: 'draft' | 'shortcut' | 'widget';
      text: string;
      fileIds: string[];
      action?: WidgetActionRef;
    }
);

const record = z.object({
  conversationId: z.string(),
  digest: z.string(),
  key: z.uuid(),
  clientId: z.uuid(),
  created: z.number(),
  prep: prepSnapshotSchema.nullable(),
  fileIds: z.array(z.uuid()).max(LIMITS.attachmentsPerMessage),
});
type Pending = z.infer<typeof record>;
const memory = new Map<string, Pending[]>();
const storageKey = (owner: string) => `pending-sends:${owner}`;

function read(owner: string): Pending[] {
  const cached = memory.get(owner);
  if (cached) return cached;
  try {
    const raw = globalThis.sessionStorage?.getItem(storageKey(owner));
    if (raw) return record.array().parse(JSON.parse(raw));
  } catch {
    // Unavailable storage or a damaged entry must not block sending.
  }
  return [];
}

function write(owner: string, pending: Pending[]) {
  if (pending.length) memory.set(owner, pending);
  else memory.delete(owner);
  try {
    if (pending.length)
      globalThis.sessionStorage?.setItem(storageKey(owner), JSON.stringify(pending));
    else globalThis.sessionStorage?.removeItem(storageKey(owner));
  } catch {
    // Native and storage-restricted browsers keep outstanding sends in memory.
  }
}

function matchesPrep(original: PrepSnapshot | null, current: PrepSnapshot | null) {
  // Leaving a chat resets prep and submitting clears its steps. Neither is an edit.
  if (!current) return true;
  if (!original) return false;
  const comparable = current.steps.length ? original : { ...original, steps: [] };
  return canonicalJson(comparable) === canonicalJson(current);
}

export async function beginPendingSend(
  owner: string,
  conversationId: string,
  intent: Intent,
  signal: AbortSignal,
) {
  const fileIds = intent.kind === 'retry' ? [] : [...intent.fileIds];
  // Store neither the message nor form/widget values. Preserve the exact attachment
  // order and prep snapshot used by the original POST when rebuilding a retry.
  const digest = await Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    canonicalJson(
      intent.kind === 'retry'
        ? [intent.kind, intent.messageId]
        : [intent.kind, intent.text, [...fileIds].sort(), intent.action ?? null],
    ),
  );
  signal.throwIfAborted();
  const prep = intent.prep ? prepSnapshotSchema.parse(intent.prep) : null;
  const now = Date.now();
  const pending = read(owner).filter((entry) => now - entry.created < LIMITS.idempotencyMs);
  const previous = pending.findLast(
    (entry) =>
      entry.conversationId === conversationId &&
      entry.digest === digest &&
      (intent.kind === 'retry' || matchesPrep(entry.prep, prep)),
  );
  if (previous) return previous;
  const saved = {
    conversationId,
    digest,
    key: Crypto.randomUUID(),
    clientId: Crypto.randomUUID(),
    created: now,
    prep,
    fileIds,
  };
  write(owner, [...pending, saved]);
  return saved;
}

export function finishPendingSend(owner: string, key: string) {
  write(
    owner,
    read(owner).filter((entry) => entry.key !== key),
  );
}

export function hasPendingSend(owner: string, key: string) {
  return read(owner).some((entry) => entry.key === key);
}

export function clearPendingSends(owner: string, conversationId?: string) {
  write(
    owner,
    conversationId ? read(owner).filter((entry) => entry.conversationId !== conversationId) : [],
  );
}

export function isSendRejected(error: unknown) {
  if (!(error instanceof Error) || !('status' in error) || !('code' in error)) return false;
  return (
    typeof error.status === 'number' &&
    error.status >= 400 &&
    error.status < 500 &&
    error.status !== 408 &&
    error.status !== 429 &&
    error.code !== 'REQUEST_IN_PROGRESS' &&
    error.code !== 'IDEMPOTENCY_CONFLICT'
  );
}
