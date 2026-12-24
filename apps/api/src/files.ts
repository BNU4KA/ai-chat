import type { FastifyInstance, FastifyRequest } from 'fastify';
import { AppError, LIMITS, uploadCreateSchema } from '@ai-chat/contracts';
import { reserveFile, ownedFile, finalizeFile, deleteFile, chatFiles, fileDto, withWorker } from '@ai-chat/database';
import {
  storageConfigured,
  signUpload,
  signDownload,
  verifyObjectCapability,
  uploadStoredObject,
  readStoredObject,
  storedObjectExists,
  isStoredObjectError,
} from '@ai-chat/integrations';

function storageFailure(error: unknown): never {
  if (isStoredObjectError(error)) {
    if (error.code === 'ATTACHMENT_UNAVAILABLE')
      throw new AppError(404, 'ATTACHMENT_UNAVAILABLE', 'Attachment is temporarily unavailable.');
    if (error.code === 'STORAGE_ACCESS_DENIED')
      throw new AppError(503, 'STORAGE_ACCESS_DENIED', 'File storage could not be accessed.');
    throw new AppError(503, 'STORAGE_IO_ERROR', 'File storage failed.');
  }
  throw error;
}

function rawUploadBytes(body: unknown) {
  if (Buffer.isBuffer(body)) return body;
  if (body instanceof Uint8Array) return Buffer.from(body);
  if (typeof body === 'string') return Buffer.from(body);
  throw new AppError(400, 'INVALID_REQUEST', 'Upload body is invalid');
}

export function registerFiles(app: FastifyInstance, versionOf: (request: FastifyRequest) => number) {
  app.get('/v1/conversations/:id/files', async (request) => ({
    data: await chatFiles(request.ownerId, (request.params as { id: string }).id),
  }));
  app.post('/v1/files/uploads', async (request, reply) => {
    if (!storageConfigured()) throw new AppError(503, 'TOOL_NOT_CONFIGURED', 'File storage is not available.');
    const input = uploadCreateSchema.parse(request.body);
    const row = await reserveFile(request.ownerId, input);
    try {
      const upload = await signUpload(String(row.object_key));
      reply.status(201);
      return { data: { file: fileDto(row), ...upload } };
    } catch {
      throw new AppError(503, 'PROVIDER_UNAVAILABLE', 'Upload could not be prepared. Please try again.');
    }
  });
  app.post('/v1/files/:id/finalize', async (request, reply) => {
    reply.status(202);
    return { data: fileDto(await finalizeFile(request.ownerId, (request.params as { id: string }).id)) };
  });
  app.get('/v1/files/:id', async (request) => ({
    data: fileDto(await ownedFile(request.ownerId, (request.params as { id: string }).id)),
  }));
  app.get('/v1/files/:id/download', async (request) => {
    const file = await ownedFile(request.ownerId, (request.params as { id: string }).id);
    if (file.status !== 'ready') throw new AppError(422, 'FILE_NOT_READY', 'File is not ready.');
    try {
      if (!(await storedObjectExists(String(file.object_key))))
        throw new AppError(404, 'ATTACHMENT_UNAVAILABLE', 'Attachment is temporarily unavailable.');
    } catch (error) {
      if (error instanceof AppError) throw error;
      storageFailure(error);
    }
    return { data: await signDownload(String(file.object_key)) };
  });
  app.delete('/v1/files/:id', async (request, reply) => {
    await deleteFile(request.ownerId, (request.params as { id: string }).id, versionOf(request));
    reply.status(202);
    return { data: { deletion_status: 'scheduled' } };
  });

  void app.register(async (objects) => {
    objects.removeAllContentTypeParsers();
    objects.addContentTypeParser('*', { parseAs: 'buffer', bodyLimit: LIMITS.fileBytes }, (_request, body, done) => {
      done(null, body);
    });

    objects.put('/v1/objects/upload', { bodyLimit: LIMITS.fileBytes }, async (request, reply) => {
      const query = request.query as { key?: string; exp?: string; cap?: string };
      const mime = String(request.headers['content-type'] ?? 'application/octet-stream');
      if (!query.key || !query.exp || !query.cap || !verifyObjectCapability('upload', query.key, query.exp, query.cap)) {
        request.log.info({ stage: 'object_upload', mime, size: 0, code: 'FORBIDDEN' });
        throw new AppError(403, 'FORBIDDEN', 'Upload is not available');
      }
      let bytes: Buffer;
      try {
        bytes = rawUploadBytes(request.body);
      } catch (error) {
        request.log.info({ stage: 'object_upload', mime, size: 0, code: 'INVALID_REQUEST' });
        throw error;
      }
      if (!bytes.length || bytes.length > LIMITS.fileBytes) {
        request.log.info({ stage: 'object_upload', mime, size: bytes.length, code: 'FILE_TOO_LARGE' });
        throw new AppError(422, 'FILE_TOO_LARGE', 'File is too large');
      }
      try {
        await uploadStoredObject(query.key, bytes, mime);
      } catch (error) {
        const code =
          error instanceof Error && 'code' in error
            ? String(error.code)
            : error instanceof Error
              ? error.message
              : 'STORAGE_IO_ERROR';
        request.log.info({ stage: 'object_upload', mime, size: bytes.length, code });
        if (isStoredObjectError(error)) storageFailure(error);
        throw new AppError(503, 'STORAGE_IO_ERROR', 'File storage failed.');
      }
      request.log.info({ stage: 'object_upload', mime, size: bytes.length, code: 'OK' });
      reply.status(200);
      return { data: { ok: true } };
    });

    objects.get('/v1/objects/download', async (request, reply) => {
      const query = request.query as { key?: string; exp?: string; cap?: string };
      if (!query.key || !query.exp || !query.cap || !verifyObjectCapability('download', query.key, query.exp, query.cap))
        throw new AppError(403, 'FORBIDDEN', 'Download is not available');
      let bytes: Buffer;
      try {
        bytes = await readStoredObject(query.key);
      } catch (error) {
        storageFailure(error);
      }
      const mime = query.key.endsWith('.jpg')
        ? 'image/jpeg'
        : ((
            await withWorker(
              async (tx) =>
                (await tx.query<{ detected_mime: string | null }>('select detected_mime from files where object_key=$1', [query.key]))
                  .rows[0]?.detected_mime,
            )
          ) ?? 'application/octet-stream');
      return reply.header('content-type', mime).header('cache-control', 'private, max-age=60').send(bytes);
    });
  });
}
