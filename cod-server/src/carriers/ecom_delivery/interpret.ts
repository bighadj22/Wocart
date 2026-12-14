/**
 * What E-com Delivery's statuses mean to Wocart.
 *
 * A parcel's history (`POST /colis/historique`) names each step by its label
 * alone: a situation (`GET /situations`) or a logistic state
 * (`GET /etats-logistiques`), from one list that `GET /webhook/events` also
 * gives. Labels are matched without case or accents.
 *
 * Read from the API's reference table and from 59 real parcels' histories
 * (December 2026; the paths are replayed in adapter.test.ts):
 *   - "Annuler" and "Annuler x3" are the courier giving up the delivery: the
 *     return starts. A started return can still end delivered, and does at
 *     E-com ("Annuler" then "Livrée"), or be put off and tried again.
 *   - "Retour de Dispatche" and "Retour Navette" are a parcel sent back, after
 *     dispatch or by shuttle (the table's words; neither appeared in those
 *     histories): the return starts, and the parcel is not back yet.
 *   - The goods are back with the merchant at "Retour Fournisseur" (every
 *     returned parcel ends there) or "Retour Stock".
 *   - "Encaisser" and "Recouvert" are the cash collected and paid out:
 *     collection. "Récupérer" follows them on delivered parcels, with a payout
 *     number, and says nothing new.
 *   - "Ne Réponde pas #1…#3" are failed attempts; "Reporté" is a new date
 *     (parcels went on to be delivered after it), but a wrong commune or
 *     wilaya needs the merchant.
 *   - "Supprimée" is a parcel deleted before it left; "Commande Annuler" an
 *     order cancelled by E-com's confirmation service: the parcel never ships.
 *   - The confirmation service's other steps, calls, SMS and E-com's own
 *     follow-up are progress.
 */

import type { Interpretation } from "../../../../cod-shared/shipments/interpretation";
import type { CarrierStatus } from "../contract";

const progress: Interpretation = { kind: "progress" };
const failedAttempt: Interpretation = { kind: "failed_attempt" };
const outForDelivery: Interpretation = { kind: "milestone", milestone: "out_for_delivery" };
const delivered: Interpretation = { kind: "milestone", milestone: "delivered" };
const returnStarted: Interpretation = { kind: "milestone", milestone: "return_started" };
const returned: Interpretation = { kind: "milestone", milestone: "returned" };
const cancelled: Interpretation = { kind: "milestone", milestone: "cancelled" };
const collection: Interpretation = { kind: "collection" };
const exception: Interpretation = { kind: "exception" };

/** The vocabulary E-com's history steps are reported in. */
export const ECOM_VOCABULARY = "situation";

/** Every documented label and what it means. */
export const ECOM_STATUSES: Readonly<Record<string, Interpretation>> = {
  "EnCours": progress,
  "Ne Réponde pas #1": failedAttempt,
  "Ne Réponde pas #2": failedAttempt,
  "Ne Réponde pas #3": failedAttempt,
  "Annuler": returnStarted,
  "Annuler x3": returnStarted,
  "Livrée": delivered,
  "En attente du client": progress,
  "Reporté": progress,
  "Reporté Commune Erronée": exception,
  "Reporté Wilaya Erronée": exception,
  "BIZ": progress,
  "Appel Tel": progress,
  "Encaisser": collection,
  "Recouvert": collection,
  "SMS Envoyé": progress,
  "Attend Confirmation": progress,
  "Commande Annuler": cancelled,
  "Commande Confirmée": progress,
  "Commande Reporté": progress,
  "Commande a Relancé": progress,
  "WhatsApp OK": progress,
  "Retour de Dispatche": returnStarted,
  "Retour Navette": returnStarted,
  "Au Bureau": progress,
  "Sortir en livraison": outForDelivery,
  "Dispatcher": progress,
  "Suivi par E-com": progress,
  "En Préparation": progress,
  "En Traitement": progress,
  "En livraison": outForDelivery,
  "Retour Fournisseur": returned,
  "Récupérer": progress,
  "Supprimée": cancelled,
  "Retour Stock": returned,
  "Information": progress,
  "Perdu": exception,
  "Poids": progress,
  "Type de Colis": progress,
  "Type de Livraison": progress,
};

const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
const BY_LABEL = new Map(Object.entries(ECOM_STATUSES).map(([label, meaning]) => [fold(label), meaning]));

export function interpretEcom(status: CarrierStatus): Interpretation {
  if (status.vocabulary !== ECOM_VOCABULARY) return { kind: "unknown" };
  return BY_LABEL.get(fold(status.value)) ?? { kind: "unknown" };
}
