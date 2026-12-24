import { ui } from '../ui-tokens';
import {
  useCallback,
  useLayoutEffect,
  useRef,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
} from 'react';
import { useTheme } from '../theme';
import type { TabNavigationProps } from './tab-navigation';

const row: CSSProperties = { display: 'flex', flexWrap: 'wrap', gap: 8 };
const button: CSSProperties = {
  minHeight: 44,
  maxWidth: '100%',
  overflowWrap: 'anywhere',
  border: '1px solid',
  borderRadius: ui.radius.pill,
  paddingInline: 10,
  fontFamily: 'system-ui, sans-serif',
  fontSize: ui.type.label,
  cursor: 'pointer',
};

export function WidgetTabNavigation({
  label,
  prefix,
  options,
  active,
  onSelect,
}: TabNavigationProps) {
  const { colors } = useTheme();
  const focused = useRef<{ element: HTMLElement; id: string } | null>(null);
  useLayoutEffect(() => {
    const tabPrefix = `${prefix}-tab-`;
    const panelPrefix = `${prefix}-panel-`;
    const remember = (event: FocusEvent) => {
      const target = event.target;
      if (!(target instanceof HTMLElement) || target === document.body) return;
      for (let element: HTMLElement | null = target; element; element = element.parentElement) {
        const match = element.id.startsWith(tabPrefix)
          ? tabPrefix
          : element.id.startsWith(panelPrefix)
            ? panelPrefix
            : undefined;
        if (match) {
          focused.current = { element: target, id: element.id.slice(match.length) };
          return;
        }
      }
      focused.current = null;
    };
    document.addEventListener('focusin', remember);
    return () => document.removeEventListener('focusin', remember);
  }, [prefix]);
  useLayoutEffect(() => {
    const previous = focused.current;
    if (
      !previous ||
      previous.element.isConnected ||
      options.some(({ id }) => id === previous.id) ||
      document.activeElement !== document.body
    )
      return;
    focused.current = null;
    document.getElementById(`${prefix}-tab-${active}`)?.focus();
  }, [active, options, prefix]);
  const select = useCallback(
    (event: MouseEvent<HTMLButtonElement>) => {
      const id = event.currentTarget.dataset.tabId;
      if (id) onSelect(id);
    },
    [onSelect],
  );
  const navigate = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      const buttons = Array.from(
        event.currentTarget.querySelectorAll<HTMLButtonElement>(':scope > button'),
      );
      const index = buttons.findIndex((tab) => tab === event.target);
      if (index < 0) return;
      let next: number;
      switch (event.key) {
        case 'ArrowLeft':
          next = (index + buttons.length - 1) % buttons.length;
          break;
        case 'ArrowRight':
          next = (index + 1) % buttons.length;
          break;
        case 'Home':
          next = 0;
          break;
        case 'End':
          next = buttons.length - 1;
          break;
        default:
          return;
      }
      const target = buttons[next];
      if (!target?.dataset.tabId) return;
      event.preventDefault();
      target.focus();
      onSelect(target.dataset.tabId);
    },
    [onSelect],
  );
  return (
    <div role="tablist" aria-label={label} onKeyDown={navigate} style={row}>
      {options.map((tab) => {
        const selected = tab.id === active;
        return (
          <button
            key={tab.id}
            id={`${prefix}-tab-${tab.id}`}
            data-tab-id={tab.id}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-controls={`${prefix}-panel-${tab.id}`}
            tabIndex={selected ? 0 : -1}
            style={{
              ...button,
              color: colors.text,
              borderColor: selected ? colors.info : colors.border,
              background: selected ? colors.infoSoft : colors.control,
              fontWeight: selected ? '600' : '400',
            }}
            onClick={select}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}
