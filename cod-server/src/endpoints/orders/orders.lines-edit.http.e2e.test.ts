/**
 * Editing an order's lines through the API, on real D1: who may, what a
 * request must look like, and what each refusal answers.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { OpenAPIHono } from "@hono/zod-openapi";
import { eq } from "drizzle-orm";
import type { AppContext } from "@/types";
import { errorHandler } from "@/middleware/error";
import { openApiValidationHook } from "@/openapi/validation-hook";
import { signIn } from "@/test-utils/sign-in";
import { createTestD1, type TestD1 } from "@/test-utils/d1";
import * as schema from "@/db/schema";
import ordersRouter from "./routes";
import { TEST_MEDIA_VARS } from "@/test-utils/media";

const dbModule = vi.hoisted(() => ({ getDb: vi.fn() }));
vi.mock("@/db", () => dbModule);

const T = "2026-11-20T08:00:00.000Z";
const ADMIN = { id: "u1", email: "a@example.com", name: "Admin", role: "admin", status: "active", apiKey: "k", scopes: [] as string[] };
let user: typeof ADMIN = ADMIN;
let d1: TestD1;
let app: OpenAPIHono<AppContext>;

beforeAll(async () => {
  d1 = await createTestD1();
  app = new OpenAPIHono<AppContext>({ defaultHook: openApiValidationHook });
  app.use("*", async (c, next) => {
    c.env = { DB: d1.raw, ...TEST_MEDIA_VARS } as never;
    signIn(c, user as never);
    await next();
  });
  app.onError(errorHandler);
  app.route("/api/orders", ordersRouter);
}, 120_000);

afterAll(async () => {
  await d1?.dispose();
});

beforeEach(async () => {
  user = ADMIN;
  dbModule.getDb.mockReturnValue(d1.db);
  for (const table of [schema.businessEvents, schema.activityLogs, schema.shipments, schema.stockMovements, schema.orderProducts, schema.orders, schema.productVariants, schema.products, schema.customers, schema.deliveryCompanies]) {
    await d1.db.delete(table);
  }
  await d1.db.insert(schema.customers).values({ id: "c1", name: "K", phone: "0551234567", wilaya: "Alger", createdAt: T });
  const base = { hasVariants: false, lowStockThreshold: 1, status: "ACTIVE" as const, visibility: true, showInStore: true, trackInventory: true, createdAt: T, updatedAt: T };
  await d1.db.insert(schema.products).values([
    { ...base, id: "robe", name: "Robe", handle: "robe", sku: "ROBE", price: 2000, inventory: 10 },
    { ...base, id: "sac", name: "Sac", handle: "sac", sku: "SAC", price: 900, inventory: 3 },
  ]);
  await d1.db.insert(schema.orders).values({ id: "o1", orderNumber: "ORD-1", customerId: "c1", customerName: "K", phone: "0551234567", price: 2000, deliveryFee: 400, codAmount: 2400, status: "new", createdAt: T, updatedAt: T });
  await d1.db.insert(schema.orderProducts).values({ id: "l1", orderId: "o1", productId: "robe", productName: "Robe", quantity: 1, pricePerUnit: 2000, lineTotal: 2000, createdAt: T });
});

async function call(method: "PUT" | "POST", path: string, body: unknown) {
  const res = await app.request(`/api/orders/o1${path}`, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { status: res.status, json: (await res.json()) as any };
}

const edit = (body: unknown) => call("PUT", "/lines", body);
const quote = (body: unknown) => call("POST", "/lines/quote", body);
const twoRobesAndASac = { lines: [{ id: "l1", quantity: 2 }, { productId: "sac", quantity: 1 }] };

describe("PUT /orders/{id}/lines", () => {
  it("edits the lines and answers the refreshed order; the activity log names what changed", async () => {
    const { status, json } = await edit({ ...twoRobesAndASac, deliveryFee: 500, seen: { updatedAt: T, total: 5400 } });
    expect(status).toBe(200);
    expect(json.data).toMatchObject({ id: "o1", price: 4900, deliveryFee: 500, codAmount: 5400 });
    expect(json.data.products.map((line: any) => [line.productName, line.quantity, line.lineTotal])).toEqual([
      ["Robe", 2, 4000],
      ["Sac", 1, 900],
    ]);
    const logs = await d1.db.select().from(schema.activityLogs).all();
    expect(logs.map((log) => [log.action, log.entityId, JSON.parse(log.metadata ?? "{}").fields])).toEqual([["order.updated", "o1", ["lines", "deliveryFee"]]]);
  });

  it("that changes only the delivery fee logs only the delivery fee", async () => {
    expect((await edit({ lines: [{ id: "l1", quantity: 1 }], deliveryFee: 600 })).status).toBe(200);
    const logs = await d1.db.select().from(schema.activityLogs).all();
    expect(logs.map((log) => JSON.parse(log.metadata ?? "{}").fields)).toEqual([["deliveryFee"]]);
  });

  it("refuses to add a draft product (404), writing nothing", async () => {
    await d1.db.insert(schema.products).values({ id: "robe-copy", name: "Robe (copy)", handle: "robe-copy", sku: null, price: 2000, inventory: 10, hasVariants: false, lowStockThreshold: 1, status: "DRAFT", visibility: true, showInStore: true, trackInventory: true, createdAt: T, updatedAt: T });
    const { status, json } = await edit({ lines: [{ id: "l1", quantity: 1 }, { productId: "robe-copy", quantity: 1 }] });
    expect(status).toBe(404);
    expect(json.code).toBe("PRODUCT_NOT_FOUND");
    expect(await d1.db.select().from(schema.orderProducts).all()).toHaveLength(1);
  });

  it("that changes nothing says so, and logs nothing", async () => {
    const { status, json } = await edit({ lines: [{ id: "l1", quantity: 1 }] });
    expect(status).toBe(200);
    expect(json.message).toBe("Nothing to change");
    expect(await d1.db.select().from(schema.activityLogs).all()).toEqual([]);
  });

  it.each([
    ["no lines", { lines: [] }],
    ["a quantity of zero", { lines: [{ id: "l1", quantity: 0 }] }],
    ["a fractional quantity", { lines: [{ id: "l1", quantity: 1.5 }] }],
    ["a line that is both one of the order's and a product to add", { lines: [{ id: "l1", productId: "sac", quantity: 1 }] }],
    ["a negative delivery fee", { lines: [{ id: "l1", quantity: 1 }], deliveryFee: -1 }],
    ["a delivery fee in fractions of a dinar", { lines: [{ id: "l1", quantity: 1 }], deliveryFee: 400.5 }],
    ["a price from the wire", { lines: [{ productId: "sac", quantity: 1, pricePerUnit: 1 }] }],
  ])("refuses %s (400), writing nothing", async (_, body) => {
    expect((await edit(body)).status).toBe(400);
    expect(await d1.db.select().from(schema.orders).where(eq(schema.orders.id, "o1")).get()).toMatchObject({ price: 2000, updatedAt: T });
  });

  it("answers each refusal with its code", async () => {
    expect((await edit({ lines: [{ id: "nope", quantity: 1 }] })).status).toBe(404);
    expect((await edit({ lines: [{ id: "l1", quantity: 1 }, { productId: "gone", quantity: 1 }] })).json.code).toBe("PRODUCT_NOT_FOUND");
    const stock = await edit({ lines: [{ id: "l1", quantity: 1 }, { productId: "sac", quantity: 4 }] });
    expect([stock.status, stock.json.code]).toEqual([422, "INSUFFICIENT_STOCK"]);
    const stale = await edit({ ...twoRobesAndASac, seen: { updatedAt: "2026-11-19T00:00:00.000Z" } });
    expect([stale.status, stale.json.code]).toEqual([409, "ORDER_CHANGED"]);

    await d1.db.update(schema.orders).set({ status: "cancelled" }).where(eq(schema.orders.id, "o1"));
    const cancelled = await edit(twoRobesAndASac);
    expect([cancelled.status, cancelled.json.code]).toEqual([422, "INVALID_STATUS_TRANSITION"]);
  });

  it("once the order has a shipment: 409 ORDER_HAS_SHIPMENT", async () => {
    await d1.db.insert(schema.deliveryCompanies).values({ id: "co", name: "Yalidine", nameAr: "-", code: "yalidine", provider: "yalidine", createdAt: T, updatedAt: T });
    await d1.db.insert(schema.shipments).values({ id: "s1", orderId: "o1", kind: "carrier", companyId: "co", handoffState: "submitting", deliveryType: "home", codAmount: 2400, revision: "r", createdAt: T, updatedAt: T });
    const { status, json } = await edit(twoRobesAndASac);
    expect([status, json.code]).toEqual([409, "ORDER_HAS_SHIPMENT"]);
  });

  it("needs orders:update", async () => {
    user = { ...ADMIN, role: "member", scopes: ["orders:read"] };
    expect((await edit(twoRobesAndASac)).status).toBe(403);
    expect((await quote(twoRobesAndASac)).status).toBe(403);
    user = { ...ADMIN, role: "member", scopes: ["orders:read", "orders:update"] };
    expect((await edit(twoRobesAndASac)).status).toBe(200);
  });

  it("a member who sees only their own orders cannot edit another's: it is not found", async () => {
    user = { ...ADMIN, id: "m1", role: "member", scopes: ["orders:read_assigned", "orders:update"] };
    expect((await edit(twoRobesAndASac)).status).toBe(404);
    expect((await quote(twoRobesAndASac)).status).toBe(404);
    await d1.db.insert(schema.users).values({ id: "m1", name: "M", email: "m@example.com", emailVerified: false, createdAt: new Date(T), updatedAt: new Date(T) } as never).onConflictDoNothing();
    await d1.db.update(schema.orders).set({ assigneeId: "m1" }).where(eq(schema.orders.id, "o1"));
    expect((await edit(twoRobesAndASac)).status).toBe(200);
  });
});

describe("POST /orders/{id}/lines/quote", () => {
  it("answers what the edit would do, and writes nothing", async () => {
    const { status, json } = await quote({ ...twoRobesAndASac, deliveryFee: 300 });
    expect(status).toBe(200);
    expect(json.data).toMatchObject({ price: 4900, deliveryFee: 300, total: 5200, before: { price: 2000, deliveryFee: 400, total: 2400 }, changed: true, shortfalls: [] });
    expect(json.data.lines.map((line: any) => [line.id, line.change])).toEqual([
      ["l1", "changed"],
      [null, "added"],
    ]);
    expect(await d1.db.select().from(schema.orders).where(eq(schema.orders.id, "o1")).get()).toMatchObject({ price: 2000, updatedAt: T });
    expect(await d1.db.select().from(schema.stockMovements).all()).toEqual([]);
  });

  it("refuses what the edit would refuse", async () => {
    const { status, json } = await quote({ lines: [{ id: "l1", quantity: 1 }, { productId: "robe", quantity: 1 }] });
    expect([status, json.code]).toEqual([400, "DUPLICATE_ENTITY"]);
  });
});
