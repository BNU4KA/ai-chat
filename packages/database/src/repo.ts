import { cancelFileConsumers } from './workspace.ts';
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import {
  AppError,
  LIMITS,
  codePointLength,
  truncateCodePoints,
  type ToolGroup,
  type PrepSnapshot,
  type WidgetActionRef,
  uiDocumentSchema,
  validateWidget,
} from '@ai-chat/contracts';
import { credentialAad } from './crypto.ts';
import type { Tx } from './pool.ts';
import { withOwner, withWorker } from './pool.ts';

type Row = Record<string, unknown>;

export type UsageRow = {
  input_tokens: number | null;
  output_tokens: number | null;
  cost_usd: string | null;
  cost_status: 'unknown' | 'estimated' | 'confirmed';
};

const ACTIVE = `('queued','running','waiting_approval','waiting_input')`;

export function iso(value: Date | string | null | undefined): string | null {
  if (value == null) return null;
  return (value instanceof Date ? value : new Date(value)).toISOString();
}

export function mustIso(value: Date | string): string {
  return iso(value) ?? new Date(0).toISOString();
}

export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function hashEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function countOf(row: Row | undefined): number {
  return Number(row?.count ?? 0);
}

function usageOf(value: unknown): UsageRow {
  const usage = (value ?? {}) as Partial<UsageRow>;
  return {
    input_tokens: usage.input_tokens ?? null,
    output_tokens: usage.output_tokens ?? null,
    cost_usd: usage.cost_usd ?? null,
    cost_status: usage.cost_status ?? 'unknown',
  };
}

async function lockProfile(tx: Tx, ownerId: string): Promise<boolean> {
  const found = await tx.query(
    // Idempotency inserts already hold KEY SHARE via the owner foreign key.
    // Serialize profile checks without upgrading competing FK locks to UPDATE.
    'select id,deletion_requested_at,generative_ui from profiles where id = $1 for no key update',
    [ownerId],
  );
  if (!found.rowCount) throw new AppError(404, 'NOT_FOUND', 'Profile not found');
  if (found.rows[0]?.deletion_requested_at)
    throw new AppError(404, 'NOT_FOUND', 'Profile not found');
  return found.rows[0]?.generative_ui === true;
}

export async function ensureProfile(
  ownerId: string,
  input: {
    displayName: string | null;
    avatarUrl: string | null;
    timezone: string;
    email?: string | null;
  },
): Promise<Row> {
  return withOwner(ownerId, async (tx) => {
    const email = input.email?.trim() || null;
    const syncEmail = async (row: Row): Promise<Row> => {
      if (!email || row.email === email) return row;
      const updated = await tx.query(
        'update profiles set email = $2, updated_at = now() where id = $1 returning *',
        [ownerId, email],
      );
      return (updated.rows[0] as Row) ?? row;
    };
    const existing = await tx.query('select * from profiles where id = $1 for update', [ownerId]);
    if (existing.rowCount && existing.rows[0]?.deletion_requested_at) {
      throw new AppError(404, 'NOT_FOUND', 'Profile not found');
    }
    if (existing.rowCount) return syncEmail(existing.rows[0] as Row);
    const inserted = await tx.query(
      `insert into profiles (id, display_name, avatar_url, timezone, email)
       values ($1, $2, $3, $4, $5)
       on conflict(id) do nothing returning *`,
      [ownerId, input.displayName, input.avatarUrl, input.timezone, email],
    );
    const row =
      inserted.rows[0] ?? (await tx.query('select * from profiles where id=$1', [ownerId])).rows[0];
    if (!row || row.deletion_requested_at)
      throw new AppError(404, 'NOT_FOUND', 'Profile not found');
    return syncEmail(row as Row);
  });
}

export async function getProfile(ownerId: string): Promise<Row> {
  return withOwner(ownerId, async (tx) => {
    const found = await tx.query(
      'select * from profiles where id = $1 and deletion_requested_at is null',
      [ownerId],
    );
    if (!found.rowCount) throw new AppError(404, 'NOT_FOUND', 'Profile not found');
    return found.rows[0] as Row;
  });
}

export async function updateProfile(
  ownerId: string,
  version: number,
  patch: {
    displayName?: string | null;
    theme?: string;
    timezone?: string;
    locale?: string;
    generativeUi?: boolean;
  },
): Promise<Row> {
  return withOwner(ownerId, async (tx) => {
    const current = await tx.query('select * from profiles where id = $1 for update', [ownerId]);
    if (!current.rowCount || current.rows[0]?.deletion_requested_at) {
      throw new AppError(404, 'NOT_FOUND', 'Profile not found');
    }
    if (Number(current.rows[0]?.version) !== version) {
      throw new AppError(409, 'VERSION_CONFLICT', 'Profile was updated', {
        version: Number(current.rows[0]?.version),
      });
    }
    const row = current.rows[0] as Row;
    const updated = await tx.query(
      `update profiles set display_name = $2, theme = $3, timezone = $4, locale = $5, generative_ui = $6,
         version = version + 1, updated_at = now()
       where id = $1 returning *`,
      [
        ownerId,
        patch.displayName === undefined ? row.display_name : patch.displayName,
        patch.theme ?? row.theme,
        patch.timezone ?? row.timezone,
        patch.locale ?? row.locale,
        patch.generativeUi ?? row.generative_ui,
      ],
    );
    return updated.rows[0] as Row;
  });
}

export async function getOpenRouter(ownerId: string): Promise<Row | null> {
  return withOwner(ownerId, async (tx) => {
    const found = await tx.query(
      `select credential_version, last_four, validated_at,true as configured from encrypted_credentials
       where provider = 'openrouter'`,
    );
    if (found.rows[0]) return found.rows[0] as Row;
    const revision = (
      await tx.query('select revision from credential_revisions where owner_id=$1', [ownerId])
    ).rows[0];
    return revision
      ? {
          configured: false,
          credential_version: Number(revision.revision),
          last_four: null,
          validated_at: null,
        }
      : null;
  });
}

export async function saveOpenRouter(
  ownerId: string,
  expectedVersion: number,
  sealed: {
    ciphertext: Buffer;
    nonce: Buffer;
    authTag: Buffer;
    encryptionKeyVersion: string;
    lastFour: string;
  },
): Promise<Row> {
  return withOwner(ownerId, async (tx) => {
    await lockProfile(tx, ownerId);
    await tx.query(
      `insert into credential_revisions(owner_id,revision) select $1,coalesce(max(credential_version),0) from encrypted_credentials where owner_id=$1 and provider='openrouter' on conflict(owner_id) do nothing`,
      [ownerId],
    );
    const revision = (
      await tx.query('select revision from credential_revisions where owner_id=$1 for update', [
        ownerId,
      ])
    ).rows[0];
    const current = await tx.query(
      `select credential_version from encrypted_credentials where provider='openrouter' for update`,
    );
    const version = Number(revision?.revision ?? 0);
    if (version !== expectedVersion) {
      throw new AppError(409, 'VERSION_CONFLICT', 'Key was updated', { version });
    }
    const next = version + 1;
    await tx.query('update credential_revisions set revision=$2 where owner_id=$1', [
      ownerId,
      next,
    ]);
    if (current.rowCount)
      await cancelKeyRuns(tx, ownerId, Number(current.rows[0]?.credential_version));
    if (!current.rowCount) {
      const inserted = await tx.query(
        `insert into encrypted_credentials (
           owner_id, provider, credential_version, ciphertext, nonce, auth_tag,
           encryption_key_version, last_four, validated_at
         ) values ($1, 'openrouter', $2, $3, $4, $5, $6, $7, now())
         returning credential_version, last_four, validated_at`,
        [
          ownerId,
          next,
          sealed.ciphertext,
          sealed.nonce,
          sealed.authTag,
          sealed.encryptionKeyVersion,
          sealed.lastFour,
        ],
      );
      return inserted.rows[0] as Row;
    }
    const updated = await tx.query(
      `update encrypted_credentials set credential_version = $1, ciphertext = $2, nonce = $3,
         auth_tag = $4, encryption_key_version = $5, last_four = $6, validated_at = now(), updated_at = now()
       where provider = 'openrouter'
       returning credential_version, last_four, validated_at`,
      [
        next,
        sealed.ciphertext,
        sealed.nonce,
        sealed.authTag,
        sealed.encryptionKeyVersion,
        sealed.lastFour,
      ],
    );
    return updated.rows[0] as Row;
  });
}

export async function deleteOpenRouter(ownerId: string, expectedVersion: number): Promise<void> {
  await withOwner(ownerId, async (tx) => {
    await lockProfile(tx, ownerId);
    await tx.query(
      `insert into credential_revisions(owner_id,revision) select $1,coalesce(max(credential_version),0) from encrypted_credentials where owner_id=$1 and provider='openrouter' on conflict(owner_id) do nothing`,
      [ownerId],
    );
    const revision = (
      await tx.query('select revision from credential_revisions where owner_id=$1 for update', [
        ownerId,
      ])
    ).rows[0];
    const current = await tx.query(
      `select credential_version from encrypted_credentials where provider='openrouter' for update`,
    );
    const version = Number(revision?.revision ?? 0);
    if (version !== expectedVersion) {
      throw new AppError(409, 'VERSION_CONFLICT', 'Key was updated', { version });
    }
    if (!current.rowCount) return;
    await tx.query(`delete from encrypted_credentials where provider = 'openrouter'`);
    await tx.query('update credential_revisions set revision=revision+1 where owner_id=$1', [
      ownerId,
    ]);
    await cancelKeyRuns(tx, ownerId, version);
    await tx.query(
      `update runs set cancel_requested_at = coalesce(cancel_requested_at, now()), updated_at = now()
       where status in ${ACTIVE} and credential_version = $1
         and coalesce(tool_snapshot->>'keySource', 'personal') = 'personal'`,
      [version],
    );
  });
}

export async function readOpenRouterSecret(ownerId: string): Promise<{
  version: number;
  sealed: {
    ciphertext: Buffer;
    nonce: Buffer;
    authTag: Buffer;
    encryptionKeyVersion: string;
  };
} | null> {
  return withWorker(async (tx) => {
    const found = await tx.query(
      `select credential_version, ciphertext, nonce, auth_tag, encryption_key_version
       from encrypted_credentials where owner_id = $1 and provider = 'openrouter'`,
      [ownerId],
    );
    const row = found.rows[0];
    if (!row) return null;
    return {
      version: Number(row.credential_version),
      sealed: {
        ciphertext: row.ciphertext as Buffer,
        nonce: row.nonce as Buffer,
        authTag: row.auth_tag as Buffer,
        encryptionKeyVersion: String(row.encryption_key_version),
      },
    };
  });
}

