import { apiFetch } from "@/lib/api";
import type { MediaFolderInfo, MediaImage, MediaUse } from "../../../../cod-shared/media/model";

export type { MediaFolderInfo, MediaUse };

/** An image of the store's Media Library, as its list answers it. */
export interface LibraryImage extends MediaImage {
  /** A small preview; the image itself on a store whose delivery does not resize. */
  thumbUrl: string;
  /** What the merchant finds it by; null for an image kept before names. */
  name: string | null;
  /** The merchant's folder it is in; null when in none. */
  folderId: string | null;
  createdAt: string;
}

export interface LibraryPage {
  images: LibraryImage[];
  next: string | null;
}

export const LIBRARY_PAGE_SIZE = 40;

const sent = (method: string, body: unknown): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const dataOf = async <T>(path: string, init?: RequestInit) => (await apiFetch<{ data: T }>(path, init)).data;

export async function listImages({ folder, search, after }: { folder?: string; search?: string; after?: string | null } = {}): Promise<LibraryPage> {
  const query = new URLSearchParams({ limit: String(LIBRARY_PAGE_SIZE) });
  if (folder) query.set("folder", folder);
  if (search) query.set("search", search);
  if (after) query.set("after", after);
  const page = await apiFetch<{ data: LibraryImage[]; nextCursor: string | null }>(`/api/media?${query}`);
  return { images: page.data, next: page.nextCursor };
}

/** Deletes up to `IMAGES_PER_CHANGE` images; the ones the store still shows are kept, and answered in `shown`. */
export const releaseImages = (keys: readonly string[]) => dataOf<{ released: string[]; shown: string[] }>("/api/media/release", sent("POST", { keys }));

/** Puts up to `IMAGES_PER_CHANGE` images in a folder, or in none. */
export const moveImages = (keys: readonly string[], folderId: string | null) => dataOf<{ moved: number }>("/api/media/move", sent("POST", { keys, folderId }));

export const renameImage = (key: string, name: string) => dataOf<LibraryImage>("/api/media/rename", sent("POST", { key, name }));

/** Where the store shows an image; `more` when it is shown in more places than these. */
export const imageUses = (key: string) => dataOf<{ uses: MediaUse[]; more: boolean }>(`/api/media/uses?key=${encodeURIComponent(key)}`);

export const listFolders = () => dataOf<MediaFolderInfo[]>("/api/media/folders");
export const createFolder = (name: string) => dataOf<MediaFolderInfo>("/api/media/folders", sent("POST", { name }));
export const renameFolder = (id: string, name: string) => dataOf<MediaFolderInfo>(`/api/media/folders/${encodeURIComponent(id)}`, sent("PATCH", { name }));
export const deleteFolder = (id: string) => dataOf<MediaFolderInfo>(`/api/media/folders/${encodeURIComponent(id)}`, { method: "DELETE" });
