import type { OrderAttributionView, OrderSourceSummary } from "../../../../cod-shared/attribution/view";
import type { RuleMatch } from "../../../../cod-shared/order-screening/rules";
import type { OrderStatus } from "../../../../cod-shared/orders/lifecycle";
import type { OrderStage } from "../../../../cod-shared/orders/stage";
import type { StoreLocale } from "../../../../cod-shared/i18n/locales";
import type { HandoffState, ShipmentEventSource, ShipmentKind } from "../../../../cod-shared/shipments/model";
import type { ShipmentAction } from "../../../../cod-shared/shipments/actions";
import type { InterpretationKind, Milestone } from "../../../../cod-shared/shipments/interpretation";
import type { MediaImage } from "../../../../cod-shared/media/model";
import type { DeliveryRecord } from "../../../../cod-shared/orders/delivery-record";
import type { OrderMargin } from "../../../../cod-shared/orders/margin";
import type { PaymentMethod, PaymentState } from "../../../../cod-shared/payments/model";
import type { CheckoutStatus, ContactChannel, RecoveryView } from "../../../../cod-shared/queries/checkout-recovery";

export type { OrderStatus, OrderStage, PaymentMethod, ShipmentAction, ShipmentKind, HandoffState, Milestone };
export type DeliveryType = "home" | "stop_desk";
export type OrderType = "online" | "offline";

export interface StatusHistoryItem {
  id: string;
  orderId?: string;
  status: OrderStatus;
  timestamp: string;
  by: string | null;
  byName: string | null;
}

export interface OrderProduct {
  id: string;
  orderId: string;
  /** Null once the product was removed: the line keeps what was sold. */
  productId: string | null;
  productName: string;
  variantId: string | null;
  variantLabel: string | null;
  sku?: string | null;
  quantity: number;
  pricePerUnit: number;
  lineTotal: number;
  status: "fulfilled" | "partially_returned" | "returned";
  returnedQuantity: number;
  createdAt: string;
  /** The offer applied to the line — the one its product earned — or the offer that gave it. */
  offerId: string | null;
  /** The offer's name when the order was placed — kept when it is renamed or deleted. */
  offerName: string | null;
  /** A reward, given by `offerId` at no charge. */
  reward: boolean;
  /** The line's share of the order's coupon discount; `lineTotal` is already net of it. */
  discount: number;
  /** What one unit cost the merchant, frozen on the line; only for a member who may see finance. */
  unitCost?: number | null;
  /** Its variant's picture, else its product's first; null when it has none. Detail view only. */
  image?: MediaImage | null;
}

export interface OrderBase {
  id: string;
  orderNumber: string;
  customerId: string;
  customerName: string;
  phone: string;
  wilayaId: number | null;
  wilaya: string | null;
  communeId: string | null;
  commune: string | null;
  city: string | null;
  address: string | null;
  price: number;
  deliveryFee: number;
  /** Cash the courier collects: the total, less the online money the store keeps. */
  codAmount: number | null;
  /** `cod`, cash on delivery, or the provider it was paid with online. */
  paymentMethod?: string;
  /** Dinars paid online; zero for a payment made with a test key. */
  paidOnline?: number;
  /** Dinars given back of `paidOnline`. */
  refundedOnline?: number;
  /** Paid with a test key: no money moved. */
  paymentTest?: boolean;
  /** The order's processing; its delivery is its shipment's — see `stage`. */
  status: OrderStatus;
  orderType: OrderType;
  /** What the customer asked for; the shipment may travel otherwise. */
  deliveryType: DeliveryType;
  stationCode: string | null;
  driverName: string | null;
  notes: string | null;
  landingPageId: string | null;
  /**
   * Captured at order time when the merchant enabled the email field. A
   * snapshot, like customerName — never re-read from the customer record.
   */
  customerEmail?: string | null;
  /** Answers to the merchant's custom questions, as stored with the order. */
  customFieldsJson?: string | null;
  /** When the finished order was archived: out of the working lists, still counted in sales. */
  archivedAt: string | null;
  /** Where the order stands overall: its processing, then its delivery. */
  stage: OrderStage;
  /** The delivery needs the merchant: an unconfirmed handoff, a parcel cancelled or flagged by the carrier. */
  needsAttention: boolean;
  createdAt: string;
  updatedAt: string;
  /** The confirmation team member the order is with now; null while with nobody. */
  assigneeId?: string | null;
  assigneeName?: string | null;
  assignedAt?: string | null;
  /** Times it moved on from a member who did not act in time; at the store's limit it waits for a manager. */
  takeBacks?: number;
  /** When the customer asked to be called back. */
  callbackAt?: string | null;
  confirmedAt?: string | null;
  confirmedBy?: string | null;
  /** Calls without an answer: an order on no answer is at Call 1, Call 2, Call 3… */
  unansweredCalls: number;
}

