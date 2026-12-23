/**
 * An order waiting for its payment, on real D1: what is held, that nothing
 * sees it before it is paid, that it becomes one order however many times and
 * from however many places it is settled, and that it gives everything back
 * when nobody pays.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { createTestD1, type TestD1 } from "../../cod-server/src/test-utils/d1";
import * as schema from "../db/schema";
import { sweepPendingToAbandoned } from "../queries/abandoned-orders";
import { CouponNotApplicableError } from "../queries/checkout-coupon";
import { loadCatalogSnapshot } from "../queries/catalog-snapshot";
import { createStoreOrder, planStoreOrder, type StoreOrderToPlan } from "../queries/store";
import { normalizeOrderLines } from "../queries/cart";
import { staff } from "../../cod-server/src/test-utils/events";
import { orderPayments, recordRefund } from "./order-payments";
import { UNKNOWN_PAYER, type Payer } from "./payer";
import type { ProviderPayment } from "./provider";
import { AlreadyWaitingError, endPendingOrder, holdForPayment, onlineTotal, payAgain, payerRead, payersToRead, paymentClosed, paymentOpened, paymentsOf, pendingOrder, placeInCash, settlePayment } from "./pending";

let d1: TestD1;
const T = "2026-12-23T10:00:00.000Z";
const at = (minutes: number) => new Date(Date.parse(T) + minutes * 60_000).toISOString();
const START = { provider: "chargily", live: true, currency: "DZD" };

beforeAll(async () => {
  d1 = await createTestD1();
}, 120_000);
afterAll(async () => d1?.dispose());

beforeEach(async () => {
  for (const table of ["business_events", "order_attribution", "order_products", "stock_movements", "payments", "pending_orders", "abandoned_orders", "shipments", "orders", "coupons", "customers", "product_variants", "products", "stores", "users"]) await d1.db.run(sql.raw(`DELETE FROM ${table}`));
  await d1.db.insert(schema.stores).values({ id: "s1", name: "Boutique", lang: "fr", createdAt: T, updatedAt: T });
  await d1.db.insert(schema.users).values({ id: "u1", name: "Samira", email: "samira@example.com", role: "admin", createdAt: new Date(T), updatedAt: new Date(T) } as never);
  await d1.db.insert(schema.products).values([
    { id: "robe", name: "Robe", handle: "robe", price: 3000, sku: "ROBE", status: "ACTIVE", trackInventory: true, inventory: 5, lowStockThreshold: 3, createdAt: T, updatedAt: T },
    { id: "carte", name: "Carte", handle: "carte", price: 200, sku: "CARTE", status: "ACTIVE", trackInventory: false, inventory: 0, createdAt: T, updatedAt: T },
  ]);
});

const draft = (change: Partial<StoreOrderToPlan> = {}): StoreOrderToPlan => ({
  customerId: "shopper",
  customerName: "Amel Kaci",
  phone: "0551234567",
  wilayaId: 16,
  communeId: "c-16-001",
  deliveryType: "home",
  address: "Rue 1",
  quantity: 1,
  items: [{ productId: "robe", productName: "Robe", quantity: 2 }, { productId: "carte", productName: "Carte", quantity: 1 }],
  deliveryFee: 600,
  locale: "fr",
  ...change,
});

async function hold(change: Partial<StoreOrderToPlan> = {}, now = T, start = START) {
  const data = draft(change);
  const held = await holdForPayment(d1.db, planStoreOrder(data, await loadCatalogSnapshot(d1.db, normalizeOrderLines(data), now), now), start, now);
  await paymentOpened(d1.db, held.paymentId, { reference: `ref-${held.paymentId}`, payUrl: "https://pay.example/1" }, now);
  return held;
}
const read = (held: { paymentId: string; total: number }, state: ProviderPayment["state"], change: Partial<ProviderPayment> = {}): ProviderPayment => ({ reference: `ref-${held.paymentId}`, state, paymentId: held.paymentId, amountMinor: held.total * 100, currency: "DZD", live: true, storeFeeMinor: 9900, shopperFeeMinor: 0, payerId: null, ...change });
const order = (id: string) => d1.db.select().from(schema.orders).where(eq(schema.orders.id, id)).get();
const count = async (table: string) => (await d1.db.get<{ n: number }>(sql.raw(`SELECT count(*) AS n FROM ${table}`)))!.n;
const stock = async (id = "robe") => (await d1.db.select({ n: schema.products.inventory }).from(schema.products).where(eq(schema.products.id, id)).get())!.n;
const events = async () => (await d1.db.select({ type: schema.businessEvents.type }).from(schema.businessEvents).orderBy(schema.businessEvents.seq).all()).map((row) => row.type);
const told = async (type: string) => (await d1.db.select({ data: schema.businessEvents.data }).from(schema.businessEvents).where(eq(schema.businessEvents.type, type as never)).all()).map((row) => (typeof row.data === "string" ? JSON.parse(row.data) : row.data));
const checkouts = () => d1.db.select().from(schema.abandonedOrders).all();
const coupon = (change: Partial<typeof schema.coupons.$inferInsert> = {}) => d1.db.insert(schema.coupons).values({ id: "k", code: "DIX", kind: "percentage", value: 10, createdAt: T, updatedAt: T, ...change });
const COUPON = { id: "k", code: "DIX", kind: "percentage" as const, value: 10, maxDiscount: null, minSubtotal: null, minQuantity: null, productIds: null };

describe("holding an order for its payment", () => {
  it("takes the stock and nothing else is told: no order, no customer, no event", async () => {
    const held = await hold();
    expect(held).toMatchObject({ total: 6800 });
    expect(await stock()).toBe(3);
    expect([await count("orders"), await count("customers"), await count("business_events")]).toEqual([0, 0, 0]);
    expect(await pendingOrder(d1.db, held.orderId)).toMatchObject({ orderNumber: held.orderNumber, state: "waiting", total: 6800, provider: "chargily", endsAt: at(30) });
    expect(await paymentsOf(d1.db, held.orderId)).toMatchObject([{ id: held.paymentId, state: "waiting", amountMinor: 680_000, currency: "DZD", live: true }]);
  });

  it("takes nothing at all when the stock is short", async () => {
    await expect(hold({ items: [{ productId: "robe", productName: "Robe", quantity: 6 }] })).rejects.toThrow();
    expect([await stock(), await count("pending_orders"), await count("payments"), await count("abandoned_orders")]).toEqual([5, 0, 0, 0]);
  });

  it("holds one order per phone and one per checkout", async () => {
    await hold({ checkoutKey: "key-1" });
    await expect(hold()).rejects.toBeInstanceOf(AlreadyWaitingError);
    await expect(hold({ phone: "0661234567", checkoutKey: "key-1" })).rejects.toMatchObject({ name: "CheckoutAlreadyPlacedError" });
    expect(await stock()).toBe(3);
  });

  it("asks only for whole dinars, and for something", () => {
    expect(onlineTotal({ row: { price: 3000, deliveryFee: 600 } as never })).toBe(3600);
    expect(onlineTotal({ row: { price: 3000, deliveryFee: 600.5 } as never })).toBeNull();
    expect(onlineTotal({ row: { price: 0, deliveryFee: 0 } as never })).toBeNull();
  });
});

describe("an order that is paid", () => {
  it("becomes the order it was held as, with nothing left to collect, confirmed by itself", async () => {
    const held = await hold({ checkoutKey: "key-1", customerEmail: "amel@example.com" });
    const payment = await settlePayment(d1.db, held.paymentId, read(held, "paid"), at(4));
    expect(payment).toMatchObject({ state: "paid", paidAt: at(4), storeFeeMinor: 9900, shopperFeeMinor: 0, problem: null });
    expect(await order(held.orderId)).toMatchObject({ orderNumber: held.orderNumber, price: 6200, deliveryFee: 600, codAmount: 0, paymentMethod: "chargily", paidOnline: 6800, refundedOnline: 0, paymentTest: false, status: "confirmed", confirmedAt: at(4), confirmedBy: null, createdAt: at(4), checkoutKey: "key-1", customerEmail: "amel@example.com" });
    expect(await d1.db.select({ name: schema.orderProducts.productName, quantity: schema.orderProducts.quantity, total: schema.orderProducts.lineTotal }).from(schema.orderProducts).all()).toEqual(expect.arrayContaining([{ name: "Robe", quantity: 2, total: 6000 }, { name: "Carte", quantity: 1, total: 200 }]));
    expect(await stock()).toBe(3);
    expect(await events()).toEqual(["order.created", "stock.low", "order.paid", "order.confirmed"]);
    expect(await pendingOrder(d1.db, held.orderId)).toMatchObject({ state: "placed" });
    expect(await checkouts()).toMatchObject([{ status: "converted", convertedOrderId: held.orderId, paymentMethod: "chargily" }]);
  });

  it("is left to be confirmed when the merchant wants to call", async () => {
    await d1.db.update(schema.stores).set({ confirmPaidOrders: false });
    const held = await hold();
    await settlePayment(d1.db, held.paymentId, read(held, "paid"), at(4));
    expect(await order(held.orderId)).toMatchObject({ status: "new", confirmedAt: null, paidOnline: 6800 });
    expect(await events()).toEqual(["order.created", "stock.low", "order.paid"]);
  });

  it("paid with a test key, received nothing: the courier collects everything", async () => {
    const held = await hold({}, T, { ...START, live: false });
    await settlePayment(d1.db, held.paymentId, read(held, "paid", { live: false }), at(1));
    expect(await order(held.orderId)).toMatchObject({ paymentMethod: "chargily", paymentTest: true, paidOnline: 0, codAmount: 6800 });
    expect(await told("order.paid")).toMatchObject([{ order: { payment: { method: "chargily", test: true, paidOnline: { amount: "0.00" } }, total: { amount: "6800.00" } }, payment: { test: true } }]);
  });

  it("is made once, settled again and by several at once", async () => {
    const held = await hold();
    const settled = await Promise.all(Array.from({ length: 5 }, () => settlePayment(d1.db, held.paymentId, read(held, "paid"), at(2))));
    await settlePayment(d1.db, held.paymentId, read(held, "paid"), at(9));
    expect(settled.map((payment) => payment.state)).toEqual(Array(5).fill("paid"));
    expect([await count("orders"), await count("order_products"), await stock()]).toEqual([1, 2, 3]);
    expect(await order(held.orderId)).toMatchObject({ paidOnline: 6800, createdAt: at(2) });
    expect((await events()).filter((type) => type === "order.created")).toHaveLength(1);
  });

  it("is made even when what it names was deleted, its number taken, or its checkout key used", async () => {
    await coupon();
    const held = await hold({ checkoutKey: "key-1", coupon: COUPON });
    await createStoreOrder(d1.db, { ...draft({ phone: "0661234567", checkoutKey: "key-1" }), customerId: await customer("0661234567"), items: [{ productId: "carte", productName: "Carte", quantity: 1 }], orderNumber: held.orderNumber });
    await d1.db.delete(schema.coupons);
    await d1.db.delete(schema.products).where(eq(schema.products.id, "carte"));
    await settlePayment(d1.db, held.paymentId, read(held, "paid"), at(3));
    const made = (await order(held.orderId))!;
    expect(made).toMatchObject({ couponId: null, couponCode: "DIX", checkoutKey: null, paidOnline: held.total });
    expect(made.orderNumber).not.toBe(held.orderNumber);
    expect(await pendingOrder(d1.db, held.orderId)).toMatchObject({ orderNumber: made.orderNumber });
    expect(await d1.db.select({ id: schema.orderProducts.productId }).from(schema.orderProducts).where(eq(schema.orderProducts.productName, "Carte")).all()).toEqual(expect.arrayContaining([{ id: null }]));
  });
});

describe("who paid", () => {
  const PAYER: Payer = { name: "Amel K", email: "amel@example.com", phone: "0551234567" };
  const customers = () => d1.db.select({ name: schema.customers.name, phone: schema.customers.phone, email: schema.customers.email }).from(schema.customers).all();
  const shown = async (id: string) => (await orderPayments(d1.db, (await order(id))!, null, false)).payments.map((payment) => payment.payer);
  const paidBy = async (payer: Payer | null, change: Partial<StoreOrderToPlan> = {}, payerId: string | null = "cus-1") => {
    const held = await hold(change);
    await settlePayment(d1.db, held.paymentId, read(held, "paid", { payerId }), at(1), payer);
    return held;
  };

  it("is kept beside the payment, and gives an order and its customer the email they lacked, told with the order", async () => {
    const held = await paidBy(PAYER);
    expect(await shown(held.orderId)).toEqual([PAYER]);
    expect(await order(held.orderId)).toMatchObject({ customerName: "Amel Kaci", phone: "0551234567", customerEmail: "amel@example.com" });
    expect(await customers()).toEqual([{ name: "Amel Kaci", phone: "0551234567", email: "amel@example.com" }]);
    expect(JSON.stringify(await told("order.created"))).toContain("amel@example.com");
  });

  it("never replaces the email the shopper gave", async () => {
    const held = await paidBy(PAYER, { customerEmail: "mine@example.com" });
    expect(await order(held.orderId)).toMatchObject({ customerEmail: "mine@example.com" });
    expect(await customers()).toMatchObject([{ email: "mine@example.com" }]);
    expect(await shown(held.orderId)).toEqual([PAYER]);
  });

  it("with another phone, is not the customer: only this order takes their email", async () => {
    const held = await paidBy({ ...PAYER, name: "Karim", phone: "0661000000" });
    expect(await order(held.orderId)).toMatchObject({ customerName: "Amel Kaci", phone: "0551234567", customerEmail: "amel@example.com" });
    expect(await customers()).toMatchObject([{ name: "Amel Kaci", email: null }]);
  });

  it("is asked again for a day when the provider did not say, and never when it knows nobody", async () => {
    const held = await paidBy(null);
    expect(await shown(held.orderId)).toEqual([null]);
    const [unread] = await payersToRead(d1.db, at(0), 5);
    expect(unread).toMatchObject({ id: held.paymentId });
    expect(await payersToRead(d1.db, at(1), 5)).toEqual([]);
    await payerRead(d1.db, unread!, PAYER);
    await payerRead(d1.db, unread!, { ...PAYER, name: "Late" });
    expect(await shown(held.orderId)).toEqual([PAYER]);
    expect(await order(held.orderId)).toMatchObject({ customerEmail: "amel@example.com" });
    expect(await customers()).toMatchObject([{ email: "amel@example.com" }]);
    expect(await payersToRead(d1.db, at(0), 5)).toEqual([]);

    const other = await paidBy(null, { phone: "0771000000" }, null);
    expect(await payersToRead(d1.db, at(0), 5)).toEqual([]);
    expect((await paymentsOf(d1.db, other.orderId))[0]!.payerJson).toBe(JSON.stringify(UNKNOWN_PAYER));
  });

  it("read late, still replaces no email and touches no other customer", async () => {
    const held = await paidBy(null, { customerEmail: "mine@example.com" });
    await customer("0661000000");
    await payerRead(d1.db, { id: held.paymentId, orderId: held.orderId }, { ...PAYER, phone: "0661000000" });
    expect(await order(held.orderId)).toMatchObject({ customerEmail: "mine@example.com" });
    expect((await customers()).map((row) => row.email).sort()).toEqual(["mine@example.com", null].sort());
  });

  it("read late, never replaces the email a customer already has", async () => {
    await customer("0551234567");
    await d1.db.update(schema.customers).set({ email: "known@example.com" });
    const held = await paidBy(null);
    await payerRead(d1.db, { id: held.paymentId, orderId: held.orderId }, PAYER);
    expect(await customers()).toMatchObject([{ email: "known@example.com" }]);
    expect(await order(held.orderId)).toMatchObject({ customerEmail: "amel@example.com" });
  });

  it("read late with another phone, gives the customer no email either", async () => {
    const held = await paidBy(null);
    await payerRead(d1.db, { id: held.paymentId, orderId: held.orderId }, { ...PAYER, phone: "0661000000" });
    expect(await order(held.orderId)).toMatchObject({ customerEmail: "amel@example.com" });
    expect(await customers()).toMatchObject([{ email: null }]);
  });

  it("is kept too for money that comes after the order was made in cash", async () => {
    const held = await hold();
    await placeInCash(d1.db, held.orderId, at(5));
    await settlePayment(d1.db, held.paymentId, read(held, "paid", { payerId: "cus-1" }), at(6), PAYER);
    expect(await order(held.orderId)).toMatchObject({ customerEmail: "amel@example.com", paidOnline: 6800 });
    expect(await shown(held.orderId)).toEqual([PAYER]);
  });
});

const customer = async (phone: string) => {
  await d1.db.insert(schema.customers).values({ id: `c-${phone}`, name: "Other", phone, wilaya: "Alger", createdAt: T });
  return `c-${phone}`;
};

describe("a payment that is not this one", () => {
  it.each([
    ["another amount", { amountMinor: 100 }],
    ["another currency", { currency: "EUR" }],
    ["a test payment for a live one", { live: false }],
    ["another payment's id", { paymentId: "someone-else" }],
    ["another reference", { reference: "ref-other" }],
  ])("%s never makes the order", async (_name, change) => {
    const held = await hold();
    expect(await settlePayment(d1.db, held.paymentId, read(held, "paid", change), at(1))).toMatchObject({ state: "waiting", problem: "mismatch" });
    expect(await count("orders")).toBe(0);
  });

  it("is taken when the provider does not hand our id back", async () => {
    const held = await hold();
    expect(await settlePayment(d1.db, held.paymentId, read(held, "paid", { paymentId: null }), at(1))).toMatchObject({ state: "paid" });
  });
});

describe("an order nobody pays", () => {
  it("gives its stock back once, and the shopper is followed up with how they tried to pay", async () => {
    const held = await hold();
    expect(await sweepPendingToAbandoned(d1.db, new Date(at(45)))).toBe(0);
    expect((await Promise.all([endPendingOrder(d1.db, held.orderId, at(46)), endPendingOrder(d1.db, held.orderId, at(46))])).filter(Boolean)).toHaveLength(1);
    expect([await stock(), await count("orders"), await count("customers")]).toEqual([5, 0, 0]);
    expect((await d1.db.select().from(schema.stockMovements).all()).map((row) => [row.delta, row.qtyBefore, row.qtyAfter])).toEqual([[-2, 5, 3], [2, 3, 5]]);
    expect(await sweepPendingToAbandoned(d1.db, new Date(at(47)))).toBe(1);
    expect(await checkouts()).toMatchObject([{ status: "abandoned", paymentMethod: "chargily", customerName: "Amel Kaci", phone: "0551234567", price: 6200, itemCount: 2 }]);
  });

  it("keeps the checkout the storefront recorded, and marks it", async () => {
    await d1.db.insert(schema.abandonedOrders).values({ id: "a1", sessionId: "tab-1", customerName: "Amel", phone: "0551234567", productName: "Robe", status: "pending", createdAt: T, updatedAt: T });
    await hold({ checkoutSession: "tab-1" });
    expect(await checkouts()).toMatchObject([{ id: "a1", customerName: "Amel", paymentMethod: "chargily", status: "pending" }]);
  });

  it("can be paid again while it waits, a little longer but not for ever", async () => {
    const held = await hold();
    await paymentClosed(d1.db, held.paymentId, "failed", null, at(10));
    const again = (await payAgain(d1.db, held.orderId, START, at(20)))!;
    expect(again.total).toBe(6800);
    expect(await pendingOrder(d1.db, held.orderId)).toMatchObject({ state: "waiting", endsAt: at(50) });
    await payAgain(d1.db, held.orderId, START, at(45));
    expect(await pendingOrder(d1.db, held.orderId)).toMatchObject({ endsAt: at(60) });
    expect(await payAgain(d1.db, held.orderId, START, at(60))).toBeNull();
    await endPendingOrder(d1.db, held.orderId, at(61));
    expect(await payAgain(d1.db, held.orderId, START, at(30))).toBeNull();
    expect(await paymentsOf(d1.db, held.orderId)).toHaveLength(3);
  });

  it("paid late, is an order all the same: with its stock when there is some, and saying so when there is none", async () => {
    const first = await hold();
    await endPendingOrder(d1.db, first.orderId, at(31));
    await settlePayment(d1.db, first.paymentId, read(first, "paid"), at(40));
    expect([await stock(), (await order(first.orderId))?.paidOnline]).toEqual([3, 6800]);

    const second = await hold({ phone: "0661234567" }, at(41));
    await endPendingOrder(d1.db, second.orderId, at(80));
    await d1.db.update(schema.products).set({ inventory: 1 }).where(eq(schema.products.id, "robe"));
    expect(await settlePayment(d1.db, second.paymentId, read(second, "paid"), at(90))).toMatchObject({ state: "paid", problem: "no_stock" });
    expect([await stock(), (await order(second.orderId))?.paidOnline]).toEqual([1, 6800]);
  });
});

describe("cash on delivery after all", () => {
  it("makes an ordinary order of it, once", async () => {
    const held = await hold();
    await paymentClosed(d1.db, held.paymentId, "expired", null, at(5));
    expect(await placeInCash(d1.db, held.orderId, at(5))).toBe("placed");
    expect(await placeInCash(d1.db, held.orderId, at(6))).toBe("already");
    expect(await order(held.orderId)).toMatchObject({ paymentMethod: "cod", paidOnline: 0, codAmount: 6800, status: "new", confirmedAt: null });
    expect([await stock(), await count("orders")]).toEqual([3, 1]);
  });

  it("paid online all the same, has nothing left to collect; paid twice, keeps both and owes one back", async () => {
    const held = await hold();
    await placeInCash(d1.db, held.orderId, at(5));
    await settlePayment(d1.db, held.paymentId, read(held, "paid"), at(6));
    expect(await order(held.orderId)).toMatchObject({ paymentMethod: "chargily", paidOnline: 6800, codAmount: 0 });
    await d1.db.insert(schema.payments).values({ id: "p2", orderId: held.orderId, provider: "chargily", live: true, state: "waiting", amountMinor: 680_000, currency: "DZD", reference: "ref-p2", createdAt: at(6), updatedAt: at(6) });
    await Promise.all([1, 2, 3].map(() => settlePayment(d1.db, "p2", read({ paymentId: "p2", total: 6800 }, "paid"), at(7))));
    const twice = (await order(held.orderId))!;
    expect(twice).toMatchObject({ paidOnline: 13_600, codAmount: 0 });
    expect(await orderPayments(d1.db, twice, null, false)).toMatchObject({ toRefund: 6800, payments: [{ state: "paid" }, { state: "paid" }] });
    expect(await told("order.paid")).toHaveLength(2);
  });

  it("paid with a test key meanwhile, still collects everything", async () => {
    const held = await hold({}, T, { ...START, live: false });
    await placeInCash(d1.db, held.orderId, at(5));
    await settlePayment(d1.db, held.paymentId, read(held, "paid", { live: false }), at(6));
    expect(await order(held.orderId)).toMatchObject({ paymentMethod: "chargily", paymentTest: true, paidOnline: 0, codAmount: 6800 });
  });

  it("a payment read as paid is never closed after", async () => {
    const held = await hold();
    await settlePayment(d1.db, held.paymentId, read(held, "paid"), at(4));
    await paymentClosed(d1.db, held.paymentId, "expired", "never_answered", at(5));
    expect(await d1.db.select().from(schema.payments).get()).toMatchObject({ state: "paid", problem: null, checkedAt: at(4) });
  });
});

describe("money given back", () => {
  const REFUNDER = staff("u1", "Samira");
  const paid = async () => {
    const held = await hold();
    await settlePayment(d1.db, held.paymentId, read(held, "paid"), at(1));
    return held;
  };
  const refund = (held: { orderId: string; paymentId: string }, amount: number, refunded = 0) => recordRefund(d1.db, { orderId: held.orderId, paymentId: held.paymentId, amount, refunded, now: at(9) }, REFUNDER);

  it("is written on the payment and the order, once for one press, and told", async () => {
    const held = await paid();
    expect((await Promise.all([refund(held, 1800), refund(held, 1800)])).sort()).toEqual(["changed", "recorded"]);
    expect(await order(held.orderId)).toMatchObject({ paidOnline: 6800, refundedOnline: 1800, codAmount: 1800 });
    expect(await paymentsOf(d1.db, held.orderId)).toMatchObject([{ refundedMinor: 180_000, refundedAt: at(9), refundedBy: "u1" }]);
    expect(await told("order.refunded")).toMatchObject([{ payment: { amount: { amount: "1800.00" } }, order: { payment: { refunded: { amount: "1800.00" } } } }]);
    expect(await refund(held, 5001, 1800)).toBe("too_much");
    expect(await refund(held, 5000, 1800)).toBe("recorded");
    expect(await order(held.orderId)).toMatchObject({ refundedOnline: 6800, codAmount: 6800 });
  });

  it("is never more than was received: not for a test payment, an unpaid one, or another order's", async () => {
    const held = await hold({}, T, { ...START, live: false });
    expect(await refund(held, 100)).toBe("not_found");
    await settlePayment(d1.db, held.paymentId, read(held, "paid", { live: false }), at(1));
    expect(await refund(held, 100)).toBe("not_refundable");
    expect(await refund({ ...held, orderId: "other" }, 100)).toBe("not_found");
  });
});

describe("a coupon", () => {
  it("held by a waiting order is a use taken, given back when nobody pays, and never refused once paid", async () => {
    await coupon({ usageLimit: 1 });
    const held = await hold({ coupon: COUPON });
    await expect(hold({ phone: "0661234567", coupon: COUPON })).rejects.toBeInstanceOf(CouponNotApplicableError);
    await endPendingOrder(d1.db, held.orderId, at(31));
    const other = await hold({ phone: "0661234567", coupon: COUPON }, at(32));
    await settlePayment(d1.db, other.paymentId, read(other, "paid"), at(33));
    await settlePayment(d1.db, held.paymentId, read(held, "paid"), at(34));
    expect(await count("orders")).toBe(2);
  });
});
