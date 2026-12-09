/**
 * Collections for AI agents: the merchant's curated product lists (Best
 * sellers, Featured, New arrivals) that a theme's sections show by handle.
 * Not categories: a product has one category (listProductGroups) and joins
 * any number of collections. Every write goes through the same cod-shared
 * queries as the dashboard's routes and is recorded in the activity log.
 */
import { tool } from "ai";
import { z } from "zod";
import { getDb } from "@/db";
import { ACTIONS, logActivity } from "@/lib/activity";
import { mediaDeliveryOf } from "@/lib/media";
import { toolOutput } from "@/lib/tool-output-schema";
import { toolId } from "@/lib/tool-input";
import type { Env } from "@/types/env";
import type { McpProps } from "@/mcp/props";
import { COLLECTION_HANDLE_RE, COLLECTION_MAX_PRODUCTS } from "../../../../cod-shared/catalog/collections";
import {
  createCollection,
  deleteCollection,
  getCollection,
  listCollections,
  setCollectionProducts,
  updateCollection,
} from "../../../../cod-shared/queries/collections";
import { getStore } from "../../../../cod-shared/queries/stores";

const collectionRef = z.string().trim().min(1).max(100).describe("The collection's id or handle (e.g. best-sellers), from listCollections");
const handleSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(COLLECTION_HANDLE_RE, "a handle is lowercase latin letters, digits and hyphens, e.g. summer-sale")
  .describe("How themes name it: lowercase latin letters, digits and hyphens, e.g. summer-sale");

export const listCollectionsSchema = z.strictObject({});
export const getCollectionDetailsSchema = z.strictObject({ collection: collectionRef });
export const createCollectionToolSchema = z.strictObject({
  title: z.string().trim().min(1).max(100).describe("Its name in the store's primary language, e.g. Best sellers"),
  handle: handleSchema.optional().describe("Lowercase latin letters, digits and hyphens. Omit to make one from a latin title; required when the title is not in latin letters"),
  description: z.string().trim().max(1000).nullable().optional().describe("Optional text a theme may show with it"),
  productIds: z.array(toolId()).max(COLLECTION_MAX_PRODUCTS).optional().describe("Products to put in it now, in order"),
});
export const updateCollectionToolSchema = z.strictObject({
  collection: collectionRef,
  title: z.string().trim().min(1).max(100).optional(),
  handle: handleSchema.optional().describe("A new handle moves it out of every theme section that named the old one"),
  description: z.string().trim().max(1000).nullable().optional(),
});
export const deleteCollectionSchema = z.strictObject({ collection: collectionRef });
export const addProductsToCollectionSchema = z.strictObject({
  collection: collectionRef,
  productIds: z.array(toolId()).min(1).max(COLLECTION_MAX_PRODUCTS).describe("Products to add; ones already in it stay where they are"),
  atStart: z.boolean().optional().describe("true puts them first; default last"),
});
export const removeProductsFromCollectionSchema = z.strictObject({
  collection: collectionRef,
  productIds: z.array(toolId()).min(1).max(COLLECTION_MAX_PRODUCTS).describe("Products to take out (they stay in the catalog)"),
});
export const setCollectionProductsSchema = z.strictObject({
  collection: collectionRef,
  productIds: z.array(toolId()).max(COLLECTION_MAX_PRODUCTS).describe("The COMPLETE list, in order: it replaces the collection's products"),
});

export const COLLECTION_TOOL_SCHEMAS: Record<string, z.ZodRawShape> = {
  listCollections: listCollectionsSchema.shape,
  getCollectionDetails: getCollectionDetailsSchema.shape,
  createCollection: createCollectionToolSchema.shape,
  updateCollection: updateCollectionToolSchema.shape,
  deleteCollection: deleteCollectionSchema.shape,
  addProductsToCollection: addProductsToCollectionSchema.shape,
  removeProductsFromCollection: removeProductsFromCollectionSchema.shape,
  setCollectionProducts: setCollectionProductsSchema.shape,
};

