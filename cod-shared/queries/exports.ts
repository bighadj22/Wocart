/**
 * What a file of the store's orders or customers is made of: the rows its
 * list leaves, newest first, page after page from the last row read, so an
 * order or a customer added meanwhile never shifts or repeats one.
 */
import { asc, sql } from "drizzle-orm";
import type { AppDb } from "../db/client";
import { orderProducts, shipments } from "../db/schema";
import { countCustomers, getAllCustomers, type CustomerFilters } from "./customers";
import { countOrders, encodeOrderCursor, getAllOrders, nextOrderCursor, parseOrderCursor, type OrderFilters } from "./orders";

/** Rows in one page of an export: small enough to be answered within a Worker's time on any plan. */
export const EXPORT_PAGE = 200;

const pageAfter = <Row>(rows: readonly Row[], cursorOf: (last: Row) => string) => (rows.length === EXPORT_PAGE ? cursorOf(rows.at(-1)!) : null);

/** The next orders, each with the lines it sold and the moment it was delivered. `total` comes with the first page. */
export async function exportOrders(db: AppDb, filters: Omit<OrderFilters, "limit" | "offset">) {
  const [rows, total] = await Promise.all([getAllOrders(db, { ...filters, limit: EXPORT_PAGE }), filters.cursor ? null : countOrders(db, filters)]);
  const listed = sql`(select value from json_each(${JSON.stringify(rows.map((order) => order.id))}))`;
  const [lines, deliveries] = await db.batch([
    db
      .select({
        orderId: orderProducts.orderId,
        productName: orderProducts.productName,
        variantLabel: orderProducts.variantLabel,
        sku: orderProducts.sku,
        quantity: orderProducts.quantity,
        returnedQuantity: orderProducts.returnedQuantity,
        pricePerUnit: orderProducts.pricePerUnit,
        lineTotal: orderProducts.lineTotal,
      })
      .from(orderProducts)
      .where(sql`${orderProducts.orderId} in ${listed}`)
      .orderBy(asc(sql`${orderProducts}.rowid`)),
    db.select({ orderId: shipments.orderId, deliveredAt: shipments.deliveredAt }).from(shipments).where(sql`${shipments.orderId} in ${listed}`),
  ]);
  const linesOf = new Map<string, Array<Omit<(typeof lines)[number], "orderId">>>(rows.map((order) => [order.id, []]));
  for (const { orderId, ...line } of lines) linesOf.get(orderId)?.push(line);
  const deliveredAt = new Map(deliveries.map((shipment) => [shipment.orderId, shipment.deliveredAt]));
  return {
    rows: rows.map((order) => ({ ...order, deliveredAt: deliveredAt.get(order.id) ?? null, lines: linesOf.get(order.id)! })),
    next: pageAfter(rows, (last) => nextOrderCursor(filters, last)),
    total,
  };
}

/** The next customers, each with their totals and how their deliveries went. `total` comes with the first page. */
export async function exportCustomers(db: AppDb, { cursor, ...filters }: CustomerFilters & { cursor?: string }) {
  const before = cursor ? (parseOrderCursor(cursor) ?? undefined) : undefined;
  const [rows, total] = await Promise.all([getAllCustomers(db, { ...filters, before, limit: EXPORT_PAGE }), before ? null : countCustomers(db, filters)]);
  return { rows, next: pageAfter(rows, (last) => encodeOrderCursor(last.createdAt, last.id)), total };
}
