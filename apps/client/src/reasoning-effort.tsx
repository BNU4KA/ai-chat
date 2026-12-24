import { type ComponentRef, useEffect, useRef, useState } from 'react';
import {
  Modal,
  Platform,
  StyleSheet,
  View,
  useWindowDimensions,
  type GestureResponderEvent,
} from 'react-native';
import Animated, { FadeIn, ZoomIn } from 'react-native-reanimated';
import { effortAt, effortStep, heldEffort } from './chat-gestures';
import { ChatGptIcon } from './chatgpt-icons';
import { useLocale } from './locale';
import { Pressable, Text } from './locale-ui';
import { haptic, useMotionPaused } from './motion';
import { useTheme } from './theme';
import { ui } from './ui-tokens';

export type ReasoningEffort = 'low' | 'medium' | 'high';
const reveal = FadeIn.duration(130);
const pop = ZoomIn.springify().damping(16).stiffness(240);
const labels = { low: 'Low', medium: 'Medium', high: 'High' };
const label = (v: ReasoningEffort | null) => (v ? labels[v] : 'Default');

export function ReasoningEffortButton({
  efforts,
  value,
  wide,
  onSelect,
}: {
  efforts: ReasoningEffort[];
  value: ReasoningEffort | null;
  wide: boolean;
  onSelect: (value: ReasoningEffort | null) => void;
}) {
  const { colors: c } = useTheme();
  const { t } = useLocale();
  const reduced = useMotionPaused();
  const { height } = useWindowDimensions();
  const options = [null, ...efforts];
  const [bottom, setBottom] = useState<number | null>(null);
  const [held, setHeld] = useState(false);
  const [preview, setPreview] = useState<number | null>(null);
  const [width, setWidth] = useState(1);
  const [offset, setOffset] = useState<number | null>(null);
  const trackStart = useRef<number | null>(null);
  const index = preview ?? Math.max(0, options.indexOf(value));
  const trigger = useRef<ComponentRef<typeof View>>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const holding = useRef(false);
  const suppressClick = useRef(false);
  function clearTimer() {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  }
  useEffect(() => clearTimer, []);
  function open() {
    trigger.current?.measureInWindow((_x, y) =>
      setBottom(Math.max(12, Math.min(height - 190, height - y - 26))),
    );
  }
  function finish(next?: number | null) {
    clearTimer();
    start.current = null;
    holding.current = false;
    setHeld(false);
    setPreview(null);
    setOffset(null);
    trackStart.current = null;
    setBottom(null);
    if (next != null && options[next] !== undefined && options[next] !== value)
      onSelect(options[next]);
  }
  function holdIndex({ nativeEvent: e }: GestureResponderEvent) {
    return start.current
      ? heldEffort(e.pageX - start.current.x, e.pageY - start.current.y, options.length)
      : null;
  }
  function trackOffset({ nativeEvent: e }: GestureResponderEvent) {
    if (
      trackStart.current === null ||
      Math.abs(e.pageY - trackStart.current) > 60 ||
      e.touches.length > 1
    )
      return null;
    return Math.max(0, Math.min(e.locationX - 18, width - 36));
  }
  function drag(event: GestureResponderEvent) {
    const x = trackOffset(event);
    setOffset(x);
    highlight(x === null ? null : effortAt(x, width - 36, options.length));
  }
  function finishHold(event: GestureResponderEvent) {
    const tap = start.current && !holding.current;
    const moved = start.current && Math.abs(event.nativeEvent.pageY - start.current.y) > 10;
    finish(holding.current && moved ? holdIndex(event) : null);
    if (tap) open();
    requestAnimationFrame(() => {
      suppressClick.current = false;
    });
  }
  function highlight(next: number | null) {
    if (next !== preview && next !== null) haptic();
    setPreview(next);
  }
  const position = offset ?? (Math.max(0, width - 36) * index) / efforts.length;
  return (
    <View
      ref={trigger}
      collapsable={false}
      testID="effort-trigger"
      onStartShouldSetResponderCapture={() => true}
      onResponderGrant={({ nativeEvent: e }) => {
        suppressClick.current = true;
        start.current = { x: e.pageX, y: e.pageY };
        clearTimer();
        timer.current = setTimeout(() => {
          holding.current = true;
          setHeld(true);
          highlight(0);
        }, 350);
      }}
      onResponderMove={(event) => {
        if (event.nativeEvent.touches.length > 1) return finish();
        if (holding.current) highlight(holdIndex(event));
        else if (
          start.current &&
          Math.hypot(
            event.nativeEvent.pageX - start.current.x,
            event.nativeEvent.pageY - start.current.y,
          ) > 12
        )
          finish();
      }}
      onResponderRelease={finishHold}
      onResponderTerminate={() => {
        suppressClick.current = false;
        finish();
      }}
    >
      <Pressable
        testID="reasoning-effort-button"
        accessibilityRole="button"
        accessibilityLabel={t('Reasoning effort') + ' · ' + t(label(value))}
        aria-expanded={bottom !== null}
        accessibilityState={{ expanded: bottom !== null }}
        onPress={(e) => {
          if (!suppressClick.current || (e.nativeEvent as { detail?: number }).detail === 0) open();
        }}
        style={({ hovered, pressed }) => ({
          height: 34,
          minWidth: 34,
          paddingHorizontal: wide ? 10 : 0,
          borderRadius: 17,
          flexDirection: 'row',
          gap: 6,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor:
            value || held ? c.infoSoft : hovered || pressed ? c.hover : 'transparent',
        })}
      >
        <ChatGptIcon name="sliders" size={17} color={value ? c.info : c.muted} />
        {wide && (
          <Text style={{ fontSize: 13, fontWeight: '500', color: value ? c.info : c.muted }}>
            {value ? labels[value] : 'Effort'}
          </Text>
        )}
      </Pressable>
      {held && (
        <Animated.View
          entering={Platform.OS === 'web' ? undefined : reveal}
          pointerEvents="none"
          testID="effort-hold"
          style={{
            position: 'absolute',
            right: -4,
            bottom: -5,
            width: 148,
            borderRadius: 22,
            backgroundColor: c.surface,
            borderWidth: 1,
            borderColor: c.border,
            flexDirection: 'column-reverse',
            elevation: 6,
          }}
        >
          {options.map((option, i) => (
            <View
              key={label(option)}
              style={{
                height: effortStep,
                flexDirection: 'row',
                justifyContent: 'flex-end',
                alignItems: 'center',
                gap: 12,
                paddingRight: 14,
              }}
            >
              <Text
                style={{
                  fontWeight: preview === i ? '600' : '400',
                  fontSize: preview === i ? 16 : 14,
                  color: preview === i ? c.text : c.muted,
                }}
              >
                {label(option)}
              </Text>
              <View
                style={{ width: 16, height: 16, alignItems: 'center', justifyContent: 'center' }}
              >
                {preview === i ? (
                  <Animated.View
                    entering={pop}
                    style={{ width: 16, height: 16, borderRadius: 8, backgroundColor: ui.blue }}
                  />
                ) : (
                  <View
                    style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: c.subtle }}
                  />
                )}
              </View>
            </View>
          ))}
        </Animated.View>
      )}
      <Modal
        visible={bottom !== null}
        transparent
        animationType={reduced || Platform.OS === 'web' ? 'none' : 'fade'}
        onRequestClose={() => finish()}
      >
        <View
          style={{
            flex: 1,
            justifyContent: 'flex-end',
            alignItems: 'center',
            paddingHorizontal: 12,
            paddingBottom: bottom ?? 12,
            backgroundColor: 'rgba(0,0,0,0.18)',
            ...(Platform.OS === 'web' ? { backdropFilter: 'blur(6px)' } : {}),
          }}
        >
          <Pressable
            accessibilityLabel="Close dialog"
            style={StyleSheet.absoluteFill}
            onPress={() => finish()}
          />
          <View
            testID="effort-picker"
            style={{
              width: '100%',
              maxWidth: 380,
              padding: 12,
              gap: 8,
              borderRadius: ui.radius.sheet,
              backgroundColor: c.surface,
              borderWidth: 1,
              borderColor: c.border,
              ...(Platform.OS === 'web' ? { boxShadow: ui.floatingShadow } : { elevation: 6 }),
            }}
          >
            <Text
              accessibilityLiveRegion="polite"
              style={{ textAlign: 'center', fontWeight: '600', color: c.text }}
            >
              {t('Reasoning effort') + ' · ' + t(label(options[index] ?? null))}
            </Text>
            <View
              testID="effort-track"
              onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
              onStartShouldSetResponder={() => true}
              onResponderGrant={(e) => {
                trackStart.current = e.nativeEvent.pageY;
                drag(e);
              }}
              onResponderMove={drag}
              onResponderRelease={(e) => {
                const x = trackOffset(e);
                finish(x === null ? null : effortAt(x, width - 36, options.length));
              }}
              onResponderTerminate={() => finish()}
              style={{ height: 44, justifyContent: 'center' }}
            >
              <View
                pointerEvents="none"
                style={{
                  height: 36,
                  borderRadius: 18,
                  backgroundColor: c.control,
                  justifyContent: 'center',
                }}
              >
                <View
                  style={{
                    position: 'absolute',
                    left: 0,
                    width: position + 36,
                    height: 36,
                    borderRadius: 18,
                    backgroundColor: ui.blue,
                  }}
                />
                <View
                  style={{
                    flexDirection: 'row',
                    justifyContent: 'space-between',
                    paddingHorizontal: 16,
                  }}
                >
                  {options.map((option, i) => (
                    <View
                      key={label(option)}
                      style={{
                        width: 4,
                        height: 4,
                        borderRadius: 2,
                        backgroundColor: i <= index ? '#fff' : c.muted,
                      }}
                    />
                  ))}
                </View>
                <View
                  style={{
                    position: 'absolute',
                    left: position + 3,
                    width: 30,
                    height: 30,
                    borderRadius: 15,
                    backgroundColor: '#fff',
                    elevation: 3,
                  }}
                />
              </View>
            </View>
            <View accessibilityRole="radiogroup" accessibilityLabel={t('Reasoning effort')} style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
              {options.map((option, i) => (
                <Pressable
                  key={label(option)}
                  testID={'reasoning-effort-' + (option ?? 'default')}
                  accessibilityRole="radio"
                  aria-checked={option === value}
                  accessibilityState={{ checked: option === value }}
                  onPress={() => finish(i)}
                  style={{
                    flexGrow: 1,
                    minHeight: 44,
                    paddingHorizontal: 6,
                    borderRadius: 22,
                    justifyContent: 'center',
                    alignItems: 'center',
                    backgroundColor: index === i ? c.infoSoft : 'transparent',
                  }}
                >
                  <Text
                    style={{
                      fontSize: 13,
                      color: index === i ? c.text : c.muted,
                      fontWeight: index === i ? '600' : '400',
                    }}
                  >
                    {label(option)}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}
