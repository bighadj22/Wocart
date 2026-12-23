/**
 * The ads report: each ad's spend beside the orders it brought and what
 * became of them, in dinars.
 *
 * **Two lenses, never added together.** "Meta says" is Meta's own count of
 * results (its default window, the number Ads Manager shows). "Wocart
 * measured" is the store's orders tied to the ad by its click
 * (`order_attribution.ad_id`), followed to their real outcome.
 *
 * **Which orders.** The orders placed in the period (Algeria store days),
 * whatever became of them since: a period's results keep improving as its
 * parcels arrive, and `maturity` says how far they have got. Spend is
 * counted on the ad account's own days in the same dates.
 *
 * **Which accounts.** Only the followed ones. An account no longer followed
 * keeps every day already read, but its spend, its regions and the orders
 * its ads brought leave the report until it is followed again
 * (`tracking.ordersFromUnfollowedAccounts` counts those orders).
 *
 * **Money, one source each** (docs: 05 "one picture"):
 * - spend: Meta's, in the account's currency, at what it really cost the
 *   merchant that day: the account's own Real Cost when one was entered (a
 *   top-up: what Meta charged, what the card statement says it cost), else
 *   the store's exchange rate for USD and EUR, else dinars at face value; a
 *   day without a rate is left out and named, never guessed;
 * - collected: the shipment's `cod_amount` on delivered parcels, and the
 *   online money kept for them, the provider's fee taken off;
 * - goods: `order_products.unit_cost` × units kept, on delivered parcels;
 *   a unit without a cost is counted, never priced at zero;
 * - delivery: the carrier's price frozen on the parcel (`shipping_cost` when
 *   delivered, `return_fee` when returned), a driver's fee for a driver
 *   parcel; without a carrier price, the shipping profile's price charged on
 *   the order, **labelled estimate**; free delivery has no estimate and is
 *   counted as unknown;
 * - contribution: collected − goods − delivery − spend, and only when the
 *   spend could be counted in dinars.
 */

import { and, eq, gte, inArray, isNotNull, lt, sql } from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import type { AppDb } from "../db/client";
import { exchangeRates, marketingAccountRates, marketingAccounts, marketingAssets, marketingDaily, marketingDailyAssets, marketingDailyPlacements, marketingDailyRegions, marketingObjects, orderAttribution, orders, shipments } from "../db/schema";
import { addMoney, derive, emptyMetrics, mergeMetrics, type Derived, type Money, type ReportMetrics } from "./metrics";
export { derive, emptyMetrics, mergeMetrics, type Derived, type Money, type ReportMetrics } from "./metrics";
import { onlineMoneySql } from "../payments/money";
import { nextStoreDay, storeDayStart } from "../time/store-day";
import { displayName } from "./meta/entities";
import { historicWilaya } from "./meta/regions";
import { earlierPurchaseSql } from "../orders/repeats";
import { metaPurchaseSentSql } from "./meta-sends";
import { placementOfBreakdown, placementOfClick, PLACEMENTS, type Placement } from "./placements";

export interface Period {
  /** First and last store day (and ad-account day), both included. */
  from: string;
  to: string;
}

/** One ad's numbers on one of its account's days, as kept. */
export interface SpendFact {
  adId: string;
  adsetId: string;
  campaignId: string;
  accountId: string;
  day: string;
  currency: string;
  spendMicros: number;
  impressions: number;
  linkClicks: number;
  landingPageViews: number;
  videoPlays: number;
  video3sViews: number;
  videoThruplays: number;
  purchases: number;
  purchaseValueMicros: number;
  leads: number;
  messagingStarted: number;
}

/** One order tied to an ad, with its parcel and what its kept units cost. */
export interface OrderFact {
  orderId: string;
  adId: string;
  status: string;
  confirmedAt: string | null;
  deliveryFee: number;
  shipmentKind: string | null;
  handoffState: string | null;
  deliveredAt: string | null;
  returnedAt: string | null;
  cancelledAt: string | null;
  codAmount: number | null;
  /** What it brings in online (payments/money.ts); absent for an order paid in cash. */
  online?: number;
  shippingCost: number | null;
  returnFee: number | null;
  driverFee: number | null;
  /** Σ unit_cost × units kept, over the lines whose cost is known. */
  goodsCost: number;
  /** Units kept whose cost is not known. */
  unknownCostUnits: number;
  /** The order's wilaya (69-wilaya map), null when it has none. */
  wilayaId: number | null;
  /** The earlier order of the same customer this one repeats (orders/repeats.ts); null or absent when it is none. */
  repeatOf?: string | null;
  /** Where Meta showed the ad clicked, as the link's `{{placement}}` said, and the app it was in. */
  placement?: string | null;
  siteSource?: string | null;
  /** Products net of coupons plus delivery, in dinars: what the order was placed for. */
  orderValue?: number;
  /** Whether Meta accepted a Purchase for it, at whichever stage the store reports purchases. */
  sentToMeta?: boolean;
}

/** An ad set's spend in one placement on one of its account's days, added over the account's ad sets. */
export interface PlacementFact {
  accountId: string;
  day: string;
  currency: string;
  publisherPlatform: string;
  platformPosition: string;
  spendMicros: number;
  impressions: number;
  linkClicks: number;
  purchases: number;
}

/** An ad's spend on one of its account's days, split by one video, image, headline or text. */
export interface AssetFact {
  adId: string;
  accountId: string;
  day: string;
  currency: string;
  assetKey: string;
  kind: "video" | "image" | "title" | "body";
  spendMicros: number;
  impressions: number;
  linkClicks: number;
  purchases: number;
  video3sViews: number;
}

export interface AssetInfo {
  kind: "video" | "image" | "title" | "body";
  name: string | null;
  text: string | null;
  thumbnailUrl: string | null;
}

