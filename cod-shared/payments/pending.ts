/**
 * An order waiting to be paid online (migration 0105). It is kept outside
 * `orders`, so nothing calls, ships, counts or announces it, and becomes an
 * order in one batch once its payment was read as paid.
 *
 * Its stock is taken and its rows are priced before the shopper is sent to
 * pay: placing it writes them, and has nothing left to refuse. Every change
 * is claimed on the state it was read in: a batch whose claim no longer
 * holds breaks the table's own check and rolls back whole.
 */
import { and, asc, desc, eq, gt, isNull, or, sql, type SQL } from "drizzle-orm";
import type { AppDb } from "../db/client";
import type { Author } from "../events/actor";
import { recordEvent } from "../events/record";
import { orderSnapshot, type PaymentSnapshot } from "../events/snapshots";
import { isStockShortfall } from "../queries/order-stock";
import { CouponNotApplicableError, raisedCouponRefusal } from "../queries/checkout-coupon";
import { CheckoutAlreadyPlacedError, findOrCreateCustomer, takeStockStatements, writeOrderStatements, type StoreOrderPlan } from "../queries/store";
import { MAX_ORDER_NUMBER_DRAWS, drawOrderNumber, isOrderNumberCollision } from "../lib/order-number";
import { abandonedOrders, customers, orderAttempts, orders, payments, pendingOrders, productVariants, products, stockMovements, stores } from "../db/schema";
import { dueOnDeliverySql } from "./money";
import { PAYMENT_WAIT_MAX_MS, PAYMENT_WAIT_MS } from "./model";
import { UNKNOWN_PAYER, customerEmailFrom, type Payer } from "./payer";
import type { ProviderPayment } from "./provider";

type BatchStatement = Parameters<AppDb["batch"]>[0][number];
export type PendingOrder = typeof pendingOrders.$inferSelect;
export type Payment = typeof payments.$inferSelect;

/** What the platform does by itself for a shopper's order. */
const SYSTEM: Author = { actor: { kind: "system", id: null, name: null }, origin: "storefront" };

const later = (iso: string, ms: number) => new Date(Date.parse(iso) + ms).toISOString();
const batch = (db: AppDb, statements: BatchStatement[]) => db.batch(statements as [BatchStatement, ...BatchStatement[]]);

function said(error: unknown): string {
  const texts: string[] = [];
  for (let cause: unknown = error; cause instanceof Error; cause = cause.cause) texts.push(cause.message);
  return texts.join(" ");
}

/** The shopper already has an order waiting for its payment. */
export class AlreadyWaitingError extends Error {
  constructor(readonly phone: string) {
    super("This phone already has an order waiting for its payment");
    this.name = "AlreadyWaitingError";
  }
}

/** Dinars to pay online for a planned order: a whole number, or null when it cannot be paid online. */
export function onlineTotal(plan: Pick<StoreOrderPlan, "row">): number | null {
  const total = plan.row.price + (plan.row.deliveryFee ?? 0);
  return Number.isInteger(total) && total > 0 ? total : null;
}

export interface PaymentStart {
  provider: string;
  live: boolean;
  currency: string;
}

const firstPayment = (db: AppDb, orderId: string, total: number, start: PaymentStart, now: string) => {
  const id = crypto.randomUUID();
  return { id, insert: db.insert(payments).values({ id, orderId, provider: start.provider, live: start.live, amountMinor: total * 100, currency: start.currency, createdAt: now, updatedAt: now }) };
};

/**
 * Keeps a planned order until it is paid: takes its stock, holds its coupon's
 * use, and writes its first payment. The shopper's checkout is kept beside it
 * as one that may be left, so an order nobody pays is followed up. `request`
 * is what the shopper asked for, told apart from another request of the same
 * checkout (`waitingOf`).
 */
