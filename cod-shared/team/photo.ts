/**
 * A member's photo. `users.image` holds its Media Key: a photo sent for a
 * member is kept under `team/`, apart from the merchant's images, and an
 * admin may choose an image of the Media Library instead. Any other value
 * (Better Auth's column once took any text) is no photo.
 */
import { and, eq, isNotNull, sql } from "drizzle-orm";
import type { AppDb } from "../db/client";
import { users } from "../db/schema";
import { mediaThumbUrl, type MediaDelivery } from "../media/delivery";
import { isMediaKey } from "../media/keys";

const FOLDER = "team/";

/** The side, in pixels, of the square a photo is kept as. */
export const PHOTO_EDGE = 512;

/** The side a photo is fetched at: sharp at the largest size the dashboard shows. */
const SHOWN_EDGE = 192;

export const newPhotoKey = () => `${FOLDER}${crypto.randomUUID().replace(/-/g, "")}.webp`;

/** Whether the file was sent as a member's photo, so nothing else is meant to show it. */
export const isOwnPhoto = (key: string | null): key is string => key !== null && key.startsWith(FOLDER) && isMediaKey(key);

export function memberPhotoUrl(image: string | null | undefined, delivery: MediaDelivery): string | null {
  return isMediaKey(image) ? mediaThumbUrl(image, delivery, SHOWN_EDGE) : null;
}

/**
 * Gives a member this photo, or none, and answers the value it replaced, so
 * its file can be released; null for an unknown member. Two changes at once
 * each replace what the other left: no file is forgotten.
 */
export async function setMemberPhoto(db: AppDb, userId: string, key: string | null): Promise<{ name: string; replaced: string | null } | null> {
  for (;;) {
    const member = await db.select({ name: users.name, image: users.image }).from(users).where(eq(users.id, userId)).get();
    if (!member) return null;
    const changed = await db
      .update(users)
      .set({ image: key, updatedAt: new Date() })
      .where(and(eq(users.id, userId), sql`${users.image} is ${member.image}`))
      .returning({ id: users.id });
    if (changed.length > 0) return { name: member.name, replaced: member.image };
  }
}

/** Each member's `users.image`, where there is one, for screens that name members by id. */
export function listMemberPhotos(db: AppDb): Promise<Array<{ userId: string; image: string | null }>> {
  return db.select({ userId: users.id, image: users.image }).from(users).where(isNotNull(users.image)).all();
}
