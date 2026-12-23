/** Who paid an order online, as they told the provider. It may be someone else than the customer: a relative's card. */
import { isEmail } from "../checkout-form/apply";
import { samePhone, toLocalAlgerianMobile } from "../lib/phone";

/** Each is null when the provider does not know it. */
export interface Payer {
  name: string | null;
  email: string | null;
  phone: string | null;
}

/** A provider that knows nothing of who paid: read, with nothing to show. */
export const UNKNOWN_PAYER: Payer = { name: null, email: null, phone: null };

const words = (value: unknown, longest: number): string | null => (typeof value === "string" && value.replace(/[\p{Cc}\p{Cf}\s]+/gu, " ").trim().slice(0, longest)) || null;

/** A payer from what a provider answers, which nobody checked: what does not read as one is left out. */
export function payerFrom(said: { name?: unknown; email?: unknown; phone?: unknown }): Payer {
  const email = words(said.email, 300)?.toLowerCase() ?? null;
  const phone = words(said.phone, 32);
  return {
    name: words(said.name, 100),
    email: email && isEmail(email) ? email : null,
    phone: phone && (toLocalAlgerianMobile(phone) ?? (/^\+?[\d ().-]{6,}$/.test(phone) ? phone : null)),
  };
}

/** The payer a payment was stored with; null when there is nothing to show. */
export function storedPayer(json: string | null): Payer | null {
  if (json === null) return null;
  const { name, email, phone } = JSON.parse(json) as Payer;
  return name || email || phone ? { name, email, phone } : null;
}

/** The payer's email is the customer's own only when they gave the customer's phone. */
export const customerEmailFrom = (payer: Payer | null, phone: string): string | null => (payer?.email && payer.phone && samePhone(payer.phone, phone) ? payer.email : null);
