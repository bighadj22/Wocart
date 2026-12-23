/**
 * Orders Validation Schemas
 * 
 * Zod schemas for request validation.
 */

import { PAYMENT_METHODS } from "../../../../cod-shared/payments/model";
import { TEAM_QUEUES } from "../../../../cod-shared/team/queue";
import { z } from "zod";
import { ORDER_CHANNELS, type OrderChannel } from "../../../../cod-shared/attribution/model";
import { editedEmailField, newEmailField } from "@/lib/email-field";
import { parseOrderCursor } from "../../../../cod-shared/queries/orders";
import { ORDER_STAGES, type OrderStage } from "../../../../cod-shared/orders/stage";
import { SHIPMENT_KINDS } from "../../../../cod-shared/shipments/model";
import { ORDER_STATUSES } from "../../../../cod-shared/orders/lifecycle";
import type { CallList } from "../../../../cod-shared/orders/calls";
import { LAST_WILAYA_ID } from "../../../../cod-shared/places";
import { MAX_LINE_UNITS, MAX_ORDER_LINES } from "../../../../cod-shared/orders/line-edit";

const newOrderFields = z.object({
  customerId: z.string().min(1),
  customerName: z.string().min(1),
  phone: z.string().regex(/^0[5-7]\d{8}$/, "Invalid Algerian phone number"),
  wilayaId: z.number().int().min(1).max(LAST_WILAYA_ID),
  communeId: z.string().min(1, "Commune is required"),
  city: z.string().nullish(),
  /**
   * Optional on this path, whatever the storefront's Checkout Form Policy says.
   *
   * That policy governs what SHOPPERS are asked for; staff taking an order over
   * the phone are a different actor with different information in front of them,
   * and requiring an address they do not have would only produce invented ones.
   * The same reasoning the address rule here already follows.
   *
   * Normalised exactly like the storefront path so one customer's email is one
   * string in the column, whichever way the order was created.
   */
  customerEmail: newEmailField(),
  address: z.string().nullish(),
  price: z.number().positive(),
  notes: z.string().nullish(),
  orderType: z.enum(["online", "offline"]).default("online"),
  deliveryType: z.enum(["home", "stop_desk"]).default("home"),
  /** Optional explicit fee — for offline/dashboard orders. Online orders ignore this and auto-resolve from shipping profile. */
  deliveryFee: z.number().min(0).optional(),
  products: z.array(
    z.object({
      productId: z.string().min(1),
      productName: z.string(),
      variantId: z.string().min(1).nullish(),
      variantLabel: z.string().nullish(),
      quantity: z.number().int().positive(),
      pricePerUnit: z.number().positive(),
      lineTotal: z.number().positive(),
    })
  ).min(1, "At least one product is required"),
});

const addressForHome = (data: { deliveryType: string; address?: string | null }, ctx: z.RefinementCtx) => {
  if (data.deliveryType === "home" && !data.address?.trim()) {
    ctx.addIssue({ code: "custom", path: ["address"], message: "Address is required for home delivery" });
  }
};

export const createOrderSchema = newOrderFields
  .extend({
    abandonedOrderId: z
      .string()
      .min(1)
      .optional()
      .describe("The abandoned checkout this order wins back: it is closed with this order, which keeps the ad or visit that brought the shopper. One checkout makes one order (409 CHECKOUT_ALREADY_ORDERED). Needs `abandoned_orders:manage`"),
  })
  .superRefine(addressForHome);

/** An order an AI tool creates: a checkout is won back by a member, never by a tool. */
export const createOrderByToolSchema = newOrderFields.superRefine(addressForHome);

export { ORDER_STATUSES, type OrderStatus } from "../../../../cod-shared/orders/lifecycle";

export const updateOrderStatusSchema = z.object({
  status: z.enum(ORDER_STATUSES),
  seen: z
    .object({
      status: z.enum(ORDER_STATUSES),
      unansweredCalls: z.number().int().min(0),
    })
    .optional()
    .describe(
      "The order as you read it, its `status` and `unansweredCalls`: the move applies only while the order still is so (409 ORDER_CHANGED otherwise, and nothing is written). One press on No answer then counts one call, and a move on an order someone else confirmed or cancelled meanwhile is refused",
    ),
});

