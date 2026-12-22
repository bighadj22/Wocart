import { describe, expect, it } from "vitest";
import { addLine, checkoutProductIds, draftFromCheckout, isShort, lineOf, withQuantity, withStock } from "./order-lines";
import type { AbandonedOrder, Product } from "./types";

const product = (id: string, over: Partial<Product> = {}): Product => ({ id, name: `${id} now`, status: "ACTIVE", price: 1000, hasVariants: false, variants: [], inventory: 5, totalInventory: 5, trackInventory: true, shippingProfileId: null, ...over });
const variant = (id: string, active = true, price = 1500) => ({ id, active, price, inventory: 3, variations: { Color: "Red", Size: id.toUpperCase() } }) as unknown as Product["variants"][number];
const checkout = (over: Partial<AbandonedOrder>) => ({ items: null, productId: null, productName: null, variantId: null, variantLabel: null, ...over }) as AbandonedOrder;
const item = (productId: string, quantity: number, variantId: string | null = null) => ({ productId, productName: `${productId} then`, variantId, variantLabel: variantId ? `old ${variantId}` : null, quantity, unitPrice: 1 });

describe("the lines of an order", () => {
  it("take the variant's price and name, and total their quantity", () => {
    expect(lineOf(product("robe", { hasVariants: true, variants: [variant("m")] }), variant("m"), 3)).toMatchObject({ productId: "robe", productName: "robe now", variantId: "m", variantLabel: "Red / M", quantity: 3, pricePerUnit: 1500, lineTotal: 4500 });
    expect(lineOf(product("sac"), null, 2)).toMatchObject({ variantId: undefined, variantLabel: undefined, pricePerUnit: 1000, lineTotal: 2000 });
  });

  it("are one per product and variant, however many times it is added", () => {
    const m = lineOf(product("robe"), variant("m"), 1);
    const l = lineOf(product("robe"), variant("l"), 1);
    const lines = addLine(addLine([m], l), lineOf(product("robe"), variant("m"), 2));
    expect(lines.map((line) => [line.id, line.quantity, line.lineTotal])).toEqual([[m.id, 3, 4500], [l.id, 1, 1500]]);
  });

  it("keep their unit price when the quantity changes", () => {
    expect(withQuantity(lineOf(product("sac"), null, 1), 4)).toMatchObject({ quantity: 4, pricePerUnit: 1000, lineTotal: 4000 });
  });
});

describe("the stock behind a line", () => {
  it("is the variant's, else the product's, and none when it is not counted", () => {
    expect(lineOf(product("robe", { variants: [variant("m")] }), variant("m"), 1).stock).toBe(3);
    expect(lineOf(product("sac"), null, 1).stock).toBe(5);
    expect(lineOf(product("sac", { trackInventory: false }), null, 1).stock).toBeNull();
  });

  it("is short only past the last one", () => {
    const line = lineOf(product("sac"), null, 5);
    expect([line, withQuantity(line, 6), { ...line, quantity: 99, stock: null }].map(isShort)).toEqual([false, true, false]);
  });

  it("becomes what the server counted, for that product and variant only", () => {
    const lines = [lineOf(product("robe"), variant("m"), 1), lineOf(product("robe"), variant("l"), 1), lineOf(product("sac"), null, 1)];
    const short = (productId: string, variantId: string | null) => ({ productId, variantId, delta: -1, available: 0 });
    expect(withStock(lines, [short("robe", "l"), short("sac", null)]).map((line) => line.stock)).toEqual([3, 0, 0]);
  });
});

describe("an order from an abandoned checkout", () => {
  it("takes every line of the basket at today's names and prices", () => {
    const draft = draftFromCheckout(checkout({ items: [item("robe", 2, "m"), item("sac", 1)] }), [product("sac"), product("robe", { variants: [variant("m")] })]);
    expect(draft.lines.map(({ productName, variantId, quantity, lineTotal }) => ({ productName, variantId, quantity, lineTotal }))).toEqual([
      { productName: "robe now", variantId: "m", quantity: 2, lineTotal: 3000 },
      { productName: "sac now", variantId: undefined, quantity: 1, lineTotal: 1000 },
    ]);
    expect(draft).toMatchObject({ unavailable: [], quantityUnknown: false });
  });

  it("names what is no longer sold as it was chosen, and orders none of it", () => {
    const wanted = [item("gone", 1), item("draft", 1), item("archived", 1), item("robe", 1, "off"), item("robe", 1, "removed"), item("robe", 1), item("plain", 1, "x")];
    const draft = draftFromCheckout(checkout({ items: wanted }), [
      product("draft", { status: "DRAFT" }),
      product("archived", { status: "ARCHIVED" }),
      product("robe", { variants: [variant("m"), variant("off", false)] }),
      product("plain"),
    ]);
    expect(draft.lines).toEqual([]);
    expect(draft.unavailable).toEqual(["gone then", "draft then", "archived then", "robe then (old off)", "robe then (old removed)", "robe then", "plain then (old x)"]);
  });

  it("a single product counts one, and says the quantity is not known", () => {
    const single = checkout({ productId: "sac", productName: "Sac" });
    expect(draftFromCheckout(single, [product("sac")])).toMatchObject({ lines: [{ productId: "sac", quantity: 1 }], quantityUnknown: true });
    expect(draftFromCheckout(single, [])).toEqual({ lines: [], unavailable: ["Sac"], quantityUnknown: false });
  });

  it("is empty when the shopper chose nothing", () => {
    expect(draftFromCheckout(checkout({}), [])).toEqual({ lines: [], unavailable: [], quantityUnknown: false });
  });

  it("asks the catalog for each product once", () => {
    expect(checkoutProductIds(checkout({ items: [item("a", 1), item("b", 1), item("a", 2, "m")], productId: "a" }))).toEqual(["a", "b"]);
    expect(checkoutProductIds(checkout({ productId: "a" }))).toEqual(["a"]);
    expect(checkoutProductIds(checkout({}))).toEqual([]);
  });
});