const summarySchema = z.looseObject({
  id: z.string(),
  handle: z.string().describe("How themes name it"),
  title: z.string(),
  productCount: z.number().int(),
});
const detailSchema = z.looseObject({
  id: z.string(),
  handle: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  products: z.array(z.looseObject({ id: z.string(), name: z.string(), visible: z.boolean().describe("Whether shoppers see it now") })).describe("In order"),
});

export const COLLECTION_TOOL_OUTPUT_SCHEMAS: Record<string, z.ZodType> = {
  listCollections: toolOutput({ count: z.number().int(), collections: z.array(summarySchema) }),
  getCollectionDetails: toolOutput({ collection: detailSchema }),
  createCollection: toolOutput({ collection: detailSchema, message: z.string() }),
  updateCollection: toolOutput({ collection: detailSchema, message: z.string() }),
  deleteCollection: toolOutput({ message: z.string() }),
  addProductsToCollection: toolOutput({ collection: detailSchema, message: z.string() }),
  removeProductsFromCollection: toolOutput({ collection: detailSchema, message: z.string() }),
  setCollectionProducts: toolOutput({ collection: detailSchema, message: z.string() }),
};

const issues = (error: z.ZodError) => error.issues.map((issue) => (issue.path.length ? `${issue.path.join(".")}: ${issue.message}` : issue.message)).join("; ");

/** A latin title made into a handle; null when nothing latin is left. */
export function handleFromTitle(title: string): string | null {
  const handle = title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64)
    .replace(/-+$/g, "");
  return COLLECTION_HANDLE_RE.test(handle) ? handle : null;
}

