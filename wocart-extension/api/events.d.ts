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
    customer: {
        name: string;
        phone: string;
    };
    destination: {
        wilaya: string | null;
        commune: string | null;
    };
    lines: {
        productId: string;
        variantId: string | null;
        name: string;
        variantLabel: string | null;
        quantity: number;
    }[];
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
    "order.created": {
        order: OrderSnapshot;
    };
    "order.updated": {
        order: OrderSnapshot;
        changedFields: ("customerName" | "customerPhone" | "customerEmail" | "destination" | "notes" | "lines" | "deliveryFee")[];
    };
    "order.confirmed": OrderMoved;
    "order.unreachable": OrderMoved;
    "order.preparing": OrderMoved;
    "order.ready": OrderMoved;
    "order.cancelled": OrderMoved;
    "order.paid": OrderPayment;
    /** `payment.amount`: what was given back this time. */
    "order.refunded": OrderPayment;
    "order.line_returned": {
        order: OrderSnapshot;
        lineId: string;
        previousReturnedQuantity: number;
    };
    "order.deleted": {
        order: OrderSnapshot;
    };
    "order.assigned": {
        order: OrderSnapshot;
        assignee: TeamMember;
        previousAssignee: TeamMember | null;
        way: "automatic" | "manual" | "take_back";
    };
    "order.unassigned": {
        order: OrderSnapshot;
        previousAssignee: TeamMember;
    };
    "order.callback_scheduled": {
        order: OrderSnapshot;
        at: string;
        previousAt: string | null;
    };
    "order.callback_cleared": {
        order: OrderSnapshot;
        previousAt: string;
    };
    "order.callback_due": {
        order: OrderSnapshot;
        at: string;
    };
    "shipment.handed_off": ShipmentChange;
    "shipment.out_for_delivery": ShipmentReport;
    "shipment.delivery_failed": FailedAttempt;
    "shipment.delivered": ShipmentReport;
    "shipment.return_started": ShipmentReport;
    "shipment.returned": ShipmentReport;
    "shipment.cancelled": ShipmentReport;
    "shipment.voided": ShipmentChange;
    "review.submitted": {
        review: ReviewSnapshot;
        order: OrderSnapshot;
    };
    "stock.low": {
        stock: StockSnapshot;
        order: OrderSnapshot;
    };
    "checkout.abandoned": {
        checkout: CheckoutSnapshot;
    };
}
export type EventType = keyof EventDataMap;
/** Each event, and the scopes that open what it carries: an extension handles only events whose scopes it declares. */
export declare const EVENT_SCOPES: {
    readonly "order.created": readonly ["orders:read"];
    readonly "order.updated": readonly ["orders:read"];
    readonly "order.confirmed": readonly ["orders:read"];
    readonly "order.unreachable": readonly ["orders:read"];
    readonly "order.preparing": readonly ["orders:read"];
    readonly "order.ready": readonly ["orders:read"];
    readonly "order.cancelled": readonly ["orders:read"];
    readonly "order.paid": readonly ["orders:read"];
    readonly "order.refunded": readonly ["orders:read"];
    readonly "order.line_returned": readonly ["orders:read"];
    readonly "order.deleted": readonly ["orders:read"];
    readonly "order.assigned": readonly ["orders:read"];
    readonly "order.unassigned": readonly ["orders:read"];
    readonly "order.callback_scheduled": readonly ["orders:read"];
    readonly "order.callback_cleared": readonly ["orders:read"];
    readonly "order.callback_due": readonly ["orders:read"];
    readonly "shipment.handed_off": readonly ["orders:read"];
    readonly "shipment.out_for_delivery": readonly ["orders:read"];
    readonly "shipment.delivery_failed": readonly ["orders:read"];
    readonly "shipment.delivered": readonly ["orders:read"];
    readonly "shipment.return_started": readonly ["orders:read"];
    readonly "shipment.returned": readonly ["orders:read"];
    readonly "shipment.cancelled": readonly ["orders:read"];
    readonly "shipment.voided": readonly ["orders:read"];
    readonly "review.submitted": readonly ["orders:read", "reviews:read"];
    readonly "stock.low": readonly ["orders:read", "products:read"];
    readonly "checkout.abandoned": readonly ["abandoned_orders:read"];
};
export declare const EVENT_TYPES: EventType[];
/** One event, as every reader of the store's events receives it. */
export interface StoreEvent<Type extends EventType = EventType> {
    /** The same every time this event is delivered. */
    readonly id: string;
    /** Its place in the store's log; a later event has a higher one. Events can arrive out of order. */
    readonly sequence: number;
    readonly type: Type;
    readonly occurredAt: string;
    /** Who did it; a shopper and the system carry no name. */
    readonly actor: {
        readonly kind: "staff" | "agent" | "shopper" | "carrier" | "system";
        readonly id: string | null;
        readonly name: string | null;
    };
    readonly data: EventDataMap[Type];
}
/** `ctx` has no member: it holds what the extension itself declares. What a handler returns is ignored. */
export type EventHandlers = {
    readonly [Type in EventType]?: (event: StoreEvent<Type>, ctx: ExtensionContext) => unknown;
};
/** Seconds a handler has before its attempt counts as failed. */
export declare const EVENT_TIMEOUT_SECONDS = 20;
/** Every problem with these handlers; empty when they are accepted. `granted`: the extension's scopes, a write's reading included. */
export declare function checkEventHandlers(events: unknown, granted: ReadonlySet<string>): string[];
export {};
