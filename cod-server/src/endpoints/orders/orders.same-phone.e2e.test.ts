/**
 * Orders of the same phone within a day, on real D1, as the confirmation
 * team works them: every open order of the group says how many others wait
 * beside it, the list can show only those, the order page lists the others
 * (cancelled ones too) and says which share a product, and cancelling the
 * duplicate leaves the kept order alone again.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { OpenAPIHono } from "@hono/zod-openapi";
import { sql } from "drizzle-orm";
import type { AppContext } from "@/types";
import { errorHandler } from "@/middleware/error";
import { openApiValidationHook } from "@/openapi/validation-hook";
import { createTestD1, type TestD1 } from "@/test-utils/d1";
import { signIn } from "@/test-utils/sign-in";
import * as schema from "@/db/schema";
import ordersRouter from "./routes";
import { TEST_MEDIA_VARS } from "@/test-utils/media";

let d1: TestD1;
let app: OpenAPIHono<AppContext>;
const T0 = "2026-11-17T08:00:00.000Z";

beforeAll(async () => {
  d1 = await createTestD1();
  app = new OpenAPIHono<AppContext>({ defaultHook: openApiValidationHook });
  app.use("*", async (c, next) => {
    c.env = { DB: d1.raw, ...TEST_MEDIA_VARS } as AppContext["Bindings"];
    signIn(c, { id: "u-samira", name: "Samira", role: "admin", status: "active", scopes: ["*"] } as never);
    await next();
  });
  app.onError(errorHandler);
  app.route("/api/orders", ordersRouter);
}, 120_000);

afterAll(async () => d1?.dispose());

/** An order of a customer placed at `at`, selling `products`. */
async function order(id: string, customerId: string, at: string, products: string[], status: (typeof schema.orders.$inferInsert)["status"] = "new") {
  await d1.db.insert(schema.orders).values({ id, orderNumber: `ORD-${id}`, customerId, customerName: "Amel", phone: customerId === "c1" ? "0551234567" : "0661234567", price: 7500, deliveryFee: 600, status, createdAt: at, updatedAt: at });
  if (products.length) {
    await d1.db.insert(schema.orderProducts).values(products.map((productId, i) => ({ id: `${id}-${i}`, orderId: id, productId, productName: productId === "stand" ? "Stand de bain" : "Sac", quantity: 1, pricePerUnit: 7500, lineTotal: 7500, createdAt: at })));
  }
}

beforeEach(async () => {
  for (const table of ["order_products", "orders", "customers", "products"]) await d1.db.run(sql.raw(`DELETE FROM ${table}`));
  await d1.db.insert(schema.customers).values([
    { id: "c1", name: "Amel", phone: "0551234567", wilaya: "Mascara", createdAt: T0 },
    { id: "c2", name: "Yacine", phone: "0661234567", wilaya: "Alger", createdAt: T0 },
  ]);
  for (const [id, name] of [["stand", "Stand de bain"], ["sac", "Sac"]]) {
    await d1.db.insert(schema.products).values({ id, name, handle: id, sku: id.toUpperCase(), price: 7500, hasVariants: false, inventory: 10, lowStockThreshold: 1, trackInventory: false, status: "ACTIVE", visibility: true, showInStore: true, createdAt: T0, updatedAt: T0 });
  }
});

const list = async (query = "") => {
  const res = await app.request(`/api/orders${query}`);
  expect(res.status).toBe(200);
  const body = (await res.json()) as { data: Array<{ id: string; samePhoneCount: number }> };
  return Object.fromEntries(body.data.map((o) => [o.id, o.samePhoneCount]));
};
const detail = async (id: string) => {
  const res = await app.request(`/api/orders/${id}`);
  expect(res.status).toBe(200);
  return ((await res.json()) as { data: { samePhoneOrders: unknown[] } }).data.samePhoneOrders;
};

describe("orders of one phone within a day", () => {
  it("each open order of the group counts the others; a lone order, another customer's and one a day later count none", async () => {
    await order("a1", "c1", "2026-11-17T09:16:39.770Z", ["stand"]);
    await order("a2", "c1", "2026-11-17T09:17:59.000Z", ["stand"]);
    await order("a3", "c1", "2026-11-17T10:05:19.217Z", ["stand"]);
    await order("later", "c1", "2026-11-18T10:05:19.300Z", ["stand"]);
    await order("b1", "c2", "2026-11-17T09:20:00.000Z", ["stand"]);
    expect(await list()).toEqual({ a1: 2, a2: 2, a3: 2, later: 0, b1: 0 });
  });

  it("the list shows only the open orders of such a group", async () => {
    await order("a1", "c1", "2026-11-17T09:16:39.770Z", ["stand"]);
    await order("a2", "c1", "2026-11-17T16:25:04.474Z", ["sac"]);
    await order("b1", "c2", "2026-11-17T09:20:00.000Z", ["stand"]);
    expect(Object.keys(await list("?samePhone=true")).sort()).toEqual(["a1", "a2"]);
  });

  it("cancelling the duplicate leaves the kept order alone, and out of the filter", async () => {
    await order("a1", "c1", "2026-11-17T09:16:39.770Z", ["stand"]);
    await order("a2", "c1", "2026-11-17T09:17:59.000Z", ["stand"], "cancelled");
    expect(await list()).toEqual({ a1: 0, a2: 0 });
    expect(await list("?samePhone=true")).toEqual({});
  });

  it("the order page lists the others oldest first, cancelled ones too, and says which share a product", async () => {
    await order("a1", "c1", "2026-11-17T09:16:39.770Z", ["stand"]);
    await order("a2", "c1", "2026-11-17T09:17:59.000Z", ["stand"], "cancelled");
    await order("a3", "c1", "2026-11-17T16:25:04.474Z", ["sac"]);
    await order("old", "c1", "2026-11-16T09:16:39.000Z", ["stand"]);
    expect(await detail("a1")).toEqual([
      { id: "a2", orderNumber: "ORD-a2", createdAt: "2026-11-17T09:17:59.000Z", status: "cancelled", total: 8100, products: ["Stand de bain"], sharesProduct: true },
      { id: "a3", orderNumber: "ORD-a3", createdAt: "2026-11-17T16:25:04.474Z", status: "new", total: 8100, products: ["Sac"], sharesProduct: false },
    ]);
    expect(await detail("old")).toEqual([]);
  });
});
