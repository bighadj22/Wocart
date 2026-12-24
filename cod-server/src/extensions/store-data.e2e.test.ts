/**
 * The products, customers, reviews and shipments an extension reads, on real
 * D1: with their scope only, without what the merchant keeps to themself, and
 * a page at a time on an index.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestD1, type TestD1 } from "@/test-utils/d1";
import { staff } from "@/test-utils/events";
import { values } from "@/test-utils/extensions";
import { getDb } from "@/db";
import * as schema from "@/db/schema";
import type { Env } from "@/types/env";
import { defineExtension } from "../../../cod-shared/extensions/passport";
import { customerTotals } from "../../../cod-shared/queries/customers";
import { createOrder } from "../../../cod-shared/queries/orders";
import { SCOPES, type Scope } from "../../../cod-shared/rbac/scopes";
import type { ExtensionData } from "../../../wocart-extension/src/data";
import { extensionContext } from "./context";
import { eq } from "drizzle-orm";
import { extensionData, type DataAuthor, type ExtensionDataError } from "./data";

let d1: TestD1;
const T = (minute: number) => `2026-12-08T10:${String(minute).padStart(2, "0")}:00.000Z`;
const words = (text: string) => ({ ar: text, en: text, fr: text });
const BY: DataAuthor = { author: { actor: { kind: "system", id: null, name: null }, origin: "schedule", extension: "loyalty" }, member: null };
const ENV = () => ({ DB: d1.raw, BETTER_AUTH_URL: "https://admin.shop.dz", WORKER_SELF_URL: "https://api.shop.dz", MEDIA_DELIVERY: "direct", MEDIA_ORIGIN: "https://media.shop.dz" }) as unknown as Env;
const ALL = [SCOPES.PRODUCTS_READ, SCOPES.CUSTOMERS_READ, SCOPES.REVIEWS_READ, SCOPES.ORDERS_READ] as Scope[];
const passport = (scopes: Scope[]) => defineExtension({ key: "loyalty", name: "Loyalty", version: "1.0.0", publisher: "Test", platform: ">=10.0.0", about: words("Points"), permissions: {}, scopes });
const data = async (scopes: Scope[] = ALL): Promise<ExtensionData> => (await extensionContext({ values: values(), passport: passport(scopes), env: ENV(), origin: "schedule", member: null })).data ?? {};
const code = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    return (error as ExtensionDataError).code ?? String(error);
  }
  return "resolved";
};
/** Every id of a list, two at a time, so a page that repeats or skips a row shows. */
async function walk(list: (page: { limit: number; cursor: string | null }) => Promise<{ items: { id: string }[]; cursor: string | null }>) {
  const seen: string[] = [];
  let cursor: string | null = null;
  do {
    const page = await list({ limit: 2, cursor });
    expect(page.items.length).toBeLessThanOrEqual(2);
    seen.push(...page.items.map((item) => item.id));
    cursor = page.cursor;
  } while (cursor);
  return seen;
}

