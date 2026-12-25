// Only fast-path a single deliverable. Leave arbitrary subjects, data sources,
// code requests and follow-up work to the model with its full authorized tools.
const creation =
  /^(?:(?:пожалуйста|please)[, ]+)?(?:создай(?:те)?|сделай(?:те)?|подготовь(?:те)?|оформи(?:те)?|сохрани(?:те)?|напиши(?:те)?|create|make|prepare|write|export|save)\s+/iu;
const format = /(?:^|[^\p{L}\p{N}])(?:word|docx|pdf|ворд|пдф)(?![\p{L}\p{N}])/iu;
const formatReply =
  /^(?:(?:да|yes)[, ]+)?(?:в |in )?(?:word|docx|pdf|ворд|пдф)(?: \(\.(?:docx|pdf)\))?(?:, (?:краткий обзор|brief overview))?[.!]?$/iu;
const simpleDocument =
  /^(?:(?:a|an|the|краткий|short) )?(?:(?:report|essay|summary|document|file|конспект|отч[её]т|обзор|документ|файл|эссе) (?:в |in |as |to |в формате )?(?:a )?)?(?:word|docx|pdf|ворд|пдф)(?: (?:file|document|report|файл|документ))?[.!]?$/iu;

function standaloneRequest(prompt: string) {
  const text = prompt.trim();
  if (!creation.test(text)) return false;
  const target = text.replace(creation, '');
  return (
    simpleDocument.test(target) ||
    !/(?:^| )(?:and|or|using|from|mail|calendar|web|gmail|latest|из|на|по|также|отдельно|последн\p{L}*|письм\p{L}*|почт\p{L}*|календар\p{L}*)(?!\p{L})/iu.test(target) &&
    /^(?:(?:a|the) )?(?:file|document|файл|документ)(?: (?:об?|about) (?:[\p{L}-]{2,} ){0,5}[\p{L}-]{2,})?[.!]?$/iu.test(
      target,
    )
  );
}

export function requestsDocumentDraft(prompt: string, previousUser = '', previousAnswer = '') {
  const text = prompt.trim();
  if (creation.test(text)) return simpleDocument.test(text.replace(creation, ''));
  return formatReply.test(text) && standaloneRequest(previousUser) && format.test(previousAnswer);
}

export function choseDocumentFormat(
  prompt: string,
  answers: { selected?: string; custom_text?: string }[],
) {
  return (
    standaloneRequest(prompt) &&
    answers.length === 1 &&
    formatReply.test((answers[0]?.selected ?? answers[0]?.custom_text ?? '').trim())
  );
}
