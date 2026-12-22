import { z } from "zod";
import { STOCK_MOVEMENT_TYPES } from "../../../../cod-shared/queries/stock";
import { COUNTED_AT_ONCE, HIGHEST_COUNT, STOCK_LEVELS, STOCK_SORTS } from "../../../../cod-shared/inventory/list-view";

// ─── Movement Type ────────────────────────────────────────────────────────────

/** Re-exported so downstream consumers (ai-tools, MCP server) keep their import path. */
export const MOVEMENT_TYPES = STOCK_MOVEMENT_TYPES;

export type StockMovementType = (typeof STOCK_MOVEMENT_TYPES)[number];

/** Types that require a reason note from the user. */
const REASON_REQUIRED_TYPES: StockMovementType[] = [
  "ADJUSTMENT_ADD",
  "ADJUSTMENT_REMOVE",
  "OFFLINE_SALE",
];

// ─── Adjust Stock ─────────────────────────────────────────────────────────────

export const adjustStockSchema = z
  .object({
    type: z.enum(MOVEMENT_TYPES),
    delta: z
      .number()
      .int("يجب أن تكون الكمية عدداً صحيحاً")
      .refine((v) => v !== 0, "يجب ألا تكون الكمية صفراً"),
    reason: z.string().min(1).max(500).optional(),
  })
  .superRefine((data, ctx) => {
    if (REASON_REQUIRED_TYPES.includes(data.type) && !data.reason) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "السبب مطلوب لهذا النوع من التعديل",
        path: ["reason"],
      });
    }
  });

export type AdjustStockInput = z.infer<typeof adjustStockSchema>;

// ─── Update Threshold ─────────────────────────────────────────────────────────

export const updateThresholdSchema = z.object({
  lowStockThreshold: z
    .number()
    .int("يجب أن يكون الحد عدداً صحيحاً")
    .min(0, "يجب أن يكون الحد 0 أو أكثر")
    .max(9999),
});

export type UpdateThresholdInput = z.infer<typeof updateThresholdSchema>;

// ─── List Filters ─────────────────────────────────────────────────────────────

export const stockHistoryFiltersSchema = z.object({
  variantId: z.string().optional(),
  limit: z.coerce.number().int().positive().max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});

export type StockHistoryFilters = z.infer<typeof stockHistoryFiltersSchema>;

export const stockAlertsFiltersSchema = z.object({
  limit: z.coerce.number().int().positive().max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export type StockAlertsFilters = z.infer<typeof stockAlertsFiltersSchema>;

/** What narrows and orders the stock: the list's, and its file's. */
export const stockExportSchema = z.object({
  search: z.string().trim().max(200).optional().describe("Words of the product's name, the variant's options or the SKU"),
  level: z.enum(STOCK_LEVELS).optional().describe("`low`: at or under its alert threshold, and not out; `out`: nothing left"),
  sort: z.enum(STOCK_SORTS).default("inventory").describe("What to order by: how many are left (inventory), the product's name, or when it last changed (updated)"),
  direction: z.enum(["asc", "desc"]).default("asc"),
});

export type StockExportInput = z.infer<typeof stockExportSchema>;

export const stockListSchema = stockExportSchema.extend({
  limit: z.coerce.number().int().positive().max(100).default(25).describe("Maximum number of results to return (max 100)"),
  offset: z.coerce.number().int().min(0).default(0).describe("Number of results to skip for pagination"),
});

export type StockListInput = z.infer<typeof stockListSchema>;

// ─── Counts ───────────────────────────────────────────────────────────────────

const countSchema = z.object({
  productId: z.string().min(1).max(100),
  variantId: z.string().min(1).max(100).nullable().describe("Null for a product without variants"),
  seen: z.number().int().describe("The stock you were looking at when you counted; when it is no longer the one stored, nothing is written for this row"),
  inventory: z.number().int().min(0).max(HIGHEST_COUNT).describe("How many there are"),
});

export const stockCountsSchema = z.object({
  counts: z
    .array(countSchema)
    .min(1)
    .max(COUNTED_AT_ONCE)
    .refine((counts) => new Set(counts.map(({ productId, variantId }) => JSON.stringify([productId, variantId]))).size === counts.length, "Each product or variant is counted once"),
});

export type StockCountsInput = z.infer<typeof stockCountsSchema>;
