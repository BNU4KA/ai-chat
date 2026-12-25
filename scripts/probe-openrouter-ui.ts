import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ModelAdapter, Usage } from '../packages/agent-runtime/src/types.ts';
import { planUiOutput } from '../packages/agent-runtime/src/ui-output.ts';
import type { UiPiece } from '../packages/agent-runtime/src/ui-stream.ts';
import { estimateTokens } from '../packages/contracts/src/workspace.ts';
import {
  createOpenRouterModel,
  fetchModelCatalog,
} from '../packages/integrations/src/openrouter.ts';

const system = 'You are a helpful assistant. Answer clearly and concisely.';
const scenarios = [
  ['plain', 'In one sentence, explain why the Moon has phases.'],
  [
    'comparison',
    'Compare SQLite and PostgreSQL for a small app. Contrast setup, concurrent writes, and deployment in a compact table; end with one sentence of advice.',
  ],
] as const;

function difference(on: number | null, off: number | null | undefined) {
  return on === null || off == null ? null : on - off;
}

export async function* probeOpenRouterUi(
  adapter: ModelAdapter,
  apiKey: string,
  model: string,
  { contextLength = 100_000, supportsResponseSchema = false } = {},
) {
  for (const [scenario, prompt] of scenarios) {
    let baseline: Usage | undefined;
    for (const generativeUi of [false, true]) {
      const maxTokens = 1200;
      const messages = [
        { role: 'system', content: system },
        { role: 'user', content: prompt },
      ];
      const ui = generativeUi
        ? planUiOutput(
            contextLength - estimateTokens(messages) - estimateTokens([]) - maxTokens,
            supportsResponseSchema && adapter.supportsResponseSchema === true,
          )
        : undefined;
      if (ui) messages[0]!.content += `\n${ui.instruction}`;
      const parser = ui?.createStream();
      const blocks: string[] = [];
      let invalidFrames = 0;
      let textChunks = 0;
      let hasText = false;
      const consume = (pieces: UiPiece[]) => {
        for (const piece of pieces) {
          if (piece.kind === 'text') hasText ||= Boolean(piece.text.trim());
          else if (piece.kind === 'widget' && piece.block) blocks.push(piece.block.type);
          else invalidFrames++;
        }
      };
      const result = await adapter.complete({
        apiKey,
        model,
        messages,
        tools: [],
        modelCalls: 1,
        maxTokens,
        ...(ui?.responseSchema ? { responseSchema: ui.responseSchema } : {}),
        signal: AbortSignal.timeout(90_000),
        async onDelta(text) {
          textChunks++;
          if (parser) consume(parser.push(text));
          else hasText ||= Boolean(text.trim());
        },
      });
      const blocksBeforeEnd = blocks.length;
      if (parser) consume(parser.finish());
      if (!generativeUi) baseline = result.usage;
      yield {
        scenario,
        generativeUi,
        model,
        mode: ui?.responseSchema ? 'structured' : ui ? 'framed' : 'markdown',
        textChunks,
        hasText,
        blocks,
        blocksBeforeEnd,
        invalidFrames,
        ...result.usage,
        ...(generativeUi
          ? {
              extra_input_tokens: difference(result.usage.input_tokens, baseline?.input_tokens),
              extra_output_tokens: difference(result.usage.output_tokens, baseline?.output_tokens),
            }
          : {}),
      };
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const key = process.env.OPENROUTER_API_KEY?.trim();
  const model = process.argv[2]?.trim();
  if (!key || !model) {
    console.error('Set OPENROUTER_API_KEY and pass an explicit OpenRouter model ID.');
    process.exitCode = 1;
  } else {
    try {
      const catalog = await fetchModelCatalog(key);
      const selected = catalog.find((entry) => entry.id === model);
      if (!selected)
        throw Object.assign(new Error('Model not in catalog'), { code: 'MODEL_UNAVAILABLE' });
      for await (const sample of probeOpenRouterUi(createOpenRouterModel(), key, model, {
        contextLength: selected.context_length ?? 32_000,
        supportsResponseSchema: selected.supported_parameters.includes('structured_outputs'),
      })) {
        console.log(sample);
      }
    } catch (error) {
      const code = error instanceof Error && 'code' in error ? error.code : null;
      console.error({ error: typeof code === 'string' ? code : 'PROBE_FAILED' });
      process.exitCode = 1;
    }
  }
}
