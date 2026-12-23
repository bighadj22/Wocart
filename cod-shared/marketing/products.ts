/**
 * The ads report by product: what each product earns per order it gets, and
 * so the most an ad can pay for an order of it and still not lose money.
 *
 * **Break-even cost per order** (report 02 §7.3), from the product's own
 * orders placed in the period, all channels:
 *
 *     c = shipped ÷ orders            (orders that survive confirmation)
 *     d = delivered ÷ (delivered + returned)
 *     M = margin per delivered order = (cash collected − kept units' cost − delivery cost) ÷ delivered
 *     R = cost per returned order    = return costs ÷ returned
 *     break-even = c × (d × M − (1 − d) × R)
 *
 * The cash collected is the parcel's COD amount, as the report counts it;
 * an order with several products shares it by the value of the units kept,
 * and its delivery and return costs by line value. A product's ad spend comes from its ads' links: a landing page
 * of the product (`/lp/<slug>`) or its page (`/products/<handle>`); an ad
 * whose link names neither is not set against a product. The rules of
 * outcome and delivery cost are report.ts's, never written twice.
 */

import { and, eq, gte, inArray, lt, sql } from "drizzle-orm";
import type { AppDb } from "../db/client";
import { landingPages, orderProducts, orders, products, shipments } from "../db/schema";
import { landingOf } from "../attribution/resolve";
import { matchStorefrontPath } from "../storefront/routes";
import { onlineMoneySql } from "../payments/money";
import { nextStoreDay, storeDayStart } from "../time/store-day";
import { chunkIds } from "../queries/d1-limits";
import { adsOfUnfollowedAccounts, buildAdsReport, deliveryCostOf, loadReportFacts, outcomeOf, type AdsReport, type OrderFact, type Period } from "./report";

/** Lines read at most for the products view; a longer period says so instead of a partial answer. */
export const MAX_PRODUCT_LINES = 20_000;

/** One order line of an order placed in the period, with what became of the order. */
export interface LineFact {
  orderId: string;
  productId: string | null;
  productName: string;
  quantity: number;
  returnedQuantity: number;
  pricePerUnit: number;
  lineTotal: number;
  unitCost: number | null;
  order: Pick<OrderFact, "status" | "deliveryFee" | "shipmentKind" | "handoffState" | "deliveredAt" | "returnedAt" | "cancelledAt" | "codAmount" | "online" | "shippingCost" | "returnFee" | "driverFee" | "goodsCost" | "unknownCostUnits" | "orderId" | "adId" | "confirmedAt" | "wilayaId">;
  /** Whether an ad's click brought the order. */
  fromAd: boolean;
}

export interface ProductRow {
  productId: string | null;
  name: string;
  orders: number;
  adOrders: number;
  shipped: number;
  delivered: number;
  returned: number;
  /** Cash collected on its delivered orders (the COD amount, delivery fee included), shared by the value kept, DZD. */
  revenue: number;
  goodsCost: number;
  unknownCostUnits: number;
  deliveryCost: number;
  returnCost: number;
  /** Delivered or returned orders whose delivery cost is not known. */
  unknownDeliveryCost: number;
  /** Ad spend set against the product through its ads' links, DZD; null when part of it has no rate. */
  spend: number | null;
  costPerAdOrder: number | null;
  /** The most an order may cost in ads before the product loses money on it; null without delivered or returned orders. */
  breakEven: number | null;
  marginPerDelivered: number | null;
  deliveryRate: number | null;
}

const ratio = (a: number, b: number): number | null => (b > 0 ? a / b : null);
const round2 = (n: number | null) => (n === null ? null : Math.round(n * 100) / 100);

/**
 * Break-even cost per order from a product's counts and money; null until
 * some of its parcels have ended (no delivered and no returned).
 */
