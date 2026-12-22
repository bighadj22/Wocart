import { intlLocale } from "./store-time";

const SIGNS: Record<string, string> = { DZD: "DA", USD: "$", EUR: "€" };
/** A currency's sign as merchants write it: DA, $, €; any other by its code. */
export const signOf = (currency: string) => SIGNS[currency] ?? currency;

/** An amount then its sign, kept in one direction inside any sentence: money with two decimals when it has cents, a rate with up to `digits`. */
export function formatIn(amount: number, currency: string, locale: string, digits = 2): string {
  const cents = digits === 2 && !Number.isInteger(amount) ? 2 : 0;
  return `⁨${new Intl.NumberFormat(intlLocale(locale), { minimumFractionDigits: cents, maximumFractionDigits: digits }).format(amount)} ${signOf(currency)}⁩`;
}