export async function holdForPayment(db: AppDb, planned: StoreOrderPlan, start: PaymentStart, now: string, request?: string): Promise<{ orderId: string; orderNumber: string; paymentId: string; total: number }> {
  const total = onlineTotal(planned);
  if (total === null) throw new Error("An order paid online comes to whole dinars");
  const session = planned.checkoutSession ?? `payment:${planned.id}`;
  const plan: StoreOrderPlan = { ...planned, checkoutSession: session };
  const { row } = plan;
  const payment = firstPayment(db, plan.id, total, start, now);
  const bought = plan.lines.filter((line) => !line.reward);
  const first = bought[0]!;

  for (let attempt = 1; ; attempt += 1) {
    const orderNumber = drawOrderNumber(now);
    try {
      await batch(db, [
        db.insert(pendingOrders).values({
          id: plan.id,
          orderNumber: sql`(select ${orderNumber} where not exists (select 1 from ${orders} where ${orders.orderNumber} = ${orderNumber}))`,
          phone: row.phone,
          provider: start.provider,
          total,
          couponId: row.couponId ?? null,
          checkoutKey: row.checkoutKey ?? null,
          checkoutSession: session,
          submissionJson: JSON.stringify({ ...plan, request }),
          endsAt: later(now, PAYMENT_WAIT_MS),
          createdAt: now,
          updatedAt: now,
        }),
        ...takeStockStatements(db, plan.stock),
        payment.insert,
        db
          .insert(abandonedOrders)
          .values({
            id: crypto.randomUUID(),
            sessionId: session,
            customerName: row.customerName,
            phone: row.phone,
            wilayaId: row.wilayaId ?? null,
            communeId: row.communeId ?? null,
            wilayaName: sql`(select name_ar from wilayas where id = ${row.wilayaId ?? null})`,
            communeName: sql`(select name_ar from communes where id = ${row.communeId ?? null})`,
            productId: first.productId ?? null,
            productName: first.productName,
            variantId: first.variantId ?? null,
            variantLabel: first.variantLabel ?? null,
            price: row.price,
            itemsJson: JSON.stringify(bought.map((line) => ({ productId: line.productId, productName: line.productName, variantId: line.variantId, variantLabel: line.variantLabel, quantity: line.quantity, unitPrice: line.pricePerUnit }))),
            itemCount: bought.length,
            deliveryType: row.deliveryType ?? null,
            fbc: row.fbc ?? null,
            fbp: row.fbp ?? null,
            ipAddress: row.ipAddress ?? null,
            userAgent: row.userAgent ?? null,
            paymentMethod: start.provider,
            createdAt: now,
            updatedAt: now,
          })
          .onConflictDoUpdate({ target: abandonedOrders.sessionId, set: { paymentMethod: start.provider, updatedAt: now } }),
      ]);
      return { orderId: plan.id, orderNumber, paymentId: payment.id, total };
    } catch (error) {
      const text = said(error);
      const refusal = raisedCouponRefusal(error);
      if (refusal) throw new CouponNotApplicableError(refusal);
      if (/pending_orders\.phone/.test(text)) throw new AlreadyWaitingError(row.phone);
      if (/pending_orders\.checkout_key/.test(text) && row.checkoutKey) throw new CheckoutAlreadyPlacedError(row.checkoutKey);
      if (attempt >= MAX_ORDER_NUMBER_DRAWS || !/pending_orders\.order_number/.test(text)) throw error;
    }
  }
}

export const pendingOrder = async (db: AppDb, id: string): Promise<PendingOrder | null> => (await db.select().from(pendingOrders).where(eq(pendingOrders.id, id)).get()) ?? null;
export const paymentsOf = (db: AppDb, orderId: string): Promise<Payment[]> => db.select().from(payments).where(eq(payments.orderId, orderId)).orderBy(desc(payments.createdAt), desc(payments.id)).all();
const paymentRow = async (db: AppDb, id: string): Promise<Payment | null> => (await db.select().from(payments).where(eq(payments.id, id)).get()) ?? null;

