// @vitest-environment happy-dom
/** Home as a member sees it: what waits, the orders and the money of a period, each part on its own. */
import { act, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { button, clear, pick, press, show, words } from "@/test-utils/screen";
import { until } from "@/test-utils/until";

const member = vi.hoisted(() => ({ scopes: [] as string[] }));
const orders = vi.hoisted(() => ({ getOrderStageCounts: vi.fn(), listOrders: vi.fn() }));
const home = vi.hoisted(() => ({ getOrderActivity: vi.fn(), getStoreMoney: vi.fn(), getToDo: vi.fn() }));
vi.mock("@/lib/api", () => ({ apiFetch: vi.fn(), ApiError: class ApiError extends Error {} }));
vi.mock("@/features/orders/api", () => orders);
vi.mock("@/features/dashboard/api", () => home);
vi.mock("@/features/auth/components/RequireAuth", () => ({
  RequireAuth: ({ children }: { children: ReactNode }) => children,
  useIdentity: () => ({ role: "staff", scopes: member.scopes, user: { id: "u" } }),
  canScope: (_: unknown, scope: string) => member.scopes.includes(scope),
}));

import DashboardPageApp from "./DashboardPageApp";

const counts = (stages: Record<string, number>, more = {}) => ({ stages: Object.entries(stages).map(([stage, count]) => ({ stage, count })), needsAttention: 0, archived: 0, callbacks: 0, callbacksDue: 0, noAnswer: { call1: 0, call2: 0, call3OrMore: 0 }, deliveryRate: null, ...more });
const activity = (days: number, previous = { orders: 0, orderValue: 0 }) => ({ from: `2026-12-${String(16 - Math.min(days, 7)).padStart(2, "0")}`, to: "2026-12-15", days: [{ date: "2026-12-15", orders: 4, orderValue: 12_000 }], previous });
const MONEY = { from: "2026-12-09", to: "2026-12-15", collected: 40_000, delivered: 12, returned: 3, previous: { collected: 20_000, delivered: 8, returned: 6 }, goodsCost: 10_000, unknownCostUnits: 0, deliveryCost: 6000, unpricedParcels: 0, ads: 4000, costs: 0, missingRates: [] as string[] };
const EVERYTHING = ["dashboard:view", "orders:read", "orders:create", "finance:read"];

const open = async (scopes = EVERYTHING) => {
  member.scopes = scopes;
  await show(<DashboardPageApp />, "/dashboard");
  await act(async () => {});
};
const links = () => [...document.querySelectorAll<HTMLAnchorElement>("a")].map((link) => [link.textContent?.trim(), link.getAttribute("href")]);
const card = (title: string) => [...document.querySelectorAll("section")].find((one) => one.querySelector("h2")?.textContent?.trim() === title);

beforeEach(() => {
  orders.getOrderStageCounts.mockReset().mockImplementation(async (options?: { working?: boolean }) => (options?.working ? counts({ new: 2 }, { needsAttention: 1, callbacksDue: 1 }) : counts({ new: 2, delivered: 6, returned: 2 }, { needsAttention: 5, deliveryRate: 75 })));
  orders.listOrders.mockReset().mockResolvedValue({ orders: [], nextCursor: null });
  home.getOrderActivity.mockReset().mockImplementation(async (days: number) => activity(days));
  home.getStoreMoney.mockReset().mockResolvedValue(MONEY);
  home.getToDo.mockReset().mockResolvedValue({ stock: { low: 2, out: 1 }, checkouts: 0, reviews: 1 });
});
afterEach(clear);

describe("to do today", () => {
  it("leads from each thing that waits to its list, counted as that list counts it", async () => {
    await open();
    const waiting = [...card("To do today")!.querySelectorAll("a")].map((link) => [link.textContent, link.getAttribute("href")]);
    expect(waiting).toEqual([
      ["1 order needs you", "/orders?view=attention"],
      ["1 customer to call back now", "/orders?view=callbacks"],
      ["2 orders are waiting for a call", "/orders?view=to_confirm"],
      ["1 item is out of stock", "/products/stock?level=out"],
      ["2 items are running low", "/products/stock?level=low"],
      ["1 review to approve", "/reviews?status=pending"],
    ]);
  });

  it("says so when nothing waits", async () => {
    orders.getOrderStageCounts.mockResolvedValue(counts({}));
    home.getToDo.mockResolvedValue({ stock: null, checkouts: 0, reviews: null });
    await open();
    expect(card("To do today")!.textContent).toContain("Nothing is waiting for you right now");
  });

  it("shows a member without the orders neither their tasks nor the recent ones", async () => {
    await open(["dashboard:view"]);
    expect(card("To do today")!.textContent).not.toContain("waiting for a call");
    expect(card("To do today")!.textContent).toContain("running low");
    expect(card("Recent orders")).toBeUndefined();
    expect(orders.listOrders).not.toHaveBeenCalled();
    expect(orders.getOrderStageCounts.mock.calls).toEqual([[]]);
  });

  it("shows an agent their own orders", async () => {
    await open(["dashboard:view", "orders:read_assigned"]);
    expect(card("To do today")!.textContent).toContain("2 orders are waiting for a call");
    expect(card("Recent orders")).toBeDefined();
    expect(links().some(([, href]) => href === "/orders/new")).toBe(false);
  });
});

describe("where the orders are", () => {
  it("opens the delivery results for who may read them", async () => {
    await open([...EVERYTHING, "delivery:read"]);
    expect(links()).toContainEqual(["Delivery success", "/delivery/results"]);
    clear();
    await open();
    expect(words()).toContain("Delivery success75%");
    expect(links().map(([, href]) => href)).not.toContain("/delivery/results");
  });
});

describe("the money", () => {
  it("is the cash that came in, what came back, and where it went", async () => {
    await open();
    const text = card("Money")!.textContent!;
    expect(text).toContain("Cash from delivered parcels40,000 DA100%12 parcels delivered");
    expect(text).toContain("Parcels returned350%");
    expect(text).toContain("Products sold10,000 DA25% of the cash");
    expect(text).toContain("Delivery and returns6,000 DA15% of the cash");
    expect(text).toContain("Ads4,000 DA10% of the cash");
    expect(text).toMatch(/Other costs0 DA$/);
    const link = (name: string) => links().find(([label]) => label?.startsWith(name))?.[1];
    expect([link("Ads4"), link("Other costs"), link("Products sold")]).toEqual(["/marketing/ads", "/finance/costs", undefined]);
  });

  it("shows more cash, and fewer returns, as good", async () => {
    await open();
    const tone = (label: string) => document.querySelector(`[aria-label="${label}"]`)!.className;
    expect(tone("Up 100%")).toContain("success");
    expect(tone("Down 50%")).toContain("success");
    clear();
    home.getStoreMoney.mockResolvedValue({ ...MONEY, collected: 5000, returned: 9 });
    await open();
    expect(tone("Down 75%")).toContain("critical");
    expect(tone("Up 50%")).toContain("critical");
  });

  it("says what has no price, and which rate to set", async () => {
    home.getStoreMoney.mockResolvedValue({ ...MONEY, unknownCostUnits: 3, unpricedParcels: 1, missingRates: ["EUR", "USD"] });
    await open();
    const text = card("Money")!.textContent!;
    expect(text).toContain("3 units have no cost price");
    expect(text).toContain("1 parcel has no delivery price");
    expect(text).toContain("Spending in EUR, USD is left out on days without an exchange rate.");
    expect(links()).toContainEqual(["Set the rate", "/finance/costs"]);
  });

  it("is neither shown nor asked for without the right to read it", async () => {
    await open(["dashboard:view", "orders:read"]);
    expect(card("Money")).toBeUndefined();
    expect(home.getStoreMoney).not.toHaveBeenCalled();
    expect(document.querySelectorAll('[role="status"]')).toHaveLength(0);
  });

  it("says so when nothing changed", async () => {
    home.getStoreMoney.mockResolvedValue({ ...MONEY, collected: 20_000, returned: 6 });
    await open();
    expect(card("Money")!.textContent).toContain("20,000 DANo change12 parcels delivered");
    expect(card("Money")!.textContent).toContain("6No change");
  });
});

describe("the period", () => {
  it("is asked for the orders and the money together, and leaves what waits alone", async () => {
    await open();
    expect([home.getOrderActivity.mock.calls, home.getStoreMoney.mock.calls]).toEqual([[[30]], [[30]]]);
    await pick("Period", "Last 7 days");
    await until(() => home.getStoreMoney.mock.calls.length === 2);
    expect([home.getOrderActivity.mock.calls.at(-1), home.getStoreMoney.mock.calls.at(-1)]).toEqual([[7], [7]]);
    expect(home.getToDo).toHaveBeenCalledTimes(1);
  });

  it("keeps the numbers in place, dimmed, until the new ones come", async () => {
    await open();
    let answer!: (value: unknown) => void;
    home.getStoreMoney.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await pick("Period", "Last 90 days");
    expect(card("Money")!.closest("[aria-busy]")!.getAttribute("aria-busy")).toBe("true");
    expect(words()).toContain("40,000 DA");
    await act(async () => answer({ ...MONEY, collected: 90_000 }));
    expect(card("Money")!.closest("[aria-busy]")!.getAttribute("aria-busy")).toBe("false");
    expect(words()).toContain("90,000 DA");
  });

  it("speaks of the days before only when something happened in them", async () => {
    await open();
    expect(words()).toContain("compared with the previous 30 days");
    clear();
    home.getStoreMoney.mockResolvedValue({ ...MONEY, previous: { collected: 0, delivered: 0, returned: 0 } });
    await open();
    expect(words()).not.toContain("compared with");
    clear();
    home.getOrderActivity.mockResolvedValue(activity(30, { orders: 2, orderValue: 100 }));
    await open();
    expect(words()).toContain("compared with the previous 30 days");
  });
});

it("counts every order in where they are, archived ones too, and how deliveries end", async () => {
  await open();
  const text = card("Where your orders are")!.textContent!;
  expect(text).toContain("10 orders");
  expect(text).toContain("Delivery success75%6 delivered · 2 returned");
});

it("loses only the part that could not be read, and reads it again when asked", async () => {
  home.getStoreMoney.mockRejectedValueOnce(new Error("offline"));
  await open();
  expect(card("Money")).toBeUndefined();
  expect(card("To do today")).toBeDefined();
  expect(card("Where your orders are")).toBeDefined();
  expect(document.querySelectorAll('[role="alert"]')).toHaveLength(1);
  await press(button("Retry"));
  await until(() => card("Money"));
  expect(document.querySelectorAll('[role="alert"]')).toHaveLength(0);
  expect(home.getToDo).toHaveBeenCalledTimes(1);
});
