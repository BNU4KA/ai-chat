import type { ToolName } from '@ai-chat/contracts';
import { View } from 'react-native';
import { ActivityLabel } from './fool-spinner';
import { ActivityIcon } from './activity-icon';
import { useLocale } from './locale';
import { Text } from './locale-ui';
import { useTheme } from './theme';
import type { ToolCall } from './types';

const labels: Record<ToolName, [string, string]> = {
  ask_user: ['Question', 'Вопрос'],
  search_web: ['Web search', 'Поиск в интернете'],
  read_web_page: ['Reading page', 'Чтение страницы'],
  list_files: ['Files', 'Список файлов'],
  read_file: ['Reading file', 'Чтение файла'],
  search_files: ['File search', 'Поиск по файлам'],
  list_project_documents: ['Project documents', 'Документы проекта'],
  read_project_document: ['Reading document', 'Чтение документа'],
  search_mail: ['Email search', 'Поиск в почте'],
  read_mail: ['Reading email', 'Чтение письма'],
  create_mail_draft: ['Email draft', 'Черновик письма'],
  send_mail: ['Send email', 'Отправка письма'],
  list_calendar_events: ['Calendar events', 'События календаря'],
  get_calendar_availability: ['Calendar availability', 'Свободное время'],
  create_calendar_event: ['Create event', 'Создание события'],
  update_calendar_event: ['Update event', 'Изменение события'],
  switch_model: ['Model change', 'Смена модели'],
  generate_image: ['Image generation', 'Создание изображения'],
  edit_image: ['Image edit', 'Изменение изображения'],
  create_document: ['New document', 'Создание документа'],
  draft_document: ['Document draft', 'Черновик документа'],
  edit_document: ['Document edit', 'Изменение документа'],
};

export function ToolActivity({ tool }: { tool: ToolCall }) {
  const { colors: c } = useTheme();
  const { language } = useLocale();
  const ru = language === 'ru';
  const name = tool.name as ToolName;
  const [en, localized] = labels[name];
  const title = ru ? localized : en;
  const { status } = tool;
  const failed = status === 'failed' || status === 'unknown';
  const done = status === 'succeeded';
  const waiting = status === 'waiting_input' || status === 'waiting_approval';
  const color = failed ? c.danger : waiting ? c.info : c.muted;
  const states: Record<string, string> = {
    waiting_approval: ru ? 'Нужно подтверждение' : 'Approval needed',
    failed: ru ? 'Ошибка' : 'Failed',
    unknown: ru ? 'Результат неизвестен' : 'Outcome unknown',
    cancelled: ru ? 'Отменено' : 'Cancelled',
    rejected: ru ? 'Отклонено' : 'Declined',
    proposed: ru ? 'В очереди' : 'Queued',
    pending: ru ? 'В очереди' : 'Queued',
  };
  const label =
    status === 'waiting_input'
      ? ru
        ? 'Жду вашего ответа'
        : 'Waiting for your answer'
      : states[status]
        ? title + ' · ' + states[status]
        : title + (status === 'executing' ? '…' : '');
  if (status === 'executing') {
    return (
      <View testID="tool-activity-pill" style={{ alignSelf: 'flex-start', maxWidth: '100%' }}>
        <ActivityLabel label={label} tool={name} />
      </View>
    );
  }
  return (
    <View style={{ alignSelf: 'flex-start', maxWidth: '100%', gap: 4 }}>
      <View
        testID="tool-activity-pill"
        accessible
        accessibilityLiveRegion="polite"
        accessibilityLabel={done ? label + (ru ? ' · Готово' : ' · Done') : label}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
      >
        <Text translate={false} style={{ flexShrink: 1, fontSize: 14, lineHeight: 22, color }}>
          {label}
        </Text>
        <ActivityIcon name={name} color={color} />
        {(done || failed) && (
          <ActivityIcon name={done ? 'check' : 'close'} size={13} color={color} />
        )}
      </View>
      {status === 'unknown' && (
        <Text style={{ fontSize: 12, color: c.danger }}>
          {ru
            ? 'Перед повторной попыткой проверьте результат в сервисе.'
            : 'Check the provider before trying again.'}
        </Text>
      )}
    </View>
  );
}
