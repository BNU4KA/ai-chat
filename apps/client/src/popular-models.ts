import type { Model } from './types';

export const defaultChatModel = { id: 'anthropic/claude-haiku-5.5', name: 'Claude Haiku 5.5' };

const POPULAR_IDS = [
  defaultChatModel.id,
  'google/gemini-3.8-flash',
  'openai/gpt-5.4-mini',
] as const;

export function pickPopularModels(models: Model[]): Model[] {
  const picks: Model[] = [];
  for (const id of POPULAR_IDS) {
    const found = models.find((m) => m.id.toLowerCase() === id);
    if (found) picks.push(found);
  }
  return picks;
}
