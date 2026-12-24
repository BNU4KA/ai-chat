import { useRef, useState } from 'react';
import { View, type GestureResponderEvent } from 'react-native';
import Animated, { ZoomIn } from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';
import { ChatGptIcon } from './chatgpt-icons';
import { pullProgress } from './chat-gestures';
import { Text } from './locale-ui';
import { haptic, useMotionPaused } from './motion';
import { useTheme } from './theme';
import { ui } from './ui-tokens';

const activate = ZoomIn.springify().stiffness(280).damping(17);

export function NewChatPull({ onNew }: { onNew: () => void }) {
  const { colors: c } = useTheme();
  const reduced = useMotionPaused();
  const start = useRef<{ x: number; y: number } | null>(null);
  const [progress, setProgress] = useState(0);
  const ready = progress === 1;
  function cancel() {
    start.current = null;
    setProgress(0);
  }
  function distance({ nativeEvent: e }: GestureResponderEvent) {
    if (!start.current || e.touches.length > 1) return 0;
    return pullProgress(e.pageX - start.current.x, e.pageY - start.current.y);
  }
  return (
    <View
      testID="new-chat-pull"
      style={{
        position: 'absolute',
        top: 0,
        width: 112,
        height: 24,
        alignSelf: 'center',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 3,
      }}
      onStartShouldSetResponder={() => true}
      onResponderGrant={({ nativeEvent: e }) => {
        start.current = { x: e.pageX, y: e.pageY };
      }}
      onResponderMove={(event) => {
        if (event.nativeEvent.touches.length > 1) return cancel();
        const next = distance(event);
        if (!ready && next === 1) haptic();
        setProgress(next);
      }}
      onResponderRelease={(event) => {
        const commit = distance(event) === 1;
        cancel();
        if (commit) onNew();
      }}
      onResponderTerminate={cancel}
    >
      <View
        pointerEvents="none"
        style={{ width: 34, height: 4, backgroundColor: c.muted, opacity: 0.45, borderRadius: 2 }}
      />
      {progress > 0 && (
        <View
          pointerEvents="none"
          testID="new-chat-preview"
          style={{
            position: 'absolute',
            bottom: reduced ? 54 : 20 + progress * 48,
            alignItems: 'center',
            gap: 6,
            width: 200,
          }}
        >
          <View
            style={{
              width: 38,
              height: 38,
              borderRadius: 19,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: ready ? ui.blue : c.surface,
            }}
          >
            {ready ? (
              <Animated.View entering={reduced ? undefined : activate}>
                <ChatGptIcon name="newChat" color="#fff" size={20} />
              </Animated.View>
            ) : (
              <Svg width={38} height={38}>
                <Circle cx={19} cy={19} r={16} fill="none" stroke={c.border} strokeWidth={3} />
                <Circle
                  cx={19}
                  cy={19}
                  r={16}
                  fill="none"
                  stroke={ui.blue}
                  strokeWidth={3}
                  strokeLinecap="round"
                  strokeDasharray={[101, 101]}
                  strokeDashoffset={101 * (1 - progress)}
                  transform="rotate(-90 19 19)"
                />
              </Svg>
            )}
          </View>
          <Text
            style={{
              color: c.text,
              backgroundColor: c.background,
              fontSize: 12,
              padding: 4,
              borderRadius: 8,
            }}
          >
            {ready ? 'Release for new chat' : 'Drag up for a new chat'}
          </Text>
        </View>
      )}
    </View>
  );
}
