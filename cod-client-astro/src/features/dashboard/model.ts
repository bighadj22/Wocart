import { ORDER_QUEUES, viewCounts, type QueueKey } from "@/features/orders/model";
import type { OrderStage, OrderStageCounts } from "@/features/orders/types";
import type { StoreMoney } from "../../../../cod-shared/finance/store-money";
import type { ToDo } from "../../../../cod-shared/queries/to-do";

export type { StoreMoney, ToDo };

export interface QueueShare {
  key: QueueKey;
  count: number;
  /** Of all orders, rounded to a whole percent. */
  share: number;
}

/** Every work queue with its orders, in the order of the merchant's day. */
export function queueBreakdown(counts: OrderStageCounts): QueueShare[] {
  const views = viewCounts(counts);
  return ORDER_QUEUES.map(({ key }) => ({ key, count: views[key], share: views.all === 0 ? 0 : Math.round((views[key] / views.all) * 100) }));
}

// ─── To do ───────────────────────────────────────────────────────────────────

export type TaskKey = "attention" | "callbacks" | "to_confirm" | "to_prepare" | "to_ship" | "stock_out" | "stock_low" | "checkouts" | "reviews";

export interface Task {
  key: TaskKey;
  count: number;
  /** The list that holds them. */
  href: string;
}

/**
 * What waits for the member, most pressing first; what holds nothing is left
 * out. `counts` is null for who may not open the orders, and a part of
 * `toDo` for who may not open its page.
 */
export function tasksOf(counts: OrderStageCounts | null, toDo: ToDo): Task[] {
  const views = counts && viewCounts(counts);
  const tasks: Array<[TaskKey, number | undefined, string]> = [
    ["attention", views?.attention, "/orders?view=attention"],
    ["callbacks", counts?.callbacksDue, "/orders?view=callbacks"],
    ["to_confirm", views?.to_confirm, "/orders?view=to_confirm"],
    ["to_prepare", views?.to_prepare, "/orders?view=to_prepare"],
    ["to_ship", views?.to_ship, "/orders?view=to_ship"],
    ["stock_out", toDo.stock?.out, "/products/stock?level=out"],
    ["stock_low", toDo.stock?.low, "/products/stock?level=low"],
    ["checkouts", toDo.checkouts ?? undefined, "/orders/abandoned"],
    ["reviews", toDo.reviews ?? undefined, "/reviews?status=pending"],
  ];
  return tasks.flatMap(([key, count, href]) => (count ? [{ key, count, href }] : []));
}

// ─── Money ───────────────────────────────────────────────────────────────────

export type SpendingKey = "goods" | "delivery" | "ads" | "costs";

export interface Spending {
  key: SpendingKey;
  amount: number;
  /** Of the cash collected, a whole percent; null when none came in. */
  share: number | null;
  /** Units, or parcels, that nothing prices: the amount is without them. */
  unpriced: number;
  /** Where the member sees what it is made of; null when no page shows it. */
  href: string | null;
}

/** What the money went to, in the order an order meets it. */
export function spendingOf(money: StoreMoney): Spending[] {
  const line = (key: SpendingKey, amount: number, href: string | null, unpriced = 0): Spending => ({ key, amount, share: money.collected > 0 ? Math.round((amount / money.collected) * 100) : null, unpriced, href });
  return [
    line("goods", money.goodsCost, null, money.unknownCostUnits),
    line("delivery", money.deliveryCost, null, money.unpricedParcels),
    line("ads", money.ads, "/marketing/ads"),
    line("costs", money.costs, "/finance/costs"),
  ];
}

// ─── Days, and the graphs made of them ───────────────────────────────────────

const DAY_MS = 86_400_000;
const dayOf = (time: number) => new Date(time).toISOString().slice(0, 10);

/** Every day of a window, oldest first, a day the server left out filled in by `none`. */
export function everyDay<T extends { date: string }>({ from, to, days }: { from: string; to: string; days: T[] }, none: (date: string) => T): T[] {
  const byDate = new Map(days.map((day) => [day.date, day]));
  const all: T[] = [];
  for (let time = Date.parse(from); time <= Date.parse(to); time += DAY_MS) all.push(byDate.get(dayOf(time)) ?? none(dayOf(time)));
  return all;
}

/** Days put together `size` by `size`, counted back from the last, so only the first group can be short. */
export function inGroupsOf<T>(days: T[], size: number): T[][] {
  const groups: T[][] = [];
  for (let end = days.length; end > 0; end -= size) groups.unshift(days.slice(Math.max(0, end - size), end));
  return groups;
}

