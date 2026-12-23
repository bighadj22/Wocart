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
import { isMediaKey } from "../../../../cod-shared/media/keys";
import { mediaDeliveryOf } from "@/lib/media";
import { imageOf } from "../../../../cod-shared/media/views";
import type { McpProps } from "@/mcp/props";
import { saveStoreSettings } from "./handlers";
import { inArray } from "drizzle-orm";
import { media } from "../../../../cod-shared/db/schema";

/** The store's logo and share picture with the sizes the Media Library keeps for them. */
async function storeImages(db: ReturnType<typeof getDb>, env: Env, keys: { logoKey: string | null; ogImageKey: string | null }) {
  const wanted = [keys.logoKey, keys.ogImageKey].filter((key): key is string => key !== null);
  const rows = wanted.length ? await db.select({ key: media.key, width: media.width, height: media.height }).from(media).where(inArray(media.key, wanted)).all() : [];
  const size = (key: string | null) => rows.find((row) => row.key === key) ?? {};
  return { logo: imageOf(keys.logoKey, mediaDeliveryOf(env), size(keys.logoKey)), ogImage: imageOf(keys.ogImageKey, mediaDeliveryOf(env), size(keys.ogImageKey)) };
}

export const getStoreOverviewSchema = z.strictObject({});
const mediaKey = z.string().trim().refine(isMediaKey, "a Media Key from uploadStoreImage or listStoreImages, e.g. products/3f2a….webp");
export const updateStoreSettingsSchema = z.strictObject({
  name: z.string().trim().min(1).max(100).optional().describe("The store's name, shown in the header when it has no logo, in titles and messages"),
  logoKey: mediaKey.nullable().optional().describe("The logo's Media Key (upload it with uploadStoreImage); null removes it"),
  metaTitle: z.string().trim().max(200).nullable().optional().describe("The home page's title in search results, in the primary language; null uses the name"),
  metaDescription: z.string().trim().max(500).nullable().optional().describe("The home page's description in search results, in the primary language"),
  ogImageKey: mediaKey.nullable().optional().describe("The picture shown when the store's link is shared (1200×630 reads best); null removes it"),
});

export const STORE_TOOL_SCHEMAS: Record<string, z.ZodRawShape> = {
  getStoreOverview: getStoreOverviewSchema.shape,
  updateStoreSettings: updateStoreSettingsSchema.shape,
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
      cashOnDelivery: z.boolean().describe("Shoppers may pay on delivery; false, they pay online only, so never promise it"),
      reviewsEnabled: z.boolean(),
      logo: z.looseObject({ key: z.string() }).nullable(),
      ogImage: z.looseObject({ key: z.string() }).nullable().describe("The picture shown when the store's link is shared (updateStoreSettings ogImageKey)"),
    }),
  }),
  updateStoreSettings: toolOutput({
    store: z.looseObject({ name: z.string(), logo: z.looseObject({ key: z.string() }).nullable(), ogImage: z.looseObject({ key: z.string() }).nullable().describe("The picture shown when the store's link is shared"), metaTitle: z.string().nullable(), metaDescription: z.string().nullable() }),
    message: z.string(),
  }),
};

export const getStoreTools = (db: ReturnType<typeof getDb>, env: Env, props?: McpProps) => ({
  getStoreOverview: tool({
    description:
      "The store at a glance: its name, primary language (where the catalog's own text lives), every language and whether shoppers can pick it, currency, storefront address, whether the basket and reviews are on, the logo, the share picture, and the home page's search title and description. Read it first when writing text.",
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
          cashOnDelivery: store.cashOnDelivery,
          reviewsEnabled: store.reviewsEnabled,
          ...(await storeImages(db, env, store)),
          metaTitle: store.metaTitle,
          metaDescription: store.metaDescription,
        },
        next: "Contact details (email, phone, address) and delivery and return windows: getLegalProfile. Menus: listMenus. Text pages (terms, privacy, delivery, returns): listStorePages.",
      };
    },
  }),

  updateStoreSettings: tool({
    description:
      "Change the store's name, logo, share picture, or the home page's search title and description (an admin only). Send only what changes. " +
      "The store's name is one name in every language. The search title and description are in the primary language; their other languages go through translateContent (resource store, id \"store\"). " +
      "Upload a logo first with uploadStoreImage and send its key.",
    inputSchema: z.object({}).passthrough(),
    execute: async (args) => {
      const parsed = updateStoreSettingsSchema.safeParse(args ?? {});
      if (!parsed.success) {
        const details = parsed.error.issues.map((issue) => `${issue.path.join(".") || "input"}: ${issue.message}`).join("; ");
        return { success: false, error: `Invalid arguments: ${details}. Expected any of: name, logoKey, metaTitle, metaDescription, ogImageKey. Nothing was changed.` };
      }
      if (props?.role !== "admin") return { success: false, error: "Only an admin of the store can change its settings. Nothing was changed." };
      if (Object.keys(parsed.data).length === 0) return { success: false, error: "Send at least one of: name, logoKey, metaTitle, metaDescription, ogImageKey." };
      const store = await getStore(db);
      if (!store) return { success: false, error: "The store is not set up yet." };
      const saved = await saveStoreSettings(env, db, store, parsed.data);
      if (!saved) return { success: false, error: "The store's primary language must stay published. Nothing was changed." };
      return {
        success: true,
        store: { name: saved.name, ...(await storeImages(db, env, { logoKey: saved.logo?.key ?? null, ogImageKey: saved.ogImage?.key ?? null })), metaTitle: saved.metaTitle, metaDescription: saved.metaDescription },
        message: `Store settings saved: ${Object.keys(parsed.data).join(", ")}.`,
      };
    },
  }),
});
