/**
 * E-com Delivery adapter — against the API v2 documentation (2.156) and its
 * live answers (December 2026): bodies below are those answers' shapes.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { CarrierError, type CarrierAdapter, type CarrierRef, type CarrierShipmentInput } from "../contract";
import { EcomDeliveryCarrier } from "./adapter";
import { ECOM_STATUSES, ECOM_VOCABULARY, interpretEcom } from "./interpret";
import { applyEvent, closingMilestone, EMPTY_DELIVERY_FACTS } from "../../../../cod-shared/shipments/interpretation";

const realFetch = globalThis.fetch;
let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const carrier = (): CarrierAdapter => new EcomDeliveryCarrier({ apiKey: "ecom-key", apiToken: "ecom-token" });
const call = (i = 0) => {
  const [url, init] = fetchMock.mock.calls[i] as [string, RequestInit];
  return { url, init, method: init.method, body: init.body ? JSON.parse(String(init.body)) : undefined };
};
const ref = (tracking: string): CarrierRef => ({ carrierParcelId: tracking, trackingNumber: tracking, carrierData: null });

const input: CarrierShipmentInput = {
  reference: "ORD-20261212-0042",
  customerName: "Amine B.",
  phone: "0770123456",
  address: "12 rue des Frères Bouadou",
  destination: { wilaya: { ref: "16", number: 16, name: "Alger" }, commune: { ref: "523", name: "Alger Centre" } },
  amount: 4500,
  productDescription: "Casque audio",
  stopDesk: false,
};

const created = (index: number, tracking: string) => ({
  index, ok: true, tracking, id_colis: 827841, tarif_si_livrer: 450, tarif_si_annuler: 0, code_stopdesk: null, nom_stopdesk: null, erreur: null,
});

async function failure(promise: Promise<unknown>): Promise<CarrierError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(CarrierError);
    return error as CarrierError;
  }
  throw new Error("expected a CarrierError");
}

describe("every call", () => {
  it("carries the KEY and the Token in their own headers, to api_v2", async () => {
    fetchMock.mockResolvedValueOnce(json({ id_fournisseur: 8, nom_fournisseur: "Boutique", stock: false, colis_0da: false }));
    await carrier().verifyConnection!();
    expect(call().url).toBe("https://ecom-dz.com/api_v2/test");
    expect(call().init.headers).toMatchObject({ "X-API-Key": "ecom-key", "X-API-Token": "ecom-token" });
  });
});

describe("creating parcels (POST /colis)", () => {
  it("sends one home parcel with the documented fields and our reference as id_externe", async () => {
    fetchMock.mockResolvedValueOnce(json({ total: 1, crees: 1, echecs: 0, resultats: [created(0, "ECBGB031")] }, 201));
    const parcel = await carrier().createShipment({ ...input, phone2: "0560998877", remarks: "Appeler avant" });
    expect(call().method).toBe("POST");
    expect(call().url).toBe("https://ecom-dz.com/api_v2/colis");
    expect(call().body).toEqual([
      {
        nom_complet: "Amine B.",
        mobile_1: "0770123456",
        mobile_2: "0560998877",
        id_wilaya: 16,
        stopdesk: 0,
        commune: "Alger Centre",
        article: "Casque audio",
        quantite: 1,
        total: 4500,
        adresse: "12 rue des Frères Bouadou",
        note_fournisseur: "Appeler avant",
        id_externe: "ORD-20261212-0042",
      },
    ]);
    expect(parcel).toEqual({ carrierParcelId: "ECBGB031", trackingNumber: "ECBGB031", carrierData: { id_colis: 827841, code_stopdesk: null }, labelUrl: null });
  });

  it("sends a stop-desk parcel by its desk code, without a commune", async () => {
    fetchMock.mockResolvedValueOnce(json({ total: 1, crees: 1, echecs: 0, resultats: [{ ...created(0, "EC705FJD"), code_stopdesk: "16L" }] }, 201));
    await carrier().createShipment({ ...input, stopDesk: true, stationCode: "16L", address: "" });
    const body = call().body[0];
    expect(body).toMatchObject({ stopdesk: 1, code_stopdesk: "16L", id_wilaya: 16 });
    expect(body).not.toHaveProperty("commune");
    expect(body).not.toHaveProperty("adresse");
  });

  it("cuts each field to the length E-com accepts, since one over refuses the whole batch", async () => {
    fetchMock.mockResolvedValueOnce(json({ total: 1, crees: 1, echecs: 0, resultats: [created(0, "T")] }, 201));
    await carrier().createShipment({ ...input, customerName: "N".repeat(80), address: "A".repeat(150), productDescription: "P".repeat(300), remarks: "R".repeat(300) });
    const body = call().body[0];
    expect([body.nom_complet.length, body.adresse.length, body.article.length, body.note_fournisseur.length]).toEqual([60, 100, 255, 255]);
  });

  it("reads each line by its index: created, refused with E-com's code, or not answered", async () => {
    fetchMock.mockResolvedValueOnce(
      json(
        {
          total: 3, crees: 1, echecs: 1,
          resultats: [
            created(0, "EC1"),
            {
              index: 1, ok: false, tracking: null, id_colis: null, code: "total_insuffisant",
              details: { total_minimum: 500, id_wilaya: 16, stopdesk: false },
              erreur: "total minimum 500 DA pour cette wilaya (compte non autorisé aux colis sans montant).",
            },
          ],
        },
        201,
      ),
    );
    const items = await carrier().createShipments!([input, { ...input, reference: "R2", amount: 100 }, { ...input, reference: "R3" }]);
    expect(items[0]).toMatchObject({ reference: input.reference, ok: true, parcel: { trackingNumber: "EC1" } });
    expect(items[1].ok).toBe(false);
    const refused = (items[1] as { error: CarrierError }).error;
    expect([refused.kind, refused.carrierCode]).toEqual(["rejected", "total_insuffisant"]);
    expect(refused.refusal).toEqual({ reason: "amount_below_minimum", minimum: 500 });
    expect(refused.message).toMatch(/total minimum 500 DA/);
    expect((items[2] as { error: CarrierError }).error.kind).toBe("ambiguous");
  });

  it("refuses a reference over 20 characters itself and sends the others, re-indexed", async () => {
    fetchMock.mockResolvedValueOnce(json({ total: 1, crees: 1, echecs: 0, resultats: [created(0, "EC2")] }, 201));
    const long = "WOCART-REFERENCE-TOO-LONG";
    const items = await carrier().createShipments!([{ ...input, reference: long }, { ...input, reference: "SHORT" }]);
    expect(call().body.map((p: { id_externe: string }) => p.id_externe)).toEqual(["SHORT"]);
    expect(items[0]).toMatchObject({ reference: long, ok: false });
    expect((items[0] as { error: CarrierError }).error.kind).toBe("rejected");
    expect(items[1]).toMatchObject({ reference: "SHORT", ok: true, parcel: { trackingNumber: "EC2" } });
  });

  it("calls nobody when every reference is too long", async () => {
    const items = await carrier().createShipments!([{ ...input, reference: "X".repeat(21) }]);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(items[0].ok).toBe(false);
  });

  it("throws the line's refusal for a single parcel", async () => {
    fetchMock.mockResolvedValueOnce(
      json({ total: 1, crees: 0, echecs: 1, resultats: [{ index: 0, ok: false, tracking: null, id_colis: null, code: "validation", erreur: "commune introuvable dans la wilaya 16 (commune=zzz)" }] }, 201),
    );
    const error = await failure(carrier().createShipment(input));
    expect([error.kind, error.carrierCode, error.message]).toEqual(["rejected", "validation", "commune introuvable dans la wilaya 16 (commune=zzz)"]);
    expect(error.refusal).toBeNull();
  });

  it("a blocked account is refused, not taken for wrong credentials", async () => {
    fetchMock.mockResolvedValueOnce(json({ error: { code: "fournisseur_bloque", message: "Compte bloqué" } }, 403));
    const error = await failure(carrier().createShipment(input));
    expect([error.kind, error.carrierCode]).toEqual(["rejected", "fournisseur_bloque"]);
    expect(error.refusal).toEqual({ reason: "account_blocked" });
  });

  it("any other 403 is still the credentials", async () => {
    fetchMock.mockResolvedValueOnce(json({ error: { code: "api_non_autorise", message: "Non autorisé" } }, 403));
    const error = await failure(carrier().createShipment(input));
    expect([error.kind, error.carrierCode, error.refusal]).toEqual(["auth", "api_non_autorise", null]);
  });

  it("names the fields a whole-batch validation refuses", async () => {
    fetchMock.mockResolvedValueOnce(
      json({ error: { code: "validation", message: "Données invalides", details: [{ champ: "0.nom_complet", raison: "Field required" }] } }, 422),
    );
    const error = await failure(carrier().createShipment(input));
    expect(error.kind).toBe("rejected");
    expect(error.message).toContain("0.nom_complet: Field required");
    expect(error.message).toContain("[validation]");
  });

  it("a server error on creation leaves it unknown, never retried", async () => {
    fetchMock.mockImplementation(async () => json({}, 502));
    expect((await failure(carrier().createShipment(input))).kind).toBe("ambiguous");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("a 429 is rate limited", async () => {
    fetchMock.mockResolvedValueOnce(json({ error: { code: "quota_depasse", message: "Quota d'appels dépassé (fenêtre 1min)" } }, 429));
    expect((await failure(carrier().createShipment(input))).kind).toBe("rate_limited");
  });
});

describe("checking the connection (GET /test)", () => {
  it("accepts an account without stock", async () => {
    fetchMock.mockResolvedValueOnce(json({ id_fournisseur: 12, nom_fournisseur: "Boutique", stock: false, colis_0da: false }));
    expect(await carrier().verifyConnection!()).toMatchObject({ ok: true, code: "valid", details: { account: "Boutique", zeroAmountParcels: false } });
  });

  it("refuses an account that keeps a stock: its parcels need a product reference Wocart does not send", async () => {
    fetchMock.mockResolvedValueOnce(json({ id_fournisseur: 12, nom_fournisseur: "Boutique", stock: true, colis_0da: false }));
    expect(await carrier().verifyConnection!()).toMatchObject({ ok: false, code: "stock_account" });
  });

  it("says when the KEY or Token is refused", async () => {
    fetchMock.mockResolvedValueOnce(json({ error: { code: "api_non_autorise", message: "Clé ou token API invalide, ou accès désactivé" } }, 401));
    expect(await carrier().verifyConnection!()).toMatchObject({ ok: false, code: "invalid_credentials" });
  });

  it("an outage is not a verdict", async () => {
    fetchMock.mockImplementation(async () => json({}, 503));
    expect((await failure(carrier().verifyConnection!())).kind).toBe("unavailable");
  });
});

describe("confirming (POST /colis/confirmer)", () => {
  it("confirms the parcel by its tracking", async () => {
    fetchMock.mockResolvedValueOnce(json({ total: 1, confirmes: 1, echecs: 0, resultats: [{ tracking: "EC1", ok: true, erreur: null }] }));
    await carrier().validate!(ref("EC1"));
    expect(call().body).toEqual({ trackings: ["EC1"] });
  });

  it("a parcel already confirmed counts as done", async () => {
    fetchMock.mockResolvedValueOnce(json({ total: 1, confirmes: 0, echecs: 1, resultats: [{ tracking: "EC1", ok: false, erreur: "colis déjà confirmé" }] }));
    await expect(carrier().validate!(ref("EC1"))).resolves.toBeUndefined();
  });

  it("any other refusal is a refusal", async () => {
    fetchMock.mockResolvedValueOnce(json({ total: 1, confirmes: 0, echecs: 1, resultats: [{ tracking: "EC1", ok: false, erreur: "colis introuvable" }] }));
    expect((await failure(carrier().validate!(ref("EC1")))).message).toBe("colis introuvable");
  });
});

describe("editing (PUT /colis/{tracking})", () => {
  const detail = {
    tracking: "EC1", situation: "EnCours", id_situation: 1, etat_logistique: "En Préparation", id_etat_logistique: 1,
    nom_complet: "Amine B.", mobile: "0770123456", commune: "Alger Centre", id_wilaya: 16, article: "Casque audio",
    quantite: 2, total: 4500, note_fournisseur: "Fragile", stopdesk: 0, code_stopdesk: null, id_externe: "ORD-1",
  };

  it("sends the whole parcel: what the patch changes, and the rest as E-com has it", async () => {
    fetchMock.mockResolvedValueOnce(json(detail)).mockResolvedValueOnce(json({ tracking: "EC1", ok: true, erreur: null }));
    await carrier().update!(ref("EC1"), {
      reference: "ORD-1", customerName: "Sara K.", phone: "0560998877", address: "Rue 2",
      destination: { wilaya: { ref: "31", number: 31, name: "Oran" }, commune: { ref: "9", name: "Bir El Djir" } }, amount: 5000,
    });
    expect(call(0)).toMatchObject({ method: "GET", url: "https://ecom-dz.com/api_v2/colis/EC1" });
    expect(call(1).method).toBe("PUT");
    expect(call(1).body).toEqual({
      nom_complet: "Sara K.", mobile_1: "0560998877", id_wilaya: 31, stopdesk: 0, commune: "Bir El Djir",
      article: "Casque audio", quantite: 2, total: 5000, adresse: "Rue 2", note_fournisseur: "Fragile",
    });
    expect(call(1).body).not.toHaveProperty("id_externe");
  });

  it("keeps a stop-desk parcel at its desk, and refuses to move it to another wilaya", async () => {
    const desk = { ...detail, stopdesk: 1, code_stopdesk: "16L", commune: "Draria" };
    fetchMock.mockResolvedValueOnce(json(desk)).mockResolvedValueOnce(json({ tracking: "EC1", ok: true, erreur: null }));
    await carrier().update!(ref("EC1"), { customerName: "X", destination: { wilaya: { ref: "16", number: 16, name: "Alger" }, commune: { ref: "1", name: "Kouba" } } });
    expect(call(1).body).toMatchObject({ stopdesk: 1, code_stopdesk: "16L", id_wilaya: 16 });
    expect(call(1).body).not.toHaveProperty("commune");

    fetchMock.mockReset();
    fetchMock.mockResolvedValueOnce(json(desk));
    const error = await failure(carrier().update!(ref("EC1"), { destination: { wilaya: { ref: "31", number: 31, name: "Oran" }, commune: { ref: "9", name: "Oran" } } }));
    expect(error.kind).toBe("rejected");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("new remarks replace the note; none sent keeps it", async () => {
    fetchMock.mockResolvedValueOnce(json(detail)).mockResolvedValueOnce(json({ tracking: "EC1", ok: true, erreur: null }));
    await carrier().update!(ref("EC1"), { remarks: "Appeler le soir" });
    expect(call(1).body).toMatchObject({ note_fournisseur: "Appeler le soir", total: 4500, nom_complet: "Amine B.", commune: "Alger Centre" });
  });

  it("a parcel no longer in preparation is refused with E-com's reason", async () => {
    fetchMock.mockResolvedValueOnce(json(detail)).mockResolvedValueOnce(json({ tracking: "EC1", ok: false, erreur: "colis non modifiable" }));
    expect((await failure(carrier().update!(ref("EC1"), { amount: 4000 }))).message).toBe("colis non modifiable");
  });

  it("an amount under the account's minimum is refused", async () => {
    fetchMock.mockResolvedValueOnce(json(detail)).mockResolvedValueOnce(
      json({ error: { code: "total_insuffisant", message: "total minimum 500 DA pour cette wilaya", details: { total_minimum: 500 } } }, 422),
    );
    const error = await failure(carrier().update!(ref("EC1"), { amount: 50 }));
    expect([error.kind, error.carrierCode]).toEqual(["rejected", "total_insuffisant"]);
    expect(error.refusal).toEqual({ reason: "amount_below_minimum", minimum: 500 });
    expect(error.message).toContain("[total_insuffisant]");
  });
});

describe("deleting (DELETE /colis/{tracking})", () => {
  it("deletes a parcel in preparation", async () => {
    fetchMock.mockResolvedValueOnce(json({ tracking: "EC1", ok: true }));
    await carrier().cancel!(ref("EC1"));
    expect(call()).toMatchObject({ method: "DELETE", url: "https://ecom-dz.com/api_v2/colis/EC1" });
  });

  it("a parcel E-com already deleted counts as cancelled", async () => {
    fetchMock.mockResolvedValueOnce(json({ error: { code: "colis_non_supprimable", message: "non supprimable" } }, 409)).mockResolvedValueOnce(
      json({ tracking: "EC1", etat_logistique: "Supprimée", id_etat_logistique: 14 }),
    );
    await expect(carrier().cancel!(ref("EC1"))).resolves.toBeUndefined();
  });

  it("a parcel that has left preparation cannot be deleted", async () => {
    fetchMock.mockResolvedValueOnce(json({ error: { code: "colis_non_supprimable", message: "non supprimable" } }, 409)).mockResolvedValueOnce(
      json({ tracking: "EC1", etat_logistique: "En Traitement", id_etat_logistique: 2 }),
    );
    expect((await failure(carrier().cancel!(ref("EC1")))).kind).toBe("rejected");
  });

  it("an unknown parcel is not taken for a deleted one", async () => {
    fetchMock.mockResolvedValueOnce(json({ error: { code: "colis_introuvable", message: "Colis introuvable" } }, 404));
    expect((await failure(carrier().cancel!(ref("EC1")))).httpStatus).toBe(404);
  });
});

describe("history (POST /colis/historique)", () => {
  it("reads each step as a status at its instant, with its comment, for the parcels asked", async () => {
    fetchMock.mockResolvedValueOnce(
      json({
        resultats: [
          {
            tracking: "EC1", id_externe: "ORD-1", trouve: true,
            historique: [
              { date: "2026-11-23 21:08:43+01:00", ville: 42, situation: "En Préparation", commentaire: "Création Api_v2" },
              { date: "2026-11-25 10:00:00+01:00", ville: 16, situation: "Sortir en livraison", commentaire: null },
              { date: "not a date", ville: 16, situation: "Livrée", commentaire: null },
            ],
          },
          { tracking: "INCONNU", id_externe: null, trouve: false, historique: [] },
        ],
      }),
    );
    const histories = await carrier().fetchHistory!([ref("EC1"), ref("EC2")]);
    expect(call().body).toEqual({ trackings: ["EC1", "EC2"] });
    expect(histories.get("EC2")).toEqual([]);
    expect(histories.get("EC1")!.map((u) => [u.status, u.occurredAt, u.reason, u.match])).toEqual([
      [{ vocabulary: "situation", value: "En Préparation" }, "2026-11-23T20:08:43.000Z", "Création Api_v2", { carrierParcelId: "EC1", trackingNumber: "EC1", reference: "ORD-1" }],
      [{ vocabulary: "situation", value: "Sortir en livraison" }, "2026-11-25T09:00:00.000Z", null, { carrierParcelId: "EC1", trackingNumber: "EC1", reference: "ORD-1" }],
    ]);
  });

  it("asks nothing for no parcels", async () => {
    expect((await carrier().fetchHistory!([])).size).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("finding a parcel by our reference (POST /colis/statuts)", () => {
  const answer = (colis: Array<{ tracking: string; id_etat_logistique: number }>) =>
    json({ trackings: [], id_externes: [{ id_externe: "ORD-1", trouve: colis.length > 0, colis: colis.map((c) => ({ ...c, id_externe: "ORD-1", etat_logistique: "", date_action: null })) }] });

  it("finds the one parcel", async () => {
    fetchMock.mockResolvedValueOnce(answer([{ tracking: "EC1", id_etat_logistique: 1 }]));
    expect(await carrier().findByReference!("ORD-1", new Date())).toMatchObject({ carrierParcelId: "EC1", trackingNumber: "EC1" });
    expect(call().body).toEqual({ id_externes: ["ORD-1"] });
  });

  it("leaves out deleted parcels", async () => {
    fetchMock.mockResolvedValueOnce(answer([{ tracking: "EC0", id_etat_logistique: 14 }]));
    expect(await carrier().findByReference!("ORD-1", new Date())).toBeNull();
  });

  it("two live parcels for one order are for the merchant to choose", async () => {
    fetchMock.mockResolvedValueOnce(answer([{ tracking: "EC1", id_etat_logistique: 1 }, { tracking: "EC2", id_etat_logistique: 2 }, { tracking: "EC0", id_etat_logistique: 14 }]));
    expect((await failure(carrier().findByReference!("ORD-1", new Date()))).message).toMatch(/2 parcels/);
  });
});

describe("the label", () => {
  it("is E-com's PDF, fetched with the credentials", async () => {
    fetchMock.mockResolvedValueOnce(new Response(new Uint8Array([0x25, 0x50, 0x44, 0x46]), { status: 200, headers: { "content-type": "application/pdf" } }));
    const label = await carrier().label!(ref("EC1"));
    expect(call().url).toBe("https://ecom-dz.com/api_v2/colis/EC1/bordereau?format=10x10");
    expect(label.kind).toBe("pdf");
    expect(new Uint8Array((label as { body: ArrayBuffer }).body)).toEqual(new Uint8Array([0x25, 0x50, 0x44, 0x46]));
  });
});

describe("places and prices", () => {
  const answer = (url: string) => {
    if (url.endsWith("/wilayas")) {
      return json([
        { id: 16, libelle: "Alger", domicile: true, stopdesk: true },
        { id: 33, libelle: "Illizi", domicile: true, stopdesk: false },
        { id: 50, libelle: "Bordj Badji Mokhtar", domicile: false, stopdesk: false },
      ]);
    }
    if (url.endsWith("/tarifs")) {
      return json({
        id_fournisseur: 8, service: 35, emballage: 65,
        wilayas: [
          { wilaya: 16, domicile: 450, stopdesk: 200, annuler: 150 },
          { wilaya: 33, domicile: 1200, stopdesk: 700, annuler: 0 },
          { wilaya: 50, domicile: 0, stopdesk: 0, annuler: 0 },
        ],
      });
    }
    return json([
      { id: 523, id_wilaya: 16, commune: "Alger Centre", code_postal: 16001, livrable: true },
      { id: 600, id_wilaya: 16, commune: "Ouled Chebel", code_postal: 16050, livrable: false },
      { id: 900, id_wilaya: 33, commune: "Djanet", code_postal: 33001, livrable: true },
      { id: 1300, id_wilaya: 50, commune: "Bordj Badji Mokhtar", code_postal: 50001, livrable: true },
      { id: 9999, id_wilaya: 99, commune: "Nowhere", code_postal: null, livrable: true },
    ]);
  };

  it("lists each commune under its wilaya, at the wilaya's price plus the fees every parcel pays", async () => {
    fetchMock.mockImplementation(async (url: string) => answer(url));
    const places = await carrier().places();
    expect(places.map((p) => [p.wilaya.number, p.commune.ref, p.commune.name, p.home, p.rate])).toEqual([
      [16, "523", "Alger Centre", true, { home: 550, stopDesk: 300, homeReturn: 150, stopDeskReturn: 150 }],
      [16, "600", "Ouled Chebel", false, { home: 550, stopDesk: 300, homeReturn: 150, stopDeskReturn: 150 }],
      [33, "900", "Djanet", true, { home: 1300, stopDesk: null, homeReturn: 0, stopDeskReturn: 0 }],
      [50, "1300", "Bordj Badji Mokhtar", false, { home: null, stopDesk: null, homeReturn: 0, stopDeskReturn: 0 }],
    ]);
  });
});

describe("stop desks (GET /stopdesks)", () => {
  it("are all read in one call, each under its wilaya and commune, with its phones; a desk named after its town and place is in the place", async () => {
    fetchMock.mockResolvedValueOnce(
      json([
        { id: 125, id_wilaya: 16, nom_bureau: "Bab Ezzouar", code_stopdesk: "16B", adresse: "Devant clinique", adresse_maps: null, tel_contact: "0560301762, 0770608746", commune: "Bab Ezzouar" },
        { id: 1, id_wilaya: 1, nom_bureau: "Adrar", code_stopdesk: " ", adresse: null, adresse_maps: null, tel_contact: null, commune: null },
        { id: 205, id_wilaya: 16, nom_bureau: "Alger - Hussein Dey", code_stopdesk: "16K", adresse: null, adresse_maps: null, tel_contact: "0770006944", commune: "Alger" },
        { id: 300, id_wilaya: 31, nom_bureau: "Oran - Essabah", code_stopdesk: "31E", adresse: null, adresse_maps: null, tel_contact: null, commune: "Essabah" },
      ]),
    );
    expect(await carrier().stopDesks!()).toEqual([
      { code: "16B", name: "Bab Ezzouar", commune: "Bab Ezzouar", communeRef: null, address: "Devant clinique", phones: ["0560301762", "0770608746"], wilayaNumber: 16 },
      { code: "16K", name: "Alger - Hussein Dey", commune: "Hussein Dey", communeRef: null, address: null, phones: ["0770006944"], wilayaNumber: 16 },
      { code: "31E", name: "Oran - Essabah", commune: "Essabah", communeRef: null, address: null, phones: [], wilayaNumber: 31 },
    ]);
    expect(call().url).toBe("https://ecom-dz.com/api_v2/stopdesks");
  });
});

describe("what E-com's statuses mean", () => {
  const meaning = (value: string) => interpretEcom({ vocabulary: ECOM_VOCABULARY, value });

  it("knows every label GET /webhook/events lists (December 2026)", () => {
    const listed = [
      "Annuler", "Annuler x3", "Appel Tel", "Attend Confirmation", "Au Bureau", "BIZ", "Commande Annuler", "Commande Confirmée",
      "Commande Reporté", "Commande a Relancé", "Dispatcher", "En Préparation", "En Traitement", "En attente du client", "En livraison",
      "EnCours", "Encaisser", "Information", "Livrée", "Ne Réponde pas #1", "Ne Réponde pas #2", "Ne Réponde pas #3", "Perdu", "Poids",
      "Recouvert", "Reporté", "Reporté Commune Erronée", "Reporté Wilaya Erronée", "Retour Fournisseur", "Retour Navette", "Retour Stock",
      "Retour de Dispatche", "Récupérer", "SMS Envoyé", "Sortir en livraison", "Suivi par E-com", "Supprimée", "Type de Colis",
      "Type de Livraison", "WhatsApp OK",
    ];
    expect(listed.filter((label) => meaning(label).kind === "unknown")).toEqual([]);
    expect(Object.keys(ECOM_STATUSES).sort()).toEqual([...listed].sort());
  });

  it("reads the delivery's milestones", () => {
    expect(meaning("Sortir en livraison")).toEqual({ kind: "milestone", milestone: "out_for_delivery" });
    expect(meaning("En livraison")).toEqual({ kind: "milestone", milestone: "out_for_delivery" });
    expect(meaning("Livrée")).toEqual({ kind: "milestone", milestone: "delivered" });
    expect(meaning("Annuler")).toEqual({ kind: "milestone", milestone: "return_started" });
    expect(meaning("Annuler x3")).toEqual({ kind: "milestone", milestone: "return_started" });
    expect(meaning("Retour Fournisseur")).toEqual({ kind: "milestone", milestone: "returned" });
    expect(meaning("Supprimée")).toEqual({ kind: "milestone", milestone: "cancelled" });
    expect(meaning("Commande Annuler")).toEqual({ kind: "milestone", milestone: "cancelled" });
  });

  it("counts unanswered calls as failed attempts, the cash as collection, and a wrong address as the merchant's to fix", () => {
    expect(meaning("Ne Réponde pas #2")).toEqual({ kind: "failed_attempt" });
    expect(meaning("Encaisser")).toEqual({ kind: "collection" });
    expect(meaning("Recouvert")).toEqual({ kind: "collection" });
    expect(meaning("Reporté Commune Erronée")).toEqual({ kind: "exception" });
    expect(meaning("Perdu")).toEqual({ kind: "exception" });
    expect(meaning("Appel Tel")).toEqual({ kind: "progress" });
    expect(meaning("Récupérer")).toEqual({ kind: "progress" });
  });

  it("reads a parcel sent back, by dispatch or by shuttle, as a return that started", () => {
    expect(meaning("Retour de Dispatche")).toEqual({ kind: "milestone", milestone: "return_started" });
    expect(meaning("Retour Navette")).toEqual({ kind: "milestone", milestone: "return_started" });
    expect(meaning("Reporté")).toEqual({ kind: "progress" });
    expect(meaning("Commande Reporté")).toEqual({ kind: "progress" });
  });

  describe("real parcels' histories (December 2026), replayed", () => {
    const replay = (steps: string[]) =>
      steps.reduce(
        (facts, step, index) =>
          applyEvent(facts, { providerStatus: step, interpretation: meaning(step), occurredAt: new Date(Date.UTC(2026, 11, 1, 8, index)).toISOString() }).next,
        EMPTY_DELIVERY_FACTS,
      );
    const outcome = (steps: string[]) => {
      const facts = replay(steps);
      return { closed: closingMilestone(facts), returnStarted: facts.returnStartedAt !== null, attempts: facts.deliveryAttempts, attention: facts.attentionSince !== null };
    };
    const START = ["En Préparation", "En Traitement", "Dispatcher", "Dispatcher", "Au Bureau", "Sortir en livraison", "En livraison", "SMS Envoyé", "Appel Tel"];

    it("delivered, cashed and paid out", () => {
      expect(outcome([...START, "En attente du client", "Livrée", "Encaisser", "Recouvert", "Récupérer", "Récupérer"])).toEqual({ closed: "delivered", returnStarted: false, attempts: 0, attention: false });
    });

    it("given up, then delivered after all", () => {
      expect(outcome([...START, "Annuler", "En attente du client", "Appel Tel", "Livrée", "Encaisser", "Recouvert"])).toMatchObject({ closed: "delivered", returnStarted: true });
    });

    it("put off to a new date, then delivered", () => {
      expect(outcome([...START, "Ne Réponde pas #1", "Suivi par E-com", "Reporté", "Sortir en livraison", "Livrée", "Encaisser", "Recouvert"])).toEqual({ closed: "delivered", returnStarted: false, attempts: 1, attention: false });
    });

    it("three unanswered calls, then back with the merchant", () => {
      expect(outcome([...START, "Ne Réponde pas #1", "Ne Réponde pas #2", "Ne Réponde pas #3", "Annuler", "En livraison", "Au Bureau", "Dispatcher", "Au Bureau", "Retour Fournisseur"])).toEqual({ closed: "returned", returnStarted: true, attempts: 3, attention: false });
    });

    it("given up, put off, tried again, given up, then back with the merchant", () => {
      expect(outcome([...START, "Annuler", "Reporté", "Au Bureau", "Sortir en livraison", "En livraison", "Appel Tel", "En attente du client", "Annuler", "Au Bureau", "Suivi par E-com", "Dispatcher", "Dispatcher", "Au Bureau", "Retour Fournisseur"])).toMatchObject({ closed: "returned", returnStarted: true });
    });
  });

  it("matches labels without case or accents, and guesses nothing", () => {
    expect(meaning("LIVREE")).toEqual({ kind: "milestone", milestone: "delivered" });
    expect(meaning("ne reponde pas #1")).toEqual({ kind: "failed_attempt" });
    expect(meaning("Livrée partiellement")).toEqual({ kind: "unknown" });
    expect(interpretEcom({ vocabulary: "event", value: "Livrée" })).toEqual({ kind: "unknown" });
  });
});
