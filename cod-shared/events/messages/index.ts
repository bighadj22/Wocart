/**
 * The team's messages (Events context, Channel): what a Business Event says
 * to the store's team, in one of the store's languages, as plain text. Each
 * message is written from the event alone — the facts it carries as they were
 * — never from what the database says when it is sent. One language per file;
 * every Event Type has a headline in each, and the facts around it are laid
 * out the same way in all of them.
 */

import type { StoreLocale } from "../../i18n/locales";
import type { Money, OrderSnapshot, ShipmentSnapshot } from "../snapshots";
import type { BusinessEvent } from "../log";
import { CASH_ON_DELIVERY, paymentProviderName } from "../../payments/model";
import { orderValue } from "../snapshots";
import type { EventType } from "../catalogue";
import type { MessageLanguage } from "./language";
import { storeTime } from "./time";
import { ar } from "./ar";
import { en } from "./en";
import { fr } from "./fr";
import { clip, fact, itemName } from "./text";

export type { MessageLanguage } from "./language";
export { clip } from "./text";

export const MESSAGE_LANGUAGES: Readonly<Record<StoreLocale, MessageLanguage>> = { ar, fr, en };

/** The longest message Telegram delivers. */
export const MESSAGE_TEXT_MAX = 4096;
/** The order lines a new order's message lists; the rest are counted. */
const LINES_SHOWN = 10;

export function money(language: MessageLanguage, value: Money): string {
  return `${new Intl.NumberFormat(language.numbers, { maximumFractionDigits: 2 }).format(Number(value.amount))} ${language.currency}`;
}

function customer(order: Pick<OrderSnapshot, "customer">): string {
  return `👤 ${fact(order.customer.name)} · ${fact(order.customer.phone)}`;
}

function destination(language: MessageLanguage, order: OrderSnapshot): string | null {
  const { wilaya, commune, deliveryType } = order.destination;
  const places = [wilaya, commune].flatMap((place) => (place ? [fact(language.locale === "ar" ? place.nameAr || place.name : place.name)] : []));
  if (places.length === 0) return null;
  return `📍 ${places.join(" — ")} (${deliveryType === "stop_desk" ? language.words.stopDesk : language.words.home})`;
}

function lines(order: { lines: readonly { name: string; variantLabel: string | null; quantity: number }[] }): string[] {
  const shown = order.lines.slice(0, LINES_SHOWN).map((line) => `• ${line.quantity} × ${itemName(line)}`);
  const rest = order.lines.length - shown.length;
  return rest > 0 ? [...shown, `• … (+${rest})`] : shown;
}

function delivery(language: MessageLanguage, shipment: ShipmentSnapshot): string[] {
  const out: string[] = [];
  if (shipment.carrier) out.push(`🚚 ${language.words.carrier}: ${fact(shipment.carrier.name)}`);
  if (shipment.driver) out.push(`🚚 ${language.words.driver}: ${fact(shipment.driver.name)}`);
  if (shipment.trackingNumber) out.push(`${language.words.tracking}: ${fact(shipment.trackingNumber)}`);
  return out;
}

/** Who on the confirmation team has the order, when someone does. */
function assignee(language: MessageLanguage, order: OrderSnapshot): string[] {
  return order.assignee ? [`🎧 ${language.words.assignee}: ${fact(order.assignee.name)}`] : [];
}

/** An event kept from before online payment says nothing of it. */
function paidOnline(language: MessageLanguage, order: Pick<OrderSnapshot, "payment"> | { payment?: undefined }): string[] {
  if (!order.payment || order.payment.method === CASH_ON_DELIVERY) return [];
  const provider = paymentProviderName(order.payment.method);
  return [`💳 ${order.payment.test ? language.words.testPayment : language.words.paidOnline}: ${fact(provider)}`];
}

function review(language: MessageLanguage, event: Extract<BusinessEvent, { type: "review.submitted" }>): string[] {
  const { review: given } = event.data;
  const stars = "★".repeat(given.rating) + "☆".repeat(Math.max(0, 5 - given.rating));
  const media = [...(given.photos > 0 ? [`📷 ${given.photos}`] : []), ...(given.voiceNote ? [`🎙️ ${language.words.voiceNote}`] : [])];
  return [
    `🛍️ ${fact(given.product.name)}`,
    given.title ? `${stars} ${fact(given.title)}` : stars,
    ...(given.body.trim() ? [`“${fact(given.body)}”`] : []),
    ...(media.length ? [media.join(" · ")] : []),
    given.status === "approved" ? language.words.reviewPublished : language.words.reviewPending,
  ];
}

