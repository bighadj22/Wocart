/**
 * Abandoned checkouts, the storefront's side: what a shopper typed is kept,
 * closed by the order it becomes, and called abandoned once they stop. What
 * the store does about it is `checkout-recovery.ts`.
 */

import type { CapturedTouches } from "../attribution/model";
import { eq, and, lt, sql, inArray, isNull } from "drizzle-orm";
import { abandonedOrders, pendingOrders, wilayas, communes, products, productVariants } from "../db/schema";
import type { AppDb } from "../db/client";
import { chunkIds } from "./d1-limits";
import { variantSelection } from "./catalog-snapshot";
import { variantLabel } from "../i18n/translations";
import { toLocalAlgerianMobile } from "../lib/phone";
import { recordEventForEach } from "../events/record";
import { checkoutSnapshot } from "../events/snapshots";

/** The first order the checkout's phone placed after it, other than the one it became. */
export const orderedSinceFrom = sql`from orders o join customers c on c.id = o.customer_id
  where c.phone = ${abandonedOrders.phone} and o.created_at > ${abandonedOrders.createdAt} and o.id is not ${abandonedOrders.convertedOrderId}`;

/** A checkout the same phone started later: the shopper is followed up once, from the latest. One that became an order is `orderedSinceFrom`'s. */
export const leftAgainFrom = sql`from abandoned_orders later
  where later.phone = ${abandonedOrders.phone} and later.status <> 'converted'
    and (later.created_at > ${abandonedOrders.createdAt} or (later.created_at = ${abandonedOrders.createdAt} and later.id > ${abandonedOrders.id}))`;

/** One line of an abandoned basket, as the storefront captured it. */
export interface AbandonedItem {
  productId: string;
  productName: string;
  variantId?: string | null;
  variantLabel?: string | null;
  quantity: number;
  unitPrice: number;
}

export interface UpsertAbandonedOrderData {
  sessionId: string;
  customerName: string;
  phone: string;
  wilayaId?: number;
  communeId?: string;
  wilayaName?: string;
  communeName?: string;
  productId?: string;
  productName?: string;
  variantId?: string;
  variantLabel?: string;
  price?: number;
  /**
   * The whole basket, when the shopper abandoned a cart checkout. Absent for a
   * single-product checkout, which keeps using the flat fields above.
   */
  items?: AbandonedItem[];
  deliveryType?: (typeof abandonedOrders.$inferSelect)["deliveryType"];
  fbc?: string;
  fbp?: string;
  /** The visit's touches, already read by `parseCapturedTouches`. A save without them keeps the ones stored. */
  attribution?: CapturedTouches | null;
  ipAddress?: string;
  userAgent?: string;
}

/** The columns a record stores for what was in the checkout. */
export interface AbandonedProductColumns {
  productId: string | null;
  productName: string | null;
  variantId: string | null;
  variantLabel: string | null;
  price: number | null;
  itemsJson: string | null;
  itemCount: number | null;
}

/**
 * Flatten what the shopper was buying into the columns the record stores.
 *
 * Pure, and deliberately the only place the two shapes meet.
 *
 * With no basket this returns the caller's flat fields untouched, so a
 * single-product checkout is stored exactly as it was before carts existed.
 *
 * With a basket, the flat columns are filled from the FIRST line. That is not
 * cosmetic: the dashboard's product column, the customer search and the
 * lost-revenue sum all read those columns, and filling them is what let this
 * change ship without rewriting any of them. `price` follows its documented
 * meaning — cart value at abandonment — so for a basket it is the subtotal,
 * not one line's unit price.
 */
export function deriveAbandonedProductColumns(
  data: Pick<
    UpsertAbandonedOrderData,
    "items" | "productId" | "productName" | "variantId" | "variantLabel" | "price"
  >,
): AbandonedProductColumns {
  const items = data.items;

  if (!items || items.length === 0) {
    return {
      productId: data.productId ?? null,
      productName: data.productName ?? null,
      variantId: data.variantId ?? null,
      variantLabel: data.variantLabel ?? null,
      price: data.price ?? null,
      itemsJson: null,
      itemCount: null,
    };
  }

  const first = items[0];
  const subtotal = items.reduce((total, item) => total + item.unitPrice * item.quantity, 0);

  return {
    productId: first.productId,
    productName: first.productName,
    variantId: first.variantId ?? null,
    variantLabel: first.variantLabel ?? null,
    price: subtotal,
    itemsJson: JSON.stringify(items),
    itemCount: items.length,
  };
}

