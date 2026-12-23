// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AbandonedOrder, Product } from "@/features/orders/types";

const api = vi.hoisted(() => ({
  listAbandonedOrders: vi.fn(),
  getAbandonedStats: vi.fn(),
  listFollowUpMembers: vi.fn(),
  recordAbandonedContact: vi.fn(),
  updateAbandonedOrder: vi.fn(),
  deleteAbandonedOrder: vi.fn(),
  getAbandonedOrder: vi.fn(),
  productsByIds: vi.fn(),
  searchProducts: vi.fn(),
  listCustomers: vi.fn(),
  createOrder: vi.fn(),
  quoteDelivery: vi.fn(),
}));
const me = vi.hoisted(() => ({ scopes: [] as string[] }));
const notify = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), flashSuccess: vi.fn() }));
vi.mock("@/features/orders/api", () => api);
vi.mock("@/features/geography/api", () => ({ listWilayas: vi.fn(async () => [{ id: 16, name: "Alger", nameAr: "الجزائر" }]), listCommunes: vi.fn(async () => [{ id: "c-16-001", name: "Alger Centre", nameAr: "الجزائر الوسطى" }]) }));
vi.mock("@/features/settings/store-summary", () => ({ cachedStoreSummary: () => null, readStoreSummary: async () => ({ name: "Maysa", domain: null, logo: null, lang: "fr" }), watchStoreSummary: () => () => {} }));
vi.mock("@/features/team/photos", () => ({ useMemberPhotos: () => new Map() }));
vi.mock("@/lib/notify", () => ({ notify }));
vi.mock("@/components/layout/page", () => ({ DashboardPage: ({ children }: { children: unknown }) => children }));
vi.mock("@/features/auth/components/RequireAuth", () => ({
  RequireAuth: ({ children }: { children: unknown }) => children,
  useIdentity: () => ({ role: "staff", scopes: me.scopes, user: { id: "u1" } }),
  canScope: (_identity: unknown, scope: string) => me.scopes.includes(scope),
}));

import AbandonedOrdersPageApp from "./AbandonedOrdersPageApp";
import { NewOrderForm } from "./NewOrderForm";
import { ConfirmDialogProvider } from "@/components/ui";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const MORE = "One more";
const FEWER = "One less";
const ALL = ["abandoned_orders:read", "abandoned_orders:manage", "orders:create"];
const amel: AbandonedOrder = {
  id: "c1",
  sessionId: "s1",
  customerName: "Amel",
  phone: "0551234567",
  wilayaId: 16,
  communeId: "c-16-001",
  wilayaName: "Alger",
  communeName: "Alger Centre",
  productId: "robe",
  productName: "Robe",
  variantId: null,
  variantLabel: null,
  price: 5000,
  items: [
    { productId: "robe", productName: "Robe", quantity: 2, unitPrice: 2000 },
    { productId: "sac", productName: "Sac", quantity: 1, unitPrice: 1000 },
  ],
  itemCount: 2,
  deliveryType: "stop_desk",
  status: "abandoned",
  convertedOrderId: null,
  convertedOrderNumber: null,
  recoveryAttempts: 0,
  lastRecoveryAt: null,
  lastRecoveryChannel: null,
  lastRecoveryByName: null,
  abandonedAt: "2026-12-20T10:00:00.000Z",
  assigneeId: null,
  assigneeName: null,
  note: null,
  orderedSince: null,
  createdAt: "2026-12-20T09:50:00.000Z",
  updatedAt: "2026-12-20T10:00:00.000Z",
};
const contacted: AbandonedOrder = { ...amel, status: "contacted", recoveryAttempts: 1, lastRecoveryAt: "2026-12-22T10:00:00.000Z", lastRecoveryChannel: "call", lastRecoveryByName: "Nour" };
const stats = { views: { to_contact: 30, contacted: 2, recovered: 5, lost: 1, all: 40 }, stillOrdering: 0, recoveredLately: { days: 30, orders: 3, value: 9000 } };
const product = (id: string, price: number, status: Product["status"] = "ACTIVE"): Product => ({ id, name: id === "robe" ? "Robe" : "Sac", status, price, hasVariants: false, variants: [], inventory: 9, totalInventory: 9, trackInventory: true, shippingProfileId: null });