export function breakEven(p: Pick<ProductRow, "orders" | "shipped" | "delivered" | "returned" | "revenue" | "goodsCost" | "deliveryCost" | "returnCost">): number | null {
  const ended = p.delivered + p.returned;
  if (p.orders === 0 || ended === 0) return null;
  const c = p.shipped / p.orders;
  const d = p.delivered / ended;
  const M = p.delivered > 0 ? (p.revenue - p.goodsCost - p.deliveryCost) / p.delivered : 0;
  const R = p.returned > 0 ? p.returnCost / p.returned : 0;
  return c * (d * M - (1 - d) * R);
}

/** A product's id from an ad's link: its landing page's product, or the product page's handle. */
export function productOfLink(link: string | null, landingProducts: ReadonlyMap<string, string | null>, productHandles: ReadonlyMap<string, string>): string | null {
  if (!link) return null;
  let path: string;
  try {
    path = new URL(link).pathname;
  } catch {
    return null;
  }
  const { type, landingSlug } = landingOf(path);
  if (type === "landing" && landingSlug) return landingProducts.get(landingSlug) ?? null;
  if (type === "product") {
    const match = matchStorefrontPath(path.replace(/^\/[a-z]{2}(?=\/)/, ""));
    const handle = match?.type === "product" ? match.params.handle : undefined;
    return handle ? productHandles.get(handle) ?? null : null;
  }
  return null;
}

/** The products view, from the period's lines and each product's ad spend. Pure. */
export function buildProductRows(lines: LineFact[], spendByProduct: ReadonlyMap<string, { dzd: number; unrated: boolean }>, names: ReadonlyMap<string, string> = new Map()): ProductRow[] {
  const orderTotals = new Map<string, number>();
  for (const line of lines) orderTotals.set(line.orderId, (orderTotals.get(line.orderId) ?? 0) + line.lineTotal);
  const linesPerOrder = new Map<string, number>();
  for (const line of lines) linesPerOrder.set(line.orderId, (linesPerOrder.get(line.orderId) ?? 0) + 1);
  const keptValue = (line: LineFact) => line.pricePerUnit * (line.quantity - line.returnedQuantity);
  const keptTotals = new Map<string, number>();
  for (const line of lines) keptTotals.set(line.orderId, (keptTotals.get(line.orderId) ?? 0) + keptValue(line));

  const rows = new Map<string, ProductRow & { orderIds: Set<string>; adOrderIds: Set<string>; shippedIds: Set<string>; deliveredIds: Set<string>; returnedIds: Set<string>; unknownIds: Set<string> }>();
  for (const line of lines) {
    const key = line.productId ?? `name:${line.productName}`;
    let row = rows.get(key);
    if (!row) {
      row = { productId: line.productId, name: line.productName, orders: 0, adOrders: 0, shipped: 0, delivered: 0, returned: 0, revenue: 0, goodsCost: 0, unknownCostUnits: 0, deliveryCost: 0, returnCost: 0, unknownDeliveryCost: 0, spend: null, costPerAdOrder: null, breakEven: null, marginPerDelivered: null, deliveryRate: null, orderIds: new Set(), adOrderIds: new Set(), shippedIds: new Set(), deliveredIds: new Set(), returnedIds: new Set(), unknownIds: new Set() };
      rows.set(key, row);
    }
    row.orderIds.add(line.orderId);
    if (line.fromAd) row.adOrderIds.add(line.orderId);
    const outcome = outcomeOf(line.order);
    if (line.order.handoffState === "accepted") row.shippedIds.add(line.orderId);
    const total = orderTotals.get(line.orderId) ?? 0;
    // An order of free lines shares its costs evenly.
    const share = total > 0 ? line.lineTotal / total : 1 / (linesPerOrder.get(line.orderId) ?? 1);
    const kept = line.quantity - line.returnedQuantity;
    if (outcome === "delivered") {
      row.deliveredIds.add(line.orderId);
      const keptTotal = keptTotals.get(line.orderId) ?? 0;
      row.revenue += ((line.order.codAmount ?? 0) + (line.order.online ?? 0)) * (keptTotal > 0 ? keptValue(line) / keptTotal : 1 / (linesPerOrder.get(line.orderId) ?? 1));
      if (line.unitCost === null) row.unknownCostUnits += kept;
      else row.goodsCost += line.unitCost * kept;
    }
    if (outcome === "returned") row.returnedIds.add(line.orderId);
    if (outcome === "delivered" || outcome === "returned") {
      const cost = deliveryCostOf(line.order);
      if (cost === null) row.unknownIds.add(line.orderId);
      else if (outcome === "delivered") row.deliveryCost += cost.amount * share;
      else row.returnCost += cost.amount * share;
    }
  }

  // A product its ads spent on without an order in the period still shows, so the spend is never hidden.
  for (const productId of spendByProduct.keys()) {
    if (rows.has(productId)) continue;
    rows.set(productId, { productId, name: names.get(productId) ?? productId, orders: 0, adOrders: 0, shipped: 0, delivered: 0, returned: 0, revenue: 0, goodsCost: 0, unknownCostUnits: 0, deliveryCost: 0, returnCost: 0, unknownDeliveryCost: 0, spend: null, costPerAdOrder: null, breakEven: null, marginPerDelivered: null, deliveryRate: null, orderIds: new Set(), adOrderIds: new Set(), shippedIds: new Set(), deliveredIds: new Set(), returnedIds: new Set(), unknownIds: new Set() });
  }

  return [...rows.values()]
    .map(({ orderIds, adOrderIds, shippedIds, deliveredIds, returnedIds, unknownIds, ...row }) => {
      const counted = { ...row, orders: orderIds.size, adOrders: adOrderIds.size, shipped: shippedIds.size, delivered: deliveredIds.size, returned: returnedIds.size, unknownDeliveryCost: unknownIds.size };
      const spent = row.productId ? spendByProduct.get(row.productId) : undefined;
      const spend = spent && !spent.unrated ? round2(spent.dzd) : spent ? null : 0;
      return {
        ...counted,
        revenue: round2(counted.revenue)!,
        deliveryCost: round2(counted.deliveryCost)!,
        returnCost: round2(counted.returnCost)!,
        spend,
        costPerAdOrder: spend === null ? null : round2(ratio(spent?.dzd ?? 0, counted.adOrders)),
        breakEven: round2(breakEven(counted)),
        marginPerDelivered: round2(ratio(counted.revenue - counted.goodsCost - counted.deliveryCost, counted.delivered)),
        deliveryRate: ratio(counted.delivered, counted.delivered + counted.returned),
      };
    })
    .sort((a, b) => (b.spend ?? 0) - (a.spend ?? 0) || b.orders - a.orders || a.name.localeCompare(b.name));
}