/**
 * PATCH /orders/:id — partial edit of customer/destination fields.
 * All fields optional; omitted fields are left untouched.
 *
 * customerEmail: "" (or whitespace) clears the email, a value is trimmed and
 * lower-cased — the same canonical form the storefront and POST /orders write.
 * address: "" (or whitespace) clears the address — how a merchant records a
 * phone-collected address later, or removes a wrong one.
 */
export const updateOrderSchema = z.object({
  customerName: z.string().min(1, "Name is required").optional(),
  phone: z
    .string()
    .regex(/^0[5-7]\d{8}$/, "Invalid Algerian phone number")
    .optional(),
  customerEmail: editedEmailField(),
  wilayaId: z.number().int().min(1).max(LAST_WILAYA_ID).optional(),
  communeId: z.string().min(1, "Commune is required").optional(),
  city: z.string().nullish(),
  address: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? null : v),
    z.string().nullable().optional()
  ),
  deliveryType: z.enum(["home", "stop_desk"]).optional(),
  notes: z.string().nullish(),
});

/**
 * PATCH /orders/:id/products/:productLineId/return
 * Records how many units on a single order line the customer refused at the door.
 * Server computes status ("fulfilled" | "partially_returned" | "returned") from
 * the ratio of returnedQuantity to the line's original quantity.
 */
export const returnOrderProductSchema = z.object({
  returnedQuantity: z.number().int().min(0),
});

/** POST /orders/:id/payments/:paymentId/refunds — money given back, in whole dinars. */
export const recordRefundSchema = z.object({
  amount: z.number().int().min(1).describe("What was given back now (DZD)"),
  refunded: z.number().int().min(0).describe("What the payment showed as given back before: another refund recorded meanwhile is refused, so one press counts once"),
});

const lineQuantity = z.number().int().min(1).max(MAX_LINE_UNITS);

/**
 * PUT /orders/:id/lines — every line the order is to have: one of its lines
 * by `id` (with its variant, left out to keep it, and quantity), or a
 * product to add. A line of the order left out is removed.
 */
export const orderLinesSchema = z.object({
  lines: z
    .array(
      z.union([
        z.object({
          id: z.string().min(1).describe("One of the order's lines"),
          variantId: z.string().min(1).nullable().optional().describe("Another variant of the same product; left out, the line keeps its own"),
          quantity: lineQuantity,
        }).strict(),
        z.object({
          productId: z.string().min(1).describe("A product to add"),
          variantId: z.string().min(1).nullable().optional().describe("Its variant: required for a product sold by variant"),
          quantity: lineQuantity,
        }).strict(),
      ]),
    )
    .min(1)
    .max(MAX_ORDER_LINES),
  deliveryFee: z.number().int().min(0).optional().describe("What delivery will cost the customer, in whole dinars; left out, it stays what the order charges"),
});

export const editOrderLinesSchema = orderLinesSchema.extend({
  seen: z
    .object({
      updatedAt: z.string().min(1),
      total: z.number().min(0).optional(),
    })
    .optional()
    .describe(
      "The order as you read it, its `updatedAt`, and the total the quote showed: the edit applies only while the order is still so and still costs that (409 ORDER_CHANGED otherwise, and nothing is written)",
    ),
});

export type OrderLinesInput = z.infer<typeof orderLinesSchema>;
export type EditOrderLinesInput = z.infer<typeof editOrderLinesSchema>;

