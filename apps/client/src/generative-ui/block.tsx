import { useCallback } from 'react';
import { StyleSheet, Switch, View } from 'react-native';
import { Text } from '../typography';
import {
  evaluateWidget,
  markdownTable,
  type WidgetField,
  type WidgetNode,
  type WidgetValue,
  type WidgetValues,
} from '@ai-chat/contracts';
import { Markdown } from '../markdown';
import { useTheme } from '../theme';
import { ui } from '../ui-tokens';
import { Button } from '../ui';
import { WidgetChart } from './charts/chart';
import { WidgetContent } from './content';
import { WidgetCheckbox } from './controls/checkbox';
import { WidgetChoice } from './controls/choice';
import { WidgetDateInput } from './controls/date-input';
import { WidgetNumberInput } from './controls/number-input';
import { WidgetSelectInput } from './controls/select-input';
import { WidgetSlider } from './controls/slider';
import { WidgetTextInput } from './controls/text-input';
import { WidgetGroupLayout } from './group-layout';
import { WidgetKeyValue } from './key-value';
import { WidgetRepeatStatus } from './repeat-status';
import { WidgetSections } from './sections';
import { visibleWidgetNode, widgetRows, widgetSubmission, type WidgetEvent } from './state';
import { WidgetAction, type WidgetActionScope } from './widget-action';
import { WidgetTimeline } from './timeline';

interface BlockProps {
  node: WidgetNode;
  groups: ReadonlyMap<string, readonly WidgetNode[]>;
  fields: ReadonlyMap<string, WidgetField>;
  values: WidgetValues;
  events: readonly string[];
  resetRevision: number;
  actionScope?: WidgetActionScope;
  section?: boolean;
  dispatch: (event: WidgetEvent) => void;
}

function display(value: WidgetValue | undefined, suffix?: string) {
  return value === undefined
    ? '—'
    : `${typeof value === 'number' ? Number(value.toPrecision(8)) : value}${suffix?.trim() ? ` ${suffix.trim()}` : ''}`;
}

