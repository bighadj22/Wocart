/**
 * Analytics Queries
 *
 * Read-only queries for the dashboard and reporting endpoints, each one
 * database round-trip with no client-side aggregation.
 */

import { and, count, eq, gte, ne, sql } from "drizzle-orm";
import type { AppDb } from "../db/client";
import { orders, shipments } from "../db/schema";
import type { OrderStage } from "../orders/stage";
import { inCallList } from "../orders/calls";
import { orderNeedsAttentionSql, orderStageSql } from "../orders/stage-sql";
import { STORE_UTC_OFFSET_HOURS } from "../time/store-day";

export interface OrderStageStats {
  /** Orders per stage — archived ones too, unless left out; only stages with at least one order. */
  stages: Array<{ stage: OrderStage; count: number }>;
  /** Orders whose delivery needs the merchant, whatever their stage. */
  needsAttention: number;
  /** Orders the merchant archived. */
  archived: number;
  /** Orders still waiting (new, or the customer not reached) with a callback set. */
  callbacks: number;
  /** Of those, the ones whose callback time has come. */
  callbacksDue: number;
  /** Orders on no answer, by their call: Call 1, Call 2, and Call 3 with every later call (orders/calls.ts). */
  noAnswer: { call1: number; call2: number; call3OrMore: number };
  /** Of the parcels whose delivery ended, the share delivered (`deliveryRate`). */
  deliveryRate: number | null;
}

/**
 * Of the parcels whose delivery ended — delivered or returned — the share
 * delivered, as a whole percent; null before any ended. A return under way
 * can still end delivered, and a parcel the carrier cancelled never reached
 * the customer: neither counts, for or against.
 */
export function deliveryRate(stages: ReadonlyArray<{ stage: OrderStage; count: number }>): number | null {
  const count = (stage: OrderStage) => stages.find((entry) => entry.stage === stage)?.count ?? 0;
  const delivered = count("delivered");
  const ended = delivered + count("returned");
  return ended === 0 ? null : Math.round((delivered / ended) * 100);
}

/**
 * Orders by the stage the merchant sees, how many need attention, how many
 * are archived, and the delivery rate. Every order counts;
 * `archived: "exclude"` gives the working lists' counts instead, which leave
 * archived orders out. The delivery rate always reads every order: archiving
 * a finished order never changes how its delivery ended.
 */
/** `assigneeId`: only the orders with that team member — for a member who sees only their own. */
export async function getOrderStageStats(db: AppDb, options: { archived?: "include" | "exclude"; assigneeId?: string } = {}): Promise<OrderStageStats> {
  const stage = orderStageSql();
  const attention = orderNeedsAttentionSql();
  const isArchived = sql`(${orders.archivedAt} is not null)`;
  const callback = sql`(${orders.callbackAt} is not null and ${orders.status} in ('new', 'unreachable') and ${orders.archivedAt} is null)`;
  const now = new Date().toISOString();
  const rows = await db
    .select({
      stage,
      all: count(),
      archived: sql<number>`sum(${isArchived})`,
      attention: sql<number>`sum(${attention})`,
      archivedAttention: sql<number>`sum(${attention} and ${isArchived})`,
      callbacks: sql<number>`sum(${callback})`,
      callbacksDue: sql<number>`sum(${callback} and ${orders.callbackAt} <= ${now})`,
      call1: sql<number>`sum(${inCallList(1)})`,
      call2: sql<number>`sum(${inCallList(2)})`,
      call3OrMore: sql<number>`sum(${inCallList(3)})`,
    })
    .from(orders)
    .leftJoin(shipments, eq(shipments.orderId, orders.id))
    .where(options.assigneeId === undefined ? undefined : eq(orders.assigneeId, options.assigneeId))
    .groupBy(stage)
    .all();
  const exclude = options.archived === "exclude";
  const every = rows.map((r) => ({ stage: r.stage, count: Number(r.all) }));
  const stages = rows
    .map((r) => ({ stage: r.stage, count: Number(r.all) - (exclude ? Number(r.archived ?? 0) : 0) }))
    .filter((entry) => entry.count > 0);
  return {
    stages,
    needsAttention: rows.reduce((sum, r) => sum + Number(r.attention ?? 0) - (exclude ? Number(r.archivedAttention ?? 0) : 0), 0),
    archived: rows.reduce((sum, r) => sum + Number(r.archived ?? 0), 0),
    callbacks: rows.reduce((sum, r) => sum + Number(r.callbacks ?? 0), 0),
    callbacksDue: rows.reduce((sum, r) => sum + Number(r.callbacksDue ?? 0), 0),
    noAnswer: {
      call1: rows.reduce((sum, r) => sum + Number(r.call1 ?? 0), 0),
      call2: rows.reduce((sum, r) => sum + Number(r.call2 ?? 0), 0),
      call3OrMore: rows.reduce((sum, r) => sum + Number(r.call3OrMore ?? 0), 0),
    },
    deliveryRate: deliveryRate(every),
  };
}

