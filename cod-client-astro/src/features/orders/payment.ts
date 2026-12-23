/** How an order is paid, as the dashboard says it. */
import type { Translate } from "@/i18n/core";
import { CASH_ON_DELIVERY, paymentProviderName } from "../../../../cod-shared/payments/model";
import { orderTotal } from "./model";
import type { OrderBase, OrderPayment } from "./types";

type Paid = Pick<OrderBase, "paymentMethod" | "paymentTest" | "paidOnline" | "refundedOnline">;

export const isPaidOnline = (order: Paid): boolean => !!order.paymentMethod && order.paymentMethod !== CASH_ON_DELIVERY;

/** "Cash on delivery", or the provider's name; null from a server that does not say. */
export function paymentLabel(method: string | null | undefined, t: Translate): string | null {
  if (!method) return null;
  return method === CASH_ON_DELIVERY ? t("payment.cod") : paymentProviderName(method);
}

export type PaymentStanding = "cash" | "test" | "refunded" | "partly_refunded" | "paid";

export function paymentStanding(order: Paid): PaymentStanding {
  if (!isPaidOnline(order)) return "cash";
  const [paid, refunded] = [order.paidOnline ?? 0, order.refundedOnline ?? 0];
  if (paid === 0) return "test";
  return refunded === 0 ? "paid" : refunded >= paid ? "refunded" : "partly_refunded";
}

/** What the customer still owes at the door: the server's own figure, the whole total when it gives none. */
export const leftToCollect = (order: Pick<OrderBase, "price" | "deliveryFee" | "codAmount">): number => order.codAmount ?? orderTotal(order);

/** Dinars of a payment that can still be recorded as given back. */
export const refundable = (payment: OrderPayment): number => (payment.state === "paid" && payment.live ? payment.amount - payment.refunded : 0);

export function refundError(cause: unknown, t: Translate): string {
  const code = (cause as { code?: string } | null)?.code;
  if (code === "ORDER_CHANGED") return t("payment.refund.error_changed");
  if (code === "REFUND_TOO_MUCH") return t("payment.refund.error_too_much");
  return t("payment.refund.error");
}