/** The orders waiting for this phone's payment, or placed by this checkout: at most one of each. */
export async function waitingOf(db: AppDb, shopper: { phone: string; checkoutKey?: string }): Promise<Array<{ id: string; phone: string; checkoutKey: string | null; request: string | null }>> {
  return db
    .select({ id: pendingOrders.id, phone: pendingOrders.phone, checkoutKey: pendingOrders.checkoutKey, request: sql<string | null>`json_extract(${pendingOrders.submissionJson}, '$.request')` })
    .from(pendingOrders)
    .where(and(eq(pendingOrders.state, "waiting"), shopper.checkoutKey ? or(eq(pendingOrders.phone, shopper.phone), eq(pendingOrders.checkoutKey, shopper.checkoutKey)) : eq(pendingOrders.phone, shopper.phone)))
    .all();
}

/** Another attempt at an order still waiting: it waits a little longer, never past the longest wait. Null when it waits no more. */
export async function payAgain(db: AppDb, id: string, start: PaymentStart, now: string): Promise<{ paymentId: string; total: number } | null> {
  const pending = await pendingOrder(db, id);
  if (pending?.state !== "waiting") return null;
  const latest = later(pending.createdAt, PAYMENT_WAIT_MAX_MS);
  if (now >= latest) return null;
  const wanted = later(now, PAYMENT_WAIT_MS);
  const payment = firstPayment(db, id, pending.total, start, now);
  await batch(db, [claim(db, id, "waiting", { state: "waiting", endsAt: wanted < latest ? wanted : latest, updatedAt: now }), payment.insert]);
  return { paymentId: payment.id, total: pending.total };
}

/** The provider gave a place to pay. False when the attempt was given up meanwhile: nobody may be sent there. */
export async function paymentOpened(db: AppDb, id: string, opened: { reference: string; payUrl: string }, now: string): Promise<boolean> {
  const result = await db.update(payments).set({ state: "waiting", reference: opened.reference, payUrl: opened.payUrl, updatedAt: now }).where(and(eq(payments.id, id), eq(payments.state, "creating")));
  return ((result as { meta?: { changes?: number } }).meta?.changes ?? 0) > 0;
}

/** The attempt is over with nothing paid. */
export async function paymentClosed(db: AppDb, id: string, state: "failed" | "expired", problem: string | null, now: string): Promise<void> {
  await db.update(payments).set({ state, problem, checkedAt: now, updatedAt: now }).where(and(eq(payments.id, id), sql`${payments.state} <> 'paid'`));
}

