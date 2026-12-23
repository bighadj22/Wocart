/**
 * Customers Queries
 *
 * deleteCustomer stays in cod-server because it raises BusinessLogicError.
 */

import { eq, and, or, asc, desc, count, exists, inArray, isNull, notExists, sql, getTableColumns } from "drizzle-orm";
import {
  customers,
  orders,
  customerGroups,
  customerGroupMembers,
  customerTags,
  customerTagAssignments,
  wilayas,
  communes,
  shipments,
} from "../db/schema";
import type { AppDb } from "../db/client";
import type { CustomerSort } from "../customers/sorts";
import { searchIn } from "./search";
import { orderStageSql } from "../orders/stage-sql";
import { deliveryRecordOf } from "../orders/delivery-record";
import { customersStageCounts, customerStageCounts, deliveryRecordsOf, riskyCustomers } from "./delivery-records";

/**
 * A customer's totals, read from their orders — never stored, so they cannot
 * drift from them (Customers context: Orders, Spent, Last Order):
 *   totalOrders — every order they placed;
 *   totalSpent  — the goods of their delivered orders, net of the units they
 *                 refused at the door (a line's total is already net of its
 *                 coupon share);
 *   lastOrderAt — when they placed their newest order.
 */
export const customerTotals = {
  totalOrders: sql<number>`(select count(*) from orders o where o.customer_id = "customers"."id")`.mapWith(Number),
  totalSpent: sql<number>`(select coalesce(sum(op.line_total * (op.quantity - op.returned_quantity) / op.quantity), 0)
    from order_products op
    join orders o on o.id = op.order_id
    join shipments s on s.order_id = o.id
    where o.customer_id = "customers"."id" and s.delivered_at is not null and op.quantity > 0)`.mapWith(Number),
  lastOrderAt: sql<string | null>`(select max(o.created_at) from orders o where o.customer_id = "customers"."id")`,
};

/** A customer as every read answers it: the row and its totals. */
export const customerColumns = { ...getTableColumns(customers), ...customerTotals };

export interface CustomerFilters {
  wilayaId?: number;
  groupId?: string;
  /** Only customers outside this group. */
  exceptGroupId?: string;
  tagId?: string;
  /** Only customers without this tag. */
  exceptTagId?: string;
  /** A name, an email, or either phone however it is typed. */
  search?: string;
  /** Only customers who send back too many parcels (`isRiskyRecord`). */
  risky?: boolean;
}

export interface CustomerPage {
  /** The newest customers first unless asked otherwise. */
  sort?: CustomerSort;
  direction?: "asc" | "desc";
  limit?: number;
  offset?: number;
  /** Only who joined before this customer: the next page, newest first, whoever joins or leaves meanwhile. */
  before?: { createdAt: string; id: string };
}

export interface CreateCustomerData {
  name: string;
  phone: string;
  phone2?: string;
  email?: string;
  wilayaId: number;
  communeId?: string;
  address?: string;
}

export interface UpdateCustomerData {
  name?: string;
  phone?: string;
  phone2?: string | null;
  email?: string | null;
  wilayaId?: number;
  communeId?: string | null;
  address?: string | null;
}

/** The listed customer's place in this group, for `exists` and `notExists`. */
const groupMembership = (db: AppDb, groupId: string) =>
  db
    .select({ one: sql`1` })
    .from(customerGroupMembers)
    .where(and(eq(customerGroupMembers.customerId, customers.id), eq(customerGroupMembers.groupId, groupId)));

/** The listed customer's assignment of this tag, for `exists` and `notExists`. */
const tagAssignment = (db: AppDb, tagId: string) =>
  db
    .select({ one: sql`1` })
    .from(customerTagAssignments)
    .where(and(eq(customerTagAssignments.customerId, customers.id), eq(customerTagAssignments.tagId, tagId)));

function matching(db: AppDb, filters: CustomerFilters) {
  return and(
    filters.wilayaId ? eq(customers.wilayaId, filters.wilayaId) : undefined,
    searchIn(filters.search, { text: [customers.name, customers.email], phones: [customers.phone, customers.phone2] }),
    filters.groupId ? exists(groupMembership(db, filters.groupId)) : undefined,
    filters.exceptGroupId ? notExists(groupMembership(db, filters.exceptGroupId)) : undefined,
    filters.tagId ? exists(tagAssignment(db, filters.tagId)) : undefined,
    filters.exceptTagId ? notExists(tagAssignment(db, filters.exceptTagId)) : undefined,
    filters.risky ? inArray(customers.id, riskyCustomers(db)) : undefined,
  );
}

const SORTED_BY = {
  created: customers.createdAt,
  name: sql`${customers.name} collate nocase`,
  orders: customerTotals.totalOrders,
  spent: customerTotals.totalSpent,
} as const;

