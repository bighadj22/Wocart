import { Context } from "hono";
import type { AppContext } from "@/types";
import { getDb } from "@/db";
import { ACTIONS, changedFields, logActivity } from "@/lib/activity";
import * as queries from "./queries";
import { updateStoreSchema } from "./validation";
import { planStoreLanguages, storeLanguages, toStoreSettings } from "../../../../cod-shared/stores/settings";
import { NotFoundError, SystemError, ValidationError } from "@/lib/errors/classes";
import { ERROR_CODES } from "../../../../cod-shared/errors/codes";
import type { z } from "@hono/zod-openapi";
import { mediaDeliveryOf, mediaOf, releaseShown } from "@/lib/media";
import { imageOf } from "../../../../cod-shared/media/views";

export async function getMyStore(c: Context<AppContext>) {
  const db = getDb(c.env.DB);
  const store = await queries.getStore(db);
  
  if (!store) {
    throw new NotFoundError("Store");
  }

  const localeRows = await queries.listStoreLocales(db, store.id);
  return c.json({ success: true, data: toStoreSettings(store, localeRows, mediaDeliveryOf(c.env)) }, 200);
}

export async function getStoreSummary(c: Context<AppContext>) {
  const store = await queries.getStore(getDb(c.env.DB));
  if (!store) throw new NotFoundError("Store");
  return c.json({ success: true, data: { name: store.name, domain: store.domain, logo: imageOf(store.logoKey, mediaDeliveryOf(c.env)), lang: store.lang } }, 200);
}

/**
 * Saves a change to the store's settings, for every writer (the dashboard's
 * route and the agents' tool): the languages planned, the new logo or share
 * image made ready, the ones it replaces released. Null when the primary
 * language would not be among the published ones.
 */
export async function saveStoreSettings(env: AppContext["Bindings"], db: ReturnType<typeof getDb>, store: NonNullable<Awaited<ReturnType<typeof queries.getStore>>>, input: z.infer<typeof updateStoreSchema>) {
  const { languages, ...columns } = input;
  const current = await queries.listStoreLocales(db, store.id);
  const plan = planStoreLanguages(
    { lang: columns.lang, languages },
    { lang: store.lang, rows: storeLanguages(store.lang, current) },
  );
  if (!plan.ok) return null;
  for (const key of [columns.logoKey, columns.ogImageKey]) if (key) await mediaOf(env).ready(key);
  const updated = await queries.updateStore(db, store.id, columns, plan.rows);
  if (!updated) {
    throw new SystemError("Failed to update store");
  }
  const replaced = [store.logoKey, store.ogImageKey].filter((key): key is string => key !== null && key !== updated.logoKey && key !== updated.ogImageKey);
  await releaseShown(env, replaced, `store ${store.id}`);
  return toStoreSettings(updated, plan.rows ?? current, mediaDeliveryOf(env));
}

export async function updateMyStore(c: Context<AppContext>) {
  const db = getDb(c.env.DB);
  const store = await queries.getStore(db);

  if (!store) {
    throw new NotFoundError("Store");
  }

  const jsonBody: any = (c.req as any).valid?.("json");
  const input = (jsonBody ?? updateStoreSchema.parse(await c.req.json())) as z.infer<typeof updateStoreSchema>;
  const languagesOf = (rows: readonly { locale: string; published: boolean }[]) => storeLanguages(store.lang, rows);
  const before = { ...store, languages: languagesOf(await queries.listStoreLocales(db, store.id)) };
  const data = await saveStoreSettings(c.env, db, store, input);
  if (!data) {
    throw new ValidationError(
      "The store's primary language must be in its languages and published",
      ERROR_CODES.VALIDATION_FAILED,
    );
  }
  const fields = changedFields(before, { ...input, languages: input.languages && languagesOf(input.languages) });
  if (fields.length > 0) await logActivity(db, c.get("user"), ACTIONS.SETTINGS_UPDATED, { type: "store", id: store.id }, { fields });
  return c.json({ success: true, data }, 200);
}
