import { and, eq, inArray, ne } from "drizzle-orm";
import { offers, products, productVariants, stockMovements } from "../db/schema";
import type { AppDb } from "../db/client";
import { planVariantSync, type DesiredVariant, type VariantSyncRefusal } from "../catalog/variants";
import { parseVariantOptions, type VariantOption } from "../i18n/translations";
import { chunkIds } from "./d1-limits";
import { pruneOptionTranslations } from "./translations";

type BatchStatement = Parameters<AppDb["batch"]>[0][number];

export interface CreateVariantData {
  variations: Record<string, string>;
  price: number;
  compareAtPrice?: number | null;
  /** What one unit costs the merchant (DZD); null falls back to the product's cost. */
  costPrice?: number | null;
  sku: string;
  barcode?: string | null;
  inventory: number;
  lowStockThreshold?: number;
  weightKg?: number | null;
  imageId?: string | null;
  isDefault: boolean;
  active: boolean;
  position: number;
}

export interface UpdateVariantData {
  variations?: Record<string, string>;
  price?: number;
  compareAtPrice?: number | null;
  costPrice?: number | null;
  sku?: string;
  barcode?: string | null;
  inventory?: number;
  lowStockThreshold?: number;
  weightKg?: number | null;
  imageId?: string | null;
  isDefault?: boolean;
  active?: boolean;
  position?: number;
}

function parseVariant(v: typeof productVariants.$inferSelect) {
  return { ...v, variations: JSON.parse(v.variations) as Record<string, string> };
}

/**
 * Ledger discipline: every tracked-SKU inventory change writes a movement row.
 * Catalog edits (create/update/delete) previously mutated inventory with no
 * ledger entry, so the movement log stopped reconciling to real stock.
 * The activity log records WHO edited; the stock ledger records the math.
 */
function buildInventoryMovement(
  db: AppDb,
  input: {
    productId: string;
    variantId: string | null;
    delta: number;
    qtyBefore: number;
    qtyAfter: number;
    reason: string;
  },
): BatchStatement {
  return db
    .insert(stockMovements)
    .values({
      id: crypto.randomUUID(),
      productId: input.productId,
      variantId: input.variantId,
      type: input.delta > 0 ? "ADJUSTMENT_ADD" : "ADJUSTMENT_REMOVE",
      delta: input.delta,
      qtyBefore: input.qtyBefore,
      qtyAfter: input.qtyAfter,
      reason: input.reason,
      reference: null,
      createdBy: "system",
      createdByName: "النظام",
      createdAt: new Date().toISOString(),
    });
}

export async function getVariantsByProduct(db: AppDb, productId: string) {
  const variants = await db
    .select()
    .from(productVariants)
    .where(eq(productVariants.productId, productId))
    .orderBy(productVariants.position)
    .all();
  return variants.map(parseVariant);
}

export async function getVariantById(db: AppDb, variantId: string) {
  const v = await db.select().from(productVariants).where(eq(productVariants.id, variantId)).get();
  return v ? parseVariant(v) : null;
}

export async function createVariant(db: AppDb, productId: string, data: CreateVariantData) {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  const statements: BatchStatement[] = [
    db.insert(productVariants).values({
      id,
      productId,
      variations: JSON.stringify(data.variations),
      currency: "DZD",
      price: data.price,
      compareAtPrice: data.compareAtPrice ?? null,
      costPrice: data.costPrice ?? null,
      sku: data.sku ?? null,
      barcode: data.barcode ?? null,
      inventory: data.inventory,
      lowStockThreshold: data.lowStockThreshold ?? 5,
      weightKg: data.weightKg ?? null,
      imageId: data.imageId ?? null,
      isDefault: data.isDefault,
      active: data.active,
      position: data.position,
      createdAt: now,
      updatedAt: now,
    }),
  ];

  // Opening stock enters the ledger for tracked products — the audit trail
  // must reconcile to inventory from the variant's first day.
  if (data.inventory > 0) {
    const productRow = await db
      .select({ trackInventory: products.trackInventory })
      .from(products)
      .where(eq(products.id, productId))
      .get();
    if (productRow?.trackInventory) {
      statements.push(
        buildInventoryMovement(db, {
          productId,
          variantId: id,
          delta: data.inventory,
          qtyBefore: 0,
          qtyAfter: data.inventory,
          reason: "Opening stock — variant created",
        }),
      );
    }
  }

  await db.batch(statements as [BatchStatement, ...BatchStatement[]]);

  return getVariantById(db, id);
}

