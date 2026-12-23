import type { FeePayer } from "../../../../../cod-shared/payments/model";

export type { FeePayer };

/** The Chargily App's setup. Absent (null) until it is set up. */
export interface ChargilySetup {
  secretKeyMasked: string;
  /** False with a test key: shoppers can go through the payment, and no money moves. */
  live: boolean;
  feePayer: FeePayer;
  enabled: boolean;
  confirmPaidOrders: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ChargilySetupInput {
  /** Absent keeps the stored one. */
  secretKey?: string;
  feePayer: FeePayer;
  enabled: boolean;
  confirmPaidOrders: boolean;
}

export type ChargilyKeyCheck = { ok: true; live: boolean } | { ok: false; reason: "invalid_key" };
