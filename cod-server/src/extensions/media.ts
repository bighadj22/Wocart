/**
 * The store's Media Library for an extension whose passport declares `media`
 * (experimental): the same library the dashboard uses, on the store's own
 * media host. A refusal the caller can act on is an `ExtensionError` with the
 * platform's code; a host's own failure stays a `MediaError`, which the
 * extension's route answers as the platform does.
 */
import type { Env } from "@/types/env";
import { getDb } from "@/db";
import { mediaAppError, mediaDeliveryOf, mediaHostOf } from "@/lib/media";
import { MediaError } from "../../../cod-shared/media/errors";
import { mediaLibrary, type MediaLibrary } from "../../../cod-shared/media/library";
import { ExtensionError, EXTENSION_ERROR_STATUSES } from "../../../wocart-extension/src/routes";
import type { ExtensionMedia, MediaImage } from "../../../wocart-extension/src/media";

/** Where a browser sends a relayed upload for this extension: a route the platform mounts for it. */
export const extensionRelayPath = (key: string) => (mediaId: string) => `/api/ext/${key}/media/uploads/${encodeURIComponent(mediaId)}/content`;

export function extensionLibrary(env: Env, key: string): MediaLibrary {
  return mediaLibrary({ db: getDb(env.DB), host: mediaHostOf(env), delivery: mediaDeliveryOf(env), relayUrl: extensionRelayPath(key) });
}

const STATUSES: ReadonlySet<number> = new Set(EXTENSION_ERROR_STATUSES);

/** A Media Library refusal as the extension sees it: an `ExtensionError` when the caller can act on it; the host's failures as they are. */
export function mediaRefusal(error: unknown): unknown {
  if (!(error instanceof MediaError)) return error;
  const answer = mediaAppError(error);
  return STATUSES.has(answer.statusCode) ? new ExtensionError(answer.statusCode as ExtensionError["status"], answer.code, error.message) : error;
}

const refusing = async <T>(work: () => Promise<T>): Promise<T> => {
  try {
    return await work();
  } catch (error) {
    throw mediaRefusal(error);
  }
};

export function extensionMedia(env: Env, key: string): ExtensionMedia {
  const library = () => extensionLibrary(env, key);
  const media: ExtensionMedia = {
    list: ({ folder, cursor, limit }) => refusing(() => library().list({ folder, after: cursor ?? null, ...(limit === undefined ? {} : { limit }) })),
    requestUpload: (upload) => refusing(() => library().requestUpload(upload)),
    completeUpload: (mediaId, report = {}) => refusing<MediaImage>(() => library().completeUpload(mediaId, report)),
  };
  return Object.freeze(media);
}
