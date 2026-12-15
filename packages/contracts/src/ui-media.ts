import { z } from 'zod';

const label = (limit: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(limit)
    .refine((value) => !/[\p{C}]/u.test(value));
const title = label(100);

export const MAX_GALLERY_IMAGES = 3;

export const modelGallerySchema = z.strictObject({
  type: z.literal('image_gallery'),
  props: z.strictObject({
    title,
    query: label(180).refine((value) => !/[/:\\@]/u.test(value)),
  }),
});

export const galleryWidgetSchema = z.strictObject({
  type: z.literal('image_gallery'),
  props: z.strictObject({ title, gallery_id: z.uuid().nullable() }),
});

export const galleryImageSchema = z.strictObject({
  id: z.uuid(),
  width: z.number().int().min(1).max(900),
  height: z.number().int().min(1).max(900),
  caption: label(240).optional(),
  source: label(253),
});

export const galleryStatusSchema = z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('pending') }),
  z.strictObject({ status: z.literal('unavailable') }),
  z.strictObject({
    status: z.literal('ready'),
    images: z.array(galleryImageSchema).min(1).max(MAX_GALLERY_IMAGES),
  }),
]);

export const galleryDeliverySchema = z.strictObject({
  url: z.url({ protocol: /^https?$/ }),
  expires_at: z.iso.datetime(),
});

export type GalleryImage = z.infer<typeof galleryImageSchema>;
export type GalleryStatus = z.infer<typeof galleryStatusSchema>;