beforeAll(async () => {
  d1 = await createTestD1();
  const { db, raw } = d1;
  await raw.prepare("INSERT INTO stores (id, name, created_at, updated_at) VALUES ('s1', 'Maison', ?1, ?1)").bind(T(0)).run();
  await db.insert(schema.customers).values([
    { id: "c1", name: "Karim", phone: "0551234567", phone2: "0661234567", email: "karim@mail.dz", wilaya: "Alger", wilayaId: 16, communeId: "c-16-001", address: "12 rue Didouche", createdAt: T(1) },
    { id: "c2", name: "Lina", phone: "0661112233", wilaya: "Oran", createdAt: T(2) },
    { id: "c3", name: "Omar", phone: "0771112233", wilaya: "Oran", createdAt: T(2) },
  ]);
  const product = { price: 2500, inventory: 50, lowStockThreshold: 3, trackInventory: true, visibility: true, showInStore: true, createdAt: T(0), updatedAt: T(1) };
  await db.insert(schema.products).values([
    { ...product, id: "robe", name: "Robe", handle: "robe", sku: "ROBE", hasVariants: false, compareAtPrice: 3000, costPrice: 987654, tags: JSON.stringify(["été", "soldes"]), status: "ACTIVE" },
    { ...product, id: "tshirt", name: "T-shirt", handle: "tshirt", sku: "TS", hasVariants: true, status: "ACTIVE", showInStore: false },
    { ...product, id: "digital", name: "Service", handle: "service", sku: "SV", hasVariants: false, trackInventory: false, status: "DRAFT" },
    { ...product, id: "old", name: "Old", handle: "old", sku: "OLD", hasVariants: false, status: "ARCHIVED" },
  ]);
  await db.insert(schema.productVariants).values([
    { id: "v-m", productId: "tshirt", variations: JSON.stringify({ Color: "Red", Size: "M" }), price: 1200, compareAtPrice: 1500, sku: "TS-M", inventory: 4, lowStockThreshold: 2, position: 2, costPrice: 987654, createdAt: T(0), updatedAt: T(0) },
    { id: "v-s", productId: "tshirt", variations: JSON.stringify({ Color: "Red", Size: "S" }), price: 1100, sku: "TS-S", inventory: 0, active: false, position: 1, createdAt: T(0), updatedAt: T(0) },
  ]);
  await db.insert(schema.productImages).values([
    { id: "i0", productId: "robe", type: 2, mediaKey: "products/film", position: 1, createdAt: T(0), updatedAt: T(0) },
    { id: "i2", productId: "robe", mediaKey: "products/back", position: 3, createdAt: T(0), updatedAt: T(0) },
    { id: "i1", productId: "robe", mediaKey: "products/front", width: 800, height: 1000, position: 2, createdAt: T(0), updatedAt: T(0) },
  ]);
  for (const [id, minute, customerId] of [["o1", 1, "c1"], ["o2", 2, "c1"], ["o3", 3, "c1"], ["o4", 3, "c2"]] as const) {
    await createOrder(
      db,
      { id, orderNumber: `ORD-${id}`, customerId, customerName: "Karim", phone: "0551234567", wilayaId: 16, communeId: "c-16-001", address: "12 rue Didouche", price: 5000, deliveryFee: 400, codAmount: 5400, createdAt: T(minute), updatedAt: T(minute) },
      [{ id: `${id}-l1`, orderId: id, productId: "robe", productName: "Robe", quantity: 2, pricePerUnit: 2500, lineTotal: 5000, createdAt: T(minute) }],
      staff("u-samira", "Samira"),
    );
  }
  await raw.prepare("UPDATE order_products SET returned_quantity = 1 WHERE order_id = 'o1'").run();
  await db.insert(schema.deliveryCompanies).values({ id: "co", name: "Yalidine", nameAr: "-", code: "yalidine", provider: "yalidine", createdAt: T(0), updatedAt: T(0) });
  await db.insert(schema.shipments).values([
    { id: "sh1", orderId: "o1", kind: "carrier", companyId: "co", handoffState: "accepted", deliveryType: "home", codAmount: 5400, revision: "rev-1", carrierParcelId: "p-yal-1", trackingNumber: "yal-1", deliveredAt: T(9), createdAt: T(5), updatedAt: T(9) },
    { id: "sh2", orderId: "o2", kind: "carrier", companyId: "co", handoffState: "accepted", deliveryType: "home", codAmount: 5400, revision: "rev-1", carrierParcelId: "p-yal-2", trackingNumber: "yal-2", createdAt: T(5), updatedAt: T(5) },
  ] as never);
  await db.insert(schema.reviews).values(
    ([["r1", "robe", 1, "approved"], ["r2", "robe", 2, "approved"], ["r3", "tshirt", 2, "approved"], ["r4", "robe", 4, "pending"], ["r5", "robe", 5, "rejected"], ["r6", "robe", 6, "processing"], ["r7", "robe", 7, "approved"]] as const).map(([id, productId, minute, status]) => ({
      id, storeId: "s1", productId, customerName: "Karim", rating: 5, body: `Body ${id}`, status, createdAt: T(minute), updatedAt: T(minute),
    })),
  );
}, 120_000);