export interface OrderListItem extends OrderBase {
  hasReview?: number;
  flagged?: number;
  /** For an open order, the other open orders of its phone placed within 24 hours of it. */
  samePhoneCount?: number;
  /** A repeat order Meta was never sent a Purchase for. */
  metaHeldBack?: boolean;
  /** The Active Flag rules that flagged it. */
  flagReasons?: RuleMatch[];
  shipmentId: string | null;
  shipmentKind: ShipmentKind | null;
  carrierName: string | null;
  trackingNumber: string | null;
  /** Where the order came from, in short; null when it is not known. */
  source?: OrderSourceSummary | null;
}

/** A product line as an export gives it. */
export type SoldLine = Pick<OrderProduct, "productName" | "variantLabel" | "quantity" | "returnedQuantity" | "pricePerUnit" | "lineTotal"> & { sku: string | null };

/** An order as an export gives it: the list's row, with what it sold. */
export interface ExportedOrder extends OrderListItem {
  deliveredAt: string | null;
  lines: SoldLine[];
}

export interface ShipmentEvent {
  id: string;
  source: ShipmentEventSource;
  vocabulary: string | null;
  providerStatus: string | null;
  providerStatusLabel: string | null;
  interpretation: InterpretationKind | null;
  milestone: Milestone | null;
  attention: boolean;
  anomaly: string | null;
  reason: string | null;
  occurredAt: string;
  recordedAt: string;
  actorId: string | null;
}

/** An order's delivery: a carrier company's parcel, or the store's own driver. */
export interface Shipment {
  id: string;
  orderId: string;
  kind: ShipmentKind;
  companyId: string | null;
  carrierName: string | null;
  driverId: string | null;
  handoffState: HandoffState;
  carrierParcelId: string | null;
  trackingNumber: string | null;
  deliveryType: DeliveryType;
  stationCode: string | null;
  codAmount: number;
  driverFee: number;
  /** What the delivery company charges the store for this parcel, frozen at hand-off; null when it gives no price there. */
  shippingCost: number | null;
  /** What it charges if the parcel comes back, frozen with the cost. */
  returnFee: number | null;
  weight: number | null;
  isFragile: boolean | null;
  providerStatus: string | null;
  providerStatusLabel: string | null;
  providerStatusKind: InterpretationKind | null;
  providerStatusAt: string | null;
  validatedAt: string | null;
  outForDeliveryAt: string | null;
  deliveredAt: string | null;
  returnStartedAt: string | null;
  returnedAt: string | null;
  cancelledAt: string | null;
  deliveryAttempts: number;
  attentionSince: string | null;
  lastSyncedAt: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  /** What can be done to it now — the server's rules. */
  actions: ShipmentAction[];
  events?: ShipmentEvent[];
}

export interface OrderDetail extends OrderBase {
  /** The language it was placed in; null for one placed before that was recorded. */
  locale: StoreLocale | null;
  /** Where the order came from (ADR 0026); null when nothing is known. */
  attribution?: OrderAttributionView | null;
  /** The code the order was placed with; null without one. */
  couponCode: string | null;
  /** What the coupon took off, carried by the lines; `price` is already net of it. */
  couponDiscount: number;
  /** The offer that made delivery free; null when none did, or once that offer is deleted. */
  deliveryOfferId: string | null;
  /** That offer's name when the order was placed — kept when it is renamed or deleted. */
  deliveryOfferName: string | null;
  products: OrderProduct[];
  statusHistory: StatusHistoryItem[];
  shipment: Shipment | null;
  decidedAt?: string | null;
  decidedByName?: string | null;
  confirmedByName?: string | null;
  /** Who the order was given to, newest first. */
  assignmentHistory?: AssignmentStep[];
  /** The customer's other orders placed within 24 hours of this one, cancelled ones too, oldest first. */
  samePhoneOrders?: PhoneTwin[];
  /** How the customer's orders went, this one included, and their tags. */
  customerRecord?: DeliveryRecord & { tags: Array<{ id: string; name: string; color: string }> };
  /** How deliveries to the order's commune went lately; null without a commune. */
  communeRecord?: (DeliveryRecord & { days: number }) | null;
  /** What the order earns; absent without finance:read, null for a cancelled order. */
  margin?: OrderMargin | null;
  /** Its online payments, oldest first; empty for an order never paid online. */
  payments?: OrderPayment[];
  /** Dinars the store still has to give back to the customer. */
  toRefund?: number;
  /** What Meta was told about the purchase; null when nothing was sent, tried or held back. */
  metaPurchase?: { state: "sent" | "failed" | "held_back"; at: string | null; stage: string | null; error: string | null; repeatOf: { id: string; orderNumber: string } | null } | null;
}

