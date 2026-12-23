/**
 * What a Business Event says about its order and shipment: the facts as they
 * were when the event was recorded, never re-read later (Events context: "the
 * event keeps what was true").
 */

import { sql, type SQL } from "drizzle-orm";
import type { CustomFieldType } from "../checkout-form/policy";
import type { StoreLocale } from "../i18n/locales";
import type { OrderStatus } from "../orders/lifecycle";
import type { ShipmentKind } from "../shipments/model";

/**
 * Money as a Business Event carries it: an exact decimal string with its
 * currency, so no consumer meets a binary float or guesses the unit (ADR 0018).
 */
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
  offer: { id: string | null; name: string | null } | null;
  /** Units back in stock: refused at the door (Line Return), or put back when the order was cancelled or its parcel came back. */
  returnedQuantity: number;
}

export interface OrderSnapshot {
  id: string;
  number: string;
  status: OrderStatus;
  type: "online" | "offline";
  placedAt: string;
  /** The language the order was placed in; null for one placed before it was recorded. */
  locale: StoreLocale | null;
  customer: { id: string; name: string; phone: string; email: string | null };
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
  coupon: { code: string; discount: Money } | null;
  /** The offer that made delivery free. */
  freeDeliveryOffer: { id: string | null; name: string | null } | null;
  notes: string | null;
  customFields: { id: string; label: string; type: CustomFieldType; value: string }[];
  /** Calls to the customer without an answer: an order on no answer is at Call 1, Call 2… Kept once the order is decided. */
  unansweredCalls: number;
  /** When to call the customer back, while the order waits; null when no time is set. */
  callbackAt: string | null;
  /** The confirmation team member who has the order; null while it is with nobody. */
  assignee: { id: string; name: string } | null;
}

/** One payment made online, or money given back of it. */
export interface PaymentSnapshot {
  id: string;
  provider: string;
  amount: Money;
  /** Made with a test key: no money moved. */
  test: boolean;
}

