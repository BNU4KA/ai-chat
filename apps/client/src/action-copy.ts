import type { ToolName } from '@ai-chat/contracts';
import type { LanguageChoice } from './locale-core';

type Language = Exclude<LanguageChoice, 'auto'>;
type Copy = [en: string, ru: string];
const localize = (copy: Copy, language: Language) => copy[language === 'ru' ? 1 : 0];

const tools: Record<ToolName, { activity: Copy; review?: Copy }> = {
  ask_user: { activity: ['Question', 'Вопрос'] },
  search_web: { activity: ['Web search', 'Поиск в интернете'] },
  read_web_page: { activity: ['Reading page', 'Чтение страницы'] },
  list_files: { activity: ['Files', 'Список файлов'] },
  read_file: { activity: ['Reading file', 'Чтение файла'] },
  search_files: { activity: ['File search', 'Поиск по файлам'] },
  list_project_documents: { activity: ['Project documents', 'Документы проекта'] },
  read_project_document: { activity: ['Reading document', 'Чтение документа'] },
  search_mail: { activity: ['Email search', 'Поиск в почте'] },
  read_mail: { activity: ['Reading email', 'Чтение письма'] },
  create_mail_draft: {
    activity: ['Email draft', 'Черновик письма'],
    review: ['Review Gmail draft', 'Проверьте черновик Gmail'],
  },
  send_mail: {
    activity: ['Send email', 'Отправка письма'],
    review: ['Review email before sending', 'Проверьте письмо перед отправкой'],
  },
  list_calendar_events: { activity: ['Calendar events', 'События календаря'] },
  get_calendar_availability: { activity: ['Calendar availability', 'Свободное время'] },
  create_calendar_event: {
    activity: ['Create event', 'Создание события'],
    review: ['Review new calendar event', 'Проверьте новое событие календаря'],
  },
  update_calendar_event: {
    activity: ['Update event', 'Изменение события'],
    review: ['Review calendar changes', 'Проверьте изменения события'],
  },
  switch_model: { activity: ['Model change', 'Смена модели'] },
  generate_image: { activity: ['Image generation', 'Создание изображения'] },
  edit_image: { activity: ['Image edit', 'Изменение изображения'] },
  create_document: { activity: ['New document', 'Создание документа'] },
  draft_document: { activity: ['Document draft', 'Черновик документа'] },
  edit_document: { activity: ['Document edit', 'Изменение документа'] },
};

export function toolActivityLabel(name: ToolName, language: Language) {
  return localize(tools[name].activity, language);
}

export function approvalTitle(name: string, language: Language) {
  return localize(tools[name as ToolName]?.review ?? ['Review action', 'Проверьте действие'], language);
}

const fields: Record<string, Copy> = {
  google_account: ['Google account', 'Аккаунт Google'],
  to: ['To', 'Кому'],
  cc: ['Cc', 'Копия'],
  bcc: ['Bcc', 'Скрытая копия'],
  subject: ['Subject', 'Тема'],
  body_text: ['Body text', 'Текст письма'],
  calendar: ['Calendar', 'Календарь'],
  title: ['Title', 'Название'],
  start: ['Start', 'Начало'],
  end: ['End', 'Окончание'],
  timezone: ['Time zone', 'Часовой пояс'],
  attendees: ['Attendees', 'Участники'],
  description: ['Description', 'Описание'],
  notifications: ['Notifications', 'Уведомления'],
  reminders: ['Reminders', 'Напоминания'],
  event_id: ['Event ID', 'Идентификатор события'],
  expected_etag: ['Event version', 'Версия события'],
};

export function approvalField(key: string, language: Language) {
  return Object.hasOwn(fields, key) ? localize(fields[key]!, language) : key.replaceAll('_', ' ');
}

export function editFieldLabel(key: string, language: Language) {
  const name = approvalField(key, language);
  return language === 'ru' ? `Изменить поле «${name}»` : `Edit ${name.toLowerCase()}`;
}

export function approvalTime(value: string, language: Language, timeZone: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return value;
  try {
    const formatted = new Intl.DateTimeFormat(language, {
      timeZone, year: 'numeric', month: 'long', day: 'numeric',
      hour: '2-digit', minute: '2-digit', second: '2-digit', timeZoneName: 'short',
    }).format(date);
    return formatted.includes(timeZone) ? formatted : `${formatted} (${timeZone})`;
  } catch {
    // Preserve the supplied instant if the device cannot format this zone.
    return `${value} (${timeZone})`;
  }
}

// Only server-defined policy values are localizable. Never pass an address,
// event title, subject or message body through the UI translation dictionary.
const policies: Record<string, Record<string, Copy>> = {
  calendar: { primary: ['Primary calendar', 'Основной календарь'] },
  notifications: {
    'All affected attendees': ['All affected attendees', 'Все затронутые участники'],
    'All attendees': ['All attendees', 'Все участники'],
    None: ['None', 'Нет'],
  },
  reminders: {
    'Calendar defaults': ['Calendar defaults', 'По настройкам календаря'],
    'Existing reminders unchanged': ['Existing reminders unchanged', 'Без изменений'],
  },
};

