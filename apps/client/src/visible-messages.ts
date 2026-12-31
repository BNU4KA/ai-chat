import type { Message, Run } from './types';

// A run and a history page can arrive in either order. The tail row is
// authoritative for the branch, including optimistic placeholders after POST.
export function runForTail(tail: Message | undefined, run: Run | undefined) {
  return run && tail?.role === 'assistant' && tail.id === run.assistant_message_id &&
    tail.conversation_id === run.conversation_id && tail.run_id === run.id
    ? run
    : undefined;
}

export function collapseAttempts<T extends { role: string; user_message_id?: string }>(messages: T[]): T[] {
  const latest = new Map<string, T>();
  for (const message of messages)
    if (message.role === 'assistant' && message.user_message_id)
      latest.set(message.user_message_id, message);
  return messages.filter((message) =>
    message.role !== 'assistant' || !message.user_message_id || latest.get(message.user_message_id) === message,
  );
}

export function visibleThread(
  pages: { data: Message[] }[] | undefined,
  live?: Message,
  context?: Message[],
): Message[] {
  if (!pages) return [];
  const rows = pages.slice().reverse().flatMap((page) => page.data);
  if (context?.length) {
    const ids = new Set(rows.map((row) => row.id));
    for (const row of context) if (!ids.has(row.id)) rows.push(row);
    rows.sort((a, b) => BigInt(a.seq) < BigInt(b.seq) ? -1 : 1);
  }
  // Never synthesize a missing row from a snapshot. Deep links and page
  // boundaries can put replies from unrelated turns next to each other.
  const visible = collapseAttempts(rows);
  if (!live) return visible;
  return visible.map((row) =>
    row.id === live.id && row.conversation_id === live.conversation_id && row.run_id === live.run_id &&
      (row.status === 'pending' || live.status !== 'pending') ? live : row,
  );
}
