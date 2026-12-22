/**
 * What a notification says (ADR 0028). It is read on a lock screen, so it
 * carries the order's number and total and never who the customer is.
 */

import type { BusinessEvent } from "../events/log";
import { MESSAGE_LANGUAGES, money } from "../events/messages";
import type { StoreLocale } from "../i18n/locales";
import type { PushEvent } from "./model";

const HOUR = 60 * 60;

/** How long each is worth telling, in seconds; later, it is not told at all. */
export const PUSH_WORTH_TELLING: Readonly<Record<PushEvent, number>> = {
  "order.created": 24 * HOUR,
  "order.assigned": 24 * HOUR,
  "order.callback_due": 2 * HOUR,
};

const TITLES: Readonly<Record<StoreLocale, Readonly<Record<PushEvent, (order: string) => string>>>> = {
  en: {
    "order.created": (order) => `🛒 New order #${order}`,
    "order.assigned": (order) => `👤 Order #${order} is yours`,
    "order.callback_due": (order) => `⏰ Time to call back: order #${order}`,
  },
  fr: {
    "order.created": (order) => `🛒 Nouvelle commande n° ${order}`,
    "order.assigned": (order) => `👤 La commande n° ${order} est à vous`,
    "order.callback_due": (order) => `⏰ À rappeler maintenant : commande n° ${order}`,
  },
  ar: {
    "order.created": (order) => `🛒 طلب جديد رقم ${order}`,
    "order.assigned": (order) => `👤 الطلب رقم ${order} أصبح لك`,
    "order.callback_due": (order) => `⏰ حان وقت الاتصال: الطلب رقم ${order}`,
  },
};

const TEST: Readonly<Record<StoreLocale, { title: string; body: string }>> = {
  en: { title: "🔔 Notifications work", body: "This device will tell you about your store's orders." },
  fr: { title: "🔔 Les notifications fonctionnent", body: "Cet appareil vous préviendra des commandes de votre boutique." },
  ar: { title: "🔔 الإشعارات تعمل", body: "سيخبرك هذا الجهاز بطلبات متجرك." },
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

export function pushMessage(event: Extract<BusinessEvent, { type: PushEvent }>, locale: StoreLocale, dashboard: string): string {
  const { order } = event.data;
  const language = MESSAGE_LANGUAGES[locale];
  return declarative(
    { title: TITLES[locale][event.type](order.number), body: `${language.words.total}: ${money(language, order.total)}`, path: `/orders/${encodeURIComponent(order.id)}`, tag: event.id, event: event.type },
    locale,
    dashboard,
  );
}

/** Each test has its own tag: one that replaces another still on the screen makes no sound and shows no banner. */
export function testPushMessage(locale: StoreLocale, dashboard: string): string {
  return declarative({ ...TEST[locale], path: "/profile", tag: `test-${crypto.randomUUID()}` }, locale, dashboard);
}
