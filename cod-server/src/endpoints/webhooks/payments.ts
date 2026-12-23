/**
 * A payment provider saying that something happened to a payment. What it
 * says is only a reason to ask: the payment is read from the provider before
 * anything is written, so a webhook that is late, repeated or out of order
 * changes nothing.
 */
import type { Context } from "hono";
import type { AppContext } from "@/types";
import { getDb } from "@/db";
import { AppError } from "@/lib/errors/classes";
import { paymentTold, type PaymentContext } from "@/payments/checkout";
import { paymentSetup } from "@/payments/registry";
import { ERROR_CATEGORIES, ERROR_CODES } from "../../../../cod-shared/errors/codes";
import { getStore } from "../../../../cod-shared/queries/stores";

/** POST /webhooks/payments/{provider} */
export async function handlePaymentWebhook(c: Context<AppContext>) {
  const provider = c.req.param("provider") ?? "";
  const db = getDb(c.env.DB);
  const store = await getStore(db);
  const setup = store && (await paymentSetup(db, store.id, provider));
  const told = setup && (await setup.provider.readWebhook(await c.req.text(), c.req.raw.headers));
  if (!told) throw new AppError("The delivery is not signed by this store's payment provider", ERROR_CODES.INVALID_WEBHOOK_PAYLOAD, ERROR_CATEGORIES.VALIDATION, 401, { provider });

  const paying: PaymentContext = { db, storeId: store.id, origin: c.env.WORKER_SELF_URL, now: new Date() };
  c.executionCtx.waitUntil(
    paymentTold(paying, provider, told.reference).catch((error: unknown) => console.error(`[payments] a payment ${provider} told of could not be settled: ${(error as Error)?.message}`)),
  );
  return c.json({ received: true }, 200);
}
