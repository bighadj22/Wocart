/**
 * The collections a product write names (`collectionIds`), for every writer
 * of products — the dashboard's routes and the AI agents' tools alike: the
 * ids are checked before the product is written, so an unknown one never
 * leaves a half-made product, and applied after.
 */
import type { AppDb } from "../../../cod-shared/db/client";
import { getStore } from "../../../cod-shared/queries/stores";
import { eq, or } from "drizzle-orm";
import { productCategories, shippingProfiles } from "../../../cod-shared/db/schema";
import { listCollections, productCollectionIds, setProductCollections, unknownCollectionIds } from "../../../cod-shared/queries/collections";

export type CollectionsCheck = { ok: true; apply: (productId: string) => Promise<void> } | { ok: false; unknown: string[] };

/** Checks the ids; `apply` puts the product in exactly those collections (nothing when none were named). */
export async function checkProductCollections(db: AppDb, collectionIds: readonly string[] | undefined): Promise<CollectionsCheck> {
  if (collectionIds === undefined) return { ok: true, apply: async () => {} };
  const store = await getStore(db);
  const unknown = store ? await unknownCollectionIds(db, store.id, collectionIds) : [...collectionIds];
  if (!store || unknown.length) return { ok: false, unknown };
  return {
    ok: true,
    apply: async (productId) => {
      await setProductCollections(db, store.id, productId, collectionIds);
    },
  };
}

/** A product as its own page reads it: its fields and the collections it is in. */
export async function withCollections<T extends { id: string }>(db: AppDb, product: T) {
  return { ...product, collectionIds: await productCollectionIds(db, product.id) };
}

/** An agent names a collection by id or by handle (`best-sellers`); both read as its id. Unknown names stay as sent, for the check to refuse. */
export async function collectionIdsOf(db: AppDb, refs: readonly string[] | undefined): Promise<string[] | undefined> {
  if (refs === undefined || refs.length === 0) return refs === undefined ? undefined : [];
  const store = await getStore(db);
  if (!store) return [...refs];
  const all = await listCollections(db, store.id);
  const ids = new Set(all.map((collection) => collection.id));
  const byHandle = new Map(all.map((collection) => [collection.handle, collection.id]));
  return refs.map((ref) => (ids.has(ref) ? ref : byHandle.get(ref.trim().toLowerCase()) ?? ref));
}

export const UNKNOWN_COLLECTIONS_HINT = "listCollections gives every collection's id and handle; createCollection makes a new one.";

/**
 * A product write's category (by id or slug) and shipping profile, read as ids:
 * a name that matches none is refused in words before the product is written.
 */
export async function productReferences(
  db: AppDb,
  refs: { categoryId?: string | null; shippingProfileId?: string | null },
): Promise<{ ok: true; categoryId?: string | null; shippingProfileId?: string | null } | { ok: false; error: string }> {
  const out: { categoryId?: string | null; shippingProfileId?: string | null } = {};
  if (refs.categoryId !== undefined) {
    if (refs.categoryId === null || refs.categoryId === "") out.categoryId = null;
    else {
      const ref = refs.categoryId.trim();
      const row = await db
        .select({ id: productCategories.id })
        .from(productCategories)
        .where(or(eq(productCategories.id, ref), eq(productCategories.slug, ref.toLowerCase())))
        .get();
      if (!row) return { ok: false, error: `Unknown category "${ref}". listProductGroups gives every category's id and slug; createProductGroup makes a new one.` };
      out.categoryId = row.id;
    }
  }
  if (refs.shippingProfileId !== undefined) {
    if (refs.shippingProfileId === null || refs.shippingProfileId === "") out.shippingProfileId = null;
    else {
      const row = await db.select({ id: shippingProfiles.id }).from(shippingProfiles).where(eq(shippingProfiles.id, refs.shippingProfileId)).get();
      if (!row) return { ok: false, error: `Unknown shipping profile "${refs.shippingProfileId}". listShippingProfiles gives every profile's id; leave it out to use the store's default.` };
      out.shippingProfileId = row.id;
    }
  }
  return { ok: true, ...out };
}
