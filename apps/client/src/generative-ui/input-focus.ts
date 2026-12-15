import { createContext, useCallback, useContext, useId, useLayoutEffect } from 'react';
import { WidgetPanelVisibility } from './panel-visibility';

export const FocusedWidgetInputs = createContext<Set<string> | null>(null);

export function useWidgetInputFocus(active?: boolean) {
  const inputs = useContext(FocusedWidgetInputs);
  const visible = useContext(WidgetPanelVisibility);
  const id = useId();
  const focus = useCallback(() => {
    if (visible) inputs?.add(id);
  }, [inputs, id, visible]);
  const blur = useCallback(() => {
    inputs?.delete(id);
  }, [inputs, id]);
  useLayoutEffect(() => {
    if (active) focus();
    return blur;
  }, [active, blur, focus]);
  return { focus, blur };
}
