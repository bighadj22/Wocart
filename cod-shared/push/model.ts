/**
 * Notifications on a member's own device (ADR 0028): what they can be told
 * of, what a device keeps, and what makes a browser's subscription usable.
 * Shared by the server, which enforces it, and the dashboard.
 */

import type { EventType } from "../events/catalogue";
import { webhookUrlProblem } from "../events/webhooks";
import { isStoreLocale, type StoreLocale } from "../i18n/locales";
import { fromBase64Url } from "./base64url";

/** As stored on `event_consumers.kind`. */
export const PUSH_KIND = "push";

/** What a member can be told of, in the order the dashboard lists it. */
export const PUSH_EVENTS = [
  "order.created",
  "order.assigned",
  "order.callback_due",
  "shipment.delivery_failed",
  "shipment.returned",
  "review.submitted",
  "stock.low",
  "checkout.abandoned",
] as const satisfies readonly EventType[];
export type PushEvent = (typeof PUSH_EVENTS)[number];

/** What a device tells until its member chooses: all but the checkouts shoppers leave, which can be many. */
export const PUSH_EVENTS_AT_FIRST: readonly PushEvent[] = PUSH_EVENTS.filter((type) => type !== "checkout.abandoned");

/** The ones about an order, told by which orders a member sees. */
export type OrderPushEvent = Extract<PushEvent, `order.${string}` | `shipment.${string}`>;
export const isOrderPushEvent = (type: PushEvent): type is OrderPushEvent => type.startsWith("order.") || type.startsWith("shipment.");

export function isPushEvent(type: string): type is PushEvent {
  return (PUSH_EVENTS as readonly string[]).includes(type);
}

/** How many the bell lists. */
export const RECENT_SHOWN = 30;

const TEST_TAG = "test-";
/** A test's own tag: one that replaced another still on the screen would make no sound and show no banner. */
export const testTag = () => `${TEST_TAG}${crypto.randomUUID()}`;
export const isTestTag = (tag: string) => tag.startsWith(TEST_TAG);

/** The most devices one member may have: each multiplies the rows an order writes. */
export const PUSH_DEVICES_MAX = 5;
export const DEVICE_NAME_MAX = 60;

/** The store's sending key (VAPID): `publicKey` goes to browsers, `privateKey` never leaves the server. */
export interface PushKeys {
  publicKey: string;
  privateKey: string;
}

/** The two keys a browser makes with its subscription. */
export interface PushSubscriptionKeys {
  p256dh: string;
  auth: string;
}

export interface DeviceSubscription extends PushSubscriptionKeys {
  endpoint: string;
}

const bytesOf = (text: string): Uint8Array | null => {
  try {
    return fromBase64Url(text);
  } catch {
    return null;
  }
};

/** Whether the store can send to this subscription: a public https address, and the two keys as RFC 8291 has them. */
export function isUsableSubscription({ endpoint, p256dh, auth }: DeviceSubscription): boolean {
  const key = bytesOf(p256dh);
  return webhookUrlProblem(endpoint) === null && key?.length === 65 && key[0] === 4 && bytesOf(auth)?.length === 16;
}

export interface PushSettings {
  language: StoreLocale | null;
}

/** What a device keeps in `event_consumers.settings`: the language its member reads. */
export function readPushSettings(json: string): PushSettings {
  try {
    const language = (JSON.parse(json) as { language?: unknown } | null)?.language;
    return { language: isStoreLocale(language) ? language : null };
  } catch {
    return { language: null };
  }
}

/** A device as its member sees it. */
export interface PushDeviceView {
  id: string;
  name: string;
  /** Off when its browser ended the subscription, or its push service refused every message for days. */
  enabled: boolean;
  events: PushEvent[];
  /** SHA-256 of its endpoint, in hex: how a browser finds itself in the list. */
  fingerprint: string;
  createdAt: string;
}

export async function fingerprintOf(endpoint: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(endpoint)));
  return [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