type CheckoutEvent = Extract<BusinessEvent, { type: "checkout.abandoned" }>;

function checkout(language: MessageLanguage, { checkout: left }: CheckoutEvent["data"]): string[] {
  const places = [left.destination.wilaya, left.destination.commune].flatMap((place) => (place ? [fact(place)] : []));
  return [
    `👤 ${[left.customer.name, left.customer.phone].map(fact).filter(Boolean).join(" · ")}`,
    ...(places.length ? [`📍 ${places.join(" — ")}`] : []),
    ...lines(left),
    ...(left.subtotal ? [`💰 ${language.words.total}: ${money(language, left.subtotal)}`] : []),
  ];
}

function facts(language: MessageLanguage, event: BusinessEvent): string[] {
  if (event.type === "checkout.abandoned") return checkout(language, event.data);
  const { words } = language;
  const order = event.data.order;
  const total = [`💰 ${words.total}: ${money(language, orderValue(order))}`, ...paidOnline(language, order)].join("\n");
  switch (event.type) {
    case "order.created":
      return [customer(order), destination(language, order), ...lines(order), total].filter((line): line is string => line !== null);
    case "order.updated": {
      const changed = event.data.changedFields;
      const money = changed.includes("lines") || changed.includes("deliveryFee") ? [...(changed.includes("lines") ? lines(order) : []), total] : [];
      return [customer(order), destination(language, order), `${words.changed}: ${changed.map((field) => language.fields[field]).join(", ")}`, ...money].filter(
        (line): line is string => line !== null,
      );
    }
    case "order.line_returned": {
      const line = order.lines.find((candidate) => candidate.id === event.data.lineId);
      return [customer(order), ...(line ? [`• ${words.refused}: ${line.returnedQuantity} × ${fact(line.name)}`] : [])];
    }
    case "order.paid":
      return [customer(order), total];
    case "order.refunded":
      return [customer(order), `💸 ${words.refund}: ${money(language, event.data.payment.amount)} · ${fact(paymentProviderName(event.data.payment.provider))}`];
    case "order.unreachable":
      return [customer(order), ...assignee(language, order), total];
    case "order.callback_scheduled":
    case "order.callback_due":
      return [customer(order), ...assignee(language, order)];
    case "order.callback_cleared":
      return [customer(order), ...assignee(language, order), `${words.callbackWas} ${storeTime(language.numbers, event.data.previousAt)}`];
    case "review.submitted":
      return [customer(order), ...review(language, event)];
    case "stock.low":
      return [`🛒 ${words.takenBy}${order.number}`, ...(event.data.stock.sku ? [`SKU: ${fact(event.data.stock.sku)}`] : [])];
    case "order.confirmed":
    case "order.preparing":
    case "order.ready":
    case "order.cancelled":
    case "order.deleted":
    case "order.assigned":
    case "order.unassigned":
      return [customer(order), total];
    case "shipment.handed_off":
    case "shipment.voided":
    case "shipment.out_for_delivery":
    case "shipment.delivery_failed":
    case "shipment.delivered":
    case "shipment.return_started":
    case "shipment.returned":
    case "shipment.cancelled": {
      const { shipment } = event.data;
      const reason = "reason" in event.data && event.data.reason ? [`${words.reason}: ${fact(event.data.reason)}`] : [];
      const amount = event.type === "shipment.delivered" ? total : `💰 ${words.toCollect}: ${money(language, shipment.codAmount)}`;
      return [customer(order), destination(language, order), ...delivery(language, shipment), ...reason, amount].filter((line): line is string => line !== null);
    }
    default:
      throw new Error(`No message for ${(event as { type: string }).type satisfies string}`);
  }
}

function headline<T extends EventType>(language: MessageLanguage, event: Extract<BusinessEvent, { type: T }>): string {
  return (language.headline[event.type as T] as (e: typeof event) => string)(event);
}

/** What `event` tells the team, in `locale`: plain text, at most `MESSAGE_TEXT_MAX` long. */
export function renderTeamMessage(event: BusinessEvent, locale: StoreLocale): string {
  const language = MESSAGE_LANGUAGES[locale];
  const by = event.actor.kind === "staff" || event.actor.kind === "agent" ? [`${language.words.by}: ${fact(event.actor.name)}`] : [];
  return clip([headline(language, event), ...facts(language, event), ...by].join("\n"), MESSAGE_TEXT_MAX);
}