/**
 * Read a stored basket back.
 *
 * Anything unreadable resolves to "no basket" rather than throwing: a record
 * written by a future shape, or hand-edited, must still list in the dashboard
 * with its flat product column intact.
 */
export function parseAbandonedItems(raw: string | null | undefined): AbandonedItem[] | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return null;
    const items = parsed.filter(
      (entry): entry is AbandonedItem =>
        typeof entry === "object" &&
        entry !== null &&
        typeof (entry as AbandonedItem).productId === "string" &&
        typeof (entry as AbandonedItem).productName === "string" &&
        Number.isFinite((entry as AbandonedItem).quantity) &&
        Number.isFinite((entry as AbandonedItem).unitPrice),
    );
    return items.length > 0 ? items : null;
  } catch {
    return null;
  }
}

/** The catalog's own names: each product's name and each variant's label, in the store's primary language. */
export interface CatalogNames {
  products: ReadonlyMap<string, string>;
  variants: ReadonlyMap<string, string>;
}

/**
 * What the shopper was buying, named by the catalog — as an order line is —
 * so the merchant follows up in the store's language whatever language the
 * shopper browsed in. Anything the catalog cannot name — a product or variant
 * it no longer has, a label sent without a variant — keeps the storefront's
 * text: this is a lead to follow up, so nothing the shopper chose is dropped.
 */
export function withCatalogNames<T extends Pick<UpsertAbandonedOrderData, "items" | "productId" | "productName" | "variantId" | "variantLabel">>(
  data: T,
  catalog: CatalogNames,
): T {
  const name = (productId: string | undefined, fallback: string | undefined) =>
    (productId === undefined ? undefined : catalog.products.get(productId)) ?? fallback;
  const label = (variantId: string | null | undefined, fallback: string | null | undefined) =>
    (variantId ? catalog.variants.get(variantId) : undefined) ?? fallback;
  return {
    ...data,
    ...(data.productId === undefined ? {} : { productName: name(data.productId, data.productName) }),
    ...(data.variantId === undefined ? {} : { variantLabel: label(data.variantId, data.variantLabel) ?? undefined }),
    ...(data.items === undefined
      ? {}
      : {
          items: data.items.map((item) => ({
            ...item,
            productName: name(item.productId, item.productName)!,
            variantLabel: label(item.variantId, item.variantLabel),
          })),
        }),
  };
}

/** The catalog names for the products and variants a checkout mentions. */
async function loadCatalogNames(
  db: AppDb,
  data: Pick<UpsertAbandonedOrderData, "items" | "productId" | "variantId">,
): Promise<CatalogNames> {
  const productIds = [...new Set([data.productId, ...(data.items ?? []).map((item) => item.productId)])].filter(
    (id): id is string => !!id,
  );
  const variantIds = [...new Set([data.variantId, ...(data.items ?? []).map((item) => item.variantId)])].filter(
    (id): id is string => !!id,
  );
  const [productRows, variantRows] = await Promise.all([
    Promise.all(
      chunkIds(productIds).map((chunk) =>
        db.select({ id: products.id, name: products.name }).from(products).where(inArray(products.id, chunk)).all(),
      ),
    ),
    Promise.all(
      chunkIds(variantIds).map((chunk) =>
        db
          .select({ id: productVariants.id, variations: productVariants.variations })
          .from(productVariants)
          .where(inArray(productVariants.id, chunk))
          .all(),
      ),
    ),
  ]);
  return {
    products: new Map(productRows.flat().map((row) => [row.id, row.name])),
    variants: new Map(variantRows.flat().map((row) => [row.id, variantLabel(variantSelection(row))])),
  };
}

export async function upsertAbandonedOrder(
  db: AppDb,
  data: UpsertAbandonedOrderData
): Promise<string> {
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  const product = deriveAbandonedProductColumns(withCatalogNames(data, await loadCatalogNames(db, data)));
  const attributionJson = data.attribution ? JSON.stringify(data.attribution) : null;
  const phone = toLocalAlgerianMobile(data.phone) ?? data.phone.trim();

  await db
    .insert(abandonedOrders)
    .values({
      id,
      sessionId: data.sessionId,
      customerName: data.customerName,
      phone,
      wilayaId: data.wilayaId ?? null,
      communeId: data.communeId ?? null,
      wilayaName: data.wilayaName ?? null,
      communeName: data.communeName ?? null,
      ...product,
      deliveryType: data.deliveryType ?? null,
      fbc: data.fbc ?? null,
      fbp: data.fbp ?? null,
      ipAddress: data.ipAddress ?? null,
      userAgent: data.userAgent ?? null,
      status: "pending",
      createdAt: now,
      updatedAt: now,
      attributionJson,
    })
    .onConflictDoUpdate({
      target: abandonedOrders.sessionId,
      set: {
        customerName: data.customerName,
        phone,
        wilayaId: data.wilayaId ?? null,
        communeId: data.communeId ?? null,
        wilayaName: data.wilayaName ?? null,
        communeName: data.communeName ?? null,
        ...product,
        deliveryType: data.deliveryType ?? null,
        fbc: data.fbc ?? null,
        fbp: data.fbp ?? null,
        ipAddress: data.ipAddress ?? null,
        userAgent: data.userAgent ?? null,
        updatedAt: now,
        ...(attributionJson ? { attributionJson } : {}),
      },
    });

  // Return the id of the upserted row
  const row = await db
    .select({ id: abandonedOrders.id })
    .from(abandonedOrders)
    .where(eq(abandonedOrders.sessionId, data.sessionId))
    .limit(1)
    .then((r) => r[0]);

  return row?.id ?? id;
}

