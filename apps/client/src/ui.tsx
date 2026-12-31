import { SafeAreaView } from 'react-native-safe-area-context';
import { useMotionPaused } from './motion';
import { ui, cardFrame } from './ui-tokens';
import { Pressable, Text, TextInput } from './locale-ui';
import { FoolSpinner } from './fool-spinner';
import { Children, useEffect, useRef, type ReactNode, type Ref, type ComponentRef } from 'react';
import { Animated, Easing, ScrollView, View, type TextInputProps, type ViewStyle } from 'react-native';
import { useRouter } from 'expo-router';
import { useTheme } from './theme';
import { BRAND_NAME } from './brand';

export function Button({
  children,
  onPress,
  disabled = false,
  secondary = false,
  danger = false,
  label,
  quiet = false,
  expanded,
  selected,
  ref,
}: {
  children: ReactNode;
  onPress: () => void;
  disabled?: boolean;
  secondary?: boolean;
  danger?: boolean;
  label?: string;
  quiet?: boolean;
  expanded?: boolean;
  selected?: boolean;
  ref?: Ref<ComponentRef<typeof Pressable>>;
}) {
  const { colors: c } = useTheme();
  return (
    <Pressable
      ref={ref}
      accessibilityRole="button"
      accessibilityLabel={label}
      aria-expanded={expanded}
      aria-pressed={selected}
      accessibilityState={selected === undefined ? undefined : { selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed, hovered }) => ({
        minHeight: ui.target,
        paddingHorizontal: quiet ? 10 : 16,
        paddingVertical: quiet ? 6 : 10,
        borderRadius: ui.radius.pill,
        alignItems: 'center',
        justifyContent: 'center',
        flexDirection: 'row',
        gap: 6,
        borderWidth: secondary && !quiet ? 1 : 0,
        borderColor: c.border,
        backgroundColor: quiet
          ? hovered
            ? c.hover
            : 'transparent'
          : secondary
            ? hovered
              ? c.hover
              : c.control
            : danger
              ? c.danger
              : c.accent,
        opacity: disabled ? 0.45 : pressed ? 0.78 : 1,
      })}
    >
      {Children.toArray(children).every(
        (child) => typeof child === 'string' || typeof child === 'number',
      ) ? (
        <Text
          style={{
            fontWeight: '500',
            fontSize: quiet ? ui.type.caption : ui.type.action,
            color: quiet
              ? danger
                ? c.danger
                : c.muted
              : secondary
                ? c.text
                : danger
                  ? c.dangerText
                  : c.accentText,
          }}
        >
          {children}
        </Text>
      ) : (
        children
      )}
    </Pressable>
  );
}

export function Field(props: TextInputProps & { ref?: Ref<ComponentRef<typeof TextInput>> }) {
  const { colors: c } = useTheme();
  return (
    <TextInput
      {...props}
      placeholderTextColor={c.subtle}
      style={[
        {
          minHeight: ui.target,
          borderWidth: 1,
          borderColor: c.border,
          borderRadius: ui.radius.row,
          paddingHorizontal: 14,
          paddingVertical: 10,
          color: c.text,
          backgroundColor: c.surface,
          fontSize: ui.type.label,
        },
        props.style,
      ]}
    />
  );
}

export function Copy({
  children,
  centered = false,
  muted = false,
  small = false,
  translate = true,
}: {
  children: ReactNode;
  centered?: boolean;
  muted?: boolean;
  small?: boolean;
  translate?: boolean;
}) {
  const { colors: c } = useTheme();
  return (
    <Text
      translate={translate}
      style={{
        textAlign: centered ? 'center' : undefined,
        color: muted ? c.muted : c.text,
        fontSize: small ? ui.type.caption : ui.type.label,
        lineHeight: small ? 19 : 23,
      }}
    >
      {children}
    </Text>
  );
}

export function ErrorNotice({ error, centered }: { error: unknown; centered?: boolean }) {
  const { colors: c } = useTheme();
  return error ? (
    <Text accessibilityRole="alert" style={{ color: c.danger, fontSize: ui.type.caption, lineHeight: 20, textAlign: centered ? 'center' : undefined }}>
      {error instanceof Error ? error.message : String(error)}
    </Text>
  ) : null;
}

