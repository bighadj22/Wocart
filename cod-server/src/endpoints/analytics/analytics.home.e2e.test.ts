/**
 * What the home page asks besides the orders, on a real D1: the store's money
 * over its last days, each part on the day it happened and priced by the
 * rules of the order's page and the Ads report; and what waits, counted as
 * its own page counts it, for who may open that page.
 */
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "@/db/schema";
import { ADMIN, apiAs, staff } from "@/test-utils/api";
import { createTestD1, type TestD1 } from "@/test-utils/d1";
import { plansOf } from "@/test-utils/plans";
import { storeMoney } from "../../../../cod-shared/finance/store-money";
import { buildAdsReport, deliveryCostOf, loadReportFacts, outcomeOf } from "../../../../cod-shared/marketing/report";
import { toDo } from "../../../../cod-shared/queries/to-do";
import { storeDayOf } from "../../../../cod-shared/time/store-day";
import analyticsRouter from "./routes";

let d1: TestD1;
const NOW = "2026-12-15T10:00:00.000Z";
const api = (user = ADMIN) => apiAs(d1, user, { "/api/analytics": analyticsRouter });
const money = async (days = 7) => (await api().get(`/api/analytics/money?days=${days}`)).body.data;
const waiting = async (user = ADMIN) => (await api(user).get("/api/analytics/to-do")).body.data;

interface Parcel {
  deliveredAt?: string | null;
  returnedAt?: string | null;
  cancelledAt?: string | null;
  handoffState?: "accepted" | "unknown" | "submitting";
  kind?: "carrier" | "driver";
  cod?: number;
  fee?: number;
  driverFee?: number;
  shippingCost?: number | null;
  returnFee?: number | null;
  lines?: Array<[quantity: number, returned: number, unitCost: number | null]>;
}

let parcels = 0;
async function parcel({ deliveredAt = null, returnedAt = null, cancelledAt = null, handoffState = "accepted", kind = "carrier", cod = 3000, fee = 400, driverFee = 0, shippingCost = null, returnFee = null, lines = [] }: Parcel) {
  const id = `o${(parcels += 1)}`;
  await d1.db.insert(schema.orders).values({ id, orderNumber: id, customerId: "c1", customerName: "Amel", phone: "0551234567", price: cod - fee, deliveryFee: fee, status: "ready", createdAt: "2026-10-01T08:00:00.000Z", updatedAt: NOW } as never);
  await d1.db.insert(schema.shipments).values({ id: `s-${id}`, orderId: id, kind, companyId: kind === "carrier" ? "zr" : null, driverId: kind === "driver" ? "d1" : null, handoffState, carrierParcelId: `p-${id}`, deliveryType: "home", codAmount: cod, driverFee, shippingCost, returnFee, deliveredAt, returnedAt, cancelledAt, revision: id, createdAt: "2026-10-01T09:00:00.000Z", updatedAt: NOW });
  for (const [index, [quantity, returnedQuantity, unitCost]] of lines.entries())
    await d1.db.insert(schema.orderProducts).values({ id: `${id}-${index}`, orderId: id, productName: "Robe", quantity, returnedQuantity, unitCost, pricePerUnit: 1000, lineTotal: 1000 * quantity, createdAt: NOW } as never);
}

const account = (accountId: string, currency: string, followed = true) => d1.db.insert(schema.marketingAccounts).values({ platform: "meta", accountId, name: accountId, currency, timezoneName: "Africa/Algiers", followed, createdAt: NOW, updatedAt: NOW });
const COUNTS = { impressions: 0, reach: 0, clicks: 0, linkClicks: 0, outboundClicks: 0, landingPageViews: 0, videoPlays: 0, video3sViews: 0, videoThruplays: 0, videoP25: 0, videoP50: 0, videoP75: 0, videoP95: 0, videoP100: 0, purchases: 0, purchaseValueMicros: 0, leads: 0, checkouts: 0, addsToCart: 0, contentViews: 0, messagingStarted: 0 };
const spent = (accountId: string, currency: string, day: string, units: number, adId = `ad-${accountId}`) =>
  d1.db.insert(schema.marketingDaily).values({ platform: "meta", adId, day, accountId, campaignId: "c", adsetId: "s", currency, spendMicros: units * 1_000_000, ...COUNTS, fetchedAt: NOW });
