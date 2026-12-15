import { useCallback, useMemo, useState } from 'react';
import { Image, Platform, StyleSheet, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { galleryDeliverySchema, type GalleryImage as GalleryImageData } from '@ai-chat/contracts';
import { api } from '../api';
import { useLocale } from '../locale';
import { useTheme } from '../theme';
import { Button, Copy } from '../ui';

interface GalleryImageProps {
  image: GalleryImageData;
  path: string;
  owner: string;
}

const nativeAccessibility = Platform.select({
  native: { accessible: true, accessibilityRole: 'image' as const },
});

export function GalleryImage({ image, path, owner }: GalleryImageProps) {
  const { t } = useLocale();
  const { colors } = useTheme();
  const [revision, retry] = useState(0);
  const [state, setState] = useState<'loading' | 'loaded' | 'failed'>('loading');
  const preview = useQuery({
    queryKey: ['gallery-delivery', owner, path, revision],
    queryFn: async ({ signal }) =>
      galleryDeliverySchema.parse(await api<unknown>(path, { signal })),
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    gcTime: 0,
    retry: false,
  });
  const aspect = Math.max(0.75, Math.min(2, image.width / image.height));
  const frame = useMemo(
    () => [styles.frame, { aspectRatio: aspect, backgroundColor: colors.raised }],
    [aspect, colors.raised],
  );
  const markLoaded = useCallback(() => setState('loaded'), []);
  const markFailed = useCallback(() => setState('failed'), []);
  const reload = useCallback(() => {
    setState('loading');
    retry((value) => value + 1);
  }, []);
  const failed = preview.isError || state === 'failed';
  return (
    <View style={styles.item}>
      <View style={frame}>
        {!failed && preview.data && (
          <Image
            key={revision}
            {...nativeAccessibility}
            accessibilityLabel={image.caption ?? t('Gallery image')}
            source={{ uri: preview.data.url }}
            resizeMode="contain"
            style={StyleSheet.absoluteFill}
            onLoad={markLoaded}
            onError={markFailed}
          />
        )}
        {failed && (
          <Button onPress={reload} secondary>
            {t('Retry image')}
          </Button>
        )}
        {!failed && state === 'loading' && (
          <Copy small muted>
            Loading image…
          </Copy>
        )}
      </View>
      {image.caption && (
        <Copy small translate={false}>
          {image.caption}
        </Copy>
      )}
      <Copy small muted translate={false}>{`${t('Source')}: ${image.source}`}</Copy>
    </View>
  );
}

const styles = StyleSheet.create({
  item: { flexGrow: 1, flexBasis: 185, maxWidth: 360, gap: 4 },
  frame: {
    borderRadius: 8,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
