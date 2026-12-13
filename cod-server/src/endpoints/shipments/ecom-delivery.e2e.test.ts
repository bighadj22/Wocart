/**
 * An order shipped with E-com Delivery, through the real routes onto real
 * D1, with the real adapter over a double of E-com's API v2 that keeps its
 * parcels the way E-com does: created in preparation, editable and deletable
 * until confirmed, and read back by history.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from "vitest";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { eq } from "drizzle-orm";
import type { AppContext } from "@/types";
import { createTestD1, type TestD1 } from "@/test-utils/d1";
import * as schema from "@/db/schema";
import { getShipmentWithEvents } from "../../../../cod-shared/shipments/queries";
import { jsonRequest, seedOrder as seedOrderIn, seedStore, shipmentsApp, T0, type OrderSeed } from "./test/harness";

const dbModule = vi.hoisted(() => ({ getDb: vi.fn() }));
vi.mock("@/db", () => dbModule);

const KEY = "ecom-key-1234";
const TOKEN = "ecom-token-5678";

interface Parcel {
  tracking: string;
  body: Record<string, unknown>;
  state: "preparation" | "confirmed" | "deleted";
  history: Array<{ date: string; ville: number; situation: string; commentaire: string | null }>;
}

/** E-com's API as far as Wocart uses it. */
function ecomDouble() {
  const parcels = new Map<string, Parcel>();
  const account = { minimum: 0, blocked: false };
  const calls: Array<{ method: string; path: string; body: unknown }> = [];
  let next = 1;
  const json = (body: unknown, status = 200) => Response.json(body, { status });
  const fetch = async (input: string | URL, init: RequestInit = {}) => {
    const url = new URL(String(input));
    const method = init.method ?? "GET";
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    const path = url.pathname.replace("/api_v2", "");
    calls.push({ method, path: `${path}${url.search}`, body });
    const headers = new Headers(init.headers);
    if (headers.get("X-API-Key") !== KEY || headers.get("X-API-Token") !== TOKEN) {
      return json({ error: { code: "api_non_autorise", message: "Clé ou token API invalide" } }, 401);
    }
    if (method === "POST" && path === "/colis") {
      if (account.blocked) return json({ error: { code: "fournisseur_bloque", message: "Création de colis bloquée pour ce compte" } }, 403);
      const resultats = (body as Array<Record<string, unknown>>).map((p, index) => {
        if (p.commune === "Nulle part") return { index, ok: false, tracking: null, id_colis: null, code: "validation", erreur: "commune introuvable dans la wilaya 16 (commune=Nulle part)" };
        if (Number(p.total) < account.minimum) {
          return {
            index, ok: false, tracking: null, id_colis: null, code: "total_insuffisant",
            details: { total_minimum: account.minimum, id_wilaya: p.id_wilaya, stopdesk: false },
            erreur: `total minimum ${account.minimum} DA pour cette wilaya (compte non autorisé aux colis sans montant).`,
          };
        }
        const t = `EC${String(next++).padStart(3, "0")}TST`;
        parcels.set(t, { tracking: t, body: p, state: "preparation", history: [{ date: "2026-10-14 10:00:00+01:00", ville: 16, situation: "En Préparation", commentaire: "Création Api_v2" }] });
        return { index, ok: true, tracking: t, id_colis: next, tarif_si_livrer: 450, tarif_si_annuler: 0, code_stopdesk: null, nom_stopdesk: null, erreur: null };
      });
      return json({ total: resultats.length, crees: resultats.filter((r) => r.ok).length, echecs: resultats.filter((r) => !r.ok).length, resultats }, 201);
    }
    if (method === "POST" && path === "/colis/confirmer") {
      const resultats = (body as { trackings: string[] }).trackings.map((t) => {
        const p = parcels.get(t);
        if (!p) return { tracking: t, ok: false, erreur: "colis introuvable" };
        if (p.state === "confirmed") return { tracking: t, ok: false, erreur: "colis déjà confirmé" };
        p.state = "confirmed";
        p.history.push({ date: "2026-10-14 11:00:00+01:00", ville: 16, situation: "En Traitement", commentaire: "Prêt à expédier" });
        return { tracking: t, ok: true, erreur: null };
      });
      return json({ total: resultats.length, resultats });
    }
    if (method === "POST" && path === "/colis/historique") {
      return json({
        resultats: (body as { trackings: string[] }).trackings.map((t) => {
          const p = parcels.get(t);
          return { tracking: t, id_externe: (p?.body.id_externe as string) ?? null, trouve: Boolean(p), historique: p?.history ?? [] };
        }),
      });
    }
    const parcel = parcels.get(decodeURIComponent(path.split("/")[2] ?? ""));
    if (!parcel) return json({ error: { code: "colis_introuvable", message: "Colis introuvable" } }, 404);
    if (method === "GET" && path.endsWith("/bordereau")) return new Response(new Uint8Array([37, 80, 68, 70]), { headers: { "content-type": "application/pdf" } });
    if (method === "GET") {
      const b = parcel.body;
      return json({
        tracking: parcel.tracking, situation: "EnCours", id_situation: 1, etat_logistique: parcel.state === "deleted" ? "Supprimée" : "En Préparation",
        id_etat_logistique: parcel.state === "deleted" ? 14 : 1, nom_complet: b.nom_complet, mobile: b.mobile_1, commune: b.commune ?? "Draria",
        id_wilaya: b.id_wilaya, article: b.article, quantite: b.quantite ?? 1, total: b.total, note_fournisseur: b.note_fournisseur ?? null,
        stopdesk: b.stopdesk, code_stopdesk: b.code_stopdesk ?? null, id_externe: b.id_externe,
      });
    }
    if (method === "PUT") {
      if (parcel.state !== "preparation") return json({ tracking: parcel.tracking, ok: false, erreur: "colis non modifiable (plus en préparation)" });
      if (Number((body as Record<string, unknown>).total) < account.minimum) {
        return json({ error: { code: "total_insuffisant", message: `total minimum ${account.minimum} DA pour cette wilaya`, details: { total_minimum: account.minimum, id_wilaya: 16, stopdesk: false } } }, 422);
      }
      parcel.body = { ...(body as Record<string, unknown>), id_externe: parcel.body.id_externe };
      return json({ tracking: parcel.tracking, ok: true, erreur: null });
    }
    if (method === "DELETE") {
      if (parcel.state !== "preparation") return json({ error: { code: "colis_non_supprimable", message: "Colis non supprimable" } }, 409);
      parcel.state = "deleted";
      return json({ tracking: parcel.tracking, ok: true });
    }
    return json({ error: { code: "introuvable", message: "Not found" } }, 404);
  };
  return { fetch, parcels, calls, account };
}

