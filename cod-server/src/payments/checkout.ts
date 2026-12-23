/**
 * An order paid online, from the checkout to the order: opened at the
 * provider, read from it whenever something says it is time (its webhook, the
 * shopper coming back, the schedule), and given up when nobody pays. What is
 * written, and that it is written once, is `cod-shared/payments/pending`.
 */
import type { AppDb } from "@/db";
import type { Env } from "@/types";
import { and, asc, eq, inArray, isNull, lt, lte, ne, or, sql } from "drizzle-orm";
import { payments, pendingOrders, stores } from "@/db/schema";
import { AppError, BusinessLogicError, ConflictError } from "@/lib/errors/classes";
import { ERROR_CATEGORIES, ERROR_CODES } from "../../../cod-shared/errors/codes";
import type { StoreLocale } from "../../../cod-shared/i18n/locales";
import { CASH_ON_DELIVERY, PAYMENT_WAIT_MS, paymentProviderName } from "../../../cod-shared/payments/model";
import { UNKNOWN_PAYER, type Payer } from "../../../cod-shared/payments/payer";
import { PaymentProviderError, type PaymentRequest, type ProviderPayment } from "../../../cod-shared/payments/provider";
import { AlreadyWaitingError, endPendingOrder, holdForPayment, isPaymentOf, payAgain, payerRead, payersToRead, paymentClosed, paymentOpened, paymentsOf, pendingOrder, placeInCash, settlePayment, waitingOf, type Payment, type PendingOrder } from "../../../cod-shared/payments/pending";
import { acceptsCash } from "../../../cod-shared/queries/cash-on-delivery";
import type { StoreOrderPlan } from "../../../cod-shared/queries/store";
import { storefrontPath } from "../../../cod-shared/storefront/routes";
import { paymentSetup, type PaymentSetup, type PaymentSetups } from "./registry";

export interface PaymentContext {
  db: AppDb;
  storeId: string;
  /** This server's public origin, where providers send their webhooks. */
  origin: string | undefined;
  now: Date;
  /** Tests give their own. */
  setups?: PaymentSetups;
}

export const paymentContext = (env: Pick<Env, "WORKER_SELF_URL" | "PAYMENT_WEBHOOKS_ORIGIN">, db: AppDb, storeId: string, now = new Date()): PaymentContext => ({ db, storeId, origin: env.PAYMENT_WEBHOOKS_ORIGIN || env.WORKER_SELF_URL, now });

const iso = (ctx: PaymentContext) => ctx.now.toISOString();
const setupOf = (ctx: PaymentContext, key: string) => (ctx.setups ?? paymentSetup)(ctx.db, ctx.storeId, key);

const UNAVAILABLE = {
  off: (name: string) => `${name} is not offered by this store`,
  amount: (name: string) => `This total cannot be paid with ${name}`,
  cash_only: (name: string) => `This order cannot be paid with ${name}`,
  online_only: () => "This store takes no cash on delivery",
};
export const unavailable = (method: string, reason: keyof typeof UNAVAILABLE) =>
  new ConflictError(UNAVAILABLE[reason](paymentProviderName(method)), ERROR_CODES.PAYMENT_METHOD_UNAVAILABLE, { method, reason });
export const providerFailed = (method: string) => new AppError(`${paymentProviderName(method)} could not open the payment`, ERROR_CODES.PAYMENT_PROVIDER_FAILED, ERROR_CATEGORIES.SYSTEM, 502, { method });
/** Neither cash nor online: nobody could order. */
export const noWayToPay = () => new ConflictError("Shoppers would have no way left to pay", ERROR_CODES.NO_WAY_TO_PAY);
const notWaiting = () => new ConflictError("This order no longer waits for a payment", ERROR_CODES.PAYMENT_NOT_WAITING);

/** Refused before anything is written: the method is on, and takes this total. */
export async function assertPayable(ctx: PaymentContext, method: string, total: number | null): Promise<PaymentSetup> {
  const setup = await setupOf(ctx, method);
  if (!setup?.enabled) throw unavailable(method, "off");
  if (total === null || total * 100 < setup.provider.capabilities.minimumMinor || !setup.provider.capabilities.currencies.includes("DZD")) throw unavailable(method, "amount");
  return setup;
}