export async function updateVariant(db: AppDb, variantId: string, data: UpdateVariantData) {
  const updates: Record<string, unknown> = { updatedAt: new Date().toISOString() };

  if (data.variations !== undefined) updates.variations = JSON.stringify(data.variations);
  if (data.price !== undefined) updates.price = data.price;
  if (data.compareAtPrice !== undefined) updates.compareAtPrice = data.compareAtPrice ?? null;
  if (data.costPrice !== undefined) updates.costPrice = data.costPrice ?? null;
  if (data.sku !== undefined) updates.sku = data.sku ?? null;
  if (data.barcode !== undefined) updates.barcode = data.barcode ?? null;
  if (data.inventory !== undefined) updates.inventory = data.inventory;
  if (data.lowStockThreshold !== undefined) updates.lowStockThreshold = data.lowStockThreshold;
  if (data.weightKg !== undefined) updates.weightKg = data.weightKg ?? null;
  if (data.imageId !== undefined) updates.imageId = data.imageId ?? null;
  if (data.isDefault !== undefined) updates.isDefault = data.isDefault;
  if (data.active !== undefined) updates.active = data.active;
  if (data.position !== undefined) updates.position = data.position;

  const statements: BatchStatement[] = [
    db.update(productVariants).set(updates).where(eq(productVariants.id, variantId)),
  ];

  // Direct inventory edits are manual adjustments — log them like one.
  if (data.inventory !== undefined) {
    const variantRow = await db
      .select({ productId: productVariants.productId, inventory: productVariants.inventory })
      .from(productVariants)
      .where(eq(productVariants.id, variantId))
      .get();
    if (variantRow) {
      const productRow = await db
        .select({ trackInventory: products.trackInventory })
        .from(products)
        .where(eq(products.id, variantRow.productId))
        .get();
      if (productRow?.trackInventory) {
        const qtyBefore = variantRow.inventory;
        const delta = data.inventory - qtyBefore;
        if (delta !== 0) {
          statements.push(
            buildInventoryMovement(db, {
              productId: variantRow.productId,
              variantId,
              delta,
              qtyBefore,
              qtyAfter: data.inventory,
              reason: "Variant inventory edited",
            }),
          );
        }
      }
    }
  }

  await db.batch(statements as [BatchStatement, ...BatchStatement[]]);
  return getVariantById(db, variantId);
}

/**
 * The offers locked to any of these variants, by trigger or reward: `all` of
 * them, and the ones among them a merchant had switched on (`active`).
 */
async function offersLockedTo(db: AppDb, variantIds: string[]) {
  const found = new Map<string, boolean>();
  for (const chunk of chunkIds(variantIds)) {
    for (const column of [offers.triggerVariantId, offers.rewardVariantId]) {
      const rows = await db.select({ id: offers.id, status: offers.status }).from(offers).where(inArray(column, chunk)).all();
      for (const row of rows) found.set(row.id, row.status === "active");
    }
  }
  return { all: [...found.keys()], active: [...found].filter(([, active]) => active).map(([id]) => id) };
}

/**
 * Switch these offers off, recording that a variant they were locked to went:
 * the database clears the lock, and an offer switched back on as it is would
 * apply to every variant (`OFFER_PAUSE_REASONS`).
 */
const pauseOffers = (db: AppDb, offerIds: string[], now: string): BatchStatement[] =>
  chunkIds(offerIds).map((chunk) =>
    db.update(offers).set({ status: "inactive", pausedReason: "variant_removed", updatedAt: now }).where(inArray(offers.id, chunk)),
  );

