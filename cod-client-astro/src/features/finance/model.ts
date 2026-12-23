/**
 * The store's costs as the dashboard shows them: the costs an Algerian store
 * usually has, ready to pick; amounts typed the way merchants type them; how
 * a cost reads in a list; and the errors in plain words.
 */
import type { Locale } from "@/i18n/config";
import { formatMoney } from "@/features/orders/model";
import { everyDay } from "@/lib/graphs";
import { latinDigits } from "@/lib/digits";
import { intlLocale, monthDays, shiftDay, shiftMonth } from "@/lib/store-time";
import { isPerOrder, MAX_COST_AMOUNT, type RepeatingCharge } from "../../../../cod-shared/finance/model";
import type { Cost, CostCategory, CostCharge, CostDay, CostParts, CostProduct, CostsSummary, Currency, ExchangeRate, ForeignCurrency } from "./types";

/** The three ways a cost is charged, as the form asks it. */
export type ChargeKind = "once" | "repeats" | "per_order";

export function chargeKind(charge: CostCharge): ChargeKind {
  if (charge === "once") return "once";
  return isPerOrder(charge) ? "per_order" : "repeats";
}

export interface CostPreset {
  key: string;
  category: CostCategory;
  charge: CostCharge;
  currency: Currency;
}

/** What an Algerian store usually pays for: picking one fills the form, and everything stays editable. */
export const PRESETS: readonly CostPreset[] = [
  { key: "tiktok_ads", category: "ads", charge: "daily", currency: "USD" },
  { key: "packaging", category: "packaging", charge: "per_shipped", currency: "DZD" },
  { key: "call_center", category: "calls", charge: "per_delivered", currency: "DZD" },
  { key: "phone_credit", category: "calls", charge: "monthly", currency: "DZD" },
  { key: "rent", category: "rent", charge: "monthly", currency: "DZD" },
  { key: "salary", category: "salaries", charge: "monthly", currency: "DZD" },
  { key: "subscription", category: "software", charge: "monthly", currency: "DZD" },
  { key: "shoot", category: "content", charge: "once", currency: "DZD" },
  { key: "influencer", category: "content", charge: "once", currency: "DZD" },
];

/**
 * An amount as a merchant types it — "30000", "30 000", "12,5", "٣٠٠٠" — as a
 * number with at most two decimals, above zero and at most `max`; null for
 * anything else ("30,000" is refused: a thousands mark or a decimal comma).
 */
export function parseAmount(text: string, max = MAX_COST_AMOUNT): number | null {
  const plain = latinDigits(text)
    .trim()
    .replace(/[\s  ٬]/g, "")
    .replace(/[,٫]/g, ".");
  if (!/^\d+(\.\d{1,2})?$/.test(plain)) return null;
  const value = Number(plain);
  return value > 0 && value <= max ? value : null;
}

const SYMBOLS = { USD: "$", EUR: "€" } as const;

/** An amount in its currency, as the merchant reads it: 30,000 DA, $20, 12,50 € — in Arabic, the number then its sign, like dinars. */
export function formatAmount(amount: number, currency: Currency, locale: Locale): string {
  if (currency === "DZD") return formatMoney(amount, locale);
  const digits = { minimumFractionDigits: Number.isInteger(amount) ? 0 : 2, maximumFractionDigits: 2 };
  if (locale === "ar") return `${new Intl.NumberFormat(intlLocale(locale), digits).format(amount)} ${SYMBOLS[currency]}`;
  return new Intl.NumberFormat(intlLocale(locale), { style: "currency", currency, currencyDisplay: "narrowSymbol", ...digits }).format(amount);
}

/** Dinars a summary counted, to the dinar; an amount under one dinar keeps its exact cents, never shown as 0. */
export function formatDinars(amount: number, locale: Locale): string {
  const whole = Math.round(amount);
  if (whole !== 0 || amount === 0) return formatMoney(whole === 0 ? 0 : whole, locale);
  const fraction = Math.min(6, Math.max(2, 1 - Math.floor(Math.log10(Math.abs(amount)))));
  return formatMoney(amount, locale, "DA", { minimumFractionDigits: 2, maximumFractionDigits: fraction });
}

/** Where a cost stands on a day. */
export type CostStatus = "running" | "scheduled" | "stopped" | "paid";

export function costStatus(cost: Pick<Cost, "charge" | "startsOn" | "stopsOn">, today: string): CostStatus {
  if (cost.startsOn > today) return "scheduled";
  if (cost.charge === "once") return "paid";
  return cost.stopsOn !== null && cost.stopsOn < today ? "stopped" : "running";
}

/** One version of a cost: what it cost and what it was for, from a day to a day (null: on). */
export interface CostVersionView {
  charge: CostCharge;
  amount: number;
  currency: Currency;
  product: CostProduct;
  validFrom: string;
  validTo: string | null;
}

