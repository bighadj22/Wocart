/**
 * The store at a glance, for AI agents: what it is called, which languages it
 * writes in (the primary one is where the catalog's own fields live), its
 * currency and where shoppers find it.
 */
import { tool } from "ai";
import { z } from "zod";
import { getDb } from "@/db";
import { toolOutput } from "@/lib/tool-output-schema";
import type { Env } from "@/types/env";
import { getStore, listStoreLocales } from "../../../../cod-shared/queries/stores";
import { resolveStorefrontBaseUrl } from "../../../../cod-shared/queries/landing-pages";
import { storeLanguages } from "../../../../cod-shared/stores/settings";

export const getStoreOverviewSchema = z.strictObject({});

export const STORE_TOOL_SCHEMAS: Record<string, z.ZodRawShape> = {
  getStoreOverview: getStoreOverviewSchema.shape,
};

export const STORE_TOOL_OUTPUT_SCHEMAS: Record<string, z.ZodType> = {
  getStoreOverview: toolOutput({
    store: z.looseObject({
      name: z.string(),
      primaryLanguage: z.string().describe("Products, categories, collections and offers are written in it; other languages go through translateContent"),
      languages: z.array(z.looseObject({ locale: z.string(), primary: z.boolean(), published: z.boolean().describe("Shoppers can pick it") })),
      currency: z.string(),
      currencySymbol: z.string(),
      storefrontUrl: z.string().nullable(),
      cartEnabled: z.boolean().describe("Shoppers fill a basket; otherwise each order is one product"),
      reviewsEnabled: z.boolean(),
    }),
  }),
};

export const getStoreTools = (db: ReturnType<typeof getDb>, env: Env) => ({
  getStoreOverview: tool({
    description:
      "The store at a glance: its name, primary language (where the catalog's own text lives), every language and whether shoppers can pick it, currency, storefront address, and whether the basket and reviews are on. Read it first when writing text.",
    inputSchema: z.object({}).passthrough(),
    execute: async () => {
      const store = await getStore(db);
      if (!store) return { success: false, error: "The store is not set up yet." };
      const languages = storeLanguages(store.lang, await listStoreLocales(db, store.id));
      return {
        success: true,
        store: {
          name: store.name,
          primaryLanguage: store.lang,
          languages: languages.map(({ locale, primary, published }) => ({ locale, primary, published })),
          currency: store.currency,
          currencySymbol: store.currencySymbol,
          storefrontUrl: await resolveStorefrontBaseUrl(db, env.STOREFRONT_URL),
          cartEnabled: store.cartEnabled,
          reviewsEnabled: store.reviewsEnabled,
        },
      };
    },
  }),
});
