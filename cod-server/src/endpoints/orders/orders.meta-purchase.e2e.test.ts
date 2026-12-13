/**
 * What Meta was told about an order, on real D1, as the merchant reads it:
 * the order page says sent (at whichever stage the store reports purchases),
 * failed, or held back as a repeat of an earlier order; the list flags the
 * held-back repeats and can show only them.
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

/** A shopper's order of the stand, placed at `at` on the storefront. */
async function placed(id: string, at: string, status: (typeof schema.orders.$inferInsert)["status"] = "new") {
  await d1.db.insert(schema.orders).values({ id, orderNumber: `ORD-${id}`, customerId: "c1", customerName: "Amel", phone: "0551234567", price: 7500, deliveryFee: 600, status, createdAt: at, updatedAt: at });
  await d1.db.insert(schema.orderProducts).values({ id: `${id}-0`, orderId: id, productId: "stand", productName: "Stand de bain", quantity: 1, pricePerUnit: 7500, lineTotal: 7500, createdAt: at });
  await d1.db.run(sql`INSERT INTO business_events (id, type, version, subject_type, subject_id, order_id, actor_kind, origin, occurred_at, recorded_at, data) VALUES (${`e-${id}`}, 'order.created', 1, 'order', ${id}, ${id}, 'shopper', 'storefront', ${at}, ${at}, '{}')`);
}

async function logged(orderId: string, stage: string, status: string, at: string, error: string | null = null) {
  await d1.db.run(sql`INSERT INTO capi_event_log (id, order_id, event_name, status, sent_at, stage, error) VALUES (${`c-${orderId}-${stage}`}, ${orderId}, 'Purchase', ${status}, ${at}, ${stage}, ${error})`);
}

beforeEach(async () => {
  for (const table of ["capi_event_log", "business_events", "order_products", "orders", "customers", "products"]) await d1.db.run(sql.raw(`DELETE FROM ${table}`));
  await d1.db.insert(schema.customers).values({ id: "c1", name: "Amel", phone: "0551234567", wilaya: "Mascara", createdAt: T0 });
  await d1.db.insert(schema.products).values({ id: "stand", name: "Stand de bain", handle: "stand", sku: "STAND", price: 7500, hasVariants: false, inventory: 10, lowStockThreshold: 1, trackInventory: false, status: "ACTIVE", visibility: true, showInStore: true, createdAt: T0, updatedAt: T0 });
});

const get = async (path: string) => {
  const res = await app.request(path);
  expect(res.status).toBe(200);
  return ((await res.json()) as { data: any }).data;
};
const heldInList = async (query = "") => Object.fromEntries(((await get(`/api/orders${query}`)) as Array<{ id: string; metaHeldBack: boolean }>).map((o) => [o.id, o.metaHeldBack]));

describe("what Meta was told about an order", () => {
  it("says sent, held back as a repeat (naming the first order), or nothing yet", async () => {
    await placed("first", "2026-11-17T09:16:39.770Z");
    await placed("again", "2026-11-17T09:17:59.000Z");
    await placed("tomorrow", "2026-11-18T10:00:00.000Z");
    await logged("first", "checkout", "sent", "2026-11-17T09:16:41.000Z");
    expect((await get("/api/orders/first")).metaPurchase).toEqual({ state: "sent", at: "2026-11-17T09:16:41.000Z", stage: "checkout", error: null, repeatOf: null });
    expect((await get("/api/orders/again")).metaPurchase).toEqual({ state: "held_back", at: null, stage: null, error: null, repeatOf: { id: "first", orderNumber: "ORD-first" } });
    expect((await get("/api/orders/tomorrow")).metaPurchase).toBeNull();
    expect(await heldInList()).toEqual({ first: false, again: true, tomorrow: false });
    expect(await heldInList("?metaHeldBack=true")).toEqual({ again: true });
  });

  it("counts a Purchase sent at confirmation or delivery as sent, even for a repeat", async () => {
    await placed("first", "2026-11-17T09:16:39.770Z");
    await placed("again", "2026-11-17T09:17:59.000Z", "confirmed");
    await logged("again", "confirmed", "sent", "2026-11-17T12:00:00.000Z");
    expect((await get("/api/orders/again")).metaPurchase).toMatchObject({ state: "sent", stage: "confirmed" });
    expect(await heldInList("?metaHeldBack=true")).toEqual({});
  });

  it("says a send failed, with Meta's reason, when nothing was accepted", async () => {
    await placed("first", "2026-11-17T09:16:39.770Z");
    await logged("first", "checkout", "failed", "2026-11-17T09:16:41.000Z", "Invalid parameter");
    expect((await get("/api/orders/first")).metaPurchase).toEqual({ state: "failed", at: "2026-11-17T09:16:41.000Z", stage: "checkout", error: "Invalid parameter", repeatOf: null });
  });
});
