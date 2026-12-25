import { useMemo, useRef, useState, useCallback, useLayoutEffect } from 'react';
import { type ViewProps, Platform, PanResponder, Pressable, View } from 'react-native';
import { Text } from '../typography';
import { Path, Svg } from 'react-native-svg';
import type { UiWidget } from '@ai-chat/contracts';
import { useLocale } from '../locale';
import { useTheme } from '../theme';
import { WidgetCard } from './card';
import { previousRoute } from './map-routes';
import atlas from './atlas.json';

type Spec = Extract<UiWidget, { type: 'map' }>['props'];
const shapes: Record<string, { bounds: number[]; path: string }> = atlas;
const countries = Object.keys(shapes).filter((code) => !code.includes('-'));
const provinces = Object.keys(shapes).filter((code) => code.startsWith('UA-'));
const palette = [
  '#329c90',
  '#5689dc',
  '#e59749',
  '#a681ce',
  '#dc7587',
  '#96ad49',
  '#50afce',
  '#bf885b',
  '#d2bb49',
  '#8182c6',
  '#c464af',
  '#67ac74',
];

function fit(bounds: number[][], width: number, height: number) {
  const x1 = Math.min(...bounds.map((b) => b[0]!));
  const y1 = Math.min(...bounds.map((b) => b[1]!));
  const x2 = Math.max(...bounds.map((b) => b[2]!));
  const y2 = Math.max(...bounds.map((b) => b[3]!));
  return {
    x: (x1 + x2) / 2,
    y: (y1 + y2) / 2,
    scale: Math.max(0.65, (x2 - x1) / (width - 56), (y2 - y1) / (height - 56)),
  };
}

