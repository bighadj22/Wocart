import type { Translate } from "@/i18n/core";
import { OFFER_KINDS, tiersProblem, type PriceTier } from "../../../../cod-shared/offers/model";
import { fromLocalInput } from "@/lib/datetime-local";
import { formatMoney } from "@/features/orders/model";
import type { CreateOfferData, Offer, OfferDiscountType, OfferFormValues, OfferState } from "./types";

export type OfferSortKey = "name" | "state" | "createdAt" | "triggerQuantity";

export type OfferRoute =
  | { kind: "list" }
  | { kind: "new" }
  | { kind: "edit"; id: string }
  | { kind: "unknown" };

export interface OfferFilters {
  query: string;
  state: OfferState | "all";
  type: OfferDiscountType | "all";
}

export const OFFER_STATES: readonly OfferState[] = ["live", "scheduled", "expired", "inactive"];
export const OFFER_TYPES: readonly OfferDiscountType[] = OFFER_KINDS;

export const OFFER_STATE_TONE: Record<OfferState, "success" | "neutral" | "info"> = {
  live: "success",
  scheduled: "info",
  expired: "neutral",
  inactive: "neutral",
};

export function filterOffers(offers: Offer[], filters: OfferFilters) {
  const q = filters.query.trim().toLocaleLowerCase();
  return offers.filter((offer) => {
    if (filters.state !== "all" && offer.state !== filters.state) return false;
    if (filters.type !== "all" && offer.discountType !== filters.type) return false;
    if (q && `${offer.name} ${offer.triggerProduct?.name ?? ""} ${offer.rewardProduct?.name ?? ""}`.toLocaleLowerCase().indexOf(q) === -1) return false;
    return true;
  });
}

export function sortOffers(offers: Offer[], key: OfferSortKey, direction: "asc" | "desc") {
  return [...offers].sort((left, right) => {
    const leftValue = left[key] ?? "";
    const rightValue = right[key] ?? "";
    const comparison = String(leftValue).localeCompare(String(rightValue), undefined, { numeric: true, sensitivity: "base" });
    return direction === "asc" ? comparison : -comparison;
  });
}

export function paginateOffers(offers: Offer[], page: number, pageSize: number) {
  const safePage = Math.max(1, page);
  const safePageSize = Math.max(1, pageSize);
  return offers.slice((safePage - 1) * safePageSize, safePage * safePageSize);
}

export function offerRuleLabel(offer: Pick<Offer, "discountType" | "triggerQuantity" | "rewardQuantity" | "tiers">, t: Translate, locale: "ar" | "en" | "fr") {
  if (offer.discountType === "quantity_price") {
    return offer.tiers.map((tier) => t("tier_rule", { quantity: tier.quantity, price: formatMoney(tier.price, locale) })).join(" · ");
  }
  if (offer.discountType === "free_shipping") {
    return t("buy_x_free_shipping", { x: offer.triggerQuantity });
  }
  return t("buy_x_get_y", { x: offer.triggerQuantity, y: offer.rewardQuantity });
}

export function offerScheduleLabel(offer: Pick<Offer, "startsAt" | "endsAt">, locale: "ar" | "en" | "fr", t: Translate): string | null {
  const fmt = (value: string) => new Intl.DateTimeFormat(locale === "ar" ? "ar-DZ" : `${locale}-DZ`, { day: "numeric", month: "short", year: "numeric" }).format(new Date(value));
  if (offer.startsAt && offer.endsAt) return t("schedule_range", { from: fmt(offer.startsAt), to: fmt(offer.endsAt) });
  if (offer.startsAt) return t("schedule_from", { date: fmt(offer.startsAt) });
  if (offer.endsAt) return t("schedule_until", { date: fmt(offer.endsAt) });
  return null;
}

export function parseOfferRoute(pathname: string): OfferRoute {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (path === "/offers") return { kind: "list" };
  if (path === "/offers/new") return { kind: "new" };
  const match = path.match(/^\/offers\/([^/]+)$/);
  if (!match) return { kind: "unknown" };
  try {
    const id = decodeURIComponent(match[1]);
    if (!id || id === "new") return { kind: "unknown" };
    return { kind: "edit", id };
  } catch {
    return { kind: "unknown" };
  }
}

export function offerErrorMessage(cause: unknown, t: Translate) {
  const code = cause && typeof cause === "object" && "code" in cause ? String(cause.code) : "";
  if (code === "OFFER_CONFLICT") return t("error_conflict", { name: String((cause as { context?: { offerName?: unknown } }).context?.offerName ?? "") });
  if (code === "INVALID_OFFER") {
    const reason = (cause as { context?: { reason?: unknown } }).context?.reason;
    return typeof reason === "string" ? t(`error_invalid.${reason}`) : t("error_generic");
  }
  if (code === "OFFER_NOT_FOUND") return t("error_not_found");
  if (code === "OFFER_EXPIRED") return t("error_expired");
  if (code === "OFFER_NOT_ACTIVE") return t("error_not_active");
  if (code === "OFFER_VARIANT_REMOVED") return t("error_variant_removed");
  return t("error_generic");
}

/** The tiers the form holds, as numbers; null when one is not a whole number. */
export function formTiers(form: Pick<OfferFormValues, "tiers">): PriceTier[] | null {
  const tiers = form.tiers.map((tier) => ({ quantity: Number(tier.quantity), price: Number(tier.price), freeShipping: tier.freeShipping }));
  return tiers.every((tier) => Number.isInteger(tier.quantity) && Number.isInteger(tier.price)) ? tiers : null;
}

/** What is wrong with the tiers the form holds, or null — the platform's own rule. */
export function formTiersProblem(form: Pick<OfferFormValues, "tiers">): string | null {
  const tiers = formTiers(form);
  return tiers ? tiersProblem(tiers) : "invalid_tier";
}

/** What one unit costs within a tier, and what the shopper saves against buying them one by one. */
export function tierSaving(tier: PriceTier, unitPrice: number): { perUnit: number; saved: number } {
  return { perUnit: Math.round(tier.price / tier.quantity), saved: Math.max(0, unitPrice * tier.quantity - tier.price) };
}

/**
 * The body the offer form sends. An update only changes what it carries, and
 * `null` clears a stored value while a missing key keeps it — so when editing,
 * an emptied end date, variant or reward must travel as `null`, and a type with
 * no reward product (free shipping) must clear the reward it used to have.
 * A create has nothing stored, so empty fields are left out. Without
 * `variantsChosen` the variants stay as stored: an offer switched off because
 * its variant was removed keeps that reason until its variants are chosen.
 */
export function offerBody(form: OfferFormValues, editing: boolean, variantsChosen = true): CreateOfferData {
  const empty = editing ? null : undefined;
  const isFree = form.discountType === "free";
  const pricing = form.discountType === "quantity_price";
  const variants = variantsChosen
    ? { triggerVariantId: form.triggerVariantId || empty, rewardVariantId: isFree ? form.rewardVariantId || empty : empty }
    : {};
  return {
    name: form.name.trim(),
    discountType: form.discountType,
    triggerProductId: form.triggerProductId,
    ...(pricing ? { tiers: formTiers(form) ?? [] } : { triggerQuantity: parseInt(form.triggerQuantity, 10) }),
    rewardProductId: isFree ? form.rewardProductId : empty,
    ...variants,
    rewardQuantity: isFree ? parseInt(form.rewardQuantity, 10) : 0,
    startsAt: fromLocalInput(form.startsAt) ?? empty,
    endsAt: fromLocalInput(form.endsAt) ?? empty,
    status: form.status,
  };
}