afterAll(async () => {
  await d1?.dispose();
});

describe("products an extension reads", () => {
  it("come as the merchant sells them", async () => {
    const { products } = await data();
    expect(await products!.get("robe")).toEqual({
      id: "robe", name: "Robe", handle: "robe", status: "active", inStore: true,
      price: { amount: "2500.00", currency: "DZD" }, compareAtPrice: { amount: "3000.00", currency: "DZD" },
      sku: "ROBE", inventory: 42, lowStockThreshold: 3,
      image: expect.objectContaining({ url: expect.stringContaining("https://media.shop.dz/products/front"), width: 800, height: 1000 }),
      tags: ["été", "soldes"], variants: [], createdAt: T(0), updatedAt: T(3),
    });
    expect(await products!.get("missing")).toBeNull();
  });

  it("carry each variant's own price and stock, in the merchant's order", async () => {
    const shirt = (await (await data()).products!.get("tshirt"))!;
    expect(shirt).toMatchObject({ inStore: false, sku: null, inventory: null, image: null, tags: [] });
    expect(shirt.variants).toEqual([
      { id: "v-s", options: { Color: "Red", Size: "S" }, label: "Red / S", sku: "TS-S", price: { amount: "1100.00", currency: "DZD" }, compareAtPrice: null, inventory: 0, lowStockThreshold: 5, active: false },
      { id: "v-m", options: { Color: "Red", Size: "M" }, label: "Red / M", sku: "TS-M", price: { amount: "1200.00", currency: "DZD" }, compareAtPrice: { amount: "1500.00", currency: "DZD" }, inventory: 4, lowStockThreshold: 2, active: true },
    ]);
  });

  it("give no stock the store does not count, and never what a product costs", async () => {
    const { products } = await data();
    expect(await products!.get("digital")).toMatchObject({ status: "draft", inStore: false, inventory: null });
    const all = JSON.stringify(await products!.list());
    expect(all).not.toContain("987654");
    expect(all.toLowerCase()).not.toContain("cost");
  });

  it("are each listed once, a page at a time, by status when asked", async () => {
    const { products } = await data();
    expect(await walk((page) => products!.list(page))).toEqual(["digital", "old", "robe", "tshirt"]);
    expect(await walk((page) => products!.list({ ...page, status: "active" }))).toEqual(["robe", "tshirt"]);
    expect((await products!.list({ status: "archived" })).items.map((item) => item.id)).toEqual(["old"]);
    expect(await code(products!.list({ status: "ACTIVE" as never }))).toBe("INVALID_QUERY");
  });
});

describe("customers an extension reads", () => {
  it("come with their orders and what they paid for, as the dashboard counts it", async () => {
    const { customers } = await data();
    const karim = await customers!.get("c1");
    expect(karim).toEqual({
      id: "c1", name: "Karim", phone: "0551234567", otherPhone: "0661234567", email: "karim@mail.dz",
      wilaya: expect.objectContaining({ id: 16 }), commune: expect.objectContaining({ id: "c-16-001" }), address: "12 rue Didouche",
      orders: { placed: 3, delivered: 1, lastAt: T(3) }, spent: { amount: "2500.00", currency: "DZD" }, createdAt: T(1),
    });
    const shown = await d1.db.select(customerTotals).from(schema.customers).where(eq(schema.customers.id, "c1")).get();
    expect(shown).toEqual({ totalOrders: 3, totalSpent: 2500, lastOrderAt: T(3) });
    expect(await customers!.get("c3")).toMatchObject({ wilaya: null, commune: null, address: null, email: null, orders: { placed: 0, delivered: 0, lastAt: null }, spent: { amount: "0.00", currency: "DZD" } });
  });

  it("are found by their phone however it is typed, and only by the whole of it", async () => {
    const { customers } = await data();
    for (const phone of ["0551234567", "+213 551 23 45 67", " 0551-234-567 "]) expect((await customers!.byPhone(phone))?.id, phone).toBe("c1");
    for (const phone of ["055", "%", "", "0550000000"]) expect(await customers!.byPhone(phone), phone).toBeNull();
    for (const phone of [5, null, "0".repeat(41)]) expect(await code(customers!.byPhone(phone as never))).toBe("INVALID_QUERY");
  });

  it("are listed newest first, those who joined together each once", async () => {
    const { customers } = await data();
    expect(await walk((page) => customers!.list(page))).toEqual(["c3", "c2", "c1"]);
    expect(await walk((page) => customers!.list({ ...page, limit: 1 })), "a page that ends between two who joined together").toEqual(["c3", "c2", "c1"]);
  });
});