/** A campaign's spend in one of Meta's regions on one day; `wilayaId` is the 1984 wilaya, null when Meta could not place it. */
export interface RegionFact {
  campaignId: string;
  accountId: string;
  day: string;
  currency: string;
  wilayaId: number | null;
  spendMicros: number;
  impressions: number;
  linkClicks: number;
}

/** What one dollar or euro cost the merchant, in dinar centimes, from a day on. */
export interface RateFact {
  currency: string;
  centimesPerUnit: number;
  validFrom: string;
}

/** An ad account's Real Cost from an account day on: Meta charged `chargedMicros` of the account's currency, and that cost `paidCentimes` dinar centimes. */
export interface AccountRateFact {
  accountId: string;
  validFrom: string;
  chargedMicros: number;
  paidCentimes: number;
}

export type Outcome = "cancelled" | "delivered" | "returned" | "delivery_cancelled" | "in_progress";

/** Where an order stands, in the words the report counts. */
export function outcomeOf(order: Pick<OrderFact, "status" | "handoffState" | "deliveredAt" | "returnedAt" | "cancelledAt">): Outcome {
  if (order.handoffState === "accepted") {
    if (order.returnedAt) return "returned";
    if (order.deliveredAt) return "delivered";
    if (order.cancelledAt) return "delivery_cancelled";
    return "in_progress";
  }
  return order.status === "cancelled" ? "cancelled" : "in_progress";
}

/** Whether the order was ever confirmed: its first confirmation is kept, and an order sent to a carrier or driver was. */
export function wasConfirmed(order: Pick<OrderFact, "status" | "confirmedAt" | "shipmentKind">): boolean {
  return order.confirmedAt !== null || order.status === "confirmed" || order.status === "preparing" || order.status === "ready" || order.shipmentKind !== null;
}

/** What a parcel's delivery cost the merchant, and how sure that is. */
export interface DeliveryCost {
  amount: number;
  source: "carrier" | "driver" | "estimate";
}

/** The facts a parcel's delivery cost is read from. */
export type DeliveryCostFacts = Pick<OrderFact, "shipmentKind" | "driverFee" | "shippingCost" | "returnFee" | "deliveryFee">;

/** What delivering the parcel, or bringing it back, costs; null when nothing says. */
export function deliveryCostFor(leg: "delivered" | "returned", order: DeliveryCostFacts): DeliveryCost | null {
  if (order.shipmentKind === "driver") return order.driverFee !== null ? { amount: order.driverFee, source: "driver" } : null;
  const carrier = leg === "delivered" ? order.shippingCost : order.returnFee;
  if (carrier !== null) return { amount: carrier, source: "carrier" };
  if (leg === "delivered" && order.deliveryFee > 0) return { amount: order.deliveryFee, source: "estimate" };
  return null;
}

/** What delivering (or bringing back) the parcel cost, once it was delivered or returned. */
export function deliveryCostOf(order: Parameters<typeof outcomeOf>[0] & DeliveryCostFacts): DeliveryCost | null {
  const outcome = outcomeOf(order);
  return outcome === "delivered" || outcome === "returned" ? deliveryCostFor(outcome, order) : null;
}

/** The rate in force for a currency on a day; 100 centimes for a dinar; null when none was set. */
export function centimesPerUnit(rates: readonly RateFact[], currency: string, day: string): number | null {
  if (currency === "DZD") return 100;
  let best: RateFact | null = null;
  for (const rate of rates) if (rate.currency === currency && rate.validFrom <= day && (!best || rate.validFrom > best.validFrom)) best = rate;
  return best?.centimesPerUnit ?? null;
}

/** The account's own Real Cost in force on one of its days; null before its first. */
export function accountRateOn(accountRates: readonly AccountRateFact[], accountId: string, day: string): AccountRateFact | null {
  let best: AccountRateFact | null = null;
  for (const rate of accountRates) if (rate.accountId === accountId && rate.validFrom <= day && (!best || rate.validFrom > best.validFrom)) best = rate;
  return best;
}

/** What a day's spend really cost, in dinars: at the account's own Real Cost, else the store's rate for its currency; null when neither says. */
export function spendInDinars(fact: Pick<SpendFact, "accountId" | "currency" | "day" | "spendMicros">, rates: readonly RateFact[], accountRates: readonly AccountRateFact[] = []): number | null {
  const own = accountRateOn(accountRates, fact.accountId, fact.day);
  if (own) return ((fact.spendMicros / own.chargedMicros) * own.paidCentimes) / 100;
  const rate = centimesPerUnit(rates, fact.currency, fact.day);
  return rate === null ? null : (fact.spendMicros * rate) / 100_000_000;
}

/** Adds one day of spend to the metrics, at what it really cost that day. */
export function addSpend(metrics: ReportMetrics, fact: SpendFact, rates: readonly RateFact[], accountRates: readonly AccountRateFact[] = []): void {
  const own = fact.spendMicros / 1_000_000;
  addMoney(metrics.spendOwn, fact.currency, own);
  const dinars = spendInDinars(fact, rates, accountRates);
  if (dinars === null) addMoney(metrics.unratedSpend, fact.currency, own);
  else metrics.spendDzd += dinars;
  metrics.impressions += fact.impressions;
  metrics.linkClicks += fact.linkClicks;
  metrics.landingPageViews += fact.landingPageViews;
  metrics.videoPlays += fact.videoPlays;
  metrics.video3sViews += fact.video3sViews;
  metrics.videoThruplays += fact.videoThruplays;
  metrics.metaPurchases += fact.purchases;
  addMoney(metrics.metaPurchaseValueOwn, fact.currency, fact.purchaseValueMicros / 1_000_000);
  metrics.metaLeads += fact.leads;
  metrics.metaMessaging += fact.messagingStarted;
}

