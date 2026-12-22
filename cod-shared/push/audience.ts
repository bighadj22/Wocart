/**
 * Who a Business Event is told to on their own device (ADR 0028). Decided
 * when the event is fanned out, so an event that concerns one member never
 * makes a Delivery to the others.
 */

import type { EventType } from "../events/catalogue";
import { isPushEvent, type PushEvent } from "./model";

export interface PushMember {
  id: string;
  active: boolean;
  /** Which orders their permissions show them. */
  sees: "all" | "assigned" | "none";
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
  if (!isPushEvent(type) || !wants.includes(type)) return false;
  if (!member.active || member.sees === "none" || actorId === member.id) return false;
  const theirs = assigneeId === member.id;
  switch (type) {
    case "order.assigned":
      return theirs;
    case "order.callback_due":
      return assigneeId === null ? member.sees === "all" : theirs;
    case "order.created":
      return member.sees === "all" && !(theirs && wants.includes("order.assigned"));
  }
}
