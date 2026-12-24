import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { access, link, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import { LIMITS } from '@ai-chat/contracts';

const KEY = /^[A-Za-z0-9._/-]{1,300}$/;

export class StoredObjectError extends Error {
  readonly code: 'ATTACHMENT_UNAVAILABLE' | 'STORAGE_ACCESS_DENIED' | 'STORAGE_IO_ERROR';
  constructor(code: StoredObjectError['code'], message: string) {
    super(message);
    this.name = 'StoredObjectError';
    this.code = code;
  }
}

export function isStoredObjectError(error: unknown): error is StoredObjectError {
  return error instanceof StoredObjectError;
}

function signingSecret() {
  return process.env.AUTH_JWT_SECRET || process.env.AI_CHAT_TEST_JWT_SECRET || '';
}

function storageRoot() {
  return process.env.STORAGE_DIR?.trim() ?? '';
}

export function storageConfigured() {
  return Boolean(storageRoot() && signingSecret());
}

function publicApiUrl() {
  return (process.env.PUBLIC_API_URL ?? process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3001').replace(
    /\/$/,
    '',
  );
}

function fsCode(error: unknown) {
  return error && typeof error === 'object' && 'code' in error ? String(error.code) : '';
}

export function classifyStorageFsError(error: unknown): StoredObjectError {
  const code = fsCode(error);
  if (code === 'ENOENT') return new StoredObjectError('ATTACHMENT_UNAVAILABLE', 'Stored file is missing');
  if (code === 'EACCES' || code === 'EPERM')
    return new StoredObjectError('STORAGE_ACCESS_DENIED', 'Stored file could not be accessed');
  return new StoredObjectError('STORAGE_IO_ERROR', 'Stored file could not be read');
}

function assertKey(objectKey: string) {
  if (!KEY.test(objectKey) || objectKey.includes('..') || objectKey.startsWith('/'))
    throw new StoredObjectError('STORAGE_IO_ERROR', 'Stored file could not be read');
}

function objectPath(objectKey: string) {
  assertKey(objectKey);
  const root = resolve(storageRoot());
  const path = resolve(root, objectKey);
  if (path !== root && !path.startsWith(root + sep))
    throw new StoredObjectError('STORAGE_IO_ERROR', 'Stored file could not be read');
  return path;
}

function capability(method: string, objectKey: string, expires: number) {
  return createHmac('sha256', signingSecret())
    .update(`${method}:${objectKey}:${expires}`)
    .digest('base64url');
}

function capabilityUrl(method: 'upload' | 'download', objectKey: string, lifetimeSeconds: number) {
  if (!storageConfigured()) throw new Error('Private Storage is not configured');
  assertKey(objectKey);
  const expires = Math.floor(Date.now() / 1000) + lifetimeSeconds;
  const url = new URL(`${publicApiUrl()}/v1/objects/${method}`);
  url.searchParams.set('key', objectKey);
  url.searchParams.set('exp', String(expires));
  url.searchParams.set('cap', capability(method, objectKey, expires));
  return { url: url.toString(), expires_at: new Date(expires * 1000).toISOString() };
}

export function verifyObjectCapability(
  method: 'upload' | 'download',
  objectKey: string,
  expires: string,
  cap: string,
) {
  if (!storageConfigured()) return false;
  const exp = Number(expires);
  if (!Number.isInteger(exp) || exp * 1000 <= Date.now()) return false;
  try {
    assertKey(objectKey);
  } catch {
    return false;
  }
  const expected = Buffer.from(capability(method, objectKey, exp));
  const actual = Buffer.from(cap);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export async function signUpload(objectKey: string) {
  const signed = capabilityUrl('upload', objectKey, 2 * 60 * 60);
  return {
    upload_url: signed.url,
    expires_at: signed.expires_at,
    required_headers: {},
  };
}

export async function signDownload(objectKey: string, _signal?: AbortSignal) {
  return capabilityUrl('download', objectKey, LIMITS.downloadSeconds);
}

export async function storedObjectExists(objectKey: string) {
  if (!storageConfigured()) throw new Error('Private Storage is not configured');
  try {
    await access(objectPath(objectKey));
    return true;
  } catch (error) {
    const classified = isStoredObjectError(error) ? error : classifyStorageFsError(error);
    if (classified.code === 'ATTACHMENT_UNAVAILABLE') return false;
    throw classified;
  }
}

export async function uploadStoredObject(
  objectKey: string,
  bytes: Uint8Array,
  _contentType: string,
  signal?: AbortSignal,
) {
  if (!storageConfigured()) throw new Error('Private Storage is not configured');
  if (bytes.byteLength > LIMITS.fileBytes) throw new Error('FILE_TOO_LARGE');
  const path = objectPath(objectKey);
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  try {
    await writeFile(path, bytes, { flag: 'wx', mode: 0o600, signal });
  } catch (error) {
    if (fsCode(error) === 'EEXIST') throw new Error('Private object could not be stored');
    throw classifyStorageFsError(error);
  }
}

export async function writeStoredObjectExclusive(objectKey: string, bytes: Uint8Array) {
  if (!storageConfigured()) throw new Error('Private Storage is not configured');
  if (bytes.byteLength > LIMITS.fileBytes) throw new Error('FILE_TOO_LARGE');
  const path = objectPath(objectKey);
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const tmp = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(tmp, bytes, { flag: 'wx', mode: 0o600 });
    await link(tmp, path);
  } catch (error) {
    if (fsCode(error) === 'EEXIST') return false;
    throw classifyStorageFsError(error);
  } finally {
    await rm(tmp, { force: true });
  }
  return true;
}

export async function readStoredObject(objectKey: string) {
  if (!storageConfigured()) throw new Error('Private Storage is not configured');
  try {
    const bytes = await readFile(objectPath(objectKey));
    if (bytes.byteLength > LIMITS.fileBytes) throw new Error('FILE_TOO_LARGE');
    return bytes;
  } catch (error) {
    if (error instanceof Error && error.message === 'FILE_TOO_LARGE') throw error;
    if (isStoredObjectError(error)) throw error;
    throw classifyStorageFsError(error);
  }
}

export async function downloadStoredObject(objectKey: string, _fetchImpl: typeof fetch = fetch) {
  return readStoredObject(objectKey);
}

export async function removeStoredObjects(keys: string[], _fetchImpl: typeof fetch = fetch) {
  if (!keys.length) return;
  if (!storageConfigured()) throw new Error('Private Storage cleanup is not configured');
  for (const key of keys) {
    await rm(objectPath(key), { force: true });
  }
}
