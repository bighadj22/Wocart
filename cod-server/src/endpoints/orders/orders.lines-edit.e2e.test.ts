/**
 * Editing an order's lines on real D1: the customer, on the confirmation
 * call, swaps a colour, takes one more, drops a product or adds another. The
 * lines, the stock and its movements, the order's money and `order.updated`
 * are written together or not at all — only before the handoff, never on a
 * cancelled order — and never twice for the same change, whatever runs in
 * between: another edit, a cancel, a deletion, a handoff, a shopper taking
 * the last unit.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { asc, eq } from "drizzle-orm";
import { createTestD1, type TestD1 } from "@/test-utils/d1";
import { interleaved } from "@/test-utils/interleaved";
import { SYSTEM, eventsOf, staff } from "@/test-utils/events";
import * as schema from "@/db/schema";
import { editOrderLines, quoteOrderLines } from "../../../../cod-shared/queries/order-lines";
import { deleteOrder, updateOrderStatus } from "../../../../cod-shared/queries/orders";
import { reserveCarrierShipment } from "../../../../cod-shared/shipments/handoff";

const T = "2026-11-20T08:00:00.000Z";
let d1: TestD1;
const db = () => d1.db;

beforeAll(async () => {
  d1 = await createTestD1();
}, 120_000);

afterAll(async () => {
  await d1?.dispose();
});

beforeEach(async () => {
  for (const table of [schema.businessEvents, schema.shipmentEvents, schema.shipments, schema.stockMovements, schema.orderProducts, schema.orders, schema.productVariants, schema.products, schema.customers, schema.deliveryCompanies]) {
    await db().delete(table);
  }
  await db().insert(schema.customers).values({ id: "c1", name: "K", phone: "0551234567", wilaya: "Alger", createdAt: T });
  const base = { hasVariants: false, lowStockThreshold: 1, status: "ACTIVE" as const, visibility: true, showInStore: true, trackInventory: true, createdAt: T, updatedAt: T };
  await db().insert(schema.products).values([
    { ...base, id: "robe", name: "Robe", handle: "robe", sku: "ROBE", price: 2000, costPrice: 800, inventory: 10 },
    { ...base, id: "chemise", name: "Chemise", handle: "chemise", price: 2500, inventory: 0, hasVariants: true },
    { ...base, id: "sac", name: "Sac", handle: "sac", sku: "SAC", price: 900, costPrice: 300, inventory: 3 },
    { ...base, id: "service", name: "Service", handle: "service", price: 500, inventory: 0, trackInventory: false },
  ]);
  const variant = { productId: "chemise", isDefault: false, active: true, createdAt: T, updatedAt: T };
  await db().insert(schema.productVariants).values([
    { ...variant, id: "red", variations: JSON.stringify({ Couleur: "Rouge" }), price: 2500, costPrice: 1000, sku: "CH-R", inventory: 5, position: 0 },
    { ...variant, id: "blue", variations: JSON.stringify({ Couleur: "Bleu" }), price: 2600, costPrice: 1100, sku: "CH-B", inventory: 1, position: 1 },
  ]);
  await db().insert(schema.orders).values({ id: "o1", orderNumber: "ORD-1", customerId: "c1", customerName: "K", phone: "0551234567", price: 7000, deliveryFee: 400, codAmount: 7400, status: "confirmed", createdAt: T, updatedAt: T });
  await db().insert(schema.orderProducts).values([
    { id: "l-robe", orderId: "o1", productId: "robe", productName: "Robe", sku: "ROBE", quantity: 1, pricePerUnit: 2000, lineTotal: 2000, createdAt: T },
    { id: "l-chemise", orderId: "o1", productId: "chemise", variantId: "red", productName: "Chemise", variantLabel: "Rouge", sku: "CH-R", quantity: 2, pricePerUnit: 2500, lineTotal: 5000, unitCost: 1000, unitCostSource: "catalog", createdAt: T },
  ]);
});

const order = () => db().select().from(schema.orders).where(eq(schema.orders.id, "o1")).get().then((row) => row!);
const lines = () => db().select().from(schema.orderProducts).where(eq(schema.orderProducts.orderId, "o1")).orderBy(asc(schema.orderProducts.createdAt), asc(schema.orderProducts.id)).all();
const stock = async () => {
  const products = await db().select({ id: schema.products.id, inventory: schema.products.inventory }).from(schema.products).all();
  const variants = await db().select({ id: schema.productVariants.id, inventory: schema.productVariants.inventory }).from(schema.productVariants).all();
  return Object.fromEntries([...products, ...variants].map((row) => [row.id, row.inventory]));
};
const movements = () => db().select().from(schema.stockMovements).orderBy(asc(schema.stockMovements.productId), asc(schema.stockMovements.variantId)).all();

/** The order's lines as they are, every one kept. */
const asTheyAre = () => [
  { id: "l-robe", quantity: 1 },
  { id: "l-chemise", quantity: 2 },
];

