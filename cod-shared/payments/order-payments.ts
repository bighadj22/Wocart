/** An order's online payments, as its page shows them, and the money a store records as given back. */
import { and, asc, eq, sql } from "drizzle-orm";
import type { AppDb } from "../db/client";
import { orders, payments, users } from "../db/schema";
import { staffOf, type Author } from "../events/actor";
import { recordEvent } from "../events/record";
import { orderSnapshot } from "../events/snapshots";
import { dueOnDeliverySql, moneyToRefund, onlineMoney } from "./money";
import type { PaymentState } from "./model";
import { storedPayer, type Payer } from "./payer";
import { paymentSnapshot } from "./pending";

export interface OrderPayment {
  id: string;
  provider: string;
  live: boolean;
  state: PaymentState;
  /** Dinars. */
  amount: number;
  reference: string | null;
  /** The provider's fee the store paid, in dinars. */
  storeFee: number | null;
  /** `no_stock`: paid after its stock had gone back and was sold. `mismatch`: the provider answered another payment. */
  problem: string | null;
  /** Who paid, as they told the provider; null when it did not say. */
  payer: Payer | null;
  createdAt: string;
  paidAt: string | null;
  refunded: number;
  refundedAt: string | null;
  refundedByName: string | null;
}

interface OrderFacts {
  id: string;
  price: number;
  deliveryFee: number;
  codAmount: number;
  paidOnline: number;
  refundedOnline: number;
}

export interface OrderPayments {
  payments: OrderPayment[];
  /** What it brings in online, once delivered. */
  online: number;
  /** What the store still has to give back to the customer. */
  toRefund: number;
}

/** `cash`: what its parcel collects; null before it is handed over. `cameToNothing`: cancelled, or its parcel came back. */
export async function orderPayments(db: AppDb, order: OrderFacts, cash: number | null, cameToNothing: boolean): Promise<OrderPayments> {
  const rows = await db
    .select({ payment: payments, refundedByName: users.name })
    .from(payments)
    .leftJoin(users, eq(users.id, payments.refundedBy))
    .where(eq(payments.orderId, order.id))
    .orderBy(asc(payments.createdAt), asc(payments.id))
    .all();
  const money = {
    total: order.price + order.deliveryFee,
    paidOnline: order.paidOnline,
    refundedOnline: order.refundedOnline,
    cash: cash ?? order.codAmount,
    fees: rows.reduce((sum, { payment }) => sum + (payment.state === "paid" && payment.live ? (payment.storeFeeMinor ?? 0) / 100 : 0), 0),
  };
  return {
    payments: rows.map(({ payment, refundedByName }) => ({
      id: payment.id,
      provider: payment.provider,
      live: payment.live,
      state: payment.state,
      amount: payment.amountMinor / 100,
      reference: payment.reference,
      storeFee: payment.storeFeeMinor === null ? null : payment.storeFeeMinor / 100,
      problem: payment.problem,
      payer: storedPayer(payment.payerJson),
      createdAt: payment.createdAt,
      paidAt: payment.paidAt,
      refunded: payment.refundedMinor / 100,
      refundedAt: payment.refundedAt,
      refundedByName,
    })),
    online: onlineMoney(money),
    toRefund: moneyToRefund(money, cameToNothing),
  };
}

export type RefundOutcome = "recorded" | "not_found" | "not_refundable" | "too_much" | "changed";

/**
 * Writes down money the merchant gave back, at the provider or by hand: this
 * moves none. `refunded` is what the payment showed as given back when the
 * merchant read it, so one press is recorded once.
 */
export async function recordRefund(db: AppDb, input: { orderId: string; paymentId: string; amount: number; refunded: number; now: string }, author: Author): Promise<RefundOutcome> {
  const payment = await db.select().from(payments).where(and(eq(payments.id, input.paymentId), eq(payments.orderId, input.orderId))).get();
  if (!payment || !(await db.select({ id: orders.id }).from(orders).where(eq(orders.id, input.orderId)).get())) return "not_found";
  if (payment.state !== "paid" || !payment.live) return "not_refundable";
  const minor = input.amount * 100;
  const before = input.refunded * 100;
  if (payment.refundedMinor !== before) return "changed";
  if (before + minor > payment.amountMinor) return "too_much";
  const stands = sql`exists (select 1 from ${payments} where ${payments.id} = ${payment.id} and ${payments.refundedMinor} = ${before})`;
  const results = await db.batch([
    db.update(orders).set({ refundedOnline: sql`${orders.refundedOnline} + ${input.amount}`, revision: crypto.randomUUID(), updatedAt: input.now }).where(and(eq(orders.id, input.orderId), stands)),
    db.update(orders).set({ codAmount: dueOnDeliverySql() }).where(and(eq(orders.id, input.orderId), stands)),
    recordEvent(
      db,
      { type: "order.refunded", subjectId: input.orderId, orderId: input.orderId, occurredAt: input.now, ...author, data: { order: orderSnapshot(input.orderId), payment: paymentSnapshot(payment, minor) } },
      stands,
    ),
    db.update(payments).set({ refundedMinor: before + minor, refundedAt: input.now, refundedBy: staffOf(author.actor)?.id ?? null, updatedAt: input.now }).where(and(eq(payments.id, payment.id), eq(payments.refundedMinor, before))),
  ]);
  return ((results[3] as { meta?: { changes?: number } }).meta?.changes ?? 0) > 0 ? "recorded" : "changed";
}
