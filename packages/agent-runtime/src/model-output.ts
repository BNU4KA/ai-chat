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
  let timer: ReturnType<typeof setTimeout> | undefined;
  let closed = false;
  let pending = Promise.resolve();
  const failure = new AbortController();

  // A timed write can still hold the lease lock when another delta, a widget
  // or the terminal response arrives. Admit all of them in arrival order.
  const enqueue = (write: () => Promise<void>) => {
    pending = pending.then(write);
    // The timer has no awaiting caller. Interrupt the provider on failure and
    // retain the rejected promise so the terminal path observes it as well.
    void pending.catch((error: unknown) => {
      clearTimeout(timer);
      timer = undefined;
      failure.abort(error);
    });
    return pending;
  };
  const flush = async () => {
    clearTimeout(timer);
    timer = undefined;
    if (!buffer) return;
    const delta = buffer;
    buffer = '';
    const saved = await locked(runId, token, async (tx, run) => {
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
    if (saved === null) throw new Error('Worker lease lost');
  };
  const append = async (text: string) => {
    if (!text) return;
    buffer += text;
    if (Buffer.byteLength(buffer) >= LIMITS.eventFlushBytes) return flush();
    if (!closed && !timer) {
      timer = setTimeout(() => void enqueue(flush), LIMITS.eventFlushMs);
      timer.unref();
    }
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
        await append(text);
        continue;
      }
      const valid = piece.block;
      if (!valid) {
        rejected++;
        continue;
      }
      await flush();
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
      if (fallback === null) throw new Error('Worker lease lost');
      projection += fallback;
    }
  };
  let streamed = false;
  const ingest = async (text: string) => {
    if (!text || requireDraft) return;
    streamed = true;
    if (uiStream) return accept(uiStream.push(text));
    await append(text);
  };
  const onDelta = (text: string) => closed ? Promise.resolve() : enqueue(() => ingest(text));

  function close(aborted: boolean, result?: ModelResult) {
    if (closed) return pending;
    closed = true;
    clearTimeout(timer);
    return enqueue(async () => {
      if (!streamed && result?.text) await ingest(result.text);
      // Only complete records may survive a length stop or cancellation.
      if (uiStream && !aborted && !result?.truncated) await accept(uiStream.finish());
      await flush();
    });
  }

  async function finish(result: ModelResult, aborted: boolean) {
    await close(aborted, result);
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
  function hasContent(result: ModelResult) {
    return !!hideModelSuffix(uiStream ? projection : result.text).trim();
  }
  return { onDelta, finish, interrupt: close, message, hasContent, signal: failure.signal };
}
