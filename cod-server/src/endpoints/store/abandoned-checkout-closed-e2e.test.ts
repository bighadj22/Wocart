/**
 * An abandoned checkout is closed by the order it became, in the order's own
 * write — real D1, real migrations, the real storefront routes. The shopper's
 * thank-you page is no longer needed for it: a tab closed on the way, a weak
 * network or a failed script leaves no placed order behind as "abandoned"
 * for the call team.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { OpenAPIHono } from "@hono/zod-openapi";
import { eq, sql } from "drizzle-orm";
import type { AppContext } from "@/types";
import { errorHandler } from "@/middleware/error";
import { openApiValidationHook } from "@/openapi/validation-hook";
import { createTestD1, type TestD1 } from "@/test-utils/d1";
import { ADMIN, apiAs } from "@/test-utils/api";
import * as schema from "@/db/schema";
import storeRouter from "./routes";
import abandonedStoreRouter from "../abandoned-orders/store-routes";
import appsRouter from "../apps/routes";
import { holdOrder } from "../../../../cod-shared/order-screening/screening";
import { sweepPendingToAbandoned } from "../../../../cod-shared/queries/abandoned-orders";

let d1: TestD1;
let app: OpenAPIHono<AppContext>;
let binding: D1Database;
const T = "2026-12-13T08:00:00.000Z";
const STORE = "store-abandoned";
const SESSION = "6f1c2a7e-3b4d-4c5e-8f9a-0b1c2d3e4f5a";
const OTHER = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const KEY = "11111111-1111-4111-8111-111111111111";

/** The same database, but statements whose SQL `fails` picks are rejected. */
function failing(fails: (query: string) => boolean): D1Database {
  return new Proxy(d1.raw, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (prop !== "prepare") return typeof value === "function" ? (value as Function).bind(target) : value;
      return (query: string) => (fails(query) ? target.prepare("SELECT RAISE(ABORT, 'INJECTED FAULT')") : target.prepare(query));
    },
  });
}

beforeAll(async () => {
  d1 = await createTestD1();
  app = new OpenAPIHono<AppContext>({ defaultHook: openApiValidationHook });
  app.use("*", async (c, next) => {
    c.env = { DB: binding } as never;
    c.set("storeId", STORE);
    await next();
  });
  app.onError(errorHandler);
  app.route("/store", storeRouter);
  app.route("/store", abandonedStoreRouter);
}, 120_000);

afterAll(async () => d1?.dispose());

beforeEach(async () => {
  binding = d1.raw;
  for (const table of ["order_attempts", "order_rules", "store_order_protection_config", "business_events", "order_products", "stock_movements", "orders", "abandoned_orders", "customers", "products", "shipping_rules", "shipping_profiles", "stores"]) {
    await d1.db.run(sql.raw(`DELETE FROM ${table}`));
  }
  await d1.db.insert(schema.stores).values({ id: STORE, name: "Boutique", lang: "fr", createdAt: T, updatedAt: T });
  await d1.db.insert(schema.shippingProfiles).values({ id: "default", name: "Default", isDefault: true, createdAt: T, updatedAt: T });
  await d1.db.insert(schema.shippingRules).values({ id: "r16", profileId: "default", wilayaId: 16, homePrice: 600, stopDeskPrice: 300, homeEnabled: true, stopDeskEnabled: true, createdAt: T });
  await d1.db.insert(schema.products).values({ id: "robe", name: "Robe", handle: "robe", price: 3000, sku: "SKU-robe", status: "ACTIVE", trackInventory: true, inventory: 50, createdAt: T, updatedAt: T });
});

const ORDER = { customerName: "Amel Kaci", phone: "0551234567", wilayaId: 16, communeId: "c-16-001", deliveryType: "home", address: "12 Rue Didouche", items: [{ productId: "robe", productName: "Robe", quantity: 1 }] };

async function order(extra: Record<string, unknown> = {}) {
  const response = await app.request("/store/orders", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...ORDER, ...extra }) });
  return { status: response.status, json: (await response.json()) as any };
}

/** What the shopper's tab recorded while they typed: through the storefront's own route. */
async function recorded(sessionId = SESSION) {
  const response = await app.request("/store/abandoned", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sessionId, customerName: "Amel Kaci", phone: "0551234567", wilayaId: 16, productId: "robe", productName: "Robe", price: 3000 }),
  });
  expect(response.status).toBeLessThan(300);
}

const checkout = async (sessionId = SESSION) => (await d1.db.select().from(schema.abandonedOrders).where(eq(schema.abandonedOrders.sessionId, sessionId)).get())!;
const orders = () => d1.db.select().from(schema.orders).all();