export type EffectiveOpenRouterSecret = {
  source: 'personal' | 'managed';
  version: number;
  managedKeyId: string | null;
  sealed: {
    ciphertext: Buffer;
    nonce: Buffer;
    authTag: Buffer;
    encryptionKeyVersion: string;
  };
  aad: string;
};

function sealedFrom(row: Row) {
  return {
    ciphertext: row.ciphertext as Buffer,
    nonce: row.nonce as Buffer,
    authTag: row.auth_tag as Buffer,
    encryptionKeyVersion: String(row.encryption_key_version),
  };
}

function preferredSource(
  priority: string | null | undefined,
  hasPersonal: boolean,
  hasManaged: boolean,
): 'personal' | 'managed' | null {
  if (priority === 'server' && hasManaged) return 'managed';
  if (hasPersonal) return 'personal';
  if (hasManaged) return 'managed';
  return null;
}

export async function readEffectiveOpenRouterSecret(
  ownerId: string,
): Promise<EffectiveOpenRouterSecret | null> {
  return withWorker(async (tx) => {
    const personal = await tx.query(
      `select credential_version, ciphertext, nonce, auth_tag, encryption_key_version
       from encrypted_credentials where owner_id = $1 and provider = 'openrouter'`,
      [ownerId],
    );
    const managed = await tx.query(
      `select p.key_priority, k.id, k.version, k.ciphertext, k.nonce, k.auth_tag, k.encryption_key_version
       from profiles p
       left join managed_openrouter_keys k on k.id = p.managed_openrouter_key_id
       where p.id = $1 and p.deletion_requested_at is null`,
      [ownerId],
    );
    const owned = personal.rows[0] as Row | undefined;
    const row = managed.rows[0] as Row | undefined;
    const choice = preferredSource(
      row?.key_priority as string | undefined,
      Boolean(owned),
      Boolean(row?.id),
    );
    if (choice === 'personal' && owned) {
      const version = Number(owned.credential_version);
      return {
        source: 'personal',
        version,
        managedKeyId: null,
        sealed: sealedFrom(owned),
        aad: credentialAad(ownerId, 'openrouter', version),
      };
    }
    if (choice === 'managed' && row?.id) {
      const version = Number(row.version);
      const managedKeyId = String(row.id);
      return {
        source: 'managed',
        version,
        managedKeyId,
        sealed: sealedFrom(row),
        aad: credentialAad(managedKeyId, 'managed_openrouter', version),
      };
    }
    return null;
  });
}

export async function getEffectiveOpenRouterStatus(ownerId: string) {
  return withWorker(async (tx) => {
    const personal = await tx.query(
      `select credential_version, last_four, validated_at
       from encrypted_credentials where owner_id = $1 and provider = 'openrouter'`,
      [ownerId],
    );
    const revision = await tx.query(
      'select revision from credential_revisions where owner_id = $1',
      [ownerId],
    );
    const slot = Number(revision.rows[0]?.revision ?? 0);
    const owned = personal.rows[0] as Row | undefined;
    const profile = await tx.query(
      `select p.key_priority, k.id, k.validated_at
       from profiles p
       left join managed_openrouter_keys k on k.id = p.managed_openrouter_key_id
       where p.id = $1`,
      [ownerId],
    );
    const row = profile.rows[0] as Row | undefined;
    const hasPersonal = Boolean(owned);
    const choice = preferredSource(
      row?.key_priority as string | undefined,
      hasPersonal,
      Boolean(row?.id),
    );
    if (choice === 'personal' && owned) {
      return {
        configured: true,
        source: 'personal' as const,
        has_personal_key: true,
        last_four: (owned.last_four as string | null) ?? null,
        status: 'valid' as const,
        version: Number(owned.credential_version),
        validated_at: iso(owned.validated_at as Date | null),
      };
    }
    if (choice === 'managed' && row) {
      return {
        configured: true,
        source: 'managed' as const,
        has_personal_key: hasPersonal,
        last_four: null,
        status: 'valid' as const,
        version: slot,
        validated_at: iso(row.validated_at as Date | null),
      };
    }
    return {
      configured: false,
      source: null,
      has_personal_key: hasPersonal,
      last_four: null,
      status: 'missing' as const,
      version: slot,
      validated_at: null,
    };
  });
}

async function runKeyForOwner(tx: Tx, ownerId: string) {
  const profile = await tx.query(
    'select key_priority, managed_openrouter_key_id from profiles where id = $1',
    [ownerId],
  );
  const priority = profile.rows[0]?.key_priority as string | undefined;
  const managedId = (profile.rows[0]?.managed_openrouter_key_id as string | null | undefined) ?? null;
  const credential = await tx.query(
    `select credential_version from encrypted_credentials where provider = 'openrouter'`,
  );
  const personalVersion = credential.rowCount
    ? Number(credential.rows[0]?.credential_version)
    : null;
  const lookupManaged = Boolean(managedId) && (priority === 'server' || personalVersion == null);
  const managed = lookupManaged
    ? await withWorker(async (worker) => {
        const found = await worker.query(
          'select version from managed_openrouter_keys where id = $1',
          [managedId],
        );
        return found.rows[0];
      })
    : null;
  const choice = preferredSource(priority, personalVersion != null, Boolean(managed));
  if (choice === 'personal' && personalVersion != null) {
    return {
      source: 'personal' as const,
      version: personalVersion,
      managedKeyId: null as string | null,
    };
  }
  if (choice === 'managed' && managedId && managed) {
    return {
      source: 'managed' as const,
      version: Number(managed.version),
      managedKeyId: String(managedId),
    };
  }
  throw new AppError(422, 'KEY_MISSING', 'Add an OpenRouter key before starting a run');
}

function conversationFrom(row: Row) {
  return {
    id: String(row.id),
    title: String(row.title),
    project_id: (row.project_id as string | null) ?? null,
    context_note: row.context_visible === false ? '' : String(row.context_note ?? ''),
    context_through_seq: row.context_visible === false ? '0' : String(row.context_through_seq ?? 0),
    research_mode: Boolean(row.research_mode),
    short_replies: row.short_replies !== false,
    budget_usd: row.budget_usd == null ? null : String(row.budget_usd),
    model_id: (row.model_id as string | null) ?? null,
    enabled_tools: (row.enabled_tools as ToolGroup[]) ?? [],
    reasoning_effort: (row.reasoning_effort as 'low' | 'medium' | 'high' | null) ?? null,
    pinned_at: row.pinned_at ? mustIso(row.pinned_at as Date) : null,
    activity: row.is_running ? 'running' : row.has_unread ? 'unread' : 'idle',
    version: Number(row.version),
    created_at: mustIso(row.created_at as Date),
    updated_at: mustIso(row.updated_at as Date),
  } as const;
}

const conversationActivitySql = `c.*,
  (c.context_through_seq = 0 or exists (
    select 1 from messages m where m.conversation_id = c.id and m.seq = c.context_through_seq
      and m.id in (select active_message_ids(c.id))
  )) as context_visible,
  exists(select 1 from runs r where r.conversation_id = c.id
    and r.status in ('queued', 'running', 'waiting_approval', 'waiting_input')) as is_running,
  exists(select 1 from runs r where r.conversation_id = c.id
    and r.status in ('completed', 'failed', 'cancelled')
    and r.finished_at > coalesce(c.last_seen_at, c.created_at)) as has_unread`;

async function loadConversation(tx: Tx, id: string) {
  const found = await tx.query(
    `select ${conversationActivitySql} from conversations c where c.id = $1`,
    [id],
  );
  if (!found.rowCount) throw new AppError(404, 'NOT_FOUND', 'Conversation not found');
  return conversationFrom(found.rows[0] as Row);
}

export async function createConversation(
  ownerId: string,
  input: {
    modelId: string | null;
    enabledTools: ToolGroup[];
    shortReplies?: boolean;
    reasoningEffort?: 'low' | 'medium' | 'high' | null;
  },
): Promise<ReturnType<typeof conversationFrom>> {
  return withOwner(ownerId, async (tx) => {
    const inserted = await tx.query(
      `insert into conversations (owner_id, title, title_source, model_id, enabled_tools, short_replies, reasoning_effort)
       values ($1, 'New chat', 'auto', $2, $3, $4, $5) returning *`,
      [ownerId, input.modelId, input.enabledTools, input.shortReplies ?? true, input.reasoningEffort ?? null],
    );
    return conversationFrom(inserted.rows[0] as Row);
  });
}

export async function listConversations(
  ownerId: string,
  query: string | null,
  limit: number,
  cursor: string | null,
): Promise<{ items: ReturnType<typeof conversationFrom>[]; next: string | null }> {
  return withOwner(ownerId, async (tx) => {
    const params: unknown[] = [limit + 1];
    let where = `exists (select 1 from messages m where m.conversation_id = c.id and m.role = 'user')`;
    if (query) {
      params.push(`%${query.replace(/[\\%_]/g, (char) => `\\${char}`)}%`);
      where += ` and title ilike $${params.length} escape '\\'`;
    }
    if (cursor) {
      const decoded = Buffer.from(cursor, 'base64url').toString('utf8');
      const splitAt = decoded.lastIndexOf('|');
      const updatedAt = decoded.slice(0, splitAt);
      const id = decoded.slice(splitAt + 1);
      params.push(updatedAt, id);
      where += ` and (updated_at, id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`;
    }
    const found = await tx.query(
      `select ${conversationActivitySql} from conversations c where ${where}
       order by c.updated_at desc, c.id desc limit $1`,
      params,
    );
    const rows = found.rows.slice(0, limit);
    const last = rows.at(-1);
    const next =
      found.rows.length > limit && last
        ? Buffer.from(`${mustIso(last.updated_at as Date)}|${String(last.id)}`).toString(
            'base64url',
          )
        : null;
    return { items: rows.map((row) => conversationFrom(row as Row)), next };
  });
}

export async function listPinnedConversations(ownerId: string) {
  return withOwner(ownerId, async (tx) => {
    const found = await tx.query(
      `select ${conversationActivitySql} from conversations c
       where c.pinned_at is not null
       order by c.pinned_at desc, c.id desc limit 100`,
      [],
    );
    return found.rows.map((row) => conversationFrom(row as Row));
  });
}