/**
 * Remove a variant. Order lines and abandoned checkouts that named it keep
 * their label and lose only the link, and its stock movements go with it
 * (the database does both, migration 0042): Σ(movements) stays reconciled to
 * the tracked pool, with no productId-level surrogate to double-count. An
 * offer locked to it is switched off, not widened to every variant.
 */
export async function deleteVariant(db: AppDb, variantId: string) {
  const locked = await offersLockedTo(db, [variantId]);
  await db.batch([
    db.delete(productVariants).where(eq(productVariants.id, variantId)),
    ...pauseOffers(db, locked.all, new Date().toISOString()),
  ]);
  return { success: true, pausedOfferIds: locked.active };
}

/** A variant as the merchant's save gives it: `id` keeps one the product has, without it one is added. */
export interface SyncVariantData extends DesiredVariant {
  price: number;
  /** Left out, a kept variant keeps its own; a new one has none (or 0 stock, alert at 5, active). */
  compareAtPrice?: number | null;
  costPrice?: number | null;
  barcode?: string | null;
  inventory?: number;
  lowStockThreshold?: number;
  weightKg?: number | null;
  imageId?: string | null;
  active?: boolean;
}

/** At most this many variants on one product. */
export const MAX_VARIANTS_PER_PRODUCT = 250;

export type SyncVariantsOutcome =
  | { ok: true; variants: ReturnType<typeof parseVariant>[]; removed: string[]; pausedOfferIds: string[] }
  | {
      ok: false;
      refusal:
        | VariantSyncRefusal
        | { reason: "product_not_found" | "sku_required" }
        | { reason: "sku_taken"; sku: string; by: "variant" | "product"; existingId: string };
    };

/**
 * Make `desired` the product's whole list of variants, in one batch: the
 * variants it leaves out are removed, the others updated or added in its
 * order, and stock changes enter the ledger. Nothing is written when the
 * list is refused, and a failure part-way writes nothing either, so a
 * removed variant can never outlive a save that changed its options.
 *
 * With `options`, the product's options are saved in the same batch and the
 * list is judged against them: no options make it a product sold by its own
 * SKU, refused when it has none. Without, the stored options stand.
 *
 * An offer locked to a removed variant (its trigger or its reward) is
 * switched off in the same batch: the database would otherwise unlink the
 * variant and the offer would apply to every variant of the product.
 */
