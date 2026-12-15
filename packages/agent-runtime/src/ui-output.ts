import { estimateTokens } from '@ai-chat/contracts';
import {
  createStructuredUiStream,
  STRUCTURED_UI_INSTRUCTION,
  STRUCTURED_UI_SCHEMA,
} from './structured-ui-stream.ts';
import {
  COMPACT_UI_INSTRUCTION,
  createUiStream,
  IMAGE_SEARCH_UI_INSTRUCTION,
  UI_INSTRUCTION,
} from './ui-stream.ts';

export function planUiOutput(
  availableTokens: number,
  supportsResponseSchema: boolean,
  offerImageSearch = false,
) {
  const catalogs = [UI_INSTRUCTION, COMPACT_UI_INSTRUCTION].flatMap((base) =>
    offerImageSearch
      ? [{ instruction: `${base} ${IMAGE_SEARCH_UI_INSTRUCTION}`, imageSearch: true },
          { instruction: base, imageSearch: false }]
      : [{ instruction: base, imageSearch: false }],
  );
  for (const { instruction, imageSearch } of catalogs) {
    if (supportsResponseSchema) {
      const structured = `${instruction} ${STRUCTURED_UI_INSTRUCTION}`;
      const schemaTokens = estimateTokens([STRUCTURED_UI_SCHEMA]);
      if (estimateTokens([structured]) + schemaTokens <= availableTokens) {
        return {
          instruction: structured,
          imageSearch,
          schemaTokens,
          responseSchema: STRUCTURED_UI_SCHEMA,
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
