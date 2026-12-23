/**
 * Media schemas (ADR 0021): an image as every answer carries it, the Upload
 * Ticket a browser follows, and the store's Media Delivery.
 */
import { z } from "@hono/zod-openapi";
import { MEDIA_DELIVERY_KINDS, MEDIA_PLACES } from "../../../../cod-shared/media/model";
import { IMAGE_TYPES, MEDIA_MAX_BYTES, UPLOAD_FOLDERS, isMediaKey } from "../../../../cod-shared/media/keys";
import { FOLDER_NAME_MAX, IMAGES_PER_CHANGE, IMAGE_NAME_MAX } from "../../../../cod-shared/media/names";

export const MediaKeySchema = z.string().min(1).max(512).refine(isMediaKey, { message: "Not a Media Key: a folder (products, landing, reviews, team) and the file's path in it" }).openapi({
  description: "A Media Key: the image's identity in the store's media. Never a URL.",
  example: "products/3f2a9c0b1d2e4f5061728394a5b6c7d8.webp",
});

export const MediaImageSchema = z
  .object({
    key: MediaKeySchema,
    url: z.string().url().openapi({ description: "Where browsers fetch it, from the store's Media Delivery", example: "https://ik.imagekit.io/wocart/stores/maysa/products/3f2a9c0b1d2e4f5061728394a5b6c7d8.webp" }),
    width: z.number().int().nullable().openapi({ description: "Pixels, when known", example: 1200 }),
    height: z.number().int().nullable().openapi({ description: "Pixels, when known", example: 900 }),
  })
  .openapi("MediaImage");

const FolderIdSchema = z.string().min(1).max(64).openapi({ description: "A folder's id, from GET /api/media/folders", example: "9f2c4e1ab0d34c6f8a7b5e2d1c0f9e8d" });

export const LibraryImageSchema = MediaImageSchema.extend({
  name: z.string().nullable().openapi({ description: "The name the merchant finds it by: its file's until renamed. Null for an image kept before names", example: "robe-rouge" }),
  folderId: FolderIdSchema.nullable().openapi({ description: "The merchant's folder it is in; null when in none" }),
  thumbUrl: z.string().url().openapi({ description: "A small preview of it; the image itself when the store's Media Delivery does not resize" }),
  createdAt: z.string().datetime().openapi({ description: "When it was added" }),
}).openapi("LibraryImage");

export const LibraryQuerySchema = z.object({
  folder: z.string().min(1).max(64).optional().openapi({ description: "Only the images in this folder: a folder's id, or `products` / `landing` for the images uploaded there and put in no folder. Every image when absent" }),
  search: z.string().max(100).optional().openapi({ description: "Only the images whose name, or the name of a product that shows them, holds every word" }),
  after: z.string().max(200).optional().openapi({ description: "The previous page's `nextCursor`" }),
  limit: z.coerce.number().int().min(1).max(100).default(40),
});

const ChangedKeysSchema = z.array(MediaKeySchema).min(1).max(IMAGES_PER_CHANGE);

export const ReleaseRequestSchema = z.object({ keys: ChangedKeysSchema });

export const ReleaseResultSchema = z
  .object({
    released: z.array(MediaKeySchema).openapi({ description: "Deleted for good" }),
    shown: z.array(MediaKeySchema).openapi({ description: "Kept: something in the store still shows them" }),
  })
  .openapi("MediaRelease");

export const RenameImageSchema = z.object({
  key: MediaKeySchema,
  name: z.string().trim().min(1).max(IMAGE_NAME_MAX).openapi({ example: "robe-rouge" }),
});

export const MoveImagesSchema = z.object({
  keys: ChangedKeysSchema,
  folderId: FolderIdSchema.nullable().openapi({ description: "The folder to put them in; null takes them out of the one they are in" }),
});

export const MediaFolderSchema = z.object({ id: FolderIdSchema, name: z.string().openapi({ example: "Summer photos" }) }).openapi("MediaFolder");

export const MediaFolderNameSchema = z.object({
  name: z.string().trim().min(1).max(FOLDER_NAME_MAX).openapi({ description: "Unique among the store's folders, whatever its case", example: "Summer photos" }),
});

export const MediaUsesQuerySchema = z.object({ key: MediaKeySchema });

export const MediaUsesSchema = z
  .object({
    uses: z.array(
      z.object({
        place: z.enum(MEDIA_PLACES).openapi({ description: "What shows the image" }),
        id: z.string().nullable().openapi({ description: "Which one, when there can be several: a product's, a category's, a landing page's, a page's or a theme draft's id, or an extension's key" }),
        title: z.string().nullable(),
      }),
    ),
    more: z.boolean().openapi({ description: "Whether more places than these show it" }),
  })
  .openapi("MediaUses");

export const MediaDeliverySchema = z
  .object({
    kind: z.enum(MEDIA_DELIVERY_KINDS).openapi({ description: "How images are resized: `imagekit` (`?tr=`), `cloudflare` (`/cdn-cgi/image/`), or `direct` (not resized)" }),
    origin: z.string().url().openapi({ description: "A key's URL is this origin, a slash and the key", example: "https://ik.imagekit.io/wocart/stores/maysa" }),
  })
  .openapi("MediaDelivery");

export const UploadRequestSchema = z.object({
  folder: z.enum(UPLOAD_FOLDERS).openapi({ description: "`products` (gallery, categories, the logo, rich text, apps) or `landing` (landing-page stacks)", example: "products" }),
  contentType: z.enum(IMAGE_TYPES).openapi({ example: "image/webp" }),
  bytes: z.number().int().min(1).max(MEDIA_MAX_BYTES).openapi({ description: "The file's exact size", example: 245_760 }),
  name: z.string().max(255).optional().openapi({ description: "The file's name: its image is found by it, without the ending", example: "robe-rouge.webp" }),
  folderId: FolderIdSchema.nullable().optional().openapi({ description: "The merchant's folder to put the image in" }),
});

export const UploadTicketSchema = z
  .object({
    mediaId: z.string().openapi({ description: "Complete the upload with this id" }),
    key: MediaKeySchema,
    expiresAt: z.string().datetime(),
    send: z
      .discriminatedUnion("kind", [
        z.object({ kind: z.literal("form"), method: z.literal("POST"), url: z.string().url(), fields: z.record(z.string(), z.string()), fileField: z.string() }),
        z.object({ kind: z.literal("put"), method: z.literal("PUT"), url: z.string().url(), headers: z.record(z.string(), z.string()) }),
        z.object({ kind: z.literal("relay"), method: z.literal("PUT"), url: z.string(), headers: z.record(z.string(), z.string()) }),
      ])
      .openapi({
        description:
          "How to send the file: `form` — POST multipart `fields` plus the file as `fileField` to `url`; `put` — PUT the bytes to `url` with exactly `headers`; `relay` — PUT the bytes to this server's `url` (a path) with `headers`.",
      }),
  })
  .openapi("UploadTicket");

export const UploadReportSchema = z.object({
  hostRef: z.string().nullable().optional().openapi({ description: "For a `form` ticket: the `fileId` the host answered" }),
  width: z.number().int().min(1).nullable().optional().openapi({ description: "The image's width as the browser measured it" }),
  height: z.number().int().min(1).nullable().optional().openapi({ description: "The image's height as the browser measured it" }),
});
