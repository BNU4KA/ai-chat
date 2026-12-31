import { useCallback, useLayoutEffect, useState, type ReactNode } from 'react';
import { Platform } from 'react-native';
import { ChatGptIcon, type ChatGptIconName } from './chatgpt-icons';
import { Pressable } from './locale-ui';
import { useTheme } from './theme';
import { ui } from './ui-tokens';

// The collapsed sidebar, drawer and message list all clip their contents.
// Keep the visual hint outside those layers. The button already has its
// localized accessible name, so it does not need a second announcement.
function Tooltip({ anchor, hide }: { anchor: HTMLElement; hide: () => void }) {
  const { colors: c } = useTheme();
  useLayoutEffect(() => {
    const hint = document.createElement('span');
    hint.dataset.testid = 'action-tooltip';
    hint.setAttribute('aria-hidden', 'true');
    hint.textContent = anchor.getAttribute('aria-label');
    Object.assign(hint.style, {
      position: 'fixed', pointerEvents: 'none', zIndex: '10000',
      maxWidth: 'min(260px, calc(100vw - 32px))', overflowWrap: 'anywhere',
      padding: '4px 8px', borderRadius: '6px', font: '500 12px/16px system-ui',
      color: c.background, backgroundColor: c.text,
    });
    document.body.appendChild(hint);
    const rect = anchor.getBoundingClientRect();
    const above = rect.top - hint.offsetHeight - 4;
    // Leave the next navigation item readable under the top row and in the rail.
    const x = rect.left < 8 ? rect.right + 4
      : above < 8 ? rect.left : rect.left + (rect.width - hint.offsetWidth) / 2;
    hint.style.left = Math.max(8, Math.min(x, window.innerWidth - hint.offsetWidth - 8)) + 'px';
    hint.style.top = (above >= 8 ? above : rect.bottom + 4) + 'px';
    window.addEventListener('keydown', hide, true);
    window.addEventListener('pointerdown', hide, true);
    window.addEventListener('scroll', hide, true);
    window.addEventListener('resize', hide);
    return () => {
      hint.remove();
      window.removeEventListener('keydown', hide, true);
      window.removeEventListener('pointerdown', hide, true);
      window.removeEventListener('scroll', hide, true);
      window.removeEventListener('resize', hide);
    };
  }, [anchor, c, hide]);
  return null;
}

export function IconButton({
  label, icon, size = ui.icon.secondary, children, testID, onPress, disabled = false,
  expanded, selected, variant = 'action',
}: {
  label: string;
  icon: ChatGptIconName;
  size?: number;
  children?: ReactNode;
  testID?: string;
  onPress: (target: unknown) => void;
  disabled?: boolean;
  expanded?: boolean;
  selected?: boolean;
  variant?: 'sidebar' | 'header' | 'action';
}) {
  const { colors: c } = useTheme();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const hide = useCallback(() => setAnchor(null), []);
  const sidebar = variant === 'sidebar';
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled, expanded, selected }}
      disabled={disabled}
      onFocus={(event) => {
        if (Platform.OS === 'web') {
          const node = event.currentTarget as unknown as HTMLElement;
          if (node.matches(':focus-visible')) setAnchor(node);
        }
      }}
      onBlur={hide}
      onHoverIn={Platform.OS === 'web' ? (event) => setAnchor(event.currentTarget as unknown as HTMLElement) : undefined}
      onHoverOut={hide}
      onPress={(event) => {
        hide();
        onPress(event.currentTarget);
      }}
      style={({ hovered, pressed }) => ({
        width: ui.target, height: ui.target, flexShrink: 0,
        borderRadius: variant === 'header' ? ui.radius.pill : ui.radius.row,
        alignItems: 'center', justifyContent: 'center',
        backgroundColor: selected || pressed ? (sidebar ? c.sidebarSelected : c.selected)
          : !disabled && (hovered || !!anchor) ? (sidebar ? c.sidebarHover : c.hover)
          : variant === 'header' ? c.control : 'transparent',
        opacity: disabled ? 0.4 : undefined,
      })}
    >
      {children ?? <ChatGptIcon name={icon} size={size} color={anchor || selected ? c.text : c.muted} />}
      {!disabled && anchor && <Tooltip key={label} anchor={anchor} hide={hide} />}
    </Pressable>
  );
}