/** The period's order lines, with their order's outcome; null when there are more than MAX_PRODUCT_LINES. */
export async function loadLineFacts(db: AppDb, period: Period, maxLines = MAX_PRODUCT_LINES): Promise<LineFact[] | null> {
  const start = storeDayStart(period.from);
  const end = storeDayStart(nextStoreDay(period.to));
  const rows = await db
    .select({
      orderId: orderProducts.orderId,
      productId: orderProducts.productId,
      productName: orderProducts.productName,
      quantity: orderProducts.quantity,
      returnedQuantity: orderProducts.returnedQuantity,
      pricePerUnit: orderProducts.pricePerUnit,
      lineTotal: orderProducts.lineTotal,
      unitCost: orderProducts.unitCost,
      status: orders.status,
      confirmedAt: orders.confirmedAt,
      deliveryFee: orders.deliveryFee,
      wilayaId: orders.wilayaId,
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
      adId: sql<string | null>`(SELECT ad_id FROM order_attribution WHERE order_id = ${orders.id})`,
    })
    .from(orderProducts)
    .innerJoin(orders, eq(orders.id, orderProducts.orderId))
    .leftJoin(shipments, eq(shipments.orderId, orders.id))
    .where(and(gte(orders.createdAt, start), lt(orders.createdAt, end)))
    .limit(maxLines + 1);
  if (rows.length > maxLines) return null;
  return rows.map((r) => ({
    orderId: r.orderId,
    productId: r.productId,
    productName: r.productName,
    quantity: r.quantity,
    returnedQuantity: r.returnedQuantity,
    pricePerUnit: r.pricePerUnit,
    lineTotal: r.lineTotal,
    unitCost: r.unitCost,
    fromAd: r.adId !== null,
    order: { orderId: r.orderId, adId: r.adId ?? "", status: r.status, confirmedAt: r.confirmedAt, deliveryFee: r.deliveryFee, wilayaId: r.wilayaId, shipmentKind: r.shipmentKind, handoffState: r.handoffState, deliveredAt: r.deliveredAt, returnedAt: r.returnedAt, cancelledAt: r.cancelledAt, codAmount: r.codAmount, online: r.online, shippingCost: r.shippingCost, returnFee: r.returnFee, driverFee: r.driverFee, goodsCost: 0, unknownCostUnits: 0 },
  }));
}