/** One measure over the days, added up into at most `most` points: what a small graph can show. */
export function pointsOf<T>(days: T[], measure: (day: T) => number, most: number): number[] {
  return inGroupsOf(days, Math.max(1, Math.ceil(days.length / most))).map((group) => group.reduce((sum, day) => sum + measure(day), 0));
}

/** The gridlines a graph is read against, from 0 up to its top: at most five, on round numbers, whole ones for things that are counted. */
export function gridOf(most: number, whole: boolean): number[] {
  const rough = Math.max(most, whole ? 1 : 0.01) / 4;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const steps = [1, 2, 2.5, 5, 10].map((step) => step * magnitude);
  const step = steps.find((one) => one >= rough && (!whole || Number.isInteger(one))) ?? 1;
  return Array.from({ length: Math.max(1, Math.ceil(most / step)) + 1 }, (_, index) => index * step);
}

/** How much of a ring each count takes, out of 1: what holds little stays wide enough to see and to press. */
export function ringOf(counts: number[]): number[] {
  const LEAST = 0.015;
  const total = counts.reduce((sum, count) => sum + count, 0);
  const wide = counts.map((count) => (count === 0 ? 0 : Math.max(LEAST, count / total)));
  const sum = wide.reduce((all, part) => all + part, 0);
  return wide.map((part) => (sum === 0 ? 0 : part / sum));
}

/** The four-hour spans of a day, by the hour each starts at. */
export const SPANS = [0, 4, 8, 12, 16, 20] as const;
export const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6] as const;

/** The orders by span, then by weekday, and the span that had the most; null when there were none. */
export function weekOf(byTime: OrderActivity["byTime"]): { rows: number[][]; most: number; busiest: { weekday: number; hour: number } | null } {
  const rows = SPANS.map((hour) => WEEKDAYS.map((weekday) => byTime.find((one) => one.hour === hour && one.weekday === weekday)?.orders ?? 0));
  const most = Math.max(...rows.flat());
  const busiest = byTime.find((one) => one.orders === most);
  return { rows, most, busiest: most > 0 && busiest ? { weekday: busiest.weekday, hour: busiest.hour } : null };
}

/** How dark a square is, 0 to 4: none, then each quarter of the busiest one. */
export const heatOf = (orders: number, most: number) => (orders === 0 ? 0 : Math.ceil((orders / most) * 4));

// ─── Orders over time ────────────────────────────────────────────────────────

/** The orders at one stage; a stage absent from the counts has none. */
export function stageCount(counts: OrderStageCounts, stage: OrderStage): number {
  return counts.stages.find((entry) => entry.stage === stage)?.count ?? 0;
}

export const ACTIVITY_WINDOWS = [7, 30, 90] as const;
export type ActivityWindow = (typeof ACTIVITY_WINDOWS)[number];

export interface ActivityDay {
  date: string;
  orders: number;
  orderValue: number;
}

/** Orders placed per store day, as the server sends them: only days with orders. */
export interface OrderActivity {
  from: string;
  to: string;
  days: ActivityDay[];
  /** By weekday (0 is Sunday) and four-hour span, store time; a missing one had none. */
  byTime: { weekday: number; hour: number; orders: number }[];
  previous: { orders: number; orderValue: number };
}

export interface ActivitySummary {
  /** Every day of the window, oldest first; a day without orders is zero. */
  days: ActivityDay[];
  orders: number;
  orderValue: number;
  /** Sales per order; null with no orders. */
  average: number | null;
  /** Percent change against the window before; null when that window was empty. */
  change: { orders: number | null; orderValue: number | null; average: number | null };
}

/** Percent change against the time before; null when there was nothing then. */
export function percentChange(current: number, previous: number): number | null {
  return previous === 0 ? null : Math.round(((current - previous) / previous) * 100);
}

/** The window day by day, its totals, and how it compares with the window before. */
export function summarizeActivity(activity: OrderActivity): ActivitySummary {
  const days = everyDay(activity, (date) => ({ date, orders: 0, orderValue: 0 }));
  const orders = days.reduce((sum, day) => sum + day.orders, 0);
  const orderValue = days.reduce((sum, day) => sum + day.orderValue, 0);
  const average = orders === 0 ? null : Math.round(orderValue / orders);
  const previousAverage = activity.previous.orders === 0 ? 0 : activity.previous.orderValue / activity.previous.orders;
  return {
    days,
    orders,
    orderValue,
    average,
    change: {
      orders: percentChange(orders, activity.previous.orders),
      orderValue: percentChange(orderValue, activity.previous.orderValue),
      average: average === null ? null : percentChange(average, previousAverage),
    },
  };
}
