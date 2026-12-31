import { ModalPanel } from './modal-panel';
import { IconButton } from './icon-button';
import { focusableItems, ownsKeyboard } from './overlay-focus';
import { useLocale } from './locale';
import { useMotionPaused } from './motion';
import { BRAND_NAME } from './brand';
import { ui } from './ui-tokens';
import { Pressable, Text } from './locale-ui';
import { AnsweringSpark, FoolSpinner } from './fool-spinner';
import { type ComponentRef, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  BackHandler,
  Platform,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChatGptIcon, type ChatGptIconName } from './chatgpt-icons';
import { useTheme } from './theme';
import { ErrorNotice } from './ui';
import type { Conversation } from './types';

// Commit the final chat width once. Only the clipped sidebar changes width
// during the transition, so long conversations do not reflow on every frame.
export function useSidebarMotion(wide: boolean, expanded: boolean) {
  const columnRef = useRef<ComponentRef<typeof View>>(null);
  const headerRef = useRef<ComponentRef<typeof View>>(null);
  const previous = useRef(expanded);
  const paused = useMotionPaused(wide && Platform.OS === 'web');
  const residual = useRef(0);
  useLayoutEffect(() => {
    const changed = previous.current !== expanded;
    previous.current = expanded;
    if (paused || !changed) {
      residual.current = 0;
      return;
    }
    const shift = (expanded ? -208 : 208) + residual.current;
    residual.current = 0;
    const animations = [columnRef, headerRef].map(({ current }, index) => {
      const node = current as unknown as HTMLElement | null;
      if (!node?.animate) return;
      const x = shift / (index === 0 ? 2 : 1);
      return node.animate([{ transform: `translateX(${x}px)` }, { transform: 'translateX(0)' }],
        { duration: 220, easing: 'cubic-bezier(0.2, 0, 0, 1)' });
    });
    return () => {
      // If the user reverses mid-flight, continue from the visible position.
      const progress = animations[0]?.effect?.getComputedTiming().progress ?? 1;
      residual.current = shift * (1 - progress);
      animations.forEach(animation => animation?.cancel());
    };
  }, [paused, expanded]);
  return { columnRef, headerRef };
}

function dateBucket(iso: string): string {
  const date = new Date(iso);
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const ts = date.getTime();
  const dayMs = 86400000;
  if (ts >= startOfToday) return 'Today';
  if (ts >= startOfToday - dayMs) return 'Yesterday';
  if (ts >= startOfToday - 7 * dayMs) return 'Previous 7 Days';
  if (ts >= startOfToday - 30 * dayMs) return 'Previous 30 Days';
  return 'Older';
}

type SidebarProps = {
  expanded: boolean;
  mobile?: boolean;
  selectedId?: string;
  activeSection?: 'projects' | 'documents' | 'schedules' | 'notices' | 'search';
  conversations: Conversation[];
  pinned?: Conversation[];
  pinnedIds?: string[];
  busy?: boolean;
  loading?: boolean;
  loadingMore?: boolean;
  error?: unknown;
  hasMore?: boolean;
  unreadNotices?: number;
  displayName?: string | null;
  onToggle: () => void;
  onNew: () => void;
  onOpenSearch: () => void;
  onSelect: (id: string) => void;
  onMore?: () => void;
  onTogglePin: (item: Conversation) => void;
  onRename: (item: Conversation) => void;
  onDelete: (item: Conversation) => void;
  onWorkspace?: (tab: 'projects' | 'documents' | 'schedules' | 'notices') => void;
  onConnections?: () => void;
  onSettings?: () => void;
  onSignOut?: () => void;
};

