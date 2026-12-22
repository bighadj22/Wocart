import type { Context } from "hono";
import type { z } from "@hono/zod-openapi";
import type { AppContext } from "@/types";
import { getDb } from "@/db";
import { ACTIONS, logActivity } from "@/lib/activity";
import { NotFoundError } from "@/lib/errors/classes";
import { mediaDeliveryOf, mediaOf } from "@/lib/media";
import type { LibraryQuerySchema, ReleaseRequestSchema, UploadReportSchema, UploadRequestSchema } from "@/openapi/schemas";
import { mediaThumbUrl } from "../../../../cod-shared/media/delivery";
import { MEDIA_CACHE_CONTROL } from "../../../../cod-shared/media/keys";

const body = <T>(c: Context<AppContext>) => (c.req as unknown as { valid: (target: "json") => T }).valid("json");

/** Wide enough for a tile of the dashboard's grid on a sharp screen. */
const THUMB_WIDTH = 400;

/** GET /api/media — the store's images, newest first, a page at a time. */
export async function listImages(c: Context<AppContext>) {
  const query = (c.req as unknown as { valid: (target: "query") => z.infer<typeof LibraryQuerySchema> }).valid("query");
  const page = await mediaOf(c.env).list(query);
  const delivery = mediaDeliveryOf(c.env);
  const data = page.items.map((image) => ({ ...image, thumbUrl: mediaThumbUrl(image.key, delivery, THUMB_WIDTH) }));
  return c.json({ success: true, data, count: data.length, nextCursor: page.next }, 200);
}

/** POST /api/media/release — images deleted from the host, except the ones the store still shows. */
export async function releaseImages(c: Context<AppContext>) {
  const { keys } = body<z.infer<typeof ReleaseRequestSchema>>(c);
  const { released, shown } = await mediaOf(c.env).release(keys);
  if (released.length > 0) await logActivity(getDb(c.env.DB), c.get("user"), ACTIONS.MEDIA_DELETED, { type: "media", id: released[0]! }, { count: released.length });
  return c.json({ success: true, data: { released, shown } }, 200);
}

/** POST /api/media/uploads — an Upload Ticket for one image. */
export async function requestUpload(c: Context<AppContext>) {
  const ticket = await mediaOf(c.env).requestUpload(body<z.infer<typeof UploadRequestSchema>>(c));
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