describe("reviews an extension reads", () => {
  it("are the approved ones, newest first, of one product when asked", async () => {
    const { reviews } = await data();
    expect(await walk((page) => reviews!.list(page))).toEqual(["r7", "r3", "r2", "r1"]);
    expect(await walk((page) => reviews!.list({ ...page, productId: "robe" }))).toEqual(["r7", "r2", "r1"]);
    expect((await reviews!.list({ status: "pending" })).items).toEqual([expect.objectContaining({ id: "r4", status: "pending", product: { id: "robe", name: "Robe" } })]);
  });

  it("leave out what is rejected or still being prepared", async () => {
    const { reviews } = await data();
    expect(await reviews!.get("r1")).toMatchObject({ id: "r1", rating: 5, body: "Body r1" });
    for (const id of ["r5", "r6", "missing"]) expect(await reviews!.get(id), id).toBeNull();
    for (const status of ["rejected", "processing"]) expect(await code(reviews!.list({ status: status as never }))).toBe("INVALID_QUERY");
  });
});

describe("a customer's orders and an order's shipment", () => {
  it("are read by the customer, and by the order", async () => {
    const { orders } = await data();
    expect(await walk((page) => orders!.list({ ...page, customerId: "c1" }))).toEqual(["o3", "o2", "o1"]);
    expect((await orders!.list({ customerId: "nobody" })).items).toEqual([]);
    expect(await orders!.shipment("o1")).toMatchObject({ id: "sh1", trackingNumber: "yal-1" });
    expect(await orders!.shipment("o3")).toBeNull();
  });
});

describe("many records in one read", () => {
  it("are the ones asked for, each under its id, as one read of each gives it", async () => {
    const { products, customers, orders } = await data();
    const shown = await products!.getMany(["robe", "missing", "tshirt", "robe"]);
    expect([...shown.keys()].sort()).toEqual(["robe", "tshirt"]);
    expect(shown.get("tshirt")).toEqual(await products!.get("tshirt"));
    expect(await customers!.getMany(["c2", "c1"])).toEqual(new Map([["c1", await customers!.get("c1")], ["c2", await customers!.get("c2")]]));
    expect(await orders!.getMany(["o1", "o4"])).toEqual(new Map([["o1", await orders!.get("o1")], ["o4", await orders!.get("o4")]]));
    expect(await orders!.shipments(["o1", "o2", "o3"])).toEqual(new Map([["o1", await orders!.shipment("o1")], ["o2", await orders!.shipment("o2")]]));
  });

  it("are up to a hundred, whatever their ids hold, and none when none is asked for", async () => {
    const { products, customers, orders } = await data();
    const hundred = Array.from({ length: 99 }, (_, i) => `it's "${i}"`);
    for (const read of [products!.getMany, customers!.getMany, orders!.getMany, orders!.shipments]) {
      expect(await read([])).toEqual(new Map());
      expect((await read(hundred)).size).toBe(0);
      expect(await code(read([...hundred, "a", "b"]))).toBe("INVALID_QUERY");
      expect(await code(read("o1" as never))).toBe("INVALID_QUERY");
      expect(await code(read(["o1", 5 as never]))).toBe("INVALID_ID");
    }
    expect((await orders!.getMany([...hundred, "o1"])).size).toBe(1);
  });
});

