/** The Chargily App's setup: its secret key, who pays the fee, and whether shoppers can pay with it. */
import { eq } from "drizzle-orm";
import type { AppDb } from "../db/client";
import { storeChargilyConfig, stores } from "../db/schema";
import type { FeePayer } from "../payments/model";

export type ChargilyConfig = typeof storeChargilyConfig.$inferSelect;

/** The whole row, its key too: for the server only, never an answer. */
export async function getChargilyConfig(db: AppDb, storeId: string): Promise<ChargilyConfig | null> {
  return (await db.select().from(storeChargilyConfig).where(eq(storeChargilyConfig.storeId, storeId)).get()) ?? null;
}

export async function saveChargilyConfig(db: AppDb, storeId: string, input: { secretKey: string; feePayer: FeePayer; enabled: boolean; confirmPaidOrders?: boolean }): Promise<void> {
  const now = new Date().toISOString();
  const { confirmPaidOrders, ...setup } = input;
  const saved = db
    .insert(storeChargilyConfig)
    .values({ storeId, ...setup, createdAt: now, updatedAt: now })
    .onConflictDoUpdate({ target: storeChargilyConfig.storeId, set: { ...setup, updatedAt: now } });
  if (confirmPaidOrders === undefined) await saved;
  else await db.batch([saved, db.update(stores).set({ confirmPaidOrders, updatedAt: now }).where(eq(stores.id, storeId))]);
}
