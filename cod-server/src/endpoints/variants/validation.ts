import { z } from "zod";
import { MAX_VARIANTS_PER_PRODUCT } from "../../../../cod-shared/queries/variants";
import { variantOptionSchema } from "../products/validation";

export const createVariantSchema = z.object({
  variations: z.record(z.string(), z.string()), // {"Color": "Red", "Size": "M"}
  price: z.number().int().min(0),
  compareAtPrice: z.number().int().min(0).optional().nullable(),
  costPrice: z.number().int().min(0).optional().nullable(),
  sku: z.string().min(1),
  barcode: z.string().optional().nullable(),
  inventory: z.number().int().min(0).default(0),
  lowStockThreshold: z.number().int().min(0).default(5).optional(),
  weightKg: z.number().min(0).optional().nullable(),
  imageId: z.string().optional().nullable(),
  isDefault: z.boolean().default(false),
  active: z.boolean().default(true),
  position: z.number().int().min(1).default(1),
});

export const updateVariantSchema = z.object({
  variations: z.record(z.string(), z.string()).optional(),
  price: z.number().int().min(0).optional(),
  compareAtPrice: z.number().int().min(0).optional().nullable(),
  costPrice: z.number().int().min(0).optional().nullable(),
  sku: z.string().min(1).optional(),
  barcode: z.string().optional().nullable(),
  inventory: z.number().int().min(0).optional(),
  lowStockThreshold: z.number().int().min(0).optional(),
  weightKg: z.number().min(0).optional().nullable(),
  imageId: z.string().optional().nullable(),
  isDefault: z.boolean().optional(),
  active: z.boolean().optional(),
  position: z.number().int().min(1).optional(),
});

export type CreateVariantInput = z.infer<typeof createVariantSchema>;
export type UpdateVariantInput = z.infer<typeof updateVariantSchema>;

export const syncVariantSchema = z.object({
  id: z.string().min(1).optional().nullable(),
  variations: z.record(z.string(), z.string()),
  price: z.number().int().min(0),
  compareAtPrice: z.number().int().min(0).optional().nullable(),
  costPrice: z.number().int().min(0).optional().nullable(),
  sku: z.string().trim().min(1),
  barcode: z.string().optional().nullable(),
  inventory: z.number().int().min(0).optional(),
  lowStockThreshold: z.number().int().min(0).optional(),
  weightKg: z.number().min(0).optional().nullable(),
  imageId: z.string().optional().nullable(),
  active: z.boolean().optional(),
}).describe("One variant. A field left out keeps the listed variant's own value; a new variant takes none (stock 0, alert at 5, active).");

export const syncVariantsSchema = z.object({
  options: z
    .array(variantOptionSchema)
    .optional()
    .describe("The product's options, saved with the list. Left out, the stored options stand; empty, the product is sold by its own SKU and the list is empty."),
  variants: z.array(syncVariantSchema).max(MAX_VARIANTS_PER_PRODUCT),
});

export type SyncVariantsInput = z.infer<typeof syncVariantsSchema>;