export async function firstExchangeForTitle(
  ownerId: string,
  runId: string,
): Promise<{ firstUser: string; firstAssistant: string; userMessageId: string } | null> {
  return withOwner(ownerId, async (tx) => {
    // A follow-up can already be queued. Only the first successful answer
    // to the original message may request a title, including after a failure.
    const found = await tx.query(
      `select u.id as user_message_id, u.content as first_user, a.content as first_assistant
       from runs r join conversations c on c.id = r.conversation_id
       join messages u on u.id = r.user_message_id
       join messages a on a.id = r.assistant_message_id
       where r.id = $1 and r.status = 'completed' and c.title_source = 'auto'
         and u.seq = 1 and a.status = 'complete'
         and not exists (select 1 from runs prev where prev.user_message_id = u.id
                         and prev.attempt < r.attempt and prev.status = 'completed')
         and u.id in (select active_message_ids(c.id))`,
      [runId],
    );
    const row = found.rows[0];
    if (!row?.first_user?.trim() || !row.first_assistant?.trim()) return null;
    return { firstUser: row.first_user, firstAssistant: row.first_assistant, userMessageId: row.user_message_id };
  });
}

export async function applyGeneratedTitle(ownerId: string, conversationId: string, userMessageId: string, title: string) {
  await withOwner(ownerId, (tx) =>
    tx.query(
      `update conversations set title = $2 where id = $1 and title_source = 'auto'
         and $3::uuid in (select active_message_ids($1))`,
      [conversationId, title, userMessageId],
    ),
  );
}

export async function getConversation(ownerId: string, id: string) {
  return withOwner(ownerId, (tx) => loadConversation(tx, id));
}

export async function readEstimateThread(ownerId: string, id: string) {
  return withOwner(ownerId, async (tx) => {
    const chat = await loadConversation(tx, id);
    const { rows } = await tx.query(
      'select role,content from messages where conversation_id=$1 and seq>$2 and id in (select active_message_ids($1)) order by seq',
      [id, chat.context_through_seq],
    );
    return { chat, history: rows };
  }, true);
}

export async function setConversationPinned(ownerId: string, id: string, pinned: boolean) {
  return withOwner(ownerId, async (tx) => {
    const updated = await tx.query(
      `update conversations set
         pinned_at = case when $2::bool then coalesce(pinned_at, now()) else null end
       where id = $1 returning id`,
      [id, pinned],
    );
    if (!updated.rowCount) throw new AppError(404, 'NOT_FOUND', 'Conversation not found');
    return loadConversation(tx, id);
  });
}

export async function markConversationSeen(ownerId: string, id: string, runId?: string) {
  return withOwner(ownerId, async (tx) => {
    const updated = await tx.query(
      `update conversations c set last_seen_at = case
         when $2::uuid is null then now()
         else greatest(c.last_seen_at, (select r.finished_at from runs r
           where r.id = $2 and r.conversation_id = c.id and r.finished_at is not null
             and r.assistant_message_id in (select active_message_ids(c.id))))
       end where c.id = $1 returning c.id`,
      [id, runId ?? null],
    );
    if (!updated.rowCount) throw new AppError(404, 'NOT_FOUND', 'Conversation not found');
    return loadConversation(tx, id);
  });
}

export async function updateConversation(
  ownerId: string,
  id: string,
  version: number,
  patch: {
    title?: string;
    modelId?: string | null;
    enabledTools?: ToolGroup[];
    projectId?: string | null;
    researchMode?: boolean;
    shortReplies?: boolean;
    budgetUsd?: string | null;
    reasoningEffort?: 'low' | 'medium' | 'high' | null;
  },
) {
  return withOwner(ownerId, async (tx) => {
    const current = await tx.query('select * from conversations where id = $1 for update', [id]);
    if (!current.rowCount) throw new AppError(404, 'NOT_FOUND', 'Conversation not found');
    const row = current.rows[0] as Row;
    if (Number(row.version) !== version) {
      throw new AppError(409, 'VERSION_CONFLICT', 'Conversation was updated', {
        version: Number(row.version),
      });
    }
    if (patch.projectId) {
      const project = await tx.query('select id from projects where id=$1', [patch.projectId]);
      if (!project.rowCount) throw new AppError(404, 'NOT_FOUND', 'Project not found');
    }
    if (
      patch.projectId !== undefined &&
      (
        await tx.query(
          "select id from runs where conversation_id=$1 and status in ('queued','running','waiting_approval','waiting_input')",
          [id],
        )
      ).rowCount
    )
      throw new AppError(409, 'ACTIVE_RUN_EXISTS', 'Wait for the current task');
    await tx.query(
      `update conversations set
         title = $2,
         title_source = case when $3::bool then 'manual' else title_source end,
         model_id = $4,
         enabled_tools = $5, project_id=$6, research_mode=$7,budget_usd=$8,
         reasoning_effort = $9, short_replies = $10,
         version = version + 1,
         updated_at = now()
       where id = $1 returning *`,
      [
        id,
        patch.title ?? row.title,
        patch.title !== undefined,
        patch.modelId === undefined ? row.model_id : patch.modelId,
        patch.enabledTools ?? row.enabled_tools,
        patch.projectId === undefined ? row.project_id : patch.projectId,
        patch.researchMode ?? row.research_mode,
        patch.budgetUsd === undefined ? row.budget_usd : patch.budgetUsd,
        patch.reasoningEffort === undefined ? row.reasoning_effort : patch.reasoningEffort,
        patch.shortReplies ?? row.short_replies,
      ],
    );
    return loadConversation(tx, id);
  });
}

export async function deleteConversation(ownerId: string, id: string, version: number): Promise<void> {
  await withWorker(async (tx) => {
    await lockProfile(tx, ownerId);
    // Privileged soft-delete is necessary because RLS intentionally hides the resulting row.
    const current = await tx.query(
      'select id, version from conversations where id = $1 and owner_id = $2 and deleted_at is null for update',
      [id, ownerId],
    );
    if (!current.rowCount) throw new AppError(404, 'NOT_FOUND', 'Conversation not found');
    const currentVersion = Number(current.rows[0]!.version);
    if (currentVersion !== version)
      throw new AppError(409, 'VERSION_CONFLICT', 'Conversation was updated', {
        version: currentVersion,
      });
    await tx.query(
      `update approvals set status = 'cancelled'
       where status = 'pending' and run_id in (
         select id from runs where conversation_id = $1 and status in ${ACTIVE}
       )`,
      [id],
    );
    await tx.query(
      `update runs set status = 'cancelled', finished_at = now(),
         cancel_requested_at = coalesce(cancel_requested_at, now()), updated_at = now()
       where conversation_id = $1 and status in ${ACTIVE}`,
      [id],
    );
    await tx.query(
      `update messages set status = 'cancelled'
       where conversation_id = $1 and status = 'pending'`,
      [id],
    );
    const sharedFiles = await tx.query(
      'select id from files where conversation_id=$1 and owner_id=$2',
      [id, ownerId],
    );
    await tx.query(
      `delete from idempotency_records where owner_id=$2 and
       (response_body #>> '{run,conversation_id}'=$1::text or response_body #>> '{message,conversation_id}'=$1::text)`,
      [id, ownerId],
    );
    for (const file of sharedFiles.rows) await cancelFileConsumers(tx, ownerId, String(file.id));
    await tx.query(
      'update run_sources set excerpt=null where owner_id=$2 and file_id in (select id from files where conversation_id=$1 and owner_id=$2)',
      [id, ownerId],
    );
    const updated = await tx.query(
      `update conversations set deleted_at = now(), updated_at = now(), version = version + 1 where id = $1 and owner_id = $2`,
      [id, ownerId],
    );
    if (!updated.rowCount) throw new AppError(404, 'NOT_FOUND', 'Conversation not found');
    await tx.query(
      `insert into outbox (owner_id, topic, payload) values ($1, 'conversation.purge', $2::jsonb)`,
      [ownerId, JSON.stringify({ conversationId: id })],
    );
  });
}

async function claimIdempotency(
  tx: Tx,
  ownerId: string,
  route: string,
  key: string,
  requestHash: string,
): Promise<{ status: number; body: unknown } | null> {
  await tx.query(
    `delete from idempotency_records where owner_id = $1 and route = $2 and key = $3 and expires_at <= now()`,
    [ownerId, route, key],
  );
  const inserted = await tx.query(
    `insert into idempotency_records (owner_id, route, key, request_hash, expires_at)
     values ($1, $2, $3, $4, now() + interval '24 hours')
     on conflict (owner_id, route, key) do nothing returning id`,
    [ownerId, route, key, requestHash],
  );
  if (inserted.rowCount) return null;
  const existing = await tx.query(
    `select request_hash, response_status, response_body from idempotency_records
     where owner_id = $1 and route = $2 and key = $3 for update`,
    [ownerId, route, key],
  );
  const row = existing.rows[0];
  if (!row || row.response_status == null) {
    throw new AppError(409, 'REQUEST_IN_PROGRESS', 'Request is still in progress');
  }
  if (row.request_hash !== requestHash) {
    throw new AppError(
      409,
      'IDEMPOTENCY_CONFLICT',
      'Idempotency key was reused with a different body',
    );
  }
  return { status: Number(row.response_status), body: row.response_body };
}

async function finishIdempotency(
  tx: Tx,
  ownerId: string,
  route: string,
  key: string,
  status: number,
  body: unknown,
): Promise<void> {
  await tx.query(
    `update idempotency_records set response_status = $4, response_body = $5
     where owner_id = $1 and route = $2 and key = $3`,
    [ownerId, route, key, status, body],
  );
}

async function takeRate(
  tx: Tx,
  ownerId: string,
  bucket: string,
  window: 'minute' | 'hour',
  limit: number,
) {
  const found = await tx.query(
    `insert into rate_limits (owner_id, bucket, window_start, count)
     values ($1, $2, date_trunc('${window}', now()), 1)
     on conflict (owner_id, bucket, window_start)
     do update set count = rate_limits.count + 1
     returning count`,
    [ownerId, bucket],
  );
  if (countOf(found.rows[0] as Row) > limit) {
    throw new AppError(429, 'RATE_LIMITED', 'Too many requests');
  }
}

export type CreatedRun = {
  replayed: boolean;
  status: number;
  body: { message: ReturnType<typeof messageFrom>; run: ReturnType<typeof runFrom> };
};

type BranchInfo = { index: number; count: number; message_ids: string[] };

// Variants of a user turn: the original message and every edit of it, oldest first.
async function branchVariants(tx: Tx, rows: Row[]): Promise<Map<string, BranchInfo>> {
  const result = new Map<string, BranchInfo>();
  const turns = [...new Set(rows.filter((row) => row.turn_key).map((row) => String(row.turn_key)))];
  if (!turns.length) return result;
  const found = await tx.query(
    'select id, turn_key from messages where turn_key = any($1::uuid[]) order by created_at, id',
    [turns],
  );
  const groups = new Map<string, string[]>();
  for (const variant of found.rows) {
    const list = groups.get(String(variant.turn_key)) ?? [];
    list.push(String(variant.id));
    groups.set(String(variant.turn_key), list);
  }
  for (const row of rows) {
    if (!row.turn_key) continue;
    const ids = groups.get(String(row.turn_key)) ?? [];
    if (ids.length < 2) continue;
    result.set(String(row.id), {
      index: ids.indexOf(String(row.id)) + 1,
      count: ids.length,
      message_ids: ids,
    });
  }
  return result;
}