describe("what an extension may read", () => {
  it("is only what its scopes open", async () => {
    expect(Object.keys(await data([SCOPES.PRODUCTS_READ]))).toEqual(["products"]);
    expect(Object.keys(await data([SCOPES.CUSTOMERS_READ]))).toEqual(["customers"]);
    expect(Object.keys(await data([SCOPES.REVIEWS_READ]))).toEqual(["reviews"]);
    expect(Object.keys(await data([SCOPES.ORDERS_READ]))).toEqual(["orders"]);
    expect(await data([])).toEqual({});
  });

  it("is never more than the member who asks may read", async () => {
    const member = { id: "u1", name: "Amina", email: "a@shop.dz", role: "staff" as const, scopes: [SCOPES.PRODUCTS_READ] as string[] };
    const context = await extensionContext({ values: values(), passport: passport(ALL), env: ENV(), origin: "dashboard", member });
    expect(Object.keys(context.data!)).toEqual(["products"]);
  });

  it("is refused with a query, an id or a cursor that is not one", async () => {
    const { products, customers, reviews, orders } = await data();
    for (const area of [products!, customers!, reviews!]) {
      for (const id of ["", "x".repeat(129), 7]) expect(await code(area.get(id as never))).toBe("INVALID_ID");
      for (const limit of [0, 101, 1.5]) expect(await code(area.list({ limit }))).toBe("INVALID_QUERY");
      expect(await code(area.list(null as never))).toBe("INVALID_QUERY");
      expect(await code(area.list({ cursor: "nope" }))).toBe("INVALID_CURSOR");
    }
    expect(await code(reviews!.list({ productId: "" }))).toBe("INVALID_ID");
    expect(await code(orders!.list({ customerId: 5 as never }))).toBe("INVALID_ID");
    expect(await code(orders!.shipment(""))).toBe("INVALID_ID");
  });

  it("is read on an index: no table is scanned, and a page never sorts the table it lists", async () => {
    const sent = new Map<string, unknown[]>();
    const spy = new Proxy(d1.raw, {
      get(target, property) {
        if (property === "prepare") return (sql: string) => {
          const statement = target.prepare(sql);
          return new Proxy(statement, {
            get(inner, name) {
              if (name === "bind") return (...binds: unknown[]) => (sent.set(sql, binds), inner.bind(...binds));
              const value = Reflect.get(inner, name);
              return typeof value === "function" ? value.bind(inner) : value;
            },
          });
        };
        const value = Reflect.get(target, property);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    const { products, customers, reviews, orders } = extensionData(getDb(spy), new Set(ALL), BY, { delivery: { kind: "direct", origin: "https://media.shop.dz" } } as never);
    await products!.get("robe");
    await products!.list({ limit: 1, cursor: (await products!.list({ limit: 1 })).cursor });
    await customers!.get("c1");
    await customers!.byPhone("0551234567");
    await customers!.list({ limit: 1, cursor: (await customers!.list({ limit: 1 })).cursor });
    await reviews!.get("r1");
    await reviews!.list({ limit: 1, cursor: (await reviews!.list({ limit: 1 })).cursor });
    await reviews!.list({ limit: 1, productId: "robe" });
    await orders!.list({ limit: 1, customerId: "c1" });
    await orders!.shipment("o1");
    await products!.getMany(["robe", "tshirt"]);
    await customers!.getMany(["c1"]);
    await orders!.getMany(["o1"]);
    await orders!.shipments(["o1"]);
    expect(sent.size).toBe(17);
    for (const [sql, binds] of sent) {
      const { results } = await d1.raw.prepare(`EXPLAIN QUERY PLAN ${sql}`).bind(...binds).all<{ parent: number; detail: string }>();
      for (const { parent, detail } of results) {
        expect(detail, sql).not.toMatch(/^SCAN (?!.*USING (COVERING )?INDEX)(?!.*VIRTUAL TABLE)(?!\(subquery)(?!CONSTANT)/);
        if (parent === 0) expect(detail, sql).not.toMatch(/TEMP B-TREE FOR ORDER BY/);
      }
    }
  });
});
