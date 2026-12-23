/**
 * An order paid online, from the storefront's checkout to the merchant's
 * orders: the real routes over real D1, and Chargily as its test mode
 * answers. What nobody paid never becomes an order, and what was paid always
 * does, once.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { OpenAPIHono } from "@hono/zod-openapi";
import { asc, eq, sql } from "drizzle-orm";
import type { AppContext } from "@/types";
import * as schema from "@/db/schema";
import { errorHandler } from "@/middleware/error";
import { openApiValidationHook } from "@/openapi/validation-hook";
import { createTestD1, type TestD1 } from "@/test-utils/d1";
import { TEST_MEDIA_VARS } from "@/test-utils/media";
import storeRouter from "@/endpoints/store/routes";
import webhooksRouter from "@/endpoints/webhooks/routes";
import { fakeChargily, type FakeChargily } from "../../../cod-shared/payments/providers/testing/fake-chargily";
import { fakeProvider } from "../../../cod-shared/payments/providers/testing/fake-provider";
import { paymentContext, PAYMENT_LIMITS, paymentStatus, payInCash, retryPayment, sweepPayments, type PaymentContext } from "./checkout";

const STORE = "s1";
const T = "2026-12-23T10:00:00.000Z";
const LIVE_KEY = "live_sk_fakefakefakefake";
let d1: TestD1;
let app: OpenAPIHono<AppContext>;
let pay: FakeChargily;
let later: Promise<unknown>[] = [];

beforeAll(async () => {
  d1 = await createTestD1();
  app = new OpenAPIHono<AppContext>({ defaultHook: openApiValidationHook });
  app.use("*", async (c, next) => {
    c.env = { DB: d1.raw, ...TEST_MEDIA_VARS, WORKER_SELF_URL: "https://api.example.com" } as never;
    c.set("storeId", STORE);
    await next();
  });
  app.onError(errorHandler);
  app.route("/store", storeRouter);
  app.route("/webhooks", webhooksRouter);
}, 120_000);
afterAll(async () => d1?.dispose());

beforeEach(async () => {
  later = [];
  for (const table of ["order_attempts", "order_rules", "store_order_protection_config", "business_events", "order_products", "stock_movements", "payments", "pending_orders", "orders", "abandoned_orders", "coupons", "customers", "offers", "products", "shipping_rules", "shipping_profiles", "store_chargily_config", "stores"]) await d1.db.run(sql.raw(`DELETE FROM ${table}`));
  await d1.db.insert(schema.stores).values({ id: STORE, name: "Boutique", lang: "fr", domain: "boutique.example.com", createdAt: T, updatedAt: T });
  await d1.db.insert(schema.shippingProfiles).values({ id: "default", name: "Default", isDefault: true, createdAt: T, updatedAt: T });
  await d1.db.insert(schema.shippingRules).values({ id: "r16", profileId: "default", wilayaId: 16, homePrice: 600, stopDeskPrice: 300, homeEnabled: true, stopDeskEnabled: true, createdAt: T });
  const product = (id: string, price: number, inventory: number) => ({ id, name: id, handle: id, price, sku: id, status: "ACTIVE" as const, trackInventory: true, inventory, createdAt: T, updatedAt: T });
  await d1.db.insert(schema.products).values([product("robe", 3000, 5), product("sac", 1000, 1), product("fil", 20, 100)]);
  setUp(LIVE_KEY);
  await d1.db.insert(schema.storeChargilyConfig).values({ storeId: STORE, secretKey: LIVE_KEY, feePayer: "shopper", enabled: true, createdAt: T, updatedAt: T });
});
afterEach(() => vi.unstubAllGlobals());

function setUp(key: string) {
  pay = fakeChargily(key);
  vi.stubGlobal("fetch", pay.fetch);
}
const config = (change: Partial<typeof schema.storeChargilyConfig.$inferInsert>) => d1.db.update(schema.storeChargilyConfig).set(change);

const KEY = "3f0f4f55-6a0e-4d7c-9d5f-0d5a1f6e2b01";
const KEY_2 = "3f0f4f55-6a0e-4d7c-9d5f-0d5a1f6e2b02";
async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const init = body === undefined ? { method, headers } : { method, headers: { "Content-Type": "application/json", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) };
  const response = await app.request(path, init, {}, { waitUntil: (promise: Promise<unknown>) => later.push(promise), passThroughOnException() {}, props: {} } as never);
  return { status: response.status, headers: response.headers, json: (await response.json()) as any };
}
const checkout = (extra: Record<string, unknown> = {}, items = [{ productId: "robe", quantity: 2 }]) =>
  call("POST", "/store/orders", {
    customerName: "Amel Kaci",
    phone: "0551234567",
    wilayaId: 16,
    communeId: "c-16-001",
    deliveryType: "home",
    address: "Rue 1",
    items: items.map((line) => ({ ...line, productName: line.productId })),
    paymentMethod: "chargily",
    checkoutKey: KEY,
    ...extra,
  });
const status = async (id: string) => (await call("GET", `/store/payments/${id}`)).json.data;
const orders = () => d1.db.select().from(schema.orders).orderBy(asc(schema.orders.createdAt)).all();
const pendings = async () => (await d1.db.select({ state: schema.pendingOrders.state }).from(schema.pendingOrders).orderBy(asc(schema.pendingOrders.createdAt)).all()).map((row) => row.state).sort();
const stock = async (id = "robe") => (await d1.db.select({ n: schema.products.inventory }).from(schema.products).where(eq(schema.products.id, id)).get())!.n;
const checkouts = () => [...pay.checkouts.values()];
const lastRef = () => checkouts().at(-1)!.id as string;
async function webhook(reference: string, change: Record<string, string> = {}) {
  const { body, headers } = await pay.webhook(reference);
  const answer = await call("POST", "/webhooks/payments/chargily", body, { signature: headers.get("signature")!, ...change });
  await Promise.all(later);
  return answer;
}
const context = (minutes: number, change: Partial<PaymentContext> = {}): PaymentContext => ({ db: d1.db, storeId: STORE, origin: undefined, now: new Date(Date.now() + minutes * 60_000), ...change });

describe("where a provider sends its webhook", () => {
  it("is this server's own address, unless payments have one of their own", () => {
    expect(paymentContext({ WORKER_SELF_URL: "https://api.example.com/" }, d1.db, STORE).origin).toBe("https://api.example.com/");
    expect(paymentContext({ WORKER_SELF_URL: "http://localhost:8787/", PAYMENT_WEBHOOKS_ORIGIN: "https://name.example.com" }, d1.db, STORE).origin).toBe("https://name.example.com");
  });

  it("is not told of an address the internet cannot reach", async () => {
    const id = (await checkout()).json.data.orderId;
    for (const [origin, told] of [["http://localhost:8787/", undefined], [undefined, undefined], ["https://name.example.com", "https://name.example.com/webhooks/payments/chargily"]] as const) {
      await d1.db.update(schema.payments).set({ state: "failed" });
      await retryPayment(context(1, { origin }), id, { locale: "fr", returnUrl: "https://boutique.example.com/payment" });
      expect(checkouts().at(-1)!.webhook_endpoint).toBe(told);
    }
  });
});

describe("what the storefront may offer", () => {
  it("lists the method with who pays its fee, and never its key", async () => {
    const answer = await call("GET", "/store/config");
    expect(answer.json.data.payments).toEqual([{ method: "chargily", name: "Chargily", accepts: ["Edahabia", "CIB"], feePayer: "shopper", minimum: 50, test: false }]);
    expect(JSON.stringify(answer.json)).not.toContain("_sk_");
  });

  it("lists none when Chargily is off or not set up", async () => {
    await config({ enabled: false });
    expect((await call("GET", "/store/config")).json.data.payments).toEqual([]);
    await d1.db.delete(schema.storeChargilyConfig);
    expect((await call("GET", "/store/config")).json.data.payments).toEqual([]);
  });
});

describe("checking out to pay online", () => {
  it("sends the shopper to pay the whole order, and makes no order yet", async () => {
    const answer = await checkout();
    expect(answer.status).toBe(201);
    const { orderId, orderNumber, payment, ...amounts } = answer.json.data;
    expect(amounts).toEqual({ price: 6000, deliveryFee: 600, total: 6600, couponDiscount: 0 });
    expect(payment).toEqual({ method: "chargily", payUrl: checkouts()[0]!.checkout_url });
    const back = `https://boutique.example.com/payment?order=${orderId}`;
    expect(checkouts()).toMatchObject([
      { amount: 6600, currency: "dzd", locale: "fr", description: orderNumber, chargily_pay_fees_allocation: "customer", success_url: back, failure_url: back, webhook_endpoint: "https://api.example.com/webhooks/payments/chargily" },
    ]);
    expect(await orders()).toEqual([]);
    expect(await stock()).toBe(3);
  });

  it("comes back to the storefront's own page, in its language", async () => {
    await d1.db.insert(schema.storeLocales).values({ storeId: STORE, locale: "ar", published: true, createdAt: T, updatedAt: T } as never).onConflictDoNothing();
    const { json } = await checkout({ paymentReturnUrl: "http://localhost:4322/ar/payment?x=1" });
    expect(checkouts()[0]).toMatchObject({ success_url: `http://localhost:4322/ar/payment?x=1&order=${json.data.orderId}` });
  });

  it.each(["http://evil.example.com/payment", "javascript:alert(1)", "/payment"])("refuses to come back to %s", async (paymentReturnUrl) => {
    expect((await checkout({ paymentReturnUrl })).status).toBe(400);
    expect(pay.checkouts.size).toBe(0);
  });

  it("answers a cash order exactly as before", async () => {
    for (const [paymentMethod, phone] of [["cod", "0551234567"], ["", "0661234567"]] as const) {
      const { status: code, json } = await checkout({ paymentMethod, phone, checkoutKey: undefined }, [{ productId: "robe", quantity: 1 }]);
      expect(code).toBe(201);
      expect(Object.keys(json.data).sort()).toEqual(["couponDiscount", "deliveryFee", "orderId", "orderNumber", "price", "total"]);
    }
    expect(await orders()).toMatchObject([{ paymentMethod: "cod", codAmount: 3600, paidOnline: 0 }, { paymentMethod: "cod", codAmount: 3600, paidOnline: 0 }]);
    expect(pay.checkouts.size).toBe(0);
  });

  it("refuses a method the store does not offer, and a total it does not take, keeping nothing", async () => {
    expect((await checkout({ paymentMethod: "stripe" })).json).toMatchObject({ code: "PAYMENT_METHOD_UNAVAILABLE", context: { method: "stripe", reason: "off" } });
    await config({ enabled: false });
    expect(await checkout()).toMatchObject({ status: 409, json: { code: "PAYMENT_METHOD_UNAVAILABLE", context: { reason: "off" } } });
    await config({ enabled: true });
    await d1.db.update(schema.shippingRules).set({ homePrice: 0 });
    expect(await checkout({}, [{ productId: "fil", quantity: 2 }])).toMatchObject({ status: 409, json: { code: "PAYMENT_METHOD_UNAVAILABLE", context: { reason: "amount" } } });
    expect([await pendings(), await stock("fil"), await stock()]).toEqual([[], 100, 5]);
  });

  it.each(["drop", 500, 401, "html"] as const)("gives everything back when Chargily fails (%s)", async (how) => {
    pay.failNext(how);
    expect(await checkout()).toMatchObject({ status: 502, json: { code: "PAYMENT_PROVIDER_FAILED" } });
    expect([await pendings(), await stock(), (await orders()).length]).toEqual([["ended"], 5, 0]);
    expect((await checkout()).status).toBe(201);
    expect(await stock()).toBe(3);
  });

  it("applies the coupon to what is paid, and refuses a coupon used up meanwhile", async () => {
    await d1.db.insert(schema.coupons).values({ id: "k", code: "DIX", kind: "percentage", value: 10, usageLimit: 1, createdAt: T, updatedAt: T } as never);
    expect((await checkout({ couponCode: "DIX" })).json.data).toMatchObject({ price: 5400, couponDiscount: 600, total: 6000 });
    expect(checkouts()[0]).toMatchObject({ amount: 6000 });
    expect(await checkout({ couponCode: "DIX", phone: "0661234567", checkoutKey: KEY_2 })).toMatchObject({ status: 422, json: { code: "COUPON_NOT_APPLICABLE" } });
    expect(pay.checkouts.size).toBe(1);
  });
});

describe("the same checkout again", () => {
  it("answers with the same place to pay, one after the other or together", async () => {
    const first = await checkout();
    const again = await checkout();
    expect(again.json.data).toEqual(first.json.data);
    const together = await Promise.all([1, 2, 3].map(() => checkout({ phone: "0661234567", checkoutKey: KEY_2 }, [{ productId: "robe", quantity: 1 }])));
    expect(together.map((answer) => answer.status)).toEqual([201, 201, 201]);
    expect(new Set(together.map((answer) => answer.json.data.payment.payUrl)).size).toBe(1);
    expect([pay.checkouts.size, await stock(), await pendings()]).toEqual([2, 2, ["waiting", "waiting"]]);
  }, 30_000);

  it("closes the first payment when the basket changed, and never holds its stock twice", async () => {
    await checkout({}, [{ productId: "robe", quantity: 4 }]);
    const changed = await checkout({}, [{ productId: "robe", quantity: 5 }]);
    expect(changed.status).toBe(201);
    expect(checkouts().map((made) => [made.status, made.amount])).toEqual([["expired", 12600], ["pending", 15600]]);
    expect([await pendings(), await stock()]).toEqual([["ended", "waiting"], 0]);
  });

  it("makes the order in cash when the shopper changes their mind at the checkout", async () => {
    await checkout();
    const cash = await checkout({ paymentMethod: "cod" });
    expect(cash.json.data.payment).toBeUndefined();
    expect(checkouts()[0]!.status).toBe("expired");
    expect(await orders()).toMatchObject([{ id: cash.json.data.orderId, paymentMethod: "cod", codAmount: 6600 }]);
    expect([await pendings(), await stock()]).toEqual([["ended"], 3]);
  });

  it("gives up what the same phone left waiting elsewhere, even for the last unit", async () => {
    await checkout({}, [{ productId: "sac", quantity: 1 }]);
    expect((await checkout({ checkoutKey: KEY_2 }, [{ productId: "sac", quantity: 1 }])).status).toBe(201);
    expect(await checkout({ checkoutKey: undefined, phone: "0661234567" }, [{ productId: "sac", quantity: 1 }])).toMatchObject({ status: 422, json: { code: "INSUFFICIENT_STOCK" } });
    expect([await pendings(), await stock("sac")]).toEqual([["ended", "waiting"], 0]);
  });

  it("answers with the order when it was paid a moment before the basket changed", async () => {
    const first = await checkout();
    pay.settle(lastRef(), "paid");
    const changed = await checkout({}, [{ productId: "robe", quantity: 1 }]);
    expect(changed.json.data).toMatchObject({ orderId: first.json.data.orderId, total: 6600 });
    expect(changed.json.data.payment).toBeUndefined();
    expect([(await orders()).length, pay.checkouts.size, await stock()]).toEqual([1, 1, 3]);
  });

  it("answers with the order once it was paid", async () => {
    const first = await checkout();
    pay.settle(lastRef(), "paid");
    await status(first.json.data.orderId);
    const again = await checkout();
    expect(again.json.data).toEqual({ orderId: first.json.data.orderId, orderNumber: first.json.data.orderNumber, price: 6000, deliveryFee: 600, total: 6600, couponDiscount: 0 });
    expect(pay.checkouts.size).toBe(1);
  });

  it("opens another payment when the first one failed", async () => {
    const first = await checkout();
    pay.settle(lastRef(), "failed");
    await status(first.json.data.orderId);
    const again = await checkout();
    expect(again.json.data.orderId).toBe(first.json.data.orderId);
    expect(again.json.data.payment.payUrl).not.toBe(first.json.data.payment.payUrl);
    expect(await stock()).toBe(3);
  });
});

describe("the shopper coming back", () => {
  it("sees the order made as soon as it is paid, and nothing of who they are", async () => {
    const { orderId, orderNumber, payment } = (await checkout()).json.data;
    const waiting = await call("GET", `/store/payments/${orderId}`);
    expect(waiting.headers.get("Cache-Control")).toBe("no-store");
    expect(waiting.json.data).toMatchObject({ state: "waiting", payUrl: payment.payUrl, total: 6600, test: false });
    pay.settle(lastRef(), "paid");
    await d1.db.update(schema.payments).set({ checkedAt: null });
    const paid = await status(orderId);
    expect(paid).toEqual({ orderId, orderNumber, method: "chargily", price: 6000, deliveryFee: 600, couponDiscount: 0, total: 6600, state: "paid", payUrl: null, endsAt: paid.endsAt, test: false });
    expect(await orders()).toMatchObject([{ id: orderId, orderNumber, paymentMethod: "chargily", paidOnline: 6600, codAmount: 0, status: "confirmed", customerName: "Amel Kaci", phone: "0551234567" }]);
  });

  it("is told nothing of an order it does not name", async () => {
    expect(await call("GET", "/store/payments/nope")).toMatchObject({ status: 404, json: { code: "PAYMENT_NOT_FOUND" } });
    expect((await call("POST", "/store/payments/nope/retry", {})).status).toBe(404);
    expect((await call("POST", "/store/payments/nope/cash")).status).toBe(404);
  });

  it("tries again after a refusal, or pays on delivery", async () => {
    const { orderId, payment } = (await checkout()).json.data;
    pay.settle(lastRef(), "failed");
    expect(await status(orderId)).toMatchObject({ state: "failed", payUrl: null });
    const again = await call("POST", `/store/payments/${orderId}/retry`, { paymentReturnUrl: "https://boutique.example.com/fr/payment" });
    expect(again.json.data.state).toBe("waiting");
    expect(again.json.data.payUrl).not.toBe(payment.payUrl);
    expect(checkouts()[1]).toMatchObject({ success_url: `https://boutique.example.com/fr/payment?order=${orderId}`, amount: 6600 });
    const cash = await call("POST", `/store/payments/${orderId}/cash`);
    expect(cash.json.data).toMatchObject({ state: "cash", payUrl: null });
    expect(checkouts()[1]!.status).toBe("expired");
    expect(await orders()).toMatchObject([{ id: orderId, paymentMethod: "cod", codAmount: 6600, paidOnline: 0, status: "new" }]);
    expect(await stock()).toBe(3);
  });

  it("is not asked for cash when the payment went through meanwhile", async () => {
    const { orderId } = (await checkout()).json.data;
    pay.settle(lastRef(), "paid");
    expect((await call("POST", `/store/payments/${orderId}/cash`)).json.data.state).toBe("paid");
    expect(await orders()).toMatchObject([{ codAmount: 0, paidOnline: 6600 }]);
  });

  it("finds no order once the time is up, and can order again", async () => {
    const { orderId } = (await checkout()).json.data;
    await sweepPayments(context(31));
    expect(await status(orderId)).toMatchObject({ state: "ended", payUrl: null });
    expect(await call("POST", `/store/payments/${orderId}/retry`, {})).toMatchObject({ status: 409, json: { code: "PAYMENT_NOT_WAITING" } });
    expect(await call("POST", `/store/payments/${orderId}/cash`)).toMatchObject({ status: 409, json: { code: "PAYMENT_NOT_WAITING" } });
    expect(await stock()).toBe(5);
    expect((await checkout()).status).toBe(201);
  });
});

describe("Chargily's webhook", () => {
  it("makes the order, however many times it comes", async () => {
    const { orderId } = (await checkout()).json.data;
    pay.settle(lastRef(), "paid");
    const answers = await Promise.all([webhook(lastRef()), webhook(lastRef()), webhook(lastRef())]);
    expect(answers.map((answer) => answer.status)).toEqual([200, 200, 200]);
    expect(await orders()).toMatchObject([{ id: orderId, paidOnline: 6600 }]);
    expect((await d1.db.select().from(schema.businessEvents).where(eq(schema.businessEvents.type, "order.paid")).all()).length).toBe(1);
  });

  it("is refused without its signature, before anything is read", async () => {
    await checkout();
    pay.settle(lastRef(), "paid");
    expect(await webhook(lastRef(), { signature: "0".repeat(64) })).toMatchObject({ status: 401, json: { code: "INVALID_WEBHOOK_PAYLOAD" } });
    expect((await call("POST", "/webhooks/payments/chargily", "{}")).status).toBe(401);
    expect((await call("POST", "/webhooks/payments/stripe", "{}")).status).toBe(401);
    expect(await orders()).toEqual([]);
  });

  it("is only a reason to ask: what it says is not believed", async () => {
    await checkout();
    pay.settle(lastRef(), "paid");
    const said = await pay.webhook(lastRef());
    pay.settle(lastRef(), "processing");
    expect((await call("POST", "/webhooks/payments/chargily", said.body, { signature: said.headers.get("signature")! })).status).toBe(200);
    await Promise.all(later);
    expect(await orders()).toEqual([]);
  });

  it("is acknowledged for another shop's payment on the same account", async () => {
    const elsewhere = await pay.fetch("https://pay.chargily.net/api/v2/checkouts", { method: "POST", headers: { Authorization: `Bearer ${LIVE_KEY}` }, body: JSON.stringify({ amount: 900, currency: "dzd", success_url: "https://other.example" }) });
    const { id } = (await elsewhere.json()) as { id: string };
    pay.settle(id, "paid");
    expect((await webhook(id)).status).toBe(200);
    expect(await orders()).toEqual([]);
  });

  it("still settles what was opened before the App was turned off", async () => {
    await checkout();
    await config({ enabled: false });
    pay.settle(lastRef(), "paid");
    await webhook(lastRef());
    expect((await orders()).length).toBe(1);
  });
});

describe("the schedule", () => {
  it("makes the order of a payment no webhook told of", async () => {
    await checkout();
    pay.settle(lastRef(), "paid");
    expect(await sweepPayments(context(1))).toEqual({ given: 0, read: 0 });
    expect(await sweepPayments(context(5))).toEqual({ given: 0, read: 1 });
    expect((await orders()).length).toBe(1);
  });

  it("gives the stock back when nobody paid in time, and closes the payment", async () => {
    await checkout();
    await sweepPayments(context(29));
    expect(await stock()).toBe(3);
    await sweepPayments(context(31));
    expect([await stock(), checkouts()[0]!.status, await pendings()]).toEqual([5, "expired", ["ended"]]);
  });

  it("makes the order when it was paid in the last second", async () => {
    await checkout();
    pay.settle(lastRef(), "paid");
    await sweepPayments(context(31));
    expect([(await orders()).length, await stock()]).toEqual([1, 3]);
  });

  it("waits for a provider that does not answer, then gives the stock back all the same", async () => {
    await checkout();
    vi.stubGlobal("fetch", () => Promise.reject(new TypeError("fetch failed")));
    await sweepPayments(context(31));
    expect([await stock(), await pendings()]).toEqual([3, ["waiting"]]);
    await sweepPayments(context(31 + PAYMENT_LIMITS.holdUnknownMs / 60_000));
    expect([await stock(), await pendings()]).toEqual([5, ["ended"]]);
    vi.stubGlobal("fetch", pay.fetch);
    pay.settle(lastRef(), "paid");
    await sweepPayments(context(80));
    expect(await orders()).toMatchObject([{ paidOnline: 6600 }]);
    expect(await stock()).toBe(3);
  });

  it("closes a payment that was never opened", async () => {
    await checkout();
    await d1.db.update(schema.payments).set({ state: "creating", reference: null, payUrl: null });
    await sweepPayments(context(6));
    expect(await d1.db.select().from(schema.payments).get()).toMatchObject({ state: "failed", problem: "never_opened" });
  });
});

describe("a test key", () => {
  it("goes the whole way and counts as no money", async () => {
    setUp("test_sk_fakefakefakefake");
    await config({ secretKey: "test_sk_fakefakefakefake" });
    const { orderId } = (await checkout()).json.data;
    expect((await status(orderId)).test).toBe(true);
    pay.settle(lastRef(), "paid");
    await webhook(lastRef());
    expect(await orders()).toMatchObject([{ id: orderId, paymentMethod: "chargily", paymentTest: true, paidOnline: 0, codAmount: 6600 }]);
  });
});

describe("Order Protection", () => {
  const protect = async (action: "spam" | "flag") => {
    await d1.db.insert(schema.storeOrderProtectionConfig).values({ id: "cfg", storeId: STORE, enabled: true, createdAt: T, updatedAt: T });
    await d1.db.insert(schema.orderRules).values({ id: "rule", name: "R", mode: "active", action, conditionsJson: JSON.stringify([{ key: "phone", op: "one_of", value: ["0551234567"] }]), createdAt: T, updatedAt: T });
  };
  const attempts = () => d1.db.select().from(schema.orderAttempts).all();

  it("takes no money for an order it would hold, and holds it in cash", async () => {
    await protect("spam");
    expect(await checkout()).toMatchObject({ status: 409, json: { code: "PAYMENT_METHOD_UNAVAILABLE", context: { reason: "cash_only" } } });
    expect([pay.checkouts.size, await pendings(), await stock()]).toEqual([0, [], 5]);
    expect((await checkout({ paymentMethod: "cod" })).status).toBe(201);
    expect(await attempts()).toMatchObject([{ outcome: "spam" }]);
  });

  it("remembers the attempt, and which order it became", async () => {
    await protect("flag");
    const { orderId, orderNumber } = (await checkout()).json.data;
    expect(await attempts()).toMatchObject([{ outcome: "flagged", orderId: null, orderNumber }]);
    pay.settle(lastRef(), "paid");
    await webhook(lastRef());
    expect(await attempts()).toMatchObject([{ outcome: "flagged", orderId, orderNumber }]);
  });
});

describe("who paid", () => {
  const PAYER = { name: "Karim", email: "karim@example.com", phone: "0661000000" };
  const paid = () => d1.db.select().from(schema.payments).all();

  it("is read with the payment, whoever tells the store of it", async () => {
    await checkout();
    pay.types(lastRef(), PAYER);
    pay.settle(lastRef(), "paid");
    await webhook(lastRef());
    expect((await paid()).map((row) => JSON.parse(row.payerJson!))).toEqual([PAYER]);
    expect(await orders()).toMatchObject([{ customerName: "Amel Kaci", phone: "0551234567", customerEmail: "karim@example.com" }]);
  });

  it("is never told to a shopper, nor asked before the payment is made", async () => {
    const { orderId } = (await checkout()).json.data;
    pay.types(lastRef(), PAYER);
    const asked = vi.fn(pay.fetch);
    vi.stubGlobal("fetch", asked);
    await status(orderId);
    expect(asked).toHaveBeenCalledTimes(1);
    pay.settle(lastRef(), "paid");
    await d1.db.update(schema.payments).set({ checkedAt: null });
    expect(JSON.stringify(await status(orderId))).not.toMatch(/karim|0661/i);
    expect(asked).toHaveBeenCalledTimes(3);
    await status(orderId);
    expect(asked).toHaveBeenCalledTimes(3);
  });

  it.each([500, "drop", "html", 404] as const)("is read later when Chargily does not say (%s): the order never waits for it", async (how) => {
    const { orderId } = (await checkout()).json.data;
    pay.types(lastRef(), PAYER);
    pay.settle(lastRef(), "paid");
    pay.failNext(how, "/customers");
    await webhook(lastRef());
    expect(await orders()).toMatchObject([{ id: orderId, paidOnline: 6600, customerEmail: null }]);
    pay.failNext(how, "/customers");
    await sweepPayments(context(5));
    expect((await paid())[0]!.payerJson).toBeNull();
    await sweepPayments(context(10));
    expect(JSON.parse((await paid())[0]!.payerJson!)).toEqual(PAYER);
    expect(await orders()).toMatchObject([{ customerEmail: "karim@example.com" }]);
  });

  it("does not wait behind payments nobody can read any more", async () => {
    await checkout();
    pay.types(lastRef(), PAYER);
    pay.settle(lastRef(), "paid");
    pay.failNext(500, "/customers");
    await webhook(lastRef());
    const row = (await paid())[0]!;
    for (let n = 0; n < PAYMENT_LIMITS.payers; n++) await d1.db.insert(schema.payments).values({ ...row, id: `lost-${n}`, reference: null, checkedAt: T, paidAt: context(-60).now.toISOString() });
    await sweepPayments(context(5));
    await sweepPayments(context(10));
    expect(JSON.parse((await paid()).find(({ id }) => id === row.id)!.payerJson!)).toEqual(PAYER);
  });

  it("is no longer asked for after a day", async () => {
    await checkout();
    pay.types(lastRef(), PAYER);
    pay.settle(lastRef(), "paid");
    pay.failNext(500, "/customers");
    await webhook(lastRef());
    const asked = vi.fn(pay.fetch);
    vi.stubGlobal("fetch", asked);
    await sweepPayments(context(24 * 60 + 5));
    expect(asked).not.toHaveBeenCalled();
  });

  it("is given to Chargily when the order has an email, also on another try", async () => {
    await d1.db.update(schema.stores).set({ checkoutFormJson: JSON.stringify({ email: "optional" }) });
    const { orderId } = (await checkout({ email: "Amel@Example.com" })).json.data;
    pay.settle(lastRef(), "failed");
    await status(orderId);
    await retryPayment(context(1), orderId, { locale: "fr", returnUrl: "https://boutique.example.com/payment" });
    const given = checkouts().map((row) => pay.customers.get(row.customer_id as string));
    expect(given).toMatchObject(Array(2).fill({ name: "Amel Kaci", phone: "0551234567", email: "amel@example.com" }));
  });
});

describe("a store that takes no cash on delivery", () => {
  const noCash = () => d1.db.update(schema.stores).set({ cashOnDelivery: false });
  const refused = { status: 409, json: { code: "PAYMENT_METHOD_UNAVAILABLE", context: { method: "cod", reason: "online_only" } } };

  it("says so to its storefront, and nothing changes for the others", async () => {
    expect((await call("GET", "/store/config")).json.data.cashOnDelivery).toBe(true);
    await noCash();
    expect((await call("GET", "/store/config")).json.data).toMatchObject({ cashOnDelivery: false, payments: [{ method: "chargily" }] });
  });

  it.each([["cod"], [""], [null], [undefined]])("refuses an order to be paid on delivery, however it says so (%j), and keeps nothing", async (paymentMethod) => {
    await noCash();
    expect(await checkout({ paymentMethod })).toMatchObject(refused);
    expect([await orders(), await pendings(), await stock()]).toEqual([[], [], 5]);
  });

  it("takes the same order paid online", async () => {
    await noCash();
    const { orderId } = (await checkout()).json.data;
    pay.settle(lastRef(), "paid");
    await webhook(lastRef());
    expect(await orders()).toMatchObject([{ id: orderId, paidOnline: 6600, codAmount: 0 }]);
  });

  it("lets nobody change their mind to cash, even when it was turned off after they left to pay", async () => {
    const { orderId } = (await checkout()).json.data;
    await noCash();
    expect(await call("POST", `/store/payments/${orderId}/cash`)).toMatchObject(refused);
    expect([await pendings(), lastRef() && checkouts().at(-1)!.status]).toEqual([["waiting"], "pending"]);
    pay.settle(lastRef(), "failed");
    expect(await status(orderId)).toMatchObject({ state: "failed" });
    expect((await call("POST", `/store/payments/${orderId}/retry`, {})).json.data).toMatchObject({ state: "waiting" });
  });

  it("answers an order already made in cash as it is", async () => {
    const { orderId } = (await checkout()).json.data;
    expect((await call("POST", `/store/payments/${orderId}/cash`)).json.data).toMatchObject({ state: "cash" });
    await noCash();
    expect((await call("POST", `/store/payments/${orderId}/cash`)).json.data).toMatchObject({ state: "cash" });
    expect((await checkout({ paymentMethod: "cod" })).status).toBe(201);
    expect(await orders()).toHaveLength(1);
  });

  it("takes a paid order it would have held for a look, and flags it", async () => {
    await noCash();
    await d1.db.insert(schema.storeOrderProtectionConfig).values({ id: "cfg", storeId: STORE, enabled: true, createdAt: T, updatedAt: T });
    await d1.db.insert(schema.orderRules).values({ id: "rule", name: "R", mode: "active", action: "spam", conditionsJson: JSON.stringify([{ key: "phone", op: "one_of", value: ["0551234567"] }]), createdAt: T, updatedAt: T });
    const { orderId } = (await checkout()).json.data;
    pay.settle(lastRef(), "paid");
    await webhook(lastRef());
    expect(await d1.db.select().from(schema.orderAttempts).all()).toMatchObject([{ outcome: "flagged", orderId }]);
  });
});

describe("a provider that can do less than Chargily", () => {
  it("is followed the same way: nothing here knows one by name", async () => {
    const other = fakeProvider({ live: true });
    const setups: PaymentContext["setups"] = async () => ({ provider: other, feePayer: "store", enabled: true });
    const { orderId } = (await checkout()).json.data;
    pay.settle(lastRef(), "failed");
    await status(orderId);
    const back = { locale: "fr" as const, returnUrl: "https://boutique.example.com/payment" };
    const retried = await retryPayment(context(1, { setups }), orderId, back);
    expect(retried?.payUrl).toMatch(/^https:\/\/fake\.example\/pay\//);
    const reference = [...other.payments.keys()][0]!;
    await expect(payInCash(context(2, { setups }), orderId)).resolves.toMatchObject({ state: "cash" });
    other.settle(reference, "paid");
    await sweepPayments(context(8, { setups }));
    expect(await orders()).toMatchObject([{ id: orderId, paidOnline: 6600, codAmount: 0 }]);
    expect(await paymentStatus(context(9, { setups }), orderId)).toMatchObject({ state: "paid" });
  });
});
