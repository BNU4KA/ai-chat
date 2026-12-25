import { ModalPanel } from './modal-panel';
import { Image, StyleSheet } from 'react-native';
import { Pressable, Text } from './locale-ui';

export function ImageViewer({
  url,
  name,
  onClose,
}: {
  url: string | null;
  name: string;
  onClose: () => void;
}) {

  return (
    <ModalPanel
      visible={!!url}
      close={onClose}
      tall
      desktopStyle={{ maxWidth: '100%', height: '100%' }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Close image"
        onPress={onClose}
        style={styles.backdrop}
      >
        {url ? (
          <Image
            source={{ uri: url }}
            accessibilityLabel={name}
            resizeMode="contain"
            style={styles.image}
          />
        ) : null}
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Close"
        onPress={onClose}
        style={styles.close}
      >
        <Text style={styles.closeText}>×</Text>
      </Pressable>
    </ModalPanel>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.86)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  image: { width: '100%', height: '100%' },
  close: {
    position: 'absolute',
    top: 16,
    right: 16,
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
  },
  closeText: { color: '#ffffff', fontSize: 28, lineHeight: 30 },
});
