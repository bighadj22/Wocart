/**
 * The store's text pages for AI agents: the four legal pages (terms, privacy,
 * refund, shipping) and the merchant's own pages, each written per language,
 * and the legal profile (contact details, delivery and return windows) the
 * legal templates and the contact page read. Every write goes through the
 * same queries as the dashboard's routes and is recorded in the activity log.
 */
import { tool } from "ai";
import { z } from "zod";
import { getDb } from "@/db";
import { ACTIONS, logActivity } from "@/lib/activity";
import { mediaDeliveryOf } from "@/lib/media";
import { toolOutput } from "@/lib/tool-output-schema";
import type { Env } from "@/types/env";
import type { McpProps } from "@/mcp/props";
import { getStore } from "../../../../cod-shared/queries/stores";
import { getLegalProfile, upsertLegalProfile } from "../../../../cod-shared/queries/store-pages";
import { PAGE_LOCALES, type PageLocale } from "../../../../cod-shared/legal/kinds";
import * as queries from "./queries";
import { slugSchema, upsertLegalProfileSchema } from "./validation";

const pageRef = z.string().trim().min(1).max(100).describe("The page's id or slug (terms, privacy, refund-policy, shipping-policy…), from listStorePages");
const language = z.enum(PAGE_LOCALES).describe("The language written");
const bodyHtml = z
  .string()
  .min(1)
  .max(200_000)
  .describe("The page's text as HTML: <h2>/<h3> headings, <p> paragraphs, <ul>/<ol> lists, <strong>, <em>, <a href>. Anything else is removed");

export const listStorePagesSchema = z.strictObject({});
export const getStorePageSchema = z.strictObject({ page: pageRef });
export const writeStorePageSchema = z.strictObject({
  page: pageRef,
  language,
  title: z.string().trim().min(1).max(200).optional().describe("Leave it out to keep the title this language has"),
  bodyHtml: bodyHtml.optional().describe("The page's whole text in this language as HTML (<h2>/<h3>, <p>, <ul>/<ol>, <strong>, <em>, <a href>); leave it out to keep the text this language has"),
  metaTitle: z.string().trim().max(200).nullable().optional().describe("The search title in this language; leave it out to keep it, null to clear it"),
  metaDescription: z.string().trim().max(300).nullable().optional().describe("The search description in this language; leave it out to keep it, null to clear it"),
});
export const createStorePageSchema = z.strictObject({
  slug: slugSchema.describe("Its address: /pages/<slug>; lowercase latin letters, digits and hyphens"),
  language,
  title: z.string().trim().min(1).max(200),
  bodyHtml,
  showInFooter: z.boolean().optional().describe("Link it in the footer's store pages column (default false)"),
});
export const updateStorePageSettingsSchema = z.strictObject({
  page: pageRef,
  slug: slugSchema.optional().describe("A new address breaks links to the old one: change it only when asked"),
  status: z.enum(["published", "draft"]).optional().describe("draft hides it from shoppers"),
  showInFooter: z.boolean().optional(),
  position: z.number().int().min(0).optional().describe("Order among the pages, lowest first"),
});
export const resetStorePageTextSchema = z.strictObject({ page: pageRef, language });
export const getLegalProfileSchema = z.strictObject({});
export const saveLegalProfileSchema = upsertLegalProfileSchema.strict();

export const STORE_PAGE_TOOL_SCHEMAS: Record<string, z.ZodRawShape> = {
  listStorePages: listStorePagesSchema.shape,
  getStorePage: getStorePageSchema.shape,
  writeStorePage: writeStorePageSchema.shape,
  createStorePage: createStorePageSchema.shape,
  updateStorePageSettings: updateStorePageSettingsSchema.shape,
  resetStorePageText: resetStorePageTextSchema.shape,
  getLegalProfile: getLegalProfileSchema.shape,
  saveLegalProfile: saveLegalProfileSchema.shape,
};

const summarySchema = z.looseObject({
  id: z.string(),
  kind: z.string().describe("terms, privacy, refund, shipping, or custom"),
  slug: z.string(),
  status: z.string(),
  showInFooter: z.boolean(),
  translations: z.array(z.looseObject({ locale: z.string(), title: z.string(), source: z.string().describe("template: the platform's words, never reviewed; merchant: written for this store") })),
});
const profileSchema = z.looseObject({ contactEmail: z.string().nullable(), contactPhone: z.string().nullable(), address: z.string().nullable() }).nullable();

