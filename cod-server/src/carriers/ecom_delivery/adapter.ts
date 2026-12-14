/**
 * E-com Delivery (https://ecom-dz.com) — the carrier contract over its API v2.
 *
 * Source: the API v2 documentation (version 2.156, December 2026) and live
 * answers. Facts that shape this adapter:
 *   - Auth: `X-API-Key` (fixed) and `X-API-Token` (regenerable) on every call.
 *     Limits: 50 requests a minute, 2000 an hour, 20000 a day (429 beyond).
 *     The cron pulls at most 20 parcels a company every five minutes, one
 *     history call; a 429 ends that company's run and its oldest parcels go
 *     first next time.
 *   - `POST /colis` takes 1 to 100 parcels and answers 201 even when a line
 *     fails: each line says `ok`, with a stable `code` when refused. Unknown
 *     fields, or a field over its length, refuse the whole call (422).
 *   - A created parcel is "En Préparation": it can be edited (`PUT`, which
 *     replaces every field) and deleted until it is confirmed
 *     (`POST /colis/confirmer`), after which neither is possible.
 *   - An account with `colis_0da: false` cannot collect less than its
 *     delivery price for the wilaya (`total_insuffisant`), and a blocked
 *     account is refused every creation (403 `fournisseur_bloque`). Both
 *     become refusals the merchant reads in their language; the minimum is
 *     not checked before sending, since E-com names it in the refusal and a
 *     copy of its rule here would go stale.
 *   - An account that keeps a stock needs a product reference from its own
 *     catalogue on every parcel: Wocart does not send one, so such an
 *     account is refused at connection.
 *   - History by batch of 40 (`POST /colis/historique`); a parcel is found by
 *     our reference with `POST /colis/statuts` (`id_externe`, 20 characters).
 *   - Webhooks are one per account (`./webhook.ts`). Updates are pulled until
 *     the merchant turns Wocart's on (`webhook: true` in the settings, written
 *     only by registering it); then they are pushed, and still pulled on
 *     schedule, since the merchant can point that one webhook elsewhere from
 *     E-com's portal at any time.
 *   - The label is a PDF behind the same credentials.
 */

import { z } from "zod";
import type { Interpretation } from "../../../../cod-shared/shipments/interpretation";
import {
  CarrierError,
  type CarrierAdapter,
  type CarrierRefusal,
  type CarrierBulkItem,
  type CarrierCapabilities,
  type CarrierConnectionCheck,
  type CarrierLabel,
  type CarrierParcel,
  type CarrierPlace,
  type CarrierRef,
  type CarrierShipmentInput,
  type CarrierShipmentPatch,
  type CarrierStatus,
  type CarrierStopDesk,
  type CarrierUpdate,
  type CarrierWebhook,
} from "../contract";
import { createCarrierHttp, type CarrierHttp } from "../http";
import { amount, deliveryPrice } from "../price";
import { carrierInstant } from "../time";
import { ECOM_VOCABULARY, interpretEcom } from "./interpret";
import { ecomWebhook } from "./webhook";
import type {
  EcomAccount,
  EcomCommune,
  EcomConfirmResponse,
  EcomCreateResponse,
  EcomCreateResult,
  EcomErrorBody,
  EcomHistoryResponse,
  EcomParcelDetail,
  EcomParcelRequest,
  EcomStatusesResponse,
  EcomStopDesk,
  EcomTarifs,
  EcomUpdateResponse,
  EcomWilaya,
} from "./types";

const BASE_URL = "https://ecom-dz.com/api_v2";
const LABEL = "E-com Delivery";
/** The logistic state of a deleted parcel. */
const DELETED_STATE = 14;
export const ECOM_LABEL_FORMAT = "10x10";

/** The API's own ceilings: a value over one refuses the whole call. */
export const ECOM_LIMITS = { name: 60, phone: 25, commune: 50, address: 100, article: 255, note: 255, reference: 20 } as const;

export const ecomConfigSchema = z.object({
  /** Wocart's webhook is registered at E-com: set and cleared only by registering it. */
  webhook: z.literal(true).optional(),
});
export type EcomConfig = z.infer<typeof ecomConfigSchema>;

export interface EcomCredentials {
  /** `X-API-Key`: the account's fixed KEY. */
  apiKey: string;
  /** `X-API-Token`: the account's Token, which it can regenerate. */
  apiToken: string;
}