describe("an order carrying its checkout's session", () => {
  it("closes the checkout with the order, in the same write", async () => {
    await recorded();
    const placed = await order({ checkoutSession: SESSION });
    expect(placed.status).toBe(201);
    expect(await checkout()).toMatchObject({ status: "converted", convertedOrderId: placed.json.data.orderId, convertedOrderNumber: placed.json.data.orderNumber });
  });

  it("closes one the sweep already called abandoned: the call team never phones a customer who ordered", async () => {
    await recorded();
    await d1.db.update(schema.abandonedOrders).set({ createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" }).where(eq(schema.abandonedOrders.sessionId, SESSION));
    expect(await sweepPendingToAbandoned(d1.db)).toBe(1);
    expect((await checkout()).status).toBe("abandoned");
    const placed = await order({ checkoutSession: SESSION });
    expect(await checkout()).toMatchObject({ status: "converted", convertedOrderId: placed.json.data.orderId });
  });

  it("changes nothing for a session that recorded nothing, nor for another tab's checkout", async () => {
    await recorded(OTHER);
    const before = await checkout(OTHER);
    expect((await order({ checkoutSession: SESSION })).status).toBe(201);
    expect(await checkout(OTHER)).toEqual(before);
    expect(await d1.db.select().from(schema.abandonedOrders).all()).toHaveLength(1);
  });

  it("leaves a checkout already converted as it is", async () => {
    await recorded();
    const first = await order({ checkoutSession: SESSION });
    const closed = await checkout();
    const second = await order({ checkoutSession: SESSION });
    expect(second.json.data.orderId).not.toBe(first.json.data.orderId);
    expect(await checkout()).toEqual(closed);
  });

  it("a checkout sent again answers with its order and changes nothing more", async () => {
    await recorded();
    const first = await order({ checkoutSession: SESSION, checkoutKey: KEY });
    const closed = await checkout();
    const again = await order({ checkoutSession: SESSION, checkoutKey: KEY });
    expect(again.json.data.orderId).toBe(first.json.data.orderId);
    expect(await orders()).toHaveLength(1);
    expect(await checkout()).toEqual(closed);
  });

  it("a session that is not one is dropped, and the order is placed", async () => {
    await recorded();
    for (const checkoutSession of ["not-a-session", "", 42]) {
      expect((await order({ checkoutSession })).status).toBe(201);
    }
    expect((await checkout()).status).toBe("pending");
    expect(await orders()).toHaveLength(3);
  });

  it("is written with the order or not at all", async () => {
    await recorded();
    binding = failing((query) => /^insert into "orders"/i.test(query.trim()));
    expect((await order({ checkoutSession: SESSION })).status).toBeGreaterThanOrEqual(500);
    binding = d1.raw;
    expect(await orders()).toHaveLength(0);
    expect((await checkout()).status).toBe("pending");
  });

  it("finds the checkout through its unique session index", async () => {
    const plan = await d1.db.all<{ detail: string }>(
      sql.raw(`EXPLAIN QUERY PLAN UPDATE abandoned_orders SET status = 'converted' WHERE session_id = '${SESSION}' AND status != 'converted'`),
    );
    expect(plan.map((row) => row.detail).join(" ")).toMatch(/USING INDEX sqlite_autoindex_abandoned_orders/);
  });
});

describe("an order held as spam", () => {
  const protection = () => apiAs(d1, ADMIN, { "/api/apps": appsRouter });

  it("closes nothing while held, and closes the checkout once the merchant rescues it", async () => {
    await recorded();
    const held = await holdOrder(
      d1.db,
      { verdict: "spam", matches: [{ ruleId: "r", name: "Bloqué", mode: "active", action: "spam" }], phone: ORDER.phone, ipKey: "41.100.1.1", deviceKey: null, signals: {} },
      {
        submission: { data: { ...ORDER, checkoutSession: SESSION }, customFieldAnswers: [], locale: "fr", ipAddress: "41.100.1.1", userAgent: "UA" },
        answer: { price: 3000, deliveryFee: 600, couponDiscount: 0, deliveryType: "home", lines: [{ name: "Robe", variantLabel: null, quantity: 1 }] },
      },
      T,
    );
    expect((await checkout()).status).toBe("pending");
    const rescued = await protection().post(`/api/apps/order-protection/spam/${held!.orderId}/rescue`);
    expect(rescued.status).toBe(201);
    expect(await checkout()).toMatchObject({ status: "converted", convertedOrderId: rescued.body.data.orderId, convertedOrderNumber: held!.orderNumber });
  });

  it("an attempt the storefront holds keeps its session for the rescue", async () => {
    await d1.db.insert(schema.storeOrderProtectionConfig).values({ id: "cfg", storeId: STORE, enabled: true, createdAt: T, updatedAt: T });
    await d1.db.insert(schema.orderRules).values({ id: "rule", name: "Bloqué", mode: "active", action: "spam", conditionsJson: JSON.stringify([{ key: "phone", op: "one_of", value: [ORDER.phone] }]), createdAt: T, updatedAt: T });
    await recorded();
    expect((await order({ checkoutSession: SESSION })).status).toBe(201);
    expect(await orders()).toHaveLength(0);
    expect((await checkout()).status).toBe("pending");
    const [attempt] = await d1.db.select().from(schema.orderAttempts).all();
    expect(JSON.parse(attempt!.submissionJson!).data.checkoutSession).toBe(SESSION);
  });
});