/** An order that repeats the same customer's order of the same product placed within the 24 hours before, and is not cancelled. */
export const isRepeat = (order: Pick<OrderFact, "repeatOf" | "status">): boolean => Boolean(order.repeatOf) && order.status !== "cancelled";

/** Adds one order and what became of it. */
export function addOrder(metrics: ReportMetrics, order: OrderFact): void {
  metrics.orders += 1;
  metrics.orderValue += order.orderValue ?? 0;
  if (wasConfirmed(order)) metrics.confirmed += 1;
  const outcome = outcomeOf(order);
  if (order.handoffState === "accepted") metrics.shipped += 1;
  if (outcome === "cancelled") metrics.cancelled += 1;
  else if (outcome === "delivered") metrics.delivered += 1;
  else if (outcome === "returned") metrics.returned += 1;
  else if (outcome === "delivery_cancelled") metrics.deliveryCancelled += 1;
  else metrics.inProgress += 1;
  if (outcome === "in_progress" && order.handoffState !== "accepted" && !wasConfirmed(order)) metrics.toConfirm += 1;
  if (isRepeat(order)) metrics.repeats += 1;
  if (order.sentToMeta) metrics.sentToMeta += 1;
  if (outcome === "delivered") {
    metrics.collected += (order.codAmount ?? 0) + (order.online ?? 0);
    metrics.goodsCost += order.goodsCost;
    metrics.unknownCostUnits += order.unknownCostUnits;
  }
  if (outcome === "delivered" || outcome === "returned") {
    const cost = deliveryCostOf(order);
    if (cost === null) metrics.unknownDeliveryCost += 1;
    else {
      metrics.deliveryCost += cost.amount;
      if (cost.source === "estimate") metrics.estimatedDeliveryCost += cost.amount;
    }
  }
}

export interface AdInfo {
  name: string;
  adsetId: string | null;
  campaignId: string | null;
  accountId: string;
  effectiveStatus: string | null;
  thumbnailUrl: string | null;
  thumbnailExpiresAt: string | null;
  carriesAdId: boolean | null;
  link: string | null;
  videoId: string | null;
}

/** The result Meta optimises a row for, as Ads Manager's "Results" column counts it. */
export type ResultKind = "purchases" | "leads" | "messaging";

/** An ad set's result from the event it optimises for, else its campaign's objective; null when neither says. */
export function resultKindOf(adset: { promotedEvent?: string | null } | undefined, campaign: { objective?: string | null } | undefined): ResultKind | null {
  const event = adset?.promotedEvent?.toUpperCase();
  if (event === "PURCHASE") return "purchases";
  if (event === "LEAD") return "leads";
  const objective = campaign?.objective?.toUpperCase();
  if (objective === "OUTCOME_SALES" || objective === "CONVERSIONS" || objective === "PRODUCT_CATALOG_SALES") return "purchases";
  if (objective === "OUTCOME_LEADS" || objective === "LEAD_GENERATION") return "leads";
  if (objective === "MESSAGES" || objective === "OUTCOME_ENGAGEMENT") return "messaging";
  return null;
}

/** One kind when every row agrees, else null. */
const commonKind = (kinds: (ResultKind | null)[]): ResultKind | null => {
  const set = new Set(kinds);
  return set.size === 1 ? [...set][0]! : null;
};

export interface ReportRow {
  level: "campaign" | "adset" | "ad";
  /** What Meta counts as this row's result; null when its campaigns aim at different results or Wocart does not know. */
  resultKind?: ResultKind | null;
  id: string;
  name: string;
  accountId: string | null;
  campaignId: string | null;
  adsetId: string | null;
  effectiveStatus: string | null;
  thumbnailUrl: string | null;
  carriesAdId: boolean | null;
  /** The page an ad sends people to, when Meta gives it. */
  link?: string | null;
  metrics: ReportMetrics;
  derived: Derived;
}

export interface AdsReport {
  period: Period;
  /** What Meta counts as the result of every campaign shown, when they agree; null when they aim at different results. */
  resultKind: ResultKind | null;
  totals: { metrics: ReportMetrics; derived: Derived };
  campaigns: ReportRow[];
  adsets: ReportRow[];
  ads: ReportRow[];
  /** Orders tied to an ad id no ad account Wocart has read knows (an account not connected, or not synced yet). */
  ordersFromUnknownAds: { metrics: ReportMetrics; derived: Derived };
  /** Spend on ads that brought no order Wocart could tie to them in the period. */
  spendWithoutOrders: { metrics: ReportMetrics; derived: Derived; ads: number; adsWithoutTemplate: number };
  accounts: { accountId: string; name: string; currency: string; timezoneName: string; followed: boolean; errorKind?: string | null; recentSyncedAt?: string | null }[];
  /** Each followed ad account with spend or orders in the period: what Meta charged in its own currency, what that cost in dinars, and its ads' orders. */
  byAccount: AccountRow[];
  /** By product, with its break-even cost per order (products.ts); null when the period has too many lines to read whole. */
  products?: import("./products").ProductRow[] | null;
  /** What keeps the numbers from being whole, each with its size. */
  tracking: {
    /** Active ads of followed accounts whose URL parameters do not name the ad: their orders can never be tied. */
    activeAdsWithoutTemplate: { count: number; names: string[] };
    /** Orders in the period from a Meta ad click that carried no ad id (ads without the URL parameters). */
    adOrdersWithoutAdId: number;
    /** Followed accounts whose last sync stopped on a refusal. */
    accountsWithErrors: number;
    /** Orders in the period from ads of accounts no longer followed: left out of every number. */
    ordersFromUnfollowedAccounts: number;
    /** Followed dinar accounts whose spend in the period is counted at face value: no Real Cost was entered for those days. */
    accountsAtMetaPrice: string[];
    /** Open orders from ads that repeat the same customer's order of the same product within the 24 hours before: a duplicate, or a second real order, until the team calls. */
    repeatOrders: number;
    /** Of the repeat orders, those still reported to Meta as a purchase (placed before repeats were held back). */
    repeatOrdersSent: number;
  };
  /**
   * By wilaya, as Meta draws Algeria (the 48 of 1984): Meta's spend in the
   * region beside the orders from it that an ad brought. A wilaya created
   * since counts in the one it was cut from; `wilayaId` null is spend Meta
   * could not place, or orders without a wilaya.
   */
  wilayas: { wilayaId: number | null; metrics: ReportMetrics; derived: Derived }[];
  /**
   * By placement: Meta's spend where it showed the ads beside the orders
   * whose click came from there (the link's `{{placement}}`). `placement`
   * null is the orders whose click did not say.
   */
  placements: { placement: Placement | null; metrics: ReportMetrics; derived: Derived }[];
  /**
   * Meta's split of the spend by the video or image, headline and primary
   * text it showed. Meta's count only: an order cannot be tied to one video
   * of an ad that shows several. One video in several ads is one row.
   */
  creatives: Record<CreativeKind, CreativesPart>;
}

