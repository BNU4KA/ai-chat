import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { eventEnvelopeSchema, messageCreateSchema } from './schemas.ts';

const fixtures = resolve(dirname(fileURLToPath(import.meta.url)), '../fixtures');

describe('canonical fixtures', () => {
  it('accepts the message request fixture and rejects unknown fields', () => {
    const body = JSON.parse(readFileSync(resolve(fixtures, 'message-request.json'), 'utf8'));
    expect(messageCreateSchema.parse(body).text).toContain('Summarize');
    expect(messageCreateSchema.safeParse({ ...body, model_id: 'hidden' }).success).toBe(false);
  });

  it('accepts the delta event fixture', () => {
    const body = JSON.parse(readFileSync(resolve(fixtures, 'event-delta.json'), 'utf8'));
    expect(eventEnvelopeSchema.parse(body).type).toBe('message.delta');
  });

  it('accepts only a reference for a widget tool request', () => {
    const uuid = '11111111-1111-4111-8111-111111111111';
    const ref = { message_id: uuid, block_id: 'widget-0', action_id: 'review' };
    const request = { client_message_id: uuid, text: '', file_ids: [], widget_action: ref };
    expect(messageCreateSchema.safeParse(request).success).toBe(true);
    for (const invalid of [
      { ...request, text: 'Replacement' },
      { ...request, file_ids: [uuid] },
      { ...request, widget_action: { ...ref, args: {} } },
      { ...request, widget_action: { ...ref, approved: true } },
      { ...request, widget_action: { ...ref, tool: 'send_mail' } },
    ]) expect(messageCreateSchema.safeParse(invalid).success).toBe(false);
  });
});