export const ECOM_CAPABILITIES: CarrierCapabilities = {
  homeDelivery: true,
  stopDesk: true,
  separateValidation: true,
  bulkCreate: 100,
  parcelFields: { weight: false, fragile: false, remarks: true },
  limits: { maxAmount: 150_000, maxDescription: ECOM_LIMITS.article },
  update: true,
  cancel: true,
  remarks: { add: false, list: false },
  history: true,
  historyBatch: 40,
  findByReference: true,
  updates: "pull",
  label: true,
  askReturn: false,
  requestNewAttempt: false,
  confirmReturn: false,
  stopDeskList: true,
  verifyConnection: true,
};

/** With Wocart's webhook registered, updates are pushed as well as pulled. */
export function ecomCapabilities(config: EcomConfig): CarrierCapabilities {
  return config.webhook ? { ...ECOM_CAPABILITIES, updates: "webhook" } : ECOM_CAPABILITIES;
}

/** The API client for an account, shared by the adapter and the webhook subscription. */
export function ecomHttp(credentials: EcomCredentials): CarrierHttp {
  return createCarrierHttp({
    provider: "ecom_delivery",
    label: LABEL,
    baseUrl: BASE_URL,
    headers: () => ({
      "X-API-Key": credentials.apiKey,
      "X-API-Token": credentials.apiToken,
      "Content-Type": "application/json",
      Accept: "application/json",
    }),
    describeError: (_status, json) => describe(json),
    errorCode: (_status, json) => errorOf(json)?.code ?? null,
    refusal: (_status, json) => refusalOf(errorOf(json)?.code, errorOf(json)?.details),
  });
}

const errorOf = (json: unknown) => (json as EcomErrorBody | null)?.error ?? (json as { detail?: EcomErrorBody } | null)?.detail?.error ?? null;

/**
 * E-com's codes the platform understands. `total_insuffisant` gives the amount
 * to reach in `details.total_minimum` (never read from the sentence); a
 * blocked account (`fournisseur_bloque`) still reads, edits and prints.
 */
function refusalOf(code: string | null | undefined, details: unknown): CarrierRefusal | null {
  if (code === "fournisseur_bloque") return { reason: "account_blocked" };
  if (code !== "total_insuffisant") return null;
  const minimum = (details as { total_minimum?: unknown } | null)?.total_minimum;
  return { reason: "amount_below_minimum", minimum: typeof minimum === "number" && Number.isFinite(minimum) ? minimum : null };
}

/** E-com's error body as one line: its message, the fields a validation names, and its code. */
function describe(json: unknown): string | null {
  const error = errorOf(json);
  if (!error) return null;
  const fields = Array.isArray(error.details)
    ? (error.details as Array<{ champ?: string; raison?: string }>).map((d) => `${d.champ ?? "?"}: ${d.raison ?? "?"}`).join(" | ")
    : "";
  const text = [error.message, fields].filter(Boolean).join(" — ");
  return `${text || "refused"}${error.code ? ` [${error.code}]` : ""}`;
}

const fit = (text: string | null | undefined, max: number) => (text ?? "").trim().slice(0, max);

function lineRefusal(result: EcomCreateResult): CarrierError {
  return new CarrierError("ecom_delivery", "rejected", result.erreur ?? `${LABEL} refused this parcel`, {
    carrierCode: result.code ?? null,
    refusal: refusalOf(result.code, result.details),
  });
}

export class EcomDeliveryCarrier implements CarrierAdapter {
  readonly provider = "ecom_delivery" as const;
  readonly capabilities: CarrierCapabilities;
  readonly webhook?: CarrierWebhook;
  private readonly http: CarrierHttp;

  constructor(credentials: EcomCredentials, config: EcomConfig = {}) {
    this.http = ecomHttp(credentials);
    this.capabilities = ecomCapabilities(config);
    if (this.capabilities.updates === "webhook") this.webhook = ecomWebhook;
  }

  interpret(status: CarrierStatus): Interpretation {
    return interpretEcom(status);
  }

  private request(input: CarrierShipmentInput): EcomParcelRequest {
    const note = fit(input.remarks, ECOM_LIMITS.note);
    const address = fit(input.address, ECOM_LIMITS.address);
    return {
      nom_complet: fit(input.customerName, ECOM_LIMITS.name),
      mobile_1: fit(input.phone, ECOM_LIMITS.phone),
      ...(input.phone2?.trim() ? { mobile_2: fit(input.phone2, ECOM_LIMITS.phone) } : {}),
      id_wilaya: input.destination.wilaya.number,
      stopdesk: input.stopDesk ? 1 : 0,
      ...(input.stopDesk ? { code_stopdesk: input.stationCode ?? "" } : { commune: fit(input.destination.commune.name, ECOM_LIMITS.commune) }),
      article: fit(input.productDescription, ECOM_LIMITS.article),
      quantite: 1,
      total: input.amount,
      ...(address ? { adresse: address } : {}),
      ...(note ? { note_fournisseur: note } : {}),
      id_externe: input.reference,
    };
  }

