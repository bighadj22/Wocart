/**
 * An order the stock cannot cover, on real D1: the refusal names what is
 * short, nothing is saved for it, and a stock that moves at the last moment
 * never oversells.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createTestD1, type TestD1 } from "@/test-utils/d1";
import { ADMIN, apiAs } from "@/test-utils/api";
import { SYSTEM } from "@/test-utils/events";
import * as schema from "@/db/schema";
import { createOrder } from "../../../../cod-shared/queries/orders";
import { OrderStockError, stockShortfalls } from "../../../../cod-shared/queries/order-stock";
import orders from "./routes";

let d1: TestD1;
const T = "2026-10-01T00:00:00.000Z";
const api = () => apiAs(d1, ADMIN, { "/api/orders": orders });

beforeAll(async () => {
  d1 = await createTestD1();
}, 120_000);
afterAll(async () => d1?.dispose());

beforeEach(async () => {
  await d1.raw.batch(["business_events", "order_products", "stock_movements", "order_attribution", "orders", "customers", "product_variants", "products", "activity_logs"].map((table) => d1.raw.prepare(`DELETE FROM ${table}`)));
  const product = (id: string, inventory: number, trackInventory = true) => ({ id, name: id.toUpperCase(), handle: id, price: 1000, status: "ACTIVE" as const, trackInventory, inventory, createdAt: T, updatedAt: T });
  await d1.db.insert(schema.products).values([product("sac", 3), product("robe", 50), product("free", 0, false)]);
  await d1.db.insert(schema.productVariants).values([
    { id: "robe-m", productId: "robe", sku: "ROBE-M", variations: '{"Size":"M"}', price: 1000, inventory: 2, active: true, createdAt: T, updatedAt: T },
    { id: "free-m", productId: "free", sku: "FREE-M", variations: '{"Size":"M"}', price: 1000, inventory: 0, active: true, createdAt: T, updatedAt: T },
  ] as never);
});

const line = (productId: string, quantity: number, variantId?: string) => ({ productId, productName: productId.toUpperCase(), variantId, quantity, pricePerUnit: 1000, lineTotal: quantity * 1000 });
const place = (...products: ReturnType<typeof line>[]) =>
  api().post("/api/orders", { customerId: "new", customerName: "Amel", phone: "0551234567", wilayaId: 16, communeId: "c-16-001", address: "Rue 1", deliveryFee: 0, orderType: "offline", price: products.reduce((total, one) => total + one.lineTotal, 0), products });
const count = async (table: string) => (await d1.raw.prepare(`SELECT count(*) AS n FROM ${table}`).first<{ n: number }>())!.n;
const stockOfSac = async () => (await d1.db.select().from(schema.products).where(eq(schema.products.id, "sac")).get())!.inventory;

const orderRow = (id: string) => ({ id, orderNumber: `N-${id}`, customerId: "amel", customerName: "Amel", phone: "0551234567", price: 1000, deliveryType: "home" as const, deliveryFee: 0, codAmount: 1000, createdAt: T, updatedAt: T });
const rowsOf = (orderId: string, quantity: number) => [{ id: `line-${orderId}`, orderId, productId: "sac", productName: "SAC", quantity, pricePerUnit: 1000, lineTotal: quantity * 1000, createdAt: T }];

describe("an order the stock cannot cover", () => {
  it("is refused naming every product that is short, and leaves nothing behind", async () => {
    const { status, body } = await place(line("sac", 4), line("robe", 3, "robe-m"), line("free", 9));
    expect(status).toBe(422);
    expect(body).toMatchObject({ code: "INSUFFICIENT_STOCK" });
    expect(body.error).toBe("Not enough stock: SAC (4 asked, 3 in stock), ROBE (3 asked, 2 in stock)");
    expect(body.context.shortfalls).toEqual([
      { productId: "sac", variantId: null, delta: -4, available: 3 },
      { productId: "robe", variantId: "robe-m", delta: -3, available: 2 },
    ]);
    expect([await count("orders"), await count("customers"), await count("stock_movements"), await count("activity_logs")]).toEqual([0, 0, 0, 0]);
    expect(await stockOfSac()).toBe(3);
  });

  it("counts two lines of the same product together", async () => {
    expect((await place(line("sac", 2), line("sac", 2))).body.context.shortfalls).toEqual([{ productId: "sac", variantId: null, delta: -4, available: 3 }]);
  });

  it("the last units can be ordered, and an uncounted product always", async () => {
    expect((await place(line("sac", 3), line("robe", 2, "robe-m"), line("free", 9), line("free", 9, "free-m"))).status).toBe(201);
    expect(await stockOfSac()).toBe(0);
  });

  it("a variant that is not the product's, or is gone, has no stock", async () => {
    expect(await stockShortfalls(d1.db, [line("robe", 1, "gone"), line("sac", 1, "robe-m")])).toEqual([
      { productId: "robe", variantId: "gone", delta: -1, available: 0 },
      { productId: "sac", variantId: "robe-m", delta: -1, available: 0 },
    ]);
  });
});

describe("stock that moves while the order is saved", () => {
  beforeEach(async () => void (await d1.db.insert(schema.customers).values({ id: "amel", name: "Amel", phone: "0551234567", wilaya: "Alger", createdAt: T })));

  it("someone took the last ones: refused by the write itself, nothing saved", async () => {
    const refused = await createOrder(d1.db, orderRow("o1"), rowsOf("o1", 4), SYSTEM).catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(OrderStockError);
    expect((refused as OrderStockError).shortfalls).toEqual([{ productId: "sac", variantId: null, delta: -4, available: 3 }]);
    expect([await count("orders"), await count("stock_movements"), await stockOfSac()]).toEqual([0, 0, 3]);
  });

  /** The database, whose first `refusals` writes find the stock short. */
  const shortAtFirst = (refusals: number) => {
    let writes = 0;
    const db = new Proxy(d1.db, {
      get: (target, key) => {
        if (key !== "batch") return Reflect.get(target, key);
        return async (statements: never) => {
          writes += 1;
          if (writes <= refusals) throw new Error("D1_ERROR: NOT NULL constraint failed: stock_movements.qty_before: SQLITE_CONSTRAINT");
          return target.batch(statements);
        };
      },
    });
    return { db, writes: () => writes };
  };

  it("it was short, then units came back: the order is saved after all", async () => {
    const { db, writes } = shortAtFirst(1);
    await createOrder(db, orderRow("o2"), rowsOf("o2", 2), SYSTEM);
    expect([writes(), await count("orders"), await stockOfSac()]).toEqual([2, 1, 1]);
  });

  it("gives up after a few tries rather than trying forever", async () => {
    const { db, writes } = shortAtFirst(Infinity);
    const refused = await createOrder(db, orderRow("o3"), rowsOf("o3", 2), SYSTEM).catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(OrderStockError);
    expect((refused as Error).message).toContain("try again");
    expect(writes()).toBeLessThan(10);
  });
});
