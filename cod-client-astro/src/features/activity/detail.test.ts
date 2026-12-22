import { describe, expect, it } from "vitest";
import { getDict, type Namespace } from "@/i18n/dictionaries";
import { makeT } from "@/i18n/core";
import type { Locale } from "@/i18n/config";
import { ACTIONS, ACTIVITY_AREAS } from "../../../../cod-shared/activity/actions";
import { ORDER_FIELDS } from "../../../../cod-shared/events/catalogue";
import { actionLabel, activityDetail, byAgent, listed, nameOf, type Words } from "./detail";

const wordsIn = (locale: Locale): Words => {
  const t = (ns: Namespace) => makeT(getDict(locale, ns), getDict("en", ns), locale);
  return { locale, activity: t("activity"), apps: t("apps"), common: t("common"), confirmation: t("confirmation"), delivery: t("delivery"), orders: t("orders"), products: t("products"), team: t("team") };
};
const EN = wordsIn("en");
/** The detail of an action, without the marks that keep each part's direction. */
const said = (action: string, metadata: unknown, words = EN) => activityDetail({ action, metadata: metadata === null ? null : typeof metadata === "string" ? metadata : JSON.stringify(metadata) }, words)?.replace(/[\u2066-\u2069]/g, "") ?? null;

describe("every action and area", () => {
  it.each(["en", "fr", "ar"] as const)("has its words in %s, and none is left over", (locale) => {
    const own = getDict(locale, "activity") as { actions: Record<string, string>; areas: Record<string, string>; fields: Record<string, string> };
    expect(Object.keys(own.actions).sort()).toEqual(Object.values(ACTIONS).sort());
    expect(Object.keys(own.areas).sort()).toEqual([...ACTIVITY_AREAS].sort());
    expect(ORDER_FIELDS.filter((field) => !own.fields[field])).toEqual([]);
  });

  it("an action added by a newer server is shown by its code", () => {
    expect(actionLabel({ action: "order.created" }, EN)).toBe("Created a new order");
    expect(actionLabel({ action: "robot.launched" }, EN)).toBe("robot.launched");
  });
});

