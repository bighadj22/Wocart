// @vitest-environment happy-dom
/** Home as a member sees it: what waits, the orders and the money of a period, each part on its own. */
import { act, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { button, clear, press, show, words } from "@/test-utils/screen";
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
const activity = (_days: number, previous = { orders: 0, orderValue: 0 }) => ({ from: "2026-12-09", to: "2026-12-15", days: [{ date: "2026-12-14", orders: 1, orderValue: 3000 }, { date: "2026-12-15", orders: 4, orderValue: 12_000 }], byTime: [{ weekday: 1, hour: 8, orders: 1 }, { weekday: 2, hour: 20, orders: 4 }], previous });
const MONEY = { from: "2026-12-09", to: "2026-12-15", collected: 40_000, delivered: 12, returned: 3, days: [{ date: "2026-12-12", collected: 30_000, delivered: 9, returned: 1 }, { date: "2026-12-14", collected: 10_000, delivered: 3, returned: 2 }], previous: { collected: 20_000, delivered: 8, returned: 6 }, goodsCost: 10_000, unknownCostUnits: 0, deliveryCost: 6000, unpricedParcels: 0, ads: 4000, costs: 0, missingRates: [] as string[] };
const EVERYTHING = ["dashboard:view", "orders:read", "orders:create", "finance:read"];

const open = async (scopes = EVERYTHING) => {
  member.scopes = scopes;
  await show(<DashboardPageApp />, "/dashboard");
  await act(async () => {});
};
const links = () => [...document.querySelectorAll<HTMLAnchorElement>("a")].map((link) => [link.textContent?.trim(), link.getAttribute("href")]);
const tile = (label: string) => [...document.querySelectorAll("article")].find((one) => one.querySelector("h2")?.textContent === label)!;
const tab = (name: string) => [...document.querySelectorAll<HTMLElement>('[role="tab"]')].find((one) => one.textContent === name)!;
const key = (on: Element, name: string) => act(async () => void on.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true })));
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

describe("delivery success", () => {
  it("is the share delivered of every parcel that ended, and leads to its results for who may read them", async () => {
    await open([...EVERYTHING, "delivery:read"]);
    expect(card("Delivery success")!.textContent).toContain("75%6 delivered · 2 returned");
    expect(links()).toContainEqual(["See it by carrier and wilaya", "/delivery/results"]);
    clear();
    await open();
    expect(card("Delivery success")!.textContent).toContain("75%");
    expect(links().map(([, href]) => href)).not.toContain("/delivery/results");
  });

  it("is no number at all, never 0%, before a parcel ends", async () => {
    orders.getOrderStageCounts.mockResolvedValue(counts({ new: 2 }));
    await open();
    expect(card("Delivery success")!.textContent).toContain("—No parcel has been delivered or returned yet");
    expect(card("Delivery success")!.textContent).not.toContain("%");
  });
});

describe("the figures", () => {
  it("are the orders, the parcels and the cash of the period, each against the days before", async () => {
    home.getOrderActivity.mockResolvedValue(activity(30, { orders: 4, orderValue: 30_000 }));
    await open();
    expect(tile("Order value").textContent).toBe("Order value15,000 DA50%was 30,000 DA");
    expect(tile("Orders").textContent).toBe("Orders525%was 4");
    expect(tile("Parcels delivered").textContent).toBe("Parcels delivered1250%3 came back80%");
    expect(tile("Cash from delivered parcels").textContent).toBe("Cash from delivered parcels40,000 DA100%was 20,000 DA");
    const tone = (label: string) => tile(label).querySelector("[aria-label]")!;
    expect([tone("Order value").getAttribute("aria-label"), tone("Order value").className.includes("critical")]).toEqual(["Down 50%", true]);
    expect([tone("Orders").getAttribute("aria-label"), tone("Orders").className.includes("success")]).toEqual(["Up 25%", true]);
  });

  it("show fewer parcels coming back as good, and more as bad", async () => {
    await open();
    const back = () => tile("Parcels delivered").querySelector("[aria-label]")!;
    expect([back().getAttribute("aria-label"), back().className.includes("success")]).toEqual(["Down 50%", true]);
    clear();
    home.getStoreMoney.mockResolvedValue({ ...MONEY, returned: 9 });
    await open();
    expect([back().getAttribute("aria-label"), back().className.includes("critical")]).toEqual(["Up 50%", true]);
  });

  it("say nothing of the days before when they held nothing, and so when nothing changed", async () => {
    home.getStoreMoney.mockResolvedValue({ ...MONEY, collected: 20_000, returned: 6 });
    await open();
    expect(tile("Order value").textContent).toBe("Order value15,000 DA");
    expect(tile("Cash from delivered parcels").textContent).toContain("No changewas 20,000 DA");
    expect(tile("Parcels delivered").textContent).toContain("No change6 came back");
    clear();
    home.getStoreMoney.mockResolvedValue({ ...MONEY, delivered: 0, returned: 0, previous: { collected: 0, delivered: 0, returned: 0 } });
    await open();
    expect(tile("Parcels delivered").textContent).toBe("Parcels delivered00 came back");
  });

  it("are the orders' alone, with the average, for who may not read the money", async () => {
    home.getOrderActivity.mockResolvedValue(activity(30, { orders: 4, orderValue: 8000 }));
    await open(["dashboard:view", "orders:read"]);
    expect([...document.querySelectorAll("article h2")].map((one) => one.textContent)).toEqual(["Order value", "Orders", "Average order"]);
    expect(tile("Average order").textContent).toBe("Average order3,000 DA50%was 2,000 DA");
    expect(home.getStoreMoney).not.toHaveBeenCalled();
    expect(card("Where the cash went")).toBeUndefined();
    expect(tab("Cash")).toBeUndefined();
    expect(document.querySelectorAll('[role="status"]')).toHaveLength(0);
  });
});

