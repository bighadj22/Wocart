/**
 * What a notification says (ADR 0028). It is read on a lock screen, so it
 * carries what the member must act on and never who the customer is.
 */

import type { BusinessEvent } from "../events/log";
import { MESSAGE_LANGUAGES, money } from "../events/messages";
import { clip, itemName } from "../events/messages/text";
import type { EventOf } from "../events/messages/language";
import { orderValue } from "../events/snapshots";
import type { StoreLocale } from "../i18n/locales";
import { stockPageOf } from "../inventory/list-view";
import { isOrderPushEvent, type OrderPushEvent, type PushEvent } from "./model";

const HOUR = 60 * 60;
/** The most of a product's name a lock screen is given. */
const BODY_MAX = 120;

/** How long each is worth telling, in seconds; later, it is not told at all. */
export const PUSH_WORTH_TELLING: Readonly<Record<PushEvent, number>> = {
  "order.created": 24 * HOUR,
  "order.assigned": 24 * HOUR,
  "order.callback_due": 2 * HOUR,
  "shipment.delivery_failed": 24 * HOUR,
  "shipment.returned": 24 * HOUR,
  "review.submitted": 24 * HOUR,
  "stock.low": 24 * HOUR,
  "checkout.abandoned": 6 * HOUR,
};

interface Words {
  order: Readonly<Record<OrderPushEvent, (order: string) => string>>;
  review: (rating: number) => string;
  stock: { low: string; out: string; left: (units: number) => string };
  abandonedOrder: string;
}

const WORDS: Readonly<Record<StoreLocale, Words>> = {
  en: {
    order: {
      "order.created": (order) => `🛒 New order #${order}`,
      "order.assigned": (order) => `👤 Order #${order} is yours`,
      "order.callback_due": (order) => `⏰ Time to call back: order #${order}`,
      "shipment.delivery_failed": (order) => `⚠️ Delivery failed: order #${order}`,
      "shipment.returned": (order) => `📥 Parcel back at the store: order #${order}`,
    },
    review: (rating) => `⭐ New review: ${rating}/5`,
    stock: { low: "📉 Low stock", out: "🚫 Out of stock", left: (units) => `${units} left` },
    abandonedOrder: "🕗 Abandoned order",
  },
  fr: {
    order: {
      "order.created": (order) => `🛒 Nouvelle commande n° ${order}`,
      "order.assigned": (order) => `👤 La commande n° ${order} est à vous`,
      "order.callback_due": (order) => `⏰ À rappeler maintenant : commande n° ${order}`,
      "shipment.delivery_failed": (order) => `⚠️ Livraison échouée : commande n° ${order}`,
      "shipment.returned": (order) => `📥 Colis revenu à la boutique : commande n° ${order}`,
    },
    review: (rating) => `⭐ Nouvel avis : ${rating}/5`,
    stock: { low: "📉 Stock faible", out: "🚫 Rupture de stock", left: (units) => `il en reste ${units}` },
    abandonedOrder: "🕗 Commande abandonnée",
  },
  ar: {
    order: {
      "order.created": (order) => `🛒 طلب جديد رقم ${order}`,
      "order.assigned": (order) => `👤 الطلب رقم ${order} أصبح لك`,
      "order.callback_due": (order) => `⏰ حان وقت الاتصال: الطلب رقم ${order}`,
      "shipment.delivery_failed": (order) => `⚠️ فشل التوصيل: الطلب رقم ${order}`,
      "shipment.returned": (order) => `📥 عاد الطرد إلى المتجر: الطلب رقم ${order}`,
    },
    review: (rating) => `⭐ تقييم جديد: ${rating}/5`,
    stock: { low: "📉 مخزون منخفض", out: "🚫 نفد المخزون", left: (units) => `المتبقي ${units}` },
    abandonedOrder: "🕗 طلب متروك",
  },
};

const TEST: Readonly<Record<StoreLocale, { title: string; body: string }>> = {
  en: { title: "🔔 Notifications work", body: "This device will tell you what happens in your store." },
  fr: { title: "🔔 Les notifications fonctionnent", body: "Cet appareil vous préviendra de ce qui se passe dans votre boutique." },
  ar: { title: "🔔 الإشعارات تعمل", body: "سيخبرك هذا الجهاز بما يحدث في متجرك." },
};

interface Notice {
  title: string;
  body: string;
  /** The page it opens, on the dashboard at `dashboard`. */
  path: string;
  /** The same tag replaces: an event sent twice is shown once. */
  tag: string;
  /** Which sound an open dashboard makes for it. */
  event?: PushEvent;
}

/** Declarative Web Push JSON: shown by WebKit on its own, and by `sw.js` everywhere else. */
function declarative(notice: Notice, locale: StoreLocale, dashboard: string): string {
  return JSON.stringify({
    web_push: 8030,
    notification: { title: notice.title, body: notice.body, lang: locale, dir: locale === "ar" ? "rtl" : "ltr", tag: notice.tag, navigate: new URL(notice.path, dashboard).href, silent: false, ...(notice.event ? { data: { event: notice.event } } : {}) },
  });
}

type PushableEvent = EventOf<PushEvent>;
const isAboutAnOrder = (event: PushableEvent): event is EventOf<OrderPushEvent> => isOrderPushEvent(event.type);

function said(event: PushableEvent, locale: StoreLocale): Pick<Notice, "title" | "body" | "path"> {
  const words = WORDS[locale];
  const language = MESSAGE_LANGUAGES[locale];
  if (isAboutAnOrder(event)) {
    const { order } = event.data;
    return { title: words.order[event.type](order.number), body: `${language.words.total}: ${money(language, orderValue(order))}`, path: `/orders/${encodeURIComponent(order.id)}` };
  }
  switch (event.type) {
    case "review.submitted":
      return { title: words.review(event.data.review.rating), body: clip(event.data.review.product.name, BODY_MAX), path: "/reviews" };
    case "stock.low": {
      const { stock } = event.data;
      const item = clip(itemName(stock), BODY_MAX);
      return { title: stock.inventory > 0 ? words.stock.low : words.stock.out, body: stock.inventory > 0 ? `${item}: ${words.stock.left(stock.inventory)}` : item, path: stockPageOf(stock) };
    }
    case "checkout.abandoned": {
      const { lines, subtotal } = event.data.checkout;
      const [first, ...rest] = lines;
      const products = first ? [`${clip(itemName(first), BODY_MAX)}${rest.length > 0 ? ` +${rest.length}` : ""}`] : [];
      return { title: words.abandonedOrder, body: [...products, ...(subtotal ? [money(language, subtotal)] : [])].join(" · "), path: "/orders/abandoned" };
    }
  }
}

export function pushMessage(event: PushableEvent, locale: StoreLocale, dashboard: string): string {
  return declarative({ ...said(event, locale), tag: event.id, event: event.type }, locale, dashboard);
}

export function testPushMessage(locale: StoreLocale, dashboard: string, tag: string): string {
  return declarative({ ...TEST[locale], path: "/profile", tag }, locale, dashboard);
}
