/**
 * What a file of the store's orders and customers is made of, on a real D1:
 * every row its list leaves, once, whatever is added meanwhile, each order
 * with what it sold, and a trace of who took it.
 */
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as schema from "@/db/schema";
import { ADMIN, apiAs, staff } from "@/test-utils/api";
import { createTestD1, type TestD1 } from "@/test-utils/d1";
import { plansOf } from "@/test-utils/plans";
import { EXPORT_PAGE, exportCustomers, exportOrders } from "../../../../cod-shared/queries/exports";
import customersRouter from "../customers/routes";
import ordersRouter from "./routes";

let d1: TestD1;
const at = (minute: number) => new Date(Date.UTC(2026, 10, 5, 10, minute)).toISOString();
const get = (path: string, user = ADMIN) => apiAs(d1, user, { "/api/orders": ordersRouter, "/api/customers": customersRouter }).get(path);
const logs = async () => (await d1.db.select().from(schema.activityLogs)).map((row) => [row.action, row.actorId, row.entityType, JSON.parse(row.metadata!)]);

/** `count` rows at once, five to a minute, so that ties are everywhere. */
const many = (from: number, count: number) => JSON.stringify(Array.from({ length: count }, (_, n) => ({ n: String(from + n).padStart(4, "0"), at: at(Math.floor((from + n) / 5)) })));
const customers = (from: number, count: number) =>
  d1.raw.prepare("INSERT INTO customers (id, name, phone, wilaya, wilaya_id, created_at) SELECT 'c' || (value->>'n'), 'Customer ' || (value->>'n'), '055500' || (value->>'n'), 'Alger', 16, value->>'at' FROM json_each(?)").bind(many(from, count)).run();
const orders = (from: number, count: number, more = "'new'") =>
  d1.raw
    .prepare(`INSERT INTO orders (id, order_number, customer_id, customer_name, phone, price, delivery_fee, status, created_at, updated_at) SELECT 'o' || (value->>'n'), 'ORD-' || (value->>'n'), 'c0000', 'Karim', '0555000000', 1000, 400, ${more}, value->>'at', value->>'at' FROM json_each(?)`)
    .bind(many(from, count))
    .run();
const line = (id: string, orderId: string, more: Partial<typeof schema.orderProducts.$inferInsert> = {}) =>
  d1.db.insert(schema.orderProducts).values({ id, orderId, productName: "Robe", quantity: 1, pricePerUnit: 1000, lineTotal: 1000, createdAt: at(0), ...more });

/** Every page of an export, with something done after each. */
async function every(path: string, between: (page: number) => Promise<unknown> = async () => {}) {
  const pages: Array<{ data: any[]; total: number | null }> = [];
  for (let cursor: string | null = ""; cursor !== null; ) {
    const { status, body }: { status: number; body: any } = await get(`${path}${cursor && `${path.includes("?") ? "&" : "?"}cursor=${encodeURIComponent(cursor)}`}`);
    expect(status).toBe(200);
    pages.push(body);
    await between(pages.length);
    cursor = body.nextCursor;
  }
  return { rows: pages.flatMap((page) => page.data), sizes: pages.map((page) => page.data.length), totals: pages.map((page) => page.total) };
}

beforeAll(async () => void (d1 = await createTestD1()), 120_000);
afterAll(async () => d1?.dispose());
beforeEach(async () => {
  for (const table of [schema.activityLogs, schema.shipments, schema.orderProducts, schema.orders, schema.customers, schema.drivers]) await d1.db.delete(table);
  await customers(0, 1);
});