describe("what an action changed", () => {
  it.each<[string, unknown, string | null]>([
    ["order.status_changed", { from: "new", to: "confirmed" }, "Received → Confirmed"],
    ["order.status_changed", { to: "confirmed" }, "Confirmed"],
    ["order.updated", { fields: ["customerPhone", "destination"] }, "Phone, Address"],
    ["order.assigned", { to: "u1", member: "Lina" }, "Lina"],
    ["order.assigned", { to: "rule", member: null }, "Shared by the rule"],
    ["order.assigned", { to: null, member: null }, "No one"],
    ["order.assigned", { from: "u2" }, null],
    ["order.driver_assigned", { driverId: "d1", driver: "Amine B" }, "Amine B"],
    ["order.dispatched", { companyName: "Yalidine", trackingNumber: "yal-1" }, "Yalidine · yal-1"],
    ["order.dispatched", { companyName: "Yalidine", trackingNumber: null }, "Yalidine"],
    ["order.product_returned", { returnedQuantity: 2 }, "2 units"],
    ["order.callback_set", { at: "2026-12-22T09:30:00.000Z" }, "Tue, Dec 22, 10:30"],
    ["order.callback_set", { at: null }, "No callback"],
    ["order.callback_set", { at: "soon" }, null],
    ["order.exported", { count: 1 }, "1 order"],
    ["customer.exported", { count: 1240 }, "1,240 customers"],
    ["abandoned_order.contacted", { channel: "whatsapp" }, "WhatsApp"],
    ["abandoned_order.assigned", { to: "u1", member: "Lina" }, "Lina"],
    ["abandoned_order.status_changed", { status: "lost" }, "Not interested"],
    ["shipment.updated", { shipmentId: "s", fields: ["wilayaId", "communeId", "weight"] }, "Address, Weight"],
    ["shipment.reported", { shipmentId: "s", status: "returned" }, "Back with us"],
    ["customer_group.member_added", { customerId: "c", customer: "Karim" }, "Karim"],
    ["customer_group.member_removed", { customerId: "c", customer: "Karim" }, "Karim"],
    ["customer_tag.assigned", { customerId: "c", customer: "Karim" }, "Karim"],
    ["customer_tag.unassigned", { customerId: "c" }, null],
    ["review.approved", { rating: 4 }, "4/5"],
    ["review.rejected", { rating: 1 }, "1/5"],
    ["review.deleted", { rating: 2 }, "2/5"],
    ["review.created", { rating: 5 }, "5/5"],
    ["product.updated", { price: { from: 4500, to: 3900 } }, "4,500 DA → 3,900 DA"],
    ["product.updated", null, null],
    ["product.status_changed", { status: "DRAFT" }, "Draft"],
    ["collection.products_saved", { count: 1 }, "1 product"],
    ["stock.adjusted", { stockType: "PURCHASE", delta: 25, reason: "Arrivage" }, "+25 · Received from supplier · Arrivage"],
    ["stock.adjusted", { variantId: "v", variant: "Rouge / M", stockType: "COUNT", delta: -2 }, "Rouge / M · -2 · Counted"],
    ["stock.adjusted", { stockType: "ADJUSTMENT_REMOVE", delta: -3, reason: null }, "-3 · Remove — damage / loss"],
    ["media.deleted", { count: 3 }, "3 files"],
    ["media.folder_deleted", { name: "Été" }, "Été"],
    ["driver.status_changed", { status: "busy" }, "Busy"],
    ["driver.updated", { wilayaId: 16, feePerDelivery: 300 }, "Alger · 300 DA"],
    ["driver.paid", { kind: "cod_remittance", amount: 18400 }, "Cash collected: 18,400 DA"],
    ["driver.paid", { kind: "fee_payment", amount: 900 }, "Delivery fees paid: 900 DA"],
    ["delivery_company.updated", { active: false }, "Turned off"],
    ["delivery_company.updated", { stopDesk: "Alger Centre", active: true }, "Alger Centre · Turned on"],
    ["delivery_company.updated", { webhook: true }, "Webhook on"],
    ["delivery_company.updated", { webhook: false }, "Webhook off"],
    ["shipping_profile.prices_saved", { wilayaId: 16, communeId: "c-16-001" }, "Alger · Alger Centre"],
    ["shipping_profile.prices_saved", { companyId: "zr" }, null],
    ["finance.cost_added", { amount: 12.5, currency: "USD" }, "12.50 $"],
    ["finance.cost_changed", { before: { amount: 40, currency: "DZD" }, after: { amount: 55, currency: "DZD" } }, "40 DA → 55 DA"],
    ["finance.cost_changed", { before: { amount: 40, currency: "DZD" }, after: { amount: 40, currency: "DZD" } }, null],
    ["finance.rate_set", { currency: "USD", dzdPerUnit: 250 }, "1 $ = 250 DA"],
    ["finance.rate_removed", { currency: "EUR", dzdPerUnit: 280 }, "1 € = 280 DA"],
    ["ads.real_cost_set", { charged: 50, currency: "USD", paidDzd: 12000 }, "50 $ = 12,000 DA"],
    ["store_page.translation_saved", { locale: "fr" }, "Français"],
    ["store_page.translation_reset", { locale: "en" }, "English"],
    ["translation.saved", { locale: "ar" }, "العربية"],
    ["translation.saved", { locale: "xx" }, null],
    ["settings.updated", { fields: ["metaTitle", "ogImageKey", "cartEnabled"] }, "Search and sharing, Cart"],
    ["team.member_added", { receiving: true }, "Receives new orders"],
    ["team.receiving_changed", { receiving: false }, "Receives no new orders"],
    ["team.pay_set", { kind: "per_delivered", amount: 100 }, "Per delivered order · 100 DA"],
    ["team.pay_removed", { kind: "salary", amount: 40000 }, "Salary · 40,000 DA"],
    ["user.created", { role: "staff" }, "Staff"],
    ["user.role_changed", { role: "admin" }, "Admin"],
    ["user.scope_granted", { scope: "products:read" }, "Products: Read"],
    ["user.scope_revoked", { scope: "gone:read" }, "gone:read"],
    ["app.changed", { enabled: true }, "Turned on"],
    ["app.changed", { part: "block-list" }, null],
    ["mcp.tool_called", { ok: false }, "It did not work"],
    ["mcp.tool_called", { ok: true }, null],
    ["order.created", { via: "mcp" }, null],
  ])("%s %j says %j", (action, kept, words) => expect(said(action, kept)).toBe(words));

  it("nothing that was kept can break the page: old, empty or strange", () => {
    for (const action of Object.values(ACTIONS)) {
      for (const kept of [null, "", "not json", "[]", "7", "null", { from: 1, to: {}, fields: [1, null, ""], price: "x", rating: "5", count: "2", amount: null, delta: "x", at: 5, before: [], after: 3, scope: 4, locale: 9, status: [], kind: {}, wilayaId: "16" }]) {
        const words = said(action, kept);
        expect(words === null || (typeof words === "string" && words.length > 0 && !/undefined|NaN|\[object|detail\./.test(words)), `${action} ${JSON.stringify(kept)}: ${words}`).toBe(true);
      }
    }
  });

  it("in Arabic it reads from right to left, each side keeping its own direction", () => {
    const words = activityDetail({ action: "product.updated", metadata: JSON.stringify({ price: { from: 4500, to: 3900 } }) }, wordsIn("ar"));
    expect(words).toMatch(/^\u2068[^\u2069]*4\D?500[^\u2069]*\u2069 ← \u2068[^\u2069]*3\D?900[^\u2069]*\u2069$/);
    expect(listed(["أ", "ب", "أ"], "ar")).toBe("أ، ب");
  });
});

it("a thing is called by its name; an App by its name in the reader's language", () => {
  expect(nameOf({ entityType: "order", entityId: "o", entityLabel: "ORD-1" }, EN)).toBe("ORD-1");
  expect(nameOf({ entityType: "app", entityId: "order-protection", entityLabel: "order-protection" }, EN)).toBe("Order Protection");
  expect(nameOf({ entityType: "app", entityId: "gone", entityLabel: "gone" }, EN)).toBe("gone");
  expect(nameOf({ entityType: "store", entityId: "s1", entityLabel: null }, EN)).toBeNull();
});

it("knows what an AI agent did", () => {
  expect([JSON.stringify({ via: "mcp" }), JSON.stringify({ via: "dashboard" }), null].map((metadata) => byAgent({ metadata }))).toEqual([true, false, false]);
});
