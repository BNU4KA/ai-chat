import { forwardRef, type ComponentRef, type KeyboardEvent, type ReactNode } from 'react';
import {
  Platform,
  Pressable as NativePressable,
  TextInput as NativeInput,
  type TextProps,
  type PressableProps,
  type TextInputProps,
} from 'react-native';
import { useLocale } from './locale';
import { androidType, Text as NativeText } from './typography';

export function Text({
  children,
  translate = true,
  ...props
}: TextProps & { translate?: boolean }) {
  const { t } = useLocale();
  const localize = (child: ReactNode): ReactNode =>
    typeof child === 'string' ? t(child) : Array.isArray(child) ? child.map(localize) : child;
  return (
    <NativeText
      {...props}
      accessibilityLabel={props.accessibilityLabel ? t(props.accessibilityLabel) : undefined}
    >
      {translate ? localize(children) : children}
    </NativeText>
  );
}
// React Native Web handles Enter on all pressables, but Space only on buttons.
function activateChoice(nativeEvent: unknown) {
  const event = nativeEvent as KeyboardEvent<HTMLElement>;
  if (event.key !== ' ' || event.target !== event.currentTarget) return;
  event.preventDefault();
  if (!event.repeat) event.currentTarget.click();
}

export const Pressable = forwardRef<ComponentRef<typeof NativePressable>, PressableProps>(
  function LocalizedPressable(props, ref) {
    const { t } = useLocale();
    const choice = Platform.OS === 'web' && !props.disabled &&
      (props.accessibilityRole === 'radio' || props.accessibilityRole === 'checkbox' ||
        props.accessibilityRole === 'switch');
    return (
      <NativePressable
        {...(choice ? { onKeyDown: activateChoice } : {})}
        {...props}
        ref={ref}
        accessibilityLabel={props.accessibilityLabel ? t(props.accessibilityLabel) : undefined}
        accessibilityHint={props.accessibilityHint ? t(props.accessibilityHint) : undefined}
      />
    );
  },
);
export const TextInput = forwardRef<ComponentRef<typeof NativeInput>, TextInputProps>(
  function LocalizedInput(props, ref) {
    const { t } = useLocale();
    return (
      <NativeInput
        {...props}
        style={androidType ? [androidType, props.style] : props.style}
        ref={ref}
        accessibilityLabel={props.accessibilityLabel ? t(props.accessibilityLabel) : undefined}
        placeholder={props.placeholder ? t(props.placeholder) : undefined}
      />
    );
  },
);
