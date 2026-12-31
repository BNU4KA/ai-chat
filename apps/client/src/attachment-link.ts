import { LIMITS } from '@ai-chat/contracts';
import { api } from './api';

export function attachmentLink(id: string) {
  return {
    queryKey: ['attachment-preview', id] as const,
    queryFn: async ({ signal }: { signal: AbortSignal }) => {
      const { url, expires_at } = await api<{ url: string; expires_at?: string }>(
        `/v1/files/${id}/download`,
        { signal },
      );
      const now = Date.now();
      const expiresAt = expires_at ? Date.parse(expires_at) : now + LIMITS.downloadSeconds * 1000;
      if (!url || !Number.isFinite(expiresAt) || expiresAt <= now)
        throw new Error('Attachment temporarily unavailable');
      return { url, expiresAt };
    },
  };
}
