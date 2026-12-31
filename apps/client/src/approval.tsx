import { approvalFields, revisedArguments } from '@ai-chat/contracts';
import { Text } from './locale-ui';
import { useLocale } from './locale';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import type { Approval } from './types';
import { api, ApiError, json } from './api';
import {
  approvalErrorMessage,
  approvalField,
  approvalTime,
  approvalTitle,
  approvalValue,
  editFieldLabel,
} from './action-copy';
import { Button, Copy, ErrorNotice, Panel, Field } from './ui';
import { useTheme } from './theme';
export function ApprovalCard({ approval, timezone = 'UTC' }: { approval: Approval; timezone?: string }) {
  const cache = useQueryClient();
  const { colors: c } = useTheme();
  const { language } = useLocale();
  const preview = approval.structured_preview ?? {};
  const eventZone = typeof preview.timezone === 'string' ? preview.timezone : timezone;
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [initialFields, setInitialFields] = useState<Record<string, string>>({});
  const [error, setError] = useState<unknown>(null);
  const expires = Date.parse(approval.expires_at);
  const [now, setNow] = useState(Date.now);
  const pending = approval.status === 'pending';
  const expired = approval.status === 'expired' || (pending && !(expires > now));
  useEffect(() => {
    if (!pending || expired) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.max(0, expires - Date.now()));
    return () => clearTimeout(timer);
  }, [pending, expired, expires, now]);
  function edit() {
    const initial = approvalFields(
      approval.tool_name,
      approval.arguments ?? {},
      approval.structured_preview,
    );
    setInitialFields(initial);
    setFields(initial);
    setEditing(true);
  }
  async function revise() {
    if (!pending || busy || !(expires > Date.now())) return;
    setBusy(true);
    setError(null);
    try {
      const args = revisedArguments(approval.arguments ?? {}, initialFields, fields);
      await api(
        `/v1/approvals/${approval.id}/revise`,
        json('POST', { args_hash: approval.args_hash, arguments: args }),
      );
      setEditing(false);
      await cache.invalidateQueries({ queryKey: ['run', approval.run_id] });
    } catch (e) {
      setError(e);
      void cache.invalidateQueries({ queryKey: ['run', approval.run_id] });
    } finally {
      setBusy(false);
    }
  }
  async function decide(decision: 'approve' | 'reject') {
    if (!pending || busy || !(expires > Date.now())) return;
    setBusy(true);
    setError(null);
    try {
      await api(
        `/v1/approvals/${approval.id}/decision`,
        json('POST', { decision, args_hash: approval.args_hash }),
      );
      await cache.invalidateQueries({ queryKey: ['run', approval.run_id] });
    } catch (e) {
      setError(e);
      void cache.invalidateQueries({ queryKey: ['run', approval.run_id] });
    } finally {
      setBusy(false);
    }
  }
  return (
    <Panel>
      <Text translate={false} style={{ color: c.text, fontWeight: '600', fontSize: 16 }}>
        {approvalTitle(approval.tool_name, language)}
      </Text>
      {Object.entries(preview)
        .filter(([key]) => key !== 'kind')
        .map(([key, value]) => (
          <View key={key} style={{ gap: 3 }}>
            <Copy small muted translate={false}>
              {approvalField(key, language)}
            </Copy>
            <Copy translate={false}>{approvalValue(key, value, language, eventZone)}</Copy>
          </View>
        ))}
      {(pending || expired) && (
        <Copy small muted>
          {expired
            ? 'Expired — ask the agent to prepare a new action.'
            : `Expires ${approvalTime(approval.expires_at, language, timezone)}`}
        </Copy>
      )}
      {editing && pending && !expired && (
        <View style={{ gap: 10 }}>
          {Object.entries(fields)
            .filter(([key]) => !['event_id', 'expected_etag'].includes(key))
            .map(([key, value]) => (
              <View key={key}>
                <Copy small translate={false}>{approvalField(key, language)}</Copy>
                <Field
                  accessibilityLabel={editFieldLabel(key, language)}
                  editable={!busy}
                  multiline={['body_text', 'description'].includes(key)}
                  value={value}
                  onChangeText={(text) => setFields({ ...fields, [key]: text })}
                />
              </View>
            ))}
          <Button disabled={busy} onPress={() => void revise()}>
            Save revised proposal
          </Button>
          <Button disabled={busy} secondary onPress={() => setEditing(false)}>
            Cancel editing
          </Button>
          <Copy small muted>
            Saving cancels the old approval. Review and confirm the new preview separately.
          </Copy>
        </View>
      )}
      {!!error && <ErrorNotice error={approvalErrorMessage(error instanceof ApiError ? error.code : '', language)} />}
      {pending && !expired && !editing ? (
        <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
          <Button disabled={busy} secondary onPress={edit}>
            Edit proposal
          </Button>
          <Button disabled={busy} onPress={() => void decide('approve')}>
            Confirm action
          </Button>
          <Button disabled={busy} secondary onPress={() => void decide('reject')}>
            Reject
          </Button>
        </View>
      ) : !pending && !expired && (
        <Copy small>{approval.status}</Copy>
      )}
    </Panel>
  );
}