const rate = (currency: "USD" | "EUR", validFrom: string, dinars: number) => d1.db.insert(schema.exchangeRates).values({ id: `${currency}-${validFrom}`, currency, centimesPerUnit: dinars * 100, validFrom, createdAt: NOW });
const cost = (id: string, category: string, charge: string, amount: number, currency: string, validFrom: string) =>
  d1.db.insert(schema.costs).values({ id, seriesId: id, name: id, category, charge, amountMinor: amount * 100, currency, validFrom, revision: id, createdAt: NOW, updatedAt: NOW } as never);

beforeAll(async () => {
  d1 = await createTestD1();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(NOW));
}, 120_000);
afterAll(async () => {
  vi.useRealTimers();
  await d1?.dispose();
});
beforeEach(async () => {
  for (const table of ["marketing_daily", "marketing_accounts", "marketing_account_rates", "exchange_rates", "costs", "order_products", "shipments", "abandoned_orders", "reviews", "orders", "drivers", "delivery_companies", "customers", "product_variants", "products"]) await d1.db.run(sql.raw(`delete from ${table}`));
  await d1.db.insert(schema.stores).values({ id: "s", name: "Store", createdAt: NOW, updatedAt: NOW } as never).onConflictDoNothing();
  await d1.db.insert(schema.customers).values({ id: "c1", name: "Amel", phone: "0551234567", wilaya: "Alger", createdAt: NOW } as never);
  await d1.db.insert(schema.deliveryCompanies).values({ id: "zr", name: "ZR", nameAr: "ZR", code: "zr", provider: "zr_express", createdAt: NOW, updatedAt: NOW } as never);
  await d1.db.insert(schema.drivers).values({ id: "d1", firstName: "Ali", lastName: "B", phone: "0661000000", createdAt: NOW, updatedAt: NOW } as never);
});

