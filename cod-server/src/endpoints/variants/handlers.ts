import { Context } from "hono";
import type { AppContext } from "@/types";
import { getDb } from "@/db";
import { ACTIONS, logActivity } from "@/lib/activity";
import * as q from "./queries";
import * as v from "./validation";
import { NotFoundError, BusinessLogicError, SystemError, ValidationError, ConflictError } from "@/lib/errors/classes";
import { syncProductVariants, type SyncVariantsOutcome } from "../../../../cod-shared/queries/variants";
import { ERROR_CODES } from "../../../../cod-shared/errors/codes";

const logVariants = (c: Context<AppContext>, productId: string) => logActivity(getDb(c.env.DB), c.get("user"), ACTIONS.PRODUCT_VARIANTS_SAVED, { type: "product", id: productId });

export async function listVariants(c: Context<AppContext>) {
  const db = getDb(c.env.DB);
  const data = await q.getVariantsByProduct(db, c.req.param("productId")!);
  return c.json({ success: true, data, count: data.length }, 200);
}

export async function getVariant(c: Context<AppContext>) {
  const db = getDb(c.env.DB);
  const variantId = c.req.param("variantId")!;
  const variant = await q.getVariantById(db, variantId);
  if (!variant || variant.productId !== c.req.param("productId")) {
    throw new NotFoundError("Variant", variantId);
  }
  return c.json({ success: true, data: variant }, 200);
}

export async function createVariant(c: Context<AppContext>) {
  const db = getDb(c.env.DB);
  const productId = c.req.param("productId")!;
  const jsonData: any = (c.req as any).valid?.("json");
  const body = jsonData ?? v.createVariantSchema.parse(await c.req.json());
  const variant = await q.createVariant(db, productId, body);
  if (!variant) {
    throw new SystemError("Failed to create variant");
  }
  await logVariants(c, productId);
  return c.json({ success: true, data: variant }, 201);
}

export async function updateVariant(c: Context<AppContext>) {
  const db = getDb(c.env.DB);
  const variantId = c.req.param("variantId")!;
  const jsonData: any = (c.req as any).valid?.("json");
  const body = jsonData ?? v.updateVariantSchema.parse(await c.req.json());
  const current = await q.getVariantById(db, variantId);
  if (!current || current.productId !== c.req.param("productId")) {
    throw new NotFoundError("Variant", variantId);
  }
  const variant = await q.updateVariant(db, variantId, body);
  if (!variant) {
    throw new NotFoundError("Variant", variantId);
  }
  await logVariants(c, current.productId);
  return c.json({ success: true, data: variant }, 200);
}

export async function deleteVariant(c: Context<AppContext>) {
  const db = getDb(c.env.DB);
  const variantId = c.req.param("variantId")!;
  const productId = c.req.param("productId")!;

  const existing = await q.getVariantById(db, variantId);
  if (!existing || existing.productId !== productId) {
    throw new NotFoundError("Variant", variantId);
  }

  try {
    await q.deleteVariant(db, variantId);
  } catch (err) {
    if (err instanceof Error && err.message.startsWith("Cannot delete")) {
      throw new BusinessLogicError(
        err.message,
        ERROR_CODES.VARIANT_HAS_ORDERS,
        { variantId, productId }
      );
    }
    throw err;
  }
  await logVariants(c, productId);
  return c.json({ success: true }, 200);
}

type SyncRefusal = Extract<SyncVariantsOutcome, { ok: false }>["refusal"];

function syncRefused(productId: string, refusal: SyncRefusal) {
  const context = { productId, ...refusal };
  switch (refusal.reason) {
    case "product_not_found":
      return new NotFoundError("Product", productId);
    case "sku_required":
      return new ValidationError("A product without options needs a SKU", ERROR_CODES.VALIDATION_FAILED, {
        productId,
        fields: [{ path: "sku", message: "A product without options needs a SKU", code: "custom" }],
      });
    case "no_options":
      return new ValidationError("This product has no options: give it variantOptions (hasVariants: true) before its variants", ERROR_CODES.VALIDATION_FAILED, context);
    case "not_a_variant_of_product":
      return new NotFoundError("Variant", refusal.variantId);
    case "listed_twice":
      return new ValidationError(`Variant ${refusal.variantId} is listed twice`, ERROR_CODES.DUPLICATE_ENTITY, context);
    case "does_not_fit":
      return new ValidationError(`Variant ${refusal.index + 1} does not name each of the product's options once, with one of its values`, ERROR_CODES.VALIDATION_FAILED, context);
    case "duplicate_combination":
      return new ValidationError(`Variant ${refusal.index + 1} repeats a combination already in the list`, ERROR_CODES.DUPLICATE_ENTITY, context);
    case "duplicate_sku":
      return new ConflictError(`SKU "${refusal.sku}" is given to two variants`, ERROR_CODES.DUPLICATE_SKU, context);
    case "sku_taken":
      return new ConflictError(
        refusal.by === "product" ? `SKU "${refusal.sku}" is already the SKU of another product` : `SKU "${refusal.sku}" is already used by another variant`,
        ERROR_CODES.DUPLICATE_SKU,
        refusal.by === "product" ? { sku: refusal.sku, existingProductId: refusal.existingId } : { sku: refusal.sku },
      );
  }
}

/** PUT /products/:productId/variants — the product's whole list of variants, saved at once. */
export async function syncVariants(c: Context<AppContext>) {
  const db = getDb(c.env.DB);
  const productId = c.req.param("productId")!;
  const jsonData: any = (c.req as any).valid?.("json");
  const body: v.SyncVariantsInput = jsonData ?? v.syncVariantsSchema.parse(await c.req.json());
  let outcome: SyncVariantsOutcome;
  try {
    outcome = await syncProductVariants(db, productId, body.variants, body.options);
  } catch (err) {
    // Race: another writer took a SKU between the check and the batch.
    if (err instanceof Error && /UNIQUE constraint failed: product_variants\.sku/i.test(err.message)) {
      throw new ConflictError("A SKU in the list was just taken by another variant", ERROR_CODES.DUPLICATE_SKU, { productId });
    }
    throw err;
  }
  if (!outcome.ok) throw syncRefused(productId, outcome.refusal);
  await logVariants(c, productId);
  return c.json({ success: true, data: outcome.variants, removed: outcome.removed, pausedOfferIds: outcome.pausedOfferIds }, 200);
}
