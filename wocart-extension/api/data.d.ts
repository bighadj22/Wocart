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
export interface ShipmentSnapshot {
    id: string;
    kind: "carrier" | "driver";
    /** `provider` is null for a company kept from before carriers had adapters. */
    carrier: {
        companyId: string;
        name: string;
        provider: string | null;
    } | null;
    driver: {
        id: string;
        name: string;
        phone: string;
    } | null;
    trackingNumber: string | null;
    deliveryType: "home" | "stop_desk";
    stationCode: string | null;
    /** The cash the courier or driver collects. */
    codAmount: Money;
    /** The carrier's own words for where the parcel is, as last reported. */
    providerStatus: {
        value: string;
        label: string | null;
    } | null;
    handedOffAt: string;
    outForDeliveryAt: string | null;
    /** Once delivered, a parcel stays delivered: units that came back later are on the order's lines, as `returnedQuantity`. */
    deliveredAt: string | null;
    returnStartedAt: string | null;
    returnedAt: string | null;
    cancelledAt: string | null;
    deliveryAttempts: number;
}
export interface ReviewSnapshot {
    id: string;
    product: {
        id: string;
        name: string;
    };
    /** Whole stars, 1 to 5. */
    rating: number;
    title: string | null;
    /** Can be empty when a voice note says it instead. */
    body: string;
    /** "approved": on the store now; "pending": waiting for the merchant's approval. */
    status: "pending" | "approved";
    /** It rests on a delivered order. */
    verified: boolean;
    /** The name shown with the review. */
    customerName: string;
    photos: number;
    voiceNote: boolean;
    submittedAt: string;
}
/** One choice of a product, such as its red in size M. */
export interface VariantSnapshot {
    id: string;
    /** Its choice of each option, in the product's own words: `{ "Color": "Red", "Size": "M" }`. */
    options: Record<string, string>;
    /** Those choices together, as an order line's `variantLabel` shows them. */
    label: string;
    sku: string;
    price: Money;
    /** The price it is shown reduced from. */
    compareAtPrice: Money | null;
    /** Units left; null when the store does not count this product's stock. */
    inventory: number | null;
    /** The level the merchant is told at; 0 when they are not. */
    lowStockThreshold: number;
    /** Whether it is offered to shoppers. */
    active: boolean;
}
/** A product as the merchant sells it. What it costs them is never given. */
export interface ProductSnapshot {
    id: string;
    name: string;
    /** Its name in addresses. */
    handle: string;
    status: "draft" | "active" | "archived";
    /** Whether shoppers see it now. */
    inStore: boolean;
    price: Money;
    compareAtPrice: Money | null;
    /** Null for a product with variants: each has its own. */
    sku: string | null;
    /** Units left; null for a product with variants, or one whose stock the store does not count. */
    inventory: number | null;
    lowStockThreshold: number;
    /** Its first picture. */
    image: MediaImage | null;
    tags: string[];
    /** In the merchant's order; empty for a product sold without variants. */
    variants: VariantSnapshot[];
    createdAt: string;
    updatedAt: string;
}
export interface CustomerSnapshot {
    id: string;
    name: string;
    phone: string;
    otherPhone: string | null;
    email: string | null;
    wilaya: Place<number> | null;
    commune: Place<string> | null;
    address: string | null;
    /** Every order they placed, and those delivered to them. */
    orders: {
        placed: number;
        delivered: number;
        lastAt: string | null;
    };
    /** The goods of their delivered orders, without what they refused at the door. */
    spent: Money;
    createdAt: string;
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
    /** Up to 100 orders in one read, by id; one that is gone is left out. */
    getMany(ids: readonly string[]): Promise<Map<string, OrderSnapshot>>;
    /** Newest first, archived ones included; at most 100 a page. */
    list(query?: {
        status?: OrderStatus;
        customerId?: string;
        limit?: number;
        cursor?: string | null;
    }): Promise<DataPage<OrderSnapshot>>;
    /** The order's shipment; null before the order is handed to a carrier or a driver. */
    shipment(orderId: string): Promise<ShipmentSnapshot | null>;
    /** The shipments of up to 100 orders in one read, by order id; an order without one is left out. */
    shipments(orderIds: readonly string[]): Promise<Map<string, ShipmentSnapshot>>;
    /** With `orders:update`: moves the order on by its lifecycle, only if it is still as `seen` says. */
    setStatus?(seen: SeenOrderSnapshot, status: OrderStatus): Promise<StatusChange>;
}
export interface ProductsData {
    get(id: string): Promise<ProductSnapshot | null>;
    /** Up to 100 products in one read, by id; one that is gone is left out. */
    getMany(ids: readonly string[]): Promise<Map<string, ProductSnapshot>>;
    /** Every product once, in an order of the store's own; at most 100 a page. */
    list(query?: {
        status?: ProductSnapshot["status"];
        limit?: number;
        cursor?: string | null;
    }): Promise<DataPage<ProductSnapshot>>;
}
export interface CustomersData {
    get(id: string): Promise<CustomerSnapshot | null>;
    /** Up to 100 customers in one read, by id; one that is gone is left out. */
    getMany(ids: readonly string[]): Promise<Map<string, CustomerSnapshot>>;
    /** The customer with this phone, however it is typed. */
    byPhone(phone: string): Promise<CustomerSnapshot | null>;
    /** The newest customers first; at most 100 a page. */
    list(query?: {
        limit?: number;
        cursor?: string | null;
    }): Promise<DataPage<CustomerSnapshot>>;
}
export interface ReviewsData {
    get(id: string): Promise<ReviewSnapshot | null>;
    /** Newest first, the approved ones unless `status` says otherwise; at most 100 a page. */
    list(query?: {
        status?: ReviewSnapshot["status"];
        productId?: string;
        limit?: number;
        cursor?: string | null;
    }): Promise<DataPage<ReviewSnapshot>>;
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
    /** With `products:read`. */
    readonly products?: ProductsData;
    /** With `customers:read`. */
    readonly customers?: CustomersData;
    /** With `reviews:read`. */
    readonly reviews?: ReviewsData;
    /** With `landing_pages:read`. */
    readonly landingPages?: LandingPagesData;
}