export async function syncProductVariants(
  db: AppDb,
  productId: string,
  desired: readonly SyncVariantData[],
  options?: readonly VariantOption[],
): Promise<SyncVariantsOutcome> {
  const product = await db
    .select({ hasVariants: products.hasVariants, variantOptions: products.variantOptions, trackInventory: products.trackInventory, sku: products.sku })
    .from(products)
    .where(eq(products.id, productId))
    .get();
  if (!product) return { ok: false, refusal: { reason: "product_not_found" } };
  if (options?.length === 0 && !product.sku) return { ok: false, refusal: { reason: "sku_required" } };

  const existing = await db.select().from(productVariants).where(eq(productVariants.productId, productId)).all();
  const judgedBy = options ?? (product.hasVariants ? parseVariantOptions(product.variantOptions) : []);
  const planned = planVariantSync({ options: judgedBy, existingIds: existing.map((row) => row.id), desired });
  if (!planned.ok) return planned;
  const { plan } = planned;

  const skus = desired.map((row) => row.sku.trim());
  const clashes = await Promise.all([
    ...chunkIds(skus).map((chunk) =>
      db.select({ id: productVariants.id, sku: productVariants.sku }).from(productVariants)
        .where(and(inArray(productVariants.sku, chunk), ne(productVariants.productId, productId))).all()
        .then((rows) => rows.map((row) => ({ ...row, by: "variant" as const }))),
    ),
    ...chunkIds(skus).map((chunk) =>
      db.select({ id: products.id, sku: products.sku }).from(products)
        .where(and(inArray(products.sku, chunk), ne(products.id, productId))).all()
        .then((rows) => rows.map((row) => ({ ...row, by: "product" as const }))),
    ),
  ]);
  const clash = clashes.flat()[0];
  if (clash) return { ok: false, refusal: { reason: "sku_taken", sku: clash.sku!, by: clash.by, existingId: clash.id } };

  const now = new Date().toISOString();
  const byId = new Map(existing.map((row) => [row.id, row]));
  const statements: BatchStatement[] = [];
  const pausedOfferIds: string[] = [];

  if (options) {
    statements.push(
      db.update(products).set({ hasVariants: options.length > 0, variantOptions: options.length > 0 ? JSON.stringify(options) : null, updatedAt: now }).where(eq(products.id, productId)),
      ...(await pruneOptionTranslations(db, productId, options)),
    );
  }

  if (plan.remove.length > 0) {
    const locked = await offersLockedTo(db, plan.remove);
    pausedOfferIds.push(...locked.active);
    statements.push(...pauseOffers(db, locked.all, now));
    for (const chunk of chunkIds(plan.remove)) {
      statements.push(db.delete(productVariants).where(and(inArray(productVariants.id, chunk), eq(productVariants.productId, productId))));
    }
  }

  type Row = typeof productVariants.$inferSelect;
  const fields = (row: SyncVariantData, position: number, before?: Row) => {
    const kept = <K extends keyof Row>(key: K, given: Row[K] | undefined, fresh: Row[K]): Row[K] =>
      given !== undefined ? given : before ? before[key] : fresh;
    return {
      variations: JSON.stringify(Object.fromEntries(Object.entries(row.variations).map(([name, value]) => [name.trim(), value.trim()]))),
      price: row.price,
      compareAtPrice: kept("compareAtPrice", row.compareAtPrice, null),
      costPrice: kept("costPrice", row.costPrice, null),
      sku: row.sku.trim(),
      barcode: kept("barcode", row.barcode, null),
      inventory: kept("inventory", row.inventory, 0),
      lowStockThreshold: kept("lowStockThreshold", row.lowStockThreshold, 5),
      weightKg: kept("weightKg", row.weightKg, null),
      imageId: kept("imageId", row.imageId, null),
      active: kept("active", row.active, true),
      position,
    };
  };

  // A SKU can move between two kept variants in one save (A↔B): each changed
  // SKU is first parked on a value no other row holds, so no statement in the
  // batch ever meets the unique index halfway.
  const changed = plan.update.filter(({ id, position, row }) => {
    const before = byId.get(id)!;
    const after = fields(row, position, before);
    return (Object.keys(after) as (keyof typeof after)[]).some((key) => before[key] !== after[key]);
  });
  for (const { id, row } of changed) {
    if (byId.get(id)!.sku !== row.sku.trim()) {
      statements.push(db.update(productVariants).set({ sku: `~sync~${id}` }).where(eq(productVariants.id, id)));
    }
  }
  for (const { id, position, row } of changed) {
    const after = fields(row, position, byId.get(id)!);
    const set: Partial<typeof after> = { ...after };
    if (row.inventory === undefined) delete set.inventory;
    statements.push(db.update(productVariants).set({ ...set, updatedAt: now }).where(and(eq(productVariants.id, id), eq(productVariants.productId, productId))));
    const before = byId.get(id)!.inventory;
    if (product.trackInventory && row.inventory !== undefined && after.inventory !== before) {
      statements.push(buildInventoryMovement(db, { productId, variantId: id, delta: after.inventory - before, qtyBefore: before, qtyAfter: after.inventory, reason: "Variant inventory edited" }));
    }
  }
  for (const { position, row } of plan.create) {
    const id = crypto.randomUUID();
    const after = fields(row, position);
    statements.push(db.insert(productVariants).values({ id, productId, currency: "DZD", isDefault: false, ...after, createdAt: now, updatedAt: now }));
    if (product.trackInventory && after.inventory > 0) {
      statements.push(buildInventoryMovement(db, { productId, variantId: id, delta: after.inventory, qtyBefore: 0, qtyAfter: after.inventory, reason: "Opening stock — variant created" }));
    }
  }

  if (statements.length > 0) await db.batch(statements as [BatchStatement, ...BatchStatement[]]);
  return { ok: true, variants: await getVariantsByProduct(db, productId), removed: plan.remove, pausedOfferIds };
}
