/**
 * A product's gallery (ADR 0021): an image is attached by the Media Key of a
 * completed upload, ordered, and removed — the file released once nothing
 * else shows it.
 */
import type { Context } from "hono";
import { and, asc, eq, gte, max, sql } from "drizzle-orm";
import type { AppContext } from "@/types";
import type { Env } from "@/types/env";
import { getDb, type AppDb } from "@/db";
import type { MediaDelivery } from "../../../../cod-shared/media/delivery";
import { NotFoundError, ValidationError } from "@/lib/errors/classes";
import { mediaDeliveryOf, mediaOf, releaseShown } from "@/lib/media";
import { productImages, productVariants, products } from "../../../../cod-shared/db/schema";
import { ERROR_CODES } from "../../../../cod-shared/errors/codes";
import { productImageView, productImageViews } from "../../../../cod-shared/media/views";

const body = <T>(c: Context<AppContext>) => (c.req as unknown as { valid: (target: "json") => T }).valid("json");

export async function galleryOf(db: AppDb, delivery: MediaDelivery, productId: string) {
  const rows = await db.select().from(productImages).where(eq(productImages.productId, productId)).orderBy(asc(productImages.position)).all();
  return productImageViews(rows, delivery);
}

/** GET /api/products/:id/images */
export async function listProductImages(c: Context<AppContext>) {
  return c.json({ success: true, data: await galleryOf(getDb(c.env.DB), mediaDeliveryOf(c.env), c.req.param("id")!) }, 200);
}

/** A ready image put in a product's gallery: last, or at a position, the images from there moving down one. */
export async function insertProductImage(
  db: AppDb,
  delivery: MediaDelivery,
  productId: string,
  file: { key: string; width: number | null; height: number | null },
  options: { altText?: string | null; position?: number } = {},
) {
  const last = await db.select({ position: max(productImages.position) }).from(productImages).where(eq(productImages.productId, productId)).get();
  const end = (last?.position ?? 0) + 1;
  const at = Math.min(options.position ?? end, end);
  const now = new Date().toISOString();
  const [, [row]] = await db.batch([
    db
      .update(productImages)
      .set({ position: sql`${productImages.position} + 1` })
      .where(and(eq(productImages.productId, productId), gte(productImages.position, at))),
    db
      .insert(productImages)
      .values({ id: crypto.randomUUID(), productId, mediaKey: file.key, altText: options.altText ?? null, width: file.width, height: file.height, position: at, createdAt: now, updatedAt: now })
      .returning(),
  ]);
  return productImageView(row!, delivery)!;
}

/** POST /api/products/:id/images — attach a ready image: last, or at a position, the images from there moving down one. */
export async function attachProductImage(c: Context<AppContext>) {
  const productId = c.req.param("id")!;
  const db = getDb(c.env.DB);
  const { mediaKey, altText, position } = body<{ mediaKey: string; altText?: string | null; position?: number }>(c);

  const product = await db.select({ id: products.id }).from(products).where(eq(products.id, productId)).get();
  if (!product) throw new NotFoundError("Product", productId);
  const file = await mediaOf(c.env).ready(mediaKey);
  const image = await insertProductImage(db, mediaDeliveryOf(c.env), productId, file, { altText, ...(position !== undefined ? { position } : {}) });
  return c.json({ success: true, data: image }, 201);
}

/** A product's gallery in a new order: every image of the product, once each. */
export async function reorderGallery(db: AppDb, delivery: MediaDelivery, productId: string, imageIds: readonly string[]) {
  if (new Set(imageIds).size !== imageIds.length) {
    throw new ValidationError("imageIds must not contain duplicate IDs", ERROR_CODES.VALIDATION_FAILED, { field: "imageIds" });
  }
  const existing = await db.select({ id: productImages.id }).from(productImages).where(eq(productImages.productId, productId)).all();
  const existingIds = new Set(existing.map((image) => image.id));
  for (const id of imageIds) {
    if (!existingIds.has(id)) throw new ValidationError(`Image ${id} does not belong to product ${productId}`, ERROR_CODES.VALIDATION_FAILED, { imageId: id, productId });
  }
  if (imageIds.length !== existing.length) {
    throw new ValidationError("imageIds must include all images for this product", ERROR_CODES.VALIDATION_FAILED, { expected: existing.length, received: imageIds.length });
  }

  await db.batch(imageIds.map((id, i) => db.update(productImages).set({ position: i + 1 }).where(eq(productImages.id, id))) as [never, ...never[]]);
  return galleryOf(db, delivery, productId);
}

/** An image's words for shoppers who cannot see it; empty clears them. Null when the image is not in the product's gallery. */
export async function setGalleryImageAlt(db: AppDb, delivery: MediaDelivery, productId: string, imageId: string, altText: string) {
  const image = await db.select({ id: productImages.id }).from(productImages).where(and(eq(productImages.id, imageId), eq(productImages.productId, productId))).get();
  if (!image) return null;
  await db.update(productImages).set({ altText: altText.trim() === "" ? null : altText.trim(), updatedAt: new Date().toISOString() }).where(eq(productImages.id, imageId));
  return galleryOf(db, delivery, productId);
}

/** An image taken out of a product's gallery; the variants that showed it are left without one, and its file is released once nothing else shows it. */
export async function removeGalleryImage(env: Env, productId: string, imageId: string) {
  const db = getDb(env.DB);
  const image = await db.select().from(productImages).where(and(eq(productImages.id, imageId), eq(productImages.productId, productId))).get();
  if (!image) throw new NotFoundError("Image", imageId);

  await db.batch([
    db.update(productVariants).set({ imageId: null }).where(and(eq(productVariants.productId, productId), eq(productVariants.imageId, imageId))),
    db.delete(productImages).where(eq(productImages.id, imageId)),
  ]);
  if (image.mediaKey) await releaseShown(env, [image.mediaKey], `image ${imageId} of product ${productId}`);
}

/** PATCH /api/products/:id/images/reorder — every image of the product, once each, in their new order. */
export async function reorderProductImages(c: Context<AppContext>) {
  const { imageIds } = body<{ imageIds: string[] }>(c);
  return c.json({ success: true, data: await reorderGallery(getDb(c.env.DB), mediaDeliveryOf(c.env), c.req.param("id")!, imageIds) }, 200);
}

/** DELETE /api/products/:id/images/:imageId — the variants that showed it are left without one. */
export async function removeProductImage(c: Context<AppContext>) {
  await removeGalleryImage(c.env, c.req.param("id")!, c.req.param("imageId")!);
  return c.json({ success: true }, 200);
}