/** A provider is told an address only when the internet can reach it. */
function webhookUrl(ctx: PaymentContext, method: string): string | null {
  try {
    const url = new URL(`/webhooks/payments/${method}`, ctx.origin);
    return url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

/** Where the shopper comes back to: the storefront's own payment page, told which order. */
export async function returnUrlOf(db: AppDb, storeId: string, given: string | undefined): Promise<string> {
  if (given) return given;
  const store = await db.select({ domain: stores.domain }).from(stores).where(eq(stores.id, storeId)).get();
  if (!store?.domain) throw new BusinessLogicError("The storefront gave no address to come back to after paying, and the store has no domain", ERROR_CODES.REQUIRED_FIELD_MISSING, { field: "paymentReturnUrl" });
  return `https://${store.domain.replace(/^https?:\/\//, "").replace(/\/.*$/, "")}${storefrontPath("payment")}`;
}

interface Opening {
  setup: PaymentSetup;
  paymentId: string;
  orderId: string;
  orderNumber: string;
  total: number;
  customer: PaymentRequest["customer"];
  locale: StoreLocale;
  returnUrl: string;
}

const customerOf = ({ row }: Pick<StoreOrderPlan, "row">): PaymentRequest["customer"] => ({ name: row.customerName, phone: row.phone, email: row.customerEmail ?? null });

/** Asks the provider for a place to pay. Without one, the attempt is over. */
async function open(ctx: PaymentContext, { setup, paymentId, orderId, orderNumber, total, customer, locale, returnUrl }: Opening): Promise<string> {
  const { provider, feePayer } = setup;
  const back = new URL(returnUrl);
  back.searchParams.set("order", orderId);
  try {
    const opened = await provider.create({
      paymentId,
      amountMinor: total * 100,
      currency: "DZD",
      locale,
      description: orderNumber,
      feePayer,
      customer,
      paidUrl: back.href,
      failedUrl: back.href,
      webhookUrl: webhookUrl(ctx, provider.key),
    });
    if (await paymentOpened(ctx.db, paymentId, opened, iso(ctx))) return opened.payUrl;
    await provider.close(opened.reference);
  } catch (error) {
    if (!(error instanceof PaymentProviderError)) throw error;
    console.error(`[payments] ${provider.key} opened no payment for ${orderNumber} (${error.problem}): ${error.message}`);
    await paymentClosed(ctx.db, paymentId, "failed", error.problem, iso(ctx));
  }
  throw providerFailed(provider.key);
}

/** Holds a planned order and opens its payment: where to send the shopper. An order whose payment cannot be opened is not held. */
export async function startPayment(ctx: PaymentContext, input: { plan: StoreOrderPlan; setup: PaymentSetup; locale: StoreLocale; returnUrl: string; request: string }): Promise<PaymentView> {
  const { plan, setup, locale, returnUrl } = input;
  const start = { provider: setup.provider.key, live: setup.provider.live, currency: "DZD" };
  let held: Awaited<ReturnType<typeof holdForPayment>>;
  try {
    held = await holdForPayment(ctx.db, plan, start, iso(ctx), input.request);
  } catch (error) {
    if (error instanceof AlreadyWaitingError) throw new ConflictError("This phone already has an order waiting for its payment", ERROR_CODES.PAYMENT_ALREADY_WAITING);
    throw error;
  }
  try {
    await open(ctx, { setup, ...held, customer: customerOf(plan), locale, returnUrl });
    return (await currentView(ctx, held.orderId))!;
  } catch (error) {
    await endPendingOrder(ctx.db, held.orderId, iso(ctx));
    throw error;
  }
}

/** Who paid; null when the provider knows and does not say in time: the schedule asks again. */
async function payerOf(setup: PaymentSetup, read: ProviderPayment): Promise<Payer | null> {
  try {
    return read.payerId === null ? null : await setup.provider.payer(read.payerId);
  } catch (error) {
    if (!(error instanceof PaymentProviderError)) throw error;
    console.warn(`[payments] ${setup.provider.key} did not say who paid ${read.reference} (${error.problem}): ${error.message}`);
    return null;
  }
}

/** Reads one payment from its provider and writes what it says. Null when nobody can tell. */
async function check(ctx: PaymentContext, payment: Payment, setup?: PaymentSetup | null): Promise<Payment | null> {
  const using = setup ?? (await setupOf(ctx, payment.provider));
  if (!payment.reference || !using || using.provider.live !== payment.live) return null;
  try {
    const read = await using.provider.read(payment.reference);
    const payer = read.state === "paid" && isPaymentOf(payment, read) ? await payerOf(using, read) : null;
    return await settlePayment(ctx.db, payment.id, read, iso(ctx), payer);
  } catch (error) {
    if (!(error instanceof PaymentProviderError)) throw error;
    console.warn(`[payments] ${payment.provider} did not say what became of ${payment.id} (${error.problem}): ${error.message}`);
    await ctx.db.update(payments).set({ checkedAt: iso(ctx) }).where(eq(payments.id, payment.id));
    return null;
  }
}

const isOpen = (payment: Payment) => payment.state === "creating" || payment.state === "waiting";

/** Closes what can still be paid of an order, so nobody pays it later: `paid` when someone just did, `unknown` when a provider did not say. */
async function closeAll(ctx: PaymentContext, orderId: string): Promise<"paid" | "closed" | "unknown"> {
  let outcome: "closed" | "unknown" = "closed";
  for (const payment of (await paymentsOf(ctx.db, orderId)).filter(isOpen)) {
    if (!payment.reference) {
      await paymentClosed(ctx.db, payment.id, "failed", "never_opened", iso(ctx));
      continue;
    }
    const setup = await setupOf(ctx, payment.provider);
    if (setup?.provider.capabilities.closes && setup.provider.live === payment.live) {
      await setup.provider.close(payment.reference).catch((error: unknown) => console.warn(`[payments] ${payment.provider} did not close ${payment.id}: ${(error as Error)?.message}`));
    }
    const read = await check(ctx, payment, setup);
    if (read?.state === "paid") return "paid";
    if (!read || isOpen(read)) outcome = "unknown";
  }
  return outcome;
}

/** The shopper started over, or the time is up: a waiting order gives its stock back, unless it was paid just now or nobody can tell yet. */
export async function giveUp(ctx: PaymentContext, orderId: string, { evenUnknown = false } = {}): Promise<"paid" | "ended" | "unknown"> {
  const closed = await closeAll(ctx, orderId);
  if (closed === "paid") return "paid";
  if (closed === "unknown" && !evenUnknown) return "unknown";
  await endPendingOrder(ctx.db, orderId, iso(ctx));
  return "ended";
}

/** A checkout, and what it asks for (`requestOf`); no request when it is to be paid in cash. */
export interface Asked {
  phone: string;
  checkoutKey?: string;
  request: string | null;
}

const isSame = (waiting: Awaited<ReturnType<typeof waitingOf>>[number], asked: Asked) =>
  asked.request !== null && waiting.request === asked.request && waiting.phone === asked.phone && waiting.checkoutKey === (asked.checkoutKey ?? null) && waiting.checkoutKey !== null;

/** What this phone, or this checkout, left waiting is given up as it orders something else. */
export async function giveUpEarlier(ctx: PaymentContext, asked: Asked): Promise<void> {
  for (const earlier of await waitingOf(ctx.db, asked)) if (!isSame(earlier, asked)) await giveUp(ctx, earlier.id);
}

/** The same request sent twice (a double click, a page sent again) answers with the payment it already opened; null when this is another request. */
export async function samePayment(ctx: PaymentContext, asked: Asked, back: { locale: StoreLocale; returnUrl: string }): Promise<PaymentView | null> {
  if (!asked.request || !asked.checkoutKey) return null;
  const same = (await waitingOf(ctx.db, asked)).find((waiting) => isSame(waiting, asked));
  if (!same) return null;
  const opened = await openedPage(ctx, same.id);
  return opened?.state === "failed" ? retryPayment(ctx, same.id, back) : opened;
}

export interface PaymentView {
  orderId: string;
  orderNumber: string;
  method: string;
  price: number;
  deliveryFee: number;
  couponDiscount: number;
  /** What the order costs, all of it paid online. */
  total: number;
  /**
   * - `waiting`: `payUrl` is where to pay, until `endsAt`;
   * - `failed`: nothing was paid; it can be tried again, or paid in cash, until `endsAt`;
   * - `paid`: the order is made;
   * - `cash`: the order is made, to be paid on delivery;
   * - `ended`: the time is up, and there is no order.
   */
  state: "waiting" | "failed" | "paid" | "cash" | "ended";
  payUrl: string | null;
  endsAt: string;
  /** With a test key: no money moves. */
  test: boolean;
}

function viewOf(pending: PendingOrder, attempts: Payment[]): PaymentView {
  const last = attempts[0]!;
  const state = pending.state === "waiting" ? (isOpen(last) ? "waiting" : "failed") : pending.state === "ended" ? "ended" : attempts.some((payment) => payment.state === "paid") ? "paid" : "cash";
  const { row } = JSON.parse(pending.submissionJson) as StoreOrderPlan;
  return { orderId: pending.id, orderNumber: pending.orderNumber, method: pending.provider, price: row.price, deliveryFee: row.deliveryFee ?? 0, couponDiscount: row.couponDiscount ?? 0, total: pending.total, state, payUrl: state === "waiting" ? last.payUrl : null, endsAt: pending.endsAt, test: !last.live };
}

async function currentView(ctx: PaymentContext, orderId: string): Promise<PaymentView | null> {
  const [pending, attempts] = await Promise.all([pendingOrder(ctx.db, orderId), paymentsOf(ctx.db, orderId)]);
  return pending && attempts.length > 0 ? viewOf(pending, attempts) : null;
}

/** How long a payment read a moment ago is taken as it was. */
const FRESH_MS = 2_000;

/** Where an order's payment stands, read from the provider when it may have moved. Null when no such order waited. */
export async function paymentStatus(ctx: PaymentContext, orderId: string): Promise<PaymentView | null> {
  const [pending, attempts] = await Promise.all([pendingOrder(ctx.db, orderId), paymentsOf(ctx.db, orderId)]);
  if (!pending || attempts.length === 0) return null;
  const last = attempts[0]!;
  if (last.state !== "waiting" || (last.checkedAt && ctx.now.getTime() - Date.parse(last.checkedAt) < FRESH_MS)) return viewOf(pending, attempts);
  await check(ctx, last);
  return currentView(ctx, orderId);
}

/** Another try at paying the same order: its open page when it still has one, else a new one. */
export async function retryPayment(ctx: PaymentContext, orderId: string, input: { locale: StoreLocale; returnUrl: string }): Promise<PaymentView | null> {
  const view = await paymentStatus(ctx, orderId);
  if (!view || view.state === "paid" || view.state === "cash" || (view.state === "waiting" && view.payUrl)) return view;
  if (view.state === "ended") throw notWaiting();
  const [setup, pending] = await Promise.all([assertPayable(ctx, view.method, view.total), pendingOrder(ctx.db, orderId)]);
  const again = await payAgain(ctx.db, orderId, { provider: setup.provider.key, live: setup.provider.live, currency: "DZD" }, iso(ctx));
  if (!again || !pending) throw notWaiting();
  await open(ctx, { setup, paymentId: again.paymentId, orderId, orderNumber: view.orderNumber, total: again.total, customer: customerOf(JSON.parse(pending.submissionJson) as StoreOrderPlan), ...input });
  return currentView(ctx, orderId);
}

/** The shopper pays on delivery after all, in a store that takes cash. */
export async function payInCash(ctx: PaymentContext, orderId: string): Promise<PaymentView | null> {
  const pending = await pendingOrder(ctx.db, orderId);
  if (!pending) return null;
  if (pending.state === "ended") throw notWaiting();
  if (pending.state === "waiting" && !(await acceptsCash(ctx.db, ctx.storeId))) throw unavailable(CASH_ON_DELIVERY, "online_only");
  if (pending.state === "waiting" && (await closeAll(ctx, orderId)) !== "paid") await placeInCash(ctx.db, orderId, iso(ctx));
  return currentView(ctx, orderId);
}

/** What a double click waits for: the pay page the first request is opening. Null when it opened none. */
export async function openedPage(ctx: PaymentContext, orderId: string, wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))): Promise<PaymentView | null> {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const [pending, attempts] = await Promise.all([pendingOrder(ctx.db, orderId), paymentsOf(ctx.db, orderId)]);
    if (!pending || attempts.length === 0) return null;
    if (attempts[0]!.state !== "creating") return viewOf(pending, attempts);
    await wait(500);
  }
  return null;
}