function SidebarNavRow({
  icon,
  label,
  accessibilityLabel,
  expanded,
  active,
  comingSoon,
  disabled,
  badge,
  onPress,
}: {
  icon: ChatGptIconName;
  label: string;
  accessibilityLabel?: string;
  expanded: boolean;
  active?: boolean;
  comingSoon?: boolean;
  disabled?: boolean;
  badge?: number;
  onPress: () => void;
}) {
  const { colors: c, isDark } = useTheme();
  const [hovered, setHovered] = useState(false);
  if (!expanded && !comingSoon) {
    return (
      <IconButton
        label={accessibilityLabel ?? label}
        icon={icon}
        size={19}
        variant="sidebar"
        selected={active}
        disabled={disabled}
        onPress={onPress}
      />
    );
  }
  return (
    <View
      style={{ position: 'relative' }}
      onPointerEnter={comingSoon ? () => setHovered(true) : undefined}
      onPointerLeave={comingSoon ? () => setHovered(false) : undefined}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? label}
        accessibilityState={{ disabled: disabled || comingSoon, selected: !!active }}
        disabled={disabled || comingSoon}
        onHoverIn={() => setHovered(true)}
        onHoverOut={() => setHovered(false)}
        onPress={onPress}
        style={({ pressed }) => ({
          height: 40,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
          paddingHorizontal: expanded ? 10 : 0,
          justifyContent: expanded ? 'flex-start' : 'center',
          borderRadius: ui.radius.row,
          backgroundColor:
            active ? c.sidebarSelected : !comingSoon && (pressed || hovered) ? c.sidebarHover : 'transparent',
          opacity: comingSoon ? 0.38 : disabled ? 0.45 : 1,
          ...(Platform.OS === 'web' && comingSoon
            ? ({ cursor: 'not-allowed' } as Record<string, unknown>)
            : {}),
        })}
      >
        <View style={{ width: 20, alignItems: 'center', justifyContent: 'center' }}>
          <ChatGptIcon name={icon} size={19} color={comingSoon ? c.subtle : c.text} />
        </View>
        {expanded && (
          <Text
            numberOfLines={1}
            style={{
              flex: 1,
              fontSize: ui.type.label,
              color: comingSoon ? c.subtle : c.text,
              fontWeight: '400',
            }}
          >
            {label}
          </Text>
        )}
        {expanded && !comingSoon && !!badge && badge > 0 && (
          <View
            style={{
              minWidth: 18,
              height: 18,
              borderRadius: 9,
              paddingHorizontal: 5,
              backgroundColor: c.badge,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Text translate={false} style={{ color: c.badgeText, fontSize: 11, fontWeight: '600' }}>
              {badge > 99 ? '99+' : badge}
            </Text>
          </View>
        )}
      </Pressable>
      {comingSoon && hovered && Platform.OS === 'web' && (
        <View
          testID="coming-soon-tooltip"
          pointerEvents="none"
          style={{
            position: 'absolute',
            right: expanded ? 8 : undefined,
            left: expanded ? undefined : 46,
            top: 6,
            paddingHorizontal: 8,
            paddingVertical: 3,
            borderRadius: 6,
            backgroundColor: isDark ? '#3a3a3a' : '#0d0d0d',
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: c.border,
            zIndex: 999,
          }}
        >
          <Text style={{ fontSize: 11, fontWeight: '500', color: '#ffffff' }}>Coming soon</Text>
        </View>
      )}
    </View>
  );
}

type RowTarget = {
  measureInWindow?: (cb: (x: number, y: number, w: number, h: number) => void) => void;
};

const HistoryRow = memo(function HistoryRow({
  item, selected, menuOpen, pinned, onSelect, openRowMenu,
}: {
  item: Conversation;
  selected: boolean;
  menuOpen: boolean;
  pinned: boolean;
  onSelect: (id: string) => void;
  openRowMenu: (item: Conversation, target: RowTarget) => void;
}) {
  const { colors: c } = useTheme();
  const { t } = useLocale();
  return (
    <View
      // @ts-expect-error web data attribute for hover CSS
      dataSet={{ active: selected || menuOpen ? 'true' : 'false' }}
      testID="sidebar-chat-row"
      style={{
        height: ui.target,
        flexDirection: 'row',
        alignItems: 'center',
        borderRadius: ui.radius.row,
        backgroundColor: selected || menuOpen ? c.sidebarSelected : undefined,
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={item.title}
        accessibilityState={{ selected }}
        onPress={() => onSelect(item.id)}
        style={({ pressed }) => ({
          flex: 1,
          height: ui.target,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 6,
          paddingHorizontal: 10,
          borderRadius: ui.radius.row,
          backgroundColor:
            !selected && !menuOpen && pressed
              ? c.sidebarHover
              : 'transparent',
        })}
      >
        {pinned && (
          <ChatGptIcon name="pin" size={12} color={c.muted} />
        )}
        <Text
          translate={false}
          numberOfLines={1}
          style={{
            flex: 1,
            fontSize: ui.type.label,
            color: c.text,
            fontWeight: selected ? '500' : '400',
          }}
        >
          {item.title}
        </Text>
        {item.activity === 'running' && <AnsweringSpark />}
        {item.activity === 'unread' && (
          <View
            testID="chat-unread-indicator"
            accessibilityLabel="New answer"
            style={{
              width: 8,
              height: 8,
              borderRadius: 4,
              backgroundColor: c.accent,
            }}
          />
        )}
      </Pressable>
      <IconButton
        testID="sidebar-row-more"
        variant="sidebar"
        label={`${t('Actions for')} ${item.title}`}
        icon="dots"
        size={14}
        expanded={menuOpen}
        onPress={(target) => openRowMenu(item, target as RowTarget)}
      />
    </View>
  );
});

function useProfileMenu(expanded: boolean, desktop: boolean) {
  const [profileMenu, setProfileMenu] = useState(false);
  const trigger = useRef<ComponentRef<typeof View>>(null);
  const menu = useRef<ComponentRef<typeof View>>(null);
  const last = useRef(false);
  useLayoutEffect(() => {
    if (!expanded) {
      setProfileMenu(false);
      return;
    }
    if (!desktop) return;
    if (Platform.OS !== 'web') {
      if (!profileMenu) return;
      const back = BackHandler.addEventListener('hardwareBackPress', () => {
        setProfileMenu(false);
        trigger.current?.focus();
        return true;
      });
      return () => back.remove();
    }
    const button = trigger.current as unknown as HTMLElement;
    const panel = menu.current as unknown as HTMLElement | null;
    const items = panel ? focusableItems(panel) : [];
    if (panel) {
      (last.current ? items.at(-1) : items[0])?.focus({ preventScroll: true });
      last.current = false;
    }
    const key = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !ownsKeyboard(button)) return;
      if (!panel) {
        if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
        last.current = event.key === 'ArrowUp';
        setProfileMenu(true);
      } else {
        const index = items.findIndex((item) => item === document.activeElement);
        const next = event.key === 'Home' ? 0
          : event.key === 'End' ? items.length - 1
          : event.key === 'ArrowUp' ? (index + items.length - 1) % items.length
          : event.key === 'ArrowDown' ? (index + 1) % items.length
          : undefined;
        if (next !== undefined) items[next]?.focus({ preventScroll: true });
        else if (event.key === 'Escape' ||
          (event.key === 'Tab' && !event.shiftKey && index === items.length - 1)) {
          setProfileMenu(false);
          button.focus({ preventScroll: true });
        } else return;
      }
      event.preventDefault();
      event.stopPropagation();
    };
    const leave = (event: Event) => {
      const node = event.target;
      if (node instanceof Node && !panel?.contains(node) && !button.contains(node))
        setProfileMenu(false);
    };
    button.addEventListener('keydown', key);
    panel?.addEventListener('keydown', key);
    if (panel) {
      document.addEventListener('focusin', leave);
      document.addEventListener('pointerdown', leave, true);
    }
    return () => {
      button.removeEventListener('keydown', key);
      panel?.removeEventListener('keydown', key);
      document.removeEventListener('focusin', leave);
      document.removeEventListener('pointerdown', leave, true);
    };
  }, [profileMenu, desktop, expanded]);
  return { profileMenu, setProfileMenu, trigger, menu };
}

function ConversationSidebarView(props: SidebarProps) {
  const { colors: c } = useTheme();
  const { t } = useLocale();
  const inset = useSafeAreaInsets();
  const { width: winWidth, height: winHeight } = useWindowDimensions();
  const [menuTarget, setMenuTarget] = useState<{
    item: Conversation;
    left: number;
    top: number;
  } | null>(null);
  const { profileMenu, setProfileMenu, trigger, menu } = useProfileMenu(
    props.expanded, winWidth >= ui.desktop,
  );
  const pendingAction = useRef<(() => void) | undefined>(undefined);
  function finishPendingAction() {
    const action = pendingAction.current;
    pendingAction.current = undefined;
    action?.();
  }
  function chooseProfileAction(action?: () => void) {
    setProfileMenu(false);
    if (winWidth < ui.desktop) pendingAction.current = action;
    else {
      if (Platform.OS === 'web')
        (trigger.current as unknown as HTMLElement | null)?.focus({ preventScroll: true });
      action?.();
    }
  }
  const profileActions = (
    <>
      {props.onSettings && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Settings"
          onPress={() => chooseProfileAction(props.onSettings)}
          style={({ hovered }) => [
            styles.menuItem,
            {
              minHeight: winWidth < ui.desktop ? 48 : undefined,
              backgroundColor: hovered ? c.hover : 'transparent',
            },
          ]}
        >
          <ChatGptIcon name="settings" size={15} color={c.text} />
          <Text style={{ fontSize: ui.type.caption, color: c.text }}>Settings</Text>
        </Pressable>
      )}
      {props.onConnections && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Connections"
          onPress={() => chooseProfileAction(props.onConnections)}
          style={({ hovered }) => [
            styles.menuItem,
            {
              minHeight: winWidth < ui.desktop ? 48 : undefined,
              backgroundColor: hovered ? c.hover : 'transparent',
            },
          ]}
        >
          <ChatGptIcon name="globe" size={15} color={c.text} />
          <Text style={{ fontSize: ui.type.caption, color: c.text }}>Connections</Text>
        </Pressable>
      )}
      {props.onSignOut && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Sign out"
          onPress={() => chooseProfileAction(props.onSignOut)}
          style={({ hovered }) => [
            styles.menuItem,
            {
              minHeight: winWidth < ui.desktop ? 48 : undefined,
              backgroundColor: hovered ? c.hover : 'transparent',
            },
          ]}
        >
          <Text style={{ fontSize: ui.type.caption, color: c.danger }}>Sign out</Text>
        </Pressable>
      )}
    </>
  );
  const [kawasakiParty, setKawasakiParty] = useState(0);
  const [partyActive, setPartyActive] = useState(false);

  useEffect(() => {
    if (!partyActive) return;
    const t = setTimeout(() => setPartyActive(false), 950);
    return () => clearTimeout(t);
  }, [partyActive, kawasakiParty]);

  function triggerKawasaki() {
    setKawasakiParty((n) => n + 1);
    setPartyActive(true);
    props.onNew();
  }

  const pinnedSet = useMemo(() => new Set(props.pinnedIds ?? []), [props.pinnedIds]);

  const grouped = useMemo(() => {
    const order = ['Today', 'Yesterday', 'Previous 7 Days', 'Previous 30 Days', 'Older'];
    const map = new Map<string, Conversation[]>();
    for (const item of props.conversations) {
      if (pinnedSet.has(item.id)) continue;
      const key = dateBucket(item.updated_at);
      const arr = map.get(key);
      if (arr) arr.push(item);
      else map.set(key, [item]);
    }
    const sections = order
      .filter((key) => map.has(key))
      .map((key) => ({ label: key, items: map.get(key)! }));
    const pinnedItems = props.pinned ?? [];
    if (pinnedItems.length) {
      return [{ label: 'Pinned', items: pinnedItems }, ...sections];
    }
    return sections;
  }, [props.conversations, props.pinned, pinnedSet]);

  const openRowMenu = useCallback((
    item: Conversation,
    target?: RowTarget,
  ) => {
    target?.measureInWindow?.((x, y, w, h) => {
      setMenuTarget({
        item,
        left: Math.min(Math.max(8, x + w - 168), winWidth - 176),
        top: Math.min(y + h + 4, winHeight - 160),
      });
    });
  }, [winHeight, winWidth]);

  const selectRow = useCallback((id: string) => {
    setMenuTarget(null);
    props.onSelect(id);
  }, [props.onSelect]);

  return (
    <View
      testID={props.mobile ? 'conversation-drawer' : 'conversation-sidebar'}
      style={[
        styles.sidebar,
        {
          width: props.mobile ? '100%' : props.expanded ? 260 : 52,
          backgroundColor: c.sidebar,
          borderRightWidth: props.mobile ? 0 : StyleSheet.hairlineWidth,
          borderRightColor: c.sidebarDivider,
          ...(Platform.OS === 'web' ? { '--sidebar-hover': c.sidebarHover } : {}),
          overflow: 'hidden',
        },
      ]}
    >
      <View style={{
          flex: 1,
          width: props.mobile ? '100%' : (props.expanded ? 260 : 52) - StyleSheet.hairlineWidth,
          paddingTop: Math.max(8, inset.top),
          paddingBottom: Math.max(8, inset.bottom),
          paddingHorizontal: props.expanded ? 8 : 3,
      }}>
      <View
        style={[
          styles.topRow,
          {
            justifyContent: props.expanded ? 'space-between' : 'center',
          },
        ]}
      >
        {props.expanded && (
          <View style={{ flex: 1, position: 'relative' }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={BRAND_NAME}
              onPress={triggerKawasaki}
              style={({ hovered }) => ({
                height: ui.target,
                paddingLeft: 10,
                borderRadius: ui.radius.row,
                justifyContent: 'center',
                backgroundColor: hovered ? c.sidebarHover : 'transparent',
              })}
            >
              <Text
                key={kawasakiParty}
                testID={partyActive ? 'kawasaki-party' : undefined}
                translate={false}
                numberOfLines={1}
                style={{ fontSize: ui.type.caption, fontWeight: '600', color: c.text }}
              >
                {BRAND_NAME}
              </Text>
            </Pressable>
          </View>
        )}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
          {props.expanded && (
            <IconButton
              variant="sidebar"
              label="Search conversation history"
              icon="search"
              size={16}
              onPress={props.onOpenSearch}
            />
          )}
          <IconButton
            variant="sidebar"
            label={props.mobile ? 'Close conversation history'
              : props.expanded ? 'Collapse conversation sidebar' : 'Expand conversation sidebar'}
            icon={props.expanded ? 'sidebar' : 'sidebarHidden'}
            size={16}
            expanded={props.expanded}
            onPress={props.onToggle}
          />
        </View>
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ gap: 8, paddingBottom: 12, paddingTop: 0, flexGrow: 1 }}
        keyboardShouldPersistTaps="handled"
      >
        <View style={{ gap: 2, marginBottom: 4 }}>
          <SidebarNavRow
            icon="newChat"
            label="New chat"
            accessibilityLabel="New conversation"
            expanded={props.expanded}
            disabled={props.busy}
            onPress={props.onNew}
          />
          {!props.expanded && (
            <SidebarNavRow
              icon="search"
              label="Search chats"
              accessibilityLabel="Search conversation history"
              expanded={false}
              onPress={props.onOpenSearch}
            />
          )}
          {props.onWorkspace && (
            <>
              <SidebarNavRow
                icon="projects"
                label="Projects"
                expanded={props.expanded}
                active={props.activeSection === 'projects'}
                onPress={() => props.onWorkspace?.('projects')}
              />
              <SidebarNavRow
                icon="library"
                label="Library"
                expanded={props.expanded}
                active={props.activeSection === 'documents'}
                onPress={() => props.onWorkspace?.('documents')}
              />
              <SidebarNavRow
                icon="scheduled"
                label="Scheduled"
                expanded={props.expanded}
                active={props.activeSection === 'schedules'}
                onPress={() => props.onWorkspace?.('schedules')}
              />
              <SidebarNavRow
                icon="bell"
                label="Notifications"
                expanded={props.expanded}
                active={props.activeSection === 'notices'}
                badge={props.unreadNotices}
                onPress={() => props.onWorkspace?.('notices')}
              />
            </>
          )}
        </View>

        {props.expanded ? (
          <View style={{ gap: 14 }}>
            <View style={[styles.divider, { backgroundColor: c.sidebarDivider }]} />
            {grouped.map((group) => (
              <View key={group.label} style={{ gap: 2 }}>
                <Text
                  accessibilityRole="header"
                  style={{
                    color: c.muted,
                    fontSize: 12,
                    fontWeight: '500',
                    paddingHorizontal: 10,
                    paddingVertical: 4,
                  }}
                >
                  {group.label}
                </Text>
                {group.items.map((item) => (
                  <HistoryRow
                    key={item.id}
                    item={item}
                    selected={props.selectedId === item.id}
                    menuOpen={menuTarget?.item.id === item.id}
                    pinned={pinnedSet.has(item.id)}
                    onSelect={selectRow}
                    openRowMenu={openRowMenu}
                  />
                ))}
              </View>
            ))}
            {props.loading && (
              <FoolSpinner
                size={24}
                label="Loading conversations"
                style={{ alignSelf: 'center', marginTop: 12 }}
              />
            )}
            <ErrorNotice error={props.error} />
            {!props.loading && !props.error && !props.conversations.length && (
              <Text
                style={{ color: c.subtle, fontSize: ui.type.caption, lineHeight: 20, paddingHorizontal: 10 }}
              >
                Your conversations will appear here.
              </Text>
            )}
            {props.hasMore && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="More conversations"
                disabled={props.loadingMore}
                onPress={props.onMore}
                style={({ hovered }) => ({
                  height: 40,
                  justifyContent: 'center',
                  paddingHorizontal: 10,
                  borderRadius: ui.radius.row,
                  backgroundColor: hovered ? c.sidebarHover : 'transparent',
                })}
              >
                <Text style={{ color: c.muted, fontSize: ui.type.caption }}>
                  {props.loadingMore ? 'Loading…' : 'Show more'}
                </Text>
              </Pressable>
            )}
          </View>
        ) : (
          <View style={{ flex: 1, minHeight: 12 }} />
        )}
      </ScrollView>

      <View style={{ position: 'relative', gap: 6 }}>
        <View style={[styles.divider, { backgroundColor: c.sidebarDivider }]} />
        {winWidth < ui.desktop ? (
          <ModalPanel
            visible={props.expanded && profileMenu}
            close={() => setProfileMenu(false)}
            closeLabel="Close menu"
            onDismiss={Platform.OS === 'ios' ? finishPendingAction : undefined}
            onHidden={Platform.OS === 'ios' ? undefined : finishPendingAction}
            testID="popover-menu"
            padding={ui.gap.medium}
          >
            {profileActions}
          </ModalPanel>
        ) : props.expanded && profileMenu && (
          <View ref={menu} role="group" accessibilityLabel={t('Account menu')} testID="popover-menu" style={{
            padding: 6, borderRadius: ui.radius.row, backgroundColor: c.raised,
            borderWidth: StyleSheet.hairlineWidth, borderColor: c.border, gap: 2,
          }}>
            {profileActions}
          </View>
        )}
        <Pressable
          ref={trigger}
          accessibilityRole="button"
          accessibilityLabel={props.expanded ? (props.displayName ?? 'Account menu') : 'Settings'}
          accessibilityState={{ expanded: profileMenu }}
          onPress={() => (props.expanded ? setProfileMenu((v) => !v) : props.onSettings?.())}
          style={({ hovered }) => [
            styles.footerRow,
            {
              paddingHorizontal: props.expanded ? 8 : 0,
              justifyContent: props.expanded ? 'flex-start' : 'center',
              backgroundColor: hovered || profileMenu ? c.sidebarHover : 'transparent',
            },
          ]}
        >
          <View
            style={{
              width: 28,
              height: 28,
              borderRadius: 14,
              backgroundColor: c.control,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Text translate={false} style={{ fontSize: 12, fontWeight: '600', color: c.text }}>
              {(props.displayName ?? '?').slice(0, 1).toUpperCase()}
            </Text>
          </View>
          {props.expanded && (
            <Text
              translate={false}
              numberOfLines={1}
              style={{ flex: 1, fontSize: ui.type.caption, color: c.text }}
            >
              {props.displayName ?? 'Account'}
            </Text>
          )}
          {props.expanded && <ChatGptIcon name="settings" size={16} color={c.muted} />}
        </Pressable>
      </View>

      <ModalPanel
        visible={!!menuTarget}
        close={() => setMenuTarget(null)}
        onDismiss={Platform.OS === 'ios' ? finishPendingAction : undefined}
        onHidden={Platform.OS === 'ios' ? undefined : finishPendingAction}
        closeLabel="Close menu"
        testID="popover-menu"
        padding={6}
        desktopStyle={{
          position: 'absolute',
          left: menuTarget?.left,
          top: menuTarget?.top,
          width: 168,
          borderRadius: ui.radius.card,
        }}
      >
        {menuTarget && (
          <View accessibilityRole="menu">
            <Pressable
              accessibilityRole="menuitem"
              onPress={() => {
                props.onTogglePin(menuTarget.item);
                setMenuTarget(null);
              }}
              style={({ hovered }) => [
                styles.menuItem,
                {
                  minHeight: winWidth < ui.desktop ? 48 : undefined,
                  backgroundColor: hovered ? c.hover : 'transparent',
                },
              ]}
            >
              <ChatGptIcon name="pin" size={14} color={c.text} />
              <Text style={{ fontSize: ui.type.caption, color: c.text }}>
                {pinnedSet.has(menuTarget.item.id) ? 'Unpin' : 'Pin'}
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="menuitem"
              onPress={() => {
                pendingAction.current = () => props.onRename(menuTarget.item);
                setMenuTarget(null);
              }}
              style={({ hovered }) => [
                styles.menuItem,
                {
                  minHeight: winWidth < ui.desktop ? 48 : undefined,
                  backgroundColor: hovered ? c.hover : 'transparent',
                },
              ]}
            >
              <ChatGptIcon name="edit" size={14} color={c.text} />
              <Text style={{ fontSize: ui.type.caption, color: c.text }}>Rename</Text>
            </Pressable>
            <Pressable
              accessibilityRole="menuitem"
              onPress={() => {
                pendingAction.current = () => props.onDelete(menuTarget.item);
                setMenuTarget(null);
              }}
              style={({ hovered }) => [
                styles.menuItem,
                {
                  minHeight: winWidth < ui.desktop ? 48 : undefined,
                  backgroundColor: hovered ? c.hover : 'transparent',
                },
              ]}
            >
              <ChatGptIcon name="trash" size={14} color={c.danger} />
              <Text style={{ fontSize: ui.type.caption, color: c.danger }}>Delete</Text>
            </Pressable>
          </View>
        )}
      </ModalPanel>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  sidebar: { height: '100%' },
  divider: { height: StyleSheet.hairlineWidth, marginHorizontal: 8 },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    height: ui.target,
    marginBottom: 8,
  },
  footerRow: {
    height: ui.target,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: ui.radius.row,
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: ui.radius.row,
  },
});

export const ConversationSidebar = memo(ConversationSidebarView);
