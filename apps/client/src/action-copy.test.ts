import { expect, it } from 'vitest';
import {
  approvalErrorMessage,
  approvalField,
  approvalTime,
  approvalTitle,
  approvalValue,
  editFieldLabel,
  runErrorMessage,
  toolActivityLabel,
} from './action-copy';

it('names each proposed write in both languages and keeps English editing labels stable', () => {
  for (const action of ['send_mail', 'create_mail_draft', 'create_calendar_event', 'update_calendar_event'] as const) {
    expect(approvalTitle(action, 'en')).toMatch(/^Review (?!action)/);
    expect(approvalTitle(action, 'ru')).toMatch(/^Проверьте (?!действие)/);
    expect(toolActivityLabel(action, 'ru')).not.toMatch(/[a-z_]/);
  }
  expect(approvalField('bcc', 'ru')).toBe('Скрытая копия');
  expect(approvalField('body_text', 'ru')).toBe('Текст письма');
  expect(editFieldLabel('start', 'en')).toBe('Edit start');
  expect(editFieldLabel('title', 'en')).toBe('Edit title');
  expect(editFieldLabel('to', 'ru')).toBe('Изменить поле «Кому»');
});

it('translates only service policy values, never matching user content', () => {
  for (const key of ['subject', 'body_text', 'title', 'description', 'google_account'])
    expect(approvalValue(key, 'All attendees', 'ru', 'UTC')).toBe('All attendees');
  expect(approvalValue('notifications', 'All attendees', 'ru', 'UTC')).toBe('Все участники');
  expect(approvalValue('reminders', 'Calendar defaults', 'ru', 'UTC')).toBe('По настройкам календаря');
  expect(approvalValue('to', [{ name: 'Review', address: 'demo@example.com' }], 'ru', 'UTC'))
    .toBe('Review <demo@example.com>');
  expect(approvalValue('to', [], 'en', 'UTC')).toBe('—');
});

it('renders the same instant in the event zone and the selected language', () => {
  const instant = '2026-07-14T22:30:00Z';
  const zone = 'Europe/Warsaw';
  const ru = approvalValue('start', instant, 'ru', zone);
  expect(ru).toMatch(/15 июля 2026.*00:30:00.*Europe\/Warsaw/);
  expect(approvalTime(instant, 'en', zone)).toMatch(/July 15, 2026.*Europe\/Warsaw/);
  expect(approvalTime(instant, 'en', 'UTC')).toMatch(/July 14, 2026.*UTC/);
  expect(approvalTime(instant, 'ru', 'Not/AZone')).toContain(instant);
  expect(approvalTime('bad date', 'en', zone)).toBe('bad date');
});

it('explains recovery without exposing raw error codes or implying a safe resend', () => {
  expect(runErrorMessage('TOOL_OUTCOME_UNKNOWN', 'ru')).toContain('проверьте его в сервисе');
  expect(runErrorMessage('CONTEXT_LIMIT', 'en')).toContain('Shorten');
  expect(runErrorMessage('PROVIDER_RATE_LIMIT', 'ru')).toContain('Повторите попытку позже');
  expect(approvalErrorMessage('APPROVAL_EXPIRED', 'ru')).toMatch(/Срок подтверждения/);
  for (const code of ['UNRECOGNIZED_INTERNAL_CODE', 'constructor', '__proto__'])
    expect(runErrorMessage(code, 'ru')).not.toMatch(/[a-z_]/i);
});