/** Landing pages' products by slug, and products by handle, for the links of the given ads. */
export async function loadLinkTargets(db: AppDb, links: string[]): Promise<{ landingProducts: Map<string, string | null>; productHandles: Map<string, string> }> {
  const slugs = new Set<string>();
  const handles = new Set<string>();
  for (const link of links) {
    try {
      const path = new URL(link).pathname;
      const { type, landingSlug } = landingOf(path);
      if (type === "landing" && landingSlug) slugs.add(landingSlug);
      const match = matchStorefrontPath(path.replace(/^\/[a-z]{2}(?=\/)/, ""));
      if (match?.type === "product" && match.params.handle) handles.add(match.params.handle);
    } catch {
      // Not a URL: no product.
    }
  }
  const [pages, items] = await Promise.all([
    Promise.all(chunkIds([...slugs]).map((chunk) => db.select({ slug: landingPages.slug, productId: landingPages.productId }).from(landingPages).where(inArray(landingPages.slug, chunk)))),
    Promise.all(chunkIds([...handles]).map((chunk) => db.select({ handle: products.handle, id: products.id }).from(products).where(inArray(products.handle, chunk)))),
  ]);
  return { landingProducts: new Map(pages.flat().map((p) => [p.slug, p.productId])), productHandles: new Map(items.flat().map((p) => [p.handle, p.id])) };
}

/** Each product's ad spend: the ads whose link names it, in dinars, flagged when part of it has no rate. */
export function spendByProduct(report: Pick<AdsReport, "ads">, landingProducts: ReadonlyMap<string, string | null>, productHandles: ReadonlyMap<string, string>): Map<string, { dzd: number; unrated: boolean }> {
  const out = new Map<string, { dzd: number; unrated: boolean }>();
  for (const ad of report.ads) {
    const productId = productOfLink(ad.link ?? null, landingProducts, productHandles);
    if (!productId) continue;
    const entry = out.get(productId) ?? { dzd: 0, unrated: false };
    entry.dzd += ad.metrics.spendDzd;
    if (ad.metrics.unratedSpend.length > 0) entry.unrated = true;
    out.set(productId, entry);
  }
  return out;
}

/** The ads report with its products view: what the dashboard shows. */
export async function adsReportWithProducts(db: AppDb, period: Period): Promise<AdsReport> {
  const facts = await loadReportFacts(db, period);
  const report = buildAdsReport(period, facts);
  const loaded = await loadLineFacts(db, period);
  if (loaded === null) return { ...report, products: null };
  const outside = adsOfUnfollowedAccounts(facts);
  const lines = loaded.map((line) => (line.fromAd && outside.has(line.order.adId) ? { ...line, fromAd: false } : line));
  const { landingProducts, productHandles } = await loadLinkTargets(db, report.ads.map((ad) => ad.link).filter((l): l is string => !!l));
  const spend = spendByProduct(report, landingProducts, productHandles);
  const sold = new Set(lines.map((l) => l.productId));
  const unsold = [...spend.keys()].filter((id) => !sold.has(id));
  const named = (await Promise.all(chunkIds(unsold).map((chunk) => db.select({ id: products.id, name: products.name }).from(products).where(inArray(products.id, chunk))))).flat();
  return { ...report, products: buildProductRows(lines, spend, new Map(named.map((p) => [p.id, p.name]))) };
}
