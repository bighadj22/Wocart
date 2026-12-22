/** One page of `media` rows, newest first: where the last one ended, and where this one does. */
import { and, desc, eq, lt, or, type SQL } from "drizzle-orm";
import { media } from "../db/schema";

const LARGEST_PAGE = 100;

export const newestFirst = [desc(media.createdAt), desc(media.id)];

export function pageSize(limit: number | undefined): number {
  return Math.min(Math.max(limit ?? 50, 1), LARGEST_PAGE);
}

/** The rows after the page that answered `next`; every row without one. */
export function afterPage(next: string | null | undefined): SQL | undefined {
  const [createdAt, id] = next?.split("|") ?? [];
  if (createdAt === undefined || id === undefined) return undefined;
  return or(lt(media.createdAt, createdAt), and(eq(media.createdAt, createdAt), lt(media.id, id)));
}

/** A page out of rows read one past its size: that one says there is a next page. */
export function pageOf<Row extends { id: string; createdAt: string }>(rows: readonly Row[], size: number): { page: Row[]; next: string | null } {
  const page = rows.slice(0, size);
  const last = page.at(-1);
  return { page, next: rows.length > size && last ? `${last.createdAt}|${last.id}` : null };
}