export function WidgetBlock({
  node,
  groups,
  fields,
  values,
  events,
  resetRevision,
  actionScope,
  section,
  dispatch,
}: BlockProps) {
  const { colors } = useTheme();
  const changeValue = useCallback(
    (value: number | string) => dispatch({ nodeId: node.id, value, resetRevision }),
    [dispatch, node.id, resetRevision],
  );
  const changeBoolean = useCallback(
    (value: boolean) => dispatch({ nodeId: node.id, value }),
    [dispatch, node.id],
  );
  const press = useCallback(() => dispatch({ nodeId: node.id }), [dispatch, node.id]);
  const textColor = { color: colors.text };
  if (!visibleWidgetNode(node, values)) return null;
  const childrenWith = (childValues: WidgetValues, navigation = false) =>
    (groups.get(node.id) ?? [])
      .filter((child) => visibleWidgetNode(child, childValues))
      .map((child) => ({
        id: child.id,
        label: child.type === 'group' ? child.label : undefined,
        content: (
          <WidgetBlock
            key={child.id}
            node={child}
            groups={groups}
            fields={fields}
            values={childValues}
            events={events}
            resetRevision={resetRevision}
            actionScope={actionScope}
            section={navigation}
            dispatch={dispatch}
          />
        ),
      }));

  switch (node.type) {
    case 'group': {
      const navigation =
        node.layout === 'tabs' || node.layout === 'accordion' ? node.layout : undefined;
      const children = childrenWith(values, !!navigation);
      // Static explainers use the same persisted schema as interactive tabs.
      const explainer =
        navigation === 'tabs' &&
        section &&
        fields.size === 0 &&
        groups.get(node.id)?.every((panel) => {
          const body = groups.get(panel.id);
          return !panel.when && body?.length === 1 && body[0]?.type === 'text' && !body[0].when;
        });
      return (
        <WidgetGroupLayout
          id={node.id}
          label={section ? undefined : node.label}
          layout={node.layout === 'columns' ? 'columns' : 'stack'}
        >
          {navigation && node.label ? (
            <WidgetSections
              label={node.label}
              mode={explainer ? 'explainer' : navigation}
              panels={children.flatMap(({ id, label, content }) =>
                label ? [{ id, label, content }] : [],
              )}
            />
          ) : (
            children.map(({ content }) => content)
          )}
        </WidgetGroupLayout>
      );
    }
    case 'repeat': {
      const rows = widgetRows(node, values);
      return (
        <WidgetGroupLayout id={node.id} label={node.label}>
          {rows.map((row) => (
            <WidgetGroupLayout key={row.id} id={row.id} label={row.label}>
              {childrenWith(row.bindings).map(({ content }) => content)}
            </WidgetGroupLayout>
          ))}
          <WidgetRepeatStatus empty={rows.length === 0} />
        </WidgetGroupLayout>
      );
    }
    case 'text':
    case 'rich_text':
    case 'list':
    case 'divider':
    case 'badge':
      return <WidgetContent node={node} />;
    case 'data_table': {
      const rows = node.rows.map((row) =>
        row.map((cell) =>
          typeof cell === 'string' ? cell : display(evaluateWidget(cell, values)),
        ),
      );
      return (
        <View style={styles.control}>
          <Text accessibilityRole="header" style={[styles.label, textColor]}>
            {node.label}
          </Text>
          <Markdown
            text={markdownTable(node.headers, rows)}
            tableLabel={node.label}
            generatedTable
          />
        </View>
      );
    }
    case 'key_value': {
      const pairs = node.items.map(({ label, value }) => ({
        label,
        value: typeof value === 'string' ? value : display(evaluateWidget(value, values)),
      }));
      return <WidgetKeyValue label={node.label} pairs={pairs} />;
    }
    case 'timeline': {
      const current = node.current && evaluateWidget(node.current, values);
      return (
        <WidgetTimeline node={node} current={typeof current === 'number' ? current : undefined} />
      );
    }
    case 'slider': {
      const field = fields.get(node.key);
      const value = values.get(node.key);
      if (field?.type !== 'number' || typeof value !== 'number') return null;
      return (
        <View style={styles.control}>
          <View style={styles.toggle}>
            <Text style={[styles.label, textColor]}>{node.label}</Text>
            <Text style={[styles.readout, { color: colors.text, backgroundColor: colors.control }]}>
              {display(value)}
            </Text>
          </View>
          <WidgetSlider
            label={node.label}
            min={field.min}
            max={field.max}
            step={node.step ?? 1}
            value={value}
            onChange={changeValue}
          />
        </View>
      );
    }
    case 'number_input': {
      const field = fields.get(node.key);
      const value = values.get(node.key);
      if (field?.type !== 'number' || typeof value !== 'number') return null;
      return (
        <WidgetNumberInput
          key={resetRevision}
          label={node.label}
          min={field.min}
          max={field.max}
          value={value}
          onChange={changeValue}
        />
      );
    }
    case 'text_input': {
      const field = fields.get(node.key);
      const value = values.get(node.key);
      if (field?.type !== 'text' || typeof value !== 'string') return null;
      return (
        <WidgetTextInput
          key={resetRevision}
          label={node.label}
          value={value}
          maxLength={field.maxLength}
          multiline={field.multiline}
          onChange={changeValue}
        />
      );
    }
    case 'date_input': {
      const field = fields.get(node.key);
      const value = values.get(node.key);
      if (field?.type !== 'date' || typeof value !== 'string') return null;
      return (
        <WidgetDateInput
          key={resetRevision}
          label={node.label}
          value={value}
          min={field.min}
          max={field.max}
          onChange={changeValue}
        />
      );
    }
    case 'choice': {
      const field = fields.get(node.key);
      const value = values.get(node.key);
      if (field?.type !== 'choice' || typeof value !== 'number') return null;
      const Choice = node.appearance === 'select' ? WidgetSelectInput : WidgetChoice;
      return (
        <Choice
          key={resetRevision}
          label={node.label}
          options={field.options}
          value={value}
          onChange={changeValue}
        />
      );
    }
    case 'toggle': {
      const checked = values.get(node.key) === true;
      if (node.appearance === 'checkbox')
        return <WidgetCheckbox label={node.label} checked={checked} onChange={changeBoolean} />;
      return (
        <View style={styles.toggle}>
          <Text style={[styles.label, textColor]}>{node.label}</Text>
          <Switch accessibilityLabel={node.label} value={checked} onValueChange={changeBoolean} />
        </View>
      );
    }
    case 'metric':
      return (
        <View style={[styles.result, { backgroundColor: colors.raised }]}>
          <Text style={{ color: colors.muted }}>{node.label}</Text>
          <Text style={[styles.metric, textColor]} testID={`widget-value-${node.id}`}>
            {display(evaluateWidget(node.value, values), node.suffix)}
          </Text>
        </View>
      );
    case 'progress': {
      const current = evaluateWidget(node.value, values);
      if (typeof current !== 'number') return <Text style={textColor}>{`${node.label}: —`}</Text>;
      const value = Math.max(0, Math.min(node.max, current));
      return (
        <View
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel={node.label}
          aria-valuemin={0}
          aria-valuemax={node.max}
          aria-valuenow={value}
          style={styles.control}
        >
          <Text style={textColor}>{`${node.label}: ${display(value)} / ${display(node.max)}`}</Text>
          <View style={[styles.progress, { backgroundColor: colors.border }]}>
            <View
              style={[
                styles.progress,
                { backgroundColor: colors.accent, width: `${(value / node.max) * 100}%` },
              ]}
            />
          </View>
        </View>
      );
    }
    case 'chart': {
      const points = node.points.map((point) => {
        const value = evaluateWidget(point.value, values);
        const x = point.x && evaluateWidget(point.x, values);
        return {
          label: point.label,
          row: point.row,
          value: typeof value === 'number' ? value : undefined,
          x: typeof x === 'number' ? x : undefined,
        };
      });
      return <WidgetChart label={node.label} mode={node.style} points={points} />;
    }
    case 'button':
    case 'reset':
      return (
        <Button
          secondary
          label={node.label}
          disabled={
            node.type === 'button' &&
            !!node.enabled &&
            evaluateWidget(node.enabled, values) !== true
          }
          onPress={press}
        >
          <Text style={textColor}>{node.label}</Text>
        </Button>
      );
    case 'submit':
      return (
        <WidgetAction
          key={resetRevision}
          node={node}
          scope={actionScope}
          text={widgetSubmission(node, fields, values)}
        />
      );
    case 'create_mail_draft':
      return <WidgetAction node={node} scope={actionScope} />;
    case 'log':
      return (
        <View style={styles.control}>
          <Text accessibilityRole="header" style={[styles.label, textColor]}>
            {node.label}
          </Text>
          {events.map((message, index) => (
            <Text key={index} style={textColor}>
              {message}
            </Text>
          ))}
        </View>
      );
  }
}

const styles = StyleSheet.create({
  control: { gap: 3 },
  toggle: { gap: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  label: { fontWeight: '500', flexShrink: 1, fontSize: ui.type.label },
  readout: {
    borderRadius: ui.radius.pill,
    paddingVertical: 4,
    paddingHorizontal: 12,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  result: { gap: 4, borderRadius: ui.radius.row, padding: ui.gap.medium, minWidth: 0 },
  metric: { fontSize: 26, letterSpacing: -0.6, fontVariant: ['tabular-nums'], fontWeight: '600' },
  progress: { height: 6, borderRadius: 3 },
});