export interface AccountRow {
  accountId: string;
  name: string;
  currency: string;
  metrics: ReportMetrics;
  derived: Derived;
}

export type CreativeKind = "media" | "titles" | "bodies";

export interface CreativeRow {
  /** One video or image (`video:<id>`, `image:<hash>`), or one headline or text by its words. */
  key: string;
  kind: AssetInfo["kind"];
  name: string | null;
  text: string | null;
  thumbnailUrl: string | null;
  /** The ads that showed it in the period. */
  ads: number;
  /** Each of those ads, with Meta's split of its numbers for this video, image or text in it; the most spent first. */
  inAds: CreativeInAd[];
  /**
   * The ad's own numbers, for an ad that shows one video Meta does not split:
   * the whole ad is this video, so its orders are this video's too.
   */
  wholeAd?: boolean;
  metrics: ReportMetrics;
  derived: Derived;
}

export interface CreativeInAd {
  id: string;
  name: string;
  metrics: ReportMetrics;
  derived: Derived;
}

export interface CreativesPart {
  rows: CreativeRow[];
  /** The spend Meta split this way, against all the spend: Meta does not split every ad. */
  splitDzd: number;
  totalDzd: number;
}

export interface ReportFacts {
  /** Orders in the period from a Meta ad click without an ad id. */
  adOrdersWithoutAdId?: number;
  spend: SpendFact[];
  /** Spend by Meta's region; absent before the report read regions. */
  regions?: RegionFact[];
  /** Spend by placement; absent before the report read placements. */
  placements?: PlacementFact[];
  /** Spend by video, image, headline and text, and what each one is; absent before the report read them. */
  assets?: AssetFact[];
  assetInfo?: Map<string, AssetInfo>;
  orders: OrderFact[];
  rates: RateFact[];
  /** Each ad account's Real Cost; absent before the report read them. */
  accountRates?: AccountRateFact[];
  objects: Map<string, { level: string; name: string; campaignId: string | null; adsetId: string | null; accountId: string; effectiveStatus: string | null; thumbnailUrl: string | null; thumbnailExpiresAt: string | null; carriesAdId: boolean | null; link?: string | null; videoId?: string | null; objective?: string | null; promotedEvent?: string | null }>;
  accounts: AdsReport["accounts"];
}

/** The ads known to belong to an ad account that is not followed: their orders stay out of the report. */
export function adsOfUnfollowedAccounts(facts: Pick<ReportFacts, "spend" | "objects" | "accounts">): Set<string> {
  const followed = new Set(facts.accounts.filter((a) => a.followed).map((a) => a.accountId));
  const ads = new Set<string>();
  for (const fact of facts.spend) if (!followed.has(fact.accountId)) ads.add(fact.adId);
  for (const [id, object] of facts.objects) if (object.level === "ad" && !followed.has(object.accountId)) ads.add(id);
  return ads;
}

