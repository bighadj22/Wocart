/**
 * Who a Business Event is told to on their own device (ADR 0028). Decided
 * when the event is fanned out, so an event that concerns one member never
 * makes a Delivery to the others.
 */

import type { EventType } from "../events/catalogue";
import { SCOPES } from "../rbac/scopes";
import { PUSH_EVENTS, isOrderPushEvent, isPushEvent, type OrderPushEvent, type PushEvent } from "./model";

/** The permission to read what each event about no single order is told for. */
export const TOLD_WITH = {
  "review.submitted": SCOPES.REVIEWS_READ,
  "stock.low": SCOPES.PRODUCTS_READ,
  "checkout.abandoned": SCOPES.ABANDONED_ORDERS_READ,
} as const satisfies Record<Exclude<PushEvent, OrderPushEvent>, string>;
export type ToldWithScope = keyof typeof TOLD_WITH;

export interface PushMember {
  id: string;
  active: boolean;
  /** Which orders their permissions show them. */
  sees: "all" | "assigned" | "none";
  /** The other events their permissions let them read. */
  reads: readonly ToldWithScope[];
}

export function pushMemberOf(user: { id: string; role: string; scopes: readonly string[] }): PushMember {
  const everything = user.role === "admin" || user.scopes.includes(SCOPES.ALL);
  const holds = (scope: string) => everything || user.scopes.includes(scope);
  return {
    id: user.id,
    active: true,
    sees: holds(SCOPES.ORDERS_READ) ? "all" : holds(SCOPES.ORDERS_READ_ASSIGNED) ? "assigned" : "none",
    reads: (Object.keys(TOLD_WITH) as ToldWithScope[]).filter((type) => holds(TOLD_WITH[type])),
  };
}

/** The events this member may ever be told of. */
export function toldTo(member: PushMember): PushEvent[] {
  return PUSH_EVENTS.filter((type) => (isOrderPushEvent(type) ? member.sees !== "none" : member.reads.includes(type)));
}

export interface PushFacts {
  type: EventType;
  /** Who made the change; null for a shopper or the store itself. */
  actorId: string | null;
  /** Who has the order, as the event says. */
  assigneeId: string | null;
}

/** Whether this member's device, set to tell `wants`, tells them this event. */
export function isTold(member: PushMember, wants: readonly PushEvent[], { type, actorId, assigneeId }: PushFacts): boolean {
  if (!isPushEvent(type) || !wants.includes(type) || !member.active || !toldTo(member).includes(type)) return false;
  /* Whoever made the order that emptied a shelf did not mean to, and wants to know. */
  if (actorId === member.id && type !== "stock.low") return false;
  const theirs = assigneeId === member.id;
  switch (type) {
    case "order.assigned":
      return theirs;
    case "order.callback_due":
      return assigneeId === null ? member.sees === "all" : theirs;
    case "order.created":
      return member.sees === "all" && !(theirs && wants.includes("order.assigned"));
    case "shipment.delivery_failed":
    case "shipment.returned":
      return member.sees === "all" || theirs;
    case "review.submitted":
    case "stock.low":
    case "checkout.abandoned":
      return true;
  }
}
