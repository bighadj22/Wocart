import { ApiError } from "@/lib/api";
import type { Translate } from "@/i18n/core";

const KNOWN = ["PAYMENT_KEY_REFUSED", "PAYMENTS_WAITING", "NO_WAY_TO_PAY", "EXTERNAL_API_FAILURE"];

/** Why a payment App cannot be turned off or removed right now. */
export const keepsPaymentApp = (error: unknown): boolean => error instanceof ApiError && (error.code === "PAYMENTS_WAITING" || error.code === "NO_WAY_TO_PAY");

/** A payment App's refusal, said in the member's language. */
export function paymentAppError(error: unknown, t: Translate): Error {
  if (error instanceof ApiError && error.code && KNOWN.includes(error.code)) return new Error(t(`chargily.errors.${error.code}`));
  return error instanceof Error ? error : new Error(String(error));
}