/** The provider said that something happened to one of its payments: it is read. False when it is none of ours. */
export async function paymentTold(ctx: PaymentContext, provider: string, reference: string): Promise<boolean> {
  const payment = await ctx.db.select().from(payments).where(and(eq(payments.provider, provider), eq(payments.reference, reference))).get();
  if (!payment) return false;
  if (payment.state !== "paid") await check(ctx, payment);
  return true;
}

export const PAYMENT_LIMITS = {
  /** Late orders given up, and open payments read, in one run. */
  orders: 10,
  payments: 15,
  /** An open payment is read again after this long. */
  readEveryMs: 4 * 60_000,
  /** A payment never opened by then never will be. */
  openingMs: 5 * 60_000,
  /** A provider that still does not answer: the stock goes back all the same. */
  holdUnknownMs: PAYMENT_WAIT_MS,
  /** How long a payment nobody could read, or who paid it, is still asked after. */
  askForMs: 24 * 60 * 60_000,
  /** Payers read in one run. */
  payers: 5,
} as const;

/** Who paid, for a payment whose provider did not say at the time. */
async function readPayer(ctx: PaymentContext, payment: Payment): Promise<void> {
  await ctx.db.update(payments).set({ checkedAt: iso(ctx) }).where(eq(payments.id, payment.id));
  const setup = await setupOf(ctx, payment.provider);
  if (!payment.reference || !setup || setup.provider.live !== payment.live) return;
  try {
    const read = await setup.provider.read(payment.reference);
    const payer = read.payerId === null ? UNKNOWN_PAYER : await payerOf(setup, read);
    if (payer) await payerRead(ctx.db, payment, payer);
  } catch (error) {
    if (!(error instanceof PaymentProviderError)) throw error;
  }
}

