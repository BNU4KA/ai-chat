import pg from 'pg';
import { existsSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AppError } from '@ai-chat/contracts';

pg.types.setTypeParser(20, (value) => value);
pg.types.setTypeParser(1700, (value) => value);

export type Tx = {
  query<T extends pg.QueryResultRow = pg.QueryResultRow>(
    text: string,
    params?: readonly unknown[],
  ): Promise<pg.QueryResult<T>>;
};

let pool: pg.Pool | undefined;

export function getPool(): pg.Pool {
  if (!process.env.DATABASE_URL) {
    throw new AppError(503, 'PROVIDER_UNAVAILABLE', 'Database is not configured');
  }
  if (!pool) {
    pool = new pg.Pool({
      connectionString: databaseConnectionString(),
      max: 10,
      connectionTimeoutMillis: 10000,
      idleTimeoutMillis: 30000,
      keepAlive: true,
      keepAliveInitialDelayMillis: 10000,
      query_timeout: 30000,
      statement_timeout: 30000,
    });
    pool.on('error', () => undefined);
  }
  return pool;
}

export async function closePool(): Promise<void> {
  if (pool) {
    await pool.end();
    pool = undefined;
  }
}

export async function pingDatabase(): Promise<'ok' | 'unconfigured' | 'unavailable'> {
  if (!process.env.DATABASE_URL) return 'unconfigured';
  try {
    await getPool().query('select 1 as ok');
    return 'ok';
  } catch {
    return 'unavailable';
  }
}

export async function pingQueue(): Promise<'ok' | 'unconfigured' | 'unavailable'> {
  if (!process.env.DATABASE_URL) return 'unconfigured';
  try {
    const found = await getPool().query<{ ns: string | null }>(
      `select to_regnamespace('pgboss') as ns`,
    );
    return found.rows[0]?.ns ? 'ok' : 'unconfigured';
  } catch {
    return 'unavailable';
  }
}

export async function withRole<T>(
  role: 'app_api' | 'app_worker',
  ownerId: string | null,
  fn: (tx: Tx) => Promise<T>,
  consistentRead = false,
): Promise<T> {
  const client = await getPool().connect();
  let broken = false;
  const onError = () => {
    broken = true;
  };
  client.on('error', onError);
  try {
    await client.query(consistentRead ? 'begin isolation level repeatable read read only' : 'begin');
    await client.query(`set local role ${role}`);
    if (ownerId) {
      await client.query(`select set_config('app.owner_id', $1, true)`, [ownerId]);
    }
    const result = await fn(client);
    await client.query('commit');
    return result;
  } catch (error) {
    try {
      await Promise.race([
        client.query('rollback'),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error('Rollback timed out')), 5000).unref(),
        ),
      ]);
    } catch {
      broken = true;
    }
    throw error;
  } finally {
    client.removeListener('error', onError);
    client.release(broken);
  }
}

export function withOwner<T>(
  ownerId: string,
  fn: (tx: Tx) => Promise<T>,
  consistentRead = false,
): Promise<T> {
  return withRole('app_api', ownerId, fn, consistentRead);
}

export function withWorker<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return withRole('app_worker', null, fn);
}

export function databaseConnectionString(raw = process.env.DATABASE_URL) {
  if (!raw) throw new AppError(503, 'PROVIDER_UNAVAILABLE', 'Database is not configured');
  const url = new URL(raw);
  const local = ['localhost', '127.0.0.1', '[::1]', '::1'].includes(url.hostname);
  if (!local) {
    url.searchParams.set('sslmode', 'verify-full');
    url.searchParams.delete('uselibpqcompat');
    const configured = process.env.DATABASE_SSL_CA_FILE;
    const root = fileURLToPath(new URL('../../../', import.meta.url));
    const ca = configured
      ? isAbsolute(configured)
        ? configured
        : resolve(root, configured)
      : resolve(root, '.local/supabase-ca.crt');
    if (configured || (!url.searchParams.has('sslrootcert') && existsSync(ca))) {
      url.searchParams.set('sslrootcert', ca);
    }
  }
  return url.toString();
}
