import { tool } from "ai";
import { z } from "zod";
import * as queries from "./queries";
import { createOfferSchema, updateOfferSchema } from "./validation";
import { getDb } from "@/db";
import { toolOutput, timestampSchema } from "@/lib/tool-output-schema";
import { offerProblemWords } from "@/lib/promotion-problems";
import type { OfferWriteProblem } from "../../../../cod-shared/queries/offers";
import { toolId } from "@/lib/tool-input";

/**
 * Layer-2 validation schemas, hoisted to module level and exported so the MCP
 * layer (src/mcp/schemas.ts) can derive tools/list inputSchema from the exact
 * same definitions — the advertised schema and the executed validation cannot
 * drift apart.
 */
export const listOffersSchema = z.object({});
export const getOfferDetailsSchema = z.object({
  offerId: toolId().describe("The ID of the offer to retrieve"),
});
export const createOfferToolSchema = createOfferSchema;
export const updateOfferToolSchema = z.object({
  offerId: toolId().describe("The ID of the offer to update"),
  updates: updateOfferSchema,
});
export const deleteOfferSchema = z.object({
  offerId: toolId().describe("The ID of the offer to delete"),
});

export const OFFER_TOOL_SCHEMAS: Record<string, z.ZodRawShape> = {
  listOffers: listOffersSchema.shape,
  getOfferDetails: getOfferDetailsSchema.shape,
  createOffer: createOfferToolSchema.shape,
  updateOffer: updateOfferToolSchema.shape,
  deleteOffer: deleteOfferSchema.shape,
};

const offerProductRefSchema = z
  .looseObject({
    id: z.string().optional(),
    name: z.string().optional(),
  })
  .nullable()
  .describe("The referenced product, or null");

const offerRowSchema = z.looseObject({
  id: z.string().describe("Offer ID"),
  name: z.string(),
  status: z.string().optional().describe("active | inactive — only active offers within schedule can qualify"),
});

export const OFFER_TOOL_OUTPUT_SCHEMAS: Record<string, z.ZodType> = {
  listOffers: toolOutput({
    count: z.number().int(),
    offers: z.array(
      z.looseObject({
        id: z.string().describe("Offer ID"),
        name: z.string(),
        status: z.string().describe("active | inactive"),
        pausedReason: z.string().nullable().optional().describe("variant_removed: switched off because a variant it was locked to was removed; null otherwise"),
        discountType: z.string().describe("free (Buy X Get Y reward) | free_shipping (delivery fee waived) | quantity_price (price tiers by quantity)"),
        triggerProduct: offerProductRefSchema,
        triggerVariant: z.looseObject({ id: z.string().optional() }).nullable().describe("The triggering variant, or null"),
        triggerQuantity: z.number().int().describe("Minimum ordered units of the trigger product"),
        rewardProduct: offerProductRefSchema,
        rewardVariant: z.looseObject({ id: z.string().optional() }).nullable().describe("The rewarded variant, or null"),
        rewardQuantity: z.number().int().describe("Free units granted on trigger"),
        startsAt: timestampSchema.nullable().describe("Null means active immediately"),
        endsAt: timestampSchema.nullable().describe("Null means it never expires"),
        createdAt: timestampSchema,
        updatedAt: timestampSchema,
      }),
    ).describe("Offers, newest first"),
  }),
  getOfferDetails: toolOutput({
    offer: offerRowSchema.describe("The offer with resolved trigger and reward references"),
  }),
  createOffer: toolOutput({
    offer: offerRowSchema.describe("The created offer"),
    message: z.string(),
  }),
  updateOffer: toolOutput({
    offer: offerRowSchema.describe("The updated offer"),
    message: z.string(),
  }),
  deleteOffer: toolOutput({
    message: z.string(),
  }),
};

/**
 * AI Tools for Offer Management
 *
 * Offers are "Buy X Get Y" promotions that are auto-applied server-side when
 * a store order meets the trigger conditions — no coupon code is needed.
 *
 * Two discount types:
 *   - "free"          → customer gets rewardQuantity units of rewardProduct at $0
 *   - "free_shipping" → delivery fee is waived; no reward product involved
 *
 * Trigger logic (applied at order time, not here):
 *   - Order contains triggerProductId (and triggerVariantId if set)
 *   - Ordered quantity >= triggerQuantity
 *   - Offer status is "active" and current time is within startsAt/endsAt window
 *   - If reward item is out of stock, offer is silently skipped (order still succeeds)
 *
 * Cross-field rule enforced in Layer 2:
 *   - discountType "free"          → rewardProductId is REQUIRED
 *   - discountType "free_shipping" → rewardProductId must be omitted / null
 *
 * Two-Layer Validation Pattern:
 * - Layer 1 (LLM-level): Permissive input schema accepts any object to prevent SDK crashes
 * - Layer 2 (App-level): Strict validation inside execute() with graceful error handling
 */