function messageFrom(row: Row, fileIds: string[], branch?: BranchInfo) {
  return {
    id: String(row.id),
    conversation_id: String(row.conversation_id),
    run_id: (row.run_id as string | null) ?? null,
    user_message_id: (row.user_message_id as string | null) ?? undefined,
    seq: String(row.seq),
    role: String(row.role) as 'user' | 'assistant',
    content: String(row.content),
    ui: row.ui == null ? undefined : uiDocumentSchema.safeParse(row.ui).data,
    status: String(row.status) as 'pending' | 'complete' | 'partial' | 'failed' | 'cancelled',
    file_ids: fileIds,
    branch,
    suggestions: Array.isArray(row.suggestions) ? (row.suggestions as string[]) : undefined,
    created_at: mustIso(row.created_at as Date),
  };
}

function runFrom(row: Row, lastEventSeq: string) {
  return {
    id: String(row.id),
    conversation_id: String(row.conversation_id),
    user_message_id: String(row.user_message_id),
    assistant_message_id: String(row.assistant_message_id),
    status: String(row.status) as
      'queued' | 'running' | 'waiting_approval' | 'waiting_input' | 'completed' | 'cancelled' | 'failed',
    model_id: String(row.model_id),
    attempt: Number(row.attempt),
    version: Number(row.version),
    last_event_seq: lastEventSeq,
    error_code: (row.error_code as string | null) ?? null,
    usage: usageOf(row.usage),
    cancel_requested_at: iso(row.cancel_requested_at as Date | null),
    created_at: mustIso(row.created_at as Date),
    finished_at: iso(row.finished_at as Date | null),
  };
}

export async function createMessageRun(
  ownerId: string,
  conversationId: string,
  idempotencyKey: string,
  input: {
    clientMessageId: string;
    text: string;
    fileIds: string[];
    contextLength?: number | null;
    maxOutputTokens?: number | null;
    supportsTools?: boolean;
    supportsResponseSchema?: boolean;
    googleSubject?: string;
    googleIntegrationId?: string;
    inputPrice?: string | null;
    outputPrice?: string | null;
    expectedVersion?: number;
    validatedChat?: ValidatedChat;
    scheduleOccurrenceId?: string;
    reasoningEfforts?: string[];
    widgetAction?: WidgetActionRef;
    prep?: PrepSnapshot | null;
  },
): Promise<CreatedRun> {
  if (input.widgetAction && (input.text !== '' || input.fileIds.length > 0)) {
    throw new AppError(422, 'VALIDATION_ERROR', 'A widget tool request cannot contain message text or attachments');
  }
  if (!input.widgetAction && !input.text.trim() && input.fileIds.length === 0) {
    throw new AppError(422, 'VALIDATION_ERROR', 'A message needs text or a ready file');
  }
  if (codePointLength(input.text) > LIMITS.messageCodePoints) {
    throw new AppError(422, 'VALIDATION_ERROR', 'Message is too long');
  }
  return withOwner(ownerId, async (tx) => {
    const requestHash = messageRequestHash(conversationId, input);
    const replay = await claimIdempotency(
      tx,
      ownerId,
      'POST /messages',
      idempotencyKey,
      requestHash,
    );
    if (replay) {
      return { replayed: true, status: replay.status, body: replay.body as CreatedRun['body'] };
    }
    const generativeUi = await lockProfile(tx, ownerId);
    if (input.scheduleOccurrenceId) {
      const occurrence = (
        await tx.query(
          `select o.id,s.paused from schedules s join schedule_occurrences o on o.schedule_id=s.id and o.owner_id=s.owner_id where o.id=$1 and o.owner_id=$2 and o.conversation_id=$3 and o.status='pending' for update of s,o`,
          [input.scheduleOccurrenceId, ownerId, conversationId],
        )
      ).rows[0];
      if (!occurrence || occurrence.paused)
        throw new AppError(409, 'SCHEDULE_INACTIVE', 'Schedule was paused or removed');
    }
    await takeRate(tx, ownerId, 'runs', 'minute', LIMITS.runsPerMinute);
    const activeUser = await tx.query(
      `select count(*)::int as count from runs where status in ${ACTIVE}`,
    );
    if (countOf(activeUser.rows[0] as Row) >= LIMITS.activeRunsPerUser) {
      throw new AppError(409, 'USER_RUN_LIMIT', 'Three runs are already active');
    }
    const conversation = await tx.query('select * from conversations where id = $1 for update', [
      conversationId,
    ]);
    if (!conversation.rowCount) throw new AppError(404, 'NOT_FOUND', 'Conversation not found');
    const chat = conversation.rows[0] as Row;
    if (!chat.model_id) throw new AppError(422, 'VALIDATION_ERROR', 'Choose a model first');
    if (input.expectedVersion !== undefined && input.expectedVersion !== Number(chat.version))
      throw new AppError(409, 'VERSION_CONFLICT', 'Conversation changed. Review the settings and try again.');
    verifyChat(chat, input.validatedChat);
    let widgetDraft: {
      args: unknown;
      googleSubject: string;
      googleIntegrationId: string;
    } | undefined;
    if (input.widgetAction) {
      const { message_id, block_id, action_id } = input.widgetAction;
      const origin = (
        await tx.query(
          `select ui from messages where id=$1 and owner_id=$2 and conversation_id=$3
             and role='assistant' and status='complete' and id in (select active_message_ids($3))`,
          [message_id, ownerId, conversationId],
        )
      ).rows[0];
      const block = uiDocumentSchema.safeParse(origin?.ui).data?.blocks.find(({ id }) => id === block_id);
      const action = block?.type === 'interactive' && validateWidget(block.props)
        ? block.props.nodes.find(({ id }) => id === action_id)
        : undefined;
      if (action?.type !== 'create_mail_draft')
        throw new AppError(404, 'NOT_FOUND', 'Widget action not found');
      if (!(chat.enabled_tools as string[]).includes('gmail'))
        throw new AppError(422, 'VALIDATION_ERROR', 'Enable Gmail in this conversation first');
      const grant = (
        await tx.query(
          `select id,google_subject from integrations where owner_id=$1 and provider='google'
             and status='connected' and capabilities->'gmail' = 'true'::jsonb`,
          [ownerId],
        )
      ).rows[0];
      if (!grant?.google_subject)
        throw new AppError(422, 'INTEGRATION_REAUTH_REQUIRED', 'Connect Gmail in Settings');
      widgetDraft = {
        args: action.args,
        googleSubject: String(grant.google_subject),
        googleIntegrationId: String(grant.id),
      };
    }
    const busy = await tx.query(
      `select id from runs where conversation_id = $1 and status in ${ACTIVE}`,
      [conversationId],
    );
    if (busy.rowCount) {
      throw new AppError(409, 'ACTIVE_RUN_EXISTS', 'This conversation already has an active run');
    }
    const runKey = await runKeyForOwner(tx, ownerId);
    let firstName: string | null = null;
    if (input.fileIds.length) {
      const files = await tx.query(
        `select id, status, original_name from files
         where conversation_id = $1 and id = any($2::uuid[])`,
        [conversationId, input.fileIds],
      );
      if (files.rows.length !== input.fileIds.length) {
        throw new AppError(404, 'NOT_FOUND', 'File not found');
      }
      if (files.rows.some((file) => file.status !== 'ready')) {
        throw new AppError(422, 'FILE_NOT_READY', 'Wait until every attachment is ready');
      }
      firstName = String(files.rows[0]?.original_name ?? '');
    }
    const seq = await tx.query(
      `select coalesce(max(seq), 0) + 1 as seq from messages where conversation_id = $1`,
      [conversationId],
    );
    const nextSeq = String(seq.rows[0]?.seq ?? '1');
    const userId = randomUUID();
    const assistantId = randomUUID();
    const runId = randomUUID();
    const duplicate = await tx.query(`select id from messages where client_message_id = $1`, [
      input.clientMessageId,
    ]);
    if (duplicate.rowCount) {
      throw new AppError(409, 'IDEMPOTENCY_CONFLICT', 'client_message_id was already used');
    }
    await tx.query(
      `insert into messages (id, owner_id, conversation_id, seq, role, content, status, client_message_id)
       values ($1, $2, $3, $4, 'user', $5, 'complete', $6)`,
      [userId, ownerId, conversationId, nextSeq, widgetDraft ? 'Requested review of a Gmail draft.' : input.text, input.clientMessageId],
    );
    await tx.query(
      `insert into messages (id, owner_id, conversation_id, seq, role, content, status)
       values ($1, $2, $3, $4, 'assistant', '', 'pending')`,
      [assistantId, ownerId, conversationId, String(BigInt(nextSeq) + 1n)],
    );
    const runInsert = await tx.query(
      `insert into runs (
         id, owner_id, conversation_id, user_message_id, assistant_message_id, attempt, status,
         model_id, tool_snapshot, credential_version, checkpoint
       ) values ($1, $2, $3, $4, $5, 1, 'queued', $6, $7::jsonb, $8, $9::jsonb) returning *`,
      [
        runId,
        ownerId,
        conversationId,
        userId,
        assistantId,
        chat.model_id,
        JSON.stringify({
          groups: widgetDraft ? ['gmail'] : chat.enabled_tools,
          model_id: chat.model_id,
          contextLength: input.contextLength ?? null,
          maxOutputTokens: input.maxOutputTokens,
          supportsTools: input.supportsTools,
          supportsResponseSchema: input.supportsResponseSchema,
          googleSubject: widgetDraft?.googleSubject ?? input.googleSubject,
          googleIntegrationId: widgetDraft?.googleIntegrationId ?? input.googleIntegrationId,
          inputPrice: input.inputPrice,
          outputPrice: input.outputPrice,
          budgetUsd: chat.budget_usd,
          reasoningEffort: selectedEffort(chat, input.reasoningEfforts),
          researchMode: chat.research_mode,
          shortReplies: chat.short_replies,
          generativeUi,
          keySource: runKey.source,
          managedKeyId: runKey.managedKeyId,
          widgetTool: widgetDraft ? 'create_mail_draft' : undefined,
          widgetAction: input.widgetAction,
        }),
        runKey.version,
        JSON.stringify({
          ...(input.prep ? { prep: input.prep } : {}),
          ...(widgetDraft
            ? { pendingCalls: [{ id: 'widget-draft', name: 'create_mail_draft', arguments: JSON.stringify(widgetDraft.args) }] }
            : {}),
        }),
      ],
    );
    await tx.query(`update messages set run_id = $2 where id = any($1::uuid[])`, [
      [userId, assistantId],
      runId,
    ]);
    for (const fileId of input.fileIds) {
      await tx.query(
        `insert into message_files (message_id, file_id, owner_id) values ($1, $2, $3)`,
        [userId, fileId, ownerId],
      );
    }
    if (nextSeq === '1' && chat.title_source === 'auto') {
      const title = truncateCodePoints(
        input.text.trim() ? input.text.trim() : (firstName ?? 'New chat'),
        LIMITS.titleCodePoints,
      );
      await tx.query(`update conversations set title = $2, updated_at = now() where id = $1`, [
        conversationId,
        title || 'New chat',
      ]);
    } else {
      await tx.query(`update conversations set updated_at = now() where id = $1`, [conversationId]);
    }
    await tx.query(
      `insert into outbox (owner_id, topic, payload) values ($1, 'run.execute', $2::jsonb)`,
      [ownerId, JSON.stringify({ runId })],
    );
    const userRow = await tx.query('select * from messages where id = $1', [userId]);
    const body = {
      message: messageFrom(userRow.rows[0] as Row, input.fileIds),
      run: runFrom(runInsert.rows[0] as Row, '0'),
    };
    if (input.scheduleOccurrenceId)
      await tx.query(
        "update schedule_occurrences set status='queued',run_id=$2 where id=$1 and owner_id=$3",
        [input.scheduleOccurrenceId, runId, ownerId],
      );
    await finishIdempotency(tx, ownerId, 'POST /messages', idempotencyKey, 202, body);
    return { replayed: false, status: 202, body };
  });
}