  private parcel(result: EcomCreateResult): CarrierParcel {
    const tracking = result.tracking!;
    return {
      carrierParcelId: tracking,
      trackingNumber: tracking,
      carrierData: { id_colis: result.id_colis, code_stopdesk: result.code_stopdesk ?? null },
      labelUrl: null,
    };
  }

  async createShipment(input: CarrierShipmentInput): Promise<CarrierParcel> {
    const [item] = await this.createShipments([input]);
    if (item.ok) return item.parcel;
    throw item.error;
  }

  /**
   * One call for every parcel. A reference longer than E-com takes would
   * refuse the whole call, so its parcel is refused here and never sent.
   */
  async createShipments(inputs: CarrierShipmentInput[]): Promise<CarrierBulkItem[]> {
    const items: Array<CarrierBulkItem | null> = inputs.map((input) =>
      input.reference.length > ECOM_LIMITS.reference
        ? { reference: input.reference, ok: false, error: new CarrierError("ecom_delivery", "rejected", `${LABEL} takes a reference of at most ${ECOM_LIMITS.reference} characters; "${input.reference}" is longer`) }
        : null,
    );
    const sent = inputs.map((input, i) => ({ input, i })).filter(({ i }) => items[i] === null);
    if (sent.length === 0) return items as CarrierBulkItem[];

    let res: EcomCreateResponse;
    try {
      res = await this.http.write<EcomCreateResponse>("POST", "/colis", sent.map(({ input }) => this.request(input)));
    } catch (error) {
      if (error instanceof CarrierError && error.refusal?.reason === "account_blocked") {
        throw new CarrierError("ecom_delivery", "rejected", `${LABEL} has blocked parcel creation on this account; parcels already sent can still be followed`, {
          httpStatus: error.httpStatus,
          carrierCode: error.carrierCode,
          refusal: error.refusal,
        });
      }
      throw error;
    }
    const byIndex = new Map((Array.isArray(res?.resultats) ? res.resultats : []).map((r) => [r.index, r]));
    sent.forEach(({ input, i }, position) => {
      const result = byIndex.get(position);
      const reference = input.reference;
      if (result?.ok && result.tracking) items[i] = { reference, ok: true, parcel: this.parcel(result) };
      else if (result && !result.ok) items[i] = { reference, ok: false, error: lineRefusal(result) };
      else items[i] = { reference, ok: false, error: new CarrierError("ecom_delivery", "ambiguous", `${LABEL}'s answer does not say what happened to this parcel`) };
    });
    return items as CarrierBulkItem[];
  }

  /** `GET /test` names the account; a stock account cannot take Wocart's parcels. */
  async verifyConnection(): Promise<CarrierConnectionCheck> {
    let account: EcomAccount;
    try {
      account = await this.http.read<EcomAccount>("GET", "/test");
    } catch (error) {
      if (error instanceof CarrierError && (error.kind === "auth" || error.httpStatus === 401)) {
        return { ok: false, code: "invalid_credentials", message: "The API KEY or Token was refused" };
      }
      throw error;
    }
    if (account.stock) {
      return {
        ok: false,
        code: "stock_account",
        message: `This ${LABEL} account keeps a stock: each parcel needs a product reference from its catalogue, which Wocart does not send`,
        details: { account: account.nom_fournisseur },
      };
    }
    return { ok: true, code: "valid", message: "KEY and Token are valid", details: { account: account.nom_fournisseur, zeroAmountParcels: account.colis_0da } };
  }

  /** Confirming a parcel E-com already confirmed changes nothing — it counts as done. */
  async validate(ref: CarrierRef): Promise<void> {
    const res = await this.http.write<EcomConfirmResponse>("POST", "/colis/confirmer", { trackings: [ref.carrierParcelId] });
    const result = res?.resultats?.find((r) => r.tracking === ref.carrierParcelId) ?? res?.resultats?.[0];
    if (!result) throw new CarrierError("ecom_delivery", "ambiguous", `${LABEL}'s answer does not say whether the parcel was confirmed`);
    if (!result.ok && !/d[ée]j[àa] confirm/i.test(result.erreur ?? "")) {
      throw new CarrierError("ecom_delivery", "rejected", result.erreur ?? `${LABEL} refused to confirm the parcel`);
    }
  }

