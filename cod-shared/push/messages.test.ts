import { describe, expect, it } from "vitest";
import { exampleEvent } from "../../cod-server/src/events/examples";
import { STORE_LOCALES, type StoreLocale } from "../i18n/locales";
import { pushMessage } from "./messages";
import { PUSH_EVENTS } from "./model";

const HOME = "https://app.acme.dz";
const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, " ");
const said = (event: Parameters<typeof pushMessage>[0], locale: StoreLocale = "en") => {
  const { title, body, navigate, tag, data } = JSON.parse(pushMessage(event, locale, HOME)).notification as { title: string; body: string; navigate: string; tag: string; data: { event: string } };
  return { title, body: plain(body), path: navigate.slice(HOME.length), tag, event: data.event };
};

describe("what a notification says", () => {
  it("never who the customer is, for any event in any language, and which event it is", () => {
    for (const type of PUSH_EVENTS) {
      for (const locale of STORE_LOCALES) {
        const event = exampleEvent(type);
        expect(pushMessage(event, locale, HOME), `${type} in ${locale}`).not.toMatch(/Amina|Benali|Yasmine|Haddad|0551234567|0661234567|Didouche|Oran/);
        expect(said(event, locale)).toMatchObject({ tag: event.id, event: type });
      }
    }
  });

  it("each event differently, in each language", () => {
    for (const locale of STORE_LOCALES) expect(new Set(PUSH_EVENTS.map((type) => said(exampleEvent(type), locale).title)).size, locale).toBe(PUSH_EVENTS.length);
  });

  it("a failed delivery and a parcel back open the order", () => {
    const order = exampleEvent("order.created").data.order;
    expect(said(exampleEvent("shipment.delivery_failed"))).toMatchObject({ title: `⚠️ Delivery failed: order #${order.number}`, body: "Total: 9,000 DZD", path: `/orders/${order.id}` });
    expect(said(exampleEvent("shipment.returned"), "fr")).toMatchObject({ title: `📥 Colis revenu à la boutique : commande n° ${order.number}`, path: `/orders/${order.id}` });
  });

  it("a review: its stars and product, opening the reviews", () => {
    expect(said(exampleEvent("review.submitted"))).toMatchObject({ title: "⭐ New review: 4/5", body: "Robe kabyle", path: "/reviews" });
  });

  it("low stock: which one and how many are left; sold out says so; both open the product", () => {
    const low = exampleEvent("stock.low");
    const path = `/products/stock?search=${low.data.stock.sku}`;
    expect(said(low)).toMatchObject({ title: "📉 Low stock", body: "Robe kabyle (Rouge / M): 3 left", path });
    expect(said(low, "ar")).toMatchObject({ title: "📉 مخزون منخفض", body: "Robe kabyle (Rouge / M): المتبقي 3" });
    const out = { ...low, data: { ...low.data, stock: { ...low.data.stock, variantLabel: null, inventory: 0 } } };
    expect(said(out)).toMatchObject({ title: "🚫 Out of stock", body: "Robe kabyle", path });
  });

  it("a checkout left: what was in it and its price, opening the abandoned orders", () => {
    const left = exampleEvent("checkout.abandoned");
    expect(said(left)).toMatchObject({ title: "🕗 Abandoned order", body: "Robe kabyle (Rouge / M) · 4,500 DZD", path: "/orders/abandoned" });
    const { checkout } = left.data;
    const basket = { ...left, data: { checkout: { ...checkout, lines: [...checkout.lines, ...checkout.lines, ...checkout.lines], subtotal: null } } };
    expect(said(basket).body).toBe("Robe kabyle (Rouge / M) +2");
    expect(said({ ...basket, data: { checkout: { ...basket.data.checkout, lines: basket.data.checkout.lines.slice(1) } } }).body).toBe("Robe kabyle (Rouge / M) +1");
    expect(said({ ...left, data: { checkout: { ...checkout, lines: [] } } }).body).toBe("4,500 DZD");
  });

  it("keeps a very long product name short enough for a push service", () => {
    const low = exampleEvent("stock.low");
    const long = { ...low, data: { ...low.data, stock: { ...low.data.stock, name: "ن".repeat(5000), variantLabel: "م".repeat(5000) } } };
    expect(new TextEncoder().encode(pushMessage(long, "ar", HOME)).length).toBeLessThan(3000);
    expect(said(long).body).toMatch(/…: 3 left$/);
  });
});