describe("the money", () => {
  it("is nothing for a store that has not started", async () => {
    expect(await money()).toEqual({ from: "2026-12-09", to: "2026-12-15", collected: 0, delivered: 0, returned: 0, days: [], previous: { collected: 0, delivered: 0, returned: 0 }, goodsCost: 0, unknownCostUnits: 0, deliveryCost: 0, unpricedParcels: 0, ads: 0, costs: 0, missingRates: [] });
  });

  it("counts a parcel on the store day it was delivered or came back, whenever it was ordered", async () => {
    await parcel({ deliveredAt: "2026-12-08T23:00:00.000Z", cod: 1 });
    await parcel({ deliveredAt: "2026-12-15T22:59:59.999Z", cod: 2 });
    await parcel({ deliveredAt: "2026-12-15T23:00:00.000Z", cod: 4 });
    await parcel({ deliveredAt: "2026-12-08T22:59:59.999Z", cod: 8 });
    await parcel({ deliveredAt: "2026-12-01T23:00:00.000Z", cod: 16 });
    await parcel({ deliveredAt: "2026-12-01T22:59:59.999Z", cod: 32 });
    await parcel({ returnedAt: "2026-12-08T23:00:00.000Z" });
    await parcel({ returnedAt: "2026-12-15T23:00:00.000Z" });
    await parcel({ returnedAt: "2026-12-01T23:00:00.000Z" });
    await parcel({ returnedAt: "2026-12-01T22:59:59.999Z" });
    expect(await money()).toMatchObject({ collected: 3, delivered: 2, returned: 1, previous: { collected: 24, delivered: 2, returned: 1 } });
    expect(await money(30)).toMatchObject({ from: "2026-11-16", collected: 59, delivered: 5, returned: 3, previous: { collected: 0, delivered: 0, returned: 0 } });
  });

  it("says which days the cash came in and the parcels came back, oldest first, a day of each side together", async () => {
    await parcel({ deliveredAt: "2026-12-12T10:00:00.000Z", cod: 100 });
    await parcel({ deliveredAt: "2026-12-10T23:30:00.000Z", cod: 7 });
    await parcel({ deliveredAt: "2026-12-11T09:00:00.000Z", cod: 20 });
    await parcel({ returnedAt: "2026-12-11T22:59:59.000Z" });
    await parcel({ returnedAt: "2026-12-14T10:00:00.000Z" });
    await parcel({ deliveredAt: "2026-12-07T10:00:00.000Z", cod: 9000 });
    const answer = await money();
    expect(answer.days).toEqual([
      { date: "2026-12-11", collected: 27, delivered: 2, returned: 1 },
      { date: "2026-12-12", collected: 100, delivered: 1, returned: 0 },
      { date: "2026-12-14", collected: 0, delivered: 0, returned: 1 },
    ]);
    expect(answer).toMatchObject({ collected: 127, delivered: 3, returned: 2, deliveryCost: 1200, unpricedParcels: 2, previous: { collected: 9000, delivered: 1, returned: 0 } });
  });

  it("starts today at midnight in Algeria, an hour before UTC", async () => {
    vi.setSystemTime(new Date("2026-12-15T23:30:00.000Z"));
    await parcel({ deliveredAt: "2026-12-15T23:10:00.000Z", cod: 5 });
    await parcel({ deliveredAt: "2026-12-09T22:59:59.999Z", cod: 7 });
    const answer = await money();
    vi.setSystemTime(new Date(NOW));
    expect(answer).toMatchObject({ from: "2026-12-10", to: "2026-12-16", collected: 5, previous: { collected: 7 } });
  });

  it("prices each parcel as its order's page does, and counts apart what nothing prices", async () => {
    const at = { deliveredAt: "2026-12-10T10:00:00.000Z" };
    const back = { returnedAt: "2026-12-11T10:00:00.000Z" };
    const all: Parcel[] = [
      { ...at, shippingCost: 650, fee: 400 },
      { ...at, shippingCost: 0, fee: 400 },
      { ...at, fee: 400 },
      { ...at, fee: 0 },
      { ...at, kind: "driver", driverFee: 300, shippingCost: 999 },
      { ...at, kind: "driver", driverFee: 0 },
      { ...back, returnFee: 210, shippingCost: 5000 },
      { ...back, returnFee: null, shippingCost: 5000 },
      { ...back, kind: "driver", driverFee: 70, returnFee: 5000 },
      { ...back, returnFee: 0 },
      { ...at, handoffState: "unknown", shippingCost: 10_000 },
      { ...back, handoffState: "submitting", returnFee: 10_000 },
      { cancelledAt: "2026-12-10T10:00:00.000Z", shippingCost: 10_000 },
    ];
    for (const one of all) await parcel(one);
    const rows = (await d1.raw.prepare("select s.*, o.delivery_fee from shipments s join orders o on o.id = s.order_id").all()).results as any[];
    const facts = rows.map((row) => ({ status: "ready" as const, handoffState: row.handoff_state, deliveredAt: row.delivered_at, returnedAt: row.returned_at, cancelledAt: row.cancelled_at, shipmentKind: row.kind, driverFee: row.driver_fee, shippingCost: row.shipping_cost, returnFee: row.return_fee, deliveryFee: row.delivery_fee }));
    const ended = facts.filter((fact) => ["delivered", "returned"].includes(outcomeOf(fact)));
    const costs = ended.map((fact) => deliveryCostOf(fact));
    const answer = await money();
    expect(answer).toMatchObject({ delivered: 6, returned: 4, deliveryCost: 1630, unpricedParcels: 2 });
    expect([answer.delivered + answer.returned, answer.deliveryCost, answer.unpricedParcels]).toEqual([ended.length, costs.reduce((sum, one) => sum + (one?.amount ?? 0), 0), costs.filter((one) => one === null).length]);
  });

  it("takes the cost of the units kept, this window's only, and says how many have none", async () => {
    await parcel({ deliveredAt: "2026-12-10T10:00:00.000Z", lines: [[3, 1, 500], [2, 0, null], [4, 3, null]] });
    await parcel({ deliveredAt: "2026-12-11T10:00:00.000Z", lines: [[1, 0, 70]] });
    await parcel({ deliveredAt: "2026-12-05T10:00:00.000Z", lines: [[1, 0, 9000], [1, 0, null]] });
    await parcel({ returnedAt: "2026-12-10T10:00:00.000Z", lines: [[1, 0, 9000], [1, 0, null]] });
    expect(await money()).toMatchObject({ goodsCost: 1070, unknownCostUnits: 3 });
  });

  it("adds what the followed ad accounts spent, as the Ads report does, to the ads entered as costs", async () => {
    await account("dz", "DZD");
    await account("us", "USD");
    await account("eu", "EUR");
    await account("top", "USD");
    await account("gone", "DZD", false);
    await rate("USD", "2026-12-11", 250);
    await d1.db.insert(schema.marketingAccountRates).values({ id: "r", platform: "meta", accountId: "top", validFrom: "2026-12-01", chargedMicros: 10_000_000, paidCentimes: 270_000, createdAt: NOW });
    await spent("dz", "DZD", "2026-12-09", 1000);
    await spent("dz", "DZD", "2026-12-09", 500, "second");
    await spent("dz", "DZD", "2026-12-08", 90_000);
    await spent("dz", "DZD", "2026-12-16", 90_000);
    await spent("us", "USD", "2026-12-10", 9);
    await spent("us", "USD", "2026-12-15", 4);
    await spent("eu", "EUR", "2026-12-15", 0);
    await spent("top", "USD", "2026-12-12", 2);
    await spent("gone", "DZD", "2026-12-12", 90_000);
    await cost("tiktok", "ads", "once", 700, "DZD", "2026-12-14");
    const answer = await money();
    expect(answer).toMatchObject({ ads: 1500 + 1000 + 540 + 700, costs: 0, missingRates: ["USD"] });
    const period = { from: answer.from, to: answer.to };
    const { totals } = buildAdsReport(period, await loadReportFacts(d1.db, period));
    expect(answer.ads - 700).toBe(totals.metrics.spendDzd);
    expect(totals.metrics.unratedSpend.map((one) => one.currency)).toEqual(["USD"]);
  });

  it("adds the store's other costs of these days, and names once each currency without a rate", async () => {
    await cost("rent", "rent", "daily", 100, "DZD", "2026-12-13");
    await cost("boxes", "packaging", "per_delivered", 50, "DZD", "2026-12-01");
    await cost("old", "rent", "once", 9000, "DZD", "2026-12-08");
    await cost("tool", "apps", "once", 10, "USD", "2026-12-12");
    await cost("tool-eu", "apps", "once", 10, "EUR", "2026-12-12");
    await account("us", "USD");
    await spent("us", "USD", "2026-12-10", 9);
    await parcel({ deliveredAt: "2026-12-10T10:00:00.000Z" });
    expect(await money()).toMatchObject({ costs: 350, ads: 0, missingRates: ["EUR", "USD"] });
  });

  it("is for who may read the store's money, over 7, 30 or 90 days", async () => {
    expect((await api(staff(["dashboard:view", "orders:read"])).get("/api/analytics/money")).status).toBe(403);
    const { status, body } = await api(staff(["finance:read"])).get("/api/analytics/money");
    expect([status, body.data.from]).toEqual([200, "2026-11-16"]);
    expect((await money(90)).from).toBe("2026-09-17");
    expect((await api().get("/api/analytics/money?days=8")).status).toBe(400);
    expect(storeDayOf(NOW)).toBe(body.data.to);
  });
});

