/**
 * The merchant's order in the Media Library (migration 0100): the images by
 * folder and by name, the folders themselves, and where the store shows an
 * image. The files are the library's (`library.ts`); nothing here touches a
 * key or a host, so nothing here changes a page a shopper sees.
 */
import { and, asc, eq, isNotNull, isNull, like, or, sql, type SQL } from "drizzle-orm";
import type { StoreDb } from "../db/client";
import { media, mediaFolders, productImages, products } from "../db/schema";
import { safeLikeTerm } from "../queries/search";
import { mediaImage, type MediaDelivery } from "./delivery";
import { MediaError, inKnownFolder } from "./errors";
import { UPLOAD_FOLDERS, isUploadFolder } from "./keys";
import type { MediaFolderInfo, MediaHostKind, MediaImage, MediaUse } from "./model";
import { MEDIA_FOLDERS_MAX, folderName, imageName } from "./names";
import { afterPage, newestFirst, pageOf, pageSize } from "./page";
import { usesOf } from "./references";

/** An image as the merchant keeps it: its name, and the folder they put it in. */
export interface CatalogImage extends MediaImage {
  name: string | null;
  folderId: string | null;
  createdAt: string;
}

export interface CatalogConfig {
  db: StoreDb;
  host: MediaHostKind;
  delivery: MediaDelivery;
  now?: () => Date;
}

const SEARCH_WORDS = 5;

/** The words of a search, each as a LIKE pattern; the pattern's own wildcards are spaces, as they are in most file names. */
function patterns(search: string): string[] {
  const words = search.normalize("NFC").replace(/[%_\\]/g, " ").split(/\s+/).filter(Boolean);
  return [...new Set(words)].slice(0, SEARCH_WORDS).map((word) => `%${safeLikeTerm(word)}%`);
}

/** Every word is in the image's name, or every word is in the name of a product that shows it: an image kept before names is found too. */
function named(search: string): SQL | undefined {
  const words = patterns(search);
  if (words.length === 0) return undefined;
  const ofProducts = sql`${media.key} in (select ${productImages.mediaKey} from ${products} inner join ${productImages} on ${productImages.productId} = ${products.id} where ${and(...words.map((word) => like(products.name, word)))})`;
  return or(and(...words.map((word) => like(media.name, word))), ofProducts);
}

/** Any number of keys, bound as one value: D1 binds at most 100 a statement. */
const among = (keys: readonly string[]) => sql`${media.key} in (select value from json_each(${JSON.stringify(keys)}))`;

const inKeyFolder = (folder: string) => like(media.key, `${folder}/%`);

/** An image is in one folder: the one the merchant put it in, or else the one its key names. */
function inFolder(folder: string | undefined): SQL | undefined {
  if (folder === undefined) return undefined;
  return isUploadFolder(folder) ? and(isNull(media.folderId), inKeyFolder(folder)) : eq(media.folderId, folder);
}

