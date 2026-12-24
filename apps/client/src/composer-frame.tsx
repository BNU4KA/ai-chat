import { ui } from './ui-tokens';
import type { ReactNode } from 'react';
import Animated, { LinearTransition } from 'react-native-reanimated';

import { useTheme } from './theme';

const resize = LinearTransition.duration(170);

export function ComposerFrame({
  focused,
  compact = false,
  onDropFiles: _onDropFiles,
  children,
}: {
  focused: boolean;
  compact?: boolean;
  onDropFiles?: (files: File[]) => void;
  children: ReactNode;
}) {
  const { colors: c, isDark } = useTheme();
  return (
    <Animated.View
      layout={resize}
      testID="composer-frame"
      style={{
        borderWidth: 1,
        borderColor: isDark
          ? focused
            ? 'rgba(255, 255, 255, 0.2)'
            : 'rgba(255, 255, 255, 0.08)'
          : focused
            ? 'rgba(13, 13, 13, 0.32)'
            : 'rgba(13, 13, 13, 0.1)',
        borderRadius: compact ? ui.radius.sheet : ui.radius.bubble,
        minHeight: compact ? 52 : undefined,
        backgroundColor: c.composer,
        paddingHorizontal: compact ? 7 : 12,
        paddingTop: compact ? 7 : 10,
        paddingBottom: compact ? 7 : 10,
        gap: compact ? 0 : 6,
        justifyContent: 'center',
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: isDark ? 0.24 : 0.06,
        shadowRadius: 12,
        elevation: 3,
      }}
    >
      {children}
    </Animated.View>
  );
}
