/**
 * What the order page shows beside the order, on real D1, as a merchant
 * reads it: each line's picture (its variant's own, else its product's
 * first, none for a removed product), how the customer's orders went and
 * their tags, how deliveries to the commune went lately, and — only for a
 * member who may see finance — what the order earns.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { OpenAPIHono } from "@hono/zod-openapi";
import { eq, sql } from "drizzle-orm";
import type { AppContext } from "@/types";
import { errorHandler } from "@/middleware/error";
import { openApiValidationHook } from "@/openapi/validation-hook";
import { createTestD1, type TestD1 } from "@/test-utils/d1";
import { signIn } from "@/test-utils/sign-in";
import { TEST_MEDIA_VARS } from "@/test-utils/media";
import * as schema from "@/db/schema";
import ordersRouter from "./routes";

let d1: TestD1;
let app: OpenAPIHono<AppContext>;
let scopes: string[] = ["*"];
let commune: string;
let otherCommune: string;
const T = "2026-11-01T08:00:00.000Z";
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

beforeAll(async () => {
  d1 = await createTestD1();
  app = new OpenAPIHono<AppContext>({ defaultHook: openApiValidationHook });
  app.use("*", async (c, next) => {
    c.env = { DB: d1.raw, ...TEST_MEDIA_VARS } as AppContext["Bindings"];
    signIn(c, { id: "u-nadia", name: "Nadia", role: "staff", status: "active", scopes } as never);
    await next();
  });
  app.onError(errorHandler);
  app.route("/api/orders", ordersRouter);
  const rows = await d1.db.select({ id: schema.communes.id }).from(schema.communes).where(eq(schema.communes.wilayaId, 16)).limit(2);
  [commune, otherCommune] = rows.map((row) => row.id);
}, 120_000);

afterAll(async () => d1?.dispose());

beforeEach(async () => {
  scopes = ["*"];
  for (const table of ["shipments", "order_products", "orders", "customer_tag_assignments", "customer_tags", "customers", "product_variants", "product_images", "products", "delivery_companies"]) {
    await d1.db.run(sql.raw(`DELETE FROM ${table}`));
  }
  await d1.db.insert(schema.deliveryCompanies).values({ id: "co", name: "Stub", nameAr: "-", code: "stub_ecotrack", provider: "ecotrack", apiToken: "t", apiEndpoint: "https://stub", placesSyncedAt: T, createdAt: T, updatedAt: T });
  await d1.db.insert(schema.customers).values([
    { id: "c1", name: "Amel", phone: "0551234567", wilaya: "Alger", createdAt: T },
    { id: "c2", name: "Yacine", phone: "0661234567", wilaya: "Alger", createdAt: T },
  ]);
  await d1.db.insert(schema.products).values([
    { id: "robe", name: "Robe", handle: "robe", price: 3000, costPrice: 1200, hasVariants: true, inventory: 0, trackInventory: false, status: "ACTIVE", visibility: true, showInStore: true, createdAt: T, updatedAt: T },
    { id: "sac", name: "Sac", handle: "sac", price: 2000, hasVariants: false, inventory: 0, trackInventory: false, status: "ACTIVE", visibility: true, showInStore: true, createdAt: T, updatedAt: T },
  ]);
  await d1.db.insert(schema.productImages).values([
    { id: "robe-old", productId: "robe", mediaKey: "products/robeold.webp", position: 3, createdAt: T, updatedAt: T },
    { id: "robe-cover", productId: "robe", mediaKey: "products/robecover.webp", width: 800, height: 1000, position: 1, createdAt: T, updatedAt: T },
    { id: "robe-red", productId: "robe", mediaKey: "products/robered.webp", position: 2, createdAt: T, updatedAt: T },
    { id: "sac-foreign", productId: "sac", mediaKey: null, position: 1, createdAt: T, updatedAt: T },
  ]);
  await d1.db.insert(schema.productVariants).values([
    { id: "robe-r", productId: "robe", variations: '{"Couleur":"Rouge"}', price: 3000, sku: "ROBE-R", inventory: 5, imageId: "robe-red", active: true, createdAt: T, updatedAt: T },
    { id: "robe-b", productId: "robe", variations: '{"Couleur":"Bleu"}', price: 3000, sku: "ROBE-B", inventory: 5, imageId: null, active: true, createdAt: T, updatedAt: T },
  ]);
});

type Shipped = { delivered?: boolean; returned?: boolean; returning?: boolean; shippingCost?: number | null; returnFee?: number | null };

/** An order of a customer, placed `at`, to `communeId`, with a parcel when `shipped` says how it went. */
async function order(id: string, customerId: string, at: string, communeId: string | null, shipped?: Shipped, status: (typeof schema.orders.$inferInsert)["status"] = shipped ? "ready" : "confirmed") {
  await d1.db.insert(schema.orders).values({ id, orderNumber: `ORD-${id}`, customerId, customerName: "Amel", phone: "0551234567", wilayaId: 16, communeId, price: 6000, deliveryFee: 600, codAmount: 6600, status, createdAt: at, updatedAt: at });
  if (!shipped) return;
  await d1.db.insert(schema.shipments).values({
    id: `s-${id}`, orderId: id, kind: "carrier", companyId: "co", carrierParcelId: `P-${id}`, handoffState: "accepted", deliveryType: "home", codAmount: 6600, revision: "r",
    shippingCost: shipped.shippingCost === undefined ? 450 : shipped.shippingCost, returnFee: shipped.returnFee === undefined ? 200 : shipped.returnFee,
    deliveredAt: shipped.delivered ? at : null, returnedAt: shipped.returned ? at : null, returnStartedAt: shipped.returning || shipped.returned ? at : null,
    createdAt: at, updatedAt: at,
  });
}

