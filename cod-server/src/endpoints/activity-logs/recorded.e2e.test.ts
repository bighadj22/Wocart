/**
 * What a member changes in the store is in the Activity Log: each change made
 * through its real route on a real D1, then the row it left, and none for a
 * change that was refused or changed nothing.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import * as schema from "@/db/schema";
import { ADMIN, apiAs, type Answer } from "@/test-utils/api";
import { createTestD1, type TestD1 } from "@/test-utils/d1";
import appsRouter from "../apps/routes";
import checkoutFormRouter from "../checkout-form/routes";
import couponsRouter from "../coupons/routes";
import customerGroupsRouter from "../customer-groups/routes";
import customerTagsRouter from "../customer-tags/routes";
import companiesRouter from "../delivery-companies/routes";
import offersRouter from "../offers/routes";
import ordersRouter from "../orders/routes";
import groupsRouter from "../product-groups/routes";
import productsRouter from "../products/routes";
import labelsRouter from "../shipping-labels/routes";
import profilesRouter from "../shipping-profiles/routes";
import storesRouter from "../stores/routes";
import usersRouter from "../users/routes";

const T = "2026-12-20T08:00:00.000Z";
let d1: TestD1;
const api = () =>
  apiAs(d1, ADMIN, {
    "/api/apps": appsRouter, "/api/checkout-form": checkoutFormRouter, "/api/coupons": couponsRouter, "/api/customer-groups": customerGroupsRouter, "/api/customer-tags": customerTagsRouter, "/api/delivery-companies": companiesRouter, "/api/offers": offersRouter, "/api/orders": ordersRouter,
    "/api/product-groups": groupsRouter, "/api/products": productsRouter, "/api/shipping-labels": labelsRouter, "/api/shipping-profiles": profilesRouter, "/api/stores": storesRouter, "/api/users": usersRouter,
  });

/** Does the change, expects it to be accepted, and answers with the rows it left. */
async function left(change: Promise<Answer>, accepted = true): Promise<unknown[]> {
  const { status, body } = await change;
  expect(status < 300, JSON.stringify(body)).toBe(accepted);
  const rows = await d1.raw.prepare("SELECT * FROM activity_logs ORDER BY rowid").all<Record<string, string | null>>();
  await d1.raw.prepare("DELETE FROM activity_logs").run();
  return rows.results.map((row) => {
    expect(row).toMatchObject({ actor_id: "admin_1", actor_name: "Admin", actor_role: "admin" });
    return [row.action, `${row.entity_type}:${row.entity_label ?? row.entity_id}`, ...(row.metadata ? [JSON.parse(row.metadata)] : [])];
  });
}
const idOf = async (table: string) => (await d1.raw.prepare(`SELECT id FROM ${table} ORDER BY rowid DESC LIMIT 1`).first<{ id: string }>())!.id;

beforeAll(async () => {
  d1 = await createTestD1();
}, 120_000);
afterAll(async () => d1?.dispose());

beforeEach(async () => {
  for (const table of ["business_events", "activity_logs", "offers", "coupons", "orders", "customer_group_members", "customer_groups", "customer_tag_assignments", "customer_tags", "customers", "product_variants", "products", "product_categories", "company_stop_desks", "delivery_companies", "shipping_profiles", "team_agents", "users", "store_locales", "stores"]) await d1.db.run(sql.raw(`DELETE FROM ${table}`));
  await d1.db.insert(schema.stores).values({ id: "s1", name: "Boutique", lang: "ar", createdAt: T, updatedAt: T });
  await d1.db.insert(schema.storeLocales).values([{ storeId: "s1", locale: "ar", position: 0, published: true, createdAt: T }, { storeId: "s1", locale: "fr", position: 1, published: true, createdAt: T }] as never);
  await d1.db.insert(schema.users).values([{ id: "u1", name: "Samira", email: "samira@shop.dz", role: "admin", status: "active" }]);
  await d1.db.insert(schema.products).values({ id: "p1", name: "Robe", handle: "robe", sku: "RB", price: 2000, createdAt: T, updatedAt: T });
});