/** Moves a waiting order on from the state it was read in; read in another meanwhile, the whole batch is refused. */
function claim(db: AppDb, id: string, from: PendingOrder["state"], to: { state: PendingOrder["state"]; updatedAt: string; endsAt?: string; orderNumber?: string; checkoutKey?: null }): BatchStatement {
  return db
    .update(pendingOrders)
    .set({ ...to, state: sql`case when ${pendingOrders.state} = ${from} then ${to.state} else 'claimed' end` })
    .where(eq(pendingOrders.id, id));
}
const claimLost = (error: unknown) => /CHECK constraint failed: state IN \('waiting'/.test(said(error));

const orderOf = (db: AppDb, id: string) => db.select({ id: orders.id }).from(orders).where(eq(orders.id, id)).get();

/** A row it names may have been deleted while it waited: the order keeps the name, not the link. */
const kept = (table: string, id: string | null | undefined): SQL => sql`(select id from ${sql.raw(table)} where id = ${id ?? null})`;

interface PaidWith {
  payment: Payment;
  read: ProviderPayment;
  /** Null when the provider knows one and did not say in time (`payersToRead`). */
  payer: Payer | null;
  /** Paid after its stock went back and was sold: the order is made all the same, and says so. */
  withoutStock?: boolean;
}

const paidStatement = (db: AppDb, { payment, read, payer, withoutStock }: PaidWith, now: string): BatchStatement =>
  db
    .update(payments)
    .set({ state: "paid", paidAt: now, checkedAt: now, updatedAt: now, storeFeeMinor: read.storeFeeMinor, shopperFeeMinor: read.shopperFeeMinor, payerJson: payer && JSON.stringify(payer), problem: withoutStock ? "no_stock" : null })
    .where(and(eq(payments.id, payment.id), sql`${payments.state} <> 'paid'`));

/** The payment as an event tells of it: `minor` of it, when only some was given back. */
export const paymentSnapshot = (payment: Payment, minor: number = payment.amountMinor): PaymentSnapshot => ({ id: payment.id, provider: payment.provider, amount: { amount: (minor / 100).toFixed(2), currency: "DZD" }, test: !payment.live });

const orderPaid = (db: AppDb, payment: Payment, now: string, when?: SQL): BatchStatement =>
  recordEvent(db, { type: "order.paid", subjectId: payment.orderId, orderId: payment.orderId, occurredAt: now, ...SYSTEM, data: { order: orderSnapshot(payment.orderId), payment: paymentSnapshot(payment) } }, when);

/** The batch that makes the order, paid or to be paid in cash. */
async function placementStatements(db: AppDb, pending: PendingOrder, paid: PaidWith | null, orderNumber: string, now: string): Promise<BatchStatement[]> {
  const plan = JSON.parse(pending.submissionJson) as StoreOrderPlan;
  const { row } = plan;
  const payer = paid?.payer ?? null;
  const customer = await findOrCreateCustomer(db, { phone: row.phone, name: row.customerName, email: row.customerEmail ?? customerEmailFrom(payer, row.phone) ?? undefined, wilayaId: row.wilayaId!, communeId: row.communeId ?? undefined });
  const confirmed = paid !== null && ((await db.select({ on: stores.confirmPaidOrders }).from(stores).limit(1).get())?.on ?? true);
  const revision = crypto.randomUUID();
  const free = row.checkoutKey ? sql`(select ${row.checkoutKey} where not exists (select 1 from ${orders} where ${orders.checkoutKey} = ${row.checkoutKey}))` : null;

  const statements: BatchStatement[] = [
    claim(db, pending.id, pending.state, { state: "placed", updatedAt: now, orderNumber }),
    ...writeOrderStatements(db, plan, {
      orderNumber,
      now,
      stock: pending.state !== "waiting" && !paid?.withoutStock ? takeStockStatements(db, plan.stock.map((taken) => ({ ...taken, now }))) : [],
      stockTakenAt: pending.state === "waiting" ? pending.createdAt : now,
      row: {
        customerId: customer!.id,
        customerEmail: row.customerEmail ?? payer?.email ?? null,
        couponId: kept("coupons", row.couponId),
        deliveryOfferId: kept("offers", row.deliveryOfferId),
        communeId: kept("communes", row.communeId),
        landingPageId: kept("landing_pages", row.landingPageId),
        checkoutKey: free,
        ...(paid ? { paymentMethod: pending.provider, ...(paid.payment.live ? { paidOnline: pending.total, codAmount: 0 } : { paymentTest: true }) } : {}),
        ...(confirmed ? { assigneeId: null, assignedAt: null } : {}),
      },
      lines: plan.lines.map((line) => ({ ...line, productId: kept("products", line.productId), variantId: kept("product_variants", line.variantId), offerId: kept("offers", line.offerId) })),
    }),
  ];
  statements.push(db.update(orderAttempts).set({ orderId: pending.id, orderNumber }).where(and(eq(orderAttempts.phone, pending.phone), eq(orderAttempts.orderNumber, pending.orderNumber))));
  if (paid) statements.push(paidStatement(db, paid, now), orderPaid(db, paid.payment, now));
  if (confirmed) {
    statements.push(
      db.update(orders).set({ status: "confirmed", decidedAt: now, confirmedAt: now, revision }).where(eq(orders.id, pending.id)),
      recordEvent(db, { type: "order.confirmed", subjectId: pending.id, orderId: pending.id, occurredAt: now, ...SYSTEM, data: { order: orderSnapshot(pending.id), previousStatus: "new" } }),
    );
  }
  return statements;
}

/** Makes the order, once: `already` when another request made it first. */
async function place(db: AppDb, id: string, paid: PaidWith | null, now: string): Promise<"placed" | "already"> {
  let withoutStock = false;
  let orderNumber: string | null = null;
  for (let attempt = 1; ; attempt += 1) {
    const pending = await pendingOrder(db, id);
    if (!pending) throw new Error(`No order ${id} waits for a payment`);
    if (await orderOf(db, id)) return "already";
    try {
      await batch(db, await placementStatements(db, pending, paid && { ...paid, withoutStock }, orderNumber ?? pending.orderNumber, now));
      return "placed";
    } catch (error) {
      if (attempt >= MAX_ORDER_NUMBER_DRAWS) throw error;
      if (await orderOf(db, id)) return "already";
      const refusal = paid ? null : raisedCouponRefusal(error);
      if (refusal) throw new CouponNotApplicableError(refusal);
      if (paid && !withoutStock && isStockShortfall(error)) withoutStock = true;
      else if (isOrderNumberCollision(error)) orderNumber = drawOrderNumber(now);
      else if (!claimLost(error)) throw error;
    }
  }
}

/** The payer's email, for an order and a customer that have none: what is there is never replaced. */
function payerEmail(db: AppDb, orderId: string, payer: Payer | null): BatchStatement[] {
  if (!payer?.email) return [];
  const theirs = payer.phone;
  return [
    db.update(orders).set({ customerEmail: payer.email }).where(and(eq(orders.id, orderId), isNull(orders.customerEmail))),
    ...(theirs ? [db.update(customers).set({ email: payer.email }).where(and(isNull(customers.email), eq(customers.phone, theirs), sql`${customers.id} = (select ${orders.customerId} from ${orders} where ${orders.id} = ${orderId})`))] : []),
  ];
}

/** Paid payments whose payer is still to be read, for a day after they were paid. The one asked longest ago comes first, so one nobody can read keeps no other waiting. */
export const payersToRead = (db: AppDb, since: string, most: number): Promise<Payment[]> =>
  db.select().from(payments).where(and(eq(payments.state, "paid"), isNull(payments.payerJson), gt(payments.paidAt, since))).orderBy(asc(payments.checkedAt)).limit(most).all();

/** Who paid, read after the order was made. */
export async function payerRead(db: AppDb, payment: Pick<Payment, "id" | "orderId">, payer: Payer): Promise<void> {
  await batch(db, [db.update(payments).set({ payerJson: JSON.stringify(payer) }).where(and(eq(payments.id, payment.id), isNull(payments.payerJson))), ...payerEmail(db, payment.orderId, payer)]);
}

/** Money for an order that exists already: turned into cash on delivery meanwhile, or paid a second time. */
async function creditOrder(db: AppDb, pending: PendingOrder, paid: PaidWith, now: string): Promise<void> {
  const { payment } = paid;
  const notYet = sql`exists (select 1 from ${payments} where ${payments.id} = ${payment.id} and ${payments.state} <> 'paid')`;
  const credited = db.update(orders).set({ paymentMethod: pending.provider, revision: crypto.randomUUID(), updatedAt: now, ...(payment.live ? { paidOnline: sql`${orders.paidOnline} + ${pending.total}` } : { paymentTest: true }) });
  await batch(db, [
    credited.where(and(eq(orders.id, pending.id), notYet)),
    ...payerEmail(db, pending.id, paid.payer),
    db.update(orders).set({ codAmount: dueOnDeliverySql() }).where(and(eq(orders.id, pending.id), notYet)),
    orderPaid(db, payment, now, notYet),
    paidStatement(db, paid, now),
  ]);
}

/** The payment read is the one asked for: its amount, currency, mode, and our id when the provider hands it back. */
export function isPaymentOf(payment: Payment, read: ProviderPayment): boolean {
  return (
    read.reference === payment.reference &&
    read.amountMinor === payment.amountMinor &&
    read.currency === payment.currency &&
    read.live === payment.live &&
    (read.paymentId === null || read.paymentId === payment.id)
  );
}

/**
 * Writes down what the provider says of a payment, whoever asked it and how
 * many at once. The first time it is read as paid, its order is made. `payer`
 * is who the provider says paid, when it said so in time.
 */
export async function settlePayment(db: AppDb, paymentId: string, read: ProviderPayment, now: string, payer: Payer | null = null): Promise<Payment> {
  const payment = await paymentRow(db, paymentId);
  if (!payment) throw new Error(`No payment ${paymentId}`);
  if (payment.state === "paid") return payment;
  if (!isPaymentOf(payment, read)) {
    console.error(`[payments] ${payment.provider} answered another payment for ${payment.id}: nothing is recorded as paid`);
    await db.update(payments).set({ problem: "mismatch", checkedAt: now, updatedAt: now }).where(eq(payments.id, payment.id));
  } else if (read.state === "paid") {
    const paid = { payment, read, payer: payer ?? (read.payerId === null ? UNKNOWN_PAYER : null) };
    if ((await place(db, payment.orderId, paid, now)) === "already") {
      await creditOrder(db, (await pendingOrder(db, payment.orderId))!, paid, now);
    }
  } else if (read.state === "waiting") {
    await db.update(payments).set({ checkedAt: now }).where(and(eq(payments.id, payment.id), sql`${payments.state} <> 'paid'`));
  } else {
    await paymentClosed(db, payment.id, read.state, null, now);
  }
  return (await paymentRow(db, paymentId))!;
}

/** The shopper pays in cash after all. Its open payments are closed at the provider first. */
export async function placeInCash(db: AppDb, id: string, now: string): Promise<"placed" | "already"> {
  return place(db, id, null, now);
}

/** A deleted product has no stock to give back to, and keeps no movement of it. */
function giveBack(db: AppDb, taken: StoreOrderPlan["stock"][number], reference: string, now: string): BatchStatement[] {
  const table = taken.variantId === null ? products : productVariants;
  const itemId = taken.variantId ?? taken.productId;
  return [
    db.insert(stockMovements).select(
      sql`select ${crypto.randomUUID()}, ${taken.productId}, ${taken.variantId}, 'ORDER_CANCELLED', ${taken.quantity}, inventory, inventory + ${taken.quantity}, null, ${reference}, 'system', 'النظام', ${now} from ${table} where id = ${itemId}`,
    ),
    taken.variantId === null
      ? db.update(products).set({ inventory: sql`${products.inventory} + ${taken.quantity}`, updatedAt: now }).where(eq(products.id, itemId))
      : db.update(productVariants).set({ inventory: sql`${productVariants.inventory} + ${taken.quantity}`, updatedAt: now }).where(eq(productVariants.id, itemId)),
  ];
}

/** Nobody paid: the stock, the coupon's use and the checkout's key go back, and the checkout is left to follow up. False when it no longer waited. */
export async function endPendingOrder(db: AppDb, id: string, now: string): Promise<boolean> {
  const pending = await pendingOrder(db, id);
  if (pending?.state !== "waiting") return false;
  const plan = JSON.parse(pending.submissionJson) as StoreOrderPlan;
  const statements: BatchStatement[] = [claim(db, id, "waiting", { state: "ended", updatedAt: now, checkoutKey: null })];
  for (const taken of plan.stock) statements.push(...giveBack(db, taken, id, now));
  try {
    await batch(db, statements);
    return true;
  } catch (error) {
    if (claimLost(error)) return false;
    throw error;
  }
}
