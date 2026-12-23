/** The Chargily App's setup: its secret key, who pays the fee, and whether shoppers can pay with it. */
import { and, eq } from "drizzle-orm";
import type { AppDb } from "../db/client";
import { storeChargilyConfig, stores } from "../db/schema";
import type { FeePayer } from "../payments/model";
import { NoWayToPayError, changed, payableWithout } from "./cash-on-delivery";

export type ChargilyConfig = typeof storeChargilyConfig.$inferSelect;

/** The whole row, its key too: for the server only, never an answer. */
export async function getChargilyConfig(db: AppDb, storeId: string): Promise<ChargilyConfig | null> {
  return (await db.select().from(storeChargilyConfig).where(eq(storeChargilyConfig.storeId, storeId)).get()) ?? null;
}

/** Throws `NoWayToPayError`, with nothing changed, when it is turned off and is the store's only way to be paid. */
export async function saveChargilyConfig(db: AppDb, storeId: string, input: { secretKey: string; feePayer: FeePayer; enabled: boolean; confirmPaidOrders?: boolean }): Promise<void> {
  const now = new Date().toISOString();
  const { confirmPaidOrders, ...setup } = input;
  const allowed = setup.enabled ? undefined : payableWithout(storeId, "chargily");
  const saved = db
    .insert(storeChargilyConfig)
    .values({ storeId, ...setup, createdAt: now, updatedAt: now })
    .onConflictDoUpdate({ target: storeChargilyConfig.storeId, set: { ...setup, updatedAt: now }, setWhere: allowed });
  const [result] = await db.batch(confirmPaidOrders === undefined ? [saved] : [saved, db.update(stores).set({ confirmPaidOrders, updatedAt: now }).where(and(eq(stores.id, storeId), allowed))]);
  if (!changed(result)) throw new NoWayToPayError();
}

/** Forgets the setup and its key. Throws `NoWayToPayError`, with nothing changed, when it is the store's only way to be paid. */
export async function removeChargilyConfig(db: AppDb, storeId: string): Promise<void> {
  const result = await db.delete(storeChargilyConfig).where(and(eq(storeChargilyConfig.storeId, storeId), payableWithout(storeId, "chargily")));
  if (!changed(result) && (await getChargilyConfig(db, storeId))) throw new NoWayToPayError();
}