export function Loading() {
  const { colors: c } = useTheme();
  const reduced = useMotionPaused();
  const opacity = useRef(new Animated.Value(reduced ? 1 : 0)).current;
  const scale = useRef(new Animated.Value(reduced ? 1 : 0.96)).current;
  useEffect(() => {
    if (reduced) {
      opacity.setValue(1);
      scale.setValue(1);
      return;
    }
    const enter = Animated.parallel([
      Animated.timing(opacity, {
        toValue: 1,
        duration: 420,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(scale, {
        toValue: 1,
        duration: 520,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]);
    enter.start();
    const pulse = Animated.loop(
      Animated.sequence([
        Animated.timing(scale, {
          toValue: 1.03,
          duration: 900,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(scale, {
          toValue: 1,
          duration: 900,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ]),
    );
    const delay = setTimeout(() => pulse.start(), 520);
    return () => {
      clearTimeout(delay);
      enter.stop();
      pulse.stop();
    };
  }, [opacity, scale, reduced]);
  return (
    <View
      style={{
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: c.background,
        padding: 32,
        gap: 18,
      }}
    >
      <Animated.View style={{ opacity, transform: [{ scale }], alignItems: 'center', gap: 16 }}>
        <Text
          translate={false}
          style={{ fontSize: ui.type.title, fontWeight: '600', color: c.text, letterSpacing: -0.2 }}
        >
          {BRAND_NAME}
        </Text>
        <FoolSpinner size={28} />
      </Animated.View>
    </View>
  );
}

export function Panel({
  accessibilityLabel,
  children,
  style,
  testID,
}: {
  children: ReactNode;
  style?: ViewStyle;
  accessibilityLabel?: string;
  testID?: string;
}) {
  const { colors: c } = useTheme();
  return (
    <View
      testID={testID}
      accessibilityLabel={accessibilityLabel}
      style={[
        {
          ...cardFrame,
          borderColor: c.border,
          backgroundColor: c.raised,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

export function Page({
  title,
  children,
  wide = false,
}: {
  title: string;
  children: ReactNode;
  wide?: boolean;
}) {
  const { colors: c } = useTheme();
  const router = useRouter();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.background }}>
      <ScrollView
        style={{ flex: 1, backgroundColor: c.background }}
        contentContainerStyle={{
          width: '100%',
          maxWidth: wide ? 1440 : 740,
          alignSelf: 'center',
          padding: 24,
          gap: 18,
          paddingBottom: 60,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <Button secondary label="Back to conversations" onPress={() => router.replace('/')}>
            ← Back
          </Button>
          <Text style={{ fontSize: 22, fontWeight: '600', color: c.text }}>{title}</Text>
        </View>
        {children}
      </ScrollView>
    </SafeAreaView>
  );
}

export function Choice({
  children,
  selected,
  onPress,
  disabled = false,
  label,
}: {
  children: ReactNode;
  selected: boolean;
  onPress: () => void;
  disabled?: boolean;
  label?: string;
}) {
  const { colors: c } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected, disabled }}
      aria-pressed={selected}
      disabled={disabled}
      onPress={onPress}
      style={({ hovered, pressed }) => ({
        minHeight: ui.target,
        paddingHorizontal: 14,
        paddingVertical: 9,
        borderRadius: ui.radius.pill,
        borderWidth: 1,
        borderColor: selected ? c.text : c.border,
        backgroundColor: selected ? c.selected : hovered ? c.hover : 'transparent',
        opacity: disabled ? 0.45 : pressed ? 0.78 : 1,
      })}
    >
      <Text style={{ fontSize: ui.type.action, color: c.text, fontWeight: selected ? '600' : '500' }}>
        {children}
      </Text>
    </Pressable>
  );
}

export function TabBar({
  items,
  value,
  onChange,
  label,
}: {
  items: { value: string; label: string }[];
  value: string;
  onChange: (value: string) => void;
  label: string;
}) {
  const { colors: c } = useTheme();
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityLabel={label}
      style={{ flexGrow: 0, borderBottomWidth: 1, borderColor: c.border }}
      contentContainerStyle={{ gap: 8, paddingBottom: 12 }}
    >
      {items.map((item) => (
        <Choice
          key={item.value}
          selected={item.value === value}
          onPress={() => onChange(item.value)}
        >
          {item.label}
        </Choice>
      ))}
    </ScrollView>
  );
}
