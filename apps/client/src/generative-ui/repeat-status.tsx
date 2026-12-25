import { useContext, useEffect, useRef } from 'react';
import { AccessibilityInfo, Platform, StyleSheet } from 'react-native';
import { Text } from '../typography';
import { useTheme } from '../theme';
import { WidgetPanelVisibility } from './panel-visibility';

interface RepeatStatusProps {
  empty: boolean;
}

const noMatches = 'No matching items.';
const announceEmpty = Platform.select({
  ios: () => AccessibilityInfo.announceForAccessibilityWithOptions(noMatches, { queue: true }),
});

export function WidgetRepeatStatus({ empty }: RepeatStatusProps) {
  const { colors } = useTheme();
  const visible = useContext(WidgetPanelVisibility);
  const wasEmpty = useRef(empty);
  useEffect(() => {
    if (visible && empty && !wasEmpty.current) announceEmpty?.();
    wasEmpty.current = empty;
  }, [empty, visible]);

  return (
    <Text
      testID="widget-repeat-status"
      accessibilityLiveRegion="polite"
      style={empty ? { color: colors.muted } : styles.placeholder}
    >
      {empty ? noMatches : ''}
    </Text>
  );
}

const styles = StyleSheet.create({ placeholder: { position: 'absolute' } });
