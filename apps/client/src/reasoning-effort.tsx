import { ModalPanel } from './modal-panel';
import { type ComponentRef, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Platform, View, useWindowDimensions, type GestureResponderEvent } from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  ZoomIn,
} from 'react-native-reanimated';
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
  disabled = false,
  onSelect,
}: {
  efforts: ReasoningEffort[];
  value: ReasoningEffort | null;
  wide: boolean;
  disabled?: boolean;
  onSelect: (value: ReasoningEffort | null) => void;
}) {
  const { colors: c } = useTheme();
  const { t } = useLocale();

  const { height } = useWindowDimensions();
  const options = [null, ...efforts];
  const [anchor, setAnchor] = useState<{ bottom: number; id: number } | null>(null);
  const opening = useRef(0);
  const [held, setHeld] = useState(false);
  const [preview, setPreview] = useState<number | null>(null);
  const trigger = useRef<ComponentRef<typeof View>>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const holding = useRef(false);
  const suppressClick = useRef(false);
  function clearTimer() {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  }
  function reset() {
    opening.current++;
    clearTimer();
    start.current = null;
    holding.current = false;
    setHeld(false);
    setPreview(null);
    setAnchor(null);
  }
  useEffect(
    () => () => {
      opening.current++;
      clearTimer();
    },
    [],
  );
  useLayoutEffect(() => {
    if (!disabled) return;
    suppressClick.current = false;
    reset();
  }, [disabled]);
  function open() {
    if (disabled) return;
    const id = ++opening.current;
    trigger.current?.measureInWindow((_x, y) => {
      if (id === opening.current)
        setAnchor({ id, bottom: Math.max(12, Math.min(height - 190, height - y - 26)) });
    });
  }
  function finish(next?: number | null) {
    // A cached, dismissing panel can still receive a late responder release.
    if (anchor && anchor.id !== opening.current) return;
    reset();
    if (!disabled && next != null && options[next] !== undefined && options[next] !== value)
      onSelect(options[next]);
  }
  function holdIndex({ nativeEvent: e }: GestureResponderEvent) {
    return start.current
      ? heldEffort(e.pageX - start.current.x, e.pageY - start.current.y, options.length)
      : null;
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
  return (
    <>
      <View
        ref={trigger}
        collapsable={false}
        testID="effort-trigger"
        onStartShouldSetResponderCapture={() => !disabled}
        onResponderGrant={({ nativeEvent: e }) => {
          if (disabled) return;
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
          disabled={disabled}
          hitSlop={5}
          accessibilityLabel={t('Reasoning effort') + ' · ' + t(label(value))}
          aria-expanded={anchor !== null}
          accessibilityState={{ expanded: anchor !== null, disabled }}
          onPress={(e) => {
            if (!suppressClick.current || (e.nativeEvent as { detail?: number }).detail === 0)
              open();
          }}
          style={({ hovered, pressed }) => ({
            height: 34,
            opacity: disabled ? 0.4 : 1,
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
            <Text
              style={{
                fontSize: ui.type.caption,
                fontWeight: '500',
                color: value ? c.infoText : c.muted,
              }}
            >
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
      </View>
      <ModalPanel
        visible={anchor !== null}
        close={reset}
        testID="effort-picker"
        padding={16}
        gap={8}
        desktopStyle={{ position: 'absolute', bottom: anchor?.bottom ?? 12, maxWidth: 380 }}
      >
        <EffortSlider key={anchor?.id} options={options} value={value} finish={finish} />
      </ModalPanel>
    </>
  );
}

const snap = { duration: ui.motion.feedback, easing: Easing.bezier(0.2, 0, 0, 1) };
const radius = 18;

// The modal keeps its contents mounted during dismissal. Let the slider finish
// snapping during that exit without delaying the settings request.
function EffortSlider({
  options,
  value,
  finish,
}: {
  options: (ReasoningEffort | null)[];
  value: ReasoningEffort | null;
  finish: (next?: number | null) => void;
}) {
  const { colors: c } = useTheme();
  const { t } = useLocale();
  const reduced = useMotionPaused();
  const [width, setWidth] = useState(0);
  const travel = Math.max(0, width - 2 * radius);
  const last = options.length - 1;
  const cell = width / options.length;
  const selected = Math.max(0, options.indexOf(value));
  const [index, setIndex] = useState(selected);
  const preview = useRef(selected);
  const start = useRef<{ left: number; y: number } | null>(null);
  const committed = useRef(false);
  const position = useSharedValue(selected);
  const scale = useSharedValue(1);

  useLayoutEffect(() => {
    if (committed.current || start.current) {
      if (reduced) {
        position.value = preview.current;
        scale.value = 1;
      }
      return;
    }
    preview.current = selected;
    setIndex(selected);
    position.value = selected;
  }, [selected, reduced, position, scale]);

  // A single fractional stop drives the thumb, clipped fill and selected label.
  const fill = useAnimatedStyle(() => ({
    transform: [{ translateX: (position.value / last - 1) * travel }],
  }));
  const thumb = useAnimatedStyle(() => ({
    transform: [{ translateX: (position.value / last) * travel }, { scale: scale.value }],
  }));
  const selection = useAnimatedStyle(() => ({
    transform: [{ translateX: position.value * cell }],
  }));

  function highlight(next: number, feedback = true) {
    if (preview.current === next) return;
    preview.current = next;
    setIndex(next);
    if (feedback) haptic();
  }

  function settle(next: number | null) {
    if (committed.current) return;
    committed.current = true;
    start.current = null;
    const target = next ?? selected;
    highlight(target, next !== null);
    position.value = reduced ? target : withTiming(target, snap);
    scale.value = reduced ? 1 : withTiming(1, snap);
    finish(next);
  }

  function track({ nativeEvent: e }: GestureResponderEvent, phase: 'press' | 'move' | 'release') {
    if (committed.current || !travel) return;
    if (phase === 'press') {
      start.current = { left: e.pageX - e.locationX, y: e.pageY };
      if (!reduced) scale.value = withTiming(1.1, { duration: 85 });
    }
    if (!start.current) return;
    if (e.touches.length > 1) return settle(null);
    if (Math.abs(e.pageY - start.current.y) > 60) {
      if (phase === 'release') return settle(null);
      highlight(selected, false);
      position.value = reduced ? selected : withTiming(selected, snap);
      return;
    }
    const x = Math.max(0, Math.min(e.pageX - start.current.left - radius, travel));
    const next = effortAt(x, travel, options.length);
    if (phase === 'release') return settle(next);
    highlight(next);
    position.value =
      phase === 'move' ? (x / travel) * last : reduced ? next : withTiming(next, snap);
  }

  return (
    <>
      <Text
        accessibilityLiveRegion="polite"
        style={{ textAlign: 'center', fontWeight: '600', color: c.text }}
      >
        {t('Reasoning effort') + ' · ' + t(label(options[index] ?? null))}
      </Text>
      <View
        testID="effort-track"
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        onStartShouldSetResponder={() => !committed.current && travel > 0}
        onResponderGrant={(e) => track(e, 'press')}
        onResponderMove={(e) => track(e, 'move')}
        onResponderRelease={(e) => track(e, 'release')}
        onResponderTerminate={() => settle(null)}
        style={{ height: ui.target, justifyContent: 'center' }}
      >
        <View
          pointerEvents="none"
          style={{
            height: 2 * radius,
            borderRadius: radius,
            overflow: 'hidden',
            backgroundColor: c.control,
            justifyContent: 'center',
            opacity: width ? 1 : 0,
          }}
        >
          <Animated.View
            testID="effort-fill"
            style={[
              {
                position: 'absolute',
                width: '100%',
                height: 2 * radius,
                borderRadius: radius,
                backgroundColor: ui.blue,
              },
              fill,
            ]}
          />
          <View
            style={{
              flexDirection: 'row',
              justifyContent: 'space-between',
              paddingHorizontal: radius - 2,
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
          <Animated.View
            testID="effort-thumb"
            style={[
              {
                position: 'absolute',
                left: 3,
                width: 30,
                height: 30,
                borderRadius: 15,
                backgroundColor: '#fff',
                elevation: 3,
              },
              thumb,
            ]}
          />
        </View>
      </View>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={t('Reasoning effort')}
        style={{ flexDirection: 'row' }}
      >
        <Animated.View
          pointerEvents="none"
          testID="effort-selection"
          style={[
            {
              position: 'absolute',
              top: 0,
              bottom: 0,
              width: cell,
              borderRadius: ui.target / 2,
              backgroundColor: c.infoSoft,
            },
            selection,
          ]}
        />
        {options.map((option, i) => (
          <Pressable
            key={label(option)}
            testID={'reasoning-effort-' + (option ?? 'default')}
            accessibilityRole="radio"
            accessibilityLabel={label(option)}
            aria-checked={i === index}
            accessibilityState={{ checked: i === index }}
            onPress={() => settle(i)}
            style={{
              flex: 1,
              minHeight: ui.target,
              borderRadius: ui.target / 2,
              justifyContent: 'center',
              alignItems: 'center',
            }}
          >
            <Text
              style={{
                fontSize: ui.type.caption,
                textAlign: 'center',
                color: index === i ? c.text : c.muted,
                fontWeight: index === i ? '600' : '400',
              }}
            >
              {label(option)}
            </Text>
          </Pressable>
        ))}
      </View>
    </>
  );
}