describe("an edit", () => {
  it("swaps a variant, changes a quantity and adds a product: lines, stock, movements, money and its event together", async () => {
    const outcome = await editOrderLines(
      db(),
      "o1",
      {
        lines: [
          { id: "l-robe", quantity: 2 },
          { id: "l-chemise", variantId: "blue", quantity: 1 },
          { productId: "sac", quantity: 1 },
        ],
      },
      staff("u1", "Amina"),
    );
    expect(outcome).toEqual({ ok: true, changed: true, changedFields: ["lines"] });

    expect(await order()).toMatchObject({ price: 7500, deliveryFee: 400, codAmount: 7900, couponDiscount: 0, status: "confirmed" });
    expect((await order()).updatedAt).not.toBe(T);
    expect((await lines()).map((l) => [l.id === "l-robe" || l.id === "l-chemise" ? l.id : "new", l.productId, l.variantId, l.variantLabel, l.sku, l.quantity, l.pricePerUnit, l.lineTotal, l.unitCost, l.unitCostSource])).toEqual([
      ["l-chemise", "chemise", "blue", "Bleu", "CH-B", 1, 2600, 2600, 1100, "catalog"],
      ["l-robe", "robe", null, null, "ROBE", 2, 2000, 4000, 800, "catalog"],
      ["new", "sac", null, null, "SAC", 1, 900, 900, 300, "catalog"],
    ]);

    expect(await stock()).toMatchObject({ robe: 9, red: 7, blue: 0, sac: 2, service: 0 });
    expect((await movements()).map((m) => [m.productId, m.variantId, m.type, m.delta, m.qtyBefore, m.qtyAfter, m.reason, m.reference, m.createdBy, m.createdByName])).toEqual([
      ["chemise", "blue", "ORDER_DEDUCTED", -1, 1, 0, "Order edited", "o1", "u1", "Amina"],
      ["chemise", "red", "ORDER_CANCELLED", 2, 5, 7, "Order edited", "o1", "u1", "Amina"],
      ["robe", null, "ORDER_DEDUCTED", -1, 10, 9, "Order edited", "o1", "u1", "Amina"],
      ["sac", null, "ORDER_DEDUCTED", -1, 3, 2, "Order edited", "o1", "u1", "Amina"],
    ]);

    const events = await eventsOf(db(), "o1");
    expect(events.map((e) => e.type)).toEqual(["order.updated", "stock.low"]);
    const [event] = events;
    if (event?.type !== "order.updated") throw new Error("expected order.updated");
    expect(event.data.changedFields).toEqual(["lines"]);
    expect(event.actorId).toBe("u1");
    expect(event.data.order.subtotal).toEqual({ amount: "7500.00", currency: "DZD" });
    expect(event.data.order.total).toEqual({ amount: "7900.00", currency: "DZD" });
    expect(event.data.order.lines.map((l) => [l.name, l.variantLabel, l.quantity])).toEqual([
      ["Chemise", "Bleu", 1],
      ["Robe", null, 2],
      ["Sac", null, 1],
    ]);
  });

  it("removes a line: it goes, its units back in stock, its price off the order", async () => {
    expect(await editOrderLines(db(), "o1", { lines: [{ id: "l-robe", quantity: 1 }] }, SYSTEM)).toEqual({ ok: true, changed: true, changedFields: ["lines"] });
    expect((await lines()).map((l) => l.id)).toEqual(["l-robe"]);
    expect(await order()).toMatchObject({ price: 2000, codAmount: 2400 });
    expect(await stock()).toMatchObject({ red: 7, robe: 10 });
    expect((await movements()).map((m) => [m.variantId, m.type, m.delta])).toEqual([["red", "ORDER_CANCELLED", 2]]);
  });

  it("of a product the store does not count stock of moves no stock", async () => {
    await editOrderLines(db(), "o1", { lines: [...asTheyAre(), { productId: "service", quantity: 3 }] }, SYSTEM);
    expect(await movements()).toEqual([]);
    expect(await order()).toMatchObject({ price: 8500 });
  });

  it("adds a product whose variants are all inactive without a variant: it is sold as the product", async () => {
    await db().insert(schema.productVariants).values({ id: "off", productId: "sac", variations: "{}", price: 900, sku: "SAC-OFF", inventory: 0, isDefault: false, active: false, position: 0, createdAt: T, updatedAt: T });
    expect(await editOrderLines(db(), "o1", { lines: [...asTheyAre(), { productId: "sac", quantity: 1 }] }, SYSTEM)).toEqual({ ok: true, changed: true, changedFields: ["lines"] });
  });

  it("that changes nothing writes nothing", async () => {
    expect(await editOrderLines(db(), "o1", { lines: asTheyAre() }, SYSTEM)).toEqual({ ok: true, changed: false, changedFields: [] });
    expect(await editOrderLines(db(), "o1", { lines: asTheyAre(), deliveryFee: 400 }, SYSTEM)).toEqual({ ok: true, changed: false, changedFields: [] });
    expect((await order()).updatedAt).toBe(T);
    expect(await eventsOf(db(), "o1")).toEqual([]);
    expect(await movements()).toEqual([]);
  });

  it("can set the delivery fee alone: its own field on the event, the free-delivery offer kept only while it is free", async () => {
    await db().insert(schema.offers).values({ id: "ship", name: "Livraison offerte", discountType: "free_shipping", triggerProductId: "robe", triggerQuantity: 1, rewardQuantity: 0, status: "active", createdAt: T, updatedAt: T });
    await db().update(schema.orders).set({ deliveryFee: 0, codAmount: 7000, deliveryOfferId: "ship", deliveryOfferName: "Livraison offerte" }).where(eq(schema.orders.id, "o1"));

    expect(await editOrderLines(db(), "o1", { lines: [...asTheyAre(), { productId: "sac", quantity: 1 }], deliveryFee: 0 }, SYSTEM)).toEqual({ ok: true, changed: true, changedFields: ["lines"] });
    expect(await order()).toMatchObject({ deliveryFee: 0, deliveryOfferId: "ship", deliveryOfferName: "Livraison offerte", codAmount: 7900 });

    const keep = (await lines()).map((l) => ({ id: l.id, quantity: l.quantity }));
    expect(await editOrderLines(db(), "o1", { lines: keep, deliveryFee: 500 }, SYSTEM)).toEqual({ ok: true, changed: true, changedFields: ["deliveryFee"] });
    expect(await order()).toMatchObject({ deliveryFee: 500, deliveryOfferId: null, deliveryOfferName: null, codAmount: 8400 });
    const fields = (await eventsOf(db(), "o1")).map((e) => (e.type === "order.updated" ? e.data.changedFields : null));
    expect(fields).toEqual([["lines"], ["deliveryFee"]]);
  });
});