export const STORE_PAGE_TOOL_OUTPUT_SCHEMAS: Record<string, z.ZodType> = {
  listStorePages: toolOutput({ pages: z.array(summarySchema) }),
  getStorePage: toolOutput({ page: summarySchema }),
  writeStorePage: toolOutput({ page: summarySchema, message: z.string() }),
  createStorePage: toolOutput({ page: summarySchema, message: z.string() }),
  updateStorePageSettings: toolOutput({ page: summarySchema, message: z.string() }),
  resetStorePageText: toolOutput({ page: summarySchema, message: z.string() }),
  getLegalProfile: toolOutput({ profile: profileSchema }),
  saveLegalProfile: toolOutput({ profile: profileSchema, message: z.string() }),
};

const issues = (error: z.ZodError) => error.issues.map((issue) => (issue.path.length ? `${issue.path.join(".")}: ${issue.message}` : issue.message)).join("; ");

export const getStorePageTools = (db: ReturnType<typeof getDb>, env: Env, props: McpProps) => {
  const actor = { id: props.userId, name: props.name || props.email || props.userId, role: props.role };
  const delivery = () => mediaDeliveryOf(env);

  async function find(storeId: string, ref: string) {
    const all = await queries.listStorePages(db, storeId);
    return all.find((page) => page.id === ref) ?? all.find((page) => page.slug === ref.toLowerCase()) ?? null;
  }

  async function detail(storeId: string, id: string) {
    const page = await queries.getStorePageOrThrow(db, storeId, id, delivery());
    const { bodies, ...summary } = page;
    const texts = Object.fromEntries(
      Object.entries(bodies)
        .filter(([, row]) => row)
        .map(([locale, row]) => [locale, { title: row!.title, bodyHtml: row!.bodyHtml, metaTitle: row!.metaTitle, metaDescription: row!.metaDescription, source: row!.source }]),
    );
    return { ...summary, texts };
  }

  async function opened(ref: string) {
    const store = await getStore(db);
    if (!store) return { error: "The store is not set up yet." } as const;
    const page = await find(store.id, ref);
    if (!page) return { error: `No page "${ref}". listStorePages gives every page's id and slug.` } as const;
    return { store, page } as const;
  }

  return {
    listStorePages: tool({
      description:
        "List the store's text pages: the four legal pages every store has (terms, privacy, refund, shipping; they can be hidden, never deleted) and the merchant's own pages. " +
        "Each with its slug (the address /pages/<slug>), whether shoppers see it, whether the footer links it, and its title per language with its source: template means the platform's standard words, never reviewed for this store.",
      inputSchema: z.object({}).passthrough(),
      execute: async () => {
        const store = await getStore(db);
        if (!store) return { success: false, error: "The store is not set up yet." };
        return { success: true, pages: await queries.listStorePages(db, store.id) };
      },
    }),

    getStorePage: tool({
      description: "One text page with its full text in every language it has (title, bodyHtml, search title and description, source).",
      inputSchema: z.object({}).passthrough(),
      execute: async (args) => {
        const parsed = getStorePageSchema.safeParse(args ?? {});
        if (!parsed.success) return { success: false, error: `Invalid arguments: ${issues(parsed.error)}. Expected: page (id or slug).` };
        const open = await opened(parsed.data.page);
        if ("error" in open) return { success: false, error: open.error };
        return { success: true, page: await detail(open.store.id, open.page.id) };
      },
    }),

    writeStorePage: tool({
      description:
        "Write one language of a text page: its title, its whole text (bodyHtml replaces the text in that language), its search title and description. Send only what changes: a field left out keeps its value, and the other languages keep theirs. " +
        "Write each language natively, saying the same thing. Every link in the text opens in a new tab. " +
        "Legal pages state facts about the store (delivery times, returns, who runs it): write only what the merchant confirmed, and put the facts in saveLegalProfile so resetStorePageText can rebuild the standard text from them.",
      inputSchema: z.object({}).passthrough(),
      execute: async (args) => {
        const parsed = writeStorePageSchema.safeParse(args ?? {});
        if (!parsed.success) return { success: false, error: `Invalid arguments: ${issues(parsed.error)}. Expected: page, language (${PAGE_LOCALES.join("|")}) and any of title, bodyHtml, metaTitle, metaDescription. Nothing was saved.` };
        const { page: ref, language: locale, ...changes } = parsed.data;
        if (Object.keys(changes).length === 0) return { success: false, error: "Send at least one of: title, bodyHtml, metaTitle, metaDescription. Nothing was saved." };
        const open = await opened(ref);
        if ("error" in open) return { success: false, error: open.error };
        const current = (await detail(open.store.id, open.page.id)).texts[locale];
        const title = changes.title ?? current?.title;
        const body = changes.bodyHtml ?? current?.bodyHtml;
        if (!title || !body) return { success: false, error: `${open.page.slug} has no text in ${locale} yet: send its title and bodyHtml. Nothing was saved.` };
        const text = {
          title,
          bodyHtml: body,
          metaTitle: changes.metaTitle !== undefined ? changes.metaTitle : (current?.metaTitle ?? null),
          metaDescription: changes.metaDescription !== undefined ? changes.metaDescription : (current?.metaDescription ?? null),
        };
        await queries.saveTranslation(db, open.store.id, open.page.id, locale as PageLocale, text, delivery());
        await logActivity(db, actor, ACTIONS.STORE_PAGE_TRANSLATION_SAVED, { type: "store_page", id: open.page.id, label: text.title }, { locale, via: "mcp" });
        return { success: true, page: await detail(open.store.id, open.page.id), message: `${open.page.slug} in ${locale}: ${Object.keys(changes).join(", ")} saved.` };
      },
    }),

    createStorePage: tool({
      description:
        "Create the merchant's own text page (about us, size guide…) in one language, at /pages/<slug>; write its other languages with writeStorePage. " +
        "It starts as a draft shoppers do not see: publish it with updateStorePageSettings (status \"published\") once its languages are written. " +
        "Link it from a menu with saveMenuItems ({type: \"page\", ref: \"<slug>\"}) or from the footer with showInFooter.",
      inputSchema: z.object({}).passthrough(),
      execute: async (args) => {
        const parsed = createStorePageSchema.safeParse(args ?? {});
        if (!parsed.success) return { success: false, error: `Invalid arguments: ${issues(parsed.error)}. Expected: slug, language, title, bodyHtml; optional showInFooter. Nothing was created.` };
        const store = await getStore(db);
        if (!store) return { success: false, error: "The store is not set up yet." };
        const { language: locale, ...rest } = parsed.data;
        if (await queries.slugExists(db, store.id, rest.slug)) return { success: false, error: `Another page already has the slug "${rest.slug}": write that one with writeStorePage, or pick another slug. Nothing was created.` };
        const page = await queries.createCustomPage(db, store.id, { ...rest, locale: locale as PageLocale }, delivery());
        await logActivity(db, actor, ACTIONS.STORE_PAGE_CREATED, { type: "store_page", id: page.id, label: rest.title }, { slug: rest.slug, kind: "custom", via: "mcp" });
        return { success: true, page: await detail(store.id, page.id), message: `Page "${rest.title}" created at /pages/${rest.slug} as a draft: shoppers see it once updateStorePageSettings sets status "published".` };
      },
    }),

    updateStorePageSettings: tool({
      description: "Publish or hide a text page (status), link it in the footer or not (showInFooter), change its order (position) or its address (slug). Its title, text and search title and description are per language: writeStorePage sets them.",
      inputSchema: z.object({}).passthrough(),
      execute: async (args) => {
        const parsed = updateStorePageSettingsSchema.safeParse(args ?? {});
        if (!parsed.success) return { success: false, error: `Invalid arguments: ${issues(parsed.error)}. Expected: page and any of slug, status (published|draft), showInFooter, position (a title or search text is per language: writeStorePage with page, language and only the fields that change). Nothing was changed.` };
        const { page: ref, ...changes } = parsed.data;
        if (Object.keys(changes).length === 0) return { success: false, error: "Send at least one of: slug, status, showInFooter, position (a title or search text is per language: writeStorePage sets it). Nothing was changed." };
        const open = await opened(ref);
        if ("error" in open) return { success: false, error: open.error };
        if (changes.slug && (await queries.slugExists(db, open.store.id, changes.slug, open.page.id))) return { success: false, error: `Another page already has the slug "${changes.slug}". Nothing was changed.` };
        await queries.updateStorePageMeta(db, open.store.id, open.page.id, changes, delivery());
        await logActivity(db, actor, ACTIONS.STORE_PAGE_UPDATED, { type: "store_page", id: open.page.id, label: open.page.slug }, { fields: Object.keys(changes), via: "mcp" });
        return { success: true, page: await detail(open.store.id, open.page.id), message: `Page ${open.page.slug} updated: ${Object.keys(changes).join(", ")}.` };
      },
    }),

    resetStorePageText: tool({
      description:
        "Rebuild one language of a legal page (terms, privacy, refund, shipping) from the platform's standard text and the store's legal profile, replacing what was written there. " +
        "Run it after saveLegalProfile so the page states the new facts. A custom page has no standard text.",
      inputSchema: z.object({}).passthrough(),
      execute: async (args) => {
        const parsed = resetStorePageTextSchema.safeParse(args ?? {});
        if (!parsed.success) return { success: false, error: `Invalid arguments: ${issues(parsed.error)}. Expected: page, language.` };
        const open = await opened(parsed.data.page);
        if ("error" in open) return { success: false, error: open.error };
        if (open.page.kind === "custom") return { success: false, error: `${open.page.slug} is the merchant's own page: it has no standard text to rebuild. Write it with writeStorePage. Nothing was changed.` };
        const text = await queries.resetTranslationToTemplate(db, open.store.id, open.page.id, parsed.data.language as PageLocale, delivery());
        await logActivity(db, actor, ACTIONS.STORE_PAGE_TRANSLATION_RESET, { type: "store_page", id: open.page.id, label: text.title }, { locale: parsed.data.language, via: "mcp" });
        return { success: true, page: await detail(open.store.id, open.page.id), message: `${open.page.slug} in ${parsed.data.language} rebuilt from the standard text and the legal profile.` };
      },
    }),

    getLegalProfile: tool({
      description:
        "The store's facts that its legal pages and contact page state: legal name, RC and NIF numbers, address, contact email and phone, the return window in days (0: no returns offered) and the delivery window in days. Null fields were never given.",
      inputSchema: z.object({}).passthrough(),
      execute: async () => {
        const store = await getStore(db);
        if (!store) return { success: false, error: "The store is not set up yet." };
        return { success: true, profile: (await getLegalProfile(db, store.id)) ?? null };
      },
    }),

    saveLegalProfile: tool({
      description:
        "Save the store's facts (send only what changes): legalName, rcNumber, nif, address, contactEmail, contactPhone, returnWindowDays (0-90; 0 means no returns offered), deliveryMinDays and deliveryMaxDays (0-60). " +
        "Only facts the merchant gave: never guess them. The contact details show on the storefront; the legal pages state them once rebuilt with resetStorePageText.",
      inputSchema: z.object({}).passthrough(),
      execute: async (args) => {
        const parsed = saveLegalProfileSchema.safeParse(args ?? {});
        if (!parsed.success) return { success: false, error: `Invalid arguments: ${issues(parsed.error)}. Nothing was saved.` };
        if (Object.keys(parsed.data).length === 0) return { success: false, error: "Send at least one fact to save." };
        const store = await getStore(db);
        if (!store) return { success: false, error: "The store is not set up yet." };
        const current = await getLegalProfile(db, store.id);
        const min = parsed.data.deliveryMinDays ?? current?.deliveryMinDays ?? 2;
        const max = parsed.data.deliveryMaxDays ?? current?.deliveryMaxDays ?? 7;
        if (min > max) return { success: false, error: `deliveryMinDays (${min}) cannot be more than deliveryMaxDays (${max}). Nothing was saved.` };
        const kept = current ? (({ storeId: _store, updatedAt: _updated, ...facts }) => facts)(current) : {};
        const profile = await upsertLegalProfile(db, store.id, { ...kept, ...parsed.data });
        await logActivity(db, actor, ACTIONS.STORE_LEGAL_PROFILE_UPDATED, { type: "store_page", id: store.id }, { fields: Object.keys(parsed.data), via: "mcp" });
        const unset = [
          ...(["legalName", "rcNumber", "nif", "address", "contactEmail", "contactPhone"] as const).filter((key) => !profile[key]),
          ...(profile.returnWindowDays === 0 ? ["returnWindowDays (0: the legal pages say no returns are offered)"] : []),
          ...(profile.deliveryMinDays === 2 && profile.deliveryMaxDays === 7 && parsed.data.deliveryMinDays === undefined && parsed.data.deliveryMaxDays === undefined ? ["deliveryMinDays and deliveryMaxDays (2 to 7 days)"] : []),
        ];
        const ask = unset.length ? ` Still the defaults, to confirm with the merchant: ${unset.join(", ")}.` : "";
        return { success: true, profile, message: `Saved: ${Object.keys(parsed.data).join(", ")}.${ask} Rebuild each legal page with resetStorePageText for it to state these facts.` };
      },
    }),
  };
};