let d1: TestD1;
let app: OpenAPIHono<AppContext>;
let ecom: ReturnType<typeof ecomDouble>;
let commune16: string;
const realFetch = globalThis.fetch;

beforeAll(async () => {
  d1 = await createTestD1();
  app = shipmentsApp(d1, () => ["delivery:dispatch", "orders:read"]);
}, 120_000);

afterAll(async () => {
  await d1?.dispose();
});

beforeEach(async () => {
  dbModule.getDb.mockReturnValue(d1.db);
  ecom = ecomDouble();
  globalThis.fetch = ecom.fetch as typeof fetch;
  commune16 = await seedStore(d1.db, { baseUrl: "https://unused.example", token: "unused" });
  await d1.db.insert(schema.deliveryCompanies).values({
    id: "ecom", name: "E-com Delivery", nameAr: "-", code: "ecom_delivery", provider: "ecom_delivery", apiToken: TOKEN, apiUserGuid: KEY,
    active: true, autoValidate: false, createdAt: T0, updatedAt: T0, placesSyncedAt: T0, placesUnmatched: "[]",
  });
  await d1.db.insert(schema.carrierPlaces).values({
    companyId: "ecom", communeId: commune16, wilayaRef: "16", wilayaNumber: 16, wilayaName: "Alger", communeRef: "523", communeName: "Alger Centre", home: true,
    homeRate: 450, stopDeskRate: 200, homeReturnFee: 0, stopDeskReturnFee: 0,
  });
});

afterEach(() => {
  globalThis.fetch = realFetch;
});

const seedOrder = (seed: OrderSeed) => seedOrderIn(d1.db, commune16, seed);
const req = (method: string, path: string, body?: unknown) => jsonRequest(app, method, path, body);
const shipmentRow = (id: string) => d1.db.select().from(schema.shipments).where(eq(schema.shipments.id, id)).get();
const carrierSteps = async (id: string) => (await getShipmentWithEvents(d1.db, id))!.events.filter((e) => e.source === "pull").map((e) => e.providerStatus);

async function handedOff(orderId: string, seed: Partial<OrderSeed> = {}) {
  await seedOrder({ id: orderId, ...seed });
  const res = await req("POST", `/api/orders/${orderId}/shipment`, { kind: "carrier", companyId: "ecom" });
  const json = (await res.json()) as any;
  expect(res.status, JSON.stringify(json)).toBeLessThan(300);
  return { id: json.data.shipment.id as string, tracking: json.data.shipment.trackingNumber as string };
}

