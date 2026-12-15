import { randomUUID } from 'node:crypto';
import { MAX_GALLERY_IMAGES, type GalleryImage } from '@ai-chat/contracts';
import { claimImageGallery, completeImageGallery, failImageGallery } from '@ai-chat/database';
import {
  downloadSearchImage,
  searchImages,
  storageConfigured,
  uploadStoredObject,
} from '@ai-chat/integrations';

function providerKey() {
  if (process.env.IMAGE_SEARCH_ENABLED !== 'true' || !storageConfigured()) return;
  return process.env.TAVILY_API_KEY?.trim() || undefined;
}

export function imageSearchAvailable() {
  return Boolean(providerKey());
}

export async function processImageGallery(
  id: string,
  ports = {
    search: searchImages,
    download: downloadSearchImage,
    upload: uploadStoredObject,
    providerKey,
  },
) {
  const task = await claimImageGallery(id);
  if (!task) return;
  const signal = AbortSignal.timeout(32_000);
  try {
    const key = ports.providerKey();
    if (!key) {
      await failImageGallery(id);
      return;
    }
    console.log({ service: 'worker', event: 'image_search_submitted', provider: 'tavily' });
    const { hits, credits } = await ports.search(key, task.query, signal);
    console.log({ service: 'worker', event: 'image_search_usage', provider: 'tavily', credits });
    const fetched: (Awaited<ReturnType<typeof downloadSearchImage>> & {
      source: string;
      caption?: string;
    })[] = [];
    for (let offset = 0; offset < hits.length && fetched.length < MAX_GALLERY_IMAGES; offset += 3) {
      signal.throwIfAborted();
      const downloads = await Promise.allSettled(
        hits.slice(offset, offset + 3).map(async ({ url, source, caption }) => ({
          ...(await ports.download(url, signal)),
          source,
          caption,
        })),
      );
      for (const result of downloads) {
        if (result.status === 'fulfilled' && fetched.length < MAX_GALLERY_IMAGES)
          fetched.push(result.value);
      }
    }
    await completeImageGallery(id, async (keyFor) => {
      const assets: GalleryImage[] = [];
      for (const { bytes, caption, source, height, width } of fetched) {
        signal.throwIfAborted();
        await ports.upload(
          keyFor(assets.length),
          bytes,
          'image/jpeg',
          AbortSignal.any([signal, AbortSignal.timeout(4_000)]),
        );
        assets.push({ id: randomUUID(), caption, source, height, width });
      }
      return assets;
    });
  } catch {
    await failImageGallery(id);
    console.log({ service: 'worker', event: 'image_gallery_unavailable' });
  }
}