describe("refused, and nothing written", () => {
  const nothingWritten = async () => {
    expect(await order()).toMatchObject({ price: 7000, codAmount: 7400, updatedAt: T });
    expect((await lines()).map((l) => [l.id, l.variantId, l.quantity])).toEqual([
      ["l-chemise", "red", 2],
      ["l-robe", null, 1],
    ]);
    expect(await stock()).toMatchObject({ robe: 10, red: 5, blue: 1, sac: 3 });
    expect(await movements()).toEqual([]);
    expect(await eventsOf(db(), "o1")).toEqual([]);
  };

  it("when the stock cannot cover what it takes out, naming the item", async () => {
    const outcome = await editOrderLines(db(), "o1", { lines: [{ id: "l-robe", quantity: 1 }, { id: "l-chemise", variantId: "blue", quantity: 2 }] }, SYSTEM);
    expect(outcome).toEqual({ ok: false, reason: "insufficient_stock", shortfalls: [{ productId: "chemise", variantId: "blue", delta: -2, available: 1 }] });
    await nothingWritten();
  });

  it("when a shopper takes the last unit between the read and the write", async () => {
    const takeIt = () => db().update(schema.productVariants).set({ inventory: 0 }).where(eq(schema.productVariants.id, "blue"));
    const outcome = await editOrderLines(interleaved(db(), takeIt, { atBatch: 4 }), "o1", { lines: [{ id: "l-robe", quantity: 1 }, { id: "l-chemise", variantId: "blue", quantity: 1 }] }, SYSTEM);
    expect(outcome).toEqual({ ok: false, reason: "insufficient_stock", shortfalls: [{ productId: "chemise", variantId: "blue", delta: -1, available: 0 }] });
    expect(await stock()).toMatchObject({ red: 5, blue: 0 });
    expect(await movements()).toEqual([]);
    expect((await lines()).find((l) => l.id === "l-chemise")).toMatchObject({ variantId: "red" });
  });

  it("once the order has a shipment", async () => {
    await db().insert(schema.deliveryCompanies).values({ id: "co", name: "Yalidine", nameAr: "-", code: "yalidine", provider: "yalidine", createdAt: T, updatedAt: T });
    await db().insert(schema.shipments).values({ id: "s1", orderId: "o1", kind: "carrier", companyId: "co", handoffState: "accepted", carrierParcelId: "P1", deliveryType: "home", codAmount: 7400, revision: "r", createdAt: T, updatedAt: T });
    expect(await editOrderLines(db(), "o1", { lines: [{ id: "l-robe", quantity: 2 }] }, SYSTEM)).toEqual({ ok: false, reason: "has_shipment" });
    expect(await quoteOrderLines(db(), "o1", { lines: [{ id: "l-robe", quantity: 2 }] })).toEqual({ ok: false, reason: "has_shipment" });
    await nothingWritten();
  });

  it("on a cancelled order", async () => {
    await db().update(schema.orders).set({ status: "cancelled" }).where(eq(schema.orders.id, "o1"));
    expect(await editOrderLines(db(), "o1", { lines: [{ id: "l-robe", quantity: 2 }] }, SYSTEM)).toEqual({ ok: false, reason: "cancelled" });
    expect(await movements()).toEqual([]);
  });

  it("for an order that does not exist", async () => {
    expect(await editOrderLines(db(), "nope", { lines: [{ id: "l-robe", quantity: 2 }] }, SYSTEM)).toEqual({ ok: false, reason: "not_found" });
  });

  it("when the planner refuses it", async () => {
    expect(await editOrderLines(db(), "o1", { lines: [{ id: "l-robe", quantity: 1 }, { productId: "chemise", quantity: 1 }] }, SYSTEM)).toEqual({ ok: false, reason: "refused", refusal: { reason: "variant_required", productId: "chemise" } });
    await nothingWritten();
  });

  it("when the order is no longer as the merchant read it, or no longer costs what they were shown", async () => {
    const edit = { lines: [{ id: "l-robe", quantity: 2 }, { id: "l-chemise", quantity: 2 }] };
    expect(await editOrderLines(db(), "o1", edit, SYSTEM, { updatedAt: "2026-11-19T00:00:00.000Z" })).toEqual({ ok: false, reason: "changed" });
    expect(await editOrderLines(db(), "o1", edit, SYSTEM, { updatedAt: T, total: 9000 })).toEqual({ ok: false, reason: "changed" });
    await nothingWritten();
    expect(await editOrderLines(db(), "o1", edit, SYSTEM, { updatedAt: T, total: 9400 })).toEqual({ ok: true, changed: true, changedFields: ["lines"] });
  });
});

