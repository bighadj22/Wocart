/**
 * The Storefront Tag Apps' setups on the store row (Clarity, PostHog): the
 * one place they are written. Removing an App is `removeApp` (queries/apps).
 */

import { eq } from "drizzle-orm";
import type { AppDb } from "../db/client";
import { stores } from "../db/schema";
import { serializeClaritySetup, type ClaritySetup } from "../tags/clarity";
import { serializePostHogSetup, type PostHogSetup } from "../tags/posthog";

export async function saveClaritySetup(db: AppDb, storeId: string, setup: ClaritySetup): Promise<void> {
  await db.update(stores).set({ clarityJson: serializeClaritySetup(setup), updatedAt: new Date().toISOString() }).where(eq(stores.id, storeId));
}

export async function savePostHogSetup(db: AppDb, storeId: string, setup: PostHogSetup): Promise<void> {
  await db.update(stores).set({ posthogJson: serializePostHogSetup(setup), updatedAt: new Date().toISOString() }).where(eq(stores.id, storeId));
}
