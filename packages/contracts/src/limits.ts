// Only use a larger fallback when there is room for the structured UI catalog.
export function outputTokenBudget(contextLength: number, providerLimit?: number | null) {
  const fallback = contextLength >= 65536 ? 8192 : 4096;
  return Math.max(1, Math.min(LIMITS.maxOutputTokens, providerLimit ?? fallback, Math.floor(contextLength / 2)));
}

export const LIMITS = {
  messageCodePoints: 32_000,
  titleCodePoints: 60,
  suggestionCodePoints: 60,
  suggestionCount: 4,
  manualTitleCodePoints: 200,
  fileBytes: 20 * 1024 * 1024,
  attachmentsPerMessage: 5,
  filesPerUser: 200,
  storedBytesPerUser: 500 * 1024 * 1024,
  pdfPages: 200,
  extractedChars: 1_000_000,
  decompressionBytes: 64 * 1024 * 1024,
  modelRequests: 20,
  toolCalls: 40,
  activeExecutionMs: 1_800_000,
  maxOutputTokens: 65_536,
  activeRunsPerConversation: 1,
  activeRunsPerUser: 3,
  approvalMs: 24 * 60 * 60 * 1000,
  toolTimeoutMs: 20_000,
  pageReadTimeoutMs: 10_000,
  modelTimeoutMs: 900_000,
  searchResults: 5,
  pageReadsPerRun: 20,
  pageChars: 20_000,
  catalogFreshMs: 15 * 60 * 1000,
  catalogStaleMs: 24 * 60 * 60 * 1000,
  eventFlushMs: 100,
  eventFlushBytes: 2 * 1024,
  runsPerMinute: 10,
  searchesPerHour: 30,
  uploadsPerHour: 20,
  listDefault: 30,
  listMax: 100,
  leaseMs: 60_000,
  heartbeatMs: 15_000,
  abandonedUploadMs: 24 * 60 * 60 * 1000,
  eventRetainMs: 30 * 24 * 60 * 60 * 1000,
  idempotencyMs: 24 * 60 * 60 * 1000,
  downloadSeconds: 300,
} as const;

export const TOOL_GROUPS = ['web', 'files', 'gmail', 'calendar'] as const;
export type ToolGroup = (typeof TOOL_GROUPS)[number];

export const WRITE_TOOLS = [
  'create_mail_draft',
  'send_mail',
  'create_calendar_event',
  'update_calendar_event',
] as const;

export const READ_TOOLS = [
  'search_web',
  'read_web_page',
  'list_files',
  'read_file',
  'search_files',
  'list_project_documents',
  'read_project_document',
  'search_mail',
  'read_mail',
  'list_calendar_events',
  'get_calendar_availability',
] as const;

export const BUILTIN_TOOLS = [
  'ask_user',
  'switch_model',
  'generate_image',
  'create_document',
  'draft_document',
  'edit_document',
  'edit_image',
] as const;

export const ALL_TOOLS = [...READ_TOOLS, ...WRITE_TOOLS, ...BUILTIN_TOOLS] as const;
export type ToolName = (typeof ALL_TOOLS)[number];

export function isBuiltinTool(name: string): boolean {
  return (BUILTIN_TOOLS as readonly string[]).includes(name);
}

export function toolGroup(name: ToolName): ToolGroup {
  if (name === 'search_web' || name === 'read_web_page') return 'web';
  if (
    name === 'list_files' ||
    name === 'read_file' ||
    name === 'search_files' ||
    name === 'list_project_documents' ||
    name === 'read_project_document' ||
    name === 'switch_model' ||
    name === 'generate_image' ||
    name === 'ask_user' ||
    name === 'create_document' ||
    name === 'draft_document' ||
    name === 'edit_document' ||
    name === 'edit_image'
  )
    return 'files';
  if (
    name === 'search_mail' ||
    name === 'read_mail' ||
    name === 'create_mail_draft' ||
    name === 'send_mail'
  ) {
    return 'gmail';
  }
  return 'calendar';
}

export function isWriteTool(name: string): boolean {
  return (WRITE_TOOLS as readonly string[]).includes(name);
}
