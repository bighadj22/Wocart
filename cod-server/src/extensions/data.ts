/**
 * The store data an extension reads (experimental), each area only with its
 * scope: an area it may not read is absent. Data comes in the shapes the
 * store's Business Events carry (`cod-shared/events/snapshots`), the same an
 * outside service receives, so they hold across releases and never show the
 * store's own columns, costs or internals.
 */
import { and, desc, eq, lt, or, sql } from "drizzle-orm";
import type { AppDb } from "@/db";
import { orders } from "@/db/schema";
import { SCOPES } from "../../../cod-shared/rbac/scopes";
import { ORDER_STATUSES, type OrderStatus } from "../../../cod-shared/orders/lifecycle";
import { orderSnapshot, type OrderSnapshot } from "../../../cod-shared/events/snapshots";

export type ExtensionDataCode = "INVALID_ID" | "INVALID_QUERY" | "INVALID_CURSOR";

export class ExtensionDataError extends Error {
  constructor(
    readonly code: ExtensionDataCode,
    message: string,
  ) {
    super(message);
    this.name = "ExtensionDataError";
  }
}

const fail = (code: ExtensionDataCode, message: string): never => {
  throw new ExtensionDataError(code, message);
};

export const DATA_PAGE_SIZE = 100;

export interface DataPage<T> {
  items: T[];
  /** Pass it back for the next page; null on the last one. */
  cursor: string | null;
}

export interface OrdersData {
  get(id: string): Promise<OrderSnapshot | null>;
  /** Newest first, archived ones included. */
  list(query?: { status?: OrderStatus; limit?: number; cursor?: string | null }): Promise<DataPage<OrderSnapshot>>;
}

export interface ExtensionData {
  /** With `orders:read`. */
  readonly orders?: OrdersData;
}

const ID = /^[^\u0000-\u001f\u007f]{1,128}$/;
const checkId = (id: unknown): string => (typeof id === "string" && ID.test(id) ? id : fail("INVALID_ID", "An id is 1 to 128 characters, none of them control characters"));

interface Position {
  c: string;
  i: string;
}

const encode = (position: Position): string => btoa(JSON.stringify(position)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

function decode(cursor: string): Position {
  let position: Position;
  try {
    if (cursor.length > 512) throw new Error();
    position = JSON.parse(atob(cursor.replace(/-/g, "+").replace(/_/g, "/"))) as Position;
  } catch {
    return fail("INVALID_CURSOR", "This cursor is not one a list returned");
  }
  if (!position || typeof position.c !== "string" || typeof position.i !== "string") fail("INVALID_CURSOR", "This cursor is not one a list returned");
  return position;
}

function ordersData(db: AppDb): OrdersData {
  const snapshot = orderSnapshot(sql`${orders.id}`).sql;
  return {
    async get(id) {
      const row = await db.select({ snapshot }).from(orders).where(eq(orders.id, checkId(id))).get();
      return row ? (JSON.parse(row.snapshot as string) as OrderSnapshot) : null;
    },
    async list(query = {}) {
      if (!query || typeof query !== "object") fail("INVALID_QUERY", "A list query is { status?, limit?, cursor? }");
      const { status, limit = 50, cursor } = query;
      if (!Number.isInteger(limit) || limit < 1 || limit > DATA_PAGE_SIZE) fail("INVALID_QUERY", `A page holds 1 to ${DATA_PAGE_SIZE} orders`);
      if (status !== undefined && !(ORDER_STATUSES as readonly unknown[]).includes(status)) fail("INVALID_QUERY", `"${String(status)}" is not an order status`);
      const after = cursor ? decode(cursor) : null;
      const rows = await db
        .select({ snapshot, createdAt: orders.createdAt, id: orders.id })
        .from(orders)
        .where(
          and(
            status ? eq(orders.status, status) : undefined,
            after ? or(lt(orders.createdAt, after.c), and(eq(orders.createdAt, after.c), lt(orders.id, after.i))) : undefined,
          ),
        )
        .orderBy(desc(orders.createdAt), desc(orders.id))
        .limit(limit + 1)
        .all();
      const items = rows.slice(0, limit);
      const last = items.at(-1);
      return {
        items: items.map((row) => JSON.parse(row.snapshot as string) as OrderSnapshot),
        cursor: rows.length > limit && last ? encode({ c: last.createdAt, i: last.id }) : null,
      };
    },
  };
}

/** The store data these scopes open; the scopes are the ones both the extension and its member hold. */
export function extensionData(db: AppDb, scopes: ReadonlySet<string>): ExtensionData {
  return Object.freeze({
    ...(scopes.has(SCOPES.ORDERS_READ) ? { orders: Object.freeze(ordersData(db)) } : {}),
  });
}
