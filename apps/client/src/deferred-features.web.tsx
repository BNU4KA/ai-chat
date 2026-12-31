import { useEffect, useState, type ComponentProps } from 'react';
import { View } from 'react-native';
import { WidgetCard } from './generative-ui/card';
import { MapLegend, mapEntries, mapHeight } from './generative-ui/map-frame';
import { Button, Copy } from './ui';
import { useTheme } from './theme';
import type Editor from './draft-editor';
import type { WidgetMap as MapView } from './generative-ui/widget-map';

export type { DraftCursor } from './draft-editor';

// Synchronous remounts matter when moving the editor between a sheet and a
// panel. Cache the module, not a document, its cursor or any widget props.
function deferred<T>(load: () => Promise<T>) {
  let ready: T | undefined;
  let pending: Promise<T> | undefined;
  return function useFeature() {
    const [module, setModule] = useState(() => ready);
    const [failed, setFailed] = useState(false);
    useEffect(() => {
      if (module || failed) return;
      let active = true;
      pending ??= load()
        .then((result) => (ready = result))
        .finally(() => {
          pending = undefined;
        });
      void pending.then(
        (result) => {
          if (active) setModule(() => result);
        },
        () => {
          if (active) setFailed(true);
        },
      );
      return () => {
        active = false;
      };
    }, [module, failed]);
    return { module, retry: failed ? () => setFailed(false) : undefined };
  };
}

const useEditor = deferred(() => import('./draft-editor'));
const useMap = deferred(() => import('./generative-ui/widget-map'));

function Placeholder({ retry, error }: { retry?: () => void; error: string }) {
  return (
    <View
      accessibilityLiveRegion="polite"
      style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 }}
    >
      <Copy muted>{retry ? error : 'Loading…'}</Copy>
      {retry && (
        <Button secondary onPress={retry}>
          Try again
        </Button>
      )}
    </View>
  );
}

export function DraftDocument(props: ComponentProps<typeof Editor>) {
  const { module, retry } = useEditor();
  if (!module) return <Placeholder retry={retry} error="Could not load the document editor." />;
  const Document = module.default;
  return <Document {...props} />;
}

export function WidgetMap(props: ComponentProps<typeof MapView>) {
  const { module, retry } = useMap();
  const { colors } = useTheme();
  const [width, setWidth] = useState(300);
  if (module) return <module.WidgetMap {...props} initialWidth={width} />;
  return (
    <WidgetCard title={props.spec.title} testID="map-placeholder">
      <View
        onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
        style={{
          height: mapHeight(width),
          backgroundColor: colors.raised,
          borderRadius: 14,
        }}
      >
        <Placeholder retry={retry} error="Could not load the map." />
      </View>
      <View style={{ height: 42 }} />
      <MapLegend entries={mapEntries(props.spec)} />
    </WidgetCard>
  );
}