export const getCollectionTools = (db: ReturnType<typeof getDb>, env: Env, props: McpProps) => {
  const actor = { id: props.userId, name: props.name || props.email || props.userId, role: props.role };

  async function storeId(): Promise<string | null> {
    return (await getStore(db))?.id ?? null;
  }

  async function find(store: string, ref: string) {
    const all = await listCollections(db, store);
    const hit = all.find((collection) => collection.id === ref) ?? all.find((collection) => collection.handle === ref.toLowerCase());
    return hit ?? null;
  }

  const notFound = (ref: string) => ({ success: false as const, error: `No collection "${ref}". listCollections gives every collection's id and handle.` });

  async function saveProducts(store: string, id: string, productIds: readonly string[]) {
    const result = await setCollectionProducts(db, store, id, productIds);
    if (result.ok) return null;
    if (result.reason === "unknown_products") return `Unknown products: ${result.ids.join(", ")}. listProducts gives their IDs.`;
    if (result.reason === "too_many") return `A collection holds at most ${COLLECTION_MAX_PRODUCTS} products.`;
    if (result.reason === "duplicate_product") return "A product is listed twice.";
    return "The collection no longer exists.";
  }

  const detail = (store: string, id: string) => getCollection(db, store, id, mediaDeliveryOf(env));

  return {
    listCollections: tool({
      description:
        "List the store's collections: curated product lists (e.g. best-sellers, featured, new-arrivals) that theme sections show by handle. " +
        "Not categories — a product has one category (listProductGroups) and can be in many collections.",
      inputSchema: z.object({}).passthrough(),
      execute: async () => {
        const store = await storeId();
        if (!store) return { success: false, error: "The store is not set up yet." };
        const collections = await listCollections(db, store);
        return { success: true, count: collections.length, collections: collections.map(({ id, handle, title, productCount }) => ({ id, handle, title, productCount })) };
      },
    }),

    getCollectionDetails: tool({
      description: "A collection with its products in order, each saying whether shoppers see it now (an ACTIVE, visible product).",
      inputSchema: z.object({}).passthrough(),
      execute: async (args) => {
        const parsed = getCollectionDetailsSchema.safeParse(args ?? {});
        if (!parsed.success) return { success: false, error: `Invalid arguments: ${issues(parsed.error)}. Expected: collection (id or handle).` };
        const store = await storeId();
        const hit = store ? await find(store, parsed.data.collection) : null;
        if (!store || !hit) return notFound(parsed.data.collection);
        return { success: true, collection: await detail(store, hit.id) };
      },
    }),

    createCollection: tool({
      description:
        "Create a collection (a curated product list a theme section can show). Give a title; the handle is made from a latin title, or send one (required for an Arabic title). " +
        "Optionally put products in it at once with productIds. Translate its title with translateContent (resource collection).",
      inputSchema: z.object({}).passthrough(),
      execute: async (args) => {
        const parsed = createCollectionToolSchema.safeParse(args ?? {});
        if (!parsed.success) return { success: false, error: `Invalid arguments: ${issues(parsed.error)}. Expected: title; optional handle, description, productIds.` };
        const store = await storeId();
        if (!store) return { success: false, error: "The store is not set up yet." };
        const handle = parsed.data.handle ?? handleFromTitle(parsed.data.title);
        if (!handle) return { success: false, error: "The title has no latin letters to make a handle from: send handle too, e.g. summer-sale. Nothing was created." };
        const created = await createCollection(db, store, { handle, title: parsed.data.title, description: parsed.data.description ?? null });
        if (!created.ok) return { success: false, error: `Another collection already has the handle "${handle}". Send another handle, or use that collection (listCollections). Nothing was created.` };
        if (parsed.data.productIds?.length) {
          const problem = await saveProducts(store, created.id, parsed.data.productIds);
          if (problem) {
            await deleteCollection(db, store, created.id);
            return { success: false, error: `${problem} Nothing was created.` };
          }
        }
        await logActivity(db, actor, ACTIONS.COLLECTION_CREATED, { type: "collection", id: created.id, label: parsed.data.title }, { handle, via: "mcp" });
        return { success: true, collection: await detail(store, created.id), message: `Collection "${parsed.data.title}" created with the handle ${handle}.` };
      },
    }),

    updateCollection: tool({
      description:
        "Rename a collection or change its description or handle. A theme names a collection by handle: a new handle takes it out of every theme section that named the old one, so change it only when asked.",
      inputSchema: z.object({}).passthrough(),
      execute: async (args) => {
        const parsed = updateCollectionToolSchema.safeParse(args ?? {});
        if (!parsed.success) return { success: false, error: `Invalid arguments: ${issues(parsed.error)}. Expected: collection, and any of title, handle, description.` };
        const store = await storeId();
        const hit = store ? await find(store, parsed.data.collection) : null;
        if (!store || !hit) return notFound(parsed.data.collection);
        const { collection: _ref, ...changes } = parsed.data;
        const result = await updateCollection(db, store, hit.id, changes);
        if (!result.ok && result.reason === "not_found") return notFound(parsed.data.collection);
        if (!result.ok) return { success: false, error: `Another collection already has the handle "${changes.handle}". Nothing was changed.` };
        const collection = await detail(store, hit.id);
        await logActivity(db, actor, ACTIONS.COLLECTION_UPDATED, { type: "collection", id: hit.id, label: collection?.title ?? hit.title }, { ...changes, via: "mcp" });
        return { success: true, collection, message: "Collection updated." };
      },
    }),

    deleteCollection: tool({
      description:
        "Delete a collection. Its products stay in the catalog; a theme section that showed it then shows nothing. Cannot be undone: confirm with the merchant first.",
      inputSchema: z.object({}).passthrough(),
      execute: async (args) => {
        const parsed = deleteCollectionSchema.safeParse(args ?? {});
        if (!parsed.success) return { success: false, error: `Invalid arguments: ${issues(parsed.error)}. Expected: collection (id or handle).` };
        const store = await storeId();
        const hit = store ? await find(store, parsed.data.collection) : null;
        if (!store || !hit) return notFound(parsed.data.collection);
        await deleteCollection(db, store, hit.id);
        await logActivity(db, actor, ACTIONS.COLLECTION_DELETED, { type: "collection", id: hit.id, label: hit.title }, { handle: hit.handle, via: "mcp" });
        return { success: true, message: `Collection "${hit.title}" deleted; its ${hit.productCount} product(s) stay in the catalog.` };
      },
    }),

    addProductsToCollection: tool({
      description: "Add products to a collection, last (or first with atStart). Products already in it keep their place.",
      inputSchema: z.object({}).passthrough(),
      execute: async (args) => {
        const parsed = addProductsToCollectionSchema.safeParse(args ?? {});
        if (!parsed.success) return { success: false, error: `Invalid arguments: ${issues(parsed.error)}. Expected: collection, productIds; optional atStart.` };
        const store = await storeId();
        const hit = store ? await find(store, parsed.data.collection) : null;
        if (!store || !hit) return notFound(parsed.data.collection);
        const current = (await detail(store, hit.id))?.products.map((product) => product.id) ?? [];
        const added = [...new Set(parsed.data.productIds)].filter((id) => !current.includes(id));
        const next = parsed.data.atStart ? [...added, ...current] : [...current, ...added];
        const problem = await saveProducts(store, hit.id, next);
        if (problem) return { success: false, error: `${problem} Nothing was changed.` };
        await logActivity(db, actor, ACTIONS.COLLECTION_PRODUCTS_SAVED, { type: "collection", id: hit.id, label: hit.title }, { count: next.length, via: "mcp" });
        return { success: true, collection: await detail(store, hit.id), message: `${added.length} product(s) added; it holds ${next.length}.` };
      },
    }),

    removeProductsFromCollection: tool({
      description: "Take products out of a collection. They stay in the catalog.",
      inputSchema: z.object({}).passthrough(),
      execute: async (args) => {
        const parsed = removeProductsFromCollectionSchema.safeParse(args ?? {});
        if (!parsed.success) return { success: false, error: `Invalid arguments: ${issues(parsed.error)}. Expected: collection, productIds.` };
        const store = await storeId();
        const hit = store ? await find(store, parsed.data.collection) : null;
        if (!store || !hit) return notFound(parsed.data.collection);
        const current = (await detail(store, hit.id))?.products.map((product) => product.id) ?? [];
        const drop = new Set(parsed.data.productIds);
        const next = current.filter((id) => !drop.has(id));
        const problem = await saveProducts(store, hit.id, next);
        if (problem) return { success: false, error: `${problem} Nothing was changed.` };
        await logActivity(db, actor, ACTIONS.COLLECTION_PRODUCTS_SAVED, { type: "collection", id: hit.id, label: hit.title }, { count: next.length, via: "mcp" });
        return { success: true, collection: await detail(store, hit.id), message: `${current.length - next.length} product(s) removed; it holds ${next.length}.` };
      },
    }),

    setCollectionProducts: tool({
      description:
        "Replace a collection's products with this COMPLETE ordered list (to reorder it, or to set it in one go). An empty list empties it. " +
        "To add or remove a few, use addProductsToCollection or removeProductsFromCollection instead.",
      inputSchema: z.object({}).passthrough(),
      execute: async (args) => {
        const parsed = setCollectionProductsSchema.safeParse(args ?? {});
        if (!parsed.success) return { success: false, error: `Invalid arguments: ${issues(parsed.error)}. Expected: collection, productIds (the complete ordered list).` };
        const store = await storeId();
        const hit = store ? await find(store, parsed.data.collection) : null;
        if (!store || !hit) return notFound(parsed.data.collection);
        const problem = await saveProducts(store, hit.id, parsed.data.productIds);
        if (problem) return { success: false, error: `${problem} Nothing was changed.` };
        await logActivity(db, actor, ACTIONS.COLLECTION_PRODUCTS_SAVED, { type: "collection", id: hit.id, label: hit.title }, { count: parsed.data.productIds.length, via: "mcp" });
        return { success: true, collection: await detail(store, hit.id), message: `The collection holds ${parsed.data.productIds.length} product(s).` };
      },
    }),
  };
};