/** A pressed link leaves the test's page where it is. */
const stay = (event: Event) => event.preventDefault();
let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.useFakeTimers();
  window.addEventListener("click", stay);
  window.localStorage.setItem("locale", "en");
  window.history.replaceState(null, "", "/orders/abandoned");
  me.scopes = ALL;
  api.listAbandonedOrders.mockResolvedValue({ rows: [amel], total: 30 });
  api.getAbandonedStats.mockResolvedValue(stats);
  api.listFollowUpMembers.mockResolvedValue([{ userId: "u1", name: "Nour" }, { userId: "u2", name: "Sami" }]);
  api.recordAbandonedContact.mockResolvedValue(contacted);
  api.updateAbandonedOrder.mockImplementation(async (_id: string, changes: object) => ({ ...amel, ...changes }));
  api.deleteAbandonedOrder.mockResolvedValue(undefined);
  api.getAbandonedOrder.mockResolvedValue(amel);
  api.productsByIds.mockResolvedValue([product("robe", 2500), product("sac", 1000)]);
  api.searchProducts.mockResolvedValue([product("sac", 1000)]);
  api.listCustomers.mockResolvedValue([]);
  api.quoteDelivery.mockResolvedValue({ available: true, rate: 400, fee: 400, free: null });
  api.createOrder.mockResolvedValue({ id: "o9", orderNumber: "ORD-9" });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  window.removeEventListener("click", stay);
  document.body.innerHTML = "";
  vi.useRealTimers();
  vi.clearAllMocks();
});

