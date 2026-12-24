import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import {
  classifyStorageFsError,
  storageConfigured,
  storedObjectExists,
  writeStoredObjectExclusive,
} from '../packages/integrations/src/storage.ts';

export type RestoreFileRow = {
  object_key: string;
  byte_size: number;
  sha256: string | null;
  status: string;
  deleted_at: string | null;
};

export type RestoreReport = {
  restored: string[];
  skipped: string[];
  errors: { object_key: string; code: string }[];
};

type RestoreDeps = {
  dryRun: boolean;
  listFiles: () => Promise<RestoreFileRow[]>;
  download: (objectKey: string) => Promise<Uint8Array>;
};

function digest(bytes: Uint8Array) {
  return createHash('sha256').update(bytes).digest('hex');
}

async function localState(row: RestoreFileRow) {
  if (!(await storedObjectExists(row.object_key))) return 'missing';
  const bytes = await readFile(resolve(process.env.STORAGE_DIR!.trim(), row.object_key));
  if (bytes.byteLength !== Number(row.byte_size)) return 'mismatch';
  if (row.sha256 && digest(bytes) !== row.sha256) return 'mismatch';
  return 'ok';
}

export async function restoreSupabaseObjects(deps: RestoreDeps): Promise<RestoreReport> {
  const report: RestoreReport = { restored: [], skipped: [], errors: [] };
  const rows = (await deps.listFiles()).filter(
    (row) => !row.deleted_at && row.status !== 'deleted' && row.status !== 'pending_upload',
  );
  for (const row of rows) {
    try {
      const state = await localState(row);
      if (state === 'ok') {
        report.skipped.push(row.object_key);
        continue;
      }
      if (state === 'mismatch') {
        report.errors.push({ object_key: row.object_key, code: 'LOCAL_MISMATCH' });
        continue;
      }
      if (deps.dryRun) {
        report.restored.push(row.object_key);
        continue;
      }
      const bytes = await deps.download(row.object_key);
      if (bytes.byteLength !== Number(row.byte_size)) {
        report.errors.push({ object_key: row.object_key, code: 'FILE_SIZE_MISMATCH' });
        continue;
      }
      if (row.sha256 && digest(bytes) !== row.sha256) {
        report.errors.push({ object_key: row.object_key, code: 'SHA256_MISMATCH' });
        continue;
      }
      const wrote = await writeStoredObjectExclusive(row.object_key, bytes);
      if (!wrote) {
        const again = await localState(row);
        if (again === 'ok') report.skipped.push(row.object_key);
        else report.errors.push({ object_key: row.object_key, code: 'LOCAL_MISMATCH' });
        continue;
      }
      report.restored.push(row.object_key);
    } catch (error) {
      const code =
        error && typeof error === 'object' && 'code' in error
          ? String(error.code)
          : classifyStorageFsError(error).code;
      report.errors.push({ object_key: row.object_key, code });
    }
  }
  return report;
}

async function downloadSupabaseObject(objectKey: string) {
  const base = (process.env.SUPABASE_URL ?? '').replace(/\/$/, '');
  const token = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
  if (!base || !token) {
    const error = new Error('SUPABASE_UNCONFIGURED');
    (error as Error & { code: string }).code = 'SUPABASE_UNCONFIGURED';
    throw error;
  }
  const path = objectKey
    .split('/')
    .map((part) => encodeURIComponent(part))
    .join('/');
  const response = await fetch(`${base}/storage/v1/object/chat-files/${path}`, {
    headers: { apikey: token, Authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    const error = new Error('SUPABASE_DOWNLOAD_FAILED');
    (error as Error & { code: string }).code = `SUPABASE_HTTP_${response.status}`;
    throw error;
  }
  return new Uint8Array(await response.arrayBuffer());
}

async function listDatabaseFiles(): Promise<RestoreFileRow[]> {
  const require = createRequire(new URL('../packages/database/package.json', import.meta.url));
  const pg = require('pg') as {
    Pool: new (config: { connectionString: string; max: number }) => {
      query: <T>(sql: string) => Promise<{ rows: T[] }>;
      end: () => Promise<void>;
    };
  };
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL ?? '', max: 1 });
  try {
    const result = await pool.query<RestoreFileRow>(
      `select object_key, byte_size::int as byte_size, sha256, status, deleted_at
       from files`,
    );
    return result.rows;
  } finally {
    await pool.end();
  }
}

const invoked = process.argv[1] && resolve(process.argv[1]).endsWith('restore-supabase-objects.ts');
if (invoked) {
  if (!storageConfigured() || !process.env.DATABASE_URL) {
    console.log({ restored: 0, skipped: 0, errors: 1, code: 'UNCONFIGURED' });
    process.exit(1);
  }
  const dryRun = process.argv.includes('--dry-run');
  const report = await restoreSupabaseObjects({
    dryRun,
    listFiles: listDatabaseFiles,
    download: downloadSupabaseObject,
  });
  console.log({
    dry_run: dryRun,
    restored: report.restored.length,
    skipped: report.skipped.length,
    errors: report.errors.length,
    error_codes: [...new Set(report.errors.map((item) => item.code))],
  });
  if (report.errors.length) process.exit(1);
}