export function approvalValue(key: string, value: unknown, language: Language, timeZone: string): string {
  if (typeof value === 'string') {
    if (key === 'start' || key === 'end') return approvalTime(value, language, timeZone);
    const policy = Object.hasOwn(policies, key) ? policies[key] : undefined;
    if (policy && Object.hasOwn(policy, value)) return localize(policy[value]!, language);
  }
  if (Array.isArray(value))
    return value.map((recipient) => {
      if (!recipient || typeof recipient !== 'object' || !('address' in recipient))
        return typeof recipient === 'string' ? recipient : JSON.stringify(recipient);
      return recipient.name ? `${recipient.name} <${recipient.address}>` : String(recipient.address);
    }).join(', ') || '—';
  if (value && typeof value === 'object') return JSON.stringify(value, null, 2);
  return String(value ?? '');
}

const errors: Record<string, Copy> = {
  KEY_MISSING: ['Add an OpenRouter key in Settings.', 'Добавьте ключ OpenRouter в настройках.'],
  KEY_CHANGED: ['The OpenRouter key changed. Check it in Settings.', 'Ключ OpenRouter изменился. Проверьте его в настройках.'],
  KEY_INVALID: ['OpenRouter rejected the key. Check it in Settings.', 'OpenRouter отклонил ключ. Проверьте его в настройках.'],
  INSUFFICIENT_CREDITS: ['Check your OpenRouter balance before retrying.', 'Перед повторной попыткой проверьте баланс OpenRouter.'],
  MODEL_UNAVAILABLE: ['This model is unavailable. Choose another model.', 'Модель недоступна. Выберите другую.'],
  PROVIDER_RATE_LIMIT: ['The provider is limiting requests. Try again later.', 'Сервис ограничил частоту запросов. Повторите попытку позже.'],
  PROVIDER_ERROR: ['The model could not finish the response. Try again later.', 'Модель не смогла завершить ответ. Повторите попытку позже.'],
  CONTEXT_LIMIT: ['Shorten your message or review the conversation context.', 'Сократите сообщение или проверьте контекст разговора.'],
  BUDGET_PRICE_UNKNOWN: ['The model price is unknown. Choose a model with a known price.', 'Цена модели неизвестна. Выберите модель с указанной ценой.'],
  BUDGET_EXCEEDED: ['The estimated cost exceeds this chat’s budget. Review the budget or shorten the request.', 'Расчётная стоимость превышает бюджет чата. Проверьте бюджет или сократите запрос.'],
  RUN_LIMIT_REACHED: ['This task reached its limit. Split it into smaller requests.', 'Достигнут лимит задачи. Разделите её на несколько запросов.'],
  WORKER_INTERRUPTED: ['The task was interrupted. Check the latest response before retrying.', 'Задача прервана. Перед повтором проверьте последний ответ.'],
  ATTACHMENT_UNAVAILABLE: ['An attachment is unavailable. Check the files in this chat.', 'Вложение недоступно. Проверьте файлы в чате.'],
  INTEGRATION_REAUTH_REQUIRED: ['Reconnect the Google service in Settings.', 'Повторно подключите сервис Google в настройках.'],
  APPROVAL_EXPIRED: ['The confirmation expired. Ask the agent to prepare a new action.', 'Срок подтверждения истёк. Попросите агента подготовить действие заново.'],
  APPROVAL_ALREADY_DECIDED: ['This proposal has changed. Check its current status.', 'Предложение изменилось. Проверьте его текущий статус.'],
  EVENT_CHANGED: ['The event changed. Ask the agent to check it again.', 'Событие изменилось. Попросите агента проверить его заново.'],
  VALIDATION_ERROR: ['Check the supplied details and try again.', 'Проверьте данные и повторите попытку.'],
  TOOL_OUTCOME_UNKNOWN: ['The outcome is unknown. Check the service before trying again.', 'Результат неизвестен. Перед повторной попыткой проверьте его в сервисе.'],
};

export function runErrorMessage(code: string, language: Language) {
  return localize(Object.hasOwn(errors, code) ? errors[code]! : [
    'The task could not finish. Check its latest status before retrying.',
    'Не удалось завершить задачу. Перед повтором проверьте её последний статус.',
  ], language);
}

export function approvalErrorMessage(code: string, language: Language) {
  return Object.hasOwn(errors, code) ? runErrorMessage(code, language) : localize([
    'Could not verify this action. Check its status before trying again.',
    'Не удалось проверить действие. Перед повтором уточните его статус.',
  ], language);
}
