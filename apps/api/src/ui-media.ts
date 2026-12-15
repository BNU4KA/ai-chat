import { z } from '@ai-chat/contracts';
import { ownedGallery, ownedGalleryImageKey } from '@ai-chat/database';
import { signDownload } from '@ai-chat/integrations';
import type { FastifyInstance } from 'fastify';

const galleryParams = z.object({ message: z.uuid(), gallery: z.uuid() });
const imageParams = galleryParams.extend({ image: z.uuid() });

export function registerImageGalleries(app: FastifyInstance) {
  const path = '/v1/messages/:message/image-galleries/:gallery';
  app.get(path, async (request) => {
    const { message, gallery } = galleryParams.parse(request.params);
    return { data: await ownedGallery(request.ownerId, message, gallery) };
  });
  app.get(`${path}/images/:image`, async (request) => {
    const { message, gallery, image } = imageParams.parse(request.params);
    const key = await ownedGalleryImageKey(request.ownerId, message, gallery, image);
    return { data: await signDownload(key, AbortSignal.timeout(6000)) };
  });
}
