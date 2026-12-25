import { ModalPanel } from './modal-panel';
import { Pressable, Text } from './locale-ui';
import { type ReactNode } from 'react';
import { ScrollView, View, useWindowDimensions } from 'react-native';
import { ChatGptIcon } from './chatgpt-icons';
import { useTheme } from './theme';

export function Dialog({
  title,
  visible,
  close,
  children,
  header,
  onDismiss,
  loading = false,
}: {
  title: string;
  visible: boolean;
  close: () => void;
  children: ReactNode;
  header?: ReactNode;
  onDismiss?: () => void;
  loading?: boolean;
}) {
  const { colors: c, isDark } = useTheme();
  const sheet = useWindowDimensions().width < 720;
  return (
    <ModalPanel
      visible={visible}
      close={close}
      testID="dialog-panel"
      onDismiss={onDismiss}
      padding={sheet ? 16 : 20}
      gap={14}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          paddingBottom: 4,
        }}
      >
        <Text
          accessibilityRole="header"
          style={{ fontSize: 18, fontWeight: '600', color: c.text, flex: 1 }}
        >
          {title}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close dialog"
          onPress={close}
          style={({ hovered, pressed }) => ({
            width: 44,
            height: 44,
            borderRadius: 22,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: hovered || pressed ? c.hover : 'transparent',
          })}
        >
          <ChatGptIcon name="close" size={16} color={c.muted} />
        </Pressable>
      </View>
      {header ? <View testID="dialog-header">{header}</View> : null}
      <ScrollView
        keyboardShouldPersistTaps="handled"
        style={{ flexGrow: 0, flexShrink: 1 }}
        contentContainerStyle={{ gap: 10 }}
      >
        {loading ? (
          <View style={{ gap: 10, paddingVertical: 8 }}>
            {[0.92, 1, 0.7].map((w, i) => (
              <View
                key={i}
                testID="dialog-skeleton-line"
                style={{
                  height: 12,
                  width: `${w * 100}%`,
                  borderRadius: 6,
                  backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(13,13,13,0.08)',
                }}
              />
            ))}
          </View>
        ) : (
          children
        )}
      </ScrollView>
    </ModalPanel>
  );
}