/** The report, from the facts: pure, so every number can be checked by hand. */
export function buildAdsReport(period: Period, facts: ReportFacts, now: string = new Date().toISOString()): AdsReport {
  const followedAccounts = new Set(facts.accounts.filter((a) => a.followed).map((a) => a.accountId));
  const outside = adsOfUnfollowedAccounts(facts);
  const orders = facts.orders.filter((o) => !outside.has(o.adId));
  const byAd = new Map<string, ReportMetrics>();
  const parents = new Map<string, { adsetId: string; campaignId: string; accountId: string }>();
  const metricsOf = (adId: string) => {
    let m = byAd.get(adId);
    if (!m) byAd.set(adId, (m = emptyMetrics()));
    return m;
  };
  const accountRates = facts.accountRates ?? [];
  const atMetaPrice = new Set<string>();
  for (const fact of facts.spend) {
    if (!followedAccounts.has(fact.accountId)) continue;
    if (fact.currency === "DZD" && fact.spendMicros > 0 && !accountRateOn(accountRates, fact.accountId, fact.day)) atMetaPrice.add(fact.accountId);
    addSpend(metricsOf(fact.adId), fact, facts.rates, accountRates);
    parents.set(fact.adId, { adsetId: fact.adsetId, campaignId: fact.campaignId, accountId: fact.accountId });
  }
  const unknown = emptyMetrics();
  for (const order of orders) {
    const known = parents.has(order.adId) || facts.objects.get(order.adId)?.level === "ad";
    addOrder(known ? metricsOf(order.adId) : unknown, order);
  }

  const visible = (url: string | null, expires: string | null) => (url && (!expires || expires > now) ? url : null);
  /** A row with nothing in it: no spend, no impression, no order, no result of Meta's. */
  const empty = (m: ReportMetrics) => m.spendOwn.length === 0 && m.impressions === 0 && m.orders === 0 && m.metaPurchases + m.metaLeads + m.metaMessaging === 0;
  const ads: ReportRow[] = [];
  for (const [adId, metrics] of byAd) {
    if (empty(metrics)) continue;
    const object = facts.objects.get(adId);
    const parent = parents.get(adId);
    const adsetId = parent?.adsetId ?? object?.adsetId ?? null;
    const campaignId = parent?.campaignId ?? object?.campaignId ?? null;
    ads.push({
      level: "ad",
      resultKind: resultKindOf(adsetId ? facts.objects.get(adsetId) : undefined, campaignId ? facts.objects.get(campaignId) : undefined),
      id: adId,
      name: object ? displayName(object.name) : adId,
      accountId: parent?.accountId ?? object?.accountId ?? null,
      campaignId: parent?.campaignId ?? object?.campaignId ?? null,
      adsetId: parent?.adsetId ?? object?.adsetId ?? null,
      effectiveStatus: object?.effectiveStatus ?? null,
      thumbnailUrl: object ? visible(object.thumbnailUrl, object.thumbnailExpiresAt) : null,
      carriesAdId: object?.carriesAdId ?? null,
      link: object?.link ?? null,
      metrics,
      derived: derive(metrics),
    });
  }

  const rollUp = (level: "adset" | "campaign") => {
    const groups = new Map<string, ReportMetrics>();
    const kindsOf = new Map<string, (ResultKind | null)[]>();
    const accountOf = new Map<string, string | null>();
    const campaignOf = new Map<string, string | null>();
    for (const ad of ads) {
      const id = level === "adset" ? ad.adsetId : ad.campaignId;
      if (!id) continue;
      if (!groups.has(id)) groups.set(id, emptyMetrics());
      mergeMetrics(groups.get(id)!, ad.metrics);
      kindsOf.set(id, [...(kindsOf.get(id) ?? []), ad.resultKind ?? null]);
      accountOf.set(id, ad.accountId);
      campaignOf.set(id, ad.campaignId);
    }
    return [...groups].map(([id, metrics]): ReportRow => {
      const object = facts.objects.get(id);
      return {
        level,
        resultKind: commonKind(kindsOf.get(id) ?? []),
        id,
        name: object ? displayName(object.name) : id,
        accountId: accountOf.get(id) ?? object?.accountId ?? null,
        campaignId: level === "adset" ? campaignOf.get(id) ?? object?.campaignId ?? null : id,
        adsetId: level === "adset" ? id : null,
        effectiveStatus: object?.effectiveStatus ?? null,
        thumbnailUrl: null,
        carriesAdId: null,
        metrics,
        derived: derive(metrics),
      };
    });
  };

  const totals = emptyMetrics();
  for (const ad of ads) mergeMetrics(totals, ad.metrics);
  mergeMetrics(totals, unknown);

  const without = emptyMetrics();
  let withoutAds = 0;
  let withoutTemplate = 0;
  for (const ad of ads) {
    if (ad.metrics.orders > 0 || (ad.metrics.spendOwn.length === 0 && ad.metrics.impressions === 0)) continue;
    mergeMetrics(without, ad.metrics);
    withoutAds += 1;
    if (ad.carriesAdId === false) withoutTemplate += 1;
  }

  const byWilaya = new Map<number | null, ReportMetrics>();
  const wilayaMetrics = (id: number | null) => {
    let m = byWilaya.get(id);
    if (!m) byWilaya.set(id, (m = emptyMetrics()));
    return m;
  };
  for (const region of facts.regions ?? []) {
    if (!followedAccounts.has(region.accountId)) continue;
    addSpend(wilayaMetrics(region.wilayaId), { ...region, adId: "", adsetId: "", landingPageViews: 0, videoPlays: 0, video3sViews: 0, videoThruplays: 0, purchases: 0, purchaseValueMicros: 0, leads: 0, messagingStarted: 0 }, facts.rates, accountRates);
  }
  for (const order of orders) addOrder(wilayaMetrics(order.wilayaId === null ? null : historicWilaya(order.wilayaId)), order);
  const wilayas = [...byWilaya]
    .filter(([, m]) => !empty(m))
    .map(([wilayaId, metrics]) => ({ wilayaId, metrics, derived: derive(metrics) }))
    .sort((a, b) => b.metrics.spendDzd - a.metrics.spendDzd || b.metrics.orders - a.metrics.orders || (a.wilayaId ?? 99) - (b.wilayaId ?? 99));

  const placeless = (fact: { day: string; currency: string; accountId: string; spendMicros: number; impressions: number; linkClicks: number; purchases: number }, video3sViews = 0): SpendFact => ({
    ...fact,
    adId: "",
    adsetId: "",
    campaignId: "",
    landingPageViews: 0,
    videoPlays: 0,
    video3sViews,
    videoThruplays: 0,
    purchaseValueMicros: 0,
    leads: 0,
    messagingStarted: 0,
  });

  const byPlacement = new Map<Placement | null, ReportMetrics>();
  const placementMetrics = (key: Placement | null) => {
    let m = byPlacement.get(key);
    if (!m) byPlacement.set(key, (m = emptyMetrics()));
    return m;
  };
  for (const fact of facts.placements ?? []) {
    if (!followedAccounts.has(fact.accountId)) continue;
    addSpend(placementMetrics(placementOfBreakdown(fact.publisherPlatform, fact.platformPosition)), placeless(fact), facts.rates, accountRates);
  }
  for (const order of orders) addOrder(placementMetrics(placementOfClick(order.placement, order.siteSource)), order);
  const rank = (p: Placement | null) => (p === null ? PLACEMENTS.length : PLACEMENTS.indexOf(p));
  const placements = [...byPlacement]
    .filter(([, m]) => !empty(m))
    .map(([placement, metrics]) => ({ placement, metrics, derived: derive(metrics) }))
    .sort((a, b) => (a.placement === null) !== (b.placement === null) ? (a.placement === null ? 1 : -1) : b.metrics.spendDzd - a.metrics.spendDzd || b.metrics.orders - a.metrics.orders || rank(a.placement) - rank(b.placement));

  const totalDzd = totals.spendDzd;
  const creativeParts = { media: new Map(), titles: new Map(), bodies: new Map() } as Record<CreativeKind, Map<string, { info: AssetInfo; ads: Map<string, ReportMetrics>; metrics: ReportMetrics }>>;
  const partOf = (kind: AssetFact["kind"]): CreativeKind => (kind === "video" || kind === "image" ? "media" : kind === "title" ? "titles" : "bodies");
  for (const fact of facts.assets ?? []) {
    if (!followedAccounts.has(fact.accountId)) continue;
    const info = facts.assetInfo?.get(`${fact.accountId}|${fact.assetKey}`) ?? { kind: fact.kind, name: null, text: null, thumbnailUrl: null };
    const group = fact.kind === "title" || fact.kind === "body" ? `${fact.kind}:${info.text ?? fact.assetKey}` : fact.assetKey;
    const part = creativeParts[partOf(fact.kind)];
    let row = part.get(group);
    if (!row) part.set(group, (row = { info, ads: new Map(), metrics: emptyMetrics() }));
    let inAd = row.ads.get(fact.adId);
    if (!inAd) row.ads.set(fact.adId, (inAd = emptyMetrics()));
    addSpend(row.metrics, placeless(fact, fact.video3sViews), facts.rates, accountRates);
    addSpend(inAd, placeless(fact, fact.video3sViews), facts.rates, accountRates);
  }
  const splitAds = new Set((facts.assets ?? []).filter((fact) => fact.kind === "video" || fact.kind === "image").map((fact) => fact.adId));
  const wholeAds = new Map<string, { info: AssetInfo; ad: ReportRow }>();
  for (const ad of ads) {
    const videoId = facts.objects.get(ad.id)?.videoId;
    if (!videoId || splitAds.has(ad.id) || (ad.metrics.spendOwn.length === 0 && ad.metrics.impressions === 0)) continue;
    const key = creativeParts.media.has(`video:${videoId}`) || wholeAds.has(`video:${videoId}`) ? `ad:${ad.id}` : `video:${videoId}`;
    wholeAds.set(key, { info: { kind: "video", name: ad.name, text: null, thumbnailUrl: ad.thumbnailUrl }, ad });
  }
  const creatives = Object.fromEntries(
    (Object.keys(creativeParts) as CreativeKind[]).map((kind) => {
      const rows = [...creativeParts[kind]]
        .map(([key, { info, ads, metrics }]): CreativeRow => {
          const inAds = [...ads]
            .map(([id, m]): CreativeInAd => {
              const object = facts.objects.get(id);
              return { id, name: object ? displayName(object.name) : id, metrics: m, derived: derive(m) };
            })
            .sort((a, b) => b.metrics.spendDzd - a.metrics.spendDzd || b.metrics.impressions - a.metrics.impressions || a.id.localeCompare(b.id));
          return { key, kind: info.kind, name: info.name, text: info.text, thumbnailUrl: info.thumbnailUrl, ads: ads.size, inAds, metrics, derived: derive(metrics) };
        })
        .filter((row) => !empty(row.metrics));
      if (kind === "media")
        for (const [key, { info, ad }] of wholeAds)
          rows.push({ key, kind: "video", name: info.name, text: null, thumbnailUrl: info.thumbnailUrl, ads: 1, wholeAd: true, inAds: [{ id: ad.id, name: ad.name, metrics: ad.metrics, derived: ad.derived }], metrics: ad.metrics, derived: ad.derived });
      rows.sort((a, b) => b.metrics.spendDzd - a.metrics.spendDzd || b.metrics.impressions - a.metrics.impressions || a.key.localeCompare(b.key));
      return [kind, { rows, splitDzd: rows.reduce((sum, row) => sum + row.metrics.spendDzd, 0), totalDzd }];
    }),
  ) as Record<CreativeKind, CreativesPart>;

  const untemplated = [...facts.objects.values()].filter((o) => o.level === "ad" && o.effectiveStatus === "ACTIVE" && o.carriesAdId === false && followedAccounts.has(o.accountId));
  const tracking = {
    activeAdsWithoutTemplate: { count: untemplated.length, names: untemplated.slice(0, 10).map((o) => displayName(o.name)) },
    adOrdersWithoutAdId: facts.adOrdersWithoutAdId ?? 0,
    accountsWithErrors: facts.accounts.filter((a) => a.followed && a.errorKind).length,
    ordersFromUnfollowedAccounts: facts.orders.length - orders.length,
    accountsAtMetaPrice: facts.accounts.filter((a) => atMetaPrice.has(a.accountId)).map((a) => a.name).sort((a, b) => a.localeCompare(b)),
    repeatOrders: orders.filter(isRepeat).length,
    repeatOrdersSent: orders.filter((o) => isRepeat(o) && o.sentToMeta).length,
  };

  const accountRows = new Map<string, ReportMetrics>();
  for (const ad of ads) {
    if (!ad.accountId) continue;
    if (!accountRows.has(ad.accountId)) accountRows.set(ad.accountId, emptyMetrics());
    mergeMetrics(accountRows.get(ad.accountId)!, ad.metrics);
  }
  const byAccount: AccountRow[] = facts.accounts
    .filter((a) => accountRows.has(a.accountId))
    .map((a) => {
      const metrics = accountRows.get(a.accountId)!;
      return { accountId: a.accountId, name: a.name, currency: a.currency, metrics, derived: derive(metrics) };
    })
    .sort((a, b) => b.metrics.spendDzd - a.metrics.spendDzd || b.metrics.orders - a.metrics.orders || a.name.localeCompare(b.name));

  const campaignRows = rollUp("campaign");
  const bySpend = (a: ReportRow, b: ReportRow) => b.metrics.spendDzd - a.metrics.spendDzd || b.metrics.orders - a.metrics.orders || a.id.localeCompare(b.id);
  return {
    period,
    totals: { metrics: totals, derived: derive(totals) },
    resultKind: commonKind(campaignRows.map((c) => c.resultKind ?? null)),
    campaigns: campaignRows.sort(bySpend),
    adsets: rollUp("adset").sort(bySpend),
    ads: ads.sort(bySpend),
    ordersFromUnknownAds: { metrics: unknown, derived: derive(unknown) },
    spendWithoutOrders: { metrics: without, derived: derive(without), ads: withoutAds, adsWithoutTemplate: withoutTemplate },
    accounts: facts.accounts,
    byAccount,
    tracking,
    wilayas,
    placements,
    creatives,
  };
}

