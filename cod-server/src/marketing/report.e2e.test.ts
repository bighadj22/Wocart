/**
 * The ads report on real D1, through the API, against numbers worked out by
 * hand: spend in USD at the day's rate and a currency without one; orders
 * placed in the period by Algeria's clock, tied to their ad, followed to
 * delivery, return or cancellation; what was collected, what the kept units
 * cost, what delivery cost by carrier, driver or estimate; spend that
 * brought nothing; and who may read it. Its reads go through indexes.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { OpenAPIHono } from "@hono/zod-openapi";
import type { AppContext, AuthUser } from "@/types";
import { createTestD1, type TestD1 } from "@/test-utils/d1";
import { apiAs, staff } from "@/test-utils/api";
import { SCOPES } from "../../../cod-shared/rbac/scopes";
import marketingRouter from "@/endpoints/marketing/routes";
import { getMarketingTools } from "@/endpoints/marketing/ai-tools";
import { loadLineFacts } from "../../../cod-shared/marketing/products";

let d1: TestD1;
const T = "2026-11-01T08:00:00.000Z";
const ROUTERS: Record<string, OpenAPIHono<AppContext>> = { "/api/marketing": marketingRouter };
const finance = () => apiAs(d1, { ...staff([SCOPES.FINANCE_READ]), id: "u-fin", name: "Fin" } as AuthUser, ROUTERS);
const financeManager = () => apiAs(d1, { ...staff([SCOPES.FINANCE_READ, SCOPES.FINANCE_MANAGE]), id: "u-fm", name: "Fm" } as AuthUser, ROUTERS);
const metaOnly = () => apiAs(d1, { ...staff([SCOPES.META_READ, SCOPES.META_MANAGE]), id: "u-meta", name: "Meta" } as AuthUser, ROUTERS);
const run = (statement: string, ...binds: unknown[]) => d1.raw.prepare(statement).bind(...binds).run();

const day = (adId: string, adsetId: string, campaignId: string, accountId: string, currency: string, date: string, spendMicros: number, extra: Record<string, number> = {}) =>
  run(
    `INSERT INTO marketing_daily (platform, ad_id, day, account_id, campaign_id, adset_id, currency, spend_micros, impressions, reach, clicks, link_clicks, outbound_clicks, landing_page_views, video_plays, video_3s_views, video_thruplays, video_p25, video_p50, video_p75, video_p95, video_p100, purchases, purchase_value_micros, leads, checkouts, adds_to_cart, content_views, messaging_started, fetched_at)
     VALUES ('meta', ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ?, 0, 0, 0, 0, 0, 0, ?)`,
    adId, date, accountId, campaignId, adsetId, currency, spendMicros, extra.impressions ?? 0, extra.links ?? 0, extra.purchases ?? 0, T,
  );

const object = (id: string, level: string, accountId: string, campaignId: string, adsetId: string | null, name: string, carries: number | null) =>
  run("INSERT INTO marketing_objects (platform, object_id, level, account_id, campaign_id, adset_id, name, carries_ad_id, first_seen_at, last_seen_at) VALUES ('meta', ?, ?, ?, ?, ?, ?, ?, ?, ?)", id, level, accountId, campaignId, adsetId, name, carries, T, T);

const placed = (id: string, createdAt: string, over: { status?: string; deliveryFee?: number; confirmedAt?: string | null } = {}) =>
  run(
    "INSERT INTO orders (id, order_number, customer_id, customer_name, phone, wilaya_id, commune_id, price, status, delivery_type, delivery_fee, cod_amount, confirmed_at, created_at, updated_at) VALUES (?, ?, 'c1', 'Amel', '0551234567', 16, 'c-16-001', 4000, ?, 'home', ?, 4600, ?, ?, ?)",
    id, `N-${id}`, over.status ?? "ready", over.deliveryFee ?? 600, over.confirmedAt ?? null, createdAt, createdAt,
  );
const tied = (orderId: string, adId: string | null, channel = "paid_social") =>
  run("INSERT INTO order_attribution (order_id, method, channel, platform, ad_id, created_at, updated_at) VALUES (?, 'captured', ?, 'meta', ?, ?, ?)", orderId, channel, adId, T, T);
const line = (id: string, orderId: string, quantity: number, unitCost: number | null, returned = 0) =>
  run("INSERT INTO order_products (id, order_id, product_name, quantity, price_per_unit, line_total, unit_cost, returned_quantity, created_at) VALUES (?, ?, 'Robe', ?, 2000, ?, ?, ?, ?)", id, orderId, quantity, quantity * 2000, unitCost, returned, T);
const carrier = (orderId: string, over: { cod: number; shipping: number | null; returnFee: number | null; delivered?: string; returned?: string }) =>
  run(
    "INSERT INTO shipments (id, order_id, kind, company_id, carrier_parcel_id, handoff_state, delivery_type, cod_amount, shipping_cost, return_fee, delivered_at, returned_at, revision, created_at, updated_at) VALUES (?, ?, 'carrier', 'zr', ?, 'accepted', 'home', ?, ?, ?, ?, ?, 'r', ?, ?)",
    `s-${orderId}`, orderId, `ZR-${orderId}`, over.cod, over.shipping, over.returnFee, over.delivered ?? null, over.returned ?? null, T, T,
  );

beforeAll(async () => {
  d1 = await createTestD1();
  await run("INSERT INTO delivery_companies (id, name, name_ar, code, provider, created_at, updated_at) VALUES ('zr', 'ZR', 'ZR', 'zr_express', 'zr_express', ?, ?)", T, T);
  await run("INSERT INTO customers (id, name, phone, wilaya, created_at) VALUES ('c1', 'Amel', '0551234567', 'Alger', ?)", T);
  await run("INSERT INTO drivers (id, first_name, last_name, phone, created_at, updated_at) VALUES ('d1', 'Ali', 'B', '0661000000', ?, ?)", T, T);
  await run("INSERT INTO exchange_rates (id, currency, centimes_per_unit, valid_from, created_at) VALUES ('r1', 'USD', 25000, '2026-11-01', ?)", T);
  for (const [id, currency] of [["usd", "USD"], ["dzd", "DZD"], ["eur", "EUR"]]) {
    await run("INSERT INTO marketing_accounts (platform, account_id, name, currency, timezone_name, followed, created_at, updated_at) VALUES ('meta', ?, ?, ?, 'Africa/Algiers', 1, ?, ?)", id, id, currency, T, T);
  }
  await object("A", "ad", "usd", "c1", "s1", "‎فيديو العباية‎", 1);
  await object("s1", "adset", "usd", "c1", "s1", "Wilayas de l'ouest", null);
  await object("c1", "campaign", "usd", "c1", null, "Abaya", null);
  await object("B", "ad", "dzd", "c2", "s2", "Old post", 0);
  await object("D", "ad", "eur", "c3", "s3", "Test EUR", 1);

  // Ad A: 4 + 8 USD in November at 250 DA (3,000 DA); 100 USD in October, outside the period.
  await day("A", "s1", "c1", "usd", "USD", "2026-11-10", 4_000_000, { impressions: 1_000, links: 40, purchases: 2 });
  await day("A", "s1", "c1", "usd", "USD", "2026-11-20", 8_000_000, { impressions: 1_500, links: 60, purchases: 1 });
  await day("A", "s1", "c1", "usd", "USD", "2026-10-31", 100_000_000, { impressions: 9_999 });
  // Ad B: 2,000 DA, no order, no URL template. Ad D: 2 EUR, no EUR rate.
  await day("B", "s2", "c2", "dzd", "DZD", "2026-11-05", 2_000_000_000, { impressions: 3_000 });
  await day("D", "s3", "c3", "eur", "EUR", "2026-11-12", 2_000_000, { impressions: 100 });

  // Regions: Meta spent 2,000 DA of ad A's 3,000 in Algiers and 1,000 in Oran (USD at 250); a little it could not place.
  for (const [region, wilaya, micros] of [["Algiers Province", 16, 8_000_000], ["Oran Province", 31, 4_000_000], ["Unknown", null, 400_000]] as const) {
    await run("INSERT INTO marketing_daily_regions (platform, campaign_id, day, region, account_id, currency, wilaya_id, spend_micros, impressions, link_clicks, fetched_at) VALUES ('meta', 'c1', '2026-11-10', ?, 'usd', 'USD', ?, ?, 0, 0, ?)", region, wilaya, micros, T);
  }

  // o1: delivered by the carrier at its own price.
  await placed("o1", "2026-11-10T09:00:00.000Z");
  await tied("o1", "A");
  await line("l1", "o1", 1, 1_800);
  await carrier("o1", { cod: 5_500, shipping: 550, returnFee: 250, delivered: "2026-11-12T10:00:00.000Z" });
  // o2: placed at 00:30 on 1 November in Algeria; delivered, no carrier price (the profile's 600 as an estimate); one unit without a cost.
  await placed("o2", "2026-10-31T23:30:00.000Z");
  await tied("o2", "A");
  await line("l2", "o2", 2, 900);
  await line("l3", "o2", 1, null);
  await carrier("o2", { cod: 4_200, shipping: null, returnFee: null, delivered: "2026-11-04T10:00:00.000Z" });
  // o3: returned, the carrier's return fee.
  await placed("o3", "2026-11-12T09:00:00.000Z");
  await tied("o3", "A");
  await line("l4", "o3", 1, 1_800, 1);
  await carrier("o3", { cod: 4_600, shipping: 550, returnFee: 250, returned: "2026-11-18T10:00:00.000Z" });
  // o4: confirmed, then cancelled.
  await placed("o4", "2026-11-13T09:00:00.000Z", { status: "cancelled", confirmedAt: "2026-11-13T10:00:00.000Z" });
  await tied("o4", "A");
  // o6: delivered by the store's driver; one of two units refused at the door.
  await placed("o6", "2026-11-14T09:00:00.000Z");
  await tied("o6", "A");
  await line("l6", "o6", 2, 1_000, 1);
  await run("INSERT INTO shipments (id, order_id, kind, driver_id, handoff_state, delivery_type, cod_amount, driver_fee, delivered_at, revision, created_at, updated_at) VALUES ('s-o6', 'o6', 'driver', 'd1', 'accepted', 'home', 3000, 400, '2026-11-15T10:00:00.000Z', 'r', ?, ?)", T, T);
  // o5: placed at 00:30 on 1 December in Algeria: outside November.
  await placed("o5", "2026-11-30T23:30:00.000Z");
  await tied("o5", "A");
  // o7: from an ad no followed account knows. o8: no attribution. o9: social, not an ad.
  await placed("o7", "2026-11-15T09:00:00.000Z", { status: "new" });
  await tied("o7", "999");
  await placed("o8", "2026-11-15T09:00:00.000Z", { status: "new" });
  await placed("o9", "2026-11-15T09:00:00.000Z", { status: "new" });
  await tied("o9", null, "social");
  // o10: a Meta ad click without the URL parameters: an ad order with no ad id.
  await placed("o10", "2026-11-16T09:00:00.000Z", { status: "new" });
  await tied("o10", null, "paid_social");
}, 120_000);

afterAll(async () => {
  await d1?.dispose();
});

const november = async () => {
  const answer = await finance().get("/api/marketing/report?from=2026-11-01&to=2026-11-30");
  expect(answer.status, JSON.stringify(answer.body)).toBe(200);
  return answer.body.data;
};

describe("the ads report", () => {
  it("sets an ad's spend in dinars beside its orders and what became of them", async () => {
    const report = await november();
    const a = report.ads.find((row: { id: string }) => row.id === "A");
    expect(a).toMatchObject({ name: "فيديو العباية", campaignId: "c1", adsetId: "s1", carriesAdId: true });
    expect(a.metrics).toMatchObject({
      spendDzd: 3_000,
      spendOwn: [{ currency: "USD", amount: 12 }],
      unratedSpend: [],
      impressions: 2_500,
      linkClicks: 100,
      metaPurchases: 3,
      orders: 5,
      confirmed: 5,
      cancelled: 1,
      shipped: 4,
      delivered: 3,
      returned: 1,
      inProgress: 0,
      collected: 12_700,
      goodsCost: 1_800 + 1_800 + 1_000,
      unknownCostUnits: 1,
      deliveryCost: 550 + 600 + 250 + 400,
      estimatedDeliveryCost: 600,
      unknownDeliveryCost: 0,
    });
    // 12,700 − 4,600 − 1,800 − 3,000
    expect(a.derived).toMatchObject({ spend: 3_000, contribution: 3_300, costPerOrder: 600, costPerDelivered: 1_000, confirmationRate: 1, deliveryRate: 0.75, maturity: 1 });
    expect(report.campaigns.find((row: { id: string }) => row.id === "c1")).toMatchObject({ name: "Abaya", metrics: { orders: 5, spendDzd: 3_000 } });
    expect(report.adsets.find((row: { id: string }) => row.id === "s1")).toMatchObject({ name: "Wilayas de l'ouest", campaignId: "c1" });
  });

  it("sets the spend in each region beside the orders from that wilaya", async () => {
    const report = await november();
    const of = (id: number | null) => report.wilayas.find((w: { wilayaId: number | null }) => w.wilayaId === id);
    // Every November order here was placed in Algiers (16).
    expect(of(16).metrics).toMatchObject({ spendDzd: 2_000, orders: 6, delivered: 3 });
    expect(of(16).derived.costPerDelivered).toBeCloseTo(2_000 / 3, 6);
    expect(of(31).metrics).toMatchObject({ spendDzd: 1_000, orders: 0 });
    expect(of(null).metrics).toMatchObject({ spendDzd: 100, orders: 0 });
  });

  it("counts the store's days: an order at 00:30 on 1 December in Algeria is December's", async () => {
    const december = (await finance().get("/api/marketing/report?from=2026-12-01&to=2026-12-31")).body.data;
    expect(december.totals.metrics.orders).toBe(1);
    expect(december.totals.metrics.spendDzd).toBe(0);
  });

  it("names the spend it cannot count in dinars, the spend that brought nothing, and the orders of unknown ads", async () => {
    const report = await november();
    expect(report.totals.metrics.spendDzd).toBe(5_000);
    expect(report.totals.metrics.unratedSpend).toEqual([{ currency: "EUR", amount: 2 }]);
    expect(report.totals.derived).toMatchObject({ spend: null, contribution: null });
    expect(report.spendWithoutOrders).toMatchObject({ ads: 2, adsWithoutTemplate: 1, metrics: { spendDzd: 2_000, unratedSpend: [{ currency: "EUR", amount: 2 }] } });
    expect(report.ordersFromUnknownAds.metrics).toMatchObject({ orders: 1, inProgress: 1 });
    expect(report.totals.metrics.orders).toBe(6);
    expect(report.ads.map((row: { id: string }) => row.id)).toEqual(["A", "B", "D"]);
  });

  it("gives each product its break-even cost per order, from its own orders", async () => {
    const report = await november();
    expect(report.products).toHaveLength(1);
    // Robe: 4 orders (o1, o2, o3, o6), all shipped; 3 delivered, 1 returned. Cash collected 5,500 + 4,200 + 3,000;
    // goods 4,600; delivery 550 + 600 + 400; return 250. M = (12,700 − 4,600 − 1,550) ÷ 3; break-even = 1 × (0.75 × M − 0.25 × 250) = 1,575:
    // ad A's 3,300 left after ads plus its 3,000 spend, over the 4 orders.
    expect(report.products[0]).toMatchObject({ name: "Robe", orders: 4, adOrders: 4, shipped: 4, delivered: 3, returned: 1, revenue: 12_700, goodsCost: 4_600, unknownCostUnits: 1, deliveryCost: 1_550, returnCost: 250, breakEven: 1_575, deliveryRate: 0.75 });
  });

  it("sets each product's ad spend from its ads' links, and shows a product its ads spent on without an order", async () => {
    await run("INSERT INTO products (id, name, handle, price, created_at, updated_at) VALUES ('robe', 'Robe', 'robe-ete', 2000, ?1, ?1), ('sac', 'Sac cuir', 'sac-cuir', 3000, ?1, ?1)", T);
    await run("INSERT INTO landing_pages (id, slug, name, product_id, created_at, updated_at) VALUES ('lp-sac', 'sac-promo', 'Sac promo', 'sac', ?1, ?1)", T);
    await run("UPDATE order_products SET product_id = 'robe' WHERE order_id IN ('o1', 'o2', 'o3', 'o6')");
    // o8: a Robe order no ad brought. o5: a Robe order placed in December, outside the period.
    await run("INSERT INTO order_products (id, order_id, product_id, product_name, quantity, price_per_unit, line_total, created_at) VALUES ('l8', 'o8', 'robe', 'Robe', 1, 2000, 2000, ?1), ('l5', 'o5', 'robe', 'Robe', 1, 2000, 2000, ?1)", T);
    await run(
      "UPDATE marketing_objects SET link = CASE object_id WHEN 'A' THEN 'https://shop.example/fr/products/robe-ete?utm_content=A' WHEN 'B' THEN 'https://shop.example/lp/sac-promo' ELSE 'https://shop.example/' END WHERE object_id IN ('A', 'B', 'D')",
    );
    try {
      const report = await november();
      expect(report.products[0]).toMatchObject({ orders: 5, adOrders: 4, shipped: 4 });
      expect(await loadLineFacts(d1.db, { from: "2026-11-01", to: "2026-11-30" }, 5)).toBeNull();
      expect(await loadLineFacts(d1.db, { from: "2026-11-01", to: "2026-11-30" }, 6)).toHaveLength(6);
      expect(report.products.map((p: { productId: string; name: string; orders: number; spend: number | null; costPerAdOrder: number | null; breakEven: number | null }) => [p.productId, p.name, p.orders, p.spend, p.costPerAdOrder, p.breakEven])).toEqual([
        // 5 orders, 4 shipped: c = 0.8, so 0.8 × 1,575; the ads' 3,000 over the 4 orders they brought.
        ["robe", "Robe", 5, 3_000, 750, 1_260],
        ["sac", "Sac cuir", 0, 2_000, null, null],
      ]);
    } finally {
      await run("UPDATE marketing_objects SET link = NULL WHERE object_id IN ('A', 'B', 'D')");
      await run("DELETE FROM order_products WHERE id IN ('l8', 'l5')");
      await run("UPDATE order_products SET product_id = NULL WHERE order_id IN ('o1', 'o2', 'o3', 'o6')");
      await run("DELETE FROM landing_pages WHERE id = 'lp-sac'");
      await run("DELETE FROM products WHERE id IN ('robe', 'sac')");
    }
  });

  it("gives an AI agent the same numbers, read-only", async () => {
    const report = getMarketingTools(d1.db).getAdsReport as unknown as { execute: (args: unknown) => Promise<any> };
    const answer = await report.execute({ from: "2026-11-01", to: "2026-11-30", level: "ad", limit: 5 });
    expect(answer).toMatchObject({ success: true, period: { from: "2026-11-01", to: "2026-11-30" }, unratedSpend: [{ currency: "EUR", amount: 2 }] });
    expect(answer.rows[0]).toMatchObject({ level: "ad", id: "A", spendDzd: 3_000, orders: 5, delivered: 3, returned: 1, costPerDelivered: 1_000, leftAfterAds: 3_300, metaPurchases: 3 });
    expect(answer.totals).toMatchObject({ spendDzd: null, orders: 6, leftAfterAds: null });
    expect(await report.execute({ from: "2026-12-01", to: "2026-11-01" })).toMatchObject({ success: false });
  });

  it("says what keeps the numbers from being whole", async () => {
    await run("UPDATE marketing_objects SET effective_status = 'ACTIVE' WHERE object_id IN ('A', 'B')");
    const report = await november();
    expect(report.tracking).toEqual({ activeAdsWithoutTemplate: { count: 1, names: ["Old post"] }, adOrdersWithoutAdId: 1, accountsWithErrors: 0, ordersFromUnfollowedAccounts: 0, accountsAtMetaPrice: ["dzd"], repeatOrders: 0, repeatOrdersSent: 0 });
    await run("UPDATE marketing_objects SET effective_status = NULL WHERE object_id IN ('A', 'B')");
  });

  it("leaves out an ad account the merchant stopped following, and keeps what was read for when it is followed again", async () => {
    await run("INSERT INTO products (id, name, handle, price, created_at, updated_at) VALUES ('robe', 'Robe', 'robe-ete', 2000, ?1, ?1)", T);
    await run("UPDATE order_products SET product_id = 'robe' WHERE order_id IN ('o1', 'o2', 'o3', 'o6')");
    try {
      await run("UPDATE marketing_accounts SET followed = 0 WHERE account_id = 'usd'");
      const report = await november();
      expect(report.ads.map((row: { id: string }) => row.id).sort()).toEqual(["B", "D"]);
      expect(report.campaigns.map((row: { id: string }) => row.id).sort()).toEqual(["c2", "c3"]);
      // A's five November orders leave with it; o7's ad is known to no account and stays.
      expect(report.totals.metrics).toMatchObject({ spendDzd: 2_000, orders: 1 });
      expect(report.ordersFromUnknownAds.metrics.orders).toBe(1);
      expect(report.tracking.ordersFromUnfollowedAccounts).toBe(5);
      expect(report.wilayas.map((w: { wilayaId: number | null; metrics: { spendDzd: number; orders: number } }) => [w.wilayaId, w.metrics.spendDzd, w.metrics.orders])).toEqual([[16, 0, 1]]);
      expect(report.products[0]).toMatchObject({ productId: "robe", orders: 4, adOrders: 0 });
      const kept = await d1.raw.prepare("SELECT COUNT(*) AS n FROM marketing_daily WHERE account_id = 'usd'").first<{ n: number }>();
      expect(kept?.n).toBe(3);
      const agent = await (getMarketingTools(d1.db).getAdsReport as unknown as { execute: (args: unknown) => Promise<any> }).execute({ from: "2026-11-01", to: "2026-11-30", level: "ad" });
      expect(agent.rows.map((row: { id: string }) => row.id)).not.toContain("A");

      await run("UPDATE marketing_accounts SET followed = 1 WHERE account_id = 'usd'");
      const again = await november();
      expect(again.ads.find((row: { id: string }) => row.id === "A").metrics).toMatchObject({ spendDzd: 3_000, orders: 5 });
      expect(again.tracking.ordersFromUnfollowedAccounts).toBe(0);
      expect(again.products[0]).toMatchObject({ adOrders: 4 });
    } finally {
      await run("UPDATE marketing_accounts SET followed = 1 WHERE account_id = 'usd'");
      await run("UPDATE order_products SET product_id = NULL WHERE order_id IN ('o1', 'o2', 'o3', 'o6')");
      await run("DELETE FROM products WHERE id = 'robe'");
    }
  });

  it("is read with finance:read only, over a sane period", async () => {
    expect((await metaOnly().get("/api/marketing/report?from=2026-11-01&to=2026-11-30")).status).toBe(403);
    expect((await finance().get("/api/marketing/report?from=2026-11-30&to=2026-11-01")).status).toBe(400);
    expect((await finance().get("/api/marketing/report?from=2025-01-01&to=2026-11-30")).status).toBe(400);
    expect((await finance().get("/api/marketing/report?from=2026-11-01")).status).toBe(400);
  });

  it("counts a dinar ad account's spend at what its top-up really cost, from the day it was set", async () => {
    await run("INSERT INTO marketing_accounts (platform, account_id, name, currency, timezone_name, followed, created_at, updated_at) VALUES ('meta', '777', 'amina-dz', 'DZD', 'Africa/Algiers', 1, ?, ?)", T, T);
    await object("R", "ad", "777", "c7", "s7", "Robe reel", 1);
    await day("R", "s7", "c7", "777", "DZD", "2026-11-16", 1_000_000_000, { impressions: 500 });
    await day("R", "s7", "c7", "777", "DZD", "2026-11-15", 400_000_000, { impressions: 200 });
    const ad = async () => (await november()).ads.find((row: { id: string }) => row.id === "R");
    try {
      expect((await ad()).metrics).toMatchObject({ spendDzd: 1_400, spendOwn: [{ currency: "DZD", amount: 1_400 }] });
      expect((await november()).tracking.accountsAtMetaPrice).toEqual(["amina-dz", "dzd"]);

      // Meta charged 1,000 DZD; the card was charged 6.69 EUR at 280 DA each: 1,873.20 DA, from 16 November.
      expect((await metaOnly().post("/api/marketing/meta/accounts/777/real-costs", { validFrom: "2026-11-16", charged: 1000, paidDzd: 1873.2 })).status).toBe(403);
      const set = await financeManager().post("/api/marketing/meta/accounts/777/real-costs", { validFrom: "2026-11-16", charged: 1000, paidDzd: 1873.2 });
      expect(set.status, JSON.stringify(set.body)).toBe(200);
      expect(set.body.data).toMatchObject({ accountId: "777", validFrom: "2026-11-16", charged: 1000, paidDzd: 1873.2 });
      expect(set.body.data.dinarsPerUnit).toBeCloseTo(1.8732, 10);
      expect((await financeManager().post("/api/marketing/meta/accounts/999/real-costs", { validFrom: "2026-11-16", charged: 1000, paidDzd: 1873.2 })).status).toBe(404);
      expect((await financeManager().post("/api/marketing/meta/accounts/777/real-costs", { validFrom: "2026-11-16", charged: 0, paidDzd: 1873.2 })).status).toBe(400);

      // 15 November stays at face value; 16 November is at the top-up's price.
      const priced = await ad();
      expect(priced.metrics.spendDzd).toBeCloseTo(400 + 1_873.2, 6);
      expect(priced.metrics.spendOwn).toEqual([{ currency: "DZD", amount: 1_400 }]);
      expect((await november()).tracking.accountsAtMetaPrice).toEqual(["amina-dz", "dzd"]);

      // The same day again replaces it; one set in October, before the period, covers the 15th too.
      await financeManager().post("/api/marketing/meta/accounts/777/real-costs", { validFrom: "2026-11-16", charged: 1000, paidDzd: 1900 });
      await financeManager().post("/api/marketing/meta/accounts/777/real-costs", { validFrom: "2026-10-20", charged: 1000, paidDzd: 1800 });
      expect((await ad()).metrics.spendDzd).toBeCloseTo(720 + 1_900, 6);
      expect((await november()).tracking.accountsAtMetaPrice).toEqual(["dzd"]);
      const list = await finance().get("/api/marketing/meta/real-costs");
      expect(list.body.data.map((r: { validFrom: string; paidDzd: number }) => [r.validFrom, r.paidDzd])).toEqual([["2026-11-16", 1900], ["2026-10-20", 1800]]);
      expect((await metaOnly().get("/api/marketing/meta/real-costs")).status).toBe(403);

      // Only through its own ad account.
      expect((await financeManager().delete(`/api/marketing/meta/accounts/888/real-costs/${list.body.data[0].id}`)).status).toBe(404);
      expect((await ad()).metrics.spendDzd).toBeCloseTo(720 + 1_900, 6);
      const removed = await financeManager().delete(`/api/marketing/meta/accounts/777/real-costs/${list.body.data[0].id}`);
      expect(removed.status).toBe(200);
      expect((await ad()).metrics.spendDzd).toBeCloseTo(720 + 1_800, 6);
      expect((await financeManager().delete(`/api/marketing/meta/accounts/777/real-costs/${list.body.data[0].id}`)).status).toBe(404);
      const logged = await d1.raw.prepare("SELECT action FROM activity_logs WHERE entity_id = '777' ORDER BY rowid").all<{ action: string }>();
      expect(logged.results.map((r) => r.action)).toEqual(["ads.real_cost_set", "ads.real_cost_set", "ads.real_cost_set", "ads.real_cost_removed"]);
    } finally {
      await run("DELETE FROM marketing_account_rates");
      await run("DELETE FROM marketing_daily WHERE account_id = '777'");
      await run("DELETE FROM marketing_objects WHERE account_id = '777'");
      await run("DELETE FROM marketing_accounts WHERE account_id = '777'");
    }
  });

  it("sets the spend by placement beside the orders from each, and splits it by video, image and headline, read through the API", async () => {
    await run("INSERT INTO marketing_daily_placements (platform, adset_id, day, publisher_platform, platform_position, account_id, campaign_id, currency, spend_micros, impressions, link_clicks, purchases, fetched_at) VALUES ('meta', 's1', '2026-11-10', 'facebook', 'feed', 'usd', 'c1', 'USD', 3000000, 600, 30, 2, ?), ('meta', 's1', '2026-11-10', 'facebook', 'facebook_reels', 'usd', 'c1', 'USD', 1000000, 400, 10, 0, ?), ('meta', 's2', '2026-11-05', 'instagram', 'instagram_stories', 'dzd', 'c2', 'DZD', 2000000000, 3000, 0, 0, ?), ('meta', 's1', '2026-10-31', 'facebook', 'feed', 'usd', 'c1', 'USD', 99000000, 1, 0, 0, ?)", T, T, T, T);
    await run("UPDATE order_attribution SET placement = 'Facebook_Mobile_Feed', site_source = 'fb' WHERE order_id IN ('o1', 'o3')");
    await run("INSERT INTO marketing_assets (platform, account_id, asset_key, kind, name, text, thumbnail_url, first_seen_at, last_seen_at) VALUES ('meta', 'usd', 'video:1495', 'video', 'Stand.mp4', NULL, 'https://t/1.jpg', ?, ?), ('meta', 'usd', 'title:7', 'title', NULL, 'Un bain plus confortable', NULL, ?, ?)", T, T, T, T);
    await run("INSERT INTO marketing_daily_assets (platform, ad_id, day, asset_key, kind, account_id, campaign_id, adset_id, currency, spend_micros, impressions, link_clicks, purchases, video_3s_views, fetched_at) VALUES ('meta', 'A', '2026-11-10', 'video:1495', 'video', 'usd', 'c1', 's1', 'USD', 4000000, 1000, 40, 2, 300, ?), ('meta', 'A', '2026-11-10', 'title:7', 'title', 'usd', 'c1', 's1', 'USD', 4000000, 1000, 40, 2, 0, ?)", T, T);
    const report = await november();
    expect(report.placements.map((p: { placement: string | null; metrics: { spendDzd: number; orders: number } }) => [p.placement, p.metrics.spendDzd, p.metrics.orders])).toEqual([
      ["instagram_stories", 2_000, 0],
      ["facebook_feed", 750, 2],
      ["facebook_reels", 250, 0],
      [null, 0, 4],
    ]);
    expect(report.placements.every((p: { metrics: { unratedSpend: unknown[] } }) => p.metrics.unratedSpend.length === 0)).toBe(true);
    expect(report.creatives.media.rows).toEqual([expect.objectContaining({ key: "video:1495", kind: "video", name: "Stand.mp4", thumbnailUrl: "https://t/1.jpg", ads: 1, metrics: expect.objectContaining({ spendDzd: 1_000, metaPurchases: 2, video3sViews: 300 }) })]);
    expect(report.creatives.media).toMatchObject({ splitDzd: 1_000, totalDzd: report.totals.metrics.spendDzd });
    expect(report.creatives.titles.rows).toEqual([expect.objectContaining({ key: "title:Un bain plus confortable", text: "Un bain plus confortable" })]);
    const agent = getMarketingTools(d1.db).getAdsReport as unknown as { execute: (args: unknown) => Promise<any> };
    expect((await agent.execute({ from: "2026-11-01", to: "2026-11-30", level: "placement" })).rows.map((r: { id: string; orders: number }) => [r.id, r.orders])).toEqual([["instagram_stories", 0], ["facebook_feed", 2], ["facebook_reels", 0], ["unknown", 4]]);
    expect((await agent.execute({ from: "2026-11-01", to: "2026-11-30", level: "creative" })).rows).toEqual([expect.objectContaining({ level: "creative", id: "video:1495", name: "Stand.mp4", ads: 1, spendDzd: 1_000, metaPurchases: 2, video3sViews: 300 })]);
  });

  it("names the open orders that repeat a customer's purchase of the day before", async () => {
    const shopperPlaced = (orderId: string, at: string) =>
      run("INSERT INTO business_events (id, type, version, subject_type, subject_id, order_id, actor_kind, origin, occurred_at, recorded_at, data) VALUES (?, 'order.created', 1, 'order', ?, ?, 'shopper', 'storefront', ?, ?, '{}')", `e-${orderId}`, orderId, orderId, at, at);
    const sold = (id: string, orderId: string) => run("INSERT INTO order_products (id, order_id, product_id, product_name, quantity, price_per_unit, line_total, created_at) VALUES (?, ?, 'stand', 'Stand', 1, 7500, 7500, ?)", id, orderId, T);
    await run("INSERT INTO products (id, name, handle, sku, price, has_variants, inventory, low_stock_threshold, track_inventory, status, visibility, show_in_store, created_at, updated_at) VALUES ('stand', 'Stand', 'stand', 'STAND', 7500, 0, 10, 1, 0, 'ACTIVE', 1, 1, ?, ?)", T, T);
    for (const [id, at, status] of [["r1", "2026-12-17T09:16:39.770Z", "new"], ["r2", "2026-12-17T09:17:59.000Z", "new"], ["r3", "2026-12-17T10:05:19.217Z", "cancelled"]] as const) {
      await placed(id, at, { status });
      await tied(id, "A");
      await sold(`l-${id}`, id);
      await shopperPlaced(id, at);
    }
    const sent = (orderId: string, stage: string, status: string) => run("INSERT INTO capi_event_log (id, order_id, event_name, status, sent_at, stage) VALUES (?, ?, 'Purchase', ?, ?, ?)", `c-${orderId}-${stage}`, orderId, status, T, stage);
    await sent("r1", "checkout", "sent");
    await sent("r2", "checkout", "sent");
    await sent("r3", "checkout", "failed");
    const december = await finance().get("/api/marketing/report?from=2026-12-01&to=2026-12-31");
    expect(december.body.data.tracking.repeatOrders).toBe(1);
    expect(december.body.data.tracking.repeatOrdersSent).toBe(1);
    expect(december.body.data.totals.metrics).toMatchObject({ orders: 4, repeats: 1, sentToMeta: 2 });
    expect(december.body.data.byAccount.reduce((sum: number, a: { metrics: { orders: number } }) => sum + a.metrics.orders, 0)).toBe(4);
  });

  it("reads the period's orders and lines through indexes, never every order the store had", async () => {
    const plan = async (statement: string) => (await d1.raw.prepare(`EXPLAIN QUERY PLAN ${statement}`).all<{ detail: string }>()).results.map((r) => r.detail).join(" | ");
    const orders = await plan("SELECT o.id FROM order_attribution oa JOIN orders o ON o.id = oa.order_id WHERE oa.ad_id IS NOT NULL AND o.created_at >= '2026-10-31T23:00:00.000Z' AND o.created_at < '2026-11-30T23:00:00.000Z'");
    expect(orders).toMatch(/SEARCH o USING (COVERING )?INDEX idx_orders_created_id/);
    const lines = await plan("SELECT op.order_id FROM order_products op JOIN orders po ON po.id = op.order_id WHERE po.created_at >= '2026-10-31T23:00:00.000Z' AND po.created_at < '2026-11-30T23:00:00.000Z' GROUP BY op.order_id");
    expect(lines).toMatch(/SEARCH po USING (COVERING )?INDEX idx_orders_created_id/);
    expect(lines).toMatch(/SEARCH op USING (COVERING )?INDEX/);
    expect(await plan("SELECT * FROM marketing_daily WHERE platform = 'meta' AND day BETWEEN '2026-11-01' AND '2026-11-30'")).not.toMatch(/^SCAN marketing_daily$/);
    expect(await plan("SELECT * FROM marketing_daily_placements WHERE platform = 'meta' AND day BETWEEN '2026-11-01' AND '2026-11-30'")).toMatch(/USING INDEX marketing_daily_placements_day/);
    expect(await plan("SELECT * FROM marketing_daily_assets WHERE platform = 'meta' AND day BETWEEN '2026-11-01' AND '2026-11-30'")).toMatch(/USING INDEX marketing_daily_assets_day/);
  });
});