describe("handing an order to E-com Delivery", () => {
  it("creates the parcel in preparation, addressed from the company's map, with the order number as E-com's reference", async () => {
    const { id, tracking } = await handedOff("o1", { price: 3000, deliveryFee: 450 });
    const sent = ecom.calls.find((c) => c.path === "/colis")!;
    expect(sent.body).toEqual([
      expect.objectContaining({
        nom_complet: "Karim Benali", mobile_1: "0551234567", id_wilaya: 16, stopdesk: 0, commune: "Alger Centre",
        adresse: "12 Rue Didouche Mourad", total: 3450, id_externe: "ORD-o1", quantite: 1,
      }),
    ]);
    expect(ecom.parcels.get(tracking)!.state).toBe("preparation");
    const row = (await shipmentRow(id))!;
    expect(row).toMatchObject({ carrierParcelId: tracking, trackingNumber: tracking, shippingCost: 450, returnFee: 0, validatedAt: null });
  });

  it("a commune E-com refuses creates no shipment, and says E-com's reason", async () => {
    await d1.db.update(schema.carrierPlaces).set({ communeName: "Nulle part" }).where(eq(schema.carrierPlaces.companyId, "ecom"));
    await seedOrder({ id: "o1" });
    const res = await req("POST", "/api/orders/o1/shipment", { kind: "carrier", companyId: "ecom" });
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(JSON.stringify(await res.json())).toContain("commune introuvable");
    expect(await d1.db.select().from(schema.shipments).all()).toHaveLength(0);
  });

  it("an amount under the account's minimum creates no shipment, and says the minimum", async () => {
    ecom.account.minimum = 5000;
    await seedOrder({ id: "o1" });
    const res = await req("POST", "/api/orders/o1/shipment", { kind: "carrier", companyId: "ecom" });
    const body = (await res.json()) as { code: string; context: Record<string, unknown> };
    expect(res.status).toBe(422);
    expect(body.code).toBe("CARRIER_AMOUNT_BELOW_MINIMUM");
    expect(body.context).toMatchObject({ minimum: 5000, carrierCode: "total_insuffisant" });
    expect(await d1.db.select().from(schema.shipments).all()).toHaveLength(0);
  });

  it("a blocked account creates nothing, and says so for every order", async () => {
    ecom.account.blocked = true;
    await seedOrder({ id: "o1" });
    await seedOrder({ id: "o2" });
    const res = await req("POST", "/api/shipments/bulk", { companyId: "ecom", orderIds: ["o1", "o2"] });
    expect(res.status, await res.clone().text()).toBe(200);
    const { data } = (await res.json()) as { data: { results: Array<{ outcome: string; error?: { code: string } }> } };
    expect(data.results.map((r) => [r.outcome, r.error?.code])).toEqual([
      ["refused", "CARRIER_ACCOUNT_BLOCKED"],
      ["refused", "CARRIER_ACCOUNT_BLOCKED"],
    ]);
    expect(await d1.db.select().from(schema.shipments).all()).toHaveLength(0);
  });

  it("hands many orders in one call to E-com", async () => {
    await seedOrder({ id: "o1" });
    await seedOrder({ id: "o2" });
    const res = await req("POST", "/api/shipments/bulk", { companyId: "ecom", orderIds: ["o1", "o2"] });
    expect(res.status, await res.clone().text()).toBe(200);
    expect(ecom.calls.filter((c) => c.path === "/colis")).toHaveLength(1);
    expect(ecom.parcels.size).toBe(2);
  });
});

