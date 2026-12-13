/** What a Storefront Tag's write path reports: every problem at once, coded for the dashboard. */

export type TagIssueCode =
  | "NOT_AN_OBJECT"
  | "UNKNOWN_KEY"
  | "INVALID_FIELD"
  | "INVALID_CHOICE"
  | "PROJECT_ID_REQUIRED"
  | "INVALID_PROJECT_ID"
  | "PROJECT_KEY_REQUIRED"
  | "INVALID_PROJECT_KEY"
  | "REGION_REQUIRED"
  | "REGION_MISMATCH";

export interface TagIssue {
  /** The key in the submitted document, or "" for the document itself. */
  path: string;
  code: TagIssueCode;
  /** Developer-facing English. The dashboard localises by `code`. */
  message: string;
}

export type TagValidation<T> = { ok: true; setup: T } | { ok: false; issues: TagIssue[] };

export const issue = (path: string, code: TagIssueCode, message: string): TagIssue => ({ path, code, message });

export const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