/** The windows the overview offers, in days. */
export const ACTIVITY_WINDOWS = [7, 30, 90] as const;
export type ActivityWindow = (typeof ACTIVITY_WINDOWS)[number];


export interface OrderActivityDay {
  /** The store's calendar day, YYYY-MM-DD. */
  date: string;
  orders: number;
  /** What those orders are worth to the store: price plus delivery fee. */
  orderValue: number;
}

/** A store day is read in spans of this many hours, from midnight. */
export const ACTIVITY_SPAN_HOURS = 4;

export interface OrderActivitySpan {
  /** 0 is Sunday. */
  weekday: number;
  /** The store hour the span starts at: 0, 4, 8, 12, 16 or 20. */
  hour: number;
  orders: number;
}

export interface OrderActivity {
  /** First day of the window, YYYY-MM-DD, store time. */
  from: string;
  /** Today, store time — the window's last day. */
  to: string;
  /** Days with at least one order, oldest first; a missing day had none. */
  days: OrderActivityDay[];
  /** The window's orders by weekday and time of day, store time; a missing span had none. */
  byTime: OrderActivitySpan[];
  /** The same number of days just before the window, for comparison. */
  previous: { orders: number; orderValue: number };
}

function storeDay(instant: Date, shiftDays = 0): string {
  const shifted = new Date(instant.getTime() + STORE_UTC_OFFSET_HOURS * 3_600_000 + shiftDays * 86_400_000);
  return shifted.toISOString().slice(0, 10);
}

/**
 * Orders placed per store day over the last `window` days (today included),
 * when in the week they came, and the totals of the window before it. Cancelled orders are left out: they
 * are worth nothing to the store.
 */
export async function getOrderActivity(db: AppDb, window: ActivityWindow, now: Date = new Date()): Promise<OrderActivity> {
  const to = storeDay(now);
  const from = storeDay(now, -(window - 1));
  const previousFrom = storeDay(now, -(2 * window - 1));
  const since = new Date(Date.parse(`${previousFrom}T00:00:00.000Z`) - STORE_UTC_OFFSET_HOURS * 3_600_000).toISOString();
  const day = sql<string>`date(${orders.createdAt}, ${`+${STORE_UTC_OFFSET_HOURS} hours`})`;
  const span = sql<number>`cast(strftime('%H', ${orders.createdAt}, ${`+${STORE_UTC_OFFSET_HOURS} hours`}) as integer) / ${sql.raw(String(ACTIVITY_SPAN_HOURS))}`;
  const rows = await db
    .select({ day, span, orders: count(), orderValue: sql<number>`coalesce(sum(${orders.price} + ${orders.deliveryFee}), 0)` })
    .from(orders)
    .where(and(gte(orders.createdAt, since), ne(orders.status, "cancelled")))
    .groupBy(day, span)
    .orderBy(day)
    .all();
  const days: OrderActivityDay[] = [];
  const times = new Map<number, OrderActivitySpan>();
  const previous = { orders: 0, orderValue: 0 };
  for (const row of rows) {
    if (row.day > to) continue;
    const placed = Number(row.orders);
    const orderValue = Number(row.orderValue);
    if (row.day < from) {
      previous.orders += placed;
      previous.orderValue += orderValue;
      continue;
    }
    const last = days.at(-1);
    if (last?.date === row.day) {
      last.orders += placed;
      last.orderValue += orderValue;
    } else days.push({ date: row.day, orders: placed, orderValue });
    const weekday = new Date(`${row.day}T00:00:00.000Z`).getUTCDay();
    const hour = Number(row.span) * ACTIVITY_SPAN_HOURS;
    const time = times.get(weekday * 24 + hour);
    if (time) time.orders += placed;
    else times.set(weekday * 24 + hour, { weekday, hour, orders: placed });
  }
  const byTime = [...times].sort(([a], [b]) => a - b).map(([, time]) => time);
  return { from, to, days, byTime, previous };
}