describe("after the handoff", () => {
  it("an edit is sent whole, keeping what E-com holds", async () => {
    const { id, tracking } = await handedOff("o1");
    const res = await req("PATCH", `/api/shipments/${id}`, { customerName: "Karim B.", amount: 2500, remarks: "Appeler le soir" });
    expect(res.status, await res.clone().text()).toBe(200);
    expect(ecom.parcels.get(tracking)!.body).toMatchObject({
      nom_complet: "Karim B.", total: 2500, note_fournisseur: "Appeler le soir", commune: "Alger Centre", adresse: "12 Rue Didouche Mourad", id_externe: "ORD-o1",
    });
    expect((await shipmentRow(id))!.codAmount).toBe(2500);
  });

  it("an edit under the account's minimum is refused with the minimum, and changes nothing", async () => {
    const { id, tracking } = await handedOff("o1");
    ecom.account.minimum = 1000;
    const before = { ...ecom.parcels.get(tracking)!.body };
    const res = await req("PATCH", `/api/shipments/${id}`, { amount: 300 });
    const body = (await res.json()) as { code: string; context: Record<string, unknown> };
    expect(res.status).toBe(422);
    expect(body.code).toBe("CARRIER_AMOUNT_BELOW_MINIMUM");
    expect(body.context).toMatchObject({ minimum: 1000 });
    expect(ecom.parcels.get(tracking)!.body).toEqual(before);
    expect((await shipmentRow(id))!.codAmount).not.toBe(300);
  });

  it("validating confirms the parcel at E-com; after it, an edit is refused and E-com's parcel is unchanged", async () => {
    const { id, tracking } = await handedOff("o1");
    const validated = await req("POST", `/api/shipments/${id}/validate`, {});
    expect(validated.status, await validated.clone().text()).toBe(200);
    expect(ecom.parcels.get(tracking)!.state).toBe("confirmed");
    expect((await shipmentRow(id))!.validatedAt).not.toBeNull();
    const before = { ...ecom.parcels.get(tracking)!.body };
    const edit = await req("PATCH", `/api/shipments/${id}`, { amount: 100 });
    expect(edit.status).toBeGreaterThanOrEqual(400);
    expect(ecom.parcels.get(tracking)!.body).toEqual(before);
  });

  it("voiding deletes the parcel at E-com and frees the order", async () => {
    const { id, tracking } = await handedOff("o1");
    const res = await req("POST", `/api/shipments/${id}/void`);
    expect(res.status, await res.clone().text()).toBe(200);
    expect(ecom.parcels.get(tracking)!.state).toBe("deleted");
    expect(await shipmentRow(id)).toBeUndefined();
  });

  it("the label is E-com's PDF", async () => {
    const { id, tracking } = await handedOff("o1");
    const res = await req("GET", `/api/shipments/${id}/label`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/pdf");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array([37, 80, 68, 70]));
    expect(ecom.calls.at(-1)!.path).toBe(`/colis/${tracking}/bordereau?format=10x10`);
  });
});

describe("following the parcel", () => {
  const push = (tracking: string, steps: Array<[string, string]>) => {
    for (const [date, situation] of steps) ecom.parcels.get(tracking)!.history.push({ date, ville: 16, situation, commentaire: null });
  };

  it("reads its history into milestones: out for delivery, an unanswered call, delivered and paid; read twice, recorded once", async () => {
    const { id, tracking } = await handedOff("o1");
    push(tracking, [
      ["2026-10-15 09:00:00+01:00", "Au Bureau"],
      ["2026-10-15 10:00:00+01:00", "Sortir en livraison"],
      ["2026-10-15 11:00:00+01:00", "Ne Réponde pas #1"],
      ["2026-10-16 12:00:00+01:00", "Livrée"],
      ["2026-10-17 09:00:00+01:00", "Encaisser"],
    ]);
    expect((await req("POST", `/api/shipments/${id}/sync`)).status).toBe(200);
    expect(await shipmentRow(id)).toMatchObject({
      outForDeliveryAt: "2026-10-15T09:00:00.000Z", deliveredAt: "2026-10-16T11:00:00.000Z", deliveryAttempts: 1, providerStatus: "Encaisser", returnStartedAt: null,
    });
    expect(await carrierSteps(id)).toEqual(["En Préparation", "Au Bureau", "Sortir en livraison", "Ne Réponde pas #1", "Livrée", "Encaisser"]);
    expect((await req("POST", `/api/shipments/${id}/sync`)).status).toBe(200);
    expect(await carrierSteps(id)).toHaveLength(6);
  });

  it("a cancelled delivery starts the return, and the parcel back at the merchant closes it", async () => {
    const { id, tracking } = await handedOff("o1");
    push(tracking, [
      ["2026-10-15 10:00:00+01:00", "Sortir en livraison"],
      ["2026-10-15 12:00:00+01:00", "Annuler"],
      ["2026-10-18 12:00:00+01:00", "Retour Fournisseur"],
    ]);
    await req("POST", `/api/shipments/${id}/sync`);
    expect(await shipmentRow(id)).toMatchObject({ returnStartedAt: "2026-10-15T11:00:00.000Z", returnedAt: "2026-10-18T11:00:00.000Z", deliveredAt: null });
  });

  it("a cancelled delivery the customer takes after all ends delivered, as E-com's real histories do", async () => {
    const { id, tracking } = await handedOff("o1");
    push(tracking, [
      ["2026-10-15 12:00:00+01:00", "Annuler"],
      ["2026-10-16 12:00:00+01:00", "Appel Tel"],
      ["2026-10-17 12:00:00+01:00", "Livrée"],
    ]);
    await req("POST", `/api/shipments/${id}/sync`);
    expect(await shipmentRow(id)).toMatchObject({ returnStartedAt: "2026-10-15T11:00:00.000Z", deliveredAt: "2026-10-17T11:00:00.000Z", returnedAt: null });
  });
});
