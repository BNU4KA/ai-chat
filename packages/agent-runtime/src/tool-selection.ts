import { isBuiltinTool, toolGroup, type ToolName } from '@ai-chat/contracts';
import type { readThreadInputs } from '@ai-chat/database';
import { parametersFor, toolDescriptions, toolSchemas } from './tools.ts';
import type { ToolPorts } from './types.ts';
import { choseDocumentFormat, requestsDocumentDraft } from './document-request.ts';

export function builtinAvailable(name: string, ports: ToolPorts): boolean {
  if (name === 'ask_user') return true;
  if (name === 'switch_model') return !!ports.switchModel;
  if (name === 'generate_image') return !!ports.generateImage;
  if (name === 'create_document') return !!ports.createDocument;
  if (name === 'draft_document') return !!ports.draftDocument;
  if (name === 'edit_document') return !!ports.editDocument;
  if (name === 'edit_image') return !!ports.editImage;
  return false;
}

function offeredTools(groups: string[], ports: ToolPorts, supportsTools?: boolean) {
  if (supportsTools === false) return [];
  return (Object.keys(toolSchemas) as ToolName[])
    .filter((name) => {
      if (isBuiltinTool(name)) return builtinAvailable(name, ports);
      return groups.includes(toolGroup(name));
    })
    .map((name) => ({
      name,
      description: toolDescriptions[name],
      parameters: parametersFor(name),
    }));
}

export function selectTools(
  bundle: NonNullable<Awaited<ReturnType<typeof readThreadInputs>>>,
  groups: string[],
  ports: ToolPorts,
  meta: { supportsTools?: boolean; researchMode?: boolean },
) {
  const previousQuestion = bundle.tools.find((tool) => tool.name === 'ask_user');
  const clarification = (
    previousQuestion?.safe_result as
      | {
          data?: { skipped?: boolean; answers?: { selected?: string; custom_text?: string }[] };
        }
      | undefined
  )?.data;
  const skipped = clarification?.skipped === true;
  const current = bundle.messages.findIndex((message) => message.id === bundle.run.user_message_id);
  const prompt = String(bundle.messages[current]?.content ?? '');
  const history = bundle.messages
    .slice(0, current)
    .filter((message) => BigInt(String(message.seq)) > BigInt(bundle.contextThroughSeq || '0'));
  const lastUser = history.findLast((message) => message.role === 'user');
  const lastAnswer = history.findLast((message) => message.role === 'assistant');
  const available = offeredTools(groups, ports, meta.supportsTools)
    .filter((tool) => !previousQuestion || tool.name !== 'ask_user')
    .filter((tool) => !ports.draftDocument || tool.name !== 'create_document');
  const attachments = bundle.messages[current]?.attachments;
  const requireDraft =
    !meta.researchMode &&
    !(Array.isArray(attachments) && attachments.length) &&
    available.some((tool) => tool.name === 'draft_document') &&
    ((!bundle.tools.length &&
      requestsDocumentDraft(
        prompt,
        String(lastUser?.content ?? ''),
        String(lastAnswer?.content ?? ''),
      )) ||
      (bundle.tools.length === 1 && choseDocumentFormat(prompt, clarification?.answers ?? [])));
  const tools = requireDraft
    ? available.filter((tool) => tool.name === 'draft_document')
    : available;
  return { tools, requireDraft, previousQuestion, skipped, prompt };
}
