/**
 * Whether shoppers may pay on delivery, and the one rule about it: a store
 * always keeps a way to be paid. Cash is turned off only while a Payment
 * Provider is on, and the last provider goes only while cash is on. Each
 * write carries that condition itself, so two at once cannot break it.
 */
import { and, eq, sql, type SQL } from "drizzle-orm";
import type { AppDb } from "../db/client";
import { storeChargilyConfig, stores } from "../db/schema";
import { PAYMENT_PROVIDERS, type PaymentProviderKey } from "../payments/model";

/** Whether shoppers can pay with it now. */
const IS_ON: Record<PaymentProviderKey, (storeId: string) => SQL> = {
  chargily: (storeId) => sql`exists (select 1 from ${storeChargilyConfig} where ${storeChargilyConfig.storeId} = ${storeId} and ${storeChargilyConfig.enabled} = 1)`,
};

const anyOn = (storeId: string, keys: readonly PaymentProviderKey[]): SQL => (keys.length === 0 ? sql`0` : sql`(${sql.join(keys.map((key) => IS_ON[key](storeId)), sql` or `)})`);

export class NoWayToPayError extends Error {
  constructor() {
    super("Shoppers would have no way left to pay");
    this.name = "NoWayToPayError";
  }
}

/** True while shoppers can still pay without this provider. */
export const payableWithout = (storeId: string, provider: PaymentProviderKey): SQL =>
  sql`(exists (select 1 from ${stores} where ${stores.id} = ${storeId} and ${stores.cashOnDelivery} = 1) or ${anyOn(storeId, PAYMENT_PROVIDERS.filter((key) => key !== provider))})`;

export const acceptsCash = async (db: AppDb, storeId: string): Promise<boolean> => (await db.select({ on: stores.cashOnDelivery }).from(stores).where(eq(stores.id, storeId)).get())?.on ?? true;

/** Throws `NoWayToPayError`, with nothing changed, when no provider is on. */
export async function setCashOnDelivery(db: AppDb, storeId: string, accepted: boolean): Promise<void> {
  const result = await db
    .update(stores)
    .set({ cashOnDelivery: accepted, updatedAt: new Date().toISOString() })
    .where(and(eq(stores.id, storeId), accepted ? undefined : anyOn(storeId, PAYMENT_PROVIDERS)));
  if (!accepted && !changed(result)) throw new NoWayToPayError();
}

export const changed = (result: unknown): boolean => ((result as { meta?: { changes?: number } }).meta?.changes ?? 0) > 0;