export const orderFiltersSchema = z.object({
  status: z.enum(ORDER_STATUSES).optional(),
  stage: z
    .string()
    .optional()
    .transform((value, ctx) => {
      if (!value) return undefined;
      const stages = value.split(",").map((stage) => stage.trim());
      const unknown = stages.filter((stage) => !(ORDER_STAGES as readonly string[]).includes(stage));
      if (unknown.length) ctx.addIssue({ code: "custom", message: `Unknown stage: ${unknown.join(", ")}. Expected: ${ORDER_STAGES.join(", ")}` });
      return stages as OrderStage[];
    })
    .describe("Where the order stands overall — its processing, then its shipment's delivery: one stage, or several separated by commas (new,unreachable)"),
  attention: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .optional()
    .describe("true: only orders whose delivery needs the merchant (an unknown handoff, a parcel the carrier cancelled or flagged); false: only the others"),
  kind: z.enum(SHIPMENT_KINDS).optional().describe("Only orders handed to a carrier, or to the store's driver"),
  archived: z
    .enum(["exclude", "only", "include"])
    .default("exclude")
    .describe("Archived orders: left out (default), the only ones listed, or listed with the rest"),
  flagged: z
    .enum(["true"])
    .transform(() => true)
    .optional()
    .describe("true: only orders Order Protection flagged"),
  samePhone: z
    .enum(["true"])
    .transform(() => true)
    .optional()
    .describe("true: only open orders whose customer (same phone) placed another open order within 24 hours: a duplicate, or a second real order"),
  metaHeldBack: z
    .enum(["true"])
    .transform(() => true)
    .optional()
    .describe("true: only repeat orders Meta was never sent a Purchase for (held back so Meta is not trained on duplicates)"),
  channel: z
    .string()
    .optional()
    .transform((value, ctx) => {
      if (!value) return undefined;
      const channels = value.split(",").map((channel) => channel.trim());
      const allowed: readonly string[] = [...ORDER_CHANNELS, "unknown"];
      const unknown = channels.filter((channel) => !allowed.includes(channel));
      if (unknown.length) ctx.addIssue({ code: "custom", message: `Unknown channel: ${unknown.join(", ")}. Expected: ${allowed.join(", ")}` });
      return channels as (OrderChannel | "unknown")[];
    })
    .describe("Where the order came from: one channel, or several separated by commas (paid_social,paid_search). `unknown`: orders whose source is not known"),
  orderType: z.enum(["online", "offline"]).optional(),
  paymentMethod: z.enum(PAYMENT_METHODS).optional().describe("`cod`: cash on delivery; else the provider the order was paid with online"),
  assignee: z
    .string()
    .min(1)
    .optional()
    .describe("Only orders with this confirmation team member (their user id), or `none`: only orders with nobody. A member who sees only their own orders always gets only theirs"),
  callback: z
    .enum(["set"])
    .optional()
    .describe("`set`: only orders whose customer asked to be called back, still waiting (new or unreachable), the soonest callback first"),
  calls: z
    .enum(["1", "2", "3"])
    .transform((value) => Number(value) as CallList)
    .optional()
    .describe("Only orders on no answer (unreachable) after this many calls without an answer: `1`, `2`, or `3` for three and more"),
  team: z
    .enum(TEAM_QUEUES)
    .optional()
    .describe("One of the confirmation team's queues, among orders still waiting: `unassigned` (new, with nobody), `needs_manager` (moved on as often as the store allows), `former` (with someone who left the team or whose account is inactive)"),
  wilayaId: z.coerce.number().int().optional(),
  search: z.string().optional().describe("Order number, customer name, phone, or the parcel's tracking number"),
  limit: z.coerce.number().int().positive().max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
  cursor: z
    .string()
    .min(1)
    .max(300)
    .refine((v) => parseOrderCursor(v) !== null, "Invalid cursor")
    .optional()
    .describe(
      "Keyset pagination cursor (takes precedence over offset). " +
        "Pass the (createdAt, id) cursor of the last row of the current page " +
        "to fetch the next page; deep pages stay index-served unlike offset."
    ),
});

/** The orders of an export: what the list is filtered by, one page after the other. */
export const orderExportSchema = orderFiltersSchema.omit({ limit: true, offset: true });

export type CreateOrderInput = z.infer<typeof createOrderSchema>;
export type UpdateOrderInput = z.infer<typeof updateOrderSchema>;
export type UpdateOrderStatusInput = z.infer<typeof updateOrderStatusSchema>;
export type OrderExportInput = z.infer<typeof orderExportSchema>;
export type OrderFiltersInput = z.infer<typeof orderFiltersSchema>;
export type ReturnOrderProductInput = z.infer<typeof returnOrderProductSchema>;

/** What delivery would cost on an order being entered: its lines, subtotal and destination. */
export const deliveryQuoteSchema = z.object({
  lines: z
    .array(
      z.object({
        productId: z.string().min(1),
        variantId: z.string().min(1).nullish(),
        quantity: z.number().int().positive(),
      }),
    )
    .min(1)
    .max(100),
  subtotal: z.number().min(0),
  wilayaId: z.number().int().min(1).max(LAST_WILAYA_ID),
  communeId: z.string().min(1).nullish(),
  deliveryType: z.enum(["home", "stop_desk"]),
});

export type DeliveryQuoteInput = z.infer<typeof deliveryQuoteSchema>;
