import { useCallback, useLayoutEffect, useMemo, useReducer, useRef } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { validateWidget, type WidgetNode, type WidgetSpec } from '@ai-chat/contracts';
import { useTheme } from '../theme';
import { Copy } from '../ui';
import { WidgetBlock } from './block';
import { restoreWidget, saveWidget } from './persistence';
import type { WidgetActionScope } from './widget-action';
import {
  initialWidgetState,
  updateWidget,
  widgetValues,
  type WidgetEvent,
  type WidgetState,
} from './state';

interface InteractiveWidgetProps {
  spec: WidgetSpec;
  ownerId?: string;
  storageSlot?: string;
  actionScope?: WidgetActionScope;
}

const headingProps = Platform.select({ web: { 'aria-level': 2 } });

export function InteractiveWidget({ spec, ownerId, storageSlot, actionScope }: InteractiveWidgetProps) {
  const { colors } = useTheme();
  const valid = useMemo(() => validateWidget(spec), [spec]);
  const reducer = useCallback(
    (state: WidgetState, event: WidgetEvent) => updateWidget(spec, state, event),
    [spec],
  );
  const [state, dispatch] = useReducer(reducer, spec, (initial) =>
    valid && ownerId && storageSlot
      ? restoreWidget(ownerId, storageSlot, initial)
      : initialWidgetState(initial),
  );
  const previous = useRef(state.values);
  useLayoutEffect(() => {
    const before = previous.current;
    if (before === state.values) return;
    previous.current = state.values;
    if (
      valid &&
      ownerId &&
      storageSlot &&
      [...state.values].some(
        ([key, value]) => typeof value !== 'string' && !Object.is(value, before.get(key)),
      )
    )
      saveWidget(ownerId, storageSlot, state.values);
  }, [valid, ownerId, storageSlot, state.values]);
  const values = useMemo(() => widgetValues(spec, state), [spec, state]);
  const fields = useMemo(() => new Map(spec.state.map((field) => [field.key, field])), [spec]);
  const groups = useMemo(() => {
    const groups = new Map<string, WidgetNode[]>();
    for (const node of spec.nodes) {
      const parent = node.parent ?? '';
      const children = groups.get(parent);
      if (children) children.push(node);
      else groups.set(parent, [node]);
    }
    return groups;
  }, [spec]);
  if (!valid)
    return (
      <Copy small muted>
        Interactive block unavailable.
      </Copy>
    );
  return (
    <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <Text
        accessibilityRole="header"
        {...headingProps}
        style={[styles.title, { color: colors.text }]}
      >
        {spec.title}
      </Text>
      <Text style={{ color: colors.muted }}>{spec.summary}</Text>
      {groups.get('')?.map((node) => (
        <WidgetBlock
          key={node.id}
          node={node}
          groups={groups}
          fields={fields}
          values={values}
          events={state.events}
          resetRevision={state.resetRevision}
          actionScope={actionScope}
          dispatch={dispatch}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: 14, gap: 12, borderWidth: StyleSheet.hairlineWidth, borderRadius: 12 },
  title: { fontSize: 17, fontWeight: '700' },
});
