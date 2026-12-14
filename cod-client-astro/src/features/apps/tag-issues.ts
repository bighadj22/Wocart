import { ApiError } from "@/lib/api";
import type { TagIssueCode } from "../../../../cod-shared/tags/issues";

type Translate = (key: string, values?: Record<string, string | number>) => string;

const KNOWN: readonly TagIssueCode[] = ["PROJECT_ID_REQUIRED", "INVALID_PROJECT_ID", "PROJECT_KEY_REQUIRED", "INVALID_PROJECT_KEY", "REGION_REQUIRED", "REGION_MISMATCH"];

/** A Storefront Tag App's refused save, said in the member's language: the first issue the server listed. */
export function tagSaveError(error: unknown, t: Translate): Error {
  if (!(error instanceof ApiError)) return error instanceof Error ? error : new Error(String(error));
  const issues = (error.context?.issues ?? []) as Array<{ code?: string }>;
  const code = issues.find((issue) => KNOWN.includes(issue.code as TagIssueCode))?.code;
  return new Error(code ? t(`tags.errors.${code}`) : error.message);
}