/** One online payment of an order. */
export interface OrderPayment {
  id: string;
  provider: string;
  live: boolean;
  state: PaymentState;
  amount: number;
  reference: string | null;
  /** The provider's fee the store paid; absent without finance:read. */
  storeFee?: number | null;
  /** `no_stock`: paid after its stock had gone back and was sold. `mismatch`: the provider answered another payment. */
  problem: string | null;
  /** Who paid, as they told the provider; null when it did not say. */
  payer: { name: string | null; email: string | null; phone: string | null } | null;
  createdAt: string;
  paidAt: string | null;
  refunded: number;
  refundedAt: string | null;
  refundedByName: string | null;
}

/** Another order of the same phone, from the day around an order. */
export interface PhoneTwin {
  id: string;
  orderNumber: string;
  createdAt: string;
  status: OrderStatus;
  total: number;
  products: string[];
  /** It has a product in common: most likely the same order placed twice. */
  sharesProduct: boolean;
}

/** One handover of an order to a team member, or back to nobody. */
export interface AssignmentStep {
  id: string;
  at: string;
  to: { id: string; name: string } | null;
  from: { id: string; name: string } | null;
  /** By the store's rule, by a manager, or taken back from a member who did not act in time. */
  way: "automatic" | "manual" | "take_back";
  byName: string | null;
}

/** A note between the merchant and the carrier's courier. */
export interface ShipmentRemark {
  content: string;
  createdAt: string | null;
}

export interface OrderPage {
  orders: OrderListItem[];
  nextCursor: string | null;
}

export interface OrderStageCounts {
  stages: Array<{ stage: OrderStage; count: number }>;
  needsAttention: number;
  archived: number;
  /** Orders still waiting whose customer asked to be called back. */
  callbacks: number;
  /** Of those, the ones whose callback time has come. */
  callbacksDue: number;
  /** Orders on no answer by their call: Call 1, Call 2, and Call 3 with every later call. */
  noAnswer: { call1: number; call2: number; call3OrMore: number };
  /** Of the parcels whose delivery ended, the share delivered, a whole percent; null before any ended. */
  deliveryRate: number | null;
}

/** What can be done to clear an order away, as the server decides it. */
export interface OrderRemoval {
  id: string;
  orderNumber: string;
  shipment: "none" | "open" | "closed";
  /** Only an order never handed to delivery. */
  deletable: boolean;
  /** A finished order — cancelled, or its delivery ended — not archived yet. */
  archivable: boolean;
  archivedAt: string | null;
  lines: number;
  restockUnits: number;
  reviews: number;
}

/** How one order of a handoff ended. */
export type HandoffItem =
  | { orderId: string; orderNumber: string; outcome: "accepted"; shipment: Shipment; validationError?: string }
  | { orderId: string; orderNumber: string; outcome: "unknown"; shipment: Shipment; message: string }
  | { orderId: string; orderNumber: string | null; outcome: "refused"; error: { code: string; message: string; context?: Record<string, unknown> } };

export interface BulkHandoff {
  results: HandoffItem[];
  summary: { accepted: number; unknown: number; refused: number };
}

export interface Driver {
  id: string;
  firstName: string;
  lastName: string;
  phone: string;
  phone2: string | null;
  vehicleType: "motorcycle" | "car" | "van" | null;
  status: "available" | "busy" | "inactive";
}

