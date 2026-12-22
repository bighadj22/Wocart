// @vitest-environment happy-dom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { button, clear, pick, press, show, words } from "@/test-utils/screen";
import { typeIn, typeInAll, until } from "@/test-utils/until";

const api = vi.hoisted(() => ({ listStock: vi.fn(), exportStock: vi.fn(), saveStockCounts: vi.fn(), adjustProductStock: vi.fn(), adjustVariantStock: vi.fn(), getStockHistory: vi.fn() }));
const me = vi.hoisted(() => ({ scopes: [] as string[] }));
const notify = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("@/features/products/api", () => api);
vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));
vi.mock("@/lib/notify", () => ({ notify }));
vi.mock("@/components/layout/page", () => ({ DashboardPage: () => null }));
vi.mock("@/features/auth/components/RequireAuth", () => ({ RequireAuth: () => null, useIdentity: () => ({ role: "staff", scopes: me.scopes }), canScope: (_: unknown, scope: string) => me.scopes.includes(scope) }));
vi.mock("@/lib/export", async (original) => ({ ...(await original<typeof import("@/lib/export")>()), saveFile: vi.fn() }));

import { saveFile } from "@/lib/export";
import type { StockListItem } from "@/features/products/types";
import { StockScreen } from "./StockOverviewPageApp";

const row = (productId: string, inventory: number, more: Partial<StockListItem> = {}): StockListItem => ({
  productId, variantId: null, productName: `Sac ${productId}`, variantLabel: null, sku: `SKU-${productId}`, price: 100, inventory, lowStockThreshold: 5, isOutOfStock: inventory <= 0, updatedAt: "2026-12-01T10:00:00.000Z", image: null, ...more,
});
const summary = { totalSkus: 1240, outOfStockCount: 1, lowStockCount: 2, totalInventoryValue: 30000 };
const table = () => document.querySelector("table")!;
const quantity = (name: string) => until(() => table()?.querySelector<HTMLInputElement>(`input[aria-label="Stock of ${name}"]`));
const type = async (name: string, value: string) => typeIn(await quantity(name), value);
const key = async (name: string, pressed: KeyboardEventInit) => {
  const input = await quantity(name);
  await act(async () => void input.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...pressed })));
};
const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))));

beforeEach(() => {
  me.scopes = ["products:read", "products:manage"];
  api.listStock.mockResolvedValue({ data: [row("a", 0), row("b", 3), row("c", 40, { variantId: "v", variantLabel: "Rouge / M" })], total: 60, summary });
  api.saveStockCounts.mockResolvedValue({ written: 1, moved: [] });
});
afterEach(() => {
  clear();
  vi.resetAllMocks();
});

