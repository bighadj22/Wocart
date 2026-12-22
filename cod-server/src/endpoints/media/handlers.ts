import type { Context } from "hono";
import type { z } from "@hono/zod-openapi";
import type { AppContext } from "@/types";
import { getDb } from "@/db";
import { ACTIONS, logActivity } from "@/lib/activity";
import { NotFoundError } from "@/lib/errors/classes";
import { catalogOf, mediaDeliveryOf, mediaOf } from "@/lib/media";
import type {
  LibraryQuerySchema,
  MediaFolderNameSchema,
  MediaUsesQuerySchema,
  MoveImagesSchema,
  ReleaseRequestSchema,
  RenameImageSchema,
  UploadReportSchema,
  UploadRequestSchema,
} from "@/openapi/schemas";
import type { CatalogImage } from "../../../../cod-shared/media/catalog";
import { mediaThumbUrl } from "../../../../cod-shared/media/delivery";
import { MEDIA_CACHE_CONTROL } from "../../../../cod-shared/media/keys";
import { nameOfFile } from "../../../../cod-shared/media/names";

const body = <T>(c: Context<AppContext>) => (c.req as unknown as { valid: (target: "json") => T }).valid("json");
const query = <T>(c: Context<AppContext>) => (c.req as unknown as { valid: (target: "query") => T }).valid("query");

/** Wide enough for a tile of the dashboard's grid on a sharp screen. */
const THUMB_WIDTH = 400;

const libraryImage = (c: Context<AppContext>, image: CatalogImage) => ({ ...image, thumbUrl: mediaThumbUrl(image.key, mediaDeliveryOf(c.env), THUMB_WIDTH) });

/** GET /api/media — the store's images, newest first, a page at a time; of one folder, or by name. */
export async function listImages(c: Context<AppContext>) {
  const page = await catalogOf(c.env).browse(query<z.infer<typeof LibraryQuerySchema>>(c));
  const data = page.items.map((image) => libraryImage(c, image));
  return c.json({ success: true, data, count: data.length, nextCursor: page.next }, 200);
}

/** POST /api/media/release — images deleted from the host, except the ones the store still shows. */
export async function releaseImages(c: Context<AppContext>) {
  const { keys } = body<z.infer<typeof ReleaseRequestSchema>>(c);
  const { released, shown } = await mediaOf(c.env).release(keys);
  if (released.length > 0) await logActivity(getDb(c.env.DB), c.get("user"), ACTIONS.MEDIA_DELETED, { type: "media", id: released[0]! }, { count: released.length });
  return c.json({ success: true, data: { released, shown } }, 200);
}

/** GET /api/media/uses — where the store shows one image. */
export async function imageUses(c: Context<AppContext>) {
  const { key } = query<z.infer<typeof MediaUsesQuerySchema>>(c);
  return c.json({ success: true, data: await catalogOf(c.env).uses(key) }, 200);
}

/** POST /api/media/rename — one image named. */
export async function renameImage(c: Context<AppContext>) {
  const { key, name } = body<z.infer<typeof RenameImageSchema>>(c);
  const image = await catalogOf(c.env).rename(key, name);
  if (image === null) throw new NotFoundError("Media", key);
  return c.json({ success: true, data: libraryImage(c, image) }, 200);
}

/** POST /api/media/move — images put in a folder, or taken out of theirs. */
export async function moveImages(c: Context<AppContext>) {
  const { keys, folderId } = body<z.infer<typeof MoveImagesSchema>>(c);
  return c.json({ success: true, data: { moved: await catalogOf(c.env).move(keys, folderId) } }, 200);
}

/** GET /api/media/folders — the merchant's folders, by name. */
export async function listFolders(c: Context<AppContext>) {
  const data = await catalogOf(c.env).folders();
  return c.json({ success: true, data, count: data.length }, 200);
}

/** POST /api/media/folders */
export async function createFolder(c: Context<AppContext>) {
  return c.json({ success: true, data: await catalogOf(c.env).createFolder(body<z.infer<typeof MediaFolderNameSchema>>(c).name) }, 201);
}

/** PATCH /api/media/folders/:id */
export async function renameFolder(c: Context<AppContext>) {
  return c.json({ success: true, data: await catalogOf(c.env).renameFolder(c.req.param("id")!, body<z.infer<typeof MediaFolderNameSchema>>(c).name) }, 200);
}

/** DELETE /api/media/folders/:id — the folder alone: its images are kept. */
export async function deleteFolder(c: Context<AppContext>) {
  const folder = await catalogOf(c.env).deleteFolder(c.req.param("id")!);
  await logActivity(getDb(c.env.DB), c.get("user"), ACTIONS.MEDIA_FOLDER_DELETED, { type: "media", id: folder.id }, { name: folder.name });
  return c.json({ success: true, data: folder }, 200);
}

/** POST /api/media/uploads — an Upload Ticket for one image. */
export async function requestUpload(c: Context<AppContext>) {
  const { name, ...upload } = body<z.infer<typeof UploadRequestSchema>>(c);
  const ticket = await mediaOf(c.env).requestUpload({ ...upload, name: name ? nameOfFile(name) : null });
  return c.json({ success: true, data: ticket }, 201);
}

/** PUT /api/media/uploads/:id/content — a relayed upload's bytes. */
export async function receiveUpload(c: Context<AppContext>) {
  await mediaOf(c.env).receive(c.req.param("id")!, c.req.raw.body);
  return c.body(null, 204);
}

/** POST /api/media/uploads/:id/complete — the upload, confirmed with the host. */
export async function completeUpload(c: Context<AppContext>) {
  const image = await mediaOf(c.env).completeUpload(c.req.param("id")!, body<z.infer<typeof UploadReportSchema>>(c));
  return c.json({ success: true, data: image }, 200);
}

/** GET /media/:key — a file the store's server serves itself (`direct` delivery); 404 on any other host. */
export async function serveMedia(c: Context<AppContext>) {
  const key = c.req.param("key")!;
  const object = await mediaOf(c.env).open(key);
  if (object === null) throw new NotFoundError("Media", key);
  return new Response(object.body, {
    headers: { "Content-Type": object.contentType, "Content-Length": String(object.bytes), ETag: object.etag, "Cache-Control": MEDIA_CACHE_CONTROL },
  });
}