export const getOfferTools = (db: ReturnType<typeof getDb>) => ({

  listOffers: tool({
    description:
      "List all Buy X Get Y promotional offers, ordered newest first. " +
      "Each offer includes fully resolved triggerProduct, triggerVariant, rewardProduct, and rewardVariant objects. " +
      "Use this to see what promotions are currently configured and their active/inactive status.",
    inputSchema: z.object({}).passthrough(), // Layer 1: Permissive input
    execute: async (_args) => {
      // No filters on this endpoint — list always returns all offers
      try {
        const offerList = await queries.listOffers(db);
        return {
          success: true,
          count: offerList.length,
          offers: offerList.map((o) => ({
            id: o.id,
            name: o.name,
            status: o.status,
            discountType: o.discountType,
            triggerProduct: o.triggerProduct,
            triggerVariant: o.triggerVariant,
            triggerQuantity: o.triggerQuantity,
            rewardProduct: o.rewardProduct,
            rewardVariant: o.rewardVariant,
            rewardQuantity: o.rewardQuantity,
            startsAt: o.startsAt,
            endsAt: o.endsAt,
            createdAt: o.createdAt,
            updatedAt: o.updatedAt,
          })),
        };
      } catch (error: any) {
        return {
          success: false,
          error: `Database error: ${error.message}`,
        };
      }
    },
  }),

  getOfferDetails: tool({
    description:
      "Fetch full details for a specific offer by its ID. " +
      "Returns the offer with fully resolved product and variant references. " +
      "Use this before updating an offer or to confirm its current configuration.",
    inputSchema: z.object({}).passthrough(), // Layer 1: Permissive input
    execute: async (args) => {
      // Layer 2: Strict validation
      const validationSchema = getOfferDetailsSchema;

      const parsed = validationSchema.safeParse(args);

      if (!parsed.success) {
        const errorDetails = parsed.error.issues
          .map((e: any) => `${e.path.join(".")}: ${e.message}`)
          .join("; ");
        return {
          success: false,
          error: `Invalid arguments: ${errorDetails}. Expected: offerId (ID string)`,
        };
      }

      try {
        const offer = await queries.getOfferById(db, parsed.data.offerId);
        if (!offer) {
          return {
            success: false,
            error: `Offer not found with ID: ${parsed.data.offerId}`,
          };
        }
        return { success: true, offer };
      } catch (error: any) {
        return {
          success: false,
          error: `Database error: ${error.message}`,
        };
      }
    },
  }),

  createOffer: tool({
    description:
      "Creates an offer, applied automatically at checkout (one offer per product per order). " +
      "Required: name (2-200 chars), triggerProductId (ID). " +
      "discountType rules: " +
      '  "free" (default, Buy X Get Y) → triggerQuantity (int 1-1000, default 2) and rewardProductId are REQUIRED; rewardQuantity defaults to 1; the gift is given once per order. ' +
      '  "free_shipping" (Buy X, free delivery) → triggerQuantity; omit every reward field. ' +
      '  "quantity_price" (e.g. 1 for 2000, 2 for 3500, 3 for 4500) → tiers: [{ quantity, price (whole DZD for that many), freeShipping? }], 1-10 distinct quantities; the highest tier reached prices every unit at its per-unit price; omit reward fields and triggerQuantity. It cannot be live beside another offer for the same product. ' +
      "Optional: triggerVariantId (lock trigger to a specific variant), " +
      "rewardVariantId (lock reward to a specific variant), " +
      "startsAt / endsAt (ISO-8601 datetime strings for scheduling), " +
      'status ("active" | "inactive", default "active": shoppers get it at once — send "inactive", or a future startsAt, to prepare it and switch it on later with updateOffer).',
    inputSchema: z.object({}).passthrough(), // Layer 1: Permissive input
    execute: async (args) => {
      // Layer 2: Strict validation (includes cross-field rewardProductId rule)
      const parsed = createOfferToolSchema.safeParse(args);

      if (!parsed.success) {
        const errorDetails = parsed.error.issues
          .map((e: any) => `${e.path.join(".")}: ${e.message}`)
          .join("; ");
        return {
          success: false,
          error:
            `Invalid offer data: ${errorDetails}. ` +
            `Required: name (2-200 chars), triggerProductId (ID). ` +
            `discountType "free" (default): triggerQuantity and rewardProductId (ID) are required, rewardQuantity defaults to 1. ` +
            `discountType "free_shipping": triggerQuantity; no reward fields. ` +
            `discountType "quantity_price": tiers [{ quantity, price, freeShipping? }]; no reward fields. ` +
            `Optional: triggerVariantId (ID), rewardVariantId (ID), ` +
            `startsAt (ISO-8601 datetime), endsAt (ISO-8601 datetime), ` +
            `status ("active" | "inactive", default "active").`,
        };
      }

      try {
        const created = await queries.createOffer(db, parsed.data);
        if (!created.ok) return { success: false, error: `${offerProblemWords(created)} Nothing was created.` };
        const offer = await queries.getOfferById(db, created.id);
        return {
          success: true,
          offer,
          message: `Offer "${parsed.data.name}" created successfully`,
        };
      } catch (error: any) {
        return {
          success: false,
          error: `Failed to create offer: ${error.message}`,
        };
      }
    },
  }),

  updateOffer: tool({
    description:
      "Partially updates an existing offer. All fields are optional — only include what you want to change. " +
      "The whole offer must stay coherent after the update: a 'free' offer needs rewardProductId, a 'quantity_price' offer needs tiers. " +
      "Changing discountType drops the old kind's own fields (gift, tiers). " +
      "Changing triggerProductId or triggerVariantId takes effect immediately for new orders. " +
      "An offer with pausedReason \"variant_removed\" was switched off because a variant it was locked to was removed: it is switched on only together with triggerVariantId, and rewardVariantId for a 'free' offer (an id, or null for any variant).",
    inputSchema: z.object({}).passthrough(), // Layer 1: Permissive input
    execute: async (args) => {
      // Layer 2: Strict validation
      const validationSchema = updateOfferToolSchema;

      const parsed = validationSchema.safeParse(args);

      if (!parsed.success) {
        const errorDetails = parsed.error.issues
          .map((e: any) => `${e.path.join(".")}: ${e.message}`)
          .join("; ");
        return {
          success: false,
          error:
            `Invalid update arguments: ${errorDetails}. ` +
            `Expected: offerId (ID), updates object with optional fields: ` +
            `name (2-200 chars), discountType ("free" | "free_shipping" | "quantity_price"), tiers ([{ quantity, price, freeShipping? }]), ` +
            `triggerProductId (ID), triggerVariantId (ID or null), triggerQuantity (int 1-1000), ` +
            `rewardProductId (ID or null), rewardVariantId (ID or null), rewardQuantity (int 0-1000), ` +
            `startsAt (ISO-8601 or null), endsAt (ISO-8601 or null), status ("active" | "inactive").`,
        };
      }

      try {
        const updated = await queries.updateOffer(db, parsed.data.offerId, parsed.data.updates);
        if (!updated.ok && updated.reason === "not_found") {
          return {
            success: false,
            error: `Offer not found with ID: ${parsed.data.offerId}`,
          };
        }
        if (!updated.ok) return { success: false, error: `${offerProblemWords(updated as OfferWriteProblem)} Nothing was changed.` };
        const offer = await queries.getOfferById(db, parsed.data.offerId);
        return {
          success: true,
          offer,
          message: "Offer updated successfully",
        };
      } catch (error: any) {
        return {
          success: false,
          error: `Failed to update offer: ${error.message}`,
        };
      }
    },
  }),

  deleteOffer: tool({
    description:
      "Permanently deletes an offer. Already-placed orders that used this offer are NOT affected — " +
      "their reward line items remain intact. " +
      "This action is immediate and irreversible. " +
      "Consider setting status to 'inactive' instead if you may want to re-enable the offer later.",
    inputSchema: z.object({}).passthrough(), // Layer 1: Permissive input
    execute: async (args) => {
      // Layer 2: Strict validation
      const validationSchema = deleteOfferSchema;

      const parsed = validationSchema.safeParse(args);

      if (!parsed.success) {
        const errorDetails = parsed.error.issues
          .map((e: any) => `${e.path.join(".")}: ${e.message}`)
          .join("; ");
        return {
          success: false,
          error: `Invalid arguments: ${errorDetails}. Expected: offerId (ID string)`,
        };
      }

      try {
        const existing = await queries.getOfferById(db, parsed.data.offerId);
        if (!existing) {
          return {
            success: false,
            error: `Offer not found with ID: ${parsed.data.offerId}`,
          };
        }

        await queries.deleteOffer(db, parsed.data.offerId);
        return {
          success: true,
          message: `Offer "${existing.name}" (${parsed.data.offerId}) deleted successfully`,
        };
      } catch (error: any) {
        return {
          success: false,
          error: `Failed to delete offer: ${error.message}`,
        };
      }
    },
  }),
});
