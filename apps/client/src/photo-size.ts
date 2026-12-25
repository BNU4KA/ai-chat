import { Platform, type ImageLoadEvent } from 'react-native';

export function photoSize(event: ImageLoadEvent) {
  const source = event.nativeEvent.source;
  // React Native Web forwards the browser load event instead of source dimensions.
  const target =
    Platform.OS === 'web' &&
    'target' in event.nativeEvent &&
    event.nativeEvent.target instanceof HTMLImageElement
      ? event.nativeEvent.target
      : null;
  const width = target?.naturalWidth ?? source?.width;
  const height = target?.naturalHeight ?? source?.height;
  return { width, height };
}
