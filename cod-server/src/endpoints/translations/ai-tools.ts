/**
 * Merchant data in the store's other languages, for AI agents: a product's,
 * category's, collection's, offer's or menu item's text in French, English or
 * Arabic. The resource's own fields hold the primary language; these tools
 * read and write the others through the same service as the dashboard, each
 * resource under the permission its own routes ask.
 */
import { tool } from "ai";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { getDb, type AppDb } from "@/db";
import { AppError } from "@/lib/errors/classes";
import { mediaDeliveryOf } from "@/lib/media";
import { toolOutput } from "@/lib/tool-output-schema";
import { toolId } from "@/lib/tool-input";
import type { Env } from "@/types/env";
import type { McpProps } from "@/mcp/props";
import { hasPermission } from "../../../../cod-shared/rbac/utils";
import { SCOPES } from "../../../../cod-shared/rbac/scopes";
import { STORE_LOCALES } from "../../../../cod-shared/i18n/locales";
import { TRANSLATABLE } from "../../../../cod-shared/i18n/translations";
import { collections, offers, productCategories, products, storeMenuItems } from "../../../../cod-shared/db/schema";
import { getStore } from "../../../../cod-shared/queries/stores";
import { patchTranslations, readTranslations, type TranslatedRecord } from "./service";

const RESOURCES = {
  product: { label: "Product", read: SCOPES.PRODUCTS_READ, write: SCOPES.PRODUCTS_UPDATE, load: (db: AppDb, id: string) => db.select().from(products).where(eq(products.id, id)).get() },
  category: { label: "Category", read: SCOPES.PRODUCT_GROUPS_READ, write: SCOPES.PRODUCT_GROUPS_MANAGE, load: (db: AppDb, id: string) => db.select().from(productCategories).where(eq(productCategories.id, id)).get() },
  collection: {
    label: "Collection",
    read: SCOPES.COLLECTIONS_READ,
    write: SCOPES.COLLECTIONS_MANAGE,
    load: async (db: AppDb, id: string) =>
      (await db.select().from(collections).where(eq(collections.id, id)).get()) ?? db.select().from(collections).where(eq(collections.handle, id.toLowerCase())).get(),
  },
  offer: { label: "Offer", read: SCOPES.OFFERS_READ, write: SCOPES.OFFERS_MANAGE, load: (db: AppDb, id: string) => db.select().from(offers).where(eq(offers.id, id)).get() },
  menuItem: { label: "Menu item", read: SCOPES.NAVIGATION_READ, write: SCOPES.NAVIGATION_MANAGE, load: (db: AppDb, id: string) => db.select().from(storeMenuItems).where(eq(storeMenuItems.id, id)).get() },
  store: { label: "Store", read: SCOPES.SETTINGS_VIEW, write: SCOPES.SETTINGS_VIEW, adminWrites: true, load: async (db: AppDb, id: string) => { const store = await getStore(db); return store && (id === "store" || id === store.id) ? store : undefined; } },
} as const;

type AgentResource = keyof typeof RESOURCES;
const RESOURCE_NAMES = Object.keys(RESOURCES) as [AgentResource, ...AgentResource[]];

/** The permissions under which each tool is offered: the tool itself refuses a resource its member may not reach. */
export const TRANSLATION_READ_SCOPES = [...new Set(Object.values(RESOURCES).map((resource) => resource.read))];
export const TRANSLATION_WRITE_SCOPES = [...new Set(Object.values(RESOURCES).map((resource) => resource.write))];

const fieldsLine = RESOURCE_NAMES.map((name) => `${name}: ${Object.keys(TRANSLATABLE[name]).join(", ")}`).join("; ");

const resourceSchema = z.enum(RESOURCE_NAMES).describe('What is translated: product, category (a product group), collection, offer, menuItem, or store (its search title and description and its currency symbol; id "store"; its name is the same in every language and is set by updateStoreSettings)');

export const getTranslationsSchema = z.strictObject({
  resource: resourceSchema,
  id: toolId().describe('Its ID (a collection may also be named by handle; the store is "store")'),
});
export const translateContentSchema = z.strictObject({
  resource: resourceSchema,
  id: toolId().describe('Its ID (a collection may also be named by handle; the store is "store")'),
  locale: z.enum(STORE_LOCALES).describe("The language written: one of the store's languages other than its primary"),
  values: z
    .record(z.string(), z.string().max(100_000).nullable())
    .describe(`Field → text in that language; null removes that field's translation. Fields: ${fieldsLine}. A product's description is HTML (e.g. <p>…</p>); variant options are keyed option:["Color"] and option:["Color","Red"].`),
});

export const TRANSLATION_TOOL_SCHEMAS: Record<string, z.ZodRawShape> = {
  getTranslations: getTranslationsSchema.shape,
  translateContent: translateContentSchema.shape,
};