export function mediaCatalog({ db, host, delivery, now = () => new Date() }: CatalogConfig) {
  const image = (row: { key: string; width: number | null; height: number | null; name: string | null; folderId: string | null; createdAt: string }): CatalogImage => ({
    ...mediaImage(row, delivery),
    name: row.name,
    folderId: row.folderId,
    createdAt: row.createdAt,
  });

  const IMAGE = { id: media.id, key: media.key, width: media.width, height: media.height, name: media.name, folderId: media.folderId, createdAt: media.createdAt };
  /** A ready image a browser uploaded; a review's files are the review's own. */
  const listed = and(eq(media.host, host), eq(media.status, "ready"), eq(media.kind, "image"), or(...UPLOAD_FOLDERS.map(inKeyFolder)));

  const kept = (name: string | null): string => {
    if (name === null) throw new MediaError("name_refused", "A name has at least one character");
    return name;
  };

  async function folderExists(id: string): Promise<boolean> {
    return (await db.select({ id: mediaFolders.id }).from(mediaFolders).where(eq(mediaFolders.id, id)).get()) !== undefined;
  }

  return {
    /** The store's images, newest first, a page at a time: in `folder` (a folder of the merchant's, or `products` / `landing` for the images in none), named by `search`; `after` continues from the last page's `next`. */
    async browse(options: { folder?: string; search?: string; after?: string | null; limit?: number }): Promise<{ items: CatalogImage[]; next: string | null }> {
      const size = pageSize(options.limit);
      const rows = await db
        .select(IMAGE)
        .from(media)
        .where(and(listed, inFolder(options.folder), named(options.search ?? ""), afterPage(options.after)))
        .orderBy(...newestFirst)
        .limit(size + 1)
        .all();
      const { page, next } = pageOf(rows, size);
      return { items: page.map(image), next };
    },

    /** Name an image; null when the store has no such image. */
    async rename(key: string, name: string): Promise<CatalogImage | null> {
      const row = await db
        .update(media)
        .set({ name: kept(imageName(name)) })
        .where(and(eq(media.key, key), listed))
        .returning(IMAGE)
        .get();
      return row ? image(row) : null;
    },

    /** Put images in a folder of the merchant's, or back in none (null). Answers how many the store has. */
    async move(keys: readonly string[], folderId: string | null): Promise<number> {
      const moved = await inKnownFolder(folderId, () =>
        db
          .update(media)
          .set({ folderId })
          .where(and(among(keys), listed))
          .returning({ key: media.key })
          .all(),
      );
      return moved.length;
    },

    /** The keys, among `keys`, that are in no folder of the merchant's: what a caller done with them may release. An image the merchant filed is theirs to delete. */
    async unfiled(keys: readonly string[]): Promise<string[]> {
      const filed = await db
        .select({ key: media.key })
        .from(media)
        .where(and(among(keys), isNotNull(media.folderId)))
        .all();
      const kept = new Set(filed.map((row) => row.key));
      return keys.filter((key) => !kept.has(key));
    },

    /** The merchant's folders, by name. */
    async folders(): Promise<MediaFolderInfo[]> {
      return db.select({ id: mediaFolders.id, name: mediaFolders.name }).from(mediaFolders).orderBy(asc(mediaFolders.name)).limit(MEDIA_FOLDERS_MAX).all();
    },

    /** A new, empty folder. */
    async createFolder(name: string): Promise<MediaFolderInfo> {
      const folder = { id: crypto.randomUUID().replace(/-/g, ""), name: kept(folderName(name)) };
      const made = await db.values(
        sql`insert into ${mediaFolders} (id, name, created_at) select ${folder.id}, ${folder.name}, ${now().toISOString()} where (select count(*) from ${mediaFolders}) < ${MEDIA_FOLDERS_MAX} on conflict (name) do nothing returning id`,
      );
      if (made.length > 0) return folder;
      const taken = await db.select({ id: mediaFolders.id }).from(mediaFolders).where(eq(mediaFolders.name, folder.name)).get();
      if (taken) throw new MediaError("folder_name_taken", "Another folder has this name", { name: folder.name });
      throw new MediaError("folder_limit", `A store keeps ${MEDIA_FOLDERS_MAX} folders`, { limit: MEDIA_FOLDERS_MAX });
    },

    async renameFolder(id: string, name: string): Promise<MediaFolderInfo> {
      const wanted = kept(folderName(name));
      const free = sql`not exists (select 1 from ${mediaFolders} other where other.name = ${wanted} and other.id <> ${id})`;
      const renamed = await db.update(mediaFolders).set({ name: wanted }).where(and(eq(mediaFolders.id, id), free)).returning({ id: mediaFolders.id }).get();
      if (renamed) return { id, name: wanted };
      if (await folderExists(id)) throw new MediaError("folder_name_taken", "Another folder has this name", { name: wanted });
      throw new MediaError("folder_unknown", "No folder has this id", { folderId: id });
    },

    /** Delete a folder; its images are kept, in none. */
    async deleteFolder(id: string): Promise<MediaFolderInfo> {
      const gone = await db.delete(mediaFolders).where(eq(mediaFolders.id, id)).returning({ id: mediaFolders.id, name: mediaFolders.name }).get();
      if (!gone) throw new MediaError("folder_unknown", "No folder has this id", { folderId: id });
      return gone;
    },

    /** Where the store shows an image. */
    uses: (key: string): Promise<{ uses: MediaUse[]; more: boolean }> => usesOf(db, key),
  };
}

export type MediaCatalog = ReturnType<typeof mediaCatalog>;
