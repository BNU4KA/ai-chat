import { randomUUID } from 'node:crypto';
import {
  LIMITS,
  hideModelSuffix,
  MAX_UI_WIDGETS,
  appendUiText,
  appendUiWidget,
  type UiBlockEvent,
  type UiWidget,
  uiDocumentSchema,
  widgetMarkdown,
} from '@ai-chat/contracts';
import { appendEvent, locked, queueImageGallery } from '@ai-chat/database';
import type { ModelResult } from './types.ts';
import type { planUiOutput } from './ui-output.ts';

export function createModelOutput({
  runId,
  token,
  ownerId,
  requireDraft,
  allowQuestion,
  uiOutput,
  generativeUi,
}: {
  runId: string;
  token: string;
  ownerId: string;
  requireDraft: boolean;
  allowQuestion: boolean;
  uiOutput: ReturnType<typeof planUiOutput>;
  generativeUi?: boolean;
}) {
  const uiStream = uiOutput?.createStream();
  let questionArgs: string | undefined;
  let rejected = 0;
  let projection = '';
  let buffer = '';
  let lastFlush = Date.now();
  const flush = async (force: boolean) => {
    if (!buffer) return;
    if (
      !force &&
      Buffer.byteLength(buffer) < LIMITS.eventFlushBytes &&
      Date.now() - lastFlush < LIMITS.eventFlushMs
    ) {
      return;
    }
    const delta = buffer;
    buffer = '';
    lastFlush = Date.now();
    await locked(runId, token, async (tx, run) => {
      if (generativeUi) {
        const current = await tx.query('select ui from messages where id = $1', [
          run.assistant_message_id,
        ]);
        const document = uiDocumentSchema.safeParse(current.rows[0]?.ui).data;
        await tx.query(
          'update messages set content = content || $2, ui = $3::jsonb where id = $1',
          [
            run.assistant_message_id,
            delta,
            document ? JSON.stringify(appendUiText(document, delta)) : null,
          ],
        );
      } else {
        await tx.query('update messages set content = content || $2 where id = $1', [
          run.assistant_message_id,
          delta,
        ]);
      }
      await appendEvent(tx, ownerId, runId, 'message.delta', {
        message_id: run.assistant_message_id,
        delta,
      });
    });
  };
  const accept = async (pieces: ReturnType<NonNullable<typeof uiStream>['push']>) => {
    for (const piece of pieces) {
      if (piece.kind === 'question') {
        if (allowQuestion) questionArgs ??= piece.arguments;
        continue;
      }
      // A clarification ends this turn. In particular, do not persist a trailing
      // suggestions tag that would hide the continuation after the user responds.
      if (questionArgs) continue;
      if (piece.kind === 'text') {
        const text = piece.text.replaceAll('\0', '\uFFFD').replace(/[\uD800-\uDFFF]/gu, '\uFFFD');
        projection += text;
        buffer += text;
        await flush(false);
        continue;
      }
      const valid = piece.block;
      if (!valid) {
        rejected++;
        continue;
      }
      await flush(true);
      const fallback = await locked(runId, token, async (tx, run) => {
        if (run.cancel_requested_at) return '';
        const current = await tx.query('select content, ui from messages where id = $1', [
          run.assistant_message_id,
        ]);
        const document = uiDocumentSchema.safeParse(current.rows[0]?.ui).data;
        const count = document?.blocks.filter((block) => block.type !== 'markdown').length ?? 0;
        if (count >= MAX_UI_WIDGETS) return '';
        const id = `widget-${count}`;
        let block: UiWidget;
        if (valid.type === 'image_gallery') {
          if (document?.blocks.some((entry) => entry.type === 'image_gallery')) return '';
          const { title, query } = valid.props;
          const gallery_id = uiOutput?.imageSearch
            ? await queueImageGallery(tx, ownerId, String(run.assistant_message_id), query)
            : null;
          block = { id, type: 'image_gallery', props: { title, gallery_id } };
        } else {
          block = { ...valid, id };
        }
        const next = appendUiWidget(document, String(current.rows[0]?.content ?? ''), block);
        const delta = `\n\n${widgetMarkdown(block)}\n\n`;
        await tx.query(
          'update messages set content = content || $2, ui = $3::jsonb where id = $1',
          [run.assistant_message_id, delta, JSON.stringify(next)],
        );
        await appendEvent(tx, ownerId, runId, 'message.ui.block', {
          message_id: String(run.assistant_message_id),
          version: 1,
          block,
        } satisfies UiBlockEvent);
        await appendEvent(tx, ownerId, runId, 'message.delta', {
          message_id: run.assistant_message_id,
          delta,
          projection_only: true,
        });
        return delta;
      });
      projection += fallback ?? '';
    }
  };
  let streamed = false;
  const onDelta = async (text: string) => {
    if (!text || requireDraft) return;
    streamed = true;
    if (uiStream) return accept(uiStream.push(text));
    buffer += text;
    await flush(false);
  };

  async function finish(result: ModelResult, aborted: boolean) {
    if (!streamed && result.text) await onDelta(result.text);
    // A length stop can split a JSON string or a tool call. Keep only the
    // complete records already emitted, and never execute a partial call.
    if (uiStream && !aborted && !result.truncated) await accept(uiStream.finish());
    await flush(true);
    if (rejected)
      console.warn({
        service: 'worker',
        runId,
        status: 'invalid_ui',
        rejected,
        hasContent: hasContent(result),
      });
    if (requireDraft) {
      // Ignore provider chatter, including unconfirmed claims of file creation.
      result.text = '';
      if (
        result.toolCalls.length !== 1 ||
        !['draft_document', 'create_document'].includes(result.toolCalls[0]!.name)
      )
        result.toolCalls = [];
    }
    if (result.truncated) result.toolCalls = [];
    // Native calls always take precedence. Reuse normal authorization, checkpoint,
    // tool limits and the question/answer lifecycle for the recovered call.
    if (questionArgs && !result.truncated && !result.toolCalls.length && !aborted) {
      result.toolCalls = [{ id: randomUUID(), name: 'ask_user', arguments: questionArgs }];
    }
  }
  function message(result: ModelResult) {
    const assistantMessage: Record<string, unknown> = {
      role: 'assistant',
      content: (uiStream ? projection : result.text) || null,
    };
    if (result.toolCalls.length) {
      assistantMessage.tool_calls = result.toolCalls.map((call) => ({
        id: call.id,
        type: 'function',
        function: { name: call.name, arguments: call.arguments },
      }));
    }
    return assistantMessage;
  }
  async function interrupt(aborted: boolean) {
    if (uiStream && !aborted) await accept(uiStream.finish());
    await flush(true);
  }
  function hasContent(result: ModelResult) {
    return !!hideModelSuffix(uiStream ? projection : result.text).trim();
  }
  return { onDelta, finish, interrupt, message, hasContent };
}
