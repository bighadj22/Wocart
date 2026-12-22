/**
 * What waits for the member besides the orders themselves: products to buy
 * again, abandoned checkouts to call, reviews to read. Each is counted by the
 * rule of its own page, and only for who may open it.
 */
import type { AppDb } from "../db/client";
import { countToContact } from "./checkout-recovery";
import { countPendingReviews } from "./reviews";
import { stockLevels } from "./stock-list";

export interface ToDo {
  stock: { low: number; out: number } | null;
  checkouts: number | null;
  reviews: number | null;
}

export async function toDo(db: AppDb, may: Record<keyof ToDo, boolean>): Promise<ToDo> {
  const [stock, checkouts, reviews] = await Promise.all([may.stock ? stockLevels(db) : null, may.checkouts ? countToContact(db) : null, may.reviews ? countPendingReviews(db) : null]);
  return { stock, checkouts, reviews };
}
