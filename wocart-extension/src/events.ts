/**
 * The store's Business Events, as an extension receives them: something
 * happened, and it happened already. A handler runs after the order is saved
 * and never on the shopper's request, so it cannot slow an order or stop one.
 *
 * Each event is delivered at least once: one whose handler failed, or whose
 * answer was lost, comes again with the same `id`. Write under that id
 * (`ctx.storage.collection("points").put(event.id, …)`) and a second time
 * changes nothing. Failures are retried for about three days.
 */
import type { ExtensionContext } from "./context.js";
import type { Money, OrderSnapshot, OrderStatus, ReviewSnapshot, ShipmentSnapshot } from "./data.js";

export interface PaymentSnapshot {
  id: string;
  provider: string;
  amount: Money;
  /** Made with a test key: no money moved. */
  test: boolean;
}
export interface StockSnapshot {
  productId: string;
  /** Null for a product sold without variants. */
  variantId: string | null;
  name: string;
  variantLabel: string | null;
  sku: string | null;
  /** Units left; 0 when it is sold out. */
  inventory: number;
  /** The level the merchant set to be told at. */
  lowStockThreshold: number;
}
export interface CheckoutSnapshot {
  id: string;
  customer: { name: string; phone: string };
  destination: { wilaya: string | null; commune: string | null };
  lines: { productId: string; variantId: string | null; name: string; variantLabel: string | null; quantity: number }[];
  /** The goods at the prices they saw; null when it was not recorded. */
  subtotal: Money | null;
  startedAt: string;
  abandonedAt: string;
}

interface TeamMember {
  id: string;
  name: string;
}
interface OrderMoved {
  order: OrderSnapshot;
  previousStatus: OrderStatus;
}
interface OrderPayment {
  order: OrderSnapshot;
  payment: PaymentSnapshot;
}
interface ShipmentChange {
  shipment: ShipmentSnapshot;
  order: OrderSnapshot;
}
interface ShipmentReport extends ShipmentChange {
  /** Why, as the carrier or the merchant reported it. */
  reason: string | null;
}
interface FailedAttempt extends ShipmentReport {
  /** Which delivery attempt failed, counting from 1. */
  attempt: number;
}

/** What each event carries, as it was when it happened. */
export interface EventDataMap {
  "order.created": { order: OrderSnapshot };
  "order.updated": { order: OrderSnapshot; changedFields: ("customerName" | "customerPhone" | "customerEmail" | "destination" | "notes" | "lines" | "deliveryFee")[] };
  "order.confirmed": OrderMoved;
  "order.unreachable": OrderMoved;
  "order.preparing": OrderMoved;
  "order.ready": OrderMoved;
  "order.cancelled": OrderMoved;
  "order.paid": OrderPayment;
  /** `payment.amount`: what was given back this time. */
  "order.refunded": OrderPayment;
  "order.line_returned": { order: OrderSnapshot; lineId: string; previousReturnedQuantity: number };
  "order.deleted": { order: OrderSnapshot };
  "order.assigned": { order: OrderSnapshot; assignee: TeamMember; previousAssignee: TeamMember | null; way: "automatic" | "manual" | "take_back" };
  "order.unassigned": { order: OrderSnapshot; previousAssignee: TeamMember };
  "order.callback_scheduled": { order: OrderSnapshot; at: string; previousAt: string | null };
  "order.callback_cleared": { order: OrderSnapshot; previousAt: string };
  "order.callback_due": { order: OrderSnapshot; at: string };
  "shipment.handed_off": ShipmentChange;
  "shipment.out_for_delivery": ShipmentReport;
  "shipment.delivery_failed": FailedAttempt;
  "shipment.delivered": ShipmentReport;
  "shipment.return_started": ShipmentReport;
  "shipment.returned": ShipmentReport;
  "shipment.cancelled": ShipmentReport;
  "shipment.voided": ShipmentChange;
  "review.submitted": { review: ReviewSnapshot; order: OrderSnapshot };
  "stock.low": { stock: StockSnapshot; order: OrderSnapshot };
  "checkout.abandoned": { checkout: CheckoutSnapshot };
}
export type EventType = keyof EventDataMap;

/** Each event, and the scopes that open what it carries: an extension handles only events whose scopes it declares. */
export const EVENT_SCOPES = {
  "order.created": ["orders:read"],
  "order.updated": ["orders:read"],
  "order.confirmed": ["orders:read"],
  "order.unreachable": ["orders:read"],
  "order.preparing": ["orders:read"],
  "order.ready": ["orders:read"],
  "order.cancelled": ["orders:read"],
  "order.paid": ["orders:read"],
  "order.refunded": ["orders:read"],
  "order.line_returned": ["orders:read"],
  "order.deleted": ["orders:read"],
  "order.assigned": ["orders:read"],
  "order.unassigned": ["orders:read"],
  "order.callback_scheduled": ["orders:read"],
  "order.callback_cleared": ["orders:read"],
  "order.callback_due": ["orders:read"],
  "shipment.handed_off": ["orders:read"],
  "shipment.out_for_delivery": ["orders:read"],
  "shipment.delivery_failed": ["orders:read"],
  "shipment.delivered": ["orders:read"],
  "shipment.return_started": ["orders:read"],
  "shipment.returned": ["orders:read"],
  "shipment.cancelled": ["orders:read"],
  "shipment.voided": ["orders:read"],
  "review.submitted": ["orders:read", "reviews:read"],
  "stock.low": ["orders:read", "products:read"],
  "checkout.abandoned": ["abandoned_orders:read"],
} as const satisfies Readonly<Record<EventType, readonly string[]>>;
export const EVENT_TYPES = Object.keys(EVENT_SCOPES) as EventType[];

/** One event, as every reader of the store's events receives it. */
export interface StoreEvent<Type extends EventType = EventType> {
  /** The same every time this event is delivered. */
  readonly id: string;
  /** Its place in the store's log; a later event has a higher one. Events can arrive out of order. */
  readonly sequence: number;
  readonly type: Type;
  readonly occurredAt: string;
  /** Who did it; a shopper and the system carry no name. */
  readonly actor: { readonly kind: "staff" | "agent" | "shopper" | "carrier" | "system"; readonly id: string | null; readonly name: string | null };
  readonly data: EventDataMap[Type];
}

/** `ctx` has no member: it holds what the extension itself declares. What a handler returns is ignored. */
export type EventHandlers = { readonly [Type in EventType]?: (event: StoreEvent<Type>, ctx: ExtensionContext) => unknown };

/** Seconds a handler has before its attempt counts as failed. */
export const EVENT_TIMEOUT_SECONDS = 20;

/** Every problem with these handlers; empty when they are accepted. `granted`: the extension's scopes, a write's reading included. */
export function checkEventHandlers(events: unknown, granted: ReadonlySet<string>): string[] {
  if (events === undefined) return [];
  if (!events || typeof events !== "object" || Array.isArray(events)) return ["its events are { type: handler }"];
  return Object.entries(events).flatMap(([type, handler]) => {
    if (!Object.hasOwn(EVENT_SCOPES, type)) return [`it handles "${type}", which is not one of the store's events`];
    const lacking = EVENT_SCOPES[type as EventType].filter((scope) => !granted.has(scope));
    return [
      ...(typeof handler === "function" ? [] : [`its handler of "${type}" is not a function`]),
      ...(lacking.length > 0 ? [`it handles "${type}", which needs the scope${lacking.length > 1 ? "s" : ""} ${lacking.map((scope) => `"${scope}"`).join(" and ")}`] : []),
    ];
  });
}
