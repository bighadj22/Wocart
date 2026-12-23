/**
 * Winning back abandoned checkouts: the store's side of
 * `abandoned-orders.ts`. A checkout counts here once it was abandoned
 * (`abandoned_at`); one that went straight to its order is an ordinary order
 * and is never listed or counted.
 *
 * A checkout is recovered when it became an order: its shopper came back to
 * it, or a member made the order from it (`checkoutRecovery`). An order the
 * same phone placed another way does not recover it, but the shopper no
 * longer needs a call: it leaves the ones to contact, and says which order.
 * A shopper who left several is there to contact once, with the latest.
 */

import { and, asc, desc, eq, inArray, isNotNull, isNull, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { capturedAttributionRow } from "../attribution/resolve";
import { parseCapturedTouches } from "../attribution/touch";
import type { AppDb } from "../db/client";
import { abandonedOrders, orders, userScopes, users } from "../db/schema";
import { SCOPES } from "../rbac/scopes";
import { leftAgainFrom, orderedSinceFrom, parseAbandonedItems } from "./abandoned-orders";
import { safeLikeTerm, searchIn } from "./search";

export const RECOVERY_VIEWS = ["to_contact", "contacted", "recovered", "lost", "all"] as const;
export type RecoveryView = (typeof RECOVERY_VIEWS)[number];

export const CONTACT_CHANNELS = ["call", "whatsapp"] as const;
export type ContactChannel = (typeof CONTACT_CHANNELS)[number];

export type CheckoutStatus = (typeof abandonedOrders.$inferSelect)["status"];

/** How many days back the recovered orders are totalled. */
export const RECOVERED_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

const wasAbandoned = isNotNull(abandonedOrders.abandonedAt);

const VIEW: Record<RecoveryView, SQL> = {
  to_contact: and(wasAbandoned, eq(abandonedOrders.status, "abandoned"), sql`not exists (select 1 ${orderedSinceFrom})`, sql`not exists (select 1 ${leftAgainFrom})`)!,
  contacted: and(wasAbandoned, eq(abandonedOrders.status, "contacted"))!,
  recovered: and(wasAbandoned, eq(abandonedOrders.status, "converted"))!,
  lost: and(wasAbandoned, eq(abandonedOrders.status, "lost"))!,
  all: wasAbandoned,
};

export interface RecoveryFilters {
  view?: RecoveryView;
  /** One status exactly; `pending` is the only way to see the checkouts still being filled in. */
  status?: CheckoutStatus;
  /** A name, a phone or a product. */
  search?: string;
  /** With this member, or with nobody (null). */
  assigneeId?: string | null;
  limit?: number;
  offset?: number;
}

function matching({ view = "all", status, search, assigneeId }: RecoveryFilters): SQL {
  const typed = search?.trim();
  return and(
    status === "pending" ? eq(abandonedOrders.status, "pending") : VIEW[view],
    status && status !== "pending" ? eq(abandonedOrders.status, status) : undefined,
    assigneeId === undefined ? undefined : assigneeId === null ? isNull(abandonedOrders.assigneeId) : eq(abandonedOrders.assigneeId, assigneeId),
    typed
      ? or(
          searchIn(typed, { text: [abandonedOrders.customerName, abandonedOrders.productName], phones: [abandonedOrders.phone] }),
          sql`exists (select 1 from json_each(${abandonedOrders.itemsJson}) line where json_extract(line.value, '$.productName') like ${`%${safeLikeTerm(typed)}%`})`,
        )
      : undefined,
  )!;
}

const assignee = alias(users, "assignee");
const contactedBy = alias(users, "contacted_by");

/** Each computed column has its own name: a batch hands rows back by column name, and two alike would become one. */
function checkouts(db: AppDb) {
  return db
    .select({
      row: abandonedOrders,
      assigneeName: sql<string | null>`${assignee.name}`.as("assignee_name"),
      lastRecoveryByName: sql<string | null>`${contactedBy.name}`.as("last_recovery_by_name"),
      orderedSince: sql<string | null>`(select json_object('id', o.id, 'orderNumber', o.order_number) ${orderedSinceFrom} order by o.created_at limit 1)`.as("ordered_since"),
      leftAgain: sql<number>`exists (select 1 ${leftAgainFrom})`.as("left_again"),
    })
    .from(abandonedOrders)
    .leftJoin(assignee, eq(assignee.id, abandonedOrders.assigneeId))
    .leftJoin(contactedBy, eq(contactedBy.id, abandonedOrders.lastRecoveryBy));
}

type Selected = Awaited<ReturnType<ReturnType<typeof checkouts>["all"]>>[number];

/** A checkout as the API answers it: its basket read, its visit's raw touches left out. */
function shown({ row: { itemsJson, attributionJson: _touches, ...row }, assigneeName, lastRecoveryByName, orderedSince, leftAgain }: Selected) {
  return {
    ...row,
    items: parseAbandonedItems(itemsJson),
    assigneeName,
    lastRecoveryByName,
    orderedSince: orderedSince ? (JSON.parse(orderedSince) as { id: string; orderNumber: string }) : null,
    leftAgain: Boolean(leftAgain),
  };
}

export type RecoverableCheckout = ReturnType<typeof shown>;

export async function listCheckouts(db: AppDb, filters: RecoveryFilters = {}): Promise<{ rows: RecoverableCheckout[]; total: number }> {
  const where = matching(filters);
  const newest = filters.status === "pending" ? abandonedOrders.createdAt : abandonedOrders.abandonedAt;
  const [rows, counted] = await db.batch([
    checkouts(db).where(where).orderBy(desc(newest), desc(abandonedOrders.id)).limit(filters.limit ?? 50).offset(filters.offset ?? 0),
    db.select({ count: sql<number>`count(*)` }).from(abandonedOrders).where(where),
  ]);
  return { rows: rows.map(shown), total: Number(counted[0]?.count ?? 0) };
}

export async function getCheckout(db: AppDb, id: string): Promise<RecoverableCheckout | null> {
  const row = await checkouts(db).where(eq(abandonedOrders.id, id)).get();
  return row ? shown(row) : null;
}

/** How many checkouts each view holds, how many shoppers may still finish theirs, and what the ones recovered lately came to: the orders' own prices, cancelled ones left out. */
export async function recoveryStats(db: AppDb, now = new Date()) {
  const held = (view: RecoveryView) => sql<number>`count(case when ${VIEW[view]} then 1 end)`.as(view);
  const since = new Date(now.getTime() - RECOVERED_DAYS * DAY_MS).toISOString();
  const [views, lately, ordering] = await db.batch([
    db
      .select({ to_contact: held("to_contact"), contacted: held("contacted"), recovered: held("recovered"), lost: held("lost"), all: held("all") })
      .from(abandonedOrders)
      .where(wasAbandoned),
    db
      .select({ orders: sql<number>`count(*)`.as("orders"), value: sql<number>`coalesce(sum(${orders.price}), 0)`.as("value") })
      .from(abandonedOrders)
      .innerJoin(orders, eq(orders.id, abandonedOrders.convertedOrderId))
      .where(and(VIEW.recovered, sql`${orders.createdAt} >= ${since}`, sql`${orders.status} <> 'cancelled'`)),
    db
      .select({ shoppers: sql<number>`count(distinct ${abandonedOrders.phone})`.as("shoppers") })
      .from(abandonedOrders)
      .where(and(eq(abandonedOrders.status, "pending"), sql`not exists (select 1 ${orderedSinceFrom})`)),
  ]);
  return { views: views[0]!, stillOrdering: Number(ordering[0]!.shoppers), recoveredLately: { days: RECOVERED_DAYS, ...lately[0]! } };
}

/** The abandoned checkouts nobody has contacted yet, but for those whose shopper ordered since. */
export function countToContact(db: AppDb): Promise<number> {
  return db.$count(abandonedOrders, VIEW.to_contact);
}

/** The members a checkout can be given to: active, and allowed to follow the abandoned orders up. */
const canFollowUp = and(
  eq(users.status, "active"),
  or(eq(users.role, "admin"), sql`exists (select 1 from ${userScopes} where ${userScopes.userId} = ${users.id} and ${inArray(userScopes.scope, [SCOPES.ALL, SCOPES.ABANDONED_ORDERS_MANAGE])})`),
)!;

export function listFollowUpMembers(db: AppDb): Promise<Array<{ userId: string; name: string }>> {
  return db.select({ userId: users.id, name: users.name }).from(users).where(canFollowUp).orderBy(asc(users.name), asc(users.id)).all();
}

export async function mayFollowUp(db: AppDb, userId: string): Promise<boolean> {
  return Boolean(await db.select({ id: users.id }).from(users).where(and(eq(users.id, userId), canFollowUp)).get());
}

/** A checkout the store acts on before the sweep reached it was left when its shopper last typed. */
const abandonedBy = sql`coalesce(${abandonedOrders.abandonedAt}, ${abandonedOrders.updatedAt})`;

export interface CheckoutChanges {
  status?: CheckoutStatus;
  /** Empty for no note. */
  note?: string;
  assigneeId?: string | null;
}

/** Applies what was given; false when there is no such checkout. */
export async function updateCheckout(db: AppDb, id: string, { status, note, assigneeId }: CheckoutChanges, now = new Date()): Promise<boolean> {
  const changed = await db
    .update(abandonedOrders)
    .set({
      ...(status === undefined ? {} : { status, ...(status === "pending" ? {} : { abandonedAt: abandonedBy }) }),
      ...(note === undefined ? {} : { note: note.trim() || null }),
      ...(assigneeId === undefined ? {} : { assigneeId }),
      updatedAt: now.toISOString(),
    })
    .where(eq(abandonedOrders.id, id))
    .returning({ id: abandonedOrders.id });
  return changed.length > 0;
}

/** A member called or wrote to the shopper: one more attempt, and a checkout that waited for it is contacted. */
export async function recordContact(db: AppDb, id: string, contact: { channel: ContactChannel; userId: string }, now = new Date()): Promise<boolean> {
  const at = now.toISOString();
  const changed = await db
    .update(abandonedOrders)
    .set({
      recoveryAttempts: sql`${abandonedOrders.recoveryAttempts} + 1`,
      lastRecoveryAt: at,
      lastRecoveryBy: sql`(select id from users where id = ${contact.userId})`,
      lastRecoveryChannel: contact.channel,
      status: sql`case when ${abandonedOrders.status} in ('pending', 'abandoned') then 'contacted' else ${abandonedOrders.status} end`,
      abandonedAt: abandonedBy,
      updatedAt: at,
    })
    .where(eq(abandonedOrders.id, id))
    .returning({ id: abandonedOrders.id });
  return changed.length > 0;
}

export async function deleteCheckout(db: AppDb, id: string): Promise<{ customerName: string } | null> {
  const [gone] = await db.delete(abandonedOrders).where(eq(abandonedOrders.id, id)).returning({ customerName: abandonedOrders.customerName });
  return gone ?? null;
}

/** A member no longer with the store follows nothing up: what they had goes back to nobody. */
export async function releaseCheckoutsOf(db: AppDb, userId: string): Promise<void> {
  await db
    .update(abandonedOrders)
    .set({ assigneeId: null })
    .where(and(eq(abandonedOrders.assigneeId, userId), inArray(abandonedOrders.status, ["abandoned", "contacted"])));
}

/** Another member made this checkout's order first. */
export class CheckoutRecoveredError extends Error {
  constructor(readonly checkoutId: string) {
    super("This checkout already has its order");
    this.name = "CheckoutRecoveredError";
  }
}

export type RecoveryStart = { ok: true; checkout: typeof abandonedOrders.$inferSelect } | { ok: false; reason: "not_found" } | { ok: false; reason: "ordered"; order: { id: string; orderNumber: string } };

/** The checkout a member is making an order from, unless it already became one that still exists. */
export async function startRecovery(db: AppDb, id: string): Promise<RecoveryStart> {
  const found = await db
    .select({ checkout: abandonedOrders, orderId: orders.id, orderNumber: orders.orderNumber })
    .from(abandonedOrders)
    .leftJoin(orders, eq(orders.id, abandonedOrders.convertedOrderId))
    .where(eq(abandonedOrders.id, id))
    .get();
  if (!found) return { ok: false, reason: "not_found" };
  if (found.checkout.status === "converted" && found.orderId) return { ok: false, reason: "ordered", order: { id: found.orderId, orderNumber: found.orderNumber! } };
  return { ok: true, checkout: found.checkout };
}

/**
 * What an order made from an abandoned checkout takes from it, for the order's
 * own batch: the shopper's Meta ids and device, the ad or visit that brought
 * them (judged as of when they left, not of the call that won them back), a
 * key that lets one checkout place one order, and the closing of the checkout.
 */
export function checkoutRecovery(db: AppDb, checkout: typeof abandonedOrders.$inferSelect, orderId: string, now: string) {
  const left = checkout.abandonedAt ?? checkout.updatedAt;
  return {
    checkoutId: checkout.id,
    order: { fbc: checkout.fbc, fbp: checkout.fbp, ipAddress: checkout.ipAddress, userAgent: checkout.userAgent, checkoutKey: `abandoned:${checkout.id}` },
    attribution: capturedAttributionRow(orderId, parseCapturedTouches(checkout.attributionJson, new Date(left)), { now, orderedAt: left }),
    close: db
      .update(abandonedOrders)
      .set({
        status: "converted",
        convertedOrderId: orderId,
        convertedOrderNumber: sql`(select order_number from orders where id = ${orderId})`,
        abandonedAt: abandonedBy,
        updatedAt: now,
      })
      .where(eq(abandonedOrders.id, checkout.id)),
  };
}

export type CheckoutRecovery = ReturnType<typeof checkoutRecovery>;