/** Newest first unless asked otherwise; the id settles a tie, so a page never repeats or skips a customer. */
function inOrder({ sort = "created", direction = "desc" }: CustomerPage) {
  const by = direction === "asc" ? asc : desc;
  return [by(SORTED_BY[sort]), by(customers.id)];
}

/**
 * One page of the customers, each with their totals and how their deliveries
 * went. The page is found first, by its ids alone: the totals are then read
 * for its customers only, never for the whole store.
 */
export async function getAllCustomers(db: AppDb, filters: CustomerFilters & CustomerPage = {}) {
  const page = await db
    .select({ id: customers.id })
    .from(customers)
    .where(and(matching(db, filters), filters.before && sql`(${customers.createdAt}, ${customers.id}) < (${filters.before.createdAt}, ${filters.before.id})`))
    .orderBy(...inOrder(filters))
    .limit(filters.limit || 50)
    .offset(filters.offset || 0)
    .all();
  if (page.length === 0) return [];

  const ids = page.map((row) => row.id);
  const [rows, stages] = await db.batch([
    db.select(customerColumns).from(customers).where(sql`${customers.id} in (select value from json_each(${JSON.stringify(ids)}))`),
    customersStageCounts(db, ids),
  ]);
  const byId = new Map(rows.map((row) => [row.id, row]));
  const records = deliveryRecordsOf(stages);
  return ids.flatMap((id) => {
    const customer = byId.get(id);
    return customer ? [{ ...customer, deliveryRecord: records.get(id) ?? deliveryRecordOf([]) }] : [];
  });
}

/** How many customers the filters leave, on every page together. */
export async function countCustomers(db: AppDb, filters: CustomerFilters = {}): Promise<number> {
  const row = await db.select({ total: count() }).from(customers).where(matching(db, filters)).get();
  return row?.total ?? 0;
}

export async function getCustomerById(db: AppDb, customerId: string) {
  const customer = await db
    .select(customerColumns)
    .from(customers)
    .where(eq(customers.id, customerId))
    .get();

  if (!customer) {
    return null;
  }

  const [recentOrders, stages] = await db.batch([
    db.select().from(orders).where(eq(orders.customerId, customerId)).orderBy(desc(orders.createdAt)).limit(10),
    customerStageCounts(db, customerId),
  ]);

  return {
    ...customer,
    recentOrders,
    /** How their orders went: delivered, and returned (coming back or back). */
    deliveryRecord: deliveryRecordOf(stages),
  };
}

/** Only what a customer is called; nothing when there is no such customer. */
export const customerNamed = (db: AppDb, customerId: string) => db.select({ name: customers.name }).from(customers).where(eq(customers.id, customerId)).get();

export async function getCustomerByPhone(db: AppDb, phone: string) {
  return await db
    .select()
    .from(customers)
    .where(eq(customers.phone, phone))
    .get();
}

/**
 * The customer an order the merchant enters belongs to: the one chosen, else
 * the one who already has this phone — a phone is one customer, as the
 * storefront checkout links it — else a new customer, created here. The
 * order's email becomes the customer's only when they have none yet.
 */
export async function orderCustomerId(
  db: AppDb,
  data: { customerId: string; name: string; phone: string; email?: string | null; wilayaId: number; communeId?: string | null; address?: string | null; now: string },
): Promise<string> {
  const known = await db
    .select({ id: customers.id })
    .from(customers)
    .where(or(eq(customers.id, data.customerId), eq(customers.phone, data.phone)))
    .all();
  const chosen = known.find((row) => row.id === data.customerId) ?? known[0];
  if (chosen) {
    if (data.email) await fillCustomerEmail(db, chosen.id, data.email);
    return chosen.id;
  }

  const [wilayaRow, communeRow] = await Promise.all([
    db.select({ nameAr: wilayas.nameAr }).from(wilayas).where(eq(wilayas.id, data.wilayaId)).get(),
    data.communeId
      ? db.select({ nameAr: communes.nameAr }).from(communes).where(eq(communes.id, data.communeId)).get()
      : Promise.resolve(null),
  ]);
  const [created] = await db
    .insert(customers)
    .values({
      id: data.customerId,
      name: data.name,
      phone: data.phone,
      phone2: null,
      email: data.email ?? null,
      wilayaId: data.wilayaId,
      communeId: data.communeId ?? null,
      wilaya: wilayaRow?.nameAr ?? String(data.wilayaId),
      commune: communeRow?.nameAr ?? null,
      address: data.address ?? null,
      createdAt: data.now,
    })
    .onConflictDoNothing({ target: customers.phone })
    .returning({ id: customers.id });
  if (created) return created.id;
  const raced = await db.select({ id: customers.id }).from(customers).where(eq(customers.phone, data.phone)).get();
  if (data.email) await fillCustomerEmail(db, raced!.id, data.email);
  return raced!.id;
}

