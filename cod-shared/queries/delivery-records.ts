/**
 * The order counts a delivery record is made of (orders/delivery-record.ts):
 * how many orders stand at each stage, for one customer, for each customer of
 * a page, or for one commune's recent orders. Each is a statement, so a read can batch it with others.
 */

import { and, eq, gte, inArray, sql, type SQL } from "drizzle-orm";
import type { AppDb } from "../db/client";
import { orders, shipments } from "../db/schema";
import { deliveryRecordOf, RETURNED_STAGES, RISKY_RETURNED_PARCELS, RISKY_RETURNED_RATE, type DeliveryRecord } from "../orders/delivery-record";
import type { OrderStage } from "../orders/stage";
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

/** The orders of each of these customers by stage. The ids travel as one value, so a page of any size fits D1's parameter limit. */
export function customersStageCounts(db: AppDb, customerIds: readonly string[]) {
  const stage = orderStageSql();
  return db
    .select({ customerId: orders.customerId, stage: stage.as("stage"), count: sql<number>`count(*)`.mapWith(Number).as("count") })
    .from(orders)
    .leftJoin(shipments, eq(shipments.orderId, orders.id))
    .where(sql`${orders.customerId} in (select value from json_each(${JSON.stringify(customerIds)}))`)
    .groupBy(orders.customerId, stage);
}

/** Each customer's delivery record, from `customersStageCounts`. A customer without an order has none here. */
export function deliveryRecordsOf(rows: ReadonlyArray<{ customerId: string; stage: OrderStage; count: number }>): Map<string, DeliveryRecord> {
  const counts = new Map<string, Array<{ stage: OrderStage; count: number }>>();
  for (const { customerId, ...row } of rows) counts.set(customerId, [...(counts.get(customerId) ?? []), row]);
  return new Map([...counts].map(([customerId, stages]) => [customerId, deliveryRecordOf(stages)]));
}

/** The ids of the risky customers: `isRiskyRecord` (orders/delivery-record.ts) said in SQL, for a list that filters by it. */
export function riskyCustomers(db: AppDb) {
  const stage = orderStageSql();
  const returned = sql`sum(${inArray(stage, [...RETURNED_STAGES])})`;
  const delivered = sql`sum(${stage} = 'delivered')`;
  return db
    .select({ customerId: orders.customerId })
    .from(orders)
    .innerJoin(shipments, eq(shipments.orderId, orders.id))
    .groupBy(orders.customerId)
    .having(sql`${returned} >= ${RISKY_RETURNED_PARCELS} and ${returned} * 100 >= ${RISKY_RETURNED_RATE} * (${delivered} + ${returned})`);
}

/** A commune's orders placed since `since`, by stage, through `orders_commune_created`. */
export const communeStageCounts = (db: AppDb, communeId: string, since: string) => stageCounts(db, and(eq(orders.communeId, communeId), gte(orders.createdAt, since)));