/** Reads the facts of a period in one batch. Orders by their store day of placement; spend by its account day. */
export async function loadReportFacts(db: AppDb, period: Period): Promise<ReportFacts> {
  const start = storeDayStart(period.from);
  const end = storeDayStart(nextStoreDay(period.to));
  // Only the period's orders' lines: never a scan of every line the store ever sold.
  const goods = db
    .select({
      orderId: sql<string>`op.order_id`.as("goods_order_id"),
      known: sql<number>`coalesce(sum(CASE WHEN op.unit_cost IS NOT NULL THEN op.unit_cost * (op.quantity - op.returned_quantity) ELSE 0 END), 0)`.as("known"),
      unknown: sql<number>`coalesce(sum(CASE WHEN op.unit_cost IS NULL THEN op.quantity - op.returned_quantity ELSE 0 END), 0)`.as("unknown"),
    })
    .from(sql`order_products op JOIN orders po ON po.id = op.order_id`)
    .where(sql`po.created_at >= ${start} AND po.created_at < ${end}`)
    .groupBy(sql`op.order_id`)
    .as("goods");
  const inPeriod = (day: SQLiteColumn) => sql`${day} BETWEEN ${period.from} AND ${period.to}`;
  const [spend, tied, rates, objects, accounts, regions, untied, accountRates, placements, assets, assetInfo] = await db.batch([
    db
      .select({
        adId: marketingDaily.adId,
        adsetId: marketingDaily.adsetId,
        campaignId: marketingDaily.campaignId,
        accountId: marketingDaily.accountId,
        day: marketingDaily.day,
        currency: marketingDaily.currency,
        spendMicros: marketingDaily.spendMicros,
        impressions: marketingDaily.impressions,
        linkClicks: marketingDaily.linkClicks,
        landingPageViews: marketingDaily.landingPageViews,
        videoPlays: marketingDaily.videoPlays,
        video3sViews: marketingDaily.video3sViews,
        videoThruplays: marketingDaily.videoThruplays,
        purchases: marketingDaily.purchases,
        purchaseValueMicros: marketingDaily.purchaseValueMicros,
        leads: marketingDaily.leads,
        messagingStarted: marketingDaily.messagingStarted,
      })
      .from(marketingDaily)
      .where(and(eq(marketingDaily.platform, "meta"), sql`${marketingDaily.day} BETWEEN ${period.from} AND ${period.to}`)),
    db
      .select({
        orderId: orders.id,
        adId: orderAttribution.adId,
        status: orders.status,
        confirmedAt: orders.confirmedAt,
        deliveryFee: orders.deliveryFee,
        shipmentKind: shipments.kind,
        handoffState: shipments.handoffState,
        deliveredAt: shipments.deliveredAt,
        returnedAt: shipments.returnedAt,
        cancelledAt: shipments.cancelledAt,
        codAmount: shipments.codAmount,
        online: onlineMoneySql,
        shippingCost: shipments.shippingCost,
        returnFee: shipments.returnFee,
        driverFee: shipments.driverFee,
        goodsCost: sql<number>`coalesce(${goods.known}, 0)`,
        unknownCostUnits: sql<number>`coalesce(${goods.unknown}, 0)`,
        wilayaId: orders.wilayaId,
        repeatOf: earlierPurchaseSql(sql`${orders.id}`),
        placement: orderAttribution.placement,
        siteSource: orderAttribution.siteSource,
        orderValue: sql<number>`${orders.price} + ${orders.deliveryFee}`,
        sentToMeta: metaPurchaseSentSql(sql`${orders.id}`),
      })
      .from(orderAttribution)
      .innerJoin(orders, eq(orders.id, orderAttribution.orderId))
      .leftJoin(shipments, eq(shipments.orderId, orders.id))
      .leftJoin(goods, eq(goods.orderId, orders.id))
      .where(and(isNotNull(orderAttribution.adId), gte(orders.createdAt, start), lt(orders.createdAt, end))),
    db.select({ currency: exchangeRates.currency, centimesPerUnit: exchangeRates.centimesPerUnit, validFrom: exchangeRates.validFrom }).from(exchangeRates),
    db
      .select({
        id: marketingObjects.objectId,
        level: marketingObjects.level,
        name: marketingObjects.name,
        campaignId: marketingObjects.campaignId,
        adsetId: marketingObjects.adsetId,
        accountId: marketingObjects.accountId,
        effectiveStatus: marketingObjects.effectiveStatus,
        thumbnailUrl: marketingObjects.thumbnailUrl,
        thumbnailExpiresAt: marketingObjects.thumbnailExpiresAt,
        carriesAdId: marketingObjects.carriesAdId,
        link: marketingObjects.link,
        videoId: marketingObjects.videoId,
        objective: marketingObjects.objective,
        promotedEvent: marketingObjects.promotedEvent,
      })
      .from(marketingObjects)
      .where(and(eq(marketingObjects.platform, "meta"), inArray(marketingObjects.accountId, db.select({ id: marketingAccounts.accountId }).from(marketingAccounts).where(eq(marketingAccounts.platform, "meta"))))),
    db.select({ accountId: marketingAccounts.accountId, name: marketingAccounts.name, currency: marketingAccounts.currency, timezoneName: marketingAccounts.timezoneName, followed: marketingAccounts.followed, errorKind: marketingAccounts.errorKind, recentSyncedAt: marketingAccounts.recentSyncedAt }).from(marketingAccounts).where(eq(marketingAccounts.platform, "meta")),
    db
      .select({
        campaignId: marketingDailyRegions.campaignId,
        accountId: marketingDailyRegions.accountId,
        day: marketingDailyRegions.day,
        currency: marketingDailyRegions.currency,
        wilayaId: marketingDailyRegions.wilayaId,
        spendMicros: marketingDailyRegions.spendMicros,
        impressions: marketingDailyRegions.impressions,
        linkClicks: marketingDailyRegions.linkClicks,
      })
      .from(marketingDailyRegions)
      .where(and(eq(marketingDailyRegions.platform, "meta"), sql`${marketingDailyRegions.day} BETWEEN ${period.from} AND ${period.to}`)),
    db
      .select({ n: sql<number>`count(*)` })
      .from(orderAttribution)
      .innerJoin(orders, eq(orders.id, orderAttribution.orderId))
      .where(and(eq(orderAttribution.platform, "meta"), eq(orderAttribution.channel, "paid_social"), sql`${orderAttribution.adId} IS NULL`, gte(orders.createdAt, start), lt(orders.createdAt, end))),
    db
      .select({ accountId: marketingAccountRates.accountId, validFrom: marketingAccountRates.validFrom, chargedMicros: marketingAccountRates.chargedMicros, paidCentimes: marketingAccountRates.paidCentimes })
      .from(marketingAccountRates)
      .where(and(eq(marketingAccountRates.platform, "meta"), sql`${marketingAccountRates.validFrom} <= ${period.to}`)),
    db
      .select({
        accountId: marketingDailyPlacements.accountId,
        day: marketingDailyPlacements.day,
        currency: marketingDailyPlacements.currency,
        publisherPlatform: marketingDailyPlacements.publisherPlatform,
        platformPosition: marketingDailyPlacements.platformPosition,
        spendMicros: sql<number>`sum(${marketingDailyPlacements.spendMicros})`,
        impressions: sql<number>`sum(${marketingDailyPlacements.impressions})`,
        linkClicks: sql<number>`sum(${marketingDailyPlacements.linkClicks})`,
        purchases: sql<number>`sum(${marketingDailyPlacements.purchases})`,
      })
      .from(marketingDailyPlacements)
      .where(and(eq(marketingDailyPlacements.platform, "meta"), inPeriod(marketingDailyPlacements.day)))
      .groupBy(marketingDailyPlacements.accountId, marketingDailyPlacements.day, marketingDailyPlacements.currency, marketingDailyPlacements.publisherPlatform, marketingDailyPlacements.platformPosition),
    db
      .select({
        adId: marketingDailyAssets.adId,
        accountId: marketingDailyAssets.accountId,
        day: marketingDailyAssets.day,
        currency: marketingDailyAssets.currency,
        assetKey: marketingDailyAssets.assetKey,
        kind: marketingDailyAssets.kind,
        spendMicros: marketingDailyAssets.spendMicros,
        impressions: marketingDailyAssets.impressions,
        linkClicks: marketingDailyAssets.linkClicks,
        purchases: marketingDailyAssets.purchases,
        video3sViews: marketingDailyAssets.video3sViews,
      })
      .from(marketingDailyAssets)
      .where(and(eq(marketingDailyAssets.platform, "meta"), inPeriod(marketingDailyAssets.day))),
    db
      .select({ accountId: marketingAssets.accountId, assetKey: marketingAssets.assetKey, kind: marketingAssets.kind, name: marketingAssets.name, text: marketingAssets.text, thumbnailUrl: marketingAssets.thumbnailUrl })
      .from(marketingAssets)
      .where(
        and(
          eq(marketingAssets.platform, "meta"),
          inArray(marketingAssets.assetKey, db.selectDistinct({ key: marketingDailyAssets.assetKey }).from(marketingDailyAssets).where(and(eq(marketingDailyAssets.platform, "meta"), inPeriod(marketingDailyAssets.day)))),
        ),
      ),
  ]);
  return {
    spend: spend as SpendFact[],
    orders: (tied as (Omit<OrderFact, "adId" | "sentToMeta"> & { adId: string | null; sentToMeta: number })[]).map((o) => ({ ...o, adId: o.adId!, goodsCost: Number(o.goodsCost), unknownCostUnits: Number(o.unknownCostUnits), sentToMeta: Boolean(o.sentToMeta), orderValue: Number(o.orderValue) })),
    rates: rates as RateFact[],
    objects: new Map((objects as Array<{ id: string } & Parameters<ReportFacts["objects"]["set"]>[1]>).map(({ id, ...rest }) => [id, rest])),
    accounts: accounts as AdsReport["accounts"],
    regions: regions as RegionFact[],
    adOrdersWithoutAdId: Number((untied as { n: number }[])[0]?.n ?? 0),
    accountRates: accountRates as AccountRateFact[],
    placements: (placements as PlacementFact[]).map((p) => ({ ...p, spendMicros: Number(p.spendMicros), impressions: Number(p.impressions), linkClicks: Number(p.linkClicks), purchases: Number(p.purchases) })),
    assets: assets as AssetFact[],
    assetInfo: new Map((assetInfo as Array<AssetInfo & { accountId: string; assetKey: string }>).map(({ accountId, assetKey, ...info }) => [`${accountId}|${assetKey}`, info])),
  };
}
