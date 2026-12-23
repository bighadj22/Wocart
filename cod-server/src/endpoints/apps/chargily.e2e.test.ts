/**
 * The Chargily App and an order's refunds through the API, on real D1: who
 * may, that the key never leaves the server, that a key is tried before it is
 * kept, and that nothing goes from under a shopper who is paying.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import { createTestD1, type TestD1 } from "@/test-utils/d1";
import { ADMIN, apiAs, staff, type Api } from "@/test-utils/api";
import * as schema from "@/db/schema";
import ordersRouter from "@/endpoints/orders/routes";
import { fakeChargily, type FakeChargily } from "../../../../cod-shared/payments/providers/testing/fake-chargily";
import appsRouter from "./routes";

const T = "2026-12-23T10:00:00.000Z";
const KEY = "live_sk_fakefakefakea9f2";
const SETUP = { secretKey: KEY, feePayer: "store", enabled: true };
let d1: TestD1;
let admin: Api;
let pay: FakeChargily;
const routers = { "/api/apps": appsRouter, "/api/orders": ordersRouter };
const as = (scopes: string[]) => apiAs(d1, staff(scopes), routers);

beforeAll(async () => {
  d1 = await createTestD1();
  admin = apiAs(d1, ADMIN, routers);
}, 120_000);
afterAll(async () => d1?.dispose());

beforeEach(async () => {
  for (const table of ["activity_logs", "business_events", "payments", "pending_orders", "orders", "customers", "store_chargily_config", "stores", "users"]) await d1.db.run(sql.raw(`DELETE FROM ${table}`));
  await d1.db.insert(schema.stores).values({ id: "s1", name: "Store", createdAt: T, updatedAt: T });
  await d1.db.insert(schema.users).values({ id: ADMIN.id, name: "Admin", email: "admin@example.com", role: "admin", createdAt: new Date(T), updatedAt: new Date(T) } as never);
  pay = fakeChargily(KEY);
  vi.stubGlobal("fetch", pay.fetch);
});
afterEach(() => vi.unstubAllGlobals());

const URL = "/api/apps/chargily";
const stored = () => d1.db.select().from(schema.storeChargilyConfig).get();
const payment = (change: Partial<typeof schema.payments.$inferInsert> = {}) => d1.db.insert(schema.payments).values({ id: "p1", orderId: "o1", provider: "chargily", live: true, state: "waiting", reference: "ref-1", amountMinor: 360_000, currency: "DZD", createdAt: T, updatedAt: T, ...change });

describe("who may see and set up Chargily", () => {
  it("takes chargily:read to see it and chargily:manage to change it", async () => {
    expect((await as(["orders:read"]).get(URL)).status).toBe(403);
    expect((await as(["chargily:read"]).get(URL)).status).toBe(200);
    for (const send of [(api: Api) => api.put(URL, SETUP), (api: Api) => api.post(`${URL}/test`, { secretKey: KEY }), (api: Api) => api.delete(URL)]) {
      expect((await send(as(["chargily:read"]))).status).toBe(403);
      expect((await send(as(["chargily:manage"]))).status).toBe(200);
    }
  });
});

describe("Chargily's setup", () => {
  it("is null at first, then shows only a hint of the key", async () => {
    expect((await admin.get(URL)).body.data).toBeNull();
    const saved = await admin.put(URL, SETUP);
    expect(saved.body.data).toMatchObject({ secretKeyMasked: "••••a9f2", live: true, feePayer: "store", enabled: true, confirmPaidOrders: true });
    expect(JSON.stringify([saved.body, (await admin.get(URL)).body])).not.toContain("live_sk_");
    expect((await admin.get("/api/apps")).body.data).toContainEqual({ key: "chargily", category: "payments", status: "on" });
  });

  it("never chooses who pays the fee for the merchant", async () => {
    expect((await admin.put(URL, { secretKey: KEY })).status).toBe(400);
    expect(await stored()).toBeUndefined();
  });

  it("keeps the stored key when none is sent, without trying it again", async () => {
    await admin.put(URL, SETUP);
    vi.stubGlobal("fetch", () => Promise.reject(new Error("not to be called")));
    const { body } = await admin.put(URL, { secretKey: "", feePayer: "shared", enabled: false, confirmPaidOrders: false });
    expect(body.data).toMatchObject({ feePayer: "shared", enabled: false, confirmPaidOrders: false });
    expect(await stored()).toMatchObject({ secretKey: KEY });
    expect((await admin.put(URL, { feePayer: "store" })).body.data.confirmPaidOrders).toBe(false);
  });

  it("refuses a key that is missing, is not a secret key, or that Chargily refuses", async () => {
    expect(await admin.put(URL, { ...SETUP, secretKey: "" })).toMatchObject({ status: 400, body: { code: "REQUIRED_FIELD_MISSING" } });
    for (const secretKey of ["live_pk_fakefakefakefake", "hello", "live_sk_someoneelses1234"]) expect(await admin.put(URL, { ...SETUP, secretKey })).toMatchObject({ status: 400, body: { code: "PAYMENT_KEY_REFUSED" } });
    pay.failNext("drop");
    expect((await admin.put(URL, SETUP)).status).toBe(502);
    expect(await stored()).toBeUndefined();
  });

  it("says whether a key works, without keeping it", async () => {
    expect((await admin.post(`${URL}/test`, { secretKey: KEY })).body.data).toEqual({ ok: true, live: true });
    expect((await admin.post(`${URL}/test`, { secretKey: "live_sk_someoneelses1234" })).body.data).toEqual({ ok: false, reason: "invalid_key" });
    expect((await admin.post(`${URL}/test`, {})).status).toBe(400);
    expect(await stored()).toBeUndefined();
    await admin.put(URL, SETUP);
    expect((await admin.post(`${URL}/test`, {})).body.data.ok).toBe(true);
  });

  it("neither changes its key nor goes while a shopper is paying", async () => {
    await admin.put(URL, SETUP);
    await payment();
    const other = "live_sk_anotherkeyofmine";
    vi.stubGlobal("fetch", fakeChargily(other).fetch);
    expect(await admin.put(URL, { ...SETUP, secretKey: other })).toMatchObject({ status: 409, body: { code: "PAYMENTS_WAITING", context: { waiting: 1 } } });
    expect(await admin.delete(URL)).toMatchObject({ status: 409, body: { code: "PAYMENTS_WAITING" } });
    expect((await admin.put(URL, { ...SETUP, enabled: false })).status).toBe(200);
    expect(await stored()).toMatchObject({ secretKey: KEY, enabled: false });
    await d1.db.update(schema.payments).set({ state: "expired" });
    expect((await admin.put(URL, { ...SETUP, secretKey: other })).status).toBe(200);
    expect((await admin.delete(URL)).status).toBe(200);
    expect(await stored()).toBeUndefined();
    expect(await d1.db.select().from(schema.payments).all()).toHaveLength(1);
  });
});

describe("recording money given back", () => {
  const REFUNDS = "/api/orders/o1/payments/p1/refunds";
  const order = () => d1.db.select().from(schema.orders).where(eq(schema.orders.id, "o1")).get();
  beforeEach(async () => {
    await d1.db.insert(schema.customers).values({ id: "c1", name: "K", phone: "0551234567", wilaya: "Alger", createdAt: T });
    await d1.db.insert(schema.orders).values({ id: "o1", orderNumber: "ORD-1", customerId: "c1", customerName: "K", phone: "0551234567", price: 3000, deliveryFee: 600, codAmount: 0, paymentMethod: "chargily", paidOnline: 3600, status: "confirmed", createdAt: T, updatedAt: T });
    await payment({ state: "paid", paidAt: T });
  });

  it("takes orders:refund, not the permission to edit orders", async () => {
    expect((await as(["orders:read", "orders:update", "orders:read_all"]).post(REFUNDS, { amount: 100, refunded: 0 })).status).toBe(403);
  });

  it("counts one press once, and is kept in the Activity Log", async () => {
    expect((await admin.post(REFUNDS, { amount: 1000, refunded: 0 })).status).toBe(200);
    expect(await admin.post(REFUNDS, { amount: 1000, refunded: 0 })).toMatchObject({ status: 409, body: { code: "ORDER_CHANGED" } });
    expect(await order()).toMatchObject({ refundedOnline: 1000, paidOnline: 3600 });
    expect(await d1.db.select().from(schema.activityLogs).all()).toMatchObject([{ action: "order.refund_recorded", entityLabel: "ORD-1", metadata: JSON.stringify({ amount: 1000 }) }]);
  });

  it("refuses more than was paid, money that never came, and payments of another order", async () => {
    expect(await admin.post(REFUNDS, { amount: 3601, refunded: 0 })).toMatchObject({ status: 422, body: { code: "REFUND_TOO_MUCH" } });
    expect((await admin.post(REFUNDS, { amount: 0, refunded: 0 })).status).toBe(400);
    expect(await admin.post("/api/orders/o1/payments/nope/refunds", { amount: 1, refunded: 0 })).toMatchObject({ status: 404, body: { code: "PAYMENT_NOT_FOUND" } });
    await d1.db.update(schema.payments).set({ live: false });
    expect(await admin.post(REFUNDS, { amount: 1, refunded: 0 })).toMatchObject({ status: 422, body: { code: "PAYMENT_NOT_REFUNDABLE" } });
    expect(await order()).toMatchObject({ refundedOnline: 0 });
  });
});
