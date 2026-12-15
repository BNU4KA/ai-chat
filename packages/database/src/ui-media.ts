import {
  AppError,
  galleryStatusSchema,
  MAX_GALLERY_IMAGES,
  type GalleryImage,
} from '@ai-chat/contracts';
import { withOwner, withWorker, type Tx } from './pool.ts';

export async function queueImageGallery(tx: Tx, owner: string, message: string, query: string) {
  const budget = await tx.query(
    `insert into rate_limits(owner_id, bucket, window_start, count)
       values ($1, 'image-gallery', date_trunc('day', now(), 'UTC'), 1)
       on conflict (owner_id, bucket, window_start) do update set count = rate_limits.count + 1
       where rate_limits.count < 20 returning count`,
    [owner],
  );
  if (!budget.rowCount) return null;
  const gallery = await tx.query<{ id: string }>(
    `insert into ui_image_galleries(owner_id, message_id, query)
       select $1::uuid, $2::uuid, $3::text
       where (select count(*) from ui_image_galleries where owner_id = $1) < 200
       returning id`,
    [owner, message, query],
  );
  const id = gallery.rows[0]?.id;
  if (!id) return null;
  await tx.query("insert into outbox(owner_id, topic, payload) values ($1, 'image-gallery', $2)", [
    owner,
    JSON.stringify({ id }),
  ]);
  return id;
}

export async function claimImageGallery(id: string) {
  return withWorker(
    async (tx) =>
      (
        await tx.query<{ query: string }>(
          `update ui_image_galleries g set status = 'processing'
       from messages m, conversations c, profiles p
       where g.id = $1 and g.status = 'queued' and g.deadline_at > now()
         and m.id = g.message_id and c.id = m.conversation_id and p.id = g.owner_id
         and c.deleted_at is null and 'web' = any(c.enabled_tools)
         and p.deletion_requested_at is null and m.status <> 'cancelled'
       returning g.query`,
          [id],
        )
      ).rows[0],
  );
}

function objectKey(owner: string, id: string, index: number) {
  return `${owner}/galleries/${id}/${index}.jpg`;
}

export async function galleryCleanup(tx: Tx, owner: string, conversation?: string) {
  const rows = await tx.query<{ id: string; storage_deadline: Date | null }>(
    `select g.id, case when g.status in ('processing', 'unavailable')
       then g.deadline_at + interval '1 minute' end as storage_deadline
      from ui_image_galleries g join messages m on m.id = g.message_id
      where g.owner_id = $1 and ($2::uuid is null or m.conversation_id = $2)`,
    [owner, conversation ?? null],
  );
  return {
    keys: rows.rows.flatMap(({ id }) =>
      Array.from({ length: MAX_GALLERY_IMAGES }, (_, index) => objectKey(owner, id, index)),
    ),
    expires: Math.max(
      0,
      ...rows.rows.map(({ storage_deadline }) => storage_deadline?.getTime() ?? 0),
    ),
  };
}

export async function completeImageGallery(
  id: string,
  store: (keyFor: (index: number) => string) => Promise<GalleryImage[]>,
) {
  await withWorker(async (tx) => {
    const target = (
      await tx.query<{ owner_id: string; conversation_id: string }>(
        `select g.owner_id, m.conversation_id from ui_image_galleries g
       join messages m on m.id = g.message_id where g.id = $1`,
        [id],
      )
    ).rows[0];
    if (!target) return;
    const owner = await tx.query(
      'select id from profiles where id = $1 and deletion_requested_at is null for share',
      [target.owner_id],
    );
    if (!owner.rowCount) return;
    const conversation = await tx.query(
      `select id from conversations where id = $1 and owner_id = $2
        and deleted_at is null and 'web' = any(enabled_tools) for share`,
      [target.conversation_id, target.owner_id],
    );
    if (!conversation.rowCount) return;
    const current = await tx.query(
      `select g.id from ui_image_galleries g join messages m on m.id = g.message_id
       where g.id = $1 and g.status = 'processing' and g.deadline_at > now()
         and m.status <> 'cancelled' for update of g`,
      [id],
    );
    if (!current.rowCount) return;
    const assets = await store((index) => objectKey(target.owner_id, id, index));
    if (assets.length) galleryStatusSchema.parse({ status: 'ready', images: assets });
    await tx.query('update ui_image_galleries set status = $2, assets = $3 where id = $1', [
      id,
      assets.length ? 'ready' : 'unavailable',
      JSON.stringify(assets),
    ]);
  });
}

export async function failImageGallery(id: string) {
  await withWorker((tx) =>
    tx.query(
      "update ui_image_galleries set status = 'unavailable' where id = $1 and status = 'processing'",
      [id],
    ),
  );
}

export async function ownedGallery(owner: string, message: string, id: string) {
  const gallery = await withOwner(
    owner,
    async (tx) =>
      (
        await tx.query<{ status: string; assets: unknown }>(
          `select case
          when g.status = 'ready' then 'ready'
          when g.status = 'unavailable' or g.deadline_at <= now() or m.status = 'cancelled'
            or not ('web' = any(c.enabled_tools)) then 'unavailable'
          else 'pending' end as status, g.assets
       from ui_image_galleries g join messages m on m.id = g.message_id
       join conversations c on c.id = m.conversation_id
       join profiles p on p.id = g.owner_id
       where g.id = $1 and g.message_id = $2 and g.owner_id = $3
          and c.deleted_at is null and p.deletion_requested_at is null`,
          [id, message, owner],
        )
      ).rows[0],
  );
  if (!gallery) throw new AppError(404, 'NOT_FOUND', 'Image gallery not found');
  return galleryStatusSchema.parse(
    gallery.status === 'ready'
      ? { status: gallery.status, images: gallery.assets }
      : { status: gallery.status },
  );
}

export async function ownedGalleryImageKey(
  owner: string,
  message: string,
  id: string,
  image: string,
) {
  const gallery = await ownedGallery(owner, message, id);
  const index =
    gallery.status === 'ready' ? gallery.images.findIndex(({ id }) => id === image) : -1;
  if (index < 0) throw new AppError(404, 'NOT_FOUND', 'Gallery image not found');
  return objectKey(owner, id, index);
}