describe("what waits", () => {
  const product = (id: string, inventory: number, more: Record<string, unknown> = {}) => d1.db.insert(schema.products).values({ id, name: id, handle: id, price: 100, inventory, lowStockThreshold: 5, createdAt: NOW, updatedAt: NOW, ...more } as never);
  const checkout = (id: string, status: string, phone: string, abandonedAt: string | null = "2026-12-14T10:00:00.000Z") =>
    d1.db.insert(schema.abandonedOrders).values({ id, sessionId: id, customerName: "Amel", status, phone, abandonedAt, createdAt: "2026-12-14T09:00:00.000Z", updatedAt: "2026-12-14T10:00:00.000Z" } as never);
  const review = (id: string, status: string) => d1.db.insert(schema.reviews).values({ id, storeId: "s", productId: "full", customerName: "Amel", body: "Bien", rating: 5, status, createdAt: NOW, updatedAt: NOW } as never);

  beforeEach(async () => {
    await product("full", 40);
    await product("few", 5);
    await product("two", 2);
    await product("none", 0);
    await product("uncounted", 0, { trackInventory: false });
    await checkout("a", "abandoned", "0550000001");
    await checkout("b", "abandoned", "0550000002");
    await checkout("ordered-since", "abandoned", "0551234567");
    await checkout("called", "contacted", "0550000003");
    await checkout("typing", "pending", "0550000004", null);
    await parcel({});
    await d1.db.update(schema.orders).set({ createdAt: "2026-12-14T12:00:00.000Z" });
    await review("r1", "pending");
    await review("r2", "approved");
  });

  it("is what is low or out, the checkouts nobody contacted, and the reviews to approve", async () => {
    expect(await waiting()).toEqual({ stock: { low: 2, out: 1 }, checkouts: 2, reviews: 1 });
  });

  it("is told only for the pages the member may open, every one for an admin", async () => {
    expect(await waiting({ ...ADMIN, scopes: [] })).toEqual({ stock: { low: 2, out: 1 }, checkouts: 2, reviews: 1 });
    expect(await waiting(staff(["dashboard:view"]))).toEqual({ stock: null, checkouts: null, reviews: null });
    expect(await waiting(staff(["dashboard:view", "products:read"]))).toEqual({ stock: { low: 2, out: 1 }, checkouts: null, reviews: null });
    expect(await waiting(staff(["dashboard:view", "abandoned_orders:read"]))).toEqual({ stock: null, checkouts: 2, reviews: null });
    expect(await waiting(staff(["dashboard:view", "reviews:read"]))).toEqual({ stock: null, checkouts: null, reviews: 1 });
    expect((await api(staff(["products:read"])).get("/api/analytics/to-do")).status).toBe(403);
  });

  it("is nothing when nothing waits", async () => {
    for (const table of ["reviews", "abandoned_orders", "products"]) await d1.db.run(sql.raw(`delete from ${table}`));
    expect(await waiting()).toEqual({ stock: { low: 0, out: 0 }, checkouts: 0, reviews: 0 });
  });
});

it("neither reads more parcels, lines, days of ads, checkouts or reviews than it counts", async () => {
  const plans = (await plansOf(d1, (db) => storeMoney(db, 7, new Date(NOW)))).join("\n");
  expect(plans).toContain("shipments_delivered");
  expect(plans).toContain("shipments_returned");
  expect(plans).not.toMatch(/SCAN (shipments|orders|line|marketing_daily)\b/);
  const waits = (await plansOf(d1, (db) => toDo(db, { stock: false, checkouts: true, reviews: true }))).join("\n");
  expect(waits).not.toMatch(/SCAN (abandoned_orders|reviews|orders|o)\b/);
});
