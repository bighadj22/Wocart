/**
 * E-com Delivery's webhook — one subscription per account, managed through
 * the API (`PUT`, `GET`, `DELETE /webhook`, `POST /webhook/test`).
 *
 * Each delivery is one event, signed `x-webhook-signature: sha256=<hex>`,
 * an HMAC-SHA256 of the raw body under the subscription's secret; `id` (also
 * `x-webhook-id`) is its idempotency key, and the same event may arrive more
 * than once. The signature does not cover `x-webhook-timestamp`, and E-com
 * keeps retrying a failed delivery for hours, so the timestamp is not checked:
 * a replay is the same event again, which the inbox stores once.
 *
 * A test event (`POST /webhook/test`) has the shape of a real one with
 * `id_situation`, `etat_logistique` and `id_etat_logistique` null: it is
 * acknowledged and ignored, never read as a parcel's status.
 */

import type { CarrierWebhook, InboxEnvelope, WebhookReading } from "../contract";
import type { CarrierHttp } from "../http";
import { carrierInstant } from "../time";
import { ECOM_VOCABULARY } from "./interpret";
import type { EcomWebhookEvent, EcomWebhookSubscription, EcomWebhookTestResult } from "./types";

const SIGNATURE_PREFIX = "sha256=";

function hexBytes(hex: string): Uint8Array | null {
  if (!/^[0-9a-f]{64}$/i.test(hex)) return null;
  const bytes = new Uint8Array(32);
  for (let i = 0; i < 32; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}

async function verify(rawBody: string, headers: Headers, secret: string): Promise<boolean> {
  const header = headers.get("x-webhook-signature")?.trim() ?? "";
  if (!header.toLowerCase().startsWith(SIGNATURE_PREFIX) || !secret) return false;
  const signature = hexBytes(header.slice(SIGNATURE_PREFIX.length));
  if (!signature) return false;
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  return crypto.subtle.verify("HMAC", key, signature, encoder.encode(rawBody));
}

function parse(text: string): EcomWebhookEvent {
  const event = JSON.parse(text) as EcomWebhookEvent | null;
  if (!event || typeof event !== "object") throw new Error("the body is not an event");
  return event;
}

function split(rawBody: string, headers: Headers): InboxEnvelope[] {
  const event = parse(rawBody);
  const eventId = (typeof event.id === "string" && event.id.trim()) || headers.get("x-webhook-id")?.trim();
  if (!eventId) throw new Error("the event has no id");
  return [{ eventId, eventType: typeof event.situation === "string" && event.situation.trim() ? event.situation.trim() : "unknown", payload: rawBody }];
}

function read(envelope: InboxEnvelope): WebhookReading {
  const event = parse(envelope.payload);
  if (event.id_situation == null && event.etat_logistique == null && event.id_etat_logistique == null) {
    return { kind: "ignored", reason: "E-com Delivery's test event" };
  }
  const tracking = typeof event.tracking === "string" ? event.tracking.trim() : "";
  const value = typeof event.situation === "string" ? event.situation.trim() : "";
  if (!tracking || !value) return { kind: "ignored", reason: "no tracking or situation" };
  const occurredAt = carrierInstant(event.date?.replace(" ", "T"));
  if (!occurredAt) return { kind: "ignored", reason: `unreadable date "${event.date}"` };
  const reference = event.colis?.id_externe?.trim();
  return {
    kind: "update",
    update: {
      match: { carrierParcelId: tracking, trackingNumber: tracking, ...(reference ? { reference } : {}) },
      status: { vocabulary: ECOM_VOCABULARY, value },
      reason: event.commentaire?.trim() || null,
      occurredAt,
      raw: event,
    },
  };
}

export const ecomWebhook: CarrierWebhook = { verify, split, read };

/** The account's subscription, through the API. */
export class EcomWebhookSubscriptions {
  constructor(private readonly http: CarrierHttp) {}

  current(): Promise<EcomWebhookSubscription> {
    return this.http.read<EcomWebhookSubscription>("GET", "/webhook");
  }

  /** Every situation, to `url`, signed with `secret`. */
  subscribe(url: string, secret: string): Promise<EcomWebhookSubscription> {
    return this.http.write<EcomWebhookSubscription>("PUT", "/webhook", { url, secret, events: ["*"], active: true });
  }

  remove(): Promise<EcomWebhookSubscription> {
    return this.http.write<EcomWebhookSubscription>("DELETE", "/webhook");
  }

  /** Ask E-com to send one test event now; `ok` says whether the URL answered 2xx in time. */
  test(): Promise<EcomWebhookTestResult> {
    return this.http.write<EcomWebhookTestResult>("POST", "/webhook/test", { event: "EnCours" });
  }
}
