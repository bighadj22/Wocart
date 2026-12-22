import { apiFetch } from "@/lib/api";
import type { UploadFolder } from "../../../../cod-shared/media/keys";
import type { MediaImage } from "../../../../cod-shared/media/model";

/** An image of the store's Media Library, as its list answers it. */
export interface LibraryImage extends MediaImage {
  /** A small preview; the image itself on a store whose delivery does not resize. */
  thumbUrl: string;
  createdAt: string;
}

export interface LibraryPage {
  images: LibraryImage[];
  next: string | null;
}

export const LIBRARY_PAGE_SIZE = 40;
/** The most images one release takes. */
export const RELEASE_LIMIT = 100;

export async function listImages({ folder, after }: { folder?: UploadFolder; after?: string | null } = {}): Promise<LibraryPage> {
  const query = new URLSearchParams({ limit: String(LIBRARY_PAGE_SIZE) });
  if (folder) query.set("folder", folder);
  if (after) query.set("after", after);
  const page = await apiFetch<{ data: LibraryImage[]; nextCursor: string | null }>(`/api/media?${query}`);
  return { images: page.data, next: page.nextCursor };
}

/** Deletes up to `RELEASE_LIMIT` images; the ones the store still shows are kept, and answered in `shown`. */
export async function releaseImages(keys: readonly string[]): Promise<{ released: string[]; shown: string[] }> {
  return (
    await apiFetch<{ data: { released: string[]; shown: string[] } }>("/api/media/release", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ keys }),
    })
  ).data;
}
