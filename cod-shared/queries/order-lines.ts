/**
 * Editing an order's lines (`orders/line-edit.ts` decides; this reads and
 * writes). Only before the handoff: once the order has a shipment, the
 * parcel and its cash to collect are the carrier's; and never on a
 * cancelled order, whose stock is already back.
 *
 * The write is one batch. Its first statement claims the order — it applies
 * only while the order is still as it was read (its status, its last change,
 * its lines) and has no shipment — and every other statement applies only
 * while that claim stands. So two edits at once never both move stock, and
 * a cancel, a deletion or a handoff racing an edit sees either the order
 * before it or after it, whole.
 */
import { and, eq, inArray, sql, type SQL } from "drizzle-orm";
import type { AppDb } from "../db/client";
import { insertSelectRow } from "../db/insert-select";
import { orderProducts, orders, productVariants, products, shipments, stockMovements } from "../db/schema";
import { creditOf, type Author } from "../events/actor";
import type { OrderField } from "../events/catalogue";
import { recordEvent } from "../events/record";
import { recordLowStock } from "../inventory/low-stock";
import { orderSnapshot } from "../events/snapshots";
import { planOrderLines, type LineRequest, type LinesPlan, type LinesRefusal, type OrderLineRow, type StockChange } from "../orders/line-edit";
import { dueOnDeliverySql } from "../payments/money";
import type { CartLine } from "./cart";
import { loadCatalogSnapshot } from "./catalog-snapshot";
import { chunkIds } from "./d1-limits";
import { quoteOrderDelivery, type OrderDeliveryQuote } from "./delivery-quote";
import { isStockShortfall } from "./order-stock";

type BatchStatement = Parameters<AppDb["batch"]>[0][number];

export interface LinesEditInput {
  lines: LineRequest[];
  /** What delivery will cost; left out, it stays what the order charges. */
  deliveryFee?: number;
}

export interface LinesEditSeen {
  /** The order's `updatedAt` as the merchant read it. */
  updatedAt: string;
  /** What the customer would owe, as the merchant was shown it. */
  total?: number;
}

export type LinesEditClosed = "not_found" | "cancelled" | "has_shipment";

export interface LinesQuote extends LinesPlan {
  deliveryFee: number;
  /** What the customer will owe: the price and the delivery fee. */
  total: number;
  /** The order as it is now. */
  before: { price: number; couponDiscount: number; deliveryFee: number; total: number };
  /** What the store charges for delivery of these lines there; null when the order has no wilaya yet. */
  deliveryQuote: OrderDeliveryQuote | null;
}

export type LinesQuoting = { ok: true; quote: LinesQuote } | { ok: false; reason: LinesEditClosed } | { ok: false; reason: "refused"; refusal: LinesRefusal };

export type LinesEdit =
  | { ok: true; changed: boolean; changedFields: OrderField[] }
  | { ok: false; reason: LinesEditClosed | "changed" }
  | { ok: false; reason: "refused"; refusal: LinesRefusal }
  | { ok: false; reason: "insufficient_stock"; shortfalls: StockChange[] };

const LINE_COLUMNS = {
  id: orderProducts.id,
  productId: orderProducts.productId,
  variantId: orderProducts.variantId,
  productName: orderProducts.productName,
  variantLabel: orderProducts.variantLabel,
  sku: orderProducts.sku,
  quantity: orderProducts.quantity,
  returnedQuantity: orderProducts.returnedQuantity,
  pricePerUnit: orderProducts.pricePerUnit,
  lineTotal: orderProducts.lineTotal,
  discount: orderProducts.discount,
  offerId: orderProducts.offerId,
  offerName: orderProducts.offerName,
  reward: orderProducts.reward,
} as const;

