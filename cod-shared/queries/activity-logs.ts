/**
 * The Activity Log, read newest first: by who, by the area of the store, by
 * time and by the name of what was touched. Reading older rows continues
 * from the last one seen (`before`), so rows written meanwhile never shift
 * or repeat a page.
 */

import { and, desc, eq, getTableName, gte, inArray, lt, or, sql } from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import * as t from "../db/schema";
import type { AppDb } from "../db/client";
import { activityEntitiesOf, type ActivityArea, type ActivityEntityType } from "../activity/actions";
import { safeLikeTerm } from "./search";

/** Where what an entity is called today is read: its id, then the words of its name. Null: it has no row, or no name, of its own. */
const NAMED_BY: Record<ActivityEntityType, readonly [id: SQLiteColumn, ...name: SQLiteColumn[]] | null> = {
  order: [t.orders.id, t.orders.orderNumber],
  abandoned_order: [t.abandonedOrders.id, t.abandonedOrders.customerName],
  customer: [t.customers.id, t.customers.name],
  customer_group: [t.customerGroups.id, t.customerGroups.name],
  customer_tag: [t.customerTags.id, t.customerTags.name],
  review: [t.reviews.id, t.reviews.customerName],
  product: [t.products.id, t.products.name],
  stock: [t.products.id, t.products.name],
  product_group: [t.productCategories.id, t.productCategories.name],
  collection: [t.collections.id, t.collections.title],
  offer: [t.offers.id, t.offers.name],
  coupon: [t.coupons.id, t.coupons.code],
  media: null,
  driver: [t.drivers.id, t.drivers.firstName, t.drivers.lastName],
  delivery_company: [t.deliveryCompanies.id, t.deliveryCompanies.name],
  shipping_profile: [t.shippingProfiles.id, t.shippingProfiles.name],
  cost: [t.costs.id, t.costs.name],
  exchange_rate: [t.exchangeRates.id, t.exchangeRates.currency],
  ads_connection: [t.marketingConnections.id, t.marketingConnections.label],
  ad_account: [t.marketingAccounts.accountId, t.marketingAccounts.name],
  store: null,
  store_page: [t.storePages.id, t.storePages.slug],
  menu: [t.storeMenus.id, t.storeMenus.title],
  landing_page: [t.landingPages.id, t.landingPages.name],
  user: [t.users.id, t.users.name],
  app: null,
  extension: null,
  event_consumer: [t.eventConsumers.id, t.eventConsumers.name],
  event_delivery: null,
  tool: null,
  oauthClient: null,
};

const nameQuery = ([id, ...name]: readonly [SQLiteColumn, ...SQLiteColumn[]]) => {
  const table = getTableName(id.table);
  return `(select ${name.map((column) => `${table}.${column.name}`).join(" || ' ' || ")} from ${table} where ${table}.${id.name} = activity_logs.entity_id)`;
};

/** What the row's entity is called today; null once it is gone. */
const nameToday = sql.raw(`case activity_logs.entity_type ${Object.entries(NAMED_BY).flatMap(([type, columns]) => (columns ? [`when '${type}' then ${nameQuery(columns)}`] : [])).join(" ")} end`);

export interface ActivityLogFilters {
  actorId?: string;
  area?: ActivityArea;
  entityType?: string;
  /** Words of the entity's name: an order number, a customer, a product. */
  search?: string;
  /** From this moment on. */
  from?: string;
  /** Up to this moment, not included. */
  to?: string;
  /** Continues after this row: the `next` of the page before. */
  before?: ActivityCursor;
  limit?: number;
  offset?: number;
}

export interface ActivityCursor {
  createdAt: string;
  id: string;
}

const { activityLogs } = t;
const PAGE = 50;

export async function listActivityLogs(db: AppDb, filters: ActivityLogFilters = {}) {
  const { actorId, area, entityType, before, from, to, limit = PAGE, offset = 0 } = filters;
  const search = filters.search?.trim();
  const newestFirst = [desc(activityLogs.createdAt), desc(activityLogs.id)];

  const common = and(
    actorId ? eq(activityLogs.actorId, actorId) : undefined,
    entityType ? eq(activityLogs.entityType, entityType) : undefined,
    from ? gte(activityLogs.createdAt, from) : undefined,
    to ? lt(activityLogs.createdAt, to) : undefined,
    before && sql`(${activityLogs.createdAt}, ${activityLogs.id}) < (${before.createdAt}, ${before.id})`,
    search ? sql`coalesce(${activityLogs.entityLabel}, ${nameToday}) like ${`%${safeLikeTerm(search)}%`}` : undefined,
  );

  /* An area is a few entity types, each in its own index order: the newest of each, then the newest of those. Not a UNION: D1 takes five terms at most. */
  const newestOf = (type: ActivityEntityType) =>
    inArray(activityLogs.id, db.select({ id: activityLogs.id }).from(activityLogs).where(and(eq(activityLogs.entityType, type), common)).orderBy(...newestFirst).limit(offset + limit + 1));
  const where = area ? or(...activityEntitiesOf(area).map(newestOf)) : common;

  const found = await db
    .select({
      id: activityLogs.id,
      actorId: activityLogs.actorId,
      actorName: activityLogs.actorName,
      actorRole: activityLogs.actorRole,
      action: activityLogs.action,
      entityType: activityLogs.entityType,
      entityId: activityLogs.entityId,
      entityLabel: activityLogs.entityLabel,
      nameToday: sql<string | null>`${nameToday}`,
      metadata: activityLogs.metadata,
      createdAt: activityLogs.createdAt,
    })
    .from(activityLogs)
    .where(where)
    .orderBy(...newestFirst)
    .limit(limit + 1)
    .offset(offset)
    .all();

  const rows = found.slice(0, limit).map(({ nameToday: name, ...row }) => ({ ...row, entityLabel: row.entityLabel ?? name, entityExists: name !== null }));
  const last = rows.at(-1);
  return { rows, next: found.length > limit && last ? { createdAt: last.createdAt, id: last.id } : null };
}
