/**
 * How deliveries went for a set of orders — a customer's, or a commune's
 * recent ones — counted from their stages (stage.ts). The one rule every
 * screen reads: a parcel on its way back or back counts as returned, a
 * delivered one as delivered, and an order still on its way counts as
 * neither.
 */

import type { OrderStage } from "./stage";

export interface DeliveryRecord {
  /** Every order counted, cancelled ones too. */
  orders: number;
  /** Delivered to the customer. */
  delivered: number;
  /** Refused or not collected: coming back, or back. */
  returned: number;
}

/** The stages that count as a returned parcel. */
export const RETURNED_STAGES: readonly OrderStage[] = ["returning", "returned"];

/** How far back a commune's deliveries are counted. */
export const COMMUNE_RECORD_DAYS = 180;

/** Below this many finished parcels a rate says nothing yet: of a commune, a carrier or a wilaya. */
export const COMPARED_FROM_PARCELS = 5;

/** How far back carriers and wilayas can be compared, in days: long enough for most of the parcels to have ended. */
export const RESULT_WINDOWS = [30, 90, 180] as const;
export type ResultWindow = (typeof RESULT_WINDOWS)[number];

/** The record, from the number of orders at each stage. */
export function deliveryRecordOf(counts: Iterable<{ stage: OrderStage; count: number }>): DeliveryRecord {
  const record: DeliveryRecord = { orders: 0, delivered: 0, returned: 0 };
  for (const { stage, count } of counts) {
    const n = Number(count);
    record.orders += n;
    if (stage === "delivered") record.delivered += n;
    else if (RETURNED_STAGES.includes(stage)) record.returned += n;
  }
  return record;
}

/** The share of finished parcels that were delivered, in whole percent; null when fewer than `minParcels` finished. */
export function deliveredRateOf(record: Pick<DeliveryRecord, "delivered" | "returned">, minParcels = 1): number | null {
  const finished = record.delivered + record.returned;
  return finished === 0 || finished < minParcels ? null : Math.round((record.delivered / finished) * 100);
}

/** The share of finished parcels that came back, in whole percent; null when none finished. */
export function returnedRateOf(record: Pick<DeliveryRecord, "delivered" | "returned">): number | null {
  const delivered = deliveredRateOf(record);
  return delivered === null ? null : 100 - delivered;
}

/** A customer is risky from this many returned parcels: one can happen to anybody. */
export const RISKY_RETURNED_PARCELS = 2;

/** And when at least this share of their finished parcels came back, in percent. */
export const RISKY_RETURNED_RATE = 50;

/** Whether a customer sends back so many parcels that the merchant should think before shipping another. `riskyCustomers` (queries/delivery-records.ts) says the same in SQL. */
export function isRiskyRecord({ delivered, returned }: Pick<DeliveryRecord, "delivered" | "returned">): boolean {
  return returned >= RISKY_RETURNED_PARCELS && returned * 100 >= RISKY_RETURNED_RATE * (delivered + returned);
}