async function loadOrder(db: AppDb, orderId: string) {
  const [orderRows, lines, shipmentRows] = await db.batch([
    db
      .select({
        id: orders.id,
        status: orders.status,
        updatedAt: orders.updatedAt,
        price: orders.price,
        couponDiscount: orders.couponDiscount,
        deliveryFee: orders.deliveryFee,
        deliveryOfferId: orders.deliveryOfferId,
        deliveryOfferName: orders.deliveryOfferName,
        wilayaId: orders.wilayaId,
        communeId: orders.communeId,
        deliveryType: orders.deliveryType,
      })
      .from(orders)
      .where(eq(orders.id, orderId)),
    db.select(LINE_COLUMNS).from(orderProducts).where(eq(orderProducts.orderId, orderId)).orderBy(orderProducts.createdAt, orderProducts.id),
    db.select({ id: shipments.id }).from(shipments).where(eq(shipments.orderId, orderId)),
  ]);
  const order = orderRows[0];
  if (!order) return { closed: "not_found" as const };
  if (order.status === "cancelled") return { closed: "cancelled" as const };
  if (shipmentRows[0]) return { closed: "has_shipment" as const };
  return { order, lines: lines as OrderLineRow[] };
}

async function plan(db: AppDb, current: OrderLineRow[], requested: LineRequest[], now: string) {
  const productOf = new Map(current.map((line) => [line.id, line.productId]));
  const touched = [
    ...current.map((line) => ({ productId: line.productId, variantId: line.variantId })),
    ...requested.map((line) =>
      line.id === undefined ? { productId: line.productId, variantId: line.variantId ?? null } : { productId: productOf.get(line.id) ?? null, variantId: line.variantId ?? null },
    ),
  ];
  const cartLines: CartLine[] = touched.flatMap(({ productId, variantId }) => (productId ? [{ productId, variantId, quantity: 1, productName: "", variantLabel: null }] : []));
  const productIds = [...new Set(cartLines.map((line) => line.productId))];
  const [snapshot, variantRequired] = await Promise.all([loadCatalogSnapshot(db, cartLines, now), soldByVariant(db, productIds)]);
  return planOrderLines(current, requested, { ...snapshot, variantRequired });
}

/** The products with at least one active variant. */
async function soldByVariant(db: AppDb, productIds: string[]): Promise<Set<string>> {
  const chunks = chunkIds(productIds);
  if (chunks.length === 0) return new Set();
  const results = await db.batch(
    chunks.map((chunk) =>
      db
        .selectDistinct({ productId: productVariants.productId })
        .from(productVariants)
        .where(and(inArray(productVariants.productId, chunk), eq(productVariants.active, true))),
    ) as unknown as [BatchStatement, ...BatchStatement[]],
  );
  return new Set((results as unknown as Array<Array<{ productId: string }>>).flat().map((row) => row.productId));
}

/** What the edit would do — the lines, what they cost, the stock — without writing anything. */
export async function quoteOrderLines(db: AppDb, orderId: string, input: LinesEditInput): Promise<LinesQuoting> {
  const now = new Date().toISOString();
  const loaded = await loadOrder(db, orderId);
  if ("closed" in loaded) return { ok: false, reason: loaded.closed! };
  const { order, lines } = loaded;
  const planning = await plan(db, lines, input.lines, now);
  if (!planning.ok) return { ok: false, reason: "refused", refusal: planning.refusal };
  const result = planning.plan;
  const deliveryFee = input.deliveryFee ?? order.deliveryFee;
  const paid = result.lines.filter((line): line is typeof line & { productId: string } => !line.reward && line.productId !== null);
  const deliveryQuote =
    order.wilayaId === null || paid.length === 0
      ? null
      : await quoteOrderDelivery(db, {
          lines: paid.map((line) => ({ productId: line.productId, variantId: line.variantId, quantity: line.quantity })),
          subtotal: result.price,
          wilayaId: order.wilayaId,
          communeId: order.communeId,
          deliveryType: order.deliveryType,
          now,
        });
  return {
    ok: true,
    quote: {
      ...result,
      deliveryFee,
      total: result.price + deliveryFee,
      before: { price: order.price, couponDiscount: order.couponDiscount, deliveryFee: order.deliveryFee, total: order.price + order.deliveryFee },
      deliveryQuote,
    },
  };
}

/** True while the order's lines are exactly these: the same ids, quantities and variants, and no other. */
function linesStandAsRead(orderId: string, lines: readonly OrderLineRow[]): SQL {
  const read = JSON.stringify(lines.map((line) => [line.id, line.quantity, line.variantId]));
  return sql`(select count(*) from order_products where order_id = ${orderId}) = ${lines.length}
    and not exists (select 1 from order_products op where op.order_id = ${orderId}
      and not exists (select 1 from json_each(${read}) j
        where json_extract(j.value, '$[0]') = op.id and json_extract(j.value, '$[1]') = op.quantity and json_extract(j.value, '$[2]') is op.variant_id))`;
}