const viewSchema = z.looseObject({
  resource: z.string(),
  id: z.string(),
  sourceLocale: z.string().describe("The store's primary language: the resource's own fields are in it"),
  targetLocales: z.array(z.looseObject({ locale: z.string(), published: z.boolean() })).describe("The languages it can be translated into"),
  source: z.record(z.string(), z.string().nullable()).describe("Each field in the primary language"),
  translations: z.record(z.string(), z.unknown()).describe("Language → field → { value, outdated }; outdated means its source changed since"),
});

export const TRANSLATION_TOOL_OUTPUT_SCHEMAS: Record<string, z.ZodType> = {
  getTranslations: toolOutput({ translations: viewSchema }),
  translateContent: toolOutput({ translations: viewSchema, message: z.string() }),
};

const issues = (error: z.ZodError) => error.issues.map((issue) => (issue.path.length ? `${issue.path.join(".")}: ${issue.message}` : issue.message)).join("; ");

export const getTranslationTools = (db: ReturnType<typeof getDb>, env: Env, props: McpProps) => {
  async function open(resource: AgentResource, id: string, need: "read" | "write") {
    const spec = RESOURCES[resource];
    if (!hasPermission(props.scopes, spec[need])) return { error: `This connection may not ${need === "read" ? "read" : "change"} ${spec.label.toLowerCase()} text (it needs ${spec[need]}).` } as const;
    if (need === "write" && "adminWrites" in spec && props.role !== "admin") return { error: "Only an admin of the store can change the store's own text." } as const;
    const [record, store] = await Promise.all([spec.load(db, id), getStore(db)]);
    if (!store) return { error: "The store is not set up yet." } as const;
    if (!record) return { error: `${spec.label} not found with ID: ${id}.` } as const;
    return { spec, record: record as TranslatedRecord, store } as const;
  }

  return {
    getTranslations: tool({
      description:
        "Read a product's, category's, collection's, offer's, menu item's or the store's own text in every language: the primary-language source, each translation (flagged outdated when the source changed since), and the languages it can be translated into.",
      inputSchema: z.object({}).passthrough(),
      execute: async (args) => {
        const parsed = getTranslationsSchema.safeParse(args ?? {});
        if (!parsed.success) return { success: false, error: `Invalid arguments: ${issues(parsed.error)}. Expected: resource (${RESOURCE_NAMES.join("|")}) and id.` };
        const opened = await open(parsed.data.resource, parsed.data.id, "read");
        if ("error" in opened) return { success: false, error: opened.error };
        return { success: true, translations: await readTranslations(db, mediaDeliveryOf(env), parsed.data.resource, opened.record, opened.store) };
      },
    }),

    translateContent: tool({
      description:
        "Write a product's, category's, collection's, offer's, menu item's or the store's own text in ONE of the store's other languages (the primary language is the resource's own fields: change those with its update tool). " +
        "Send only the fields to change; others are kept. Write it in that language yourself — the store does not translate. " +
        `Fields: ${fieldsLine}.`,
      inputSchema: z.object({}).passthrough(),
      execute: async (args) => {
        const parsed = translateContentSchema.safeParse(args ?? {});
        if (!parsed.success) return { success: false, error: `Invalid arguments: ${issues(parsed.error)}. Expected: resource (${RESOURCE_NAMES.join("|")}), id, locale (${STORE_LOCALES.join("|")}), values (field → text).` };
        const { resource, id, locale, values } = parsed.data;
        if (resource === "store" && "name" in values) return { success: false, error: `The store's name is one name in every language: change it with updateStoreSettings (name). The store's translatable fields are ${Object.keys(TRANSLATABLE.store).join(", ")}. Nothing was saved.` };
        const opened = await open(resource, id, "write");
        if ("error" in opened) return { success: false, error: opened.error };
        try {
          await patchTranslations(db, mediaDeliveryOf(env), { resource, label: opened.spec.label, record: opened.record, store: opened.store }, locale, values);
        } catch (error) {
          if (error instanceof AppError && error.message.includes("is not a translatable field")) return { success: false, error: `${error.message}. Its fields are ${Object.keys(TRANSLATABLE[resource]).join(", ")}${resource === "product" ? ', and variant options keyed option:["Color"] or option:["Color","Red"]' : ""}. Nothing was saved.` };
          if (error instanceof AppError) return { success: false, error: `${error.message}. Nothing was saved.` };
          throw error;
        }
        return {
          success: true,
          translations: await readTranslations(db, mediaDeliveryOf(env), resource, opened.record, opened.store),
          message: `${Object.keys(values).length} field(s) saved in ${locale}.`,
        };
      },
    }),
  };
};
