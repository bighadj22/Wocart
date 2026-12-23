/**
 * An order's money when some of it was paid online — one rule, read by the
 * handoff, the finance pages, the ads report and the order's own page:
 *
 * - what is left to collect at the door is the order's total less the online
 *   money the store keeps (paid less refunded), never under zero;
 * - what a delivered order brought in is the cash collected and the online
 *   money kept, up to the order's total, less the provider's fee the store
 *   paid. Money over the total is the customer's, and is counted nowhere.
 *
 * A payment made with a test key moves no money: the order's `paid_online`
 * stays zero and the courier collects everything.
 */
import { sql, type SQL } from "drizzle-orm";
import { orders, payments, shipments } from "../db/schema";

/** What the customer owes for the order: the products and the delivery. */
const orderTotalSql = sql`(${orders.price} + ${orders.deliveryFee})`;

/** Cash left to collect for an order that comes to `total`. */
export const dueOnDeliverySql = (total: SQL = orderTotalSql) => sql<number>`max(0, ${total} - (${orders.paidOnline} - ${orders.refundedOnline}))`;

/** `dueOnDeliverySql`, for an order already read. */
export const dueOnDelivery = (order: { price: number; deliveryFee: number; paidOnline: number; refundedOnline: number }): number =>
  Math.max(0, order.price + order.deliveryFee - (order.paidOnline - order.refundedOnline));

/** What its parcel is worth, when that is more than the cash it collects. */
export const worthOf = (order: { price: number; deliveryFee: number; paidOnline: number }): { worth?: number } => (order.paidOnline > 0 ? { worth: order.price + order.deliveryFee } : {});

/** What a parcel's order brings in online, beside the cash the parcel collects. */
export const onlineMoneySql = sql<number>`case when ${orders.paidOnline} = 0 then 0 else
  max(0, min(${orders.paidOnline} - ${orders.refundedOnline}, ${orderTotalSql} - coalesce(${shipments.codAmount}, ${orders.codAmount})))
  - (select total(${payments.storeFeeMinor}) / 100 from ${payments} where ${payments.orderId} = ${orders.id} and ${payments.state} = 'paid' and ${payments.live} = 1) end`;

export interface OrderMoney {
  /** The products and the delivery. */
  total: number;
  paidOnline: number;
  refundedOnline: number;
  /** The cash the parcel carries, or what the order leaves to collect before it is handed over. */
  cash: number;
  /** The provider's fees the store paid, in dinars. */
  fees: number;
}

/** `onlineMoneySql`, for an order already read. */
export function onlineMoney({ total, paidOnline, refundedOnline, cash, fees }: OrderMoney): number {
  return paidOnline === 0 ? 0 : Math.max(0, Math.min(paidOnline - refundedOnline, total - cash)) - fees;
}

/** What to give back to the customer: everything kept when the order came to nothing, else what is over its total. */
export function moneyToRefund({ total, paidOnline, refundedOnline, cash }: Omit<OrderMoney, "fees">, cameToNothing: boolean): number {
  const kept = paidOnline - refundedOnline;
  return Math.max(0, cameToNothing ? kept : Math.min(kept, kept + cash - total));
}
