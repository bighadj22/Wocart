import type { CursorPage } from "@/hooks/use-cursor-page";
import { apiFetch } from "@/lib/api";
import type { ActivityLog, ActivityQuery } from "./types";

const PAGE_SIZE = 50;

/** The activity a query asks for, newest first, from where the page before ended. */
export async function listActivity(query: ActivityQuery, before: string | null): Promise<CursorPage<ActivityLog, string>> {
  const url = new URLSearchParams({ limit: String(PAGE_SIZE) });
  for (const [key, value] of Object.entries({ ...query, before })) if (value) url.set(key, value);
  const { data, next } = await apiFetch<{ data: ActivityLog[]; next: string | null }>(`/api/activity-logs?${url}`);
  return { rows: data, next };
}
