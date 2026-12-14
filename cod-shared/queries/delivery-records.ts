/**
 * The order counts a delivery record is made of (orders/delivery-record.ts):
 * how many orders stand at each stage, for one customer or for one commune's
 * recent orders. Each is a statement, so a read can batch it with others.
 */

import { and, eq, gte, sql, type SQL } from "drizzle-orm";
import type { AppDb } from "../db/client";
import { orders, shipments } from "../db/schema";
import { orderStageSql } from "../orders/stage-sql";

function stageCounts(db: AppDb, where: SQL | undefined) {
  const stage = orderStageSql();
  return db
    .select({ stage, count: sql<number>`count(*)`.mapWith(Number) })
    .from(orders)
    .leftJoin(shipments, eq(shipments.orderId, orders.id))
    .where(where)
    .groupBy(stage);
}

/** A customer's orders by stage, through `idx_orders_customer`. */
export const customerStageCounts = (db: AppDb, customerId: string) => stageCounts(db, eq(orders.customerId, customerId));

/** A commune's orders placed since `since`, by stage, through `orders_commune_created`. */
export const communeStageCounts = (db: AppDb, communeId: string, since: string) => stageCounts(db, and(eq(orders.communeId, communeId), gte(orders.createdAt, since)));
