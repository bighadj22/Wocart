/**
 * The store data an extension reads and changes (experimental), each area
 * only with its scope: an area it may not use is absent from `ctx.data`. Data
 * comes in the shapes the store's Business Events carry, the same an outside
 * service receives, so they hold across releases and never show the store's
 * own columns, costs or internals.
 */
import type { MediaImage } from "./media.js";
export declare const ORDER_STATUSES: readonly ["new", "confirmed", "unreachable", "preparing", "ready", "cancelled"];
/** An order's processing. Delivery belongs to its shipment. */
export type OrderStatus = (typeof ORDER_STATUSES)[number];
/** Money as an exact decimal string with its currency: never a binary float, never a guessed unit. */
export interface Money {
    amount: string;
    currency: "DZD";
}
export interface Place<Id extends string | number> {
    id: Id;
    name: string;
    nameAr: string;
}
export interface OrderLineSnapshot {
    id: string;
    /** Null once the product was removed; the line keeps what was sold. */
    productId: string | null;
    variantId: string | null;
    name: string;
    variantLabel: string | null;
    sku: string | null;
    quantity: number;
    unitPrice: Money;
    /** The line's share of the coupon's discount. */
    discount: Money;
    /** Net of the discount. */
    total: Money;
    /** Given by an offer, at no charge. */
    gift: boolean;
    offer: {
        id: string | null;
        name: string | null;
    } | null;
    /** Units back in stock: refused at the door, or put back when the order was cancelled or its parcel came back. */
    returnedQuantity: number;
}
export interface OrderSnapshot {
    id: string;
    number: string;
    status: OrderStatus;
    type: "online" | "offline";
    placedAt: string;
    /** The language the order was placed in; null for one placed before it was recorded. */
    locale: "ar" | "fr" | "en" | null;
    customer: {
        id: string;
        name: string;
        phone: string;
        email: string | null;
    };
    destination: {
        wilaya: Place<number> | null;
        commune: Place<string> | null;
        city: string | null;
        address: string | null;
        deliveryType: "home" | "stop_desk";
        stationCode: string | null;
    };
    lines: OrderLineSnapshot[];
    /** The goods, net of the coupon. */
    subtotal: Money;
    deliveryFee: Money;
    /** What the customer pays on delivery: nothing for an order paid online. */
    total: Money;
    payment: {
        /** `cod`, cash on delivery, or the provider it was paid with online. */
        method: string;
        /** Received online. */
        paidOnline: Money;
        /** Given back of it. */
        refunded: Money;
        /** Paid with a test key: no money was received. */
        test: boolean;
    };
    coupon: {
        code: string;
        discount: Money;
    } | null;
    /** The offer that made delivery free. */
    freeDeliveryOffer: {
        id: string | null;
        name: string | null;
    } | null;
    notes: string | null;
    customFields: {
        id: string;
        label: string;
        type: "text" | "textarea" | "number" | "select";
        value: string;
    }[];
    /** Calls to the customer without an answer: an order on no answer is at Call 1, Call 2… Kept once the order is decided. */
    unansweredCalls: number;
    /** When to call the customer back, while the order waits; null when no time is set. */
    callbackAt: string | null;
    /** The confirmation team member who has the order; null while it is with nobody. */
    assignee: {
        id: string;
        name: string;
    } | null;
}
export interface DataPage<T> {
    items: T[];
    /** Pass it back for the next page; null on the last one. */
    cursor: string | null;
}
/** What a change needs of the order it changes: the order as the extension read it. */
export type SeenOrderSnapshot = Pick<OrderSnapshot, "id" | "status" | "unansweredCalls">;
export type StatusChange = {
    ok: true;
    order: OrderSnapshot;
} | {
    ok: false;
    reason: "not_found" | "changed" | "has_shipment";
} | {
    ok: false;
    reason: "not_allowed";
    allowed: readonly OrderStatus[];
};
export interface OrdersData {
    get(id: string): Promise<OrderSnapshot | null>;
    /** Newest first, archived ones included; at most 100 a page. */
    list(query?: {
        status?: OrderStatus;
        limit?: number;
        cursor?: string | null;
    }): Promise<DataPage<OrderSnapshot>>;
    /** With `orders:update`: moves the order on by its lifecycle, only if it is still as `seen` says. */
    setStatus?(seen: SeenOrderSnapshot, status: OrderStatus): Promise<StatusChange>;
}
/** One image of a landing page, in its order. */
export interface LandingPageImage extends MediaImage {
    id: string;
    landingPageId: string;
    altText: string | null;
    source: "upload" | "ai";
    position: number;
    createdAt: string;
}
/** A landing page as a designer composes it; an archived one is never given. */
export interface LandingPageView {
    id: string;
    slug: string;
    name: string;
    status: "draft" | "published";
    /** Its address on the storefront. */
    path: string;
    /** Pixels between its images. */
    imageGap: number;
    images: LandingPageImage[];
}
/** The most pixels between a landing page's images. */
export declare const MAX_LANDING_IMAGE_GAP = 200;
/**
 * Landing pages: read with `landing_pages:read`, changed with
 * `landing_pages:manage`. A page that is not there (or archived) is refused
 * with an `ExtensionError` 404; an image order that does not name each of
 * the page's images once with a 409 `LANDING_IMAGES_CHANGED`.
 */
export interface LandingPagesData {
    get(id: string): Promise<LandingPageView | null>;
    setImageGap?(id: string, gap: number): Promise<LandingPageView>;
    /** A ready image of the store's Media Library, added at `position` (1 is first; the end by default). */
    addImage?(id: string, image: {
        mediaKey: string;
        altText?: string | null;
        position?: number;
    }): Promise<LandingPageView>;
    reorderImages?(id: string, imageIds: readonly string[]): Promise<LandingPageView>;
    /** Removes the image; its file is released once nothing in the store shows it. */
    removeImage?(id: string, imageId: string): Promise<LandingPageView>;
}
export interface ExtensionData {
    /** With `orders:read`. */
    readonly orders?: OrdersData;
    /** With `landing_pages:read`. */
    readonly landingPages?: LandingPagesData;
}
