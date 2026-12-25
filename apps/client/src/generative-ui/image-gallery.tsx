import { useCallback, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { Text } from '../typography';
import { useQuery } from '@tanstack/react-query';
import { galleryStatusSchema } from '@ai-chat/contracts';
import { api, ApiError } from '../api';
import { useTheme } from '../theme';
import { Button, Copy } from '../ui';
import { GalleryImage } from './gallery-image';

interface ImageGalleryProps {
  id: string | null;
  title: string;
  owner?: string;
  message?: string;
}

const headingProps = Platform.select({ web: { 'aria-level': 2 } });

export function ImageGallery({ id, title, owner, message }: ImageGalleryProps) {
  const { colors } = useTheme();
  const [visible, setVisible] = useState(false);
  const toggle = useCallback(() => setVisible((open) => !open), []);
  const path = `/v1/messages/${message}/image-galleries/${id}`;
  const enabled = !!(id && owner && message);
  const gallery = useQuery({
    queryKey: ['image-gallery', owner, message, id],
    queryFn: async ({ signal }) => galleryStatusSchema.parse(await api<unknown>(path, { signal })),
    enabled,
    staleTime: 3000,
    refetchInterval: (query) => (query.state.data?.status === 'pending' ? 1500 : false),
    retry: false,
  });
  const retry = useCallback(() => void gallery.refetch(), [gallery.refetch]);
  const lostAccess =
    gallery.error instanceof ApiError && [401, 403, 404].includes(gallery.error.status);
  const ready = gallery.data?.status === 'ready' ? gallery.data : undefined;
  return (
    <View testID="generative-ui-image_gallery" style={styles.gallery}>
      <Text accessibilityRole="header" {...headingProps} style={[styles.title, { color: colors.text }]}>
        {title}
      </Text>
      {!enabled || lostAccess || gallery.data?.status === 'unavailable' ? (
        <Copy small muted>
          Image gallery unavailable.
        </Copy>
      ) : gallery.isError && !ready ? (
        <Button onPress={retry} secondary>
          Retry gallery
        </Button>
      ) : !ready ? (
        <View accessibilityLiveRegion="polite" style={styles.placeholder}>
          <Copy small muted>
            Finding images…
          </Copy>
        </View>
      ) : (
        <>
          <Button onPress={toggle} secondary expanded={visible}>
            {visible ? 'Hide images' : 'Show images'}
          </Button>
          {visible && owner && (
            <View style={styles.images}>
              {ready.images.map((image) => (
                <GalleryImage
                  key={image.id}
                  image={image}
                  path={`${path}/images/${image.id}`}
                  owner={owner}
                />
              ))}
            </View>
          )}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  gallery: { gap: 8, maxWidth: 740 },
  title: { fontWeight: '600' },
  images: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  placeholder: { minHeight: 40, justifyContent: 'center' },
});