describe("day by day", () => {
  const chart = () => card("Day by day")!.querySelector('[role="img"]')!;
  const read = () => document.querySelector("[data-active]")!.getAttribute("data-bar");
  const rows = (title = "Day by day") => [...card(title)!.querySelectorAll("tbody tr")].map((row) => row.textContent);

  it("opens on the last day that sold, and the arrows read the others, no further than the ends", async () => {
    await open();
    expect(read()).toBe("2026-12-15");
    expect(chart().textContent).toContain("Tuesday, December 15Order value12,000 DAOrders4");
    expect(chart().textContent).toContain("Average 2,143 DA");
    await key(chart(), "ArrowRight");
    expect(read()).toBe("2026-12-15");
    await key(chart(), "ArrowLeft");
    expect([read(), chart().textContent!.includes("Monday, December 14Order value3,000 DAOrders1")]).toEqual(["2026-12-14", true]);
    await key(chart(), "Home");
    expect(read()).toBe("2026-12-09");
    await key(chart(), "ArrowLeft");
    expect(read()).toBe("2026-12-09");
  });

  it("counts the orders, or the cash on the day it came in, as chosen", async () => {
    await open();
    await press(tab("Orders"));
    expect(chart().getAttribute("aria-label")).toBe("Orders, Last 7 days");
    expect(chart().textContent).toContain("Average 0.7");
    await press(tab("Cash"));
    expect(read()).toBe("2026-12-14");
    expect(chart().textContent).toContain("Average 5,714 DA");
    expect(rows()).toContain("Saturday, December 12Cash: 30,000 DA, Delivered: 9, Returned: 1");
    expect(rows()).toHaveLength(7);
  });

  it("goes week by week over a long period, today's week last and whole", async () => {
    home.getOrderActivity.mockResolvedValue({ ...activity(7), from: "2026-09-17" });
    await open();
    const weeks = rows("Week by week");
    expect(weeks).toHaveLength(13);
    expect([weeks[0], weeks.at(-1)]).toEqual(["Sep 17 – Sep 22Order value: 0 DA, Orders: 0", "Dec 9 – Dec 15Order value: 15,000 DA, Orders: 5"]);
  });

  it("says so when nothing was ordered, or no cash came in", async () => {
    home.getOrderActivity.mockResolvedValue({ ...activity(7), days: [], byTime: [] });
    home.getStoreMoney.mockResolvedValue({ ...MONEY, collected: 0, days: [] });
    await open();
    expect(card("Day by day")!.textContent).toContain("No orders in these days");
    expect(card("When orders come in")!.textContent).toContain("No orders in these days");
    await press(tab("Cash"));
    expect(card("Day by day")!.textContent).toContain("No cash came in these days");
  });
});

describe("when orders come in", () => {
  const grid = () => card("When orders come in")!.querySelector("table")!;
  const chosen = () => document.querySelector("[data-chosen]") as HTMLTableCellElement;

  it("names the busiest time, and the arrows read any other", async () => {
    await open();
    expect(card("When orders come in")!.textContent!.replace(/\u202f/g, " ")).toContain("Busiest timeTuesday, 8 PM – 12 AM · 4 orders");
    expect([chosen().cellIndex, (chosen().parentElement as HTMLTableRowElement).sectionRowIndex, chosen().textContent]).toEqual([3, 5, "4 orders"]);
    for (const name of ["ArrowLeft", "ArrowUp", "ArrowUp", "ArrowUp"]) await key(grid(), name);
    expect(card("When orders come in")!.textContent!.replace(/\u202f/g, " ")).toContain("Monday, 8 AM – 12 PM1 order");
    for (let i = 0; i < 9; i++) await key(grid(), "ArrowDown");
    for (let i = 0; i < 9; i++) await key(grid(), "ArrowRight");
    expect([chosen().cellIndex, (chosen().parentElement as HTMLTableRowElement).sectionRowIndex]).toEqual([7, 5]);
  });
});

