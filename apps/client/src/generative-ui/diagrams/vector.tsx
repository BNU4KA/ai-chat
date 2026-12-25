import { WidgetCard } from '../card';
import { StyleSheet, View } from 'react-native';
import { Text } from '../../typography';
import { Circle, Path, Rect, Svg } from 'react-native-svg';
import type { UiDiagram } from '@ai-chat/contracts';
import { useTheme } from '../../theme';

interface VectorProps {
  spec: Extract<UiDiagram, { kind: 'vector' }>;
}

export function WidgetVector({ spec }: VectorProps) {
  const { colors } = useTheme();
  const tones = {
    neutral: colors.muted,
    accent: colors.accent,
    info: colors.info,
    success: colors.success,
  };
  const aspectRatio = spec.width / spec.height;
  const frame = { aspectRatio, maxWidth: Math.min(384, 384 * aspectRatio) };

  const descriptionColor = { color: colors.muted };

  return (
    <WidgetCard title={spec.title} testID="generative-ui-diagram-vector">
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[styles.frame, frame]}
      >
        <Svg aria-hidden width="100%" height="100%" viewBox={`0 0 ${spec.width} ${spec.height}`}>
          {spec.shapes.map((shape, index) => {
            const color = tones[shape.tone];
            switch (shape.type) {
              case 'rect':
                return (
                  <Rect
                    key={index}
                    x={shape.x}
                    y={shape.y}
                    width={shape.width}
                    height={shape.height}
                    fill={color}
                  />
                );
              case 'circle':
                return (
                  <Circle key={index} cx={shape.x} cy={shape.y} r={shape.radius} fill={color} />
                );
              case 'line':
                return (
                  <Path
                    key={index}
                    d={`M ${shape.from.x} ${shape.from.y} L ${shape.to.x} ${shape.to.y}`}
                    fill="none"
                    stroke={color}
                    strokeWidth={2}
                  />
                );
              case 'polygon':
                return (
                  <Path
                    key={index}
                    d={`M ${shape.points.map(({ x, y }) => `${x} ${y}`).join(' L ')} Z`}
                    fill={color}
                  />
                );
            }
          })}
        </Svg>
      </View>
      <Text selectable style={descriptionColor}>
        {spec.description}
      </Text>
    </WidgetCard>
  );
}

const styles = StyleSheet.create({
  frame: { width: '100%' },
});