  /**
   * `PUT` replaces the whole parcel, so what the patch leaves out is read
   * from E-com first. A stop-desk parcel keeps its desk, and so its wilaya.
   */
  async update(ref: CarrierRef, patch: CarrierShipmentPatch): Promise<void> {
    const tracking = encodeURIComponent(ref.carrierParcelId);
    const current = await this.http.read<EcomParcelDetail>("GET", `/colis/${tracking}`);
    const stopDesk = current.stopdesk === 1;
    if (stopDesk && patch.destination && patch.destination.wilaya.number !== current.id_wilaya) {
      throw new CarrierError("ecom_delivery", "rejected", `A stop-desk parcel stays at its desk (${current.code_stopdesk ?? "?"}): its wilaya cannot change`);
    }
    const address = patch.address !== undefined ? fit(patch.address, ECOM_LIMITS.address) : null;
    const note = patch.remarks !== undefined ? fit(patch.remarks, ECOM_LIMITS.note) : fit(current.note_fournisseur, ECOM_LIMITS.note);
    const body: Omit<EcomParcelRequest, "id_externe"> = {
      nom_complet: fit(patch.customerName ?? current.nom_complet, ECOM_LIMITS.name),
      mobile_1: fit(patch.phone ?? current.mobile, ECOM_LIMITS.phone),
      ...(patch.phone2?.trim() ? { mobile_2: fit(patch.phone2, ECOM_LIMITS.phone) } : {}),
      id_wilaya: stopDesk ? current.id_wilaya : (patch.destination?.wilaya.number ?? current.id_wilaya),
      stopdesk: stopDesk ? 1 : 0,
      ...(stopDesk
        ? { code_stopdesk: current.code_stopdesk ?? "" }
        : { commune: fit(patch.destination?.commune.name ?? current.commune, ECOM_LIMITS.commune) }),
      article: current.article,
      quantite: current.quantite || 1,
      total: patch.amount ?? current.total,
      ...(address !== null ? { adresse: address } : {}),
      ...(note ? { note_fournisseur: note } : {}),
    };
    const res = await this.http.write<EcomUpdateResponse>("PUT", `/colis/${tracking}`, body);
    if (!res?.ok) throw new CarrierError("ecom_delivery", "rejected", res?.erreur ?? `${LABEL} refused the change — the parcel has probably been confirmed`);
  }

  /** Deletion is possible only while the parcel is in preparation; one already deleted counts as cancelled. */
  async cancel(ref: CarrierRef): Promise<void> {
    try {
      const res = await this.http.write<{ ok?: boolean; erreur?: string }>("DELETE", `/colis/${encodeURIComponent(ref.carrierParcelId)}`);
      if (res?.ok === false) throw new CarrierError("ecom_delivery", "rejected", res.erreur ?? `${LABEL} will not delete this parcel`);
    } catch (error) {
      if (!(error instanceof CarrierError) || error.kind !== "rejected") throw error;
      if (error.httpStatus === 409 && (await this.isDeleted(ref))) return;
      throw error;
    }
  }

  private async isDeleted(ref: CarrierRef): Promise<boolean> {
    try {
      const detail = await this.http.read<EcomParcelDetail>("GET", `/colis/${encodeURIComponent(ref.carrierParcelId)}`);
      return detail.id_etat_logistique === DELETED_STATE;
    } catch {
      return false;
    }
  }

  async fetchHistory(refs: CarrierRef[]): Promise<Map<string, CarrierUpdate[]>> {
    const byParcel = new Map<string, CarrierUpdate[]>(refs.map((r) => [r.carrierParcelId, []]));
    if (refs.length === 0) return byParcel;
    const res = await this.http.read<EcomHistoryResponse>("POST", "/colis/historique", { trackings: refs.map((r) => r.carrierParcelId) });
    for (const found of res?.resultats ?? []) {
      const updates = byParcel.get(found.tracking);
      if (!updates || !found.trouve) continue;
      const match = { carrierParcelId: found.tracking, trackingNumber: found.tracking, ...(found.id_externe ? { reference: found.id_externe } : {}) };
      for (const step of found.historique ?? []) {
        const occurredAt = carrierInstant(step.date?.replace(" ", "T"));
        const value = step.situation?.trim();
        if (!occurredAt || !value) continue;
        updates.push({ match, status: { vocabulary: ECOM_VOCABULARY, value }, reason: step.commentaire?.trim() || null, occurredAt, raw: step });
      }
    }
    return byParcel;
  }

