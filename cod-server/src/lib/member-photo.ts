/**
 * Members' photos over HTTP: received, chosen from the Media Library, or
 * removed, for the member themselves or by an admin (cod-shared/team/photo.ts).
 */
import type { Context } from "hono";
import type { AppContext, Env } from "@/types";
import { getDb } from "@/db";
import { ACTIONS, logActivity } from "@/lib/activity";
import { NotFoundError, ValidationError } from "@/lib/errors/classes";
import { parseImageDimensions } from "@/lib/image-dimensions";
import { mediaDeliveryOf, mediaOf, releaseShown } from "@/lib/media";
import { photoToWebp } from "@/lib/webp";
import { ERROR_CODES } from "../../../cod-shared/errors/codes";
import type { MediaDelivery } from "../../../cod-shared/media/delivery";
import { MediaError } from "../../../cod-shared/media/errors";
import { MEDIA_MAX_BYTES, UPLOAD_FOLDERS, sniffMedia } from "../../../cod-shared/media/keys";
import { readCapped } from "../../../cod-shared/media/stream";
import { PHOTO_EDGE, isOwnPhoto, memberPhotoUrl, newPhotoKey, setMemberPhoto } from "../../../cod-shared/team/photo";

const QUALITY = 82;

/** A photo's file as a request body, for the API's description. */
export const PHOTO_FILE = { "application/octet-stream": { schema: { type: "string", format: "binary" } } };

export const PHOTO_ANSWERS = {
  400: { description: "Not a photo, or too large (INVALID_FILE_TYPE / FILE_TOO_LARGE)" },
  503: { description: "The store cannot keep photos, or its media host is unavailable (MEDIA_NOT_CONFIGURED / MEDIA_HOST_UNAVAILABLE)" },
};

/** The URL of the photo in a `users.image`. A store whose media is not set up shows none, and signs its members in all the same. */
export function photoUrls(env: Env): (image: string | null | undefined) => string | null {
  let delivery: MediaDelivery;
  try {
    delivery = mediaDeliveryOf(env);
  } catch (error) {
    if (error instanceof MediaError) return () => null;
    throw error;
  }
  return (image) => memberPhotoUrl(image, delivery);
}

/** Records the member's photo and forgets the file it replaces, unless that one is the library's. */
async function change(c: Context<AppContext>, userId: string, key: string | null): Promise<void> {
  const db = getDb(c.env.DB);
  const member = await setMemberPhoto(db, userId, key);
  if (!member) {
    if (isOwnPhoto(key)) await releaseShown(c.env, [key], "member photo");
    throw new NotFoundError("User", userId);
  }
  if (member.replaced === key) return;
  await logActivity(db, c.get("user"), ACTIONS.USER_UPDATED, { type: "user", id: userId, label: member.name });
  if (isOwnPhoto(member.replaced)) await releaseShown(c.env, [member.replaced], "member photo");
}

export async function receivePhoto(c: Context<AppContext>, userId: string): Promise<void> {
  const media = mediaOf(c.env);
  const images = c.env.IMAGE_TRANSFORM;
  if (!images) throw new MediaError("not_configured", "This store has no Images binding, so it cannot prepare photos");
  const body = c.req.raw.body;
  const bytes = body && (await readCapped(body, MEDIA_MAX_BYTES));
  if (body && !bytes) throw new ValidationError(`A photo is at most ${MEDIA_MAX_BYTES / 1024 / 1024} MB`, ERROR_CODES.FILE_TOO_LARGE, { maxBytes: MEDIA_MAX_BYTES });
  if (!bytes || sniffMedia(bytes.subarray(0, 16))?.kind !== "image") throw new ValidationError("Send a photo: JPEG, PNG, WebP or GIF", ERROR_CODES.INVALID_FILE_TYPE);
  const photo = await photoToWebp(images, bytes, { width: PHOTO_EDGE, height: PHOTO_EDGE, fit: "cover" }, { quality: QUALITY, anim: false });
  const size = parseImageDimensions(photo);
  const { key } = await media.store({ key: newPhotoKey(), contentType: "image/webp", body: photo, width: size?.width ?? null, height: size?.height ?? null });
  await change(c, userId, key);
}

export async function choosePhoto(c: Context<AppContext>, userId: string, key: string): Promise<void> {
  if (!UPLOAD_FOLDERS.some((folder) => key.startsWith(`${folder}/`))) throw new MediaError("not_ready", "Not an image of the Media Library", { key });
  await mediaOf(c.env).ready(key);
  await change(c, userId, key);
}

export const removePhoto = (c: Context<AppContext>, userId: string): Promise<void> => change(c, userId, null);
