import { describe, expect, it } from "vitest";
import { updateKey } from "../contract";
import { EcomDeliveryCarrier } from "./adapter";
import { ecomWebhook } from "./webhook";

const SECRET = "ma_cle_secrete";

async function signed(body: string, secret = SECRET) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return [...new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body)))].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const event = {
  id: "evt_22231795",
  date: "2026-09-19 14:20:44+01:00",
  tracking: "EC123ABC",
  ville: 16,
  situation: "Sortir en livraison",
  id_situation: 1,
  etat_logistique: "Sortir en livraison",
  id_etat_logistique: 4,
  commentaire: null,
  colis: { id_externe: "CMD-45872", nom_complet: "Sofiane Benali", mobile_1: "0770112233", mobile_2: null, adresse: "12 rue", commune: "Kouba", id_wilaya: 16, wilaya: "Alger" },
};
const body = JSON.stringify(event);

describe("verifying E-com's signature", () => {
  it("accepts sha256=<hex HMAC of the raw body>, in either case", async () => {
    const hex = await signed(body);
    expect(await ecomWebhook.verify(body, new Headers({ "x-webhook-signature": `sha256=${hex}` }), SECRET)).toBe(true);
    expect(await ecomWebhook.verify(body, new Headers({ "X-Webhook-Signature": `SHA256=${hex.toUpperCase()}` }), SECRET)).toBe(true);
  });

  it("refuses another secret, another body, a missing or malformed header", async () => {
    const hex = await signed(body);
    expect(await ecomWebhook.verify(body, new Headers({ "x-webhook-signature": `sha256=${hex}` }), "other")).toBe(false);
    expect(await ecomWebhook.verify(`${body} `, new Headers({ "x-webhook-signature": `sha256=${hex}` }), SECRET)).toBe(false);
    expect(await ecomWebhook.verify(body, new Headers(), SECRET)).toBe(false);
    expect(await ecomWebhook.verify(body, new Headers({ "x-webhook-signature": hex }), SECRET)).toBe(false);
    expect(await ecomWebhook.verify(body, new Headers({ "x-webhook-signature": `sha256=${hex.slice(2)}` }), SECRET)).toBe(false);
    expect(await ecomWebhook.verify(body, new Headers({ "x-webhook-signature": `sha256=${hex}` }), "")).toBe(false);
  });
});

describe("reading E-com's events", () => {
  it("one event per delivery, keyed by its id (or x-webhook-id when the body has none)", () => {
    expect(ecomWebhook.split(body, new Headers())).toEqual([{ eventId: "evt_22231795", eventType: "Sortir en livraison", payload: body }]);
    const { id: _id, ...anonymous } = event;
    expect(ecomWebhook.split(JSON.stringify(anonymous), new Headers({ "x-webhook-id": "evt_9" }))[0].eventId).toBe("evt_9");
    expect(() => ecomWebhook.split(JSON.stringify(anonymous), new Headers())).toThrow();
    expect(() => ecomWebhook.split("not json", new Headers())).toThrow();
  });

  it("a situation, at E-com's time, matched by tracking and our reference", () => {
    const reading = ecomWebhook.read(ecomWebhook.split(body, new Headers())[0]);
    expect(reading).toEqual({
      kind: "update",
      update: {
        match: { carrierParcelId: "EC123ABC", trackingNumber: "EC123ABC", reference: "CMD-45872" },
        status: { vocabulary: "situation", value: "Sortir en livraison" },
        reason: null,
        occurredAt: "2026-09-19T13:20:44.000Z",
        raw: event,
      },
    });
  });

  it("the test event is ignored, never read as a status", () => {
    const test = JSON.stringify({ ...event, situation: "Livrée", id_situation: null, etat_logistique: null, id_etat_logistique: null });
    expect(ecomWebhook.read({ eventId: "t", eventType: "Livrée", payload: test }).kind).toBe("ignored");
  });

  it("an event with no tracking, no situation or an unreadable date is ignored", () => {
    for (const broken of [{ ...event, tracking: "" }, { ...event, situation: " " }, { ...event, date: "hier" }]) {
      expect(ecomWebhook.read({ eventId: "x", eventType: "x", payload: JSON.stringify(broken) }).kind).toBe("ignored");
    }
  });

  it("a parcel E-com could not find still carries its tracking", () => {
    const reading = ecomWebhook.read({ eventId: "x", eventType: "x", payload: JSON.stringify({ ...event, colis: null }) });
    expect(reading.kind === "update" && reading.update.match).toEqual({ carrierParcelId: "EC123ABC", trackingNumber: "EC123ABC" });
  });

  it("is the same fact as the step the history reports, so it is recorded once whichever comes first", async () => {
    const reading = ecomWebhook.read({ eventId: "x", eventType: "x", payload: body });
    const carrier = new EcomDeliveryCarrier({ apiKey: "k", apiToken: "t" });
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      Response.json({
        resultats: [{ tracking: "EC123ABC", id_externe: "CMD-45872", trouve: true, historique: [{ date: "2026-09-19 14:20:44+01:00", ville: 16, situation: "Sortir en livraison", commentaire: null }] }],
      })) as typeof fetch;
    try {
      const [pulled] = (await carrier.fetchHistory([{ carrierParcelId: "EC123ABC", trackingNumber: "EC123ABC", carrierData: null }])).get("EC123ABC")!;
      expect(reading.kind === "update" && updateKey(reading.update)).toBe(updateKey(pulled));
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});
