/**
 * Analytics Handlers
 *
 * HTTP handlers for the /api/analytics/* routes.
 */

import type { Context } from "hono";
import type { AppContext } from "@/types";
import { getDb } from "@/db";
import { ownOrdersOf } from "@/lib/order-visibility";
import { storeMoney } from "../../../../cod-shared/finance/store-money";
import { hasPermission } from "../../../../cod-shared/rbac/utils";
import { SCOPES } from "../../../../cod-shared/rbac/scopes";
import type { ResultWindow } from "../../../../cod-shared/orders/delivery-record";
import { deliveryDays, deliveryResults, type DeliveryFilter } from "../../../../cod-shared/queries/delivery-results";
import { toDo } from "../../../../cod-shared/queries/to-do";
import { getOrderActivity, getOrderStageStats, type ActivityWindow } from "../../../../cod-shared/queries/analytics";

/**
 * GET /api/analytics/order-stages
 * Orders counted by stage, and how many need the merchant's attention.
 */
export async function getOrderStages(c: Context<AppContext>) {
  const db = getDb(c.env.DB);
  const { archived } = (c.req as unknown as { valid: (target: "query") => { archived: "include" | "exclude" } }).valid("query");
  return c.json({ success: true, data: await getOrderStageStats(db, { archived, assigneeId: ownOrdersOf(c) }) }, 200);
}

/**
 * GET /api/analytics/order-activity
 * Orders placed per store day over a window, and the window before it.
 */
export async function getOrderActivityStats(c: Context<AppContext>) {
  const { days } = (c.req as unknown as { valid: (target: "query") => { days: ActivityWindow } }).valid("query");
  const db = getDb(c.env.DB);
  return c.json({ success: true, data: await getOrderActivity(db, days) }, 200);
}

/**
 * GET /api/analytics/money
 * What came in and what it cost over a window, and the parcels of the one before.
 */
export async function getMoney(c: Context<AppContext>) {
  const { days } = (c.req as unknown as { valid: (target: "query") => { days: ActivityWindow } }).valid("query");
  return c.json({ success: true, data: await storeMoney(getDb(c.env.DB), days) }, 200);
}

/**
 * GET /api/analytics/to-do
 * What waits besides the orders, for the pages the member may open.
 */
export async function getToDo(c: Context<AppContext>) {
  const { role, scopes } = c.get("user");
  const may = (scope: string) => role === "admin" || hasPermission(scopes, scope);
  const data = await toDo(getDb(c.env.DB), { stock: may(SCOPES.PRODUCTS_READ), checkouts: may(SCOPES.ABANDONED_ORDERS_READ), reviews: may(SCOPES.REVIEWS_READ) });
  return c.json({ success: true, data }, 200);
}

/**
 * GET /api/analytics/deliveries
 * What became of the parcels sent over a window, by carrier and wilaya.
 */
export async function getDeliveryResults(c: Context<AppContext>) {
  const { days } = (c.req as unknown as { valid: (target: "query") => { days: ResultWindow } }).valid("query");
  return c.json({ success: true, data: await deliveryResults(getDb(c.env.DB), days) }, 200);
}

/**
 * GET /api/analytics/deliveries/days
 * The same parcels by the day they were sent, for one carrier, one wilaya or all.
 */
export async function getDeliveryDays(c: Context<AppContext>) {
  const { days, carrier, wilaya } = (c.req as unknown as { valid: (target: "query") => { days: ResultWindow; carrier?: DeliveryFilter["carrier"]; wilaya?: number | null } }).valid("query");
  return c.json({ success: true, data: await deliveryDays(getDb(c.env.DB), days, { carrier, wilayaId: wilaya }) }, 200);
}