/** An order's email given to its customer, only if they have none: a later order never overwrites it. */
export async function fillCustomerEmail(db: AppDb, customerId: string, email: string) {
  await db.update(customers).set({ email }).where(and(eq(customers.id, customerId), isNull(customers.email)));
}

export async function createCustomer(db: AppDb, customerData: CreateCustomerData) {
  const now = new Date().toISOString();
  const customerId = crypto.randomUUID();

  const wilayaRow = await db
    .select({ nameAr: wilayas.nameAr })
    .from(wilayas)
    .where(eq(wilayas.id, customerData.wilayaId))
    .get();

  let communeName: string | null = null;
  if (customerData.communeId) {
    const communeRow = await db
      .select({ nameAr: communes.nameAr })
      .from(communes)
      .where(eq(communes.id, customerData.communeId))
      .get();
    communeName = communeRow?.nameAr ?? null;
  }

  const newCustomer = {
    id: customerId,
    name: customerData.name,
    phone: customerData.phone,
    phone2: customerData.phone2 || null,
    email: customerData.email ?? null,
    wilayaId: customerData.wilayaId,
    communeId: customerData.communeId ?? null,
    wilaya: wilayaRow?.nameAr ?? String(customerData.wilayaId),
    commune: communeName,
    address: customerData.address || null,
    createdAt: now,
  };

  await db.insert(customers).values(newCustomer);

  return getCustomerById(db, customerId);
}

export async function updateCustomer(
  db: AppDb,
  customerId: string,
  updates: UpdateCustomerData,
) {
  const updateData: Record<string, unknown> = { ...updates };

  if (updates.wilayaId !== undefined) {
    const wilayaRow = await db
      .select({ nameAr: wilayas.nameAr })
      .from(wilayas)
      .where(eq(wilayas.id, updates.wilayaId))
      .get();
    updateData.wilaya = wilayaRow?.nameAr ?? String(updates.wilayaId);
  }

  if (updates.communeId !== undefined) {
    if (updates.communeId === null) {
      updateData.commune = null;
    } else {
      const communeRow = await db
        .select({ nameAr: communes.nameAr })
        .from(communes)
        .where(eq(communes.id, updates.communeId))
        .get();
      updateData.commune = communeRow?.nameAr ?? null;
    }
  }

  await db.update(customers).set(updateData).where(eq(customers.id, customerId));
  return getCustomerById(db, customerId);
}

/** `assigneeId`: only the orders with that team member — for a member who sees only their own. */
export async function getOrdersByCustomerId(db: AppDb, customerId: string, assigneeId?: string) {
  const customerOrders = await db
    .select({
      id: orders.id,
      orderNumber: orders.orderNumber,
      status: orders.status,
      price: orders.price,
      createdAt: orders.createdAt,
      wilayaId: orders.wilayaId,
      communeId: orders.communeId,
      wilayaName: wilayas.nameAr,
      communeName: communes.nameAr,
      stage: orderStageSql(),
      unansweredCalls: orders.unansweredCalls,
    })
    .from(orders)
    .leftJoin(wilayas, eq(orders.wilayaId, wilayas.id))
    .leftJoin(communes, eq(orders.communeId, communes.id))
    .leftJoin(shipments, eq(shipments.orderId, orders.id))
    .where(assigneeId === undefined ? eq(orders.customerId, customerId) : and(eq(orders.customerId, customerId), eq(orders.assigneeId, assigneeId)))
    .orderBy(desc(orders.createdAt))
    .all();

  return customerOrders.map((order) => ({ ...order, wilaya: order.wilayaName, commune: order.communeName }));
}

export async function getCustomerGroupMemberships(db: AppDb, customerId: string) {
  return await db
    .select({
      id: customerGroups.id,
      name: customerGroups.name,
      color: customerGroups.color,
      description: customerGroups.description,
      memberCount: customerGroups.memberCount,
      createdAt: customerGroups.createdAt,
      updatedAt: customerGroups.updatedAt,
      assignedAt: customerGroupMembers.assignedAt,
    })
    .from(customerGroupMembers)
    .innerJoin(customerGroups, eq(customerGroups.id, customerGroupMembers.groupId))
    .where(eq(customerGroupMembers.customerId, customerId))
    .all();
}

export async function getCustomerTagMemberships(db: AppDb, customerId: string) {
  return await db
    .select({
      id: customerTags.id,
      name: customerTags.name,
      color: customerTags.color,
      assignmentCount: customerTags.assignmentCount,
      createdAt: customerTags.createdAt,
      updatedAt: customerTags.updatedAt,
      assignedAt: customerTagAssignments.assignedAt,
    })
    .from(customerTagAssignments)
    .innerJoin(customerTags, eq(customerTags.id, customerTagAssignments.tagId))
    .where(eq(customerTagAssignments.customerId, customerId))
    .all();
}
