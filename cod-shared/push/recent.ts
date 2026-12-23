/**
 * What the dashboard's bell lists: the latest events a member is told of
 * (`audience.ts`), read from the event log itself, whether or not they have a
 * device that takes notifications.
 */

import { and, desc, eq, inArray, isNotNull, or, sql, type SQL } from "drizzle-orm";
import type { AppDb } from "../db/client";
import { businessEvents, orders } from "../db/schema";
import type { Money } from "../events/snapshots";
import { isTold, toldTo, type PushMember } from "./audience";
import { PUSH_EVENTS, RECENT_SHOWN, isOrderPushEvent, type OrderPushEvent, type PushEvent } from "./model";

/** How far back the log is read, in events of every type: what bounds a store of any size. */
const RECENT_SCAN = 1000;
const RECENT_READ = 200;

/** What each notification says: enough to act on, and never who the customer is. */
export type NoticeSubject =
  | { type: OrderPushEvent; order: { id: string; number: string; total: Money } }
  | { type: "review.submitted"; review: { id: string; product: string; rating: number } }
  | { type: "stock.low"; stock: { productId: string; name: string; variantLabel: string | null; sku: string | null; inventory: number } }
  | { type: "checkout.abandoned"; checkout: { id: string; product: string | null; products: number; subtotal: Money | null } };

export type RecentNotice = { id: string; sequence: number; occurredAt: string } & NoticeSubject;

export interface RecentNotices {
  /** Newest first. */
  notices: RecentNotice[];
  /** Where the log ends: what to ask `after` next time. */
  cursor: number;
}

const data = (path: string) => sql`json_extract(${businessEvents.data}, ${path})`;

/** The facts a notification says, by what its event is about; the rest of the event stays in the log. */
const FACTS = sql<string>`case ${businessEvents.subjectType}
  when 'review' then json_object('review', json_object('id', ${data("$.review.id")}, 'product', ${data("$.review.product.name")}, 'rating', ${data("$.review.rating")}))
  when 'stock' then json_object('stock', json_object('productId', ${data("$.stock.productId")}, 'name', ${data("$.stock.name")}, 'variantLabel', ${data("$.stock.variantLabel")}, 'sku', ${data("$.stock.sku")}, 'inventory', ${data("$.stock.inventory")}))
  when 'checkout' then json_object('checkout', json_object('id', ${data("$.checkout.id")}, 'product', ${data("$.checkout.lines[0].name")}, 'products', json_array_length(${businessEvents.data}, '$.checkout.lines'), 'subtotal', json(${data("$.checkout.subtotal")})))
  else json_object('order', json_object('id', ${businessEvents.orderId}, 'number', ${data("$.order.number")}, 'total', json_object('amount', printf('%.2f', ${data("$.order.subtotal.amount")} + ${data("$.order.deliveryFee.amount")}), 'currency', 'DZD')))
end`;

/** What `member` is told of `after` a Sequence, of these `types`: about an order, only one they can still open. */
export async function recentNotices(db: AppDb, member: PushMember, { after = 0, types = PUSH_EVENTS }: { after?: number; types?: readonly PushEvent[] } = {}): Promise<RecentNotices> {
  const told = toldTo(member).filter((type) => types.includes(type));
  if (told.length === 0) return { notices: [], cursor: 0 };
  const aboutOrders = told.filter(isOrderPushEvent);
  const others = told.filter((type) => !isOrderPushEvent(type));
  const theirs: SQL | undefined = member.sees === "assigned" ? eq(orders.assigneeId, member.id) : undefined;
  const end = sql<number>`(select coalesce(max(seq), 0) from business_events)`;
  const [[log], rows] = await db.batch([
    db.select({ cursor: end.as("log_end") }).from(sql`(select 1)`),
    db
      .select({
        id: businessEvents.id,
        sequence: businessEvents.seq,
        type: businessEvents.type,
        occurredAt: businessEvents.occurredAt,
        actorId: businessEvents.actorId,
        assigneeId: sql<string | null>`coalesce(${data("$.assignee.id")}, ${data("$.order.assignee.id")})`.as("event_assignee_id"),
        facts: FACTS.as("event_facts"),
      })
      .from(businessEvents)
      .leftJoin(orders, eq(orders.id, businessEvents.orderId))
      .where(
        and(
          sql`${businessEvents.seq} > max(${after}, ${end} - ${RECENT_SCAN})`,
          or(and(inArray(businessEvents.type, aboutOrders), isNotNull(orders.id), theirs), inArray(businessEvents.type, others)),
        ),
      )
      .orderBy(desc(businessEvents.seq))
      .limit(RECENT_READ),
  ]);
  const notices = rows
    .filter((row) => isTold(member, told, row))
    .slice(0, RECENT_SHOWN)
    .map(({ id, sequence, type, occurredAt, facts }) => ({ id, sequence, type, occurredAt, ...(JSON.parse(facts) as object) }) as RecentNotice);
  return { notices, cursor: log!.cursor };
}
