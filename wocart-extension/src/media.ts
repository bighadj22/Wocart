/**
 * The store's Media Library, for an extension whose passport declares
 * `media` (experimental): the images a store keeps on its media host
 * (ImageKit or R2), listed and uploaded as the dashboard does. A browser
 * sends the file itself, with the ticket `requestUpload` gives; a host that
 * relays is sent through a route the platform mounts for the extension,
 * behind the permission `media.upload` names. The upload counts once
 * `completeUpload` confirms it.
 */

/** The folders a store keeps files in. */
export const MEDIA_FOLDERS = ["products", "landing", "reviews", "team"] as const;
export type MediaFolder = (typeof MEDIA_FOLDERS)[number];

/** The folders a browser uploads into; `reviews/` and `team/` are written by the store's server alone. */
export const UPLOAD_FOLDERS = ["products", "landing"] as const satisfies readonly MediaFolder[];
export type UploadFolder = (typeof UPLOAD_FOLDERS)[number];

const MAX_KEY_LENGTH = 512;
const SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/**
 * Whether `value` can be a Media Key: a store folder, then segments of
 * letters, digits, `.`, `_` and `-` that start with a letter or digit, so no
 * empty, `.` or `..` segment, no space, query, fragment or escape.
 */
export function isMediaKey(value: unknown): value is string {
  if (typeof value !== "string" || value.length === 0 || value.length > MAX_KEY_LENGTH) return false;
  const [folder, ...rest] = value.split("/");
  return (MEDIA_FOLDERS as readonly string[]).includes(folder!) && rest.length > 0 && rest.every((segment) => SEGMENT.test(segment));
}

/** The URL a browser fetches a Media Key from: the delivery's origin, a slash and the key. Throws for a value that is not a Media Key. */
export function mediaUrl(key: string, delivery: { readonly origin: string }): string {
  if (!isMediaKey(key)) throw new TypeError(`Not a Media Key: ${JSON.stringify(key).slice(0, 80)}`);
  return `${delivery.origin}/${key}`;
}

/** The image types a store keeps. */
export const MEDIA_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"] as const;
export type MediaType = (typeof MEDIA_TYPES)[number];

/** An image of the store's: its key, the URL a browser fetches it from, and its size when known. */
export interface MediaImage {
  key: string;
  url: string;
  width: number | null;
  height: number | null;
}

/** How a browser sends the file of an upload ticket. */
export type UploadSend =
  | { kind: "form"; method: "POST"; url: string; fields: Record<string, string>; fileField: string }
  | { kind: "put"; method: "PUT"; url: string; headers: Record<string, string> }
  | { kind: "relay"; method: "PUT"; url: string; headers: Record<string, string> };

export interface UploadTicket {
  mediaId: string;
  key: string;
  expiresAt: string;
  send: UploadSend;
}

/** What the browser reports once its file is sent; the host checks it. */
export interface UploadReport {
  hostRef?: string | null;
  width?: number | null;
  height?: number | null;
}

export interface ExtensionMedia {
  /** The store's ready images in `folder`, newest first. */
  list(query: { folder: UploadFolder; cursor?: string | null; limit?: number }): Promise<{ items: Array<MediaImage & { createdAt: string }>; next: string | null }>;
  /** A ticket for one browser upload of `bytes` bytes of `contentType`. Refused (an `ExtensionError` 400) for another folder or type, or a file too large. */
  requestUpload(upload: { folder: UploadFolder; contentType: string; bytes: number }): Promise<UploadTicket>;
  /** Confirms a ticketed upload, once the browser has sent its file. */
  completeUpload(mediaId: string, report?: UploadReport): Promise<MediaImage>;
}
