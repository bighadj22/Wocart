/**
 * E-com Delivery API v2 — request and response shapes.
 * Base URL: https://ecom-dz.com/api_v2
 * Auth: `X-API-Key` (the account's fixed KEY) + `X-API-Token` (its regenerable Token).
 */

/** GET /test */
export interface EcomAccount {
  id_fournisseur: number;
  nom_fournisseur: string;
  /** The account keeps a stock: its parcels need a `ref_article` from its catalogue. */
  stock: boolean;
  /** The account may create a parcel with nothing to collect. */
  colis_0da: boolean;
}

/** GET /wilayas */
export interface EcomWilaya {
  id: number;
  libelle: string;
  domicile: boolean;
  stopdesk: boolean;
}

/** GET /communes */
export interface EcomCommune {
  id: number;
  id_wilaya: number;
  commune: string;
  code_postal: number | null;
  /** false: E-com refuses parcels to it. */
  livrable: boolean;
}

/** GET /stopdesks */
export interface EcomStopDesk {
  id: number;
  id_wilaya: number;
  nom_bureau: string;
  code_stopdesk: string;
  adresse: string | null;
  adresse_maps: string | null;
  /** Comma-separated phone numbers. */
  tel_contact: string | null;
  commune: string | null;
}

/** GET /tarifs — the account's own prices, in DZD. */
export interface EcomTarifs {
  id_fournisseur: number;
  /** Charged on every parcel, on top of its wilaya's price. */
  service: number;
  emballage: number;
  wilayas: Array<{ wilaya: number; domicile: number; stopdesk: number; annuler: number }>;
}

/** One parcel of POST /colis (a batch of 1 to 100). */
export interface EcomParcelRequest {
  nom_complet: string;
  mobile_1: string;
  mobile_2?: string;
  id_wilaya: number;
  commune?: string;
  code_stopdesk?: string;
  article: string;
  adresse?: string;
  quantite?: number;
  total: number;
  stopdesk: 0 | 1;
  note_fournisseur?: string;
  id_externe?: string;
}

export interface EcomCreateResult {
  index: number;
  ok: boolean;
  tracking: string | null;
  id_colis: number | null;
  tarif_si_livrer?: number | null;
  tarif_si_annuler?: number | null;
  code_stopdesk?: string | null;
  nom_stopdesk?: string | null;
  /** A stable refusal code (`total_insuffisant`…); test it, never the message. */
  code?: string | null;
  details?: Record<string, unknown> | null;
  erreur: string | null;
}

/** POST /colis — 201 even when a line fails. */
export interface EcomCreateResponse {
  total: number;
  crees: number;
  echecs: number;
  resultats: EcomCreateResult[];
}

/** GET /colis/{tracking} */
export interface EcomParcelDetail {
  tracking: string;
  situation: string;
  id_situation: number;
  etat_logistique: string;
  id_etat_logistique: number;
  nom_complet: string;
  mobile: string;
  commune: string;
  id_wilaya: number;
  article: string;
  quantite: number;
  total: number;
  note_fournisseur: string | null;
  stopdesk: 0 | 1;
  code_stopdesk: string | null;
  id_externe: string | null;
}

/** PUT /colis/{tracking} — 200 even when refused. */
export interface EcomUpdateResponse {
  tracking: string;
  ok: boolean;
  erreur: string | null;
}

/** POST /colis/confirmer */
export interface EcomConfirmResponse {
  resultats: Array<{ tracking: string; ok: boolean; erreur: string | null }>;
}

export interface EcomHistoryStep {
  date: string;
  /** The wilaya where it happened. */
  ville: number | null;
  /** A situation or a logistic state, by its label. */
  situation: string;
  commentaire: string | null;
}

/** POST /colis/historique (1 to 40 trackings). */
export interface EcomHistoryResponse {
  resultats: Array<{ tracking: string; id_externe: string | null; trouve: boolean; historique: EcomHistoryStep[] }>;
}

/** POST /colis/statuts */
export interface EcomStatusesResponse {
  id_externes?: Array<{
    id_externe: string;
    trouve: boolean;
    colis?: Array<{ tracking: string; id_externe: string | null; etat_logistique: string; id_etat_logistique: number; date_action: string | null }>;
  }>;
}

/** Every error: `{ error: { code, message, details? } }`. */
export interface EcomErrorBody {
  error?: { code?: string; message?: string; details?: unknown };
}

/** GET or PUT /webhook: the account's one subscription; the secret is never returned. */
export interface EcomWebhookSubscription {
  actif: boolean;
  url: string | null;
  events: string[];
}

/** POST /webhook/test */
export interface EcomWebhookTestResult {
  ok: boolean;
  detail: string | null;
  event?: string;
}

/** What E-com POSTs to the subscribed URL, one event per delivery. */
export interface EcomWebhookEvent {
  id: string;
  /** "2026-09-19 14:20:44+01:00" */
  date: string;
  tracking: string;
  /** The wilaya where it happened. */
  ville: number | null;
  situation: string;
  /** Null on a test event. */
  id_situation: number | null;
  etat_logistique: string | null;
  id_etat_logistique: number | null;
  commentaire: string | null;
  /** Null when E-com cannot find the parcel. */
  colis: { id_externe: string | null; commune: string | null; id_wilaya: number | null } | null;
}
