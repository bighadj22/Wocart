// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LinesQuote } from "@/features/orders/api";
import type { OrderDetail, OrderProduct, Product } from "@/features/orders/types";

const api = vi.hoisted(() => ({
  productsByIds: vi.fn(),
  searchProducts: vi.fn(),
  quoteOrderLines: vi.fn(),
  editOrderLines: vi.fn(),
  setLineReturn: vi.fn(),
}));
vi.mock("@/features/orders/api", () => api);
vi.mock("@/lib/notify", () => ({ notify: { success: vi.fn(), error: vi.fn() } }));

import { EditOrderLinesDialog } from "./EditOrderLinesDialog";
import { OrderProductsCard } from "./OrderProductsCard";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

const robe: OrderProduct = {
  id: "l1",
  orderId: "o1",
  productId: "p1",
  productName: "Robe",
  variantId: null,
  variantLabel: null,
  quantity: 1,
  pricePerUnit: 2000,
  lineTotal: 2000,
  status: "fulfilled",
  returnedQuantity: 0,
  createdAt: "2026-11-20T08:00:00.000Z",
  offerId: null,
  offerName: null,
  reward: false,
  discount: 0,
};

const order = { id: "o1", orderNumber: "ORD-1", stage: "confirmed", updatedAt: "2026-11-20T08:00:00.000Z", products: [robe], price: 2000, deliveryFee: 400, couponCode: null, couponDiscount: 0, deliveryOfferId: null, deliveryOfferName: null } as unknown as OrderDetail;

const products: Product[] = [{ id: "p1", name: "Robe", status: "ACTIVE", price: 2000, hasVariants: false, variants: [], inventory: 5, totalInventory: 5, trackInventory: true, shippingProfileId: null }];

function quoteFor(quantity: number, over: Partial<LinesQuote> = {}): LinesQuote {
  const price = 2000 * quantity;
  return {
    lines: [{ ...robe, id: "l1", change: quantity === 1 ? "kept" : "changed", variantChanged: false, sku: null, quantity, lineTotal: price, pricePerUnit: 2000 }],
    removed: [],
    price,
    couponDiscount: 0,
    deliveryFee: 400,
    total: price + 400,
    before: { price: 2000, couponDiscount: 0, deliveryFee: 400, total: 2400 },
    stock: [],
    shortfalls: [],
    changed: quantity !== 1,
    deliveryQuote: { available: true, rate: 600, fee: 600, free: null },
    ...over,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  window.localStorage.setItem("locale", "en");
  api.productsByIds.mockResolvedValue(products);
  api.searchProducts.mockResolvedValue(products);
  api.quoteOrderLines.mockImplementation(async (_id: string, body: { lines: Array<{ quantity: number }>; deliveryFee?: number }) => ({
    ...quoteFor(body.lines[0]!.quantity),
    deliveryFee: body.deliveryFee ?? 400,
    total: 2000 * body.lines[0]!.quantity + (body.deliveryFee ?? 400),
  }));
  api.editOrderLines.mockResolvedValue(order);
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.useRealTimers();
  vi.clearAllMocks();
});

async function settle() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(300);
  });
}

const button = (label: string) => [...document.body.querySelectorAll("button")].find((entry) => entry.textContent?.trim() === label || entry.getAttribute("aria-label") === label) as HTMLButtonElement;

async function open(onChanged = vi.fn(), onClose = vi.fn()) {
  act(() => root.render(<EditOrderLinesDialog order={order} locale="en" onClose={onClose} onChanged={onChanged} />));
  await settle();
  return { onChanged, onClose };
}

