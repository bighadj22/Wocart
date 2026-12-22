/**
 * Why the Media module refused or failed. Callers map a reason to their own
 * answer (cod-server: an error code and an HTTP status); `retryable` says
 * whether the same call may succeed later.
 */

export type MediaErrorReason =
  /** The store's media configuration is missing or wrong. */
  | "not_configured"
  /** A content type the store does not keep, or a file whose bytes are not what it claims. */
  | "type_refused"
  /** Larger than a ticket allows, or than the ticket said. */
  | "too_large"
  /** A folder a browser may not upload into. */
  | "folder_refused"
  /** No folder of the merchant's has this id. */
  | "folder_unknown"
  /** Another folder has this name. */
  | "folder_name_taken"
  /** The store has as many folders as it may keep. */
  | "folder_limit"
  /** A name with nothing in it. */
  | "name_refused"
  /** Not a Media Key. */
  | "key_invalid"
  /** A key no ready file has: never uploaded, still pending, or kept by another host. */
  | "not_ready"
  /** No pending upload has this id. */
  | "upload_unknown"
  /** The host does not hold the file the upload should have sent. */
  | "upload_missing"
  /** The host holds a file, but not the one the ticket was for. */
  | "upload_mismatch"
  /** The host refused the request: credentials, plan, or a request it will never accept. */
  | "host_refused"
  /** The host could not answer now: rate limit, outage, network. */
  | "host_unavailable";

const RETRYABLE: ReadonlySet<MediaErrorReason> = new Set(["host_unavailable"]);

export class MediaError extends Error {
  readonly retryable: boolean;

  constructor(
    readonly reason: MediaErrorReason,
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = "MediaError";
    this.retryable = RETRYABLE.has(reason);
  }
}

/** The reason a host's HTTP status means. */
export function hostFailure(status: number): MediaErrorReason {
  return status === 408 || status === 429 || status >= 500 ? "host_unavailable" : "host_refused";
}

/** Runs a write that puts images in the merchant's folder `folderId`: refused (`folder_unknown`) when there is no such folder, which the database itself checks. */
export async function inKnownFolder<T>(folderId: string | null | undefined, write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (error) {
    const cause = error instanceof Error && error.cause instanceof Error ? error.cause.message : "";
    if (folderId && `${error} ${cause}`.includes("FOREIGN KEY constraint failed")) throw new MediaError("folder_unknown", "No folder has this id", { folderId });
    throw error;
  }
}