export function WidgetMap({ spec, priorText = '' }: { spec: Spec; priorText?: string }) {
  const { colors: c, isDark } = useTheme();
  const { t } = useLocale();
  const [width, setWidth] = useState(300);
  const height = Math.min(380, Math.max(250, width * 0.62));
  const [selected, select] = useState<number>();
  const [view, setView] = useState<ReturnType<typeof fit>>();
  const entries = useMemo(
    () => [
      ...spec.regions.map(({ label, code }, i) => ({
        label,
        code,
        bounds: shapes[code]!.bounds,
        color: palette[i]!,
        pin: 0,
      })),
      ...spec.markers.map(({ label, lon, lat }, i) => {
        const x = lon * 100;
        const y = (-Math.asinh(Math.tan((lat * Math.PI) / 180)) * 18000) / Math.PI;
        const name = label.replace(new RegExp(`^${i + 1}[.)]\\s+`), '') || label;
        return { label: name, code: '', bounds: [x, y, x, y], color: c.text, pin: i + 1 };
      }),
    ],
    [spec, c.text],
  );
  const routes = useMemo(() => {
    const pins = entries.filter((entry) => entry.pin);
    const lines = spec.routes ?? previousRoute(spec.markers, priorText);
    return lines.map((route) =>
      route
        .map((pin, i) => {
          const [x, y] = pins[pin - 1]!.bounds;
          return `${i ? 'L' : 'M'}${x} ${y}`;
        })
        .join(' '),
    );
  }, [entries, spec, priorText]);
  const home = useMemo(
    () =>
      fit(
        entries.map((e) => e.bounds),
        width,
        height,
      ),
    [entries, width, height],
  );
  const camera = view ?? home;
  const { x, y, scale } = camera;
  const start = useRef(camera);
  const current = useRef({ camera, moved: !!view });
  useLayoutEffect(() => {
    current.current = { camera, moved: !!view };
  }, [camera, view]);
  const pointer = useRef<{ id: number; x: number; y: number } | null>(null);
  const drag = useCallback((dx: number, dy: number) => {
    const p = start.current;
    setView({
      x: Math.max(-18000, Math.min(18000, p.x - dx * p.scale)),
      y: Math.max(-18000, Math.min(18000, p.y - dy * p.scale)),
      scale: p.scale,
    });
  }, []);
  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, g) =>
          Math.abs(g.dx) > 5 || (current.current.moved && Math.abs(g.dy) > 5),
        onPanResponderGrant: () => {
          start.current = current.current.camera;
        },
        onPanResponderMove: (_, g) => drag(g.dx, g.dy),
      }),
    [drag],
  );
  const gestures: ViewProps =
    Platform.OS === 'web'
      ? {
          onPointerDown({ nativeEvent: e }) {
            if (!e.isPrimary || e.button !== 0) return;
            start.current = current.current.camera;
            pointer.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
          },
          onPointerMove({ nativeEvent: e, currentTarget }) {
            const p = pointer.current;
            if (!p || p.id !== e.pointerId || !e.buttons) return;
            const dx = e.clientX - p.x;
            const dy = e.clientY - p.y;
            if (Math.hypot(dx, dy) < 5) return;
            if (currentTarget instanceof HTMLElement) currentTarget.setPointerCapture(p.id);
            drag(dx, dy);
          },
          onPointerUp() {
            pointer.current = null;
          },
          onPointerCancel() {
            pointer.current = null;
          },
        }
      : pan.panHandlers;
  const focus = useMemo(
    () => (i: number) => {
      const entry = entries[i]!;
      select(i);
      const target = fit([entry.bounds], width, height);
      if (entry.pin) target.scale = Math.max(0.2, Math.min(home.scale / 2, 4));
      setView(target);
    },
    [entries, height, home, width],
  );
  const zoom = (factor: number) =>
    setView({ x, y, scale: Math.max(0.15, Math.min(160, scale * factor)) });
  const reset = () => {
    select(undefined);
    setView(undefined);
  };
  const subdivide = spec.regions.some((r) => r.code.startsWith('UA-'));
  const paths = useMemo(() => {
    const codes = subdivide
      ? [...countries.filter((code) => code !== 'UA'), ...provinces]
      : countries;
    return codes.map((code) => {
      const i = spec.regions.findIndex((r) => r.code === code);
      return (
        <Path
          key={code}
          d={shapes[code]!.path}
          fillRule="evenodd"
          fill={entries[i]?.color ?? (isDark ? '#394651' : '#fafaf7')}
          stroke={selected === i ? c.text : isDark ? '#18232f' : '#a2b3bf'}
          strokeWidth={(selected === i ? 2 : 0.8) * scale}
          onPress={i >= 0 ? () => focus(i) : undefined}
        />
      );
    });
  }, [subdivide, spec.regions, entries, selected, c.text, isDark, scale, focus]);
  const left = x - (width * scale) / 2;
  const top = y - (height * scale) / 2;
  const controls = [
    { label: 'Zoom in', icon: '+', action: () => zoom(0.6) },
    { label: 'Zoom out', icon: '−', action: () => zoom(1 / 0.6) },
    { label: 'Reset map', icon: '↺', action: reset },
  ];
  return (
    <WidgetCard title={spec.title} testID="generative-ui-map">
      <View
        onLayout={(e) => setWidth(Math.max(100, e.nativeEvent.layout.width))}
        style={{
          height,
          borderRadius: 14,
          overflow: 'hidden',
          backgroundColor: isDark ? '#142938' : '#deeffa',
        }}
      >
        <View
          {...gestures}
          style={{
            flex: 1,
            ...(Platform.OS === 'web' ? { touchAction: view ? 'none' : 'pan-y', userSelect: 'none' } : {}),
          }}
        >
          <Svg
            width="100%"
            height="100%"
            viewBox={`${left} ${top} ${width * scale} ${height * scale}`}
          >
            {paths}
            {routes.map((d, i) => (
              <Path
                key={i}
                d={d}
                fill="none"
                stroke={
                  (isDark ? ['#67b7ff', '#ffbc68', '#82dfc4'] : ['#1265c5', '#b35406', '#007661'])[
                    i
                  ]
                }
                strokeWidth={3.5 * scale}
                strokeLinejoin="round"
                strokeLinecap="round"
                pointerEvents="none"
              />
            ))}
          </Svg>
          {entries.map(({ pin, bounds, label }, i) =>
            pin ? (
              <Pressable
                key={pin}
                accessibilityRole="button"
                accessibilityLabel={label}
                hitSlop={6}
                onPress={() => focus(i)}
                style={{
                  position: 'absolute',
                  left: (bounds[0]! - left) / scale - 14,
                  top: (bounds[1]! - top) / scale - 14,
                  width: 28,
                  height: 28,
                  borderRadius: 14,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: selected === i ? '#1257ae' : '#172232',
                  borderWidth: 2,
                  borderColor: '#ffffff',
                }}
              >
                <Text style={{ color: '#ffffff', fontWeight: '700' }}>{pin}</Text>
              </Pressable>
            ) : null,
          )}
        </View>
        {selected !== undefined && entries[selected] && (
          <View
            pointerEvents="none"
            style={{ position: 'absolute', top: 8, left: 8, right: 8, alignItems: 'center' }}
          >
            <Text
              numberOfLines={2}
              style={{
                color: c.text,
                backgroundColor: c.surface,
                padding: 8,
                borderRadius: 10,
                overflow: 'hidden',
                fontWeight: '600',
              }}
            >
              {entries[selected].label}
            </Text>
          </View>
        )}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Text style={{ flex: 1, color: c.muted, fontSize: 12 }}>
          {t(routes.length ? 'Schematic route' : 'Reference map')} · Natural Earth
        </Text>
        {controls.map(({ label, icon, action }) => (
          <Pressable
            key={label}
            accessibilityRole="button"
            accessibilityLabel={t(label)}
            onPress={action}
            style={{
              width: 42,
              height: 42,
              borderRadius: 21,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: c.control,
            }}
          >
            <Text style={{ color: c.text, fontSize: 22 }}>{icon}</Text>
          </Pressable>
        ))}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {entries.map(({ label, color, pin }, i) => (
          <Pressable
            key={i}
            accessibilityRole="button"
            accessibilityState={{ selected: selected === i }}
            aria-pressed={selected === i}
            onPress={() => focus(i)}
            style={{
              flexDirection: 'row',
              maxWidth: '100%',
              alignItems: 'center',
              gap: 8,
              paddingHorizontal: 10,
              paddingVertical: 8,
              minHeight: 40,
              borderRadius: 14,
              backgroundColor: selected === i ? c.selected : c.raised,
            }}
          >
            {pin ? (
              <Text
                style={{
                  color: c.accentText,
                  backgroundColor: c.text,
                  width: 21,
                  lineHeight: 21,
                  textAlign: 'center',
                  borderRadius: 11,
                  overflow: 'hidden',
                  fontSize: 12,
                }}
              >
                {pin}
              </Text>
            ) : (
              <View style={{ width: 13, height: 13, borderRadius: 4, backgroundColor: color }} />
            )}
            <Text style={{ color: c.text, fontSize: 14, flexShrink: 1 }}>{label}</Text>
          </Pressable>
        ))}
      </View>
    </WidgetCard>
  );
}
