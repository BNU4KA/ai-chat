import { ui } from './ui-tokens';
import { ModalPanel } from './modal-panel';
import { Pressable, Text } from './locale-ui';
import { createContext, useContext, useEffect, useState } from 'react';
import { Platform, Share, View, useWindowDimensions } from 'react-native';
import Animated, { ZoomIn } from 'react-native-reanimated';
import * as Clipboard from 'expo-clipboard';
import { ChatGptIcon, type ChatGptIconName } from './chatgpt-icons';
import { haptic } from './motion';
import { useTheme } from './theme';

const ICON_ENTERING = ZoomIn.duration(160);

function IconButton({
  icon,
  label,
  onPress,
  disabled = false,
}: {
  icon: ChatGptIconName;
  label: string;
  onPress: (target: unknown) => void;
  disabled?: boolean;
}) {
  const { colors: c } = useTheme();
  const [hovered, setHovered] = useState(false);
  return (
    <View style={{ position: 'relative' }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        disabled={disabled}
        onPress={(e) => {
          setHovered(false);
          onPress(e.currentTarget);
        }}
        onHoverIn={() => setHovered(true)}
        onHoverOut={() => setHovered(false)}
        style={({ pressed }) => ({
          width: ui.target,
          height: ui.target,
          borderRadius: 8,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: hovered || pressed ? c.hover : 'transparent',
          opacity: disabled ? 0.35 : hovered || pressed ? 1 : 0.72,
        })}
      >
        {icon === 'check' ? (
          <Animated.View entering={ICON_ENTERING}>
            <ChatGptIcon name={icon} size={ui.icon.secondary} color={c.text} />
          </Animated.View>
        ) : (
          <ChatGptIcon name={icon} size={ui.icon.secondary} color={hovered ? c.text : c.muted} />
        )}
      </Pressable>
      {hovered && Platform.OS === 'web' && (
        <View
          testID="action-tooltip"
          pointerEvents="none"
          style={{
            position: 'absolute',
            bottom: 38,
            left: 0,
            paddingVertical: 4,
            paddingHorizontal: 8,
            borderRadius: 6,
            backgroundColor: c.text,
            minWidth: 96,
            zIndex: 30,
          }}
        >
          <Text style={{ fontSize: 11, color: c.background }}>{label}</Text>
        </View>
      )}
    </View>
  );
}

// Toggling send state should update edit controls without rendering the
// Markdown, attachments and other controls of every previous message.
export const EditingDisabled = createContext(false);

function EditButton({ onEdit }: { onEdit: () => void }) {
  const disabled = useContext(EditingDisabled);
  return <IconButton icon="edit" label="Edit message" disabled={disabled} onPress={onEdit} />;
}

export function MessageActions({
  text,
  assistant,
  canRetry = false,
  busy = false,
  onRetry,
  onEdit,
  onWorkWithResponse,
  onSaveDocument,
  onError,
}: {
  text: string;
  assistant: boolean;
  canRetry?: boolean;
  busy?: boolean;
  onRetry: () => void;
  onEdit?: () => void;
  onWorkWithResponse?: () => void;
  onSaveDocument?: () => void;
  onError: (error: unknown) => void;
}) {
  const { colors: c } = useTheme();
  const { width: winWidth, height: winHeight } = useWindowDimensions();
  const [copied, setCopied] = useState(false);
  const [menuMounted, setMenuMounted] = useState(false);
  const [menuPos, setMenuPos] = useState<{ left: number; top: number } | null>(null);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(timer);
  }, [copied]);


  function openMoreMenu(target: unknown) {
    setMenuMounted(true);
    if (menuPos) {
      setMenuPos(null);
      return;
    }
    const menuWidth = 216;
    const menuHeight = 96;
    const measurable = target as {
      measureInWindow?: (cb: (x: number, y: number, w: number, h: number) => void) => void;
    } | null;
    if (measurable && typeof measurable.measureInWindow === 'function') {
      measurable.measureInWindow((x, y, _w, h) => {
        const left = Math.max(8, Math.min(x, winWidth - menuWidth - 8));
        const fitsBelow = y + h + 6 + menuHeight <= winHeight - 8;
        const top = fitsBelow ? y + h + 6 : Math.max(8, y - menuHeight - 6);
        setMenuPos({ left, top });
      });
    } else {
      setMenuPos({ left: 24, top: 200 });
    }
  }

  async function copy() {
    try {
      await Clipboard.setStringAsync(text);
      setCopied(true);
      haptic();
    } catch (error) {
      onError(error);
    }
  }

  async function share() {
    try {
      if (Platform.OS === 'web') {
        if (navigator.share) await navigator.share({ text });
        else {
          await Clipboard.setStringAsync(text);
          setCopied(true);
        }
      } else await Share.share({ message: text });
    } catch (error) {
      if (!(error instanceof Error && error.name === 'AbortError')) onError(error);
    }
  }

  return (
    <View
      testID={assistant ? 'assistant-message-actions' : 'user-message-actions'}
      style={{ alignSelf: assistant ? 'flex-start' : 'flex-end', gap: 4 }}
    >
      <View
        accessibilityLabel={assistant ? 'Response actions' : 'Message actions'}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 2,
          marginLeft: assistant ? -6 : 0,
        }}
      >
        <IconButton
          icon={copied ? 'check' : 'copy'}
          label={copied ? 'Copied' : 'Copy message'}
          disabled={!text}
          onPress={() => void copy()}
        />
        {!assistant && onEdit && (
          <EditButton onEdit={onEdit} />
        )}
        {assistant && canRetry && (
          <IconButton
            icon="retry"
            label="Retry last response"
            disabled={busy}
            onPress={() => onRetry()}
          />
        )}
        {assistant && (
          <IconButton
            icon="share"
            label="Share response"
            disabled={!text}
            onPress={() => void share()}
          />
        )}
        {assistant && (onWorkWithResponse || onSaveDocument) && (
          <IconButton
            icon="dots"
            label="More message actions"
            disabled={!text}
            onPress={(target) => openMoreMenu(target)}
          />
        )}
      </View>

      {menuMounted && <ModalPanel
        visible={!!menuPos}
        close={() => setMenuPos(null)}
        closeLabel="Close menu"
        testID="popover-menu"
        padding={6}
        gap={2}
        desktopStyle={{
          position: 'absolute',
          left: menuPos?.left,
          top: menuPos?.top,
          width: 210,
          borderRadius: 12,
        }}
      >
        {onWorkWithResponse && (
          <Pressable
            accessibilityRole="menuitem"
            onPress={() => {
              setMenuPos(null);
              onWorkWithResponse();
            }}
            style={({ hovered }) => ({
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
              paddingHorizontal: 10,
              paddingVertical: 8,
              minHeight: winWidth < ui.desktop ? 48 : undefined,
              borderRadius: 8,
              backgroundColor: hovered ? c.hover : 'transparent',
            })}
          >
            <ChatGptIcon name="sliders" size={14} color={c.text} />
            <Text style={{ fontSize: ui.type.caption, color: c.text }}>Work with response</Text>
          </Pressable>
        )}
        {onSaveDocument && (
          <Pressable
            accessibilityRole="menuitem"
            onPress={() => {
              setMenuPos(null);
              onSaveDocument();
            }}
            style={({ hovered }) => ({
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
              paddingHorizontal: 10,
              paddingVertical: 8,
              minHeight: winWidth < ui.desktop ? 48 : undefined,
              borderRadius: 8,
              backgroundColor: hovered ? c.hover : 'transparent',
            })}
          >
            <ChatGptIcon name="library" size={14} color={c.text} />
            <Text style={{ fontSize: ui.type.caption, color: c.text }}>Save as document</Text>
          </Pressable>
        )}
      </ModalPanel>}
    </View>
  );
}