describe("the catalog", () => {
  it("offers and coupons, by name and by code", async () => {
    const offer = { name: "Deux robes", kind: "bogo", triggerProductId: "p1", triggerQuantity: 2, rewardProductId: "p1", rewardQuantity: 1, discountType: "free", status: "active" };
    expect(await left(api().post("/api/offers", offer))).toEqual([["offer.created", "offer:Deux robes"]]);
    const offerId = await idOf("offers");
    expect(await left(api().patch(`/api/offers/${offerId}`, { name: "2 + 1" }))).toEqual([["offer.updated", "offer:2 + 1"]]);
    expect(await left(api().delete(`/api/offers/${offerId}`))).toEqual([["offer.deleted", "offer:2 + 1"]]);
    expect(await left(api().delete(`/api/offers/${offerId}`), false)).toEqual([]);

    expect(await left(api().post("/api/coupons", { code: "eid10", kind: "percentage", value: 10 }))).toEqual([["coupon.created", "coupon:EID10"]]);
    const couponId = await idOf("coupons");
    expect(await left(api().patch(`/api/coupons/${couponId}`, { value: 15 }))).toEqual([["coupon.updated", "coupon:EID10"]]);
    expect(await left(api().delete(`/api/coupons/${couponId}`))).toEqual([["coupon.deleted", "coupon:EID10"]]);
    expect(await left(api().delete(`/api/coupons/${couponId}`), false)).toEqual([]);
  });

  it("categories", async () => {
    expect(await left(api().post("/api/product-groups", { name: "Robes" }))).toEqual([["product_group.created", "product_group:Robes"]]);
    const id = await idOf("product_categories");
    expect(await left(api().patch(`/api/product-groups/${id}`, { name: "Robes d'été" }))).toEqual([["product_group.updated", "product_group:Robes d'été"]]);
    expect(await left(api().patch(`/api/product-groups/${id}/translations`, { locale: "fr", values: { name: "Été" } }))).toEqual([["translation.saved", `product_group:${id}`, { locale: "fr" }]]);
    expect(await left(api().delete(`/api/product-groups/${id}`))).toEqual([["product_group.deleted", "product_group:Robes d'été"]]);
  });

  it("a product's new price, from and to; a change that is not one says no price", async () => {
    expect(await left(api().patch("/api/products/p1", { price: 2500 }))).toEqual([["product.updated", "product:Robe", { price: { from: 2000, to: 2500 } }]]);
    expect(await left(api().patch("/api/products/p1", { price: 2500, name: "Robe longue" }))).toEqual([["product.updated", "product:Robe longue"]]);
  });

  it("a product's options and variants, however they are changed", async () => {
    const options = [{ name: "Taille", values: [{ value: "S" }, { value: "M" }] }];
    const save = { options, variants: [{ name: "S", sku: "RB-S", price: 2000, variations: { Taille: "S" }, position: 0 }] };
    await d1.db.update(schema.products).set({ hasVariants: true, variantOptions: JSON.stringify(options) } as never);
    const row = [["product.variants_saved", "product:p1"]];
    expect(await left(api().put("/api/products/p1/variants", save))).toEqual(row);
    const variantId = await idOf("product_variants");
    expect(await left(api().patch(`/api/products/p1/variants/${variantId}`, { price: 2100 }))).toEqual(row);
    expect(await left(api().post("/api/products/p1/variants", { name: "M", sku: "RB-M", price: 2000, variations: { Taille: "M" }, position: 1 }))).toEqual(row);
    expect(await left(api().delete(`/api/products/p1/variants/${variantId}`))).toEqual(row);
    expect(await left(api().delete(`/api/products/p1/variants/${variantId}`), false)).toEqual([]);
  });
});

