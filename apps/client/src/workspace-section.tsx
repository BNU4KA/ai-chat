import { View } from 'react-native';
import { ChatGptIcon, type ChatGptIconName } from './chatgpt-icons';
import { Pressable, Text } from './locale-ui';
import { useTheme } from './theme';
import { Button } from './ui';
import { ui } from './ui-tokens';

type Action = { label: string; onPress: () => void };

export function SectionAction({ label, onPress }: Action) {
  const { colors: c } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ hovered, pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        alignSelf: 'center',
        gap: 8,
        minHeight: 46,
        paddingHorizontal: 20,
        borderRadius: ui.radius.pill,
        backgroundColor: c.accent,
        opacity: pressed ? 0.75 : hovered ? 0.9 : 1,
      })}
    >
      <ChatGptIcon name="plus" color={c.accentText} size={17} />
      <Text style={{ color: c.accentText, fontSize: ui.type.label, fontWeight: '600', flexShrink: 1 }}>
        {label}
      </Text>
    </Pressable>
  );
}

export function EmptySection({
  icon,
  title,
  description,
  action,
  testID,
}: {
  icon: ChatGptIconName;
  title: string;
  description: string;
  action?: Action;
  testID: string;
}) {
  const { colors: c } = useTheme();
  return (
    <View
      testID={testID}
      style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 28 }}
    >
      <View
        style={{
          width: 72,
          height: 72,
          borderRadius: 36,
          backgroundColor: c.raised,
          borderColor: c.border,
          borderWidth: 1,
          alignItems: 'center',
          justifyContent: 'center',
          marginBottom: 18,
        }}
      >
        <ChatGptIcon name={icon} size={32} color={c.muted} />
      </View>
      <Text style={{ color: c.text, fontSize: 20, fontWeight: '600', textAlign: 'center' }}>
        {title}
      </Text>
      <Text
        style={{
          maxWidth: 280,
          marginTop: 8,
          color: c.muted,
          fontSize: ui.type.label,
          lineHeight: 22,
          textAlign: 'center',
        }}
      >
        {description}
      </Text>
      {action && (
        <View style={{ marginTop: 22 }}>
          <SectionAction {...action} />
        </View>
      )}
    </View>
  );
}

export function SectionItem({
  icon,
  title,
  detail,
  selected,
  onPress,
}: {
  icon: ChatGptIconName;
  title: string;
  detail?: string;
  selected: boolean;
  onPress: () => void;
}) {
  const { colors: c } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      aria-pressed={selected}
      accessibilityState={{ selected }}
      accessibilityLabel={title}
      onPress={onPress}
      style={({ pressed, hovered }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        padding: 16,
        minHeight: 60,
        borderRadius: ui.radius.card,
        borderColor: c.border,
        borderWidth: 1,
        backgroundColor: selected ? c.selected : pressed || hovered ? c.hover : c.raised,
      })}
    >
      <ChatGptIcon name={icon} size={ui.icon.primary} color={c.muted} />
      <View style={{ flex: 1, gap: 4 }}>
        <Text
          translate={false}
          numberOfLines={2}
          style={{ fontWeight: '600', fontSize: ui.type.body, color: c.text }}
        >
          {title}
        </Text>
        {!!detail && (
          <Text translate={false} numberOfLines={1} style={{ fontSize: ui.type.action, color: c.muted }}>
            {detail}
          </Text>
        )}
      </View>
      <ChatGptIcon name={selected ? 'check' : 'chevronRight'} size={16} color={c.muted} />
    </Pressable>
  );
}

export function SectionFormHeader({
  title,
  cancel,
  busy,
}: {
  title: string;
  cancel?: () => void;
  busy: boolean;
}) {
  const { colors: c } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <Text
        translate={!!cancel}
        accessibilityRole="header"
        style={{ flex: 1, fontSize: ui.type.title, fontWeight: '600', color: c.text }}
      >
        {title}
      </Text>
      {cancel && (
        <Button secondary quiet disabled={busy} onPress={cancel}>
          Cancel
        </Button>
      )}
    </View>
  );
}
