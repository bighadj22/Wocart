import { ApiError } from "@/lib/api";
import type { Translate } from "@/i18n/core";

const KNOWN = ["PAYMENT_KEY_REFUSED", "PAYMENTS_WAITING", "EXTERNAL_API_FAILURE"];

/** A payment App's refusal, said in the member's language. */
export function paymentAppError(error: unknown, t: Translate): Error {
  if (error instanceof ApiError && error.code && KNOWN.includes(error.code)) return new Error(t(`chargily.errors.${error.code}`));
  return error instanceof Error ? error : new Error(String(error));
}