describe("customers", () => {
  it("who was put in a group or given a tag, by name, and who was taken out", async () => {
    await d1.db.insert(schema.customers).values({ id: "c1", name: "Karim", phone: "0555123456", wilaya: "Alger", createdAt: T });
    await d1.db.insert(schema.customerGroups).values({ id: "g1", name: "VIP", createdAt: T, updatedAt: T } as never);
    await d1.db.insert(schema.customerTags).values({ id: "t1", name: "Gros", createdAt: T, updatedAt: T } as never);
    const karim = { customerId: "c1", customer: "Karim" };
    expect(await left(api().post("/api/customer-groups/g1/members", { customerId: "c1" }))).toEqual([["customer_group.member_added", "customer_group:VIP", karim]]);
    expect(await left(api().delete("/api/customer-groups/g1/members/c1"))).toEqual([["customer_group.member_removed", "customer_group:VIP", karim]]);
    expect(await left(api().post("/api/customer-groups/g1/members", { customerId: "nobody" }), false)).toEqual([]);
    expect(await left(api().post("/api/customer-tags/t1/assignments", { customerId: "c1" }))).toEqual([["customer_tag.assigned", "customer_tag:Gros", karim]]);
    expect(await left(api().delete("/api/customer-tags/t1/assignments/c1"))).toEqual([["customer_tag.unassigned", "customer_tag:Gros", karim]]);
  });
});

describe("delivery", () => {
  it("a company, whether it was turned on or off, and each of its desks; never its keys", async () => {
    expect(await left(api().post("/api/delivery-companies", { name: "Rapide", nameAr: "سريع", code: "rapide", active: false, apiToken: "secret-key" }))).toEqual([["delivery_company.created", "delivery_company:Rapide"]]);
    const id = await idOf("delivery_companies");
    expect(await left(api().patch(`/api/delivery-companies/${id}`, { name: "Rapide+", active: false, apiToken: "other-key" }))).toEqual([["delivery_company.updated", "delivery_company:Rapide+"]]);
    expect(await left(api().patch(`/api/delivery-companies/${id}`, { active: true }))).toEqual([["delivery_company.updated", "delivery_company:Rapide+", { active: true }]]);
    await d1.db.insert(schema.companyStopDesks).values({ id: "desk", companyId: id, code: "16A", name: "Alger Centre", wilayaId: 16, active: true, syncedAt: T, createdAt: T, updatedAt: T } as never);
    expect(await left(api().patch(`/api/delivery-companies/${id}/stop-desks/16A/toggle`))).toEqual([["delivery_company.updated", `delivery_company:${id}`, { stopDesk: "Alger Centre", active: false }]]);
    expect(await left(api().delete(`/api/delivery-companies/${id}`))).toEqual([["delivery_company.deleted", "delivery_company:Rapide+"]]);
  });

  it("a carrier's webhook secret is said to be set, never shown", async () => {
    await d1.db.insert(schema.deliveryCompanies).values({ id: "yal", name: "Yalidine", nameAr: "ياليدين", code: "yalidine", provider: "yalidine", active: true, createdAt: T, updatedAt: T } as never);
    expect(await left(api().patch("/api/delivery-companies/yal/webhook/secret", { secret: "hush" }))).toEqual([["delivery_company.updated", "delivery_company:Yalidine", { webhook: true }]]);
  });

  it("the prices shoppers pay for delivery", async () => {
    expect(await left(api().post("/api/shipping-profiles", { name: "Lourd" }))).toEqual([["shipping_profile.created", "shipping_profile:Lourd"]]);
    const id = await idOf("shipping_profiles");
    expect(await left(api().patch(`/api/shipping-profiles/${id}`, { name: "Colis lourds" }))).toEqual([["shipping_profile.updated", "shipping_profile:Colis lourds"]]);
    expect(await left(api().put(`/api/shipping-profiles/${id}/rules`, { rules: [{ wilayaId: 16, homePrice: 600, stopDeskPrice: 300, homeEnabled: true, stopDeskEnabled: true }] }))).toEqual([["shipping_profile.prices_saved", "shipping_profile:Colis lourds"]]);
    const commune = `/api/shipping-profiles/${id}/rules/16/communes/c-16-001`;
    const place = { wilayaId: 16, communeId: "c-16-001" };
    expect(await left(api().put(commune, { homePrice: 800 }))).toEqual([["shipping_profile.prices_saved", `shipping_profile:${id}`, place]]);
    expect(await left(api().delete(commune))).toEqual([["shipping_profile.prices_saved", `shipping_profile:${id}`, place]]);
    expect(await left(api().delete(commune), false)).toEqual([]);
    expect(await left(api().delete(`/api/shipping-profiles/${id}`))).toEqual([["shipping_profile.deleted", "shipping_profile:Colis lourds"]]);
  });
});