const EDIT_ATTEMPTS = 2;

/**
 * Give the order these lines, and the delivery fee when one is given: the
 * lines removed, changed and added, the stock moved by the difference, the
 * order's price, coupon discount and cash to collect, and `order.updated`
 * — together or not at all. With `seen`, only while the order is still as
 * the merchant read it and still costs what they were shown.
 */
export async function editOrderLines(db: AppDb, orderId: string, input: LinesEditInput, author: Author, seen?: LinesEditSeen): Promise<LinesEdit> {
  for (let attempt = 1; ; attempt++) {
    const outcome = await attemptEdit(db, orderId, input, author, seen);
    if (outcome !== "stock_raced") return outcome;
    if (attempt >= EDIT_ATTEMPTS) return { ok: false, reason: "changed" };
  }
}

async function attemptEdit(db: AppDb, orderId: string, input: LinesEditInput, author: Author, seen?: LinesEditSeen): Promise<LinesEdit | "stock_raced"> {
  const now = new Date().toISOString();
  const loaded = await loadOrder(db, orderId);
  if ("closed" in loaded) return { ok: false, reason: loaded.closed! };
  const { order, lines: current } = loaded;
  if (seen && seen.updatedAt !== order.updatedAt) return { ok: false, reason: "changed" };

  const planning = await plan(db, current, input.lines, now);
  if (!planning.ok) return { ok: false, reason: "refused", refusal: planning.refusal };
  const result = planning.plan;
  const deliveryFee = input.deliveryFee ?? order.deliveryFee;
  if (seen?.total !== undefined && seen.total !== result.price + deliveryFee) return { ok: false, reason: "changed" };
  if (result.shortfalls.length > 0) return { ok: false, reason: "insufficient_stock", shortfalls: result.shortfalls };

  const feeChanged = deliveryFee !== order.deliveryFee;
  if (!result.changed && !feeChanged) return { ok: true, changed: false, changedFields: [] };

  const revision = crypto.randomUUID();
  const claimed = sql`exists (select 1 from ${orders} where ${orders.id} = ${orderId} and ${orders.revision} = ${revision})`;
  const credit = creditOf(author.actor);
  const freeDelivery = deliveryFee === 0;

  const statements: BatchStatement[] = [
    db
      .update(orders)
      .set({
        price: result.price,
        couponDiscount: result.couponDiscount,
        deliveryFee,
        codAmount: dueOnDeliverySql(sql`${result.price + deliveryFee}`),
        deliveryOfferId: freeDelivery ? order.deliveryOfferId : null,
        deliveryOfferName: freeDelivery ? order.deliveryOfferName : null,
        revision,
        updatedAt: now,
      })
      .where(
        and(
          eq(orders.id, orderId),
          eq(orders.status, order.status),
          eq(orders.updatedAt, order.updatedAt),
          sql`not exists (select 1 from ${shipments} where ${shipments.orderId} = ${orderId})`,
          linesStandAsRead(orderId, current),
        ),
      ),
  ];

  for (const change of result.stock) statements.push(...stockStatements(db, change, orderId, credit, now, claimed));

  for (const line of result.removed) {
    statements.push(db.delete(orderProducts).where(and(eq(orderProducts.id, line.id), claimed)));
  }
  for (const line of result.lines) {
    if (line.change === "changed") {
      const cost = sql`coalesce((select ${productVariants.costPrice} from ${productVariants} where ${productVariants.id} = ${line.variantId}), (select ${products.costPrice} from ${products} where ${products.id} = ${line.productId}))`;
      statements.push(
        db
          .update(orderProducts)
          .set({
            variantId: line.variantId,
            productName: line.productName,
            variantLabel: line.variantLabel,
            sku: line.sku,
            quantity: line.quantity,
            pricePerUnit: line.pricePerUnit,
            lineTotal: line.lineTotal,
            discount: line.discount,
            offerId: line.offerId,
            offerName: line.offerName,
            ...(line.variantChanged ? { unitCost: cost, unitCostSource: sql`case when ${cost} is null then null else 'catalog' end` } : {}),
          })
          .where(and(eq(orderProducts.id, line.id!), claimed)),
      );
    } else if (line.change === "added") {
      statements.push(
        db.insert(orderProducts).select(
          db
            .select(
              insertSelectRow(orderProducts, {
                id: sql`${crypto.randomUUID()}`,
                orderId: sql`${orderId}`,
                productId: sql`${line.productId}`,
                productName: sql`${line.productName}`,
                variantId: sql`${line.variantId}`,
                variantLabel: sql`${line.variantLabel}`,
                sku: sql`${line.sku}`,
                quantity: sql`${line.quantity}`,
                pricePerUnit: sql`${line.pricePerUnit}`,
                lineTotal: sql`${line.lineTotal}`,
                status: sql`'fulfilled'`,
                returnedQuantity: sql`0`,
                createdAt: sql`${now}`,
                offerId: sql`${line.offerId}`,
                reward: sql`0`,
                discount: sql`${line.discount}`,
                offerName: sql`${line.offerName}`,
              }) as never,
            )
            .from(sql`(select 1)`)
            .where(claimed),
        ),
      );
    }
  }

  const changedFields: OrderField[] = [...(result.changed ? (["lines"] as const) : []), ...(feeChanged ? (["deliveryFee"] as const) : [])];
  statements.push(
    recordEvent(db, { type: "order.updated", subjectId: orderId, orderId, occurredAt: now, ...author, data: { order: orderSnapshot(orderId), changedFields } }, claimed),
    recordLowStock(db, orderId, now, author),
  );

  let results: unknown[];
  try {
    results = await db.batch(statements as [BatchStatement, ...BatchStatement[]]);
  } catch (error) {
    if (isStockShortfall(error)) return "stock_raced";
    throw error;
  }
  if (((results[0] as { meta?: { changes?: number } }).meta?.changes ?? 0) > 0) return { ok: true, changed: true, changedFields };
  const after = await loadOrder(db, orderId);
  return { ok: false, reason: "closed" in after ? after.closed! : "changed" };
}

