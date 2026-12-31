import type { ToolName } from '@ai-chat/contracts';
import { View } from 'react-native';
import { ActivityLabel } from './fool-spinner';
import { ActivityIcon } from './activity-icon';
import { toolActivityLabel } from './action-copy';
import { useLocale } from './locale';
import { Text } from './locale-ui';
import { useTheme } from './theme';
import type { ToolCall } from './types';

export function ToolActivity({ tool }: { tool: ToolCall }) {
  const { colors: c } = useTheme();
  const { language } = useLocale();
  const ru = language === 'ru';
  const name = tool.name as ToolName;
  const title = toolActivityLabel(name, language);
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