const settle = (ms = 0) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
async function show(what: "list" | "form" = "list") {
  await act(async () => root.render(<ConfirmDialogProvider>{what === "list" ? <AbandonedOrdersPageApp /> : <NewOrderForm />}</ConfirmDialogProvider>));
  await settle(1);
  await settle(300);
}
const words = () => document.body.textContent ?? "";
const press = (element: Element | null | undefined) => act(async () => void (element as HTMLElement).dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
const button = (name: string) => [...document.querySelectorAll("button")].find((one) => one.textContent?.trim() === name || one.getAttribute("aria-label") === name);
const tab = (name: string) => [...document.querySelectorAll('[role="tab"]')].find((one) => one.textContent?.startsWith(name));
const panel = () => document.querySelector('[role="dialog"]');
const type = (field: HTMLInputElement | HTMLTextAreaElement, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value")!.set!.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
const lastQuery = () => api.listAbandonedOrders.mock.calls.at(-1)![0];

describe("the abandoned orders page", () => {
  it("opens on who to contact, with every step counted, and pages on the server", async () => {
    await show();
    expect(lastQuery()).toEqual({ view: "to_contact", search: "", assignee: "", limit: 25, offset: 0 });
    expect([...document.querySelectorAll('[role="tab"]')].map((one) => one.textContent)).toEqual(["To contact30", "Contacted2", "Won back5", "Not interested1", "All40"]);
    expect(words()).toContain("3 orders, not cancelled");
    expect(words()).toContain("13%");
    expect(words()).toContain("5 of 40 abandoned checkouts");
    await press(button("Next page"));
    await settle(1);
    expect(lastQuery()).toMatchObject({ offset: 25 });
  });

  it("says who may still finish their order, where they would appear, and only when there is someone", async () => {
    await show();
    expect(words()).not.toContain("may still finish it");
    act(() => root.unmount());
    root = createRoot(host);
    api.getAbandonedStats.mockResolvedValue({ ...stats, stillOrdering: 2 });
    await show();
    expect(words()).toContain("2 shoppers started an order and may still finish it. If they stop, they appear here 30 minutes later.");
    await press(document.querySelectorAll<HTMLElement>('[role="tab"]')[1]!);
    await settle(1);
    expect(words()).not.toContain("may still finish it");
  });

  it("an earlier try of the same shopper is not one to contact", async () => {
    api.listAbandonedOrders.mockResolvedValue({ rows: [amel, { ...amel, id: "c0", leftAgain: true }], total: 2 });
    await show();
    const badges = [...document.querySelectorAll("tbody tr")].map((row) => row.textContent);
    expect(badges[0]).toContain("To contact");
    expect(badges[1]).toContain("Older try");
    expect(badges[1]).not.toContain("To contact");
  });

  it("another step starts at its first page, and the address remembers it", async () => {
    await show();
    await press(button("Next page"));
    await settle(1);
    await press(tab("Won back"));
    await settle(1);
    expect(lastQuery()).toMatchObject({ view: "recovered", offset: 0 });
    expect(window.location.search).toBe("?view=recovered");
    await press(tab("To contact"));
    expect(window.location.search).toBe("");
  });

  it("searches on the server once typing pauses, from the first page", async () => {
    await show();
    await press(button("Next page"));
    await settle(1);
    const before = api.listAbandonedOrders.mock.calls.length;
    const field = document.querySelector<HTMLInputElement>('input[type="search"]')!;
    await type(field, "am");
    await type(field, "amel ");
    await settle(100);
    expect(api.listAbandonedOrders).toHaveBeenCalledTimes(before);
    await settle(200);
    expect(api.listAbandonedOrders).toHaveBeenCalledTimes(before + 1);
    expect(lastQuery()).toMatchObject({ search: "amel", offset: 0 });
  });

  it("an answer that arrives late never replaces a newer one", async () => {
    let late!: (value: unknown) => void;
    api.listAbandonedOrders.mockReturnValueOnce(new Promise((resolve) => (late = resolve)));
    await show();
    api.listAbandonedOrders.mockResolvedValue({ rows: [{ ...amel, customerName: "Newer" }], total: 1 });
    await press(tab("Contacted"));
    await settle(1);
    await act(async () => late({ rows: [{ ...amel, customerName: "Older" }], total: 1 }));
    expect(words()).toContain("Newer");
    expect(words()).not.toContain("Older");
  });

  it("steps back to the last page when the one shown emptied", async () => {
    await show();
    api.listAbandonedOrders.mockResolvedValue({ rows: [], total: 25 });
    await press(button("Next page"));
    await settle(1);
    await settle(1);
    expect(lastQuery()).toMatchObject({ offset: 0 });
  });

  it("calls and writes with one press, each noted, the message ready in the store's language", async () => {
    await show();
    const call = document.querySelector<HTMLAnchorElement>('a[aria-label="Call Amel"]')!;
    expect(call.getAttribute("href")).toBe("tel:0551234567");
    const read = api.listAbandonedOrders.mock.calls.length;
    await press(call);
    expect(api.listAbandonedOrders).toHaveBeenCalledTimes(read + 1);
    expect(api.recordAbandonedContact).toHaveBeenLastCalledWith("c1", "call");
    expect(notify.success).toHaveBeenLastCalledWith("Noted. Moved to Contacted.");
    const chat = document.querySelector<HTMLAnchorElement>('a[aria-label="Write to Amel on WhatsApp"]')!;
    expect(new URL(chat.href).searchParams.get("text")).toContain("Bonjour Amel, ici Maysa. Vous avez commencé une commande (2 × Robe, Sac)");
    expect(chat.target).toBe("_blank");
    await press(chat);
    expect(api.recordAbandonedContact).toHaveBeenLastCalledWith("c1", "whatsapp");
    expect(document.querySelector('a[aria-label="Create the order of Amel"]')!.getAttribute("href")).toBe("/orders/new?checkout=c1");
  });

  it("a member who may only look can call, but nothing is noted and nothing can change", async () => {
    me.scopes = ["abandoned_orders:read", "orders:create"];
    api.listAbandonedOrders.mockResolvedValue({ rows: [{ ...amel, note: "After 6" }], total: 1 });
    await show();
    await press(document.querySelector('a[aria-label="Call Amel"]'));
    expect(api.recordAbandonedContact).not.toHaveBeenCalled();
    expect(document.querySelector('a[aria-label="Create the order of Amel"]')).toBeNull();
    await press(button("Amel"));
    expect(panel()!.textContent).toContain("After 6");
    expect(panel()!.querySelector("textarea")).toBeNull();
    expect(button("Delete")).toBeUndefined();
    expect(button("Not interested")).toBeUndefined();
  });

  it("without the permission to read, shows and asks nothing", async () => {
    me.scopes = ["orders:read"];
    await show();
    expect(api.listAbandonedOrders).not.toHaveBeenCalled();
    expect(api.listFollowUpMembers).not.toHaveBeenCalled();
  });

  it("says when the list could not be read, and reads it again", async () => {
    api.listAbandonedOrders.mockRejectedValueOnce(new Error("Offline"));
    await show();
    expect(words()).toContain("Offline");
    await press(button("Try again") ?? button("Retry"));
    await settle(1);
    expect(words()).not.toContain("Offline");
    expect(words()).toContain("Amel");
  });
});

describe("one checkout", () => {
  const openIt = async (checkout: AbandonedOrder = amel) => {
    api.listAbandonedOrders.mockResolvedValue({ rows: [checkout], total: 1 });
    await show();
    await press(button("Amel"));
  };

  it("shows the whole basket, its value and where it goes", async () => {
    await openIt();
    const text = panel()!.textContent!;
    for (const part of ["2×", "Robe", "4,000", "Sac", "1,000", "5,000", "Alger Centre, Alger", "Desk pickup"]) expect(text).toContain(part);
  });

  it("keeps a note, and says so once it is saved", async () => {
    await openIt();
    const note = panel()!.querySelector("textarea")!;
    expect(button("Save note")).toBeUndefined();
    await type(note, "  Wants red ");
    await press(button("Save note"));
    expect(api.updateAbandonedOrder).toHaveBeenCalledWith("c1", { note: "Wants red" });
    expect(notify.success).toHaveBeenCalled();
    expect(button("Save note")).toBeUndefined();
  });

  it("can be put aside, taken back, and deleted once confirmed", async () => {
    await openIt();
    await press(button("Not interested"));
    expect(api.updateAbandonedOrder).toHaveBeenLastCalledWith("c1", { status: "lost" });
    await press(button("Put back to contact"));
    expect(api.updateAbandonedOrder).toHaveBeenLastCalledWith("c1", { status: "abandoned" });
    await press([...panel()!.querySelectorAll("button")].find((one) => one.textContent?.trim() === "Delete"));
    await press([...document.querySelector('[role="alertdialog"]')!.querySelectorAll("button")].find((one) => one.textContent?.trim() === "Cancel"));
    await settle(1);
    expect(api.deleteAbandonedOrder).not.toHaveBeenCalled();
    await press([...panel()!.querySelectorAll("button")].find((one) => one.textContent?.trim() === "Delete"));
    await press([...document.querySelector('[role="alertdialog"]')!.querySelectorAll("button")].find((one) => one.textContent?.trim() === "Delete"));
    await settle(1);
    expect(api.deleteAbandonedOrder).toHaveBeenCalledWith("c1");
    expect(panel()).toBeNull();
  });

  it("a change that failed says so, and the panel still shows what is true", async () => {
    await openIt();
    api.updateAbandonedOrder.mockRejectedValueOnce(new Error("no"));
    await press(button("Not interested"));
    expect(notify.error).toHaveBeenCalled();
    expect(notify.success).not.toHaveBeenCalled();
    expect(button("Not interested")).toBeDefined();
  });

  it("names the order placed since, and the order it became", async () => {
    await openIt({ ...amel, orderedSince: { id: "o5", orderNumber: "ORD-5" } });
    expect(panel()!.textContent).toContain("This phone number has ordered since: ORD-5");
    expect(panel()!.querySelector('a[href="/orders/o5"]')).not.toBeNull();
    act(() => root.unmount());
    root = createRoot(host);
    await openIt({ ...amel, leftAgain: true });
    expect(panel()!.textContent).toContain("This shopper left a newer checkout");
    act(() => root.unmount());
    root = createRoot(host);
    await openIt({ ...amel, status: "converted", convertedOrderId: "o7", convertedOrderNumber: "ORD-7" });
    expect(panel()!.querySelector('a[href="/orders/new?checkout=c1"]')).toBeNull();
    expect([...panel()!.querySelectorAll('a[href="/orders/o7"]')].map((one) => one.textContent)).toContain("Open the order");
  });
});

describe("the order made from a checkout", () => {
  const openForm = (query = "?checkout=c1") => {
    window.history.replaceState(null, "", `/orders/new${query}`);
    return show("form");
  };
  const assign = vi.fn();
  beforeEach(() => void Object.defineProperty(window.location, "assign", { configurable: true, value: assign }));

  it("is filled in with the shopper, the place and today's prices, and opens once made", async () => {
    await openForm();
    expect(api.getAbandonedOrder).toHaveBeenCalledWith("c1");
    expect(api.productsByIds).toHaveBeenCalledWith(["robe", "sac"]);
    expect(words()).toContain("From the abandoned checkout of Amel");
    await press(button("Create order"));
    await settle(1);
    expect(api.createOrder).toHaveBeenCalledTimes(1);
    expect(api.createOrder.mock.calls[0]![0]).toMatchObject({
      abandonedOrderId: "c1",
      customerName: "Amel",
      phone: "0551234567",
      wilayaId: 16,
      communeId: "c-16-001",
      deliveryType: "stop_desk",
      price: 6000,
      products: [
        { productId: "robe", quantity: 2, pricePerUnit: 2500, lineTotal: 5000 },
        { productId: "sac", quantity: 1, lineTotal: 1000 },
      ],
    });
    expect(assign).toHaveBeenLastCalledWith("/orders/o9");
  });

  it("a quantity can change before the order is made", async () => {
    await openForm();
    await press(document.querySelectorAll(`button[aria-label="${MORE}"]`)[1]);
    await press(document.querySelector('[aria-label="Remove Robe"]'));
    await press(button("Create order"));
    await settle(1);
    expect(api.createOrder.mock.calls[0]![0]).toMatchObject({ price: 2000, products: [{ productId: "sac", quantity: 2, lineTotal: 2000 }] });
  });

  it("names what is no longer sold", async () => {
    api.productsByIds.mockResolvedValue([product("robe", 2500, "ARCHIVED"), product("sac", 1000)]);
    await openForm();
    expect(words()).toContain("No longer sold as chosen: Robe");
  });

  it("says on a line that the stock is short, until its quantity fits", async () => {
    api.productsByIds.mockResolvedValue([{ ...product("robe", 2500), inventory: 1, totalInventory: 1 }, product("sac", 1000)]);
    await openForm();
    expect(words().match(/Not enough stock/g)).toHaveLength(1);
    expect(words()).toContain("Not enough stock: 1 in stock");
    await press(document.querySelectorAll(`button[aria-label="${FEWER}"]`)[0]);
    expect(words()).not.toContain("Not enough stock");
  });

  it("refused for the stock: names the line with what is left, and can be sent again", async () => {
    await openForm();
    api.createOrder.mockRejectedValueOnce(Object.assign(new Error("server words"), { code: "INSUFFICIENT_STOCK", context: { shortfalls: [{ productId: "sac", variantId: null, delta: -1, available: 0 }] } }));
    await press(button("Create order"));
    await settle(1);
    expect(words()).toContain("There is not enough stock for this order.");
    expect(words()).toContain("Not enough stock: 0 in stock");
    expect(words()).not.toContain("server words");
    expect(notify.error).toHaveBeenLastCalledWith("There is not enough stock for this order. Lower the quantity, or take the product out.");
    await press(document.querySelector('[aria-label="Remove Sac"]'));
    await press(button("Create order"));
    await settle(1);
    expect(words()).not.toContain("There is not enough stock for this order.");
    expect(api.createOrder.mock.calls[1]![0].products).toEqual([{ productId: "robe", productName: "Robe", quantity: 2, pricePerUnit: 2500, lineTotal: 5000 }]);
    expect(assign).toHaveBeenLastCalledWith("/orders/o9");
  });

  it("a checkout that already has its order makes no other", async () => {
    api.getAbandonedOrder.mockResolvedValue({ ...amel, status: "converted", convertedOrderId: "o7", convertedOrderNumber: "ORD-7" });
    await openForm();
    expect(words()).toContain("This checkout already has its order");
    expect(document.querySelector('a[href="/orders/o7"]')).not.toBeNull();
    expect(button("Create order")).toBeUndefined();
  });

  it("another member made it first: says which order, and does not fail", async () => {
    await openForm();
    api.createOrder.mockRejectedValue(Object.assign(new Error("no"), { code: "CHECKOUT_ALREADY_ORDERED", context: { orderId: "o8", orderNumber: "ORD-8" } }));
    await press(button("Create order"));
    await settle(1);
    expect(document.querySelector('a[href="/orders/o8"]')!.textContent).toBe("Order ORD-8");
    expect(notify.error).not.toHaveBeenCalled();
  });

  it("an order of its own names no checkout and goes back to the orders", async () => {
    await openForm("");
    expect(api.getAbandonedOrder).not.toHaveBeenCalled();
    expect(words()).not.toContain("abandoned checkout");
  });

  it("any active product can be found, not only the first hundred", async () => {
    await openForm("");
    const field = () => document.querySelector<HTMLInputElement>('input[role="combobox"][aria-label="Select product"]')!;
    const pick = async () => {
      await act(async () => field().focus());
      await type(field(), "sac");
      await settle(300);
      await press([...document.querySelectorAll('[role="option"] button')].find((one) => one.textContent?.includes("Sac")));
    };
    await pick();
    expect(api.searchProducts).toHaveBeenLastCalledWith("sac");
    expect(words()).toContain("Remaining after order: 8");
    await press(button("Add to order"));
    expect(document.querySelector('[aria-label="Remove Sac"]')).not.toBeNull();
    expect(field().value).toBe("");
    await pick();
    expect(words()).toContain("Remaining after order: 7");
  });
});
