import type { OfferWriteProblem } from "../../../cod-shared/queries/offers";
import type { CouponWriteProblem } from "../../../cod-shared/queries/coupons";
import { MAX_PRICE_TIERS, MAX_TIER_QUANTITY } from "../../../cod-shared/offers/model";
import { COUPON_PICK_LIMITS } from "../../../cod-shared/coupons/model";

const OFFER_WORDS: Record<Exclude<OfferWriteProblem["reason"], "conflict">, string> = {
  reward_required: 'A "free" offer (buy X, get Y) needs rewardProductId (the gift, from listProducts) and rewardQuantity of at least 1. For free delivery use discountType "free_shipping"; for a lower price per quantity use "quantity_price" with tiers.',
  reward_not_allowed: 'Only a "free" offer has a gift: leave rewardProductId, rewardVariantId and rewardQuantity out of a "free_shipping" or "quantity_price" offer.',
  tiers_not_allowed: 'Only a "quantity_price" offer has tiers: leave tiers out of a "free" or "free_shipping" offer.',
  schedule_ends_before_start: "endsAt must come after startsAt.",
  trigger_quantity: "triggerQuantity is a whole number of at least 1.",
  empty: 'A "quantity_price" offer needs tiers: [{"quantity": 2, "price": 3500}, …], each the whole price in DZD for that many units.',
  too_many_tiers: `A "quantity_price" offer has at most ${MAX_PRICE_TIERS} tiers.`,
  duplicate_quantity: "Each tier has a different quantity.",
  invalid_tier: `Each tier is {quantity: a whole number from 1 to ${MAX_TIER_QUANTITY}, price: a whole number of DZD of at least 0}.`,
  unknown_product: "triggerProductId or rewardProductId names no product: listProducts gives their ids.",
  variant_not_of_product: "triggerVariantId or rewardVariantId is not a variant of its product: listProductVariants gives them.",
  variant_removed: 'A variant this offer was locked to was removed, so it was switched off (pausedReason "variant_removed"). To switch it on, send triggerVariantId, and rewardVariantId for a "free" offer, with status "active": a variant id from listProductVariants, or null for any variant. Ask the merchant which they want.',
};

/** Why an offer was refused, in words an agent acts on. */
export function offerProblemWords(problem: OfferWriteProblem): string {
  if (problem.reason === "conflict") {
    const later = problem.endsAt
      ? `set this one's startsAt after ${problem.endsAt}, when that offer ends`
      : "give that offer an endsAt with updateOffer (it has no end date) and start this one after it";
    return `The offer "${problem.offerName}" (${problem.offerId}) already applies to this product at that time, and a quantity-price offer is never live beside another offer for the same product. Change that offer or set its status "inactive" with updateOffer, ${later}, or create this one with status "inactive".`;
  }
  return OFFER_WORDS[problem.reason];
}

const COUPON_WORDS: Record<Exclude<CouponWriteProblem["reason"], "code_taken">, string> = {
  invalid_code: "code is 3 to 32 Latin letters, digits, _ or - (spaces are dropped and letters upper-cased: \"ramadan 10\" is saved as RAMADAN10).",
  invalid_value: 'value is 1 to 100 for "percentage", at least 1 DZD for "fixed_amount", and 0 for "free_shipping".',
  max_discount_not_allowed: 'Only a "percentage" coupon has a maxDiscount: leave it out.',
  invalid_amount: "maxDiscount, minSubtotal and minQuantity are whole numbers of at least 1, or left out.",
  minimum_conflict: "A coupon has minSubtotal or minQuantity, not both.",
  scope_empty: 'A scope of "products" needs productIds, of "collections" collectionIds.',
  scope_mismatch: 'Send productIds only with scope "products", collectionIds only with scope "collections".',
  audience_empty: 'An audience of "selected" needs customerIds or groupIds.',
  audience_mismatch: 'Send customerIds or groupIds only with audience "selected".',
  too_many_picks: `A coupon picks at most ${COUPON_PICK_LIMITS.productIds} products, ${COUPON_PICK_LIMITS.collectionIds} collections, ${COUPON_PICK_LIMITS.customerIds} customers and ${COUPON_PICK_LIMITS.groupIds} groups.`,
  invalid_usage_limit: "usageLimit is a whole number of at least 1, or left out for no limit.",
  schedule_ends_before_start: "endsAt must come after startsAt.",
  unknown_product: "productIds names a product that does not exist: listProducts gives their ids.",
  unknown_collection: "collectionIds names a collection that does not exist: listCollections gives their ids.",
  unknown_customer: "customerIds names a customer that does not exist.",
  unknown_group: "groupIds names a customer group that does not exist: listCustomerGroups gives their ids.",
};

/** Why a coupon was refused, in words an agent acts on. */
export function couponProblemWords(problem: CouponWriteProblem): string {
  if (problem.reason === "code_taken") return `The code "${problem.code}" is already coupon ${problem.couponId}'s: pick another code, or change that coupon with updateCoupon.`;
  return COUPON_WORDS[problem.reason];
}