export async function listMessages(
  ownerId: string,
  conversationId: string,
  limit: number,
  cursor: string | null,
) {
  return withOwner(ownerId, async (tx) => {
    const chat = await tx.query('select id from conversations where id = $1', [conversationId]);
    if (!chat.rowCount) throw new AppError(404, 'NOT_FOUND', 'Conversation not found');
    const params: unknown[] = [conversationId, limit + 1];
    let cursorSql = '';
    if (cursor) {
      params.push(Buffer.from(cursor, 'base64url').toString('utf8'));
      cursorSql = ` and seq > $${params.length}::bigint`;
    }
    const found = await tx.query(
      `select m.*, (select r.user_message_id from runs r where r.id=m.run_id and r.assistant_message_id=m.id) as user_message_id
         from messages m where conversation_id = $1 and id in (select active_message_ids($1))${cursorSql} order by seq asc limit $2`,
      params,
    );
    const rows = found.rows.slice(0, limit);
    const ids = rows.map((row) => String(row.id));
    const links = ids.length
      ? await tx.query(
          `select message_id, file_id from message_files where message_id = any($1::uuid[])`,
          [ids],
        )
      : { rows: [] };
    const byMessage = new Map<string, string[]>();
    for (const link of links.rows) {
      const list = byMessage.get(String(link.message_id)) ?? [];
      list.push(String(link.file_id));
      byMessage.set(String(link.message_id), list);
    }
    const last = rows.at(-1);
    const variants = await branchVariants(tx, rows as Row[]);
    return {
      items: rows.map((row) =>
        messageFrom(
          row as Row,
          byMessage.get(String(row.id)) ?? [],
          variants.get(String(row.id)),
        ),
      ),
      next:
        found.rows.length > limit && last
          ? Buffer.from(String(last.seq)).toString('base64url')
          : null,
    };
  });
}

export async function listRuns(ownerId: string, conversationId: string, limit: number) {
  return withOwner(ownerId, async (tx) => {
    const chat = await tx.query('select id from conversations where id = $1', [conversationId]);
    if (!chat.rowCount) throw new AppError(404, 'NOT_FOUND', 'Conversation not found');
    const found = await tx.query(
      `select r.id, r.conversation_id, r.user_message_id, r.assistant_message_id, r.status, r.model_id,
              r.attempt, r.version, r.error_code, r.usage, r.cancel_requested_at, r.created_at, r.finished_at,
              coalesce((select max(e.seq) from run_events e where e.run_id = r.id), 0) as last_event_seq
         from runs r join messages m on m.id = r.assistant_message_id
        where r.conversation_id = $1 and m.id in (select active_message_ids($1))
        order by m.seq desc limit $2`,
      [conversationId, limit],
    );
    return found.rows.map((row) => runFrom(row, String(row.last_event_seq)));
  });
}

export async function getSnapshot(ownerId: string, runId: string) {
  return withOwner(ownerId, (tx) => loadSnapshot(tx, runId), true);
}

async function loadSnapshot(tx: Tx, runId: string) {
  const run = await tx.query(
    'select r.* from runs r join conversations c on c.id = r.conversation_id where r.id = $1',
    [runId],
  );
  if (!run.rowCount) throw new AppError(404, 'NOT_FOUND', 'Run not found');
  const row = run.rows[0] as Row;
  const message = await tx.query('select * from messages where id = $1', [
    row.assistant_message_id,
  ]);
  const seq = await tx.query(
    `select coalesce(max(seq), 0) as seq from run_events where run_id = $1`,
    [runId],
  );
  const tools = await tx.query('select * from tool_calls where run_id = $1 order by ordinal', [
    runId,
  ]);
  const questions = await tx.query(
    `select * from agent_questions where run_id = $1 and status = 'pending' order by created_at`,
    [runId],
  );
  const approvals = await tx.query(
    'select a.*,t.name as tool_name,t.arguments as editable_arguments,t.preview as structured_preview from approvals a join tool_calls t on t.id=a.tool_call_id where a.run_id = $1',
    [runId],
  );
  const sources = await tx.query(
    'select * from run_sources where run_id = $1 order by citation_id',
    [runId],
  );
  const links = await tx.query('select file_id from message_files where message_id = $1', [
    row.assistant_message_id,
  ]);
  return {
    run: runFrom(row, String(seq.rows[0]?.seq ?? '0')),
    assistant_message: messageFrom(
      { ...message.rows[0], user_message_id: row.user_message_id },
      links.rows.map((item) => String(item.file_id)),
    ),
    tool_calls: tools.rows.map((t) => ({
      id: String(t.id),
      name: String(t.name),
      status: String(t.status),
      arguments: t.arguments,
      safe_result: t.safe_result,
      provider_reference: t.provider_reference,
      error_code: t.error_code,
    })),
    questions: questions.rows.map((q) => ({
      id: String(q.id),
      run_id: String(q.run_id),
      tool_call_id: String(q.tool_call_id),
      questions: q.questions,
      status: String(q.status),
      expires_at: iso(q.expires_at as Date),
    })),
    approvals: approvals.rows.map((a) => ({
      id: String(a.id),
      run_id: String(a.run_id),
      tool_call_id: String(a.tool_call_id),
      tool_name: String(a.tool_name),
      arguments: a.editable_arguments,
      args_hash: String(a.args_hash),
      structured_preview: a.structured_preview,
      status: String(a.status),
      expires_at: iso(a.expires_at as Date),
      decided_at: iso(a.decided_at as Date),
    })),
    sources: sources.rows.map((source) => ({
      citation_id: source.citation_id,
      kind: source.kind,
      title: source.title,
      url: source.url,
      file_id: source.file_id,
      document_id: source.document_id,
      page: source.page,
      section: source.section,
      excerpt: source.excerpt,
      retrieved_at: iso(source.retrieved_at as Date),
    })),
  };
}

export async function cancelRun(ownerId: string, runId: string) {
  return withOwner(ownerId, async (tx) => {
    const current = await tx.query('select * from runs where id = $1 for update', [runId]);
    if (!current.rowCount) throw new AppError(404, 'NOT_FOUND', 'Run not found');
    const row = current.rows[0] as Row;
    if (!['queued', 'running', 'waiting_approval', 'waiting_input'].includes(String(row.status))) {
      const seq = await tx.query(
        `select coalesce(max(seq), 0) as seq from run_events where run_id = $1`,
        [runId],
      );
      return runFrom(row, String(seq.rows[0]?.seq ?? '0'));
    }
    if (row.status === 'queued') {
      await tx.query(
        `update runs set status = 'cancelled', cancel_requested_at = now(), finished_at = now(),
           error_code = null, updated_at = now(), version = version + 1 where id = $1`,
        [runId],
      );
      await tx.query(`update messages set status = 'cancelled' where id = $1`, [
        row.assistant_message_id,
      ]);
      await appendEvent(tx, ownerId, runId, 'run.cancelled', {
        assistant_message_id: row.assistant_message_id,
        final_content: '',
        usage: usageOf(row.usage),
      });
    } else {
      await tx.query(
        `update runs set cancel_requested_at = coalesce(cancel_requested_at, now()), updated_at = now() where id = $1`,
        [runId],
      );
      if (row.status === 'waiting_approval' || row.status === 'waiting_input') {
        await tx.query(
          `update approvals set status = 'cancelled' where run_id = $1 and status = 'pending'`,
          [runId],
        );
        await tx.query(
          `update agent_questions set status = 'cancelled', decided_at = now() where run_id = $1 and status = 'pending'`,
          [runId],
        );
        await tx.query(
          `update runs set status = 'cancelled', finished_at = now(), updated_at = now(), version = version + 1 where id = $1`,
          [runId],
        );
        await tx.query(
          `update messages set status = 'cancelled', content = (
             select content from messages where id = $1
           ) where id = $1`,
          [row.assistant_message_id],
        );
        const message = await tx.query('select content from messages where id = $1', [
          row.assistant_message_id,
        ]);
        await appendEvent(tx, ownerId, runId, 'run.cancelled', {
          assistant_message_id: row.assistant_message_id,
          final_content: String(message.rows[0]?.content ?? ''),
          usage: usageOf(row.usage),
        });
      }
    }
    const fresh = await tx.query('select * from runs where id = $1', [runId]);
    const seq = await tx.query(
      `select coalesce(max(seq), 0) as seq from run_events where run_id = $1`,
      [runId],
    );
    return runFrom(fresh.rows[0] as Row, String(seq.rows[0]?.seq ?? '0'));
  });
}

export async function eventsAfter(ownerId: string, runId: string, afterSeq: bigint) {
  return withOwner(ownerId, async (tx) => {
    const run = await tx.query(
      'select r.id from runs r join conversations c on c.id = r.conversation_id where r.id = $1',
      [runId],
    );
    if (!run.rowCount) throw new AppError(404, 'NOT_FOUND', 'Run not found');
    const bounds = await tx.query(
      `select min(seq) as min, max(seq) as max from run_events where run_id = $1`,
      [runId],
    );
    const min = bounds.rows[0]?.min == null ? null : BigInt(String(bounds.rows[0].min));
    const max = bounds.rows[0]?.max == null ? 0n : BigInt(String(bounds.rows[0].max));
    if (afterSeq > max)
      throw new AppError(422, 'VALIDATION_ERROR', 'Event cursor is ahead of the log');
    if (min != null && min > 1n && afterSeq + 1n < min) {
      throw new AppError(410, 'EVENT_CURSOR_EXPIRED', 'Reload the conversation snapshot');
    }
    const found = await tx.query(
      `select * from run_events where run_id = $1 and seq > $2 order by seq asc`,
      [runId, afterSeq.toString()],
    );
    return found.rows;
  });
}

