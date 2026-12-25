import { useLayoutEffect, useRef, type ComponentRef } from 'react';
import { Platform, type TextInputProps } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Pressable, TextInput } from './locale-ui';
import { useTheme } from './theme';

const paths = {
  undo: 'M9 5 4 10l5 5M4 10h10a6 6 0 0 1 6 6v2',
  redo: 'm15 5 5 5-5 5m5-5H10a6 6 0 0 0-6 6v2',
  bullet: 'M9 6h12M9 12h12M9 18h12M3 6h1M3 12h1M3 18h1',
  numbered: 'M10 6h11M10 12h11M10 18h11M3 5l2-1v5m-2 0h4m-4 6a2 2 0 1 1 3 1l-3 3h4',
  paragraph: 'M12 20V5H9a4 4 0 0 0 0 8h3m0-8h8m-3 0v15',
  heading: 'M5 5v14M19 5v14M5 12h14',
  trash: 'M3 6h18M9 6V3h6v3M6 6l1 14h10l1-14M10 10v6m4-6v6',
  table: 'M3 4h18v16H3zM3 10h18M3 15h18M12 4v16',
  back: 'm15 5-7 7 7 7',
  plus: 'M5 12h14M12 5v14',
  check: 'm4 12 5 5L20 6',
};

type Icon = keyof typeof paths;
export function DraftIcon({ icon, color, size = 19 }: { icon: Icon; color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d={paths[icon]} stroke={color} strokeWidth={1.85} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

export function DraftControl({ icon, label, active, onPress }: {
  icon: Icon;
  label: string;
  active?: boolean;
  onPress?: () => void;
}) {
  const { colors: c } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !onPress, selected: active }}
      disabled={!onPress}
      onPress={onPress}
      style={({ hovered, pressed }) => ({
        flexShrink: 1, width: 44, height: 40, alignItems: 'center', justifyContent: 'center',
        borderRadius: 10, opacity: onPress ? 1 : 0.3,
        backgroundColor: active ? c.infoSoft : hovered || pressed ? c.hover : 'transparent',
      })}
    >
      <DraftIcon icon={icon} color={active ? c.info : icon === 'trash' ? c.muted : c.text} />
    </Pressable>
  );
}

// Let the page own scrolling. Resize the textarea when text or panel width changes.
export function DraftInput(props: TextInputProps) {
  const ref = useRef<ComponentRef<typeof TextInput>>(null);
  useLayoutEffect(() => {
    if (Platform.OS !== 'web') return;
    const node = ref.current as unknown as HTMLTextAreaElement;
    if (!node) return;
    const fit = () => {
      node.style.height = '0px';
      node.style.height = (node.scrollHeight + node.offsetHeight - node.clientHeight) + 'px';
    };
    fit();
    let width = node.clientWidth;
    const observer = new ResizeObserver(() => {
      if (width === node.clientWidth) return;
      width = node.clientWidth;
      fit();
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [props.value, props.style]);
  return (
    <TextInput
      {...props}
      ref={ref}
      multiline
      scrollEnabled={false}
      textAlignVertical="top"
      style={[props.style, Platform.OS === 'web' && ({ resize: 'none', overflow: 'hidden' } as object)]}
    />
  );
}