/**
 * One item's stock moved by the edit, with its movement: units the order no
 * longer takes go back; units it takes more of come out only while the stock
 * holds them — otherwise the movement has no quantities, its insert fails and
 * the whole edit rolls back.
 */
function stockStatements(db: AppDb, change: StockChange, orderId: string, credit: { id: string; name: string }, now: string, claimed: SQL): BatchStatement[] {
  const { productId, variantId, delta } = change;
  const out = -delta;
  const table = variantId ? sql`product_variants` : sql`products`;
  const id = variantId ?? productId;
  const before = delta < 0 ? sql`(select inventory from ${table} where id = ${id} and inventory >= ${out})` : sql`(select inventory from ${table} where id = ${id})`;
  const after = delta < 0 ? sql`(select inventory - ${out} from ${table} where id = ${id} and inventory >= ${out})` : sql`(select inventory + ${delta} from ${table} where id = ${id})`;
  const movement = db.insert(stockMovements).select(
    db
      .select(
        insertSelectRow(stockMovements, {
          id: sql`${crypto.randomUUID()}`,
          productId: sql`${productId}`,
          variantId: sql`${variantId}`,
          type: sql`${delta < 0 ? "ORDER_DEDUCTED" : "ORDER_CANCELLED"}`,
          delta: sql`${delta}`,
          qtyBefore: before,
          qtyAfter: after,
          reason: sql`${"Order edited"}`,
          reference: sql`${orderId}`,
          createdBy: sql`${credit.id}`,
          createdByName: sql`${credit.name}`,
          createdAt: sql`${now}`,
        }) as never,
      )
      .from(sql`(select 1)`)
      .where(claimed),
  );
  const inventory = variantId
    ? db
        .update(productVariants)
        .set({ inventory: sql`${productVariants.inventory} + ${delta}`, updatedAt: now })
        .where(and(eq(productVariants.id, variantId), claimed, delta < 0 ? sql`${productVariants.inventory} >= ${out}` : undefined))
    : db
        .update(products)
        .set({ inventory: sql`${products.inventory} + ${delta}`, updatedAt: now })
        .where(and(eq(products.id, productId), claimed, delta < 0 ? sql`${products.inventory} >= ${out}` : undefined));
  return [movement, inventory];
}
