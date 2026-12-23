/**
 * What the dashboard's search bar finds as a member types: a few orders,
 * customers and products, with only what a result line shows. `more` says
 * that the matching list page holds others. Each kind is read only when the
 * member may see it, and an order only when it is theirs to see.
 */

import { and, desc, eq, or, sql } from "drizzle-orm";
import type { AppDb } from "../db/client";
import { customers, orders, products, shipments } from "../db/schema";
import type { MediaDelivery } from "../media/delivery";
import type { MediaImage } from "../media/model";
import { firstImage } from "../media/views";
import type { OrderStage } from "../orders/stage";
import { orderStageSql } from "../orders/stage-sql";
import { primaryImageSql, productMatches } from "./products";
import { searchIn } from "./search";

/** How many of each kind are shown. */
export const QUICK_SEARCH_SHOWN = 5;

export interface Found<T> {
  items: T[];
  /** Others match too: the list page shows them all. */
  more: boolean;
}

export interface FoundOrder {
  id: string;
  orderNumber: string;
  customerName: string;
  phone: string;
  stage: OrderStage;
  unansweredCalls: number;
}

export interface FoundCustomer {
  id: string;
  name: string;
  phone: string;
  wilayaId: number | null;
  wilaya: string;
}

export interface FoundProduct {
  id: string;
  name: string;
  sku: string | null;
  status: "DRAFT" | "ACTIVE" | "ARCHIVED";
  image: MediaImage | null;
}

/** Each kind the member may see; one they may not is absent. */
export interface QuickSearchAnswer {
  orders?: Found<FoundOrder>;
  customers?: Found<FoundCustomer>;
  products?: Found<FoundProduct>;
}

export interface QuickSearchReach {
  /** Every order, or only this member's. */
  orders?: { assigneeId?: string };
  customers?: boolean;
  products?: boolean;
}

const found = <T>(rows: T[]): Found<T> => ({ items: rows.slice(0, QUICK_SEARCH_SHOWN), more: rows.length > QUICK_SEARCH_SHOWN });

/** An order by its number, its customer, their phone or its parcel's tracking number, newest first. */
async function findOrders(db: AppDb, typed: string, assigneeId: string | undefined): Promise<Found<FoundOrder>> {
  return found(
    await db
      .select({ id: orders.id, orderNumber: orders.orderNumber, customerName: orders.customerName, phone: orders.phone, stage: orderStageSql(), unansweredCalls: orders.unansweredCalls })
      .from(orders)
      .leftJoin(shipments, eq(shipments.orderId, orders.id))
      .where(and(assigneeId === undefined ? undefined : eq(orders.assigneeId, assigneeId), searchIn(typed, { text: [orders.orderNumber, orders.customerName, shipments.trackingNumber], phones: [orders.phone] })))
      .orderBy(desc(orders.createdAt), desc(orders.id))
      .limit(QUICK_SEARCH_SHOWN + 1)
      .all(),
  );
}

/** A customer by their name, email or either phone, newest first. */
async function findCustomers(db: AppDb, typed: string): Promise<Found<FoundCustomer>> {
  return found(
    await db
      .select({ id: customers.id, name: customers.name, phone: customers.phone, wilayaId: customers.wilayaId, wilaya: customers.wilaya })
      .from(customers)
      .where(searchIn(typed, { text: [customers.name, customers.email], phones: [customers.phone, customers.phone2] }))
      .orderBy(desc(customers.createdAt), desc(customers.id))
      .limit(QUICK_SEARCH_SHOWN + 1)
      .all(),
  );
}

/** A product by its name, handle, SKU or a variant's SKU: those on sale first, then the newest. */
async function findProducts(db: AppDb, typed: string, delivery: MediaDelivery): Promise<Found<FoundProduct>> {
  const rows = await db
    .select({ id: products.id, name: products.name, sku: products.sku, status: products.status, image: primaryImageSql() })
    .from(products)
    .where(productMatches(typed))
    .orderBy(sql`${products.status} <> 'ACTIVE'`, desc(products.createdAt), desc(products.id))
    .limit(QUICK_SEARCH_SHOWN + 1)
    .all();
  return found(rows.map(({ image, ...product }) => ({ ...product, image: firstImage(image, delivery) })));
}

export async function quickSearch(db: AppDb, typed: string, reach: QuickSearchReach, delivery: MediaDelivery): Promise<QuickSearchAnswer> {
  const [foundOrders, foundCustomers, foundProducts] = await Promise.all([
    reach.orders && findOrders(db, typed, reach.orders.assigneeId),
    reach.customers && findCustomers(db, typed),
    reach.products && findProducts(db, typed, delivery),
  ]);
  return { ...(foundOrders && { orders: foundOrders }), ...(foundCustomers && { customers: foundCustomers }), ...(foundProducts && { products: foundProducts }) };
}