  /** E-com's parcels for our reference, leaving out deleted ones. */
  async findByReference(reference: string): Promise<CarrierParcel | null> {
    if (reference.length > ECOM_LIMITS.reference) return null;
    const res = await this.http.read<EcomStatusesResponse>("POST", "/colis/statuts", { id_externes: [reference] });
    const entry = res?.id_externes?.find((e) => e.id_externe === reference);
    const live = (entry?.trouve ? entry.colis ?? [] : []).filter((p) => p.id_externe === reference && p.id_etat_logistique !== DELETED_STATE);
    if (live.length === 0) return null;
    if (live.length > 1) {
      throw new CarrierError("ecom_delivery", "rejected", `${LABEL} has ${live.length} parcels for order "${reference}"; choose the right tracking number by hand`);
    }
    return { carrierParcelId: live[0].tracking, trackingNumber: live[0].tracking, carrierData: null, labelUrl: null };
  }

  async label(ref: CarrierRef): Promise<CarrierLabel> {
    const response = await this.http.readRaw(`/colis/${encodeURIComponent(ref.carrierParcelId)}/bordereau?format=${ECOM_LABEL_FORMAT}`);
    return { kind: "pdf", body: await response.arrayBuffer() };
  }

  /**
   * E-com checks a home parcel's commune by name inside its wilaya, and
   * refuses a commune it does not serve (`livrable: false`) or a mode a
   * wilaya has closed. Its prices are the account's grid, one per wilaya,
   * plus the service and packing fees every parcel pays; `annuler` is what a
   * parcel that comes back costs.
   */
  async places(): Promise<CarrierPlace[]> {
    const [wilayaList, communes, tarifs] = await Promise.all([
      this.http.read<EcomWilaya[]>("GET", "/wilayas"),
      this.http.read<EcomCommune[]>("GET", "/communes"),
      this.http.read<EcomTarifs>("GET", "/tarifs"),
    ]);
    const wilayas = new Map((Array.isArray(wilayaList) ? wilayaList : []).map((w) => [w.id, w]));
    const perParcel = (amount(tarifs?.service) ?? 0) + (amount(tarifs?.emballage) ?? 0);
    const grid = new Map((tarifs?.wilayas ?? []).map((t) => [t.wilaya, t]));
    const priced = (value: unknown, open: boolean) => {
      const price = open ? deliveryPrice(value) : null;
      return price === null ? null : price + perParcel;
    };
    const places: CarrierPlace[] = [];
    for (const c of Array.isArray(communes) ? communes : []) {
      const wilaya = wilayas.get(c.id_wilaya);
      if (!wilaya) continue;
      const tarif = grid.get(wilaya.id);
      const returnFee = amount(tarif?.annuler);
      places.push({
        wilaya: { ref: String(wilaya.id), number: wilaya.id, name: wilaya.libelle },
        commune: { ref: String(c.id), name: c.commune },
        home: c.livrable && wilaya.domicile,
        rate: {
          home: priced(tarif?.domicile, wilaya.domicile),
          stopDesk: priced(tarif?.stopdesk, wilaya.stopdesk),
          homeReturn: returnFee,
          stopDeskReturn: returnFee,
        },
      });
    }
    return places;
  }

  /**
   * E-com names some desks "<town> - <place>" and gives the town as their
   * commune ("Alger - Hussein Dey", commune "Alger"): the desk is in the place.
   */
  async stopDesks(): Promise<CarrierStopDesk[]> {
    const desks = await this.http.read<EcomStopDesk[]>("GET", "/stopdesks");
    const communeOf = (d: EcomStopDesk) => {
      const commune = d.commune?.trim() || null;
      const [town, place] = (d.nom_bureau ?? "").split(/\s+-\s+/, 2).map((part) => part?.trim());
      return commune && place && town?.toLowerCase() === commune.toLowerCase() ? place : commune;
    };
    return (Array.isArray(desks) ? desks : [])
      .filter((d) => d.code_stopdesk?.trim())
      .map((d) => ({
        code: d.code_stopdesk.trim(),
        name: d.nom_bureau?.trim() || d.code_stopdesk.trim(),
        commune: communeOf(d),
        communeRef: null,
        address: d.adresse?.trim() || null,
        phones: (d.tel_contact ?? "").split(/[,;/]/).map((p) => p.trim()).filter(Boolean),
        wilayaNumber: Number.isInteger(d.id_wilaya) && d.id_wilaya >= 1 ? d.id_wilaya : null,
      }));
  }
}