describe("never twice for the same change", () => {
  it("two edits at once: the second, planned on lines that changed meanwhile, writes nothing", async () => {
    const first = () => editOrderLines(db(), "o1", { lines: [{ id: "l-robe", quantity: 3 }, { id: "l-chemise", quantity: 2 }] }, SYSTEM);
    const outcome = await editOrderLines(interleaved(db(), first, { atBatch: 4 }), "o1", { lines: [{ id: "l-robe", quantity: 2 }, { id: "l-chemise", quantity: 2 }] }, SYSTEM);
    expect(outcome).toEqual({ ok: false, reason: "changed" });
    expect(await stock()).toMatchObject({ robe: 8 });
    expect((await lines()).find((l) => l.id === "l-robe")).toMatchObject({ quantity: 3 });
    expect(await movements()).toHaveLength(1);
    expect(await eventsOf(db(), "o1")).toHaveLength(1);
  });

  it.each([
    ["a quantity", { quantity: 3 }],
    ["a variant", { variantId: "blue" }],
  ])("lines changed meanwhile by a writer that leaves the order's last change as it was are still seen: %s", async (_, change) => {
    const meanwhile = () => db().update(schema.orderProducts).set(change).where(eq(schema.orderProducts.id, "l-chemise"));
    const outcome = await editOrderLines(interleaved(db(), meanwhile, { atBatch: 4 }), "o1", { lines: [{ id: "l-robe", quantity: 2 }, { id: "l-chemise", quantity: 2 }] }, SYSTEM);
    expect(outcome).toEqual({ ok: false, reason: "changed" });
    expect(await stock()).toMatchObject({ robe: 10 });
    expect(await movements()).toEqual([]);
  });

  it("a line added meanwhile by such a writer is seen too", async () => {
    const meanwhile = () => db().insert(schema.orderProducts).values({ id: "l-sac", orderId: "o1", productId: "sac", productName: "Sac", quantity: 1, pricePerUnit: 900, lineTotal: 900, createdAt: T });
    const outcome = await editOrderLines(interleaved(db(), meanwhile, { atBatch: 4 }), "o1", { lines: [{ id: "l-robe", quantity: 2 }, { id: "l-chemise", quantity: 2 }] }, SYSTEM);
    expect(outcome).toEqual({ ok: false, reason: "changed" });
    expect(await stock()).toMatchObject({ robe: 10 });
  });

  it("a line deleted meanwhile by such a writer is seen too", async () => {
    const meanwhile = () => db().delete(schema.orderProducts).where(eq(schema.orderProducts.id, "l-chemise"));
    const outcome = await editOrderLines(interleaved(db(), meanwhile, { atBatch: 4 }), "o1", { lines: [{ id: "l-robe", quantity: 2 }, { id: "l-chemise", quantity: 2 }] }, SYSTEM);
    expect(outcome).toEqual({ ok: false, reason: "changed" });
    expect(await stock()).toMatchObject({ robe: 10 });
  });

  it("an order cancelled meanwhile by a writer that leaves its last change as it was is not edited", async () => {
    const meanwhile = () => db().update(schema.orders).set({ status: "cancelled" }).where(eq(schema.orders.id, "o1"));
    const outcome = await editOrderLines(interleaved(db(), meanwhile, { atBatch: 4 }), "o1", { lines: [{ id: "l-robe", quantity: 2 }, { id: "l-chemise", quantity: 2 }] }, SYSTEM);
    expect(outcome).toEqual({ ok: false, reason: "cancelled" });
    expect(await stock()).toMatchObject({ robe: 10 });
  });

  it("a destination changed between the merchant's read and the write: the fee they chose was for the old one, so nothing is written", async () => {
    const { updateOrder } = await import("../../../../cod-shared/queries/orders");
    const meanwhile = () => updateOrder(db(), "o1", { address: "12 rue d'Oran" }, SYSTEM);
    const outcome = await editOrderLines(interleaved(db(), meanwhile, { atBatch: 4 }), "o1", { lines: asTheyAre(), deliveryFee: 900 }, SYSTEM, { updatedAt: T });
    expect(outcome).toEqual({ ok: false, reason: "changed" });
    expect(await order()).toMatchObject({ deliveryFee: 400 });
  });

  it("an edit that loses a race removes no line and moves no variant's stock", async () => {
    const first = () => editOrderLines(db(), "o1", { lines: [{ id: "l-robe", quantity: 3 }, { id: "l-chemise", quantity: 2 }] }, SYSTEM);
    const outcome = await editOrderLines(interleaved(db(), first, { atBatch: 4 }), "o1", { lines: [{ id: "l-robe", quantity: 3 }] }, SYSTEM);
    expect(outcome).toEqual({ ok: false, reason: "changed" });
    expect((await lines()).map((l) => l.id)).toEqual(["l-chemise", "l-robe"]);
    expect(await stock()).toMatchObject({ red: 5 });
  });

  it("the same edit sent five times at once moves the stock once", async () => {
    const edit = { lines: [{ id: "l-robe", quantity: 2 }, { id: "l-chemise", quantity: 2 }] };
    const outcomes = await Promise.all(Array.from({ length: 5 }, () => editOrderLines(db(), "o1", edit, SYSTEM)));
    expect(outcomes.filter((o) => o.ok && o.changed)).toHaveLength(1);
    expect(await stock()).toMatchObject({ robe: 9 });
    expect(await movements()).toHaveLength(1);
  });

  it("a cancel that read the lines before an edit added one is refused, and the next cancel puts every unit back", async () => {
    const addSac = () => editOrderLines(db(), "o1", { lines: [...asTheyAre(), { productId: "sac", quantity: 2 }] }, SYSTEM);
    expect(await updateOrderStatus(interleaved(db(), addSac), "o1", "cancelled", SYSTEM)).toEqual({ ok: false, reason: "changed" });
    expect(await order()).toMatchObject({ status: "confirmed" });
    expect(await stock()).toMatchObject({ sac: 1, red: 5, robe: 10 });

    expect(await updateOrderStatus(db(), "o1", "cancelled", SYSTEM)).toEqual({ ok: true });
    expect(await stock()).toMatchObject({ sac: 3, red: 7, robe: 11 });
  });

  it("an edit planned before a cancel writes nothing after it", async () => {
    const cancel = () => updateOrderStatus(db(), "o1", "cancelled", SYSTEM);
    const outcome = await editOrderLines(interleaved(db(), cancel, { atBatch: 4 }), "o1", { lines: [...asTheyAre(), { productId: "sac", quantity: 2 }] }, SYSTEM);
    expect(outcome).toEqual({ ok: false, reason: "cancelled" });
    expect(await stock()).toMatchObject({ sac: 3, red: 7, robe: 11 });
    expect((await lines()).map((l) => l.id)).toEqual(["l-chemise", "l-robe"]);
  });

  it("a deletion that read the lines before an edit added one puts back the added units too", async () => {
    const addSac = () => editOrderLines(db(), "o1", { lines: [...asTheyAre(), { productId: "sac", quantity: 2 }] }, SYSTEM);
    expect(await deleteOrder(interleaved(db(), addSac, { atBatch: 2 }), "o1", SYSTEM)).toEqual({ ok: true });
    expect(await stock()).toMatchObject({ sac: 3, red: 7, robe: 11 });
  });

  it("an edit planned before a handoff writes nothing once the order has a shipment", async () => {
    await db().update(schema.orders).set({ status: "ready" }).where(eq(schema.orders.id, "o1"));
    await db().insert(schema.deliveryCompanies).values({ id: "co", name: "Yalidine", nameAr: "-", code: "yalidine", provider: "yalidine", createdAt: T, updatedAt: T });
    const handOff = () => reserveCarrierShipment(db(), { orderId: "o1", companyId: "co", deliveryType: "home", stationCode: null, weight: null, isFragile: null, shippingCost: null, returnFee: null, createdBy: null });
    const outcome = await editOrderLines(interleaved(db(), handOff, { atBatch: 4 }), "o1", { lines: [{ id: "l-robe", quantity: 2 }, { id: "l-chemise", quantity: 2 }] }, SYSTEM);
    expect(outcome).toEqual({ ok: false, reason: "has_shipment" });
    expect(await db().select({ codAmount: schema.shipments.codAmount }).from(schema.shipments).all()).toEqual([{ codAmount: 7400 }]);
    expect(await stock()).toMatchObject({ robe: 10 });
  });

  it("a carrier handoff that read the order before an edit is refused: the carrier never gets the old amount", async () => {
    await db().update(schema.orders).set({ status: "ready" }).where(eq(schema.orders.id, "o1"));
    await db().insert(schema.deliveryCompanies).values({ id: "co", name: "Yalidine", nameAr: "-", code: "yalidine", provider: "yalidine", createdAt: T, updatedAt: T });
    await editOrderLines(db(), "o1", { lines: [{ id: "l-robe", quantity: 2 }, { id: "l-chemise", quantity: 2 }] }, SYSTEM);
    const reservation = { orderId: "o1", companyId: "co", deliveryType: "home" as const, stationCode: null, weight: null, isFragile: null, shippingCost: null, returnFee: null, createdBy: null };
    expect(await reserveCarrierShipment(db(), { ...reservation, readAt: T })).toEqual({ ok: false, reason: "order_changed" });
    expect(await db().select().from(schema.shipments).all()).toEqual([]);
    const fresh = await reserveCarrierShipment(db(), { ...reservation, readAt: (await order()).updatedAt });
    expect(fresh.ok).toBe(true);
    expect(await db().select({ codAmount: schema.shipments.codAmount }).from(schema.shipments).all()).toEqual([{ codAmount: 9400 }]);
  });
});

describe("a quote", () => {
  it("says what the edit would do, and writes nothing", async () => {
    const outcome = await quoteOrderLines(db(), "o1", { lines: [{ id: "l-robe", quantity: 1 }, { id: "l-chemise", variantId: "blue", quantity: 2 }], deliveryFee: 300 });
    if (!outcome.ok) throw new Error(JSON.stringify(outcome));
    expect(outcome.quote).toMatchObject({
      price: 7200,
      deliveryFee: 300,
      total: 7500,
      before: { price: 7000, couponDiscount: 0, deliveryFee: 400, total: 7400 },
      shortfalls: [{ productId: "chemise", variantId: "blue", delta: -2, available: 1 }],
      changed: true,
      deliveryQuote: null,
    });
    expect(outcome.quote.lines.map((l) => [l.id, l.change, l.lineTotal])).toEqual([
      ["l-robe", "kept", 2000],
      ["l-chemise", "changed", 5200],
    ]);
    expect(await order()).toMatchObject({ price: 7000, updatedAt: T });
    expect(await movements()).toEqual([]);
  });
});