describe("the stock page", () => {
  it("shows each product with its picture, and what the whole stock comes to", async () => {
    api.listStock.mockResolvedValue({ data: [row("b", 3, { image: { key: "k", url: "https://m.test/b.webp", width: 1, height: 1 } })], total: 1, summary });
    await show(<StockScreen />, "/products/stock");
    await quantity("Sac b");
    expect(table().querySelector("img")!.getAttribute("src")).toContain("b.webp");
    for (const text of ["1,240", "30,000", "1 item", "Low stock"]) expect(words()).toContain(text);
    expect(table().querySelector('a[href="/products/b"]')).not.toBeNull();
  });

  it("opens on what its address asks, asks the server for it, and keeps the address with it", async () => {
    await show(<StockScreen />, "/products/stock?level=low&search=robe&order=name_desc");
    await until(() => api.listStock.mock.calls.length === 1);
    expect(api.listStock.mock.lastCall).toEqual([{ level: "low", search: "robe", sort: "name", direction: "desc", limit: 25, offset: 0 }]);
    await press(until(() => [...document.querySelectorAll('[role="tab"]')].find((tab) => tab.textContent?.startsWith("Out of stock"))));
    await until(() => api.listStock.mock.calls.length === 2);
    expect(api.listStock.mock.lastCall![0]).toMatchObject({ level: "out", search: "robe" });
    expect(window.location.search).toBe("?level=out&search=robe&order=name_desc");
    await press(until(() => [...document.querySelectorAll('[role="tab"]')].find((tab) => tab.textContent === "All")));
    await until(() => api.listStock.mock.calls.length === 3);
    expect(api.listStock.mock.lastCall![0].level).toBeUndefined();
  });

  it("is ordered by its columns, or by a choice on a phone, and paged by the server", async () => {
    await show(<StockScreen />, "/products/stock");
    await quantity("Sac a");
    await press(button("Updated", table()));
    await until(() => api.listStock.mock.lastCall![0].sort === "updated");
    expect(api.listStock.mock.lastCall![0].direction).toBe("desc");
    await pick("Sort by", "Most left");
    await until(() => api.listStock.mock.lastCall![0].sort === "inventory");
    expect(api.listStock.mock.lastCall![0].direction).toBe("desc");
    await press(button("Next page"));
    await until(() => api.listStock.mock.lastCall![0].offset === 25);
  });

  it("says why it is empty: nothing found, or nothing low", async () => {
    api.listStock.mockResolvedValue({ data: [], total: 0, summary });
    await show(<StockScreen />, "/products/stock?level=low");
    await until(() => words().includes("No low stock alerts"));
    clear();
    await show(<StockScreen />, "/products/stock?level=low&search=x");
    await until(() => words().includes("No results found"));
    expect(words()).not.toContain("No low stock alerts");
  });

  it("says when it cannot be read, and reads again", async () => {
    api.listStock.mockRejectedValueOnce(new Error("offline"));
    await show(<StockScreen />, "/products/stock");
    await press(button("Retry"));
    await quantity("Sac a");
    expect(document.querySelector('[role="alert"]')).toBeNull();
  });

  it("puts every row its filters leave in a file", async () => {
    api.exportStock.mockResolvedValue([row("b", 3)]);
    await show(<StockScreen />, "/products/stock?level=low");
    await quantity("Sac a");
    await press(button("Export stock"));
    expect(words()).toContain("What this list shows now");
    await press(button("Download"));
    await until(() => vi.mocked(saveFile).mock.calls.length === 1);
    expect(api.exportStock.mock.calls).toEqual([[{ level: "low", search: "", sort: "inventory", direction: "asc" }]]);
  });

  it("opens an item's history, where a count is an arrival or a loss by its own sign", async () => {
    const movement = (id: string, delta: number) => ({ id, type: "COUNT", delta, qtyBefore: 5, qtyAfter: 5 + delta, reason: null, createdByName: "Amine", createdAt: "2026-12-01T10:00:00.000Z" });
    api.getStockHistory.mockResolvedValue({ movements: [movement("m1", 3), movement("m2", -2)], total: 2 });
    await show(<StockScreen />, "/products/stock");
    await quantity("Sac c · Rouge / M");
    await press(table().querySelectorAll('[aria-label="Stock history"]')[2]!);
    await until(() => words().includes("Counted"));
    expect(api.getStockHistory.mock.calls[0]).toEqual(["c", { variantId: "v", limit: 20, offset: 0 }]);
    const changes = [...document.querySelectorAll('[role="dialog"] span[dir="ltr"]')].filter((one) => /^[+-]/.test(one.textContent!));
    expect(changes.map((one) => [one.textContent, one.className.includes("success")])).toEqual([["+3", true], ["-2", false]]);
  });

  it("only shows quantities, and their history, to who may not change them", async () => {
    me.scopes = ["products:read"];
    await show(<StockScreen />, "/products/stock");
    await until(() => document.querySelector("table"));
    expect([document.querySelectorAll("[data-quantity]").length, document.querySelectorAll('[aria-label="Adjust stock"]').length]).toEqual([0, 0]);
    expect(table().querySelectorAll('[aria-label="Stock history"]')).toHaveLength(3);
    expect(table().textContent).toContain("40");
    clear();
    me.scopes = [];
    api.listStock.mockClear();
    await show(<StockScreen />, "/products/stock");
    expect([document.querySelector("table"), api.listStock.mock.calls.length, document.querySelector('[role="alert"]') !== null]).toEqual([null, 0, true]);
  });
});

