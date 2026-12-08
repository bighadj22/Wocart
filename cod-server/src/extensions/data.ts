/**
 * The store data an extension reads (experimental), each area only with its
 * scope: an area it may not read is absent. Data comes in the shapes the
 * store's Business Events carry (`cod-shared/events/snapshots`), the same an
 * outside service receives, so they hold across releases and never show the
 * store's own columns, costs or internals.
 *
 * A change goes through the writer the dashboard uses, under the same
 * lifecycle, recording its Business Event with the extension's key. It names
 * the order as the extension read it, so it never overwrites a change made
 * since.
 */
import { and, desc, eq, lt, or, sql } from "drizzle-orm";
import type { AppDb } from "@/db";
import { orders } from "@/db/schema";
import { SCOPES } from "../../../cod-shared/rbac/scopes";
import { ORDER_STATUSES, isOrderStatus, statusMovedOn, type OrderStatus } from "../../../cod-shared/orders/lifecycle";
import { orderSnapshot, type OrderSnapshot } from "../../../cod-shared/events/snapshots";
import type { Author } from "../../../cod-shared/events/actor";
import { updateOrderStatus } from "../../../cod-shared/queries/orders";
import { getOrderShipment } from "../../../cod-shared/shipments/queries";
import { transitionVerdict } from "@/endpoints/orders/transitions";
import { ACTIONS, logActivity } from "@/lib/activity";
import type { AuthUser } from "@/types";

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

/** What a change needs of the order it changes: the order as the extension read it. */
export type SeenOrderSnapshot = Pick<OrderSnapshot, "id" | "status" | "unansweredCalls">;

export type StatusChange =
  | { ok: true; order: OrderSnapshot }
  | { ok: false; reason: "not_found" | "changed" | "has_shipment" }
  | { ok: false; reason: "not_allowed"; allowed: readonly OrderStatus[] };

export interface OrdersData {
  get(id: string): Promise<OrderSnapshot | null>;
  /** Newest first, archived ones included. */
  list(query?: { status?: OrderStatus; limit?: number; cursor?: string | null }): Promise<DataPage<OrderSnapshot>>;
  /** With `orders:update`: moves the order on by its lifecycle, only if it is still as `seen` says. */
  setStatus?(seen: SeenOrderSnapshot, status: OrderStatus): Promise<StatusChange>;
}

/** Who a change is made by: the member or the system, through the extension. */
export interface DataAuthor {
  readonly author: Author & { extension: string };
  /** The member, for the store's activity log; null for the system. */
  readonly member: Pick<AuthUser, "id" | "name" | "role"> | null;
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

function ordersData(db: AppDb, scopes: ReadonlySet<string>, by: DataAuthor): OrdersData {
  const snapshot = orderSnapshot(sql`${orders.id}`).sql;
  const get = async (id: string) => {
    const row = await db.select({ snapshot }).from(orders).where(eq(orders.id, checkId(id))).get();
    return row ? (JSON.parse(row.snapshot as string) as OrderSnapshot) : null;
  };
  const setStatus = async (seen: SeenOrderSnapshot, status: OrderStatus): Promise<StatusChange> => {
    if (!seen || typeof seen !== "object" || !isOrderStatus(seen.status) || !Number.isSafeInteger(seen.unansweredCalls)) {
      fail("INVALID_QUERY", "A change names the order as it was read: { id, status, unansweredCalls }");
    }
    const id = checkId(seen.id);
    if (!isOrderStatus(status)) fail("INVALID_QUERY", `"${String(status)}" is not an order status`);
    const order = await db.select({ status: orders.status }).from(orders).where(eq(orders.id, id)).get();
    if (!order) return { ok: false, reason: "not_found" };
    const facts = { status: seen.status, unansweredCalls: seen.unansweredCalls };
    if (statusMovedOn(order, facts)) return { ok: false, reason: "changed" };
    const verdict = transitionVerdict(order.status, Boolean(await getOrderShipment(db, id)), status);
    if (!verdict.ok) return verdict.code === "ORDER_HAS_SHIPMENT" ? { ok: false, reason: "has_shipment" } : { ok: false, reason: "not_allowed", allowed: verdict.allowed };
    const change = await updateOrderStatus(db, id, status, by.author, facts);
    if (!change.ok) return { ok: false, reason: change.reason === "not_found" ? "not_found" : change.reason === "has_shipment" ? "has_shipment" : "changed" };
    if (by.member) await logActivity(db, by.member, ACTIONS.ORDER_STATUS_CHANGED, { type: "order", id }, { from: order.status, to: status, extension: by.author.extension });
    return { ok: true, order: (await get(id))! };
  };
  return {
    get,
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
    ...(scopes.has(SCOPES.ORDERS_UPDATE) ? { setStatus } : {}),
  };
}

/** The store data these scopes open; the scopes are the ones both the extension and its member hold. */
export function extensionData(db: AppDb, scopes: ReadonlySet<string>, by: DataAuthor): ExtensionData {
  return Object.freeze({
    ...(scopes.has(SCOPES.ORDERS_READ) ? { orders: Object.freeze(ordersData(db, scopes, by)) } : {}),
  });
}