export interface CarrierCapabilities {
  homeDelivery: boolean;
  stopDesk: boolean;
  separateValidation: boolean;
  bulkCreate: number;
  parcelFields: { weight: boolean; fragile: boolean; remarks: boolean };
  limits: { maxAmount: number | null; maxDescription: number | null };
  update: boolean;
  cancel: boolean;
  remarks: { add: boolean; list: boolean };
  history: boolean;
  historyBatch: number;
  findByReference: boolean;
  updates: "webhook" | "pull";
  label: boolean;
  askReturn: boolean;
  requestNewAttempt: boolean;
  confirmReturn: boolean;
  stopDeskList: boolean;
  verifyConnection: boolean;
}

export interface DeliveryCompany {
  id: string;
  name: string;
  nameAr: string;
  code: string;
  active: boolean;
  isConnected: boolean;
  provider: string | null;
  supportsHomeDelivery: boolean;
  supportsStopDesk: boolean;
  autoValidate: boolean | null;
  capabilities: CarrierCapabilities | null;
}

export interface StopDesk {
  id: string;
  companyId: string;
  code: string;
  name: string;
  commune: string | null;
  wilayaId: number | null;
  address: string | null;
  active: boolean;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  phone2: string | null;
  wilayaId: number | null;
  communeId: string | null;
  wilaya: string;
  commune: string | null;
  address: string | null;
}

export interface ProductVariant {
  id: string;
  productId: string;
  variations: Record<string, string>;
  price: number;
  sku: string;
  inventory: number;
  active: boolean;
}

export interface Product {
  id: string;
  name: string;
  status: "DRAFT" | "ACTIVE" | "ARCHIVED";
  price: number;
  hasVariants: boolean;
  variants: ProductVariant[];
  inventory: number;
  totalInventory: number;
  trackInventory: boolean;
  shippingProfileId: string | null;
}

export interface ShippingRule {
  id: string;
  profileId: string;
  wilayaId: number;
  wilayaName: string;
  wilayaNameAr: string;
  homePrice: number;
  stopDeskPrice: number;
  homeEnabled: boolean;
  stopDeskEnabled: boolean;
}

export type { Commune, Wilaya } from "@/features/geography/types";

export type { CheckoutStatus, ContactChannel, RecoveryView };

/** One line of an abandoned basket, as the storefront captured it. */
export interface AbandonedOrderItem {
  productId: string;
  productName: string;
  variantId?: string | null;
  variantLabel?: string | null;
  quantity: number;
  unitPrice: number;
}

export interface AbandonedOrder {
  id: string;
  sessionId: string;
  customerName: string;
  phone: string;
  wilayaId: number | null;
  communeId: string | null;
  wilayaName: string | null;
  communeName: string | null;
  /** The only product, or the first line of the basket. Always set when known. */
  productId: string | null;
  productName: string | null;
  variantId: string | null;
  variantLabel: string | null;
  /** Cart value at abandonment: the basket subtotal, or one unit's price. */
  price: number | null;
  /** The whole basket. Null for a single-product checkout. */
  items: AbandonedOrderItem[] | null;
  /** Distinct lines in the basket. Null for a single-product checkout. */
  itemCount: number | null;
  deliveryType: DeliveryType | null;
  /** The provider the shopper went to pay with and did not; null when they left before choosing one. */
  paymentMethod?: string | null;
  status: CheckoutStatus;
  /** The order it became; the number alone once that order was deleted. */
  convertedOrderId: string | null;
  convertedOrderNumber: string | null;
  /** How many times the store called or wrote, and the last time. */
  recoveryAttempts: number;
  lastRecoveryAt: string | null;
  lastRecoveryChannel: ContactChannel | null;
  lastRecoveryByName: string | null;
  abandonedAt: string | null;
  /** The member following it up. */
  assigneeId: string | null;
  assigneeName: string | null;
  note: string | null;
  /** An order the same phone placed since, another way. */
  orderedSince: { id: string; orderNumber: string } | null;
  /** The same phone started a later checkout: the shopper is followed up from that one. */
  leftAgain?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AbandonedStats {
  views: Record<RecoveryView, number>;
  /** Shoppers who started a checkout and may still finish it. */
  stillOrdering: number;
  recoveredLately: { days: number; orders: number; value: number };
}

export interface FollowUpMember {
  userId: string;
  name: string;
}
