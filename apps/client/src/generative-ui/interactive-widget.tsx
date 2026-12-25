import { WidgetCard } from './card';
import { useCallback, useLayoutEffect, useMemo, useReducer, useRef } from 'react';
import { validateWidget, type WidgetNode, type WidgetSpec } from '@ai-chat/contracts';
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

export function InteractiveWidget({
  spec,
  ownerId,
  storageSlot,
  actionScope,
}: InteractiveWidgetProps) {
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
      <Copy translate={false}>{[spec.title, spec.summary].filter(Boolean).join('\n\n')}</Copy>
    );
  return (
    <WidgetCard title={spec.title} summary={spec.summary} testID="generative-ui-interactive">
      {groups.get('')?.map((node) => (
        <WidgetBlock
          key={node.id}
          node={node}
          section={node.type === 'group' && node.label === spec.title}
          groups={groups}
          fields={fields}
          values={values}
          events={state.events}
          resetRevision={state.resetRevision}
          actionScope={actionScope}
          dispatch={dispatch}
        />
      ))}
    </WidgetCard>
  );
}
