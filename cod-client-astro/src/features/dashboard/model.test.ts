import { describe, expect, it } from "vitest";
import { heatOf, queueBreakdown, ringOf, spendingOf, stageCount, summarizeActivity, tasksOf, weekOf, type StoreMoney } from "./model";

const counts = {
  stages: [
    { stage: "new" as const, count: 2 },
    { stage: "unreachable" as const, count: 1 },
    { stage: "in_transit" as const, count: 3 },
    { stage: "delivered" as const, count: 6 },
    { stage: "returned" as const, count: 1 },
    { stage: "returning" as const, count: 1 },
  ],
  needsAttention: 1,
  archived: 0,
  callbacks: 0,
  callbacksDue: 0,
  noAnswer: { call1: 1, call2: 0, call3OrMore: 0 },
  deliveryRate: 86,
};

describe("the overview", () => {
  it("shows every work queue with its orders and its share, in the order of the day", () => {
    expect(queueBreakdown(counts)).toEqual([
      { key: "to_confirm", count: 3, share: 21 },
      { key: "to_prepare", count: 0, share: 0 },
      { key: "to_ship", count: 0, share: 0 },
      { key: "on_the_way", count: 3, share: 21 },
      { key: "delivered", count: 6, share: 43 },
      { key: "returns", count: 2, share: 14 },
      { key: "cancelled", count: 0, share: 0 },
    ]);
    expect(queueBreakdown({ stages: [], needsAttention: 0, archived: 0, callbacks: 0, callbacksDue: 0, noAnswer: { call1: 0, call2: 0, call3OrMore: 0 }, deliveryRate: null }).every((queue) => queue.count === 0 && queue.share === 0)).toBe(true);
  });

  it("reads one stage's orders, none when the stage is absent", () => {
    expect(stageCount(counts, "delivered")).toBe(6);
    expect(stageCount(counts, "cancelled")).toBe(0);
  });

  it("fills every day of the window and compares it with the window before", () => {
    const summary = summarizeActivity({
      from: "2026-10-14",
      to: "2026-10-16",
      days: [
        { date: "2026-10-14", orders: 2, orderValue: 3000 },
        { date: "2026-10-16", orders: 1, orderValue: 3000 },
      ],
      byTime: [],
      previous: { orders: 4, orderValue: 4000 },
    });
    expect(summary.days.map((day) => [day.date, day.orders])).toEqual([
      ["2026-10-14", 2],
      ["2026-10-15", 0],
      ["2026-10-16", 1],
    ]);
    expect(summary).toMatchObject({ orders: 3, orderValue: 6000, average: 2000, change: { orders: -25, orderValue: 50, average: 100 } });
  });

  it("gives no change against an empty window, and no average without orders", () => {
    const summary = summarizeActivity({ from: "2026-10-16", to: "2026-10-16", days: [], byTime: [], previous: { orders: 0, orderValue: 0 } });
    expect(summary).toMatchObject({ days: [{ date: "2026-10-16", orders: 0, orderValue: 0 }], orders: 0, average: null, change: { orders: null, orderValue: null, average: null } });
  });
});

describe("what waits", () => {
  const nothing = { stock: { low: 0, out: 0 }, checkouts: 0, reviews: 0 };
  const orders = { ...counts, stages: [{ stage: "new" as const, count: 2 }, { stage: "preparing" as const, count: 4 }, { stage: "ready_to_ship" as const, count: 5 }, { stage: "delivered" as const, count: 9 }], needsAttention: 1, callbacks: 8, callbacksDue: 3 };

  it("goes from the most pressing to the least, each with the list that holds it", () => {
    expect(tasksOf(orders, { stock: { low: 7, out: 6 }, checkouts: 10, reviews: 11 })).toEqual([
      { key: "attention", count: 1, href: "/orders?view=attention" },
      { key: "callbacks", count: 3, href: "/orders?view=callbacks" },
      { key: "to_confirm", count: 2, href: "/orders?view=to_confirm" },
      { key: "to_prepare", count: 4, href: "/orders?view=to_prepare" },
      { key: "to_ship", count: 5, href: "/orders?view=to_ship" },
      { key: "stock_out", count: 6, href: "/products/stock?level=out" },
      { key: "stock_low", count: 7, href: "/products/stock?level=low" },
      { key: "checkouts", count: 10, href: "/orders/abandoned" },
      { key: "reviews", count: 11, href: "/reviews?status=pending" },
    ]);
  });

  it("leaves out what holds nothing, and what the member may not open", () => {
    expect(tasksOf({ ...counts, stages: [], needsAttention: 0 }, nothing)).toEqual([]);
    expect(tasksOf(null, { stock: null, checkouts: null, reviews: null })).toEqual([]);
    expect(tasksOf(null, { ...nothing, reviews: 2 }).map((task) => task.key)).toEqual(["reviews"]);
  });
});

describe("the money", () => {
  const money: StoreMoney = { from: "2026-12-09", to: "2026-12-15", collected: 30_000, delivered: 9, returned: 2, days: [], previous: { collected: 0, delivered: 0, returned: 0 }, goodsCost: 9950, unknownCostUnits: 3, deliveryCost: 5000, unpricedParcels: 1, ads: 45_000, costs: 0, missingRates: [] };

  it("says what it went to, its share of the cash, and what nothing prices", () => {
    expect(spendingOf(money)).toEqual([
      { key: "goods", amount: 9950, share: 33, unpriced: 3, href: null },
      { key: "delivery", amount: 5000, share: 17, unpriced: 1, href: null },
      { key: "ads", amount: 45_000, share: 150, unpriced: 0, href: "/marketing/ads" },
      { key: "costs", amount: 0, share: 0, unpriced: 0, href: "/finance/costs" },
    ]);
  });

  it("has no share when no cash came in", () => {
    expect(spendingOf({ ...money, collected: 0 }).map((line) => line.share)).toEqual([null, null, null, null]);
  });
});

describe("the graphs", () => {
  it("share a ring by count, and keep one order among a thousand wide enough to see", () => {
    expect(ringOf([3, 0, 1])).toEqual([0.75, 0, 0.25]);
    expect(ringOf([0, 0])).toEqual([0, 0]);
    const parts = ringOf([1, 999]);
    expect(parts[0]).toBeGreaterThan(0.014);
    expect(parts[0] + parts[1]).toBeCloseTo(1);
  });

  it("lay the week out by span and weekday, and name the busiest", () => {
    const week = weekOf([{ weekday: 0, hour: 8, orders: 2 }, { weekday: 4, hour: 20, orders: 9 }, { weekday: 6, hour: 20, orders: 1 }]);
    expect(week.rows).toHaveLength(6);
    expect(week.rows[2]).toEqual([2, 0, 0, 0, 0, 0, 0]);
    expect(week.rows[5]).toEqual([0, 0, 0, 0, 9, 0, 1]);
    expect([week.most, week.busiest]).toEqual([9, { weekday: 4, hour: 20 }]);
    expect(weekOf([]).busiest).toBeNull();
  });

  it("darken a square by quarters of the busiest, and never leave one with orders blank", () => {
    expect([0, 1, 25, 26, 50, 75, 76, 100].map((orders) => heatOf(orders, 100))).toEqual([0, 1, 1, 2, 2, 3, 4, 4]);
  });
});
