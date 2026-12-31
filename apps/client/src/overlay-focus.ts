import { useEffect, type ComponentRef, type RefObject } from 'react';
import { Platform, type View } from 'react-native';

// React Native Web renders active Modals in portals after the application
// root. A sheet opened from the drawer owns keyboard input until dismissed.
export function ownsKeyboard(node: HTMLElement) {
  const layers = document.querySelectorAll('[role="dialog"][aria-modal="true"]');
  return !layers.length || layers[layers.length - 1]?.contains(node);
}

export function focusableItems(node: HTMLElement) {
  const items = node.querySelectorAll<HTMLElement>(
    'a[href],button,input,textarea,select,[tabindex],[contenteditable="true"]',
  );
  return Array.from(items).filter(
    (item) =>
      item.tabIndex >= 0 &&
      !item.matches(':disabled,[aria-disabled="true"]') &&
      !item.closest('[inert],[aria-hidden="true"]') &&
      item.getClientRects().length > 0 &&
      getComputedStyle(item).visibility !== 'hidden',
  );
}

export function usePanelFocus(ref: RefObject<ComponentRef<typeof View> | null>, open: boolean) {
  useEffect(() => {
    if (!open || Platform.OS !== 'web') return;
    const node = () => ref.current as unknown as HTMLElement | null;
    // Let the native Modal portal remember its opener before moving focus
    // from the backdrop. Respect fields that already requested focus.
    const frame = requestAnimationFrame(() => {
      const panel = node();
      if (!panel || !ownsKeyboard(panel) || panel.contains(document.activeElement)) return;
      focusableItems(panel)[0]?.focus({ preventScroll: true });
    });
    const cycle = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' || event.defaultPrevented) return;
      const panel = node();
      if (!panel || !ownsKeyboard(panel)) return;
      const items = focusableItems(panel);
      if (!items.length) return;
      const active = document.activeElement;
      if (active && panel.contains(active) && active !== (event.shiftKey ? items[0] : items.at(-1)))
        return;
      event.preventDefault();
      const next = event.shiftKey ? items.at(-1) : items[0];
      next?.focus();
    };
    document.addEventListener('keydown', cycle);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('keydown', cycle);
    };
  }, [open, ref]);
}
