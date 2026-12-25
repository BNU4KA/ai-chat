import { estimateTokens } from '@ai-chat/contracts';
import {
  createStructuredUiStream,
  QUESTION_UI_INSTRUCTION,
  QUESTION_UI_SCHEMA,
  STRUCTURED_SEGMENTS_INSTRUCTION,
  STRUCTURED_SEGMENTS_SCHEMA,
  STRUCTURED_UI_INSTRUCTION,
  STRUCTURED_UI_SCHEMA,
} from './structured-ui-stream.ts';
import {
  COMPACT_UI_INSTRUCTION,
  MINIMAL_UI_INSTRUCTION,
  createUiStream,
  IMAGE_SEARCH_UI_INSTRUCTION,
  UI_INSTRUCTION,
} from './ui-stream.ts';

export function planUiOutput(
  availableTokens: number,
  supportsResponseSchema: boolean,
  offerImageSearch = false,
  offerQuestions = false,
) {
  const catalogs = [UI_INSTRUCTION, COMPACT_UI_INSTRUCTION, MINIMAL_UI_INSTRUCTION].flatMap((base) =>
    offerImageSearch
      ? [
          { base, instruction: `${base} ${IMAGE_SEARCH_UI_INSTRUCTION}`, imageSearch: true },
          { base, instruction: base, imageSearch: false },
        ]
      : [{ base, instruction: base, imageSearch: false }],
  );
  for (const { base, instruction, imageSearch } of catalogs) {
    if (supportsResponseSchema) {
      // Keep the presentation selector for the compact catalog whenever it fits.
      const full = base !== MINIMAL_UI_INSTRUCTION &&
        estimateTokens([`${instruction} ${STRUCTURED_UI_INSTRUCTION}`]) +
          estimateTokens([STRUCTURED_UI_SCHEMA]) <= availableTokens;
      let responseSchema: Record<string, unknown> = full ? STRUCTURED_UI_SCHEMA : STRUCTURED_SEGMENTS_SCHEMA;
      let structured = `${instruction} ${full ? STRUCTURED_UI_INSTRUCTION : STRUCTURED_SEGMENTS_INSTRUCTION}`;
      if (full && offerQuestions) {
        const withQuestions = `${structured} ${QUESTION_UI_INSTRUCTION}`;
        if (estimateTokens([withQuestions]) + estimateTokens([QUESTION_UI_SCHEMA]) <= availableTokens) {
          structured = withQuestions;
          responseSchema = QUESTION_UI_SCHEMA;
        }
      }
      const schemaTokens = estimateTokens([responseSchema]);
      if (estimateTokens([structured]) + schemaTokens <= availableTokens) {
        return {
          instruction: structured,
          imageSearch,
          schemaTokens,
          responseSchema,
          createStream: createStructuredUiStream,
        };
      }
    }
    if (estimateTokens([instruction]) <= availableTokens) {
      return {
        instruction,
        imageSearch,
        schemaTokens: 0,
        responseSchema: undefined,
        createStream: createUiStream,
      };
    }
  }
}