describe("where the cash went", () => {
  it("is each spending, measured against the cash", async () => {
    await open();
    const text = card("Where the cash went")!.textContent!;
    expect(text).toContain("Out of 40,000 DA from delivered parcels");
    expect(text).toContain("Products sold10,000 DA25% of the cash");
    expect(text).toContain("Delivery and returns6,000 DA15% of the cash");
    expect(text).toContain("Ads4,000 DA10% of the cash");
    expect(text).toMatch(/Other costs0 DA$/);
    const link = (name: string) => links().find(([label]) => label?.startsWith(name))?.[1];
    expect([link("Ads4"), link("Other costs"), link("Products sold")]).toEqual(["/marketing/ads", "/finance/costs", undefined]);
    const widths = () => [...card("Where the cash went")!.querySelectorAll<HTMLElement>(".cf-hatch")].map((bar) => bar.style.width);
    expect(widths()).toEqual(["25%", "15%", "10%"]);
    clear();
    home.getStoreMoney.mockResolvedValue({ ...MONEY, collected: 5000 });
    await open();
    expect(widths()).toEqual(["100%", "60%", "40%"]);
  });

  it("says what has no price, and which rate to set", async () => {
    home.getStoreMoney.mockResolvedValue({ ...MONEY, unknownCostUnits: 3, unpricedParcels: 1, missingRates: ["EUR", "USD"] });
    await open();
    const text = card("Where the cash went")!.textContent!;
    expect(text).toContain("3 units have no cost price");
    expect(text).toContain("1 parcel has no delivery price");
    expect(text).toContain("Spending in EUR, USD is left out on days without an exchange rate.");
    expect(links()).toContainEqual(["Set the rate", "/finance/costs"]);
  });
});

describe("the period", () => {
  it("is asked for the orders and the money together, and leaves what waits alone", async () => {
    await open();
    expect([home.getOrderActivity.mock.calls, home.getStoreMoney.mock.calls]).toEqual([[[30]], [[30]]]);
    expect(tab("30 days").getAttribute("aria-selected")).toBe("true");
    await press(tab("7 days"));
    await until(() => home.getStoreMoney.mock.calls.length === 2);
    expect([home.getOrderActivity.mock.calls.at(-1), home.getStoreMoney.mock.calls.at(-1)]).toEqual([[7], [7]]);
    expect(home.getToDo).toHaveBeenCalledTimes(1);
  });

  it("keeps the numbers in place, dimmed, until the new ones come", async () => {
    await open();
    let answer!: (value: unknown) => void;
    home.getStoreMoney.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await press(tab("90 days"));
    const cash = () => tile("Cash from delivered parcels");
    expect([cash().getAttribute("aria-busy"), card("Where the cash went")!.closest("[aria-busy]")!.getAttribute("aria-busy")]).toEqual(["true", "true"]);
    expect(cash().textContent).toContain("40,000 DA");
    await act(async () => answer({ ...MONEY, collected: 90_000 }));
    expect(cash().getAttribute("aria-busy")).toBe("false");
    expect(cash().textContent).toContain("90,000 DA");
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

it("counts every order in where they are, archived ones too, each step leading to its list", async () => {
  await open();
  const text = card("Where your orders are")!.textContent!;
  expect(text).toContain("10Orders");
  const steps = [...card("Where your orders are")!.querySelectorAll("a")];
  expect(steps.map((step) => step.getAttribute("href"))).toEqual(["to_confirm", "to_prepare", "to_ship", "on_the_way", "delivered", "returns", "cancelled"].map((view) => `/orders?view=${view}`));
  expect(card("Where your orders are")!.querySelectorAll(".cf-graph-line")).toHaveLength(3);
  await act(async () => steps[4].focus());
  expect(card("Where your orders are")!.querySelector("p")!.textContent).toBe("60%Delivered");
});

it("loses only the part that could not be read, and reads it again when asked", async () => {
  home.getStoreMoney.mockRejectedValueOnce(new Error("offline"));
  await open();
  expect(card("Where the cash went")).toBeUndefined();
  expect(tile("Cash from delivered parcels").textContent).toBe("Cash from delivered parcels—");
  expect(tile("Orders").textContent).toContain("5");
  expect(tab("Cash")).toBeUndefined();
  expect(card("To do today")).toBeDefined();
  expect(card("Where your orders are")).toBeDefined();
  expect(document.querySelectorAll('[role="alert"]')).toHaveLength(1);
  await press(button("Retry"));
  await until(() => card("Where the cash went"));
  expect(document.querySelectorAll('[role="alert"]')).toHaveLength(0);
  expect(home.getToDo).toHaveBeenCalledTimes(1);
});
