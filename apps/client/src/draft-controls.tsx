import { ui } from './ui-tokens';
import Svg, { Path } from 'react-native-svg';
import { Pressable } from './locale-ui';
import { useTheme } from './theme';

import { paths, type Icon } from './draft-icons';
export function DraftIcon({
  icon,
  color,
  size = ui.icon.primary,
}: {
  icon: Icon;
  color: string;
  size?: number;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d={paths[icon]}
        stroke={color}
        strokeWidth={1.85}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function DraftControl({
  icon,
  label,
  active,
  onPress,
}: {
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
        flexShrink: 1,
        width: ui.target,
        height: ui.target,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: 10,
        opacity: onPress ? 1 : 0.3,
        backgroundColor: active ? c.infoSoft : hovered || pressed ? c.hover : 'transparent',
      })}
    >
      <DraftIcon icon={icon} color={active ? c.info : icon === 'trash' ? c.muted : c.text} />
    </Pressable>
  );
}