describe("typing quantities", () => {
  const bar = () => [...document.querySelectorAll("span")].find((one) => /^\d+ quantit\w+ not saved$/.test(one.textContent!))?.textContent ?? null;

  it("counts what is not saved, shows what it was, and saves all of it together", async () => {
    await show(<StockScreen />, "/products/stock");
    await type("Sac a", "12");
    await type("Sac c · Rouge / M", "٣٨");
    expect(bar()).toBe("2 quantities not saved");
    expect((await quantity("Sac c · Rouge / M")).closest("td")!.textContent).toContain("40");
    let answer = (_: unknown) => {};
    api.saveStockCounts.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await press(button("Save"));
    expect(api.saveStockCounts.mock.calls).toEqual([[[{ productId: "a", variantId: null, seen: 0, inventory: 12 }, { productId: "c", variantId: "v", seen: 40, inventory: 38 }]]]);
    expect((await quantity("Sac a")).disabled).toBe(true);
    api.listStock.mockResolvedValue({ data: [row("a", 12)], total: 1, summary });
    await act(async () => answer({ written: 2, moved: [] }));
    await until(() => bar() === null);
    expect(notify.success).toHaveBeenCalledWith("Stock saved for 2 items.");
    expect([(await quantity("Sac a")).value, (await quantity("Sac a")).disabled]).toEqual(["12", false]);
  });

  it("keeps what is typed while the list is searched, ordered or paged", async () => {
    await show(<StockScreen />, "/products/stock");
    await type("Sac a", "12");
    api.listStock.mockResolvedValue({ data: [row("z", 7)], total: 60, summary });
    await press(button("Next page"));
    await type("Sac z", "8");
    expect(bar()).toBe("2 quantities not saved");
  });

  it("gives back what moved meanwhile: its stock now, its number still typed, to be saved again", async () => {
    await show(<StockScreen />, "/products/stock");
    await type("Sac a", "12");
    await type("Sac b", "9");
    await type("Sac c · Rouge / M", "1");
    api.saveStockCounts.mockResolvedValueOnce({ written: 1, moved: [{ productId: "b", variantId: null, inventory: 2 }, { productId: "c", variantId: "v", inventory: null }] });
    await press(button("Save"));
    await until(() => words().includes("changed while you were typing"));
    for (const text of ["\u2068Sac b\u2069: 2 now", "\u2068Sac c · Rouge / M\u2069: no longer in the stock"]) expect(words()).toContain(text);
    expect(words()).not.toContain("\u2068Sac a");
    expect(notify.success).toHaveBeenCalledWith("Stock saved for 1 item.");
    expect([(await quantity("Sac b")).value, bar()]).toEqual(["9", "1 quantity not saved"]);
    await press(button("Save"));
    expect(api.saveStockCounts.mock.lastCall).toEqual([[{ productId: "b", variantId: null, seen: 2, inventory: 9 }]]);
    await until(() => !words().includes("changed while you were typing"));
  });

  it("says nothing was saved when nothing was, and closes its warning", async () => {
    api.saveStockCounts.mockResolvedValueOnce({ written: 0, moved: [{ productId: "a", variantId: null, inventory: 2 }] });
    await show(<StockScreen />, "/products/stock");
    await type("Sac a", "12");
    await press(button("Save"));
    await press(button("Close"));
    expect(words()).not.toContain("changed while you were typing");
    expect(notify.success).not.toHaveBeenCalled();
    expect(bar()).toBe("1 quantity not saved");
  });

  it("keeps everything typed when the save fails", async () => {
    api.saveStockCounts.mockRejectedValueOnce(new Error("offline"));
    await show(<StockScreen />, "/products/stock");
    await type("Sac a", "12");
    await press(button("Save"));
    await until(() => notify.error.mock.calls.length === 1);
    expect(notify.error).toHaveBeenCalledWith("The stock could not be saved. Check your connection and try again.");
    await until(async () => !(await quantity("Sac a")).disabled);
    expect([(await quantity("Sac a")).value, bar()]).toEqual(["12", "1 quantity not saved"]);
  });

  it("sends a long count in parts, and says how many it wrote in all", async () => {
    const many = Array.from({ length: 104 }, (_, n) => row(`p${n}`, 1));
    api.listStock.mockResolvedValue({ data: many, total: 104, summary });
    api.saveStockCounts.mockImplementation(async ([first, ...others]: Array<{ productId: string }>) => ({ written: others.length, moved: [{ productId: first!.productId, variantId: null, inventory: 2 }] }));
    await show(<StockScreen />, "/products/stock");
    await quantity("Sac p103");
    await typeInAll(table().querySelectorAll<HTMLInputElement>("[data-quantity]"), "5");
    await press(button("Save"));
    await until(() => notify.success.mock.calls.length === 1);
    expect(api.saveStockCounts.mock.calls.map(([counts]) => counts.length)).toEqual([100, 4]);
    expect(notify.success).toHaveBeenCalledWith("Stock saved for 102 items.");
    for (const text of ["Sac p0\u2069: 2 now", "Sac p100\u2069: 2 now"]) expect(words()).toContain(text);
    await until(async () => !(await quantity("Sac p0")).disabled);
    await press(button("Discard"));
    expect(words()).not.toContain("2 now");
  });

  it("is discarded, or undone row by row with Escape; an emptied row takes its number back", async () => {
    await show(<StockScreen />, "/products/stock");
    await type("Sac a", "12");
    await type("Sac b", "9");
    await key("Sac b", { key: "Escape" });
    expect([(await quantity("Sac b")).value, bar()]).toEqual(["3", "1 quantity not saved"]);
    await type("Sac b", "");
    expect([(await quantity("Sac b")).value, bar()]).toEqual(["", "1 quantity not saved"]);
    await act(async () => void (await quantity("Sac b")).dispatchEvent(new FocusEvent("focusout", { bubbles: true })));
    expect((await quantity("Sac b")).value).toBe("3");
    await press(button("Discard"));
    expect([(await quantity("Sac a")).value, bar()]).toEqual(["0", null]);
    expect(api.saveStockCounts).not.toHaveBeenCalled();
  });

  it("goes from row to row with Enter and the arrows, and stays at the ends", async () => {
    await show(<StockScreen />, "/products/stock");
    const at = async () => document.activeElement?.getAttribute("aria-label");
    await act(async () => (await quantity("Sac a")).focus());
    await key("Sac a", { key: "Enter" });
    expect(await at()).toBe("Stock of Sac b");
    await key("Sac b", { key: "ArrowDown" });
    expect(await at()).toBe("Stock of Sac c · Rouge / M");
    await key("Sac c · Rouge / M", { key: "Enter" });
    expect(await at()).toBe("Stock of Sac c · Rouge / M");
    await key("Sac c · Rouge / M", { key: "Enter", shiftKey: true });
    expect(await at()).toBe("Stock of Sac b");
    await key("Sac b", { key: "ArrowUp" });
    await key("Sac a", { key: "ArrowUp" });
    expect(await at()).toBe("Stock of Sac a");
  });

  it("asks before the page is left with quantities not saved", async () => {
    await show(<StockScreen />, "/products/stock");
    const leaving = () => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
    await quantity("Sac a");
    expect(leaving()).toBe(false);
    await type("Sac a", "12");
    expect(leaving()).toBe(true);
    await press(button("Discard"));
    await settle();
    expect(leaving()).toBe(false);
  });
});