async function lines(orderId: string, rows: Array<{ id: string; productId: string | null; variantId?: string | null; quantity?: number; unitCost?: number | null }>) {
  await d1.db.insert(schema.orderProducts).values(rows.map((row) => ({ id: row.id, orderId, productId: row.productId, variantId: row.variantId ?? null, productName: row.productId ?? "Ancien produit", quantity: row.quantity ?? 1, pricePerUnit: 3000, lineTotal: 3000 * (row.quantity ?? 1), unitCost: row.unitCost ?? null, createdAt: T })));
}

type Detail = {
  products: Array<{ id: string; image: { key: string; url: string; width: number | null; height: number | null } | null; unitCost?: number | null }>;
  customerRecord: { orders: number; delivered: number; returned: number; tags: Array<{ name: string; color: string }> };
  communeRecord: { orders: number; delivered: number; returned: number; days: number } | null;
  margin?: { basis: string; collected: number; goodsCost: number; unknownCostUnits: number; delivery: { amount: number; source: string } | null; margin: number | null } | null;
};
const detail = async (id: string): Promise<Detail> => {
  const res = await app.request(`/api/orders/${id}`);
  expect(res.status).toBe(200);
  return ((await res.json()) as { data: Detail }).data;
};

describe("the order page's insights", () => {
  it("shows each line's picture: its variant's own, else its product's first by position, none without a stored one", async () => {
    await order("o1", "c1", daysAgo(1), commune);
    await lines("o1", [
      { id: "red", productId: "robe", variantId: "robe-r" },
      { id: "blue", productId: "robe", variantId: "robe-b" },
      { id: "plain", productId: "robe" },
      { id: "foreign", productId: "sac" },
      { id: "gone", productId: null },
    ]);
    const pictures = Object.fromEntries((await detail("o1")).products.map((line) => [line.id, line.image]));
    expect(pictures.red).toMatchObject({ key: "products/robered.webp", url: "http://localhost:8787/media/products/robered.webp" });
    expect(pictures.blue).toEqual({ key: "products/robecover.webp", url: "http://localhost:8787/media/products/robecover.webp", width: 800, height: 1000 });
    expect(pictures.plain?.key).toBe("products/robecover.webp");
    expect(pictures.foreign).toBeNull();
    expect(pictures.gone).toBeNull();
  });

  it("falls back to the product's picture when the variant's own was deleted", async () => {
    await order("o1", "c1", daysAgo(1), commune);
    await lines("o1", [{ id: "red", productId: "robe", variantId: "robe-r" }]);
    await d1.db.delete(schema.productImages).where(eq(schema.productImages.id, "robe-red"));
    expect((await detail("o1")).products[0].image?.key).toBe("products/robecover.webp");
  });

  it("skips an image of another site, without a stored file, for the product's first stored one", async () => {
    await d1.db.insert(schema.productImages).values({ id: "sac-stored", productId: "sac", mediaKey: "products/sac.webp", position: 2, createdAt: T, updatedAt: T });
    await order("o1", "c1", daysAgo(1), commune);
    await lines("o1", [{ id: "bag", productId: "sac" }]);
    expect((await detail("o1")).products[0].image?.key).toBe("products/sac.webp");
  });

  it("counts the customer's orders, this one included: delivered, and returned whether back or on the way", async () => {
    await order("d1", "c1", daysAgo(40), commune, { delivered: true });
    await order("d2", "c1", daysAgo(30), commune, { delivered: true });
    await order("r1", "c1", daysAgo(20), commune, { returned: true });
    await order("r2", "c1", daysAgo(10), commune, { returning: true });
    await order("x1", "c1", daysAgo(5), commune, undefined, "cancelled");
    await order("o1", "c1", daysAgo(1), commune);
    await order("other", "c2", daysAgo(2), commune, { delivered: true });
    await d1.db.insert(schema.customerTags).values([
      { id: "t-vip", name: "VIP", color: "#16a34a", createdAt: T, updatedAt: T },
      { id: "t-call", name: "Appeler avant", color: "#d97706", createdAt: T, updatedAt: T },
      { id: "t-unused", name: "Grossiste", createdAt: T, updatedAt: T },
    ]);
    await d1.db.insert(schema.customerTagAssignments).values([
      { id: "a1", customerId: "c1", tagId: "t-vip", assignedAt: T },
      { id: "a2", customerId: "c1", tagId: "t-call", assignedAt: T },
      { id: "a3", customerId: "c2", tagId: "t-unused", assignedAt: T },
    ]);
    const { customerRecord } = await detail("o1");
    expect(customerRecord).toEqual({
      orders: 6, delivered: 2, returned: 2,
      tags: [{ id: "t-call", name: "Appeler avant", color: "#d97706" }, { id: "t-vip", name: "VIP", color: "#16a34a" }],
    });
  });

  it("counts deliveries to the order's commune over the recent window only, every customer's", async () => {
    await order("d1", "c1", daysAgo(100), commune, { delivered: true });
    await order("d2", "c2", daysAgo(50), commune, { delivered: true });
    await order("r1", "c2", daysAgo(20), commune, { returned: true });
    await order("old", "c2", daysAgo(200), commune, { returned: true });
    await order("elsewhere", "c2", daysAgo(3), otherCommune, { returned: true });
    await order("o1", "c1", daysAgo(1), commune);
    expect((await detail("o1")).communeRecord).toEqual({ orders: 4, delivered: 2, returned: 1, days: 180 });
  });

  it("has no commune record for an order without a commune", async () => {
    await order("o1", "c1", daysAgo(1), null);
    expect((await detail("o1")).communeRecord).toBeNull();
  });

  it("shows what the order earns only to a member who may see finance", async () => {
    await order("o1", "c1", daysAgo(1), commune, { delivered: true });
    await lines("o1", [{ id: "l1", productId: "robe", variantId: "robe-r", quantity: 2, unitCost: 1200 }]);
    expect((await detail("o1")).margin).toEqual({ basis: "delivered", collected: 6600, goodsCost: 2400, unknownCostUnits: 0, delivery: { amount: 450, source: "carrier" }, margin: 3750 });

    scopes = ["orders:read"];
    const hidden = await detail("o1");
    expect(hidden).not.toHaveProperty("margin");
    expect(hidden.products[0]).not.toHaveProperty("unitCost");
    expect(hidden.products[0].image?.key).toBe("products/robered.webp");
  });

  it("an order not delivered yet shows what a delivery would earn; a cancelled one none", async () => {
    await order("o1", "c1", daysAgo(1), commune);
    await lines("o1", [{ id: "l1", productId: "robe", quantity: 1, unitCost: 900 }, { id: "l2", productId: "sac", quantity: 1, unitCost: null }]);
    expect((await detail("o1")).margin).toMatchObject({ basis: "expected", collected: 6600, goodsCost: 900, unknownCostUnits: 1, delivery: { amount: 600, source: "estimate" }, margin: null });
    await d1.db.update(schema.orders).set({ status: "cancelled" }).where(eq(schema.orders.id, "o1"));
    expect((await detail("o1")).margin).toBeNull();
  });

  it("reads the customer's and the commune's orders through their indexes", async () => {
    const plans = async (statement: string) => (await d1.raw.prepare(`EXPLAIN QUERY PLAN ${statement}`).all<{ detail: string }>()).results.map((row) => row.detail).join(" | ");
    const join = "FROM orders LEFT JOIN shipments ON shipments.order_id = orders.id";
    expect(await plans(`SELECT count(*) ${join} WHERE orders.customer_id = 'c1' GROUP BY orders.status`)).toMatch(/SEARCH orders USING (COVERING )?INDEX idx_orders_customer/);
    expect(await plans(`SELECT count(*) ${join} WHERE orders.commune_id = '${commune}' AND orders.created_at >= '2026-06-01' GROUP BY orders.status`)).toMatch(/SEARCH orders USING INDEX orders_commune_created/);
  });
});
