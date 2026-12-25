// Only constrain an unambiguous creation request or a format choice in the
// immediately preceding document exchange. The model still writes the blocks.
const creation = /^(?:(?:пожалуйста|please)[, ]+)?(?:создай(?:те)?|сделай(?:те)?|подготовь(?:те)?|оформи(?:те)?|сохрани(?:те)?|напиши(?:те)?|create|make|prepare|write|export|save)\s/iu;
const format = /(?:^|[^\p{L}\p{N}])(?:word|docx|pdf|ворд|пдф)(?![\p{L}\p{N}])/iu;
const file = /(?:^|\s)(?:файл|документ|file|document)(?![\p{L}\p{N}])/iu;
const formatReply = /^(?:(?:да|yes)[, ]+)?(?:в |in )?(?:word|docx|pdf|ворд|пдф)(?:$|[,.!\s])/iu;

const otherTask = /[?]|(?:^|\s)(?:about|про|о|из|from)\s+(?:word|pdf|docx)(?![\p{L}\p{N}])|(?:^|\s)(?:не|вместо|not|instead|without|или|or|поищи|найди|search|email|отправь|код|скрипт|code|script)(?:\s|$)/iu;

export function requestsDocumentDraft(prompt: string, previousUser = '', previousAnswer = '') {
  const text = prompt.trim();
  if (!text || otherTask.test(text)) return false;
  if (creation.test(text) && format.test(text)) {
    return file.test(text) || /(?:^|\s)(?:в|in|as|to|формате)\s+(?:word|docx|pdf|ворд|пдф)(?![\p{L}\p{N}])/iu.test(text)
      || /(?:^|\s)(?:docx|pdf)(?![\p{L}\p{N}])/iu.test(text);
  }
  return formatReply.test(text) && creation.test(previousUser.trim()) &&
    (file.test(previousUser) || format.test(previousUser)) && format.test(previousAnswer);
}

export function choseDocumentFormat(prompt: string, answers: { selected?: string; custom_text?: string }[]) {
  return creation.test(prompt.trim()) && file.test(prompt) && !otherTask.test(prompt) &&
    answers.some(({ selected, custom_text }) => formatReply.test((selected ?? custom_text ?? '').trim()));
}