/** A cost's versions, oldest first: its history, then its terms in force. */
export function versionsOf(cost: Cost): CostVersionView[] {
  return [
    ...[...cost.history].reverse(),
    { charge: cost.charge, amount: cost.amount, currency: cost.currency, product: cost.product, validFrom: cost.since, validTo: cost.stopsOn },
  ];
}

/** The version in force on `day`: before the cost starts its first, after it stops its last. */
export function versionOn(cost: Cost, day: string): CostVersionView {
  const versions = versionsOf(cost);
  return versions.find((version) => version.validFrom <= day && (version.validTo === null || day <= version.validTo)) ?? (day < cost.startsOn ? versions[0]! : versions[versions.length - 1]!);
}

/** What a cost is for, as one key: the whole store, a product, or a deleted one. */
export const targetKey = (product: CostProduct) => (product === null ? "store" : (product.id ?? `deleted:${product.name}`));

/** Whether a cost counts on any day from `from` to `to`. */
export function touches(cost: Pick<Cost, "charge" | "startsOn" | "stopsOn">, from: string, to: string): boolean {
  if (cost.charge === "once") return cost.startsOn >= from && cost.startsOn <= to;
  return cost.startsOn <= to && (cost.stopsOn === null || cost.stopsOn >= from);
}

/** About what a repeating cost comes to in a month, in its own currency: what the form says while typing. */
export function perMonth(amount: number, charge: RepeatingCharge): number {
  if (charge === "daily") return amount * 30;
  if (charge === "weekly") return (amount * 30) / 7;
  if (charge === "yearly") return amount / 12;
  return amount;
}

/** The rate in force for a currency on a day: the latest set on or before it. */
export function rateOn(rates: readonly ExchangeRate[], currency: ForeignCurrency, day: string): ExchangeRate | null {
  return rates.filter((rate) => rate.currency === currency && rate.validFrom <= day).sort((a, b) => b.validFrom.localeCompare(a.validFrom))[0] ?? null;
}

// ─── A month's figures ───────────────────────────────────────────────────────

/** The days of the month before that a month is compared with: all of it for a whole month, and as many days for one under way. */
export function daysToCompare(month: string, to: string): { from: string; to: string } {
  const before = monthDays(shiftMonth(month, -1));
  if (to === monthDays(month).to) return before;
  const same = shiftDay(before.from, Number(to.slice(8)) - 1);
  return { from: before.from, to: same < before.to ? same : before.to };
}

/** Whether two periods can be put side by side: something was spent in the first, and no cost is left out of either for want of a rate. */
export const comparable = (now: CostsSummary, before: CostsSummary | null): before is CostsSummary => before !== null && before.total > 0 && now.missing.length === 0 && before.missing.length === 0;

export const COST_MEASURES = ["total", "ads", "running", "perOrder"] as const;
export type CostMeasure = (typeof COST_MEASURES)[number];

export const measureOf = (parts: CostParts, measure: CostMeasure) => (measure === "total" ? parts.ads + parts.running + parts.perOrder : parts[measure]);

/** Every day of the period, a day that cost nothing too. */
export const everyCostDay = (summary: Pick<CostsSummary, "from" | "to" | "days">): CostDay[] => everyDay(summary, (date) => ({ date, ads: 0, running: 0, perOrder: 0 }));

export interface CategoryShare {
  category: CostCategory;
  amount: number;
  /** Of the total, a whole percent. */
  share: number;
}

/** What the money went to, the most first; a category that cost nothing is left out. */
export function byCategory({ costs, total }: Pick<CostsSummary, "costs" | "total">): CategoryShare[] {
  const amounts = new Map<CostCategory, number>();
  for (const { category, amount } of costs) amounts.set(category, (amounts.get(category) ?? 0) + amount);
  return [...amounts]
    .filter(([, amount]) => amount > 0)
    .map(([category, amount]) => ({ category, amount, share: Math.round((amount / total) * 100) }))
    .sort((a, b) => b.amount - a.amount);
}

const CODES: Record<string, string> = {
  COST_HAS_HISTORY: "errors.has_history",
  COST_DATES_INVALID: "errors.dates",
  COST_CHANGED: "errors.changed",
  PRODUCT_NOT_FOUND: "errors.product_gone",
  COST_NOT_FOUND: "errors.cost_gone",
  EXCHANGE_RATE_NOT_FOUND: "errors.rate_gone",
};

const codeOf = (cause: unknown) => (cause && typeof cause === "object" && "code" in cause ? String(cause.code) : "");

/** Why a change was refused, in the merchant's words. */
export function financeError(cause: unknown, t: (key: string) => string): string {
  return t(CODES[codeOf(cause)] ?? "errors.generic");
}

/** True when the change was refused because someone changed the cost meanwhile: what is on screen is out of date. */
export const changedMeanwhile = (cause: unknown) => codeOf(cause) === "COST_CHANGED";