/**
 * The abandoned checkout a tab recorded, closed by the order it became: a
 * statement for the order's own batch (`createStoreOrder`), so the order and
 * the closing are written together or not at all, whether or not the
 * thank-you page ever loads. A checkout already converted is left as it is;
 * a session that recorded nothing changes nothing.
 */
export function abandonedCheckoutConverted(db: AppDb, sessionId: string, order: { id: string; orderNumber: string }, now: string) {
  return db
    .update(abandonedOrders)
    .set({ status: "converted", convertedOrderId: order.id, convertedOrderNumber: order.orderNumber, updatedAt: now })
    .where(and(eq(abandonedOrders.sessionId, sessionId), sql`${abandonedOrders.status} != 'converted'`));
}

export async function markAbandonedOrderConverted(
  db: AppDb,
  sessionId: string,
  orderId: string,
  orderNumber: string
): Promise<void> {
  const now = new Date().toISOString();
  await db
    .update(abandonedOrders)
    .set({
      status: "converted",
      convertedOrderId: sql`(SELECT id FROM orders WHERE id = ${orderId})`,
      convertedOrderNumber: sql`(SELECT order_number FROM orders WHERE id = ${orderId})`,
      updatedAt: now,
    })
    .where(
      and(
        eq(abandonedOrders.sessionId, sessionId),
        // Idempotent: don't re-update if already converted
        sql`${abandonedOrders.status} != 'converted'`
      )
    );
}

/** How long a checkout waits, untouched, before it counts as abandoned. */
export const ABANDONED_AFTER_MINUTES = 30;

/** The shopper is on the payment page: they have not left yet. */
const notWaitingForPayment = sql`not exists (select 1 from ${pendingOrders} where ${pendingOrders.state} = 'waiting' and ${pendingOrders.checkoutSession} = ${abandonedOrders.sessionId})`;

/**
 * Calls abandoned every checkout its shopper left untouched for
 * `ABANDONED_AFTER_MINUTES`, at the moment they last typed. Answers how many.
 * The second statement dates the ones a server older than `abandoned_at`
 * swept while the store was being updated.
 */
export async function sweepPendingToAbandoned(db: AppDb, now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - ABANDONED_AFTER_MINUTES * 60_000).toISOString();
  const at = now.toISOString();
  const [swept] = await db.batch([
    db
      .update(abandonedOrders)
      .set({ status: "abandoned", abandonedAt: sql`${abandonedOrders.updatedAt}`, updatedAt: at })
      .where(and(eq(abandonedOrders.status, "pending"), lt(abandonedOrders.updatedAt, cutoff), notWaitingForPayment))
      .returning({ id: abandonedOrders.id }),
    recordEventForEach(
      db,
      {
        type: "checkout.abandoned",
        subjectId: sql`${abandonedOrders.id}`,
        orderId: null,
        occurredAt: sql`${abandonedOrders.abandonedAt}`,
        actor: { kind: "system", id: null, name: null },
        origin: "schedule",
        data: { checkout: checkoutSnapshot(sql`${abandonedOrders.id}`) },
      },
      sql`${abandonedOrders}`,
      sql`${abandonedOrders.status} = 'abandoned' and ${abandonedOrders.updatedAt} = ${at} and not exists (select 1 ${orderedSinceFrom})`,
    ),
    db
      .update(abandonedOrders)
      .set({ abandonedAt: sql`${abandonedOrders.createdAt}` })
      .where(and(inArray(abandonedOrders.status, ["abandoned", "contacted"]), isNull(abandonedOrders.abandonedAt))),
  ]);
  return swept.length;
}