export async function appendEvent(
  tx: Tx,
  ownerId: string,
  runId: string,
  type: string,
  payload: unknown,
): Promise<string> {
  const inserted = await tx.query(
    `insert into run_events (owner_id, run_id, seq, type, payload)
     values (
       $1, $2,
       (select coalesce(max(seq), 0) + 1 from run_events where run_id = $2),
       $3, $4::jsonb
     ) returning seq`,
    [ownerId, runId, type, JSON.stringify(payload)],
  );
  return String(inserted.rows[0]?.seq ?? '0');
}

export async function decideApproval(
  ownerId: string,
  approvalId: string,
  decision: 'approve' | 'reject',
  argsHash: string,
) {
  return withOwner(ownerId, async (tx) => {
    const parent = (await tx.query('select run_id from approvals where id=$1', [approvalId]))
      .rows[0];
    if (!parent) throw new AppError(404, 'NOT_FOUND', 'Approval not found');
    await tx.query('select id from runs where id=$1 for update', [parent.run_id]);
    const current = await tx.query('select * from approvals where id = $1 for update', [
      approvalId,
    ]);
    if (!current.rowCount) throw new AppError(404, 'NOT_FOUND', 'Approval not found');
    const row = current.rows[0] as Row;
    if (!hashEqual(String(row.args_hash), argsHash)) {
      throw new AppError(422, 'VALIDATION_ERROR', 'Approval does not match this proposal');
    }
    const expired = new Date(String(row.expires_at)).getTime() <= Date.now();
    if (row.status === 'expired' || (row.status === 'pending' && expired)) {
      if (row.status === 'pending') {
        await tx.query(`update approvals set status = 'expired' where id = $1`, [approvalId]);
      }
      throw new AppError(410, 'APPROVAL_EXPIRED', 'This confirmation expired');
    }
    const mapped = decision === 'approve' ? 'approved' : 'rejected';
    if (row.status === 'pending') {
      await tx.query(
        `update approvals set status = $2, decided_at = now() where id = $1 and status = 'pending'`,
        [approvalId, mapped],
      );
      await tx.query(
        `update runs set status = 'queued', lease_token = null, lease_until = null,
           version = version + 1, updated_at = now()
         where id = $1 and status = 'waiting_approval'`,
        [row.run_id],
      );
      await tx.query(
        `insert into outbox (owner_id, topic, payload) values ($1, 'run.execute', $2::jsonb)`,
        [ownerId, JSON.stringify({ runId: row.run_id })],
      );
      await appendEvent(tx, ownerId, String(row.run_id), 'approval.resolved', {
        approval_id: approvalId,
        status: mapped,
      });
    } else if (row.status !== mapped) {
      throw new AppError(409, 'APPROVAL_ALREADY_DECIDED', 'This confirmation was already decided');
    }
    const fresh = await tx.query('select * from approvals where id = $1', [approvalId]);
    const run = await tx.query('select * from runs where id = $1', [row.run_id]);
    const seq = await tx.query(
      `select coalesce(max(seq), 0) as seq from run_events where run_id = $1`,
      [row.run_id],
    );
    return {
      approval: fresh.rows[0] as Row,
      run: runFrom(run.rows[0] as Row, String(seq.rows[0]?.seq ?? '0')),
    };
  });
}

type ValidatedChat = { modelId: string; version: number; branch: string | null };
function verifyChat(chat: Row, checked?: ValidatedChat) {
  if (checked && (checked.modelId !== chat.model_id || checked.version !== Number(chat.version)
      || checked.branch !== chat.active_leaf_branch_id))
    throw new AppError(409, 'VERSION_CONFLICT', 'Conversation changed. Review the settings and try again.');
}

function selectedEffort(chat: Row, supported: string[] = []) {
  const value = String(chat.reasoning_effort ?? '');
  return supported.includes(value) ? value : null;
}

type AttemptModelMeta = {
  validatedChat?: ValidatedChat;
  reasoningEfforts?: string[];
  contextLength: number | null;
  maxOutputTokens?: number | null;
  supportsResponseSchema?: boolean;
  googleSubject?: string;
  googleIntegrationId?: string;
  inputPrice?: string | null;
  outputPrice?: string | null;
};

async function startAttempt(
  tx: Tx,
  ownerId: string,
  user: Row,
  chat: Row,
  generativeUi: boolean,
  modelMeta?: AttemptModelMeta,
  prep?: PrepSnapshot | null,
) {
  const activeUser = await tx.query(
    `select count(*)::int as count from runs where status in ${ACTIVE}`,
  );
  if (countOf(activeUser.rows[0] as Row) >= LIMITS.activeRunsPerUser) {
    throw new AppError(409, 'USER_RUN_LIMIT', 'Three runs are already active');
  }
  const runKey = await runKeyForOwner(tx, ownerId);
  const { validatedChat, reasoningEfforts, ...metadata } = modelMeta ?? {};
  verifyChat(chat, validatedChat);
  const attempt = await tx.query(
    `select coalesce(max(attempt), 0) + 1 as attempt from runs where user_message_id = $1`,
    [user.id],
  );
  const seq = await tx.query(
    `select coalesce(max(seq), 0) + 1 as seq from messages where conversation_id = $1`,
    [user.conversation_id],
  );
  const assistantId = randomUUID();
  const runId = randomUUID();
  await tx.query(
    `insert into messages (id, owner_id, conversation_id, seq, role, content, status)
     values ($1, $2, $3, $4, 'assistant', '', 'pending')`,
    [assistantId, ownerId, user.conversation_id, seq.rows[0]?.seq],
  );
    const runInsert = await tx.query(
    `insert into runs (
       id, owner_id, conversation_id, user_message_id, assistant_message_id, attempt, status,
       model_id, tool_snapshot, credential_version, checkpoint
     ) values ($1, $2, $3, $4, $5, $6, 'queued', $7, $8::jsonb, $9, $10::jsonb) returning *`,
    [
      runId,
      ownerId,
      user.conversation_id,
      user.id,
      assistantId,
      attempt.rows[0]?.attempt,
      chat.model_id,
      JSON.stringify({
        groups: chat.enabled_tools,
        model_id: chat.model_id,
        ...metadata,
        reasoningEffort: selectedEffort(chat, reasoningEfforts),
        budgetUsd: chat.budget_usd,
        researchMode: chat.research_mode,
        shortReplies: chat.short_replies,
        generativeUi,
        keySource: runKey.source,
        managedKeyId: runKey.managedKeyId,
      }),
      runKey.version,
      JSON.stringify(prep ? { prep } : {}),
    ],
  );
  await tx.query(`update messages set run_id = $2 where id = $1`, [assistantId, runId]);
  await tx.query(
    `insert into outbox (owner_id, topic, payload) values ($1, 'run.execute', $2::jsonb)`,
    [ownerId, JSON.stringify({ runId })],
  );
  const seqMax = await tx.query(
    `select coalesce(max(seq), 0) as seq from run_events where run_id = $1`,
    [runId],
  );
  return { run: runFrom(runInsert.rows[0] as Row, String(seqMax.rows[0]?.seq ?? '0')) };
}

// The caller holds the conversation lock. A summary can only follow a branch
// switch when its boundary message still belongs to the shared history.
async function switchBranch(tx: Tx, conversationId: string, branchId: string) {
  await tx.query(
    `with boundary as (
       select context_through_seq = 0 or exists (
         select 1 from messages m where m.conversation_id = c.id and m.seq = c.context_through_seq
           and m.id in (select active_message_ids(c.id))
           and m.id in (select visible_message_ids(c.id, $2))
       ) as keep_note from conversations c where c.id = $1
     )
     update conversations set active_leaf_branch_id = $2,
       context_note = case when keep_note then context_note else '' end,
       context_through_seq = case when keep_note then context_through_seq else 0 end,
       version = version + 1, updated_at = now()
     from boundary where id = $1 and active_leaf_branch_id is distinct from $2`,
    [conversationId, branchId],
  );
}

export async function editMessage(
  ownerId: string,
  messageId: string,
  text: string,
  idempotencyKey: string,
  requestHash: string,
  modelMeta?: AttemptModelMeta,
) {
  return withOwner(ownerId, async (tx) => {
    const replay = await claimIdempotency(
      tx,
      ownerId,
      'POST /messages/edit',
      idempotencyKey,
      requestHash,
    );
    if (replay) return { replayed: true, status: replay.status, body: replay.body };
    const generativeUi = await lockProfile(tx, ownerId);
    await takeRate(tx, ownerId, 'runs', 'minute', LIMITS.runsPerMinute);
    const message = await tx.query(
      `select * from messages where id = $1 and id in (select active_message_ids(conversation_id)) for update`,
      [messageId],
    );
    if (!message.rowCount || message.rows[0]?.role !== 'user') {
      throw new AppError(404, 'NOT_FOUND', 'Message not found');
    }
    const original = message.rows[0] as Row;
    const conversation = await tx.query('select * from conversations where id = $1 for update', [
      original.conversation_id,
    ]);
    if (!conversation.rowCount) throw new AppError(404, 'NOT_FOUND', 'Conversation not found');
    const busy = await tx.query(
      `select id from runs where conversation_id = $1 and status in ${ACTIVE}`,
      [original.conversation_id],
    );
    if (busy.rowCount)
      throw new AppError(409, 'ACTIVE_RUN_EXISTS', 'This conversation already has an active run');
    const turnKey = String(original.turn_key ?? original.id);
    if (!original.turn_key) {
      await tx.query('update messages set turn_key = $2 where id = $1', [original.id, turnKey]);
    }
    const branch = await tx.query(
      `insert into conversation_branches (owner_id, conversation_id, parent_branch_id, fork_seq, turn_key)
       values ($1, $2, $3, $4, $5) returning id`,
      [ownerId, original.conversation_id, original.branch_id, original.seq, turnKey],
    );
    const branchId = String(branch.rows[0]?.id);
    await switchBranch(tx, String(original.conversation_id), branchId);
    const nextSeq = await tx.query(
      `select coalesce(max(seq), 0) + 1 as seq from messages where conversation_id = $1`,
      [original.conversation_id],
    );
    const editedId = randomUUID();
    await tx.query(
      `insert into messages (id, owner_id, conversation_id, branch_id, seq, role, content, status, turn_key)
       values ($1, $2, $3, $4, $5, 'user', $6, 'complete', $7)`,
      [editedId, ownerId, original.conversation_id, branchId, nextSeq.rows[0]?.seq, text, turnKey],
    );
    await tx.query(
      `insert into message_files (message_id, file_id, owner_id)
       select $1, file_id, owner_id from message_files where message_id = $2`,
      [editedId, original.id],
    );
    const user = (
      await tx.query('select * from messages where id = $1', [editedId])
    ).rows[0] as Row;
    const body = await startAttempt(tx, ownerId, user, conversation.rows[0] as Row, generativeUi, modelMeta);
    await finishIdempotency(tx, ownerId, 'POST /messages/edit', idempotencyKey, 202, body);
    return { replayed: false, status: 202, body };
  });
}