/** A customer's review, as it reached the store. */
export interface ReviewSnapshot {
  id: string;
  product: { id: string; name: string };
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

export interface ShipmentSnapshot {
  id: string;
  kind: ShipmentKind;
  /** `provider` is null for a company kept from before carriers had adapters. */
  carrier: { companyId: string; name: string; provider: string | null } | null;
  driver: { id: string; name: string; phone: string } | null;
  trackingNumber: string | null;
  deliveryType: "home" | "stop_desk";
  stationCode: string | null;
  /** The cash the courier or driver collects. */
  codAmount: Money;
  /** The carrier's own words for where the parcel is, as last reported. */
  providerStatus: { value: string; label: string | null } | null;
  handedOffAt: string;
  outForDeliveryAt: string | null;
  deliveredAt: string | null;
  returnStartedAt: string | null;
  returnedAt: string | null;
  cancelledAt: string | null;
  deliveryAttempts: number;
}

/** A product, or one of its variants, as an order left its stock. */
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

/** What a shopper had filled in when they left the checkout. */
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

/**
 * A snapshot built by D1 itself, as part of the statement that records the
 * event: it reads the order or shipment exactly as the batch has left it at
 * that point, so the event can never disagree with what was committed.
 */
export class SqlJson<T> {
  /** Never set: carries the snapshot's shape for the type checker. */
  declare readonly shape?: T;
  constructor(readonly sql: SQL) {}
}

/** Money as the snapshots carry it. */
export const moneySql = (column: SQL) => sql`json_object('amount', printf('%.2f', ${column}), 'currency', 'DZD')`;
/** A moment as the snapshots carry it. */
export const instantSql = (column: SQL) => sql`strftime('%Y-%m-%dT%H:%M:%fZ', ${column})`;
const namedSql = (id: SQL, name: SQL) => sql`case when ${id} is null and ${name} is null then null else json_object('id', ${id}, 'name', ${name}) end`;

const orderJson = (orderId: SQL) => sql`(select json_object(
  'id', o.id,
  'number', o.order_number,
  'status', o.status,
  'type', o.order_type,
  'placedAt', ${instantSql(sql`o.created_at`)},
  'locale', o.locale,
  'customer', json_object('id', o.customer_id, 'name', o.customer_name, 'phone', o.phone, 'email', o.customer_email),
  'destination', json_object(
    'wilaya', json((select json_object('id', w.id, 'name', w.name, 'nameAr', w.name_ar) from wilayas w where w.id = o.wilaya_id)),
    'commune', json((select json_object('id', c.id, 'name', c.name, 'nameAr', c.name_ar) from communes c where c.id = o.commune_id)),
    'city', o.city,
    'address', o.address,
    'deliveryType', o.delivery_type,
    'stationCode', o.station_code
  ),
  'lines', json((select json_group_array(json(line)) from (
    select json_object(
      'id', op.id,
      'productId', op.product_id,
      'variantId', op.variant_id,
      'name', op.product_name,
      'variantLabel', op.variant_label,
      'sku', op.sku,
      'quantity', op.quantity,
      'unitPrice', ${moneySql(sql`op.price_per_unit`)},
      'discount', ${moneySql(sql`op.discount`)},
      'total', ${moneySql(sql`op.line_total`)},
      'gift', json(case when op.reward then 'true' else 'false' end),
      'offer', ${namedSql(sql`op.offer_id`, sql`op.offer_name`)},
      'returnedQuantity', op.returned_quantity
    ) as line
    from order_products op where op.order_id = o.id order by op.created_at, op.id
  ))),
  'subtotal', ${moneySql(sql`o.price`)},
  'deliveryFee', ${moneySql(sql`o.delivery_fee`)},
  'total', ${moneySql(sql`o.cod_amount`)},
  'payment', json_object('method', o.payment_method, 'paidOnline', ${moneySql(sql`o.paid_online`)}, 'refunded', ${moneySql(sql`o.refunded_online`)}, 'test', json(case when o.payment_test then 'true' else 'false' end)),
  'coupon', case when o.coupon_code is null then null else json_object('code', o.coupon_code, 'discount', ${moneySql(sql`o.coupon_discount`)}) end,
  'freeDeliveryOffer', ${namedSql(sql`o.delivery_offer_id`, sql`o.delivery_offer_name`)},
  'notes', o.notes,
  'customFields', case when json_valid(o.custom_fields_json) then json(o.custom_fields_json) else json('[]') end,
  'unansweredCalls', o.unanswered_calls,
  'callbackAt', ${instantSql(sql`o.callback_at`)},
  'assignee', json((select json_object('id', u.id, 'name', u.name) from users u where u.id = o.assignee_id))
) from orders o where o.id = ${orderId})`;

/** What the order costs, however it is paid. */
export function orderValue(order: Pick<OrderSnapshot, "subtotal" | "deliveryFee">): Money {
  return { amount: (Number(order.subtotal.amount) + Number(order.deliveryFee.amount)).toFixed(2), currency: "DZD" };
}

const idSql = (id: string | SQL) => (typeof id === "string" ? sql`${id}` : id);

/** The order as it stands where this statement runs in the batch. */
export function orderSnapshot(orderId: string | SQL): SqlJson<OrderSnapshot> {
  return new SqlJson(orderJson(idSql(orderId)));
}

const shipmentJson = (shipmentId: SQL) => sql`(select json_object(
  'id', s.id,
  'kind', s.kind,
  'carrier', json((select json_object('companyId', dc.id, 'name', dc.name, 'provider', dc.provider) from delivery_companies dc where dc.id = s.company_id)),
  'driver', json((select json_object('id', d.id, 'name', trim(d.first_name || ' ' || d.last_name), 'phone', d.phone) from drivers d where d.id = s.driver_id)),
  'trackingNumber', s.tracking_number,
  'deliveryType', s.delivery_type,
  'stationCode', s.station_code,
  'codAmount', ${moneySql(sql`s.cod_amount`)},
  'providerStatus', case when s.provider_status is null then null else json_object('value', s.provider_status, 'label', s.provider_status_label) end,
  'handedOffAt', ${instantSql(sql`s.created_at`)},
  'outForDeliveryAt', ${instantSql(sql`s.out_for_delivery_at`)},
  'deliveredAt', ${instantSql(sql`s.delivered_at`)},
  'returnStartedAt', ${instantSql(sql`s.return_started_at`)},
  'returnedAt', ${instantSql(sql`s.returned_at`)},
  'cancelledAt', ${instantSql(sql`s.cancelled_at`)},
  'deliveryAttempts', s.delivery_attempts
) from shipments s where s.id = ${shipmentId})`;

/** The shipment as it stands where this statement runs in the batch. */
export function shipmentSnapshot(shipmentId: string | SQL): SqlJson<ShipmentSnapshot> {
  return new SqlJson(shipmentJson(idSql(shipmentId)));
}

const reviewJson = (reviewId: SQL) => sql`(select json_object(
  'id', r.id,
  'product', json_object('id', r.product_id, 'name', (select p.name from products p where p.id = r.product_id)),
  'rating', r.rating,
  'title', r.title,
  'body', r.body,
  'status', r.status,
  'verified', json(case when r.verified then 'true' else 'false' end),
  'customerName', r.customer_name,
  'photos', (select count(*) from review_media m where m.review_id = r.id and m.kind = 'image'),
  'voiceNote', json(case when exists (select 1 from review_media m where m.review_id = r.id and m.kind = 'audio') then 'true' else 'false' end),
  'submittedAt', ${instantSql(sql`r.created_at`)}
) from reviews r where r.id = ${reviewId})`;

/** The review as it stands where this statement runs in the batch. */
export function reviewSnapshot(reviewId: string | SQL): SqlJson<ReviewSnapshot> {
  return new SqlJson(reviewJson(idSql(reviewId)));
}

const checkoutJson = (checkoutId: SQL) => sql`(select json_object(
  'id', a.id,
  'customer', json_object('name', a.customer_name, 'phone', a.phone),
  'destination', json_object('wilaya', a.wilaya_name, 'commune', a.commune_name),
  'lines', json(case
    when json_valid(a.items_json) and json_type(a.items_json) = 'array' then (
      select json_group_array(json_object(
        'productId', json_extract(i.value, '$.productId'),
        'variantId', json_extract(i.value, '$.variantId'),
        'name', coalesce(json_extract(i.value, '$.productName'), ''),
        'variantLabel', json_extract(i.value, '$.variantLabel'),
        'quantity', cast(coalesce(json_extract(i.value, '$.quantity'), 1) as integer)
      )) from json_each(a.items_json) i where i.type = 'object' and json_extract(i.value, '$.productId') is not null)
    when a.product_id is not null and a.product_name is not null then
      json_array(json_object('productId', a.product_id, 'variantId', a.variant_id, 'name', a.product_name, 'variantLabel', a.variant_label, 'quantity', 1))
    else '[]' end),
  'subtotal', case when a.price is null then null else ${moneySql(sql`a.price`)} end,
  'startedAt', ${instantSql(sql`a.created_at`)},
  'abandonedAt', ${instantSql(sql`a.abandoned_at`)}
) from abandoned_orders a where a.id = ${checkoutId})`;

/** The checkout as it stands where this statement runs in the batch. */
export function checkoutSnapshot(checkoutId: string | SQL): SqlJson<CheckoutSnapshot> {
  return new SqlJson(checkoutJson(idSql(checkoutId)));
}
