/**
 * The one seam between the platform and a payment provider. Nothing outside
 * a provider's own adapter knows its name: the platform reads what it can do
 * from `capabilities`, and what became of a payment from `read`.
 *
 * Only `read` proves a payment. A webhook, and the shopper coming back, only
 * say that it is time to read.
 */
import type { StoreLocale } from "../i18n/locales";
import type { FeePayer, PaymentProviderKey } from "./model";
import type { Payer } from "./payer";

export interface PaymentCapabilities {
  currencies: readonly string[];
  /** The cards its page takes, by the names shoppers know. */
  accepts: readonly string[];
  /** The least it takes, in the currency's smallest unit. */
  minimumMinor: number;
  /** The merchant chooses who pays its fee. */
  feeChoice: boolean;
  /** An open payment can be closed, so nobody can pay it later. */
  closes: boolean;
}

export interface PaymentRequest {
  /** Our payment's id: the provider hands it back on `read`. */
  paymentId: string;
  amountMinor: number;
  currency: string;
  locale: StoreLocale;
  /** What the shopper reads on the provider's page. */
  description: string;
  feePayer: FeePayer;
  /** The customer as the order names them, for a provider that would otherwise ask again. */
  customer: { name: string; phone: string; email: string | null };
  paidUrl: string;
  failedUrl: string;
  /** Where the provider says that something happened; null when the server has no public address. */
  webhookUrl: string | null;
}

export type ProviderPaymentState = "waiting" | "paid" | "failed" | "expired";

export interface ProviderPayment {
  reference: string;
  state: ProviderPaymentState;
  /** The `paymentId` it was created with; null when the provider did not hand it back. */
  paymentId: string | null;
  amountMinor: number;
  currency: string;
  live: boolean;
  /** The provider's fee as the store and the shopper pay it; null when it does not say. */
  storeFeeMinor: number | null;
  shopperFeeMinor: number | null;
  /** What `payer` reads who paid with; null when the provider does not know. */
  payerId: string | null;
}

export interface PaymentProvider {
  readonly key: PaymentProviderKey | "fake";
  /** False with a test key: nothing paid with it is money. */
  readonly live: boolean;
  readonly capabilities: PaymentCapabilities;
  create(request: PaymentRequest): Promise<{ reference: string; payUrl: string }>;
  read(reference: string): Promise<ProviderPayment>;
  /** Who paid, by the `payerId` of a payment read. Quick to give up: an order never waits long for it. */
  payer(payerId: string): Promise<Payer>;
  /** Closes an open payment. One already paid, failed or closed is left as it is: `read` says which. */
  close(reference: string): Promise<void>;
  /** The payment a webhook is about, or null when the provider did not send it. */
  readWebhook(rawBody: string, headers: Headers): Promise<{ reference: string } | null>;
  /** Refuses with `credentials` when the key does not work. */
  test(): Promise<void>;
}

/**
 * - `credentials`: the provider refuses the key;
 * - `refused`: it answered and will not do it;
 * - `not_found`: it knows no such payment;
 * - `unavailable`: it did not answer, or not in a way that can be read.
 */
export type PaymentProblem = "credentials" | "refused" | "not_found" | "unavailable";

export class PaymentProviderError extends Error {
  constructor(
    readonly provider: PaymentProvider["key"],
    readonly problem: PaymentProblem,
    message: string,
  ) {
    super(message);
    this.name = "PaymentProviderError";
  }
}
