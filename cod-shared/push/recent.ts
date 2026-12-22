/**
 * What the dashboard's bell lists: the latest events a member is told of
 * (`audience.ts`), read from the event log itself, whether or not they have a
 * device that takes notifications.
 */

import { and, desc, eq, inArray, sql } from "drizzle-orm";
import type { AppDb } from "../db/client";
import { businessEvents, orders } from "../db/schema";
import type { Money } from "../events/snapshots";
import { SCOPES } from "../rbac/scopes";
import { isTold, type PushMember } from "./audience";
import { PUSH_EVENTS, type PushEvent } from "./model";

export const RECENT_SHOWN = 20;
/** How far back the log is read, in events of every type: what bounds a store of any size. */
const RECENT_SCAN = 1000;
const RECENT_READ = 200;

export interface RecentNotice {
  id: string;
  sequence: number;
  type: PushEvent;
  occurredAt: string;
  order: { id: string; number: string; total: Money };
}

export interface RecentNotices {
  /** Newest first. */
  notices: RecentNotice[];
  /** Where the log ends: what to ask `after` next time. */
  cursor: number;
}

export function pushMemberOf(user: { id: string; role: string; scopes: readonly string[] }): PushMember {
  const holds = (...scopes: string[]) => scopes.some((scope) => user.scopes.includes(scope));
  const sees = user.role === "admin" || holds(SCOPES.ALL, SCOPES.ORDERS_READ) ? "all" : holds(SCOPES.ORDERS_READ_ASSIGNED) ? "assigned" : "none";
  return { id: user.id, active: true, sees };
}

/** What `member` is told of `after` a Sequence, about orders they can still open. */
export async function recentNotices(db: AppDb, member: PushMember, after = 0): Promise<RecentNotices> {
  if (member.sees === "none") return { notices: [], cursor: 0 };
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
        orderId: businessEvents.orderId,
        assigneeId: sql<string | null>`coalesce(json_extract(${businessEvents.data}, '$.assignee.id'), json_extract(${businessEvents.data}, '$.order.assignee.id'))`.as("event_assignee_id"),
        number: sql<string>`json_extract(${businessEvents.data}, '$.order.number')`.as("event_order_number"),
        total: sql<string>`json_extract(${businessEvents.data}, '$.order.total')`.as("event_order_total"),
      })
      .from(businessEvents)
      .innerJoin(orders, eq(orders.id, businessEvents.orderId))
      .where(
        and(
          sql`${businessEvents.seq} > max(${after}, ${end} - ${RECENT_SCAN})`,
          inArray(businessEvents.type, [...PUSH_EVENTS]),
          member.sees === "assigned" ? eq(orders.assigneeId, member.id) : undefined,
        ),
      )
      .orderBy(desc(businessEvents.seq))
      .limit(RECENT_READ),
  ]);
  const notices = rows
    .filter((row) => isTold(member, PUSH_EVENTS, row))
    .slice(0, RECENT_SHOWN)
    .map(({ id, sequence, type, occurredAt, orderId, number, total }) => ({ id, sequence, type: type as PushEvent, occurredAt, order: { id: orderId, number, total: JSON.parse(total) as Money } }));
  return { notices, cursor: log!.cursor };
}