export async function selectMessageVariant(ownerId: string, messageId: string, variantId: string) {
  return withOwner(ownerId, async (tx) => {
    await lockProfile(tx, ownerId);
    const message = (
      await tx.query(
        `select m.* from messages m join conversations c on c.id = m.conversation_id
          where m.id = $1 and m.id in (select active_message_ids(c.id)) for update of c`,
        [messageId],
      )
    ).rows[0] as Row | undefined;
    if (!message || message.role !== 'user' || !message.turn_key)
      throw new AppError(404, 'NOT_FOUND', 'Message not found');
    const busy = await tx.query(
      `select id from runs where conversation_id = $1 and status in ${ACTIVE}`,
      [message.conversation_id],
    );
    if (busy.rowCount)
      throw new AppError(409, 'ACTIVE_RUN_EXISTS', 'Wait for the current task before switching');
    const variant = (
      await tx.query(
        'select id, branch_id, seq from messages where id = $1 and turn_key = $2 and conversation_id = $3',
        [variantId, message.turn_key, message.conversation_id],
      )
    ).rows[0] as Row | undefined;
    if (!variant) throw new AppError(404, 'NOT_FOUND', 'Variant not found');
    let leaf = String(variant.branch_id);
    for (;;) {
      const next = await tx.query(
        `select id from conversation_branches
          where parent_branch_id = $1 and turn_key is distinct from $2 and fork_seq > $3
          order by created_at desc, id desc limit 1`,
        [leaf, message.turn_key, variant.seq],
      );
      if (!next.rowCount) break;
      leaf = String(next.rows[0]?.id);
    }
    await switchBranch(tx, String(message.conversation_id), leaf);
    return { active_leaf_branch_id: leaf };
  });
}

export async function answerAgentQuestion(
  ownerId: string,
  questionId: string,
  body: {
    skip?: true;
    answers?: { question_id: string; option_index?: number; custom_text?: string }[];
  },
) {
  return withOwner(ownerId, async (tx) => {
    const found = await tx.query('select * from agent_questions where id = $1 for update', [
      questionId,
    ]);
    if (!found.rowCount) throw new AppError(404, 'NOT_FOUND', 'Question not found');
    const row = found.rows[0] as Row;
    await tx.query('select id from runs where id = $1 for update', [row.run_id]);
    if (row.status !== 'pending')
      throw new AppError(409, 'QUESTION_ALREADY_ANSWERED', 'This question was already answered');
    if (new Date(String(row.expires_at)).getTime() <= Date.now())
      throw new AppError(410, 'QUESTION_EXPIRED', 'This question expired');
    const questions = row.questions as {
      id: string;
      text: string;
      allow_custom: boolean;
      options: { label: string }[];
    }[];
    let status: 'answered' | 'skipped';
    let outcome: Record<string, unknown>;
    if (body.skip) {
      status = 'skipped';
      outcome = { ok: true, data: { skipped: true } };
    } else {
      status = 'answered';
      const answers = (body.answers ?? []).map((answer) => {
        const question = questions.find((item) => item.id === answer.question_id);
        if (!question) throw new AppError(422, 'VALIDATION_ERROR', 'Unknown question');
        if (answer.custom_text !== undefined) {
          if (!question.allow_custom) throw new AppError(422, 'VALIDATION_ERROR', 'Choose an option');
          return { question: question.text, custom_text: answer.custom_text };
        }
        const option = question.options[answer.option_index ?? -1];
        if (!option) throw new AppError(422, 'VALIDATION_ERROR', 'Choose an available option');
        return { question: question.text, selected: option.label };
      });
      outcome = { ok: true, data: { answers } };
    }
    await tx.query(
      `update agent_questions set status = $2, answers = $3::jsonb, decided_at = now() where id = $1`,
      [questionId, status, JSON.stringify(outcome.data)],
    );
    await tx.query(`update tool_calls set safe_result = $2::jsonb where id = $1`, [
      row.tool_call_id,
      JSON.stringify(outcome),
    ]);
    await tx.query(
      `update runs set status = 'queued', lease_token = null, lease_until = null,
         version = version + 1, updated_at = now()
       where id = $1 and status = 'waiting_input'`,
      [row.run_id],
    );
    await tx.query(
      `insert into outbox (owner_id, topic, payload) values ($1, 'run.execute', $2::jsonb)`,
      [ownerId, JSON.stringify({ runId: row.run_id })],
    );
    await appendEvent(tx, ownerId, String(row.run_id), 'question.resolved', {
      id: questionId,
      status,
    });
    return { status };
  });
}

export async function retryMessage(
  ownerId: string,
  messageId: string,
  idempotencyKey: string,
  requestHash: string,
  modelMeta?: AttemptModelMeta,
  prep?: PrepSnapshot | null,
) {
  return withOwner(ownerId, async (tx) => {
    const replay = await claimIdempotency(
      tx,
      ownerId,
      'POST /messages/retry',
      idempotencyKey,
      requestHash,
    );
    if (replay) return { replayed: true, status: replay.status, body: replay.body };
    const generativeUi = await lockProfile(tx, ownerId);
    await takeRate(tx, ownerId, 'runs', 'minute', LIMITS.runsPerMinute);
    const message = await tx.query(`select * from messages where id = $1 for update`, [messageId]);
    if (!message.rowCount || message.rows[0]?.role !== 'user') {
      throw new AppError(404, 'NOT_FOUND', 'Message not found');
    }
    const user = message.rows[0] as Row;
    const latest = await tx.query(
      `select id from messages where conversation_id = $1 and role = 'user' and id in (select active_message_ids($1)) order by seq desc limit 1`,
      [user.conversation_id],
    );
    if (String(latest.rows[0]?.id) !== messageId) {
      throw new AppError(422, 'VALIDATION_ERROR', 'Only the latest turn can be retried');
    }
    const conversation = await tx.query('select * from conversations where id = $1 for update', [
      user.conversation_id,
    ]);
    if (!conversation.rowCount) throw new AppError(404, 'NOT_FOUND', 'Conversation not found');
    const busy = await tx.query(
      `select id from runs where conversation_id = $1 and status in ${ACTIVE}`,
      [user.conversation_id],
    );
    if (busy.rowCount)
      throw new AppError(409, 'ACTIVE_RUN_EXISTS', 'This conversation already has an active run');
    const previous = await tx.query(
      `select status from runs where user_message_id = $1 order by attempt desc limit 1`,
      [messageId],
    );
    if (
      !previous.rowCount ||
      ['queued', 'running', 'waiting_approval', 'waiting_input'].includes(String(previous.rows[0]?.status))
    ) {
      throw new AppError(422, 'VALIDATION_ERROR', 'Wait until the previous run finishes');
    }
    const body = await startAttempt(tx, ownerId, user, conversation.rows[0] as Row, generativeUi, modelMeta, prep);
    await finishIdempotency(tx, ownerId, 'POST /messages/retry', idempotencyKey, 202, body);
    return { replayed: false, status: 202, body };
  });
}

export async function loadExecutableRun(runId: string): Promise<Row | null> {
  return withWorker(async (tx) => {
    const found = await tx.query('select * from runs where id = $1', [runId]);
    return (found.rows[0] as Row | undefined) ?? null;
  });
}

export async function claimLease(runId: string, token: string): Promise<Row | null> {
  return withWorker(async (tx) => {
    const updated = await tx.query(
      `update runs set status = 'running', lease_token = $2,
         lease_until = now() + interval '60 seconds',
         started_at = coalesce(started_at, now()),
         version = version + 1, updated_at = now()
       where id = $1 and (
         status = 'queued' or (status = 'running' and (lease_until is null or lease_until < now()))
       )
       returning *`,
      [runId, token],
    );
    return (updated.rows[0] as Row | undefined) ?? null;
  });
}

export async function workerQuery<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return withWorker(fn);
}

export async function takeOutbox(limit: number): Promise<Row[]> {
  return withWorker(async (tx) => {
    const found = await tx.query(
      `select * from outbox
       where dispatched_at is null and (retry_at is null or retry_at <= now())
       order by created_at asc
       limit $1
       for update skip locked`,
      [limit],
    );
    return found.rows as Row[];
  });
}

export async function markOutbox(id: string, ok: boolean): Promise<void> {
  await withWorker(async (tx) => {
    if (ok) {
      await tx.query(`update outbox set dispatched_at = now() where id = $1`, [id]);
      return;
    }
    await tx.query(
      `update outbox set attempts = attempts + 1, retry_at = now() + interval '5 seconds' where id = $1`,
      [id],
    );
  });
}

export async function compactOldDeltas(): Promise<number> {
  return withWorker(async (tx) => {
    const deleted = await tx.query(
      `delete from run_events where type = 'message.delta' and emitted_at < now() - interval '30 days'`,
    );
    return deleted.rowCount ?? 0;
  });
}

export { usageOf, randomUUID };

export async function latestMessages(
  ownerId: string,
  conversationId: string,
  limit: number,
  before?: string,
) {
  return withOwner(ownerId, async (tx) => {
    const chat = await tx.query('select id from conversations where id=$1', [conversationId]);
    if (!chat.rowCount) throw new AppError(404, 'NOT_FOUND', 'Conversation not found');
    const found = await tx.query(
      `select m.*, (select r.user_message_id from runs r where r.id=m.run_id and r.assistant_message_id=m.id) as user_message_id
         from messages m where conversation_id=$1 and id in (select active_message_ids($1)) ${before ? 'and seq < $3::bigint' : ''} order by seq desc limit $2`,
      before ? [conversationId, limit + 1, before] : [conversationId, limit + 1],
    );
    const rows = found.rows.slice(0, limit).reverse();
    const ids = rows.map((row) => row.id);
    const links = await tx.query(
      'select message_id,file_id from message_files where message_id=any($1::uuid[])',
      [ids],
    );
    const variants = await branchVariants(tx, rows as Row[]);
    return {
      items: rows.map((row) =>
        messageFrom(
          row,
          links.rows
            .filter((link) => link.message_id === row.id)
            .map((link) => String(link.file_id)),
          variants.get(String(row.id)),
        ),
      ),
      next: found.rows.length > limit ? String(rows[0]?.seq) : null,
    };
  });
}