describe("editing an order's products", () => {
  it("asks the server to price the lines as they are, and has nothing to save yet", async () => {
    await open();
    expect(api.quoteOrderLines).toHaveBeenLastCalledWith("o1", { lines: [{ id: "l1", variantId: null, quantity: 1 }], deliveryFee: 400 });
    expect(button("Save products").disabled).toBe(true);
  });

  it("one more unit: priced again by the server, then saved with the order and the total as shown", async () => {
    const { onChanged, onClose } = await open();
    act(() => button("One more").click());
    await settle();
    expect(api.quoteOrderLines).toHaveBeenLastCalledWith("o1", { lines: [{ id: "l1", variantId: null, quantity: 2 }], deliveryFee: 400 });
    expect(document.body.textContent).toContain("4,400");
    expect(button("Save products").disabled).toBe(false);

    await act(async () => button("Save products").click());
    await settle();
    expect(api.editOrderLines).toHaveBeenCalledWith("o1", { lines: [{ id: "l1", variantId: null, quantity: 2 }], seen: { updatedAt: "2026-11-20T08:00:00.000Z", total: 4400 } });
    expect(onChanged).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it("the store's own rate can be taken for the delivery fee, and is then sent", async () => {
    await open();
    act(() => button("Use it").click());
    await settle();
    expect(api.quoteOrderLines).toHaveBeenLastCalledWith("o1", { lines: [{ id: "l1", variantId: null, quantity: 1 }], deliveryFee: 600 });
    await act(async () => button("Save products").click());
    await settle();
    expect(api.editOrderLines).toHaveBeenCalledWith("o1", expect.objectContaining({ deliveryFee: 600 }));
  });

  it("cannot be saved while the stock cannot cover it, and says so on the line", async () => {
    api.quoteOrderLines.mockResolvedValue(quoteFor(2, { shortfalls: [{ productId: "p1", variantId: null, delta: -1, available: 0 }] }));
    await open();
    act(() => button("One more").click());
    await settle();
    expect(document.body.textContent).toContain("Not enough stock: 0 in stock");
    expect(button("Save products").disabled).toBe(true);
  });

  it("loads the order's own products by id, and finds a product to add by searching the catalog", async () => {
    await open();
    expect(api.productsByIds).toHaveBeenCalledWith(["p1"]);
    const search = document.body.querySelector<HTMLInputElement>('input[role="combobox"][aria-label="Select product"]');
    expect(search).not.toBeNull();
    await act(async () => search!.focus());
    await settle();
    expect(api.searchProducts).toHaveBeenCalled();
  });

  it("while a change waits for its price, shows no stale price and cannot be saved", async () => {
    await open();
    act(() => button("One more").click());
    expect(button("Save products").disabled).toBe(true);
    expect(document.body.textContent).not.toContain("4,400");
    await settle();
    expect(button("Save products").disabled).toBe(false);
  });

  it("a quantity typed in the box is quoted; the box can be emptied while typing without losing the line", async () => {
    await open();
    const box = document.body.querySelector<HTMLInputElement>('input[aria-label="Quantity of Robe"]')!;
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    const type = (text: string) =>
      act(() => {
        setValue.call(box, text);
        box.dispatchEvent(new Event("input", { bubbles: true }));
      });
    type("");
    expect(box.value).toBe("");
    type("3");
    await settle();
    expect(api.quoteOrderLines).toHaveBeenLastCalledWith("o1", { lines: [{ id: "l1", variantId: null, quantity: 3 }], deliveryFee: 400 });
    type("0");
    await settle();
    expect(api.quoteOrderLines).toHaveBeenLastCalledWith("o1", { lines: [{ id: "l1", variantId: null, quantity: 3 }], deliveryFee: 400 });
    act(() => box.dispatchEvent(new FocusEvent("focusout", { bubbles: true })));
    expect(box.value).toBe("3");
  });

  it("a delivery fee in fractions of a dinar is not quoted", async () => {
    await open();
    const fee = [...document.body.querySelectorAll<HTMLInputElement>('input[type="number"]')].find((input) => input.value === "400")!;
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    act(() => {
      setValue.call(fee, "400.5");
      fee.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await settle();
    expect(api.quoteOrderLines).not.toHaveBeenCalledWith("o1", expect.objectContaining({ deliveryFee: 400.5 }));
    expect(document.body.textContent).toContain("whole dinars");
  });

  it("an order that changed meanwhile is refused in the merchant's words", async () => {
    api.editOrderLines.mockRejectedValue(Object.assign(new Error("raw"), { code: "ORDER_CHANGED" }));
    const { onClose } = await open();
    act(() => button("One more").click());
    await settle();
    await act(async () => button("Save products").click());
    await settle();
    expect(document.body.textContent).toContain("The order changed meanwhile");
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("the products card", () => {
  it("offers to edit the products only when the order allows it", () => {
    act(() => root.render(<OrderProductsCard order={order} locale="en" canRecordRefused={false} canOpenProducts={false} onChanged={() => {}} />));
    expect(button("Edit products")).toBeUndefined();
    const onEdit = vi.fn();
    act(() => root.render(<OrderProductsCard order={order} locale="en" canRecordRefused={false} canOpenProducts={false} onChanged={() => {}} onEdit={onEdit} />));
    act(() => button("Edit products").click());
    expect(onEdit).toHaveBeenCalled();
  });

  it("a coupon that no longer takes anything off, on a charged delivery, is not shown as free delivery", () => {
    const edited = { ...order, couponCode: "PROMO", couponDiscount: 0, deliveryFee: 400 } as OrderDetail;
    act(() => root.render(<OrderProductsCard order={edited} locale="en" canRecordRefused={false} canOpenProducts={false} onChanged={() => {}} />));
    expect(host.textContent).not.toContain("PROMO");
  });
});
