/** The words of online payment, shared by the schema, the server and the dashboard. */

/** Cash on delivery: the one Payment Method that is no provider. */
export const CASH_ON_DELIVERY = "cod";

/** The providers an order can be paid with online. */
export const PAYMENT_PROVIDERS = ["chargily"] as const;
export type PaymentProviderKey = (typeof PAYMENT_PROVIDERS)[number];
export type PaymentMethod = typeof CASH_ON_DELIVERY | PaymentProviderKey;

export const isPaymentProvider = (value: unknown): value is PaymentProviderKey => (PAYMENT_PROVIDERS as readonly unknown[]).includes(value);

/** Who pays the provider's fee, as the merchant chose. */
export const FEE_PAYERS = ["store", "shopper", "shared"] as const;
export type FeePayer = (typeof FEE_PAYERS)[number];

/**
 * - `creating`: written before the provider is called;
 * - `waiting`: the shopper has a pay link;
 * - `paid`: read as paid from the provider;
 * - `failed`: refused by the bank or the provider;
 * - `expired`: nobody paid in time.
 */
export const PAYMENT_STATES = ["creating", "waiting", "paid", "failed", "expired"] as const;
export type PaymentState = (typeof PAYMENT_STATES)[number];

export const PENDING_ORDER_STATES = ["waiting", "placed", "ended"] as const;
export type PendingOrderState = (typeof PENDING_ORDER_STATES)[number];

/** How long a shopper has to pay, and the longest an order waits when they try again. */
export const PAYMENT_WAIT_MS = 30 * 60_000;
export const PAYMENT_WAIT_MAX_MS = 60 * 60_000;
