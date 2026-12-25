import { useState } from 'react';
import {
  Image,
  Modal,
  Platform,
  Pressable as Backdrop,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { photoSize } from './photo-size';
import { ChatGptIcon } from './chatgpt-icons';
import { FoolSpinner } from './fool-spinner';
import { Pressable, Text } from './locale-ui';
import { useMotionPaused } from './motion';

export function ImageViewer({
  url,
  name,
  onClose,
}: {
  url: string | null;
  name: string;
  onClose: () => void;
}) {
  const paused = useMotionPaused();
  if (!url) return null;
  return (
    <Modal
      transparent
      visible
      onRequestClose={onClose}
      animationType={paused || Platform.OS === 'web' ? 'none' : 'fade'}
      statusBarTranslucent
      navigationBarTranslucent
      supportedOrientations={['portrait', 'landscape']}
    >
      <Photo key={url} url={url} name={name} onClose={onClose} />
    </Modal>
  );
}

function Photo({ url, name, onClose }: { url: string; name: string; onClose: () => void }) {
  const inset = useSafeAreaInsets();
  const window = useWindowDimensions();
  const [ratio, setRatio] = useState<number>();
  const [failed, setFailed] = useState(false);
  const margin = window.width >= 720 ? 32 : 8;
  const vertical = Math.min(60, window.height * 0.1);
  const width = Math.max(1, window.width - inset.left - inset.right - 2 * margin);
  const height = Math.max(1, window.height - inset.top - inset.bottom - 2 * vertical);
  const fitted = ratio
    ? { width: Math.min(width, height * ratio), height: Math.min(height, width / ratio) }
    : { width, height };
  return (
    <View
      testID="photo-viewer"
      accessibilityViewIsModal
      onAccessibilityEscape={onClose}
      style={[
        styles.viewer,
        {
          paddingLeft: inset.left + margin,
          paddingRight: inset.right + margin,
          paddingTop: inset.top + vertical,
          paddingBottom: inset.bottom + vertical,
        },
      ]}
    >
      <Backdrop accessible={false} style={StyleSheet.absoluteFill} onPress={onClose} />
      {failed ? (
        <Text style={{ color: '#fff' }}>Attachment temporarily unavailable</Text>
      ) : (
        <Image
          testID="viewer-photo"
          accessibilityLabel={name}
          source={{ uri: url }}
          resizeMode="contain"
          style={[styles.image, fitted]}
          onLoad={(event) => {
            const size = photoSize(event);
            setRatio(size.width && size.height ? size.width / size.height : 1);
          }}
          onError={() => setFailed(true)}
        />
      )}
      {!ratio && !failed && (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.center]}>
          <FoolSpinner />
        </View>
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Close image"
        onPress={onClose}
        style={({ hovered, pressed }) => [
          styles.close,
          styles.center,
          {
            top: inset.top + 8,
            right: inset.right + 12,
            backgroundColor: hovered || pressed ? '#444' : '#242424',
          },
        ]}
      >
        <ChatGptIcon name="close" size={22} color="#fff" />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  viewer: {
    flex: 1,
    backgroundColor: 'rgba(5,5,6,0.96)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  center: { alignItems: 'center', justifyContent: 'center' },
  image: { borderRadius: 10, overflow: 'hidden' },
  close: { position: 'absolute', width: 44, height: 44, borderRadius: 22 },
});