/** The schedule's pass: payments a webhook never told of are read, orders nobody paid in time are given up, and who paid is asked again. */
export async function sweepPayments(ctx: PaymentContext): Promise<{ given: number; read: number }> {
  const before = (ms: number) => new Date(ctx.now.getTime() - ms).toISOString();
  const late = await ctx.db
    .select({ id: pendingOrders.id, endsAt: pendingOrders.endsAt })
    .from(pendingOrders)
    .where(and(eq(pendingOrders.state, "waiting"), lte(pendingOrders.endsAt, iso(ctx))))
    .orderBy(asc(pendingOrders.endsAt))
    .limit(PAYMENT_LIMITS.orders)
    .all();
  for (const { id, endsAt } of late) await giveUp(ctx, id, { evenUnknown: endsAt <= before(PAYMENT_LIMITS.holdUnknownMs) });

  const due = await ctx.db
    .select()
    .from(payments)
    .where(and(inArray(payments.state, ["creating", "waiting"]), lt(payments.createdAt, before(PAYMENT_LIMITS.readEveryMs)), or(isNull(payments.checkedAt), lt(payments.checkedAt, before(PAYMENT_LIMITS.readEveryMs)))))
    .orderBy(sql`${payments.checkedAt} asc nulls first`)
    .limit(PAYMENT_LIMITS.payments)
    .all();
  for (const payment of due) {
    if (!payment.reference) {
      if (payment.createdAt < before(PAYMENT_LIMITS.openingMs)) await paymentClosed(ctx.db, payment.id, "failed", "never_opened", iso(ctx));
      continue;
    }
    const read = await check(ctx, payment);
    const over = payment.createdAt < before(PAYMENT_LIMITS.askForMs);
    if (over && (!read || isOpen(read))) await paymentClosed(ctx.db, payment.id, "expired", "never_answered", iso(ctx));
    else if (!read) await ctx.db.update(payments).set({ checkedAt: iso(ctx) }).where(and(eq(payments.id, payment.id), ne(payments.state, "paid")));
  }

  for (const payment of await payersToRead(ctx.db, before(PAYMENT_LIMITS.askForMs), PAYMENT_LIMITS.payers)) await readPayer(ctx, payment);
  return { given: late.length, read: due.length };
}

/** Shoppers paying with this provider right now: its key cannot change or go before they are done. */
export async function assertNobodyIsPaying(db: AppDb, provider: string): Promise<void> {
  const open = await db.select({ n: sql<number>`count(*)` }).from(payments).where(and(eq(payments.provider, provider), inArray(payments.state, ["creating", "waiting"]))).get();
  if (Number(open?.n ?? 0) > 0) throw new ConflictError("Shoppers are paying with this key right now", ERROR_CODES.PAYMENTS_WAITING, { waiting: Number(open!.n) });
}
