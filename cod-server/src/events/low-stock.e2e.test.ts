/**
 * `stock.low` on real D1, through every writer that takes stock for an order:
 * the store's checkout, a member's order and an edit of its products. It is
 * said once, when an order takes a product to its low stock level or to none,
 * and in the same batch as the order, so a refused one says nothing.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTestD1, type TestD1 } from "@/test-utils/d1";
import { eventsOf, staff } from "@/test-utils/events";
import * as schema from "@/db/schema";
import { editOrderLines } from "../../../cod-shared/queries/order-lines";
import { createOrder } from "../../../cod-shared/queries/orders";
import { createStoreOrder } from "../../../cod-shared/queries/store";

const T = "2026-12-01T08:00:00.000Z";
const NADIA = staff("u1", "Nadia");
let d1: TestD1;

beforeAll(async () => {
  d1 = await createTestD1();
}, 120_000);
afterAll(async () => d1?.dispose());

beforeEach(async () => {
  for (const table of [schema.businessEvents, schema.stockMovements, schema.orderProducts, schema.orders, schema.productVariants, schema.products, schema.customers]) await d1.db.delete(table);
  await d1.db.insert(schema.customers).values({ id: "c1", name: "Amina", phone: "0551234567", wilaya: "Alger", createdAt: T });
  const product = { status: "ACTIVE" as const, visibility: true, showInStore: true, trackInventory: true, hasVariants: false, price: 1000, lowStockThreshold: 3, createdAt: T, updatedAt: T };
  await d1.db.insert(schema.products).values([
    { ...product, id: "robe", name: "Robe", handle: "robe", sku: "ROBE", inventory: 6 },
    { ...product, id: "sac", name: "Sac", handle: "sac", inventory: 3 },
    { ...product, id: "free", name: "Gravure", handle: "free", inventory: 0, trackInventory: false },
    { ...product, id: "chemise", name: "Chemise", handle: "chemise", inventory: 0, hasVariants: true, lowStockThreshold: 99 },
  ]);
  const variant = { productId: "chemise", price: 1000, isDefault: false, active: true, createdAt: T, updatedAt: T };
  await d1.db.insert(schema.productVariants).values([
    { ...variant, id: "red", variations: JSON.stringify({ Couleur: "Rouge" }), sku: "CH-R", inventory: 5, lowStockThreshold: 2, position: 0 },
    { ...variant, id: "blue", variations: JSON.stringify({ Couleur: "Bleu" }), sku: "CH-B", inventory: 5, lowStockThreshold: 2, position: 1 },
  ]);
});

const line = (productId: string, quantity: number, variant?: { variantId: string; variantLabel: string; sku: string }) => ({ productId, productName: { robe: "Robe", sac: "Sac", free: "Gravure", chemise: "Chemise" }[productId]!, quantity, pricePerUnit: 1000, lineTotal: 1000 * quantity, ...(productId === "robe" ? { sku: "ROBE" } : {}), ...variant });
const RED = { variantId: "red", variantLabel: "Rouge", sku: "CH-R" };
const BLUE = { variantId: "blue", variantLabel: "Bleu", sku: "CH-B" };

let made = 0;
const order = (...lines: ReturnType<typeof line>[]) => orderAt(new Date(Date.parse(T) + (made + 1) * 1000).toISOString(), ...lines);
async function orderAt(createdAt: string, ...lines: ReturnType<typeof line>[]) {
  const id = `o${++made}`;
  await createOrder(d1.db, { id, orderNumber: `ORD-${id}`, customerId: "c1", customerName: "Amina", phone: "0551234567", price: 1000, deliveryFee: 0, codAmount: 1000, createdAt, updatedAt: createdAt } as never, lines.map((each, i) => ({ ...each, id: `${id}-${i}`, orderId: id, createdAt })) as never, NADIA);
  return id;
}
const low = async (id: string) => (await eventsOf(d1.db, id)).flatMap((event) => (event.type === "stock.low" ? [event] : []));
const said = async (id: string) => (await low(id)).map(({ data: { stock } }) => [stock.variantId ?? stock.productId, stock.inventory]);

describe("an order made by a member", () => {
  it("says it when it takes a product to its low stock level, and never again until it is sold out", async () => {
    expect(await said(await order(line("robe", 2)))).toEqual([]);
    expect(await said(await order(line("robe", 1)))).toEqual([["robe", 3]]);
    expect(await said(await order(line("robe", 1)))).toEqual([]);
    expect(await said(await order(line("robe", 2)))).toEqual([["robe", 0]]);
  });

  it("says once that a product went from plenty to none", async () => {
    expect(await said(await order(line("robe", 6)))).toEqual([["robe", 0]]);
  });

  it("carries the product as it was sold, who made the order, and the order", async () => {
    const id = await order(line("robe", 4));
    const [event] = await low(id);
    expect(event).toMatchObject({ subjectType: "stock", subjectId: "robe", orderId: id, actorId: "u1", actorName: "Nadia", origin: "dashboard", data: { order: { id, number: `ORD-${id}` } } });
    expect(event!.data.stock).toEqual({ productId: "robe", variantId: null, name: "Robe", variantLabel: null, sku: "ROBE", inventory: 2, lowStockThreshold: 3 });
  });

  it("goes by each variant's own level, whatever its product's is", async () => {
    expect(await said(await order(line("chemise", 2, RED)))).toEqual([]);
    const id = await order(line("chemise", 1, RED), line("chemise", 4, BLUE));
    expect((await said(id)).sort()).toEqual([["blue", 1], ["red", 2]]);
    const blue = (await low(id)).find((event) => event.subjectId === "blue")!;
    expect(blue.data.stock).toEqual({ productId: "chemise", variantId: "blue", name: "Chemise", variantLabel: "Bleu", sku: "CH-B", inventory: 1, lowStockThreshold: 2 });
    expect(new Set((await low(id)).map((event) => event.id)).size).toBe(2);
    expect(blue.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it("says one thing for a product on two of its lines", async () => {
    expect(await said(await order(line("robe", 2), line("robe", 2)))).toEqual([["robe", 2]]);
  });

  it("tells apart two orders made in the same instant", async () => {
    expect(await said(await orderAt(T, line("robe", 3)))).toEqual([["robe", 3]]);
    expect(await said(await orderAt(T, line("robe", 1)))).toEqual([]);
  });

  it("says nothing of a product whose stock is not counted", async () => {
    expect(await said(await order(line("free", 5)))).toEqual([]);
  });

  it("refused for want of stock, says nothing at all", async () => {
    await expect(order(line("robe", 4), line("sac", 9))).rejects.toThrow();
    expect(await d1.db.select().from(schema.businessEvents)).toEqual([]);
  });
});

describe("an order from the store", () => {
  it("says it as the shopper's", async () => {
    const placed = await createStoreOrder(d1.db, { customerId: "c1", customerName: "Amina", phone: "0551234567", wilayaId: 16, communeId: "c-16-001", deliveryType: "home", deliveryFee: 0, productId: "robe", productName: "Robe", quantity: 3, pricePerUnit: 1000 } as never);
    const id = (await d1.db.select({ id: schema.orders.id }).from(schema.orders).get())!.id;
    expect(placed).toBeTruthy();
    expect(await said(id)).toEqual([["robe", 3]]);
    expect((await low(id))[0]).toMatchObject({ actorKind: "shopper", actorId: null, origin: "storefront" });
  });
});

describe("an edited order", () => {
  it("says it for what the edit took, and nothing for what it gave back", async () => {
    const id = await order(line("robe", 1), line("chemise", 4, RED));
    expect(await said(id)).toEqual([["red", 1]]);
    await d1.db.delete(schema.businessEvents);
    const outcome = await editOrderLines(d1.db, id, { lines: [{ id: `${id}-0`, quantity: 3 }, { id: `${id}-1`, variantId: "red", quantity: 1 }] }, NADIA);
    expect(outcome).toMatchObject({ ok: true, changed: true });
    expect(await said(id)).toEqual([["robe", 3]]);
  });

  it("says nothing when the edit is not made", async () => {
    const id = await order(line("robe", 1));
    await d1.db.delete(schema.businessEvents);
    await d1.raw.prepare("UPDATE orders SET status = 'cancelled' WHERE id = ?").bind(id).run();
    expect(await editOrderLines(d1.db, id, { lines: [{ id: `${id}-0`, quantity: 5 }] }, NADIA)).toMatchObject({ ok: false });
    expect(await said(id)).toEqual([]);
  });
});