describe("the store", () => {
  it("its settings: the ones that changed, not all the form sent", async () => {
    expect(await left(api().patch("/api/stores/me", { name: "Boutique", metaTitle: "Robes", cartEnabled: true, lang: "ar", languages: [{ locale: "fr", published: true }, { locale: "ar", published: true }] }))).toEqual([["settings.updated", "store:s1", { fields: ["metaTitle", "cartEnabled"] }]]);
    expect(await left(api().patch("/api/stores/me", { name: "Boutique", metaTitle: "Robes", cartEnabled: true }))).toEqual([]);
    expect(await left(api().patch("/api/stores/me", { languages: [{ locale: "ar", published: true }, { locale: "fr", published: false }] }))).toEqual([["settings.updated", "store:s1", { fields: ["languages"] }]]);
    expect(await left(api().patch("/api/stores/me/translations", { locale: "fr", values: { metaTitle: "La Boutique" } }))).toEqual([["translation.saved", "store:s1", { locale: "fr" }]]);
  });

  it("its checkout form and its shipping labels", async () => {
    const { body } = await api().get("/api/checkout-form");
    expect(await left(api().put("/api/checkout-form", body.data.policy))).toEqual([["settings.checkout_form_updated", "store:s1"]]);
    const labels = await api().get("/api/shipping-labels/settings");
    expect(await left(api().put("/api/shipping-labels/settings", labels.body.data.config))).toEqual([["settings.labels_updated", "store:s1"]]);
  });

  it("its Apps: which one, which part, on or off, and never what was typed", async () => {
    expect(await left(api().put("/api/apps/order-protection", { enabled: true }))).toEqual([["app.changed", "app:order-protection", { enabled: true }]]);
    expect(await left(api().post("/api/apps/order-protection/block-list", { kind: "phone", value: "0555123456" }))).toEqual([["app.changed", "app:order-protection", { part: "block-list" }]]);
    expect(await left(api().delete("/api/apps/turnstile"))).toEqual([["app.removed", "app:turnstile", {}]]);
    expect(await left(api().get("/api/apps"))).toEqual([]);
    expect(await left(api().get("/api/apps/order-protection"))).toEqual([]);
    expect(await left(api().put("/api/apps/order-protection", { enabled: "maybe" }), false)).toEqual([]);
  });
});

describe("the team", () => {
  it("who was given which order, and an order taken back; one that stays where it was says nothing", async () => {
    await d1.db.insert(schema.teamAgents).values({ userId: "u1", receiving: true, createdAt: T, updatedAt: T });
    await d1.db.insert(schema.customers).values({ id: "c1", name: "Karim", phone: "0555123456", wilaya: "Alger", createdAt: T });
    for (const id of ["o1", "o2"]) await d1.db.insert(schema.orders).values({ id, orderNumber: id, customerId: "c1", customerName: "Karim", phone: "0555123456", price: 1000, status: "new", createdAt: T, updatedAt: T });
    const given = { to: "u1", member: "Samira" };
    expect(await left(api().post("/api/orders/assign", { orderIds: ["o1", "o2", "nowhere"], to: "u1" }))).toEqual([["order.assigned", "order:o1", given], ["order.assigned", "order:o2", given]]);
    expect(await left(api().post("/api/orders/assign", { orderIds: ["o1"], to: "u1" }))).toEqual([]);
    expect(await left(api().post("/api/orders/assign", { orderIds: ["o1"], to: null }))).toEqual([["order.assigned", "order:o1", { to: null, member: null }]]);
  });

  it("a member's new API key, never the key", async () => {
    expect(await left(api().post("/api/users/u1/api-key/rotate"))).toEqual([["user.api_key_generated", "user:Samira"]]);
  });
});