async function cancelKeyRuns(tx: Tx, owner: string, version: number) {
  const rows = await tx.query(
    `update runs set cancel_requested_at=coalesce(cancel_requested_at,now()),status=case when status in ('waiting_approval','waiting_input') then 'queued' else status end,updated_at=now() where owner_id=$1 and credential_version=$2 and status in ('queued','running','waiting_approval','waiting_input') and coalesce(tool_snapshot->>'keySource','personal')='personal' returning id`,
    [owner, version],
  );
  for (const row of rows.rows) {
    await tx.query(
      "update approvals set status='cancelled' where run_id=$1 and consumed_at is null and status in ('pending','approved')",
      [row.id],
    );
    await tx.query(
      "insert into outbox(owner_id,topic,payload) values($1,'run.execute',$2::jsonb)",
      [owner, JSON.stringify({ runId: row.id })],
    );
  }
}

export function messageRequestHash(
  conversationId: string,
  input: {
    clientMessageId: string;
    text: string;
    fileIds: string[];
    widgetAction?: WidgetActionRef;
    prep?: PrepSnapshot | null;
  },
) {
  return sha256(
    JSON.stringify({
      conversationId,
      clientMessageId: input.clientMessageId,
      text: input.text,
      fileIds: [...input.fileIds].sort(),
      widgetAction: input.widgetAction && [
        input.widgetAction.message_id, input.widgetAction.block_id, input.widgetAction.action_id,
      ],
      prep: input.prep ?? null,
    }),
  );
}
export async function requestReplay(owner: string, route: string, key: string, hash: string) {
  return withOwner(owner, async (tx) => {
    const row = (
      await tx.query(
        'select request_hash,response_status,response_body from idempotency_records where owner_id=$1 and route=$2 and key=$3 and expires_at>now()',
        [owner, route, key],
      )
    ).rows[0];
    if (!row) return null;
    if (row.request_hash !== hash)
      throw new AppError(
        409,
        'IDEMPOTENCY_CONFLICT',
        'Idempotency key was reused with a different body',
      );
    if (row.response_status == null)
      throw new AppError(409, 'REQUEST_IN_PROGRESS', 'The request is still being processed');
    return { status: Number(row.response_status), body: row.response_body };
  });
}

function plainDecimal(value: unknown): string {
  const raw = String(value ?? '0');
  if (!/^[0-9]+(\.[0-9]+)?$/.test(raw)) return '0';
  if (!raw.includes('.')) return raw;
  return raw.replace(/0+$/, '').replace(/\.$/, '') || '0';
}

const ADMIN_USER_SQL = `select p.id, p.email, p.display_name, p.avatar_url, p.created_at, p.deletion_requested_at, p.key_priority,
  exists(select 1 from encrypted_credentials c where c.owner_id = p.id and c.provider = 'openrouter') as has_personal,
  k.id as managed_id, k.label as managed_label, k.last_four as managed_last_four,
  (select count(*)::int from conversations c where c.owner_id = p.id and c.deleted_at is null) as conversations_count,
  coalesce((
    select sum(case
      when coalesce(r.usage->>'cost_usd', '') ~ '^[0-9]+([.][0-9]+)?$' then (r.usage->>'cost_usd')::numeric
      else 0 end)
    from runs r where r.owner_id = p.id
  ), 0)::text as total_cost_usd
 from profiles p
 left join managed_openrouter_keys k on k.id = p.managed_openrouter_key_id`;

function adminUserFrom(row: Row) {
  const hasPersonal = Boolean(row.has_personal);
  const managedId = (row.managed_id as string | null) ?? null;
  const priority = row.key_priority === 'server' ? 'server' : 'personal';
  const source = preferredSource(priority, hasPersonal, Boolean(managedId)) ?? 'missing';
  return {
    id: String(row.id),
    email: (row.email as string | null) ?? null,
    display_name: (row.display_name as string | null) ?? null,
    avatar_url: (row.avatar_url as string | null) ?? null,
    created_at: mustIso(row.created_at as Date),
    deletion_requested_at: iso(row.deletion_requested_at as Date | null),
    key_source: source,
    key_priority: priority,
    has_personal_key: hasPersonal,
    managed_key: managedId
      ? {
          id: String(managedId),
          label: String(row.managed_label ?? ''),
          last_four: String(row.managed_last_four ?? ''),
        }
      : null,
    conversations_count: Number(row.conversations_count ?? 0),
    total_cost_usd: plainDecimal(row.total_cost_usd),
  };
}

export async function scheduleAccountDeletion(ownerId: string, expectedVersion: number | null) {
  await withOwner(ownerId, async (tx) => {
    const current = await tx.query(
      'select version from profiles where id = $1 and deletion_requested_at is null for update',
      [ownerId],
    );
    if (!current.rowCount) throw new AppError(404, 'NOT_FOUND', 'Profile not found');
    if (expectedVersion !== null && Number(current.rows[0]?.version) !== expectedVersion) {
      throw new AppError(409, 'VERSION_CONFLICT', 'Profile was updated', {
        version: Number(current.rows[0]?.version),
      });
    }
    await tx.query(
      `update profiles set deletion_requested_at = now(), version = version + 1, updated_at = now() where id = $1`,
      [ownerId],
    );
    await tx.query(
      `update runs set cancel_requested_at = coalesce(cancel_requested_at, now()), updated_at = now()
       where status in ('queued', 'running', 'waiting_approval', 'waiting_input')`,
    );
    await tx.query(
      `insert into outbox (owner_id, topic, payload) values ($1, 'account.purge', '{}'::jsonb)`,
      [ownerId],
    );
  });
}

function managedKeyFrom(row: Row, assigned: number) {
  return {
    id: String(row.id),
    label: String(row.label),
    last_four: String(row.last_four),
    version: Number(row.version),
    validated_at: mustIso(row.validated_at as Date),
    created_at: mustIso(row.created_at as Date),
    assigned_users_count: assigned,
  };
}

export async function listManagedOpenRouterKeys() {
  return withWorker(async (tx) => {
    const found = await tx.query(
      `select k.id, k.label, k.last_four, k.version, k.validated_at, k.created_at,
         (select count(*)::int from profiles p where p.managed_openrouter_key_id = k.id) as assigned_users_count
       from managed_openrouter_keys k
       order by k.created_at desc, k.id desc`,
    );
    return found.rows.map((row) =>
      managedKeyFrom(row as Row, Number((row as Row).assigned_users_count ?? 0)),
    );
  });
}

export async function insertManagedOpenRouterKey(input: {
  id: string;
  label: string;
  ciphertext: Buffer;
  nonce: Buffer;
  authTag: Buffer;
  encryptionKeyVersion: string;
  lastFour: string;
}) {
  return withWorker(async (tx) => {
    const inserted = await tx.query(
      `insert into managed_openrouter_keys (
         id, label, ciphertext, nonce, auth_tag, encryption_key_version, last_four
       ) values ($1, $2, $3, $4, $5, $6, $7)
       returning id, label, last_four, version, validated_at, created_at`,
      [
        input.id,
        input.label,
        input.ciphertext,
        input.nonce,
        input.authTag,
        input.encryptionKeyVersion,
        input.lastFour,
      ],
    );
    return managedKeyFrom(inserted.rows[0] as Row, 0);
  });
}

export async function deleteManagedOpenRouterKey(id: string): Promise<boolean> {
  return withWorker(async (tx) => {
    const removed = await tx.query('delete from managed_openrouter_keys where id = $1 returning id', [
      id,
    ]);
    return Boolean(removed.rowCount);
  });
}

export async function listAdminUsers(query: string | null, limit: number, cursor: string | null) {
  return withWorker(async (tx) => {
    const params: unknown[] = [limit + 1];
    let where = 'true';
    const needle = query?.trim();
    if (needle) {
      params.push(`%${needle.replace(/[\\%_]/g, (char) => `\\${char}`)}%`);
      where += ` and (coalesce(p.email, '') ilike $${params.length} escape '\\' or coalesce(p.display_name, '') ilike $${params.length} escape '\\')`;
    }
    if (cursor) {
      const decoded = Buffer.from(cursor, 'base64url').toString('utf8');
      const splitAt = decoded.lastIndexOf('|');
      const createdAt = decoded.slice(0, splitAt);
      const id = decoded.slice(splitAt + 1);
      if (!createdAt || !/^[0-9a-f-]{36}$/i.test(id) || Number.isNaN(Date.parse(createdAt))) {
        throw new AppError(422, 'VALIDATION_ERROR', 'Invalid cursor');
      }
      params.push(createdAt, id);
      where += ` and (p.created_at, p.id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`;
    }
    const found = await tx.query(
      `${ADMIN_USER_SQL} where ${where} order by p.created_at desc, p.id desc limit $1`,
      params,
    );
    const rows = found.rows.slice(0, limit);
    const last = rows.at(-1) as Row | undefined;
    const next =
      found.rows.length > limit && last
        ? Buffer.from(`${mustIso(last.created_at as Date)}|${String(last.id)}`).toString('base64url')
        : null;
    return { items: rows.map((row) => adminUserFrom(row as Row)), next };
  });
}

export async function getAdminUser(id: string) {
  return withWorker(async (tx) => {
    const found = await tx.query(`${ADMIN_USER_SQL} where p.id = $1`, [id]);
    if (!found.rowCount) throw new AppError(404, 'NOT_FOUND', 'Profile not found');
    return adminUserFrom(found.rows[0] as Row);
  });
}

export async function assignManagedOpenRouterKey(
  userId: string,
  managedKeyId: string | null,
  keyPriority?: 'personal' | 'server',
) {
  if (managedKeyId) {
    const exists = await withWorker(async (tx) => {
      const found = await tx.query('select id from managed_openrouter_keys where id = $1', [
        managedKeyId,
      ]);
      return Boolean(found.rowCount);
    });
    if (!exists) throw new AppError(404, 'NOT_FOUND', 'Server key not found');
  }
  try {
    await withOwner(userId, async (tx) => {
      const updated = await tx.query(
        `update profiles set managed_openrouter_key_id = $2,
           key_priority = coalesce($3, key_priority), updated_at = now()
         where id = $1 and deletion_requested_at is null
         returning id`,
        [userId, managedKeyId, keyPriority ?? null],
      );
      if (!updated.rowCount) throw new AppError(404, 'NOT_FOUND', 'Profile not found');
    });
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === '23503') {
      throw new AppError(404, 'NOT_FOUND', 'Server key not found');
    }
    throw error;
  }
  return getAdminUser(userId);
}