describe("the orders", () => {
  it("come once each, newest first, whatever is placed meanwhile, and are counted once", async () => {
    const count = EXPORT_PAGE * 2 + 30;
    await orders(0, count);
    const { rows, sizes, totals } = await every("/api/orders/export", (page) => orders(5000 + page * 10, 3));
    expect(rows.map((order) => order.id)).toEqual(Array.from({ length: count }, (_, n) => `o${String(count - 1 - n).padStart(4, "0")}`));
    expect(sizes).toEqual([EXPORT_PAGE, EXPORT_PAGE, 30]);
    expect(totals).toEqual([count, null, null]);
    expect(await logs()).toEqual([["order.exported", "admin_1", "order", { count }]]);
  });

  it("each with what it sold, as it was written, and when it was delivered", async () => {
    await d1.db.insert(schema.drivers).values({ id: "dr", firstName: "Amine", lastName: "B", phone: "0661111111", createdAt: at(1), updatedAt: at(1) });
    await orders(1, 3);
    await line("z", "o0001", { variantLabel: "Rouge / M", sku: "R-M", quantity: 3, returnedQuantity: 1, lineTotal: 3000 });
    await line("a", "o0001", { productName: "Sac" });
    await line("b", "o0002");
    await d1.db.insert(schema.shipments).values({ id: "s", orderId: "o0002", kind: "driver", driverId: "dr", handoffState: "accepted", deliveryType: "home", codAmount: 0, revision: "r", createdAt: at(2), updatedAt: at(9), deliveredAt: at(9) });
    const { rows } = await every("/api/orders/export");
    const by = Object.fromEntries(rows.map((order) => [order.id, order]));
    expect(by.o0001.lines).toEqual([
      { productName: "Robe", variantLabel: "Rouge / M", sku: "R-M", quantity: 3, returnedQuantity: 1, pricePerUnit: 1000, lineTotal: 3000 },
      { productName: "Sac", variantLabel: null, sku: null, quantity: 1, returnedQuantity: 0, pricePerUnit: 1000, lineTotal: 1000 },
    ]);
    expect(by.o0002.lines).toHaveLength(1);
    expect(by.o0003.lines).toEqual([]);
    expect([by.o0001.deliveredAt, by.o0002.deliveredAt]).toEqual([null, at(9)]);
    expect(by.o0002).toMatchObject({ stage: "delivered", driverName: "Amine B", orderNumber: "ORD-0002" });
  });

  it("are the ones the list is filtered by, and counted as such", async () => {
    await orders(0, 4);
    await orders(10, 3, "'confirmed'");
    await d1.db.update(schema.orders).set({ archivedAt: at(50) }).where(eq(schema.orders.id, "o0000"));
    await d1.db.update(schema.orders).set({ customerName: "Lina", phone: "0777000000" }).where(eq(schema.orders.id, "o0001"));
    const found = async (query: string) => {
      const { rows, totals } = await every(`/api/orders/export${query}`);
      expect(totals[0], query).toBe(rows.length);
      return rows.map((order) => order.id);
    };
    expect(await found("")).toEqual(["o0012", "o0011", "o0010", "o0003", "o0002", "o0001"]);
    expect(await found("?archived=only")).toEqual(["o0000"]);
    expect(await found("?stage=confirmed")).toEqual(["o0012", "o0011", "o0010"]);
    expect(await found("?search=077-700&assignee=none")).toEqual(["o0001"]);
    expect(await found("?team=unassigned")).toEqual(["o0003", "o0002", "o0001"]);
    expect(await found("?channel=paid_social")).toEqual([]);
    expect(await found("?kind=carrier")).toEqual([]);
    expect((await logs()).map(([, , , { count }]) => count)).toEqual([6, 1, 3, 1, 3]);
  });

  it("callbacks go on from the soonest, as their list does", async () => {
    await orders(3, EXPORT_PAGE + 5);
    await d1.raw.prepare("UPDATE orders SET callback_at = strftime('%Y-%m-%dT%H:%M:%fZ', created_at, '+2 days')").run();
    const { rows } = await every("/api/orders/export?callback=set");
    expect(rows.map((order) => order.id)).toEqual(Array.from({ length: EXPORT_PAGE + 5 }, (_, n) => `o${String(n + 3).padStart(4, "0")}`));
  });

  it("are only for who sees every order, and a cursor of nowhere is refused", async () => {
    await orders(0, 1);
    expect((await get("/api/orders/export", staff(["orders:read_assigned"]))).status).toBe(403);
    expect((await get("/api/orders/export", staff(["customers:read"]))).status).toBe(403);
    expect(await logs()).toEqual([]);
    expect((await get("/api/orders/export", staff(["orders:read"]))).status).toBe(200);
    expect((await get("/api/orders/export?cursor=x")).status).toBe(400);
  });
});

describe("the customers", () => {
  it("come once each, newest first, whoever joins or leaves meanwhile, and are counted once", async () => {
    const count = EXPORT_PAGE + 43;
    await customers(1, count - 1);
    const { rows, sizes, totals } = await every("/api/customers/export", async (page) => {
      await customers(5000 + page * 10, 3);
      await d1.db.delete(schema.customers).where(eq(schema.customers.id, "c0242"));
    });
    expect(rows.map((customer) => customer.id)).toEqual(Array.from({ length: count }, (_, n) => `c${String(count - 1 - n).padStart(4, "0")}`));
    expect(sizes).toEqual([EXPORT_PAGE, 43]);
    expect(totals).toEqual([count, null]);
    expect(rows[0].deliveryRecord).toEqual({ orders: 0, delivered: 0, returned: 0 });
    expect(await logs()).toEqual([["customer.exported", "admin_1", "customer", { count }]]);
  });

  it("are the ones the list is filtered by, for who may read them", async () => {
    await customers(1, 3);
    const { rows, totals } = await every("/api/customers/export?search=customer%200002");
    expect([rows.map((customer) => customer.id), totals]).toEqual([["c0002"], [1]]);
    expect((await every("/api/customers/export?wilayaId=31")).totals).toEqual([0]);
    expect(await logs()).toHaveLength(1);
    expect((await get("/api/customers/export", staff(["orders:read"]))).status).toBe(403);
    expect((await get("/api/customers/export?cursor=x")).status).toBe(400);
  });
});

it("each page walks an index, however far down it is", async () => {
  const cursor = Buffer.from(`${at(3)}|o0001`).toString("base64url");
  const ofOrders = (await plansOf(d1, (db) => exportOrders(db, { cursor }))).join("\n");
  expect(ofOrders).toMatch(/SEARCH orders USING INDEX \w+ \(created_at<\?\)|SEARCH orders USING INDEX \w+ \(\(created_at,id\)<\(\?,\?\)\)/);
  expect(ofOrders).toContain("SEARCH order_products USING INDEX idx_order_products_order");
  expect(ofOrders).not.toMatch(/SCAN (order_products|shipments|orders)/);
  const ofCustomers = (await plansOf(d1, (db) => exportCustomers(db, { cursor }))).join("\n");
  expect(ofCustomers).toContain("SEARCH customers USING COVERING INDEX customers_created");
});
