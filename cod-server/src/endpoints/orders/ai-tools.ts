import type { Env } from "@/types/env";
import { mediaDeliveryOf } from "@/lib/media";
import { drawOrderNumber } from "../../../../cod-shared/lib/order-number";
import { tool } from "ai";
import { z } from "zod";
import * as queries from "./queries";
import { lineReturnRefusal, orderHasShipment, refusalFor } from "./refusals";
import { transitionVerdict } from "./transitions";
import { getOrderShipment } from "../../../../cod-shared/shipments/queries";
import { loadOrderDetail } from "./detail";
import { ERROR_CODES } from "../../../../cod-shared/errors/codes";
import {
  createOrderByToolSchema,
  updateOrderStatusSchema,
  returnOrderProductSchema,
  orderFiltersSchema,
  ORDER_STATUSES,
} from "./validation";
import type { AppDb } from "@/db";
import { actorOf, agentAuthorOf, type McpProps } from "@/mcp/props";
import { ownOrdersOnly } from "@/lib/order-visibility";
import { SCOPES } from "../../../../cod-shared/rbac/scopes";
import { hasPermission } from "../../../../cod-shared/rbac/utils";
import { orderVisibility } from "../../../../cod-shared/team/visibility";
import { toolOutput, timestampSchema } from "@/lib/tool-output-schema";
import { toolId } from "@/lib/tool-input";
import { LAST_WILAYA_ID } from "../../../../cod-shared/places";

/**
 * Layer-2 validation schemas, hoisted to module level and exported so the MCP
 * layer (src/mcp/schemas.ts) can derive tools/list inputSchema from the exact
 * same definitions — the advertised schema and the executed validation cannot
 * drift apart.
 */
export const listOrdersSchema = orderFiltersSchema;
export const getOrderDetailsSchema = z.object({
  orderId: toolId().describe("ID of the order"),
});
export const createOrderToolSchema = createOrderByToolSchema;
export const updateOrderStatusToolSchema = z.object({
  orderId: toolId().describe("ID of the order"),
  status: updateOrderStatusSchema.shape.status,
});
export const recordOrderProductReturnToolSchema = z.object({
  orderId: toolId().describe("ID of the order"),
  productLineId: toolId().describe("ID of the order product line (the id field in order.products array)"),
  returnedQuantity: returnOrderProductSchema.shape.returnedQuantity,
});
export const deleteOrderSchema = z.object({
  orderId: toolId().describe("ID of the order to delete"),
});
export const archiveOrderSchema = z.object({
  orderId: toolId().describe("ID of the finished order (cancelled, or its shipment delivered, returned or cancelled)"),
});
export const unarchiveOrderSchema = z.object({
  orderId: toolId().describe("ID of the archived order"),
});

export const ORDER_TOOL_SCHEMAS: Record<string, z.ZodRawShape> = {
  listOrders: listOrdersSchema.shape,
  getOrderDetails: getOrderDetailsSchema.shape,
  createOrder: createOrderToolSchema.shape,
  updateOrderStatus: updateOrderStatusToolSchema.shape,
  recordOrderProductReturn: recordOrderProductReturnToolSchema.shape,
  deleteOrder: deleteOrderSchema.shape,
  archiveOrder: archiveOrderSchema.shape,
  unarchiveOrder: unarchiveOrderSchema.shape,
};

const orderRowSchema = z.looseObject({
  id: z.string().describe("Order ID"),
  orderNumber: z.string().describe("Human-readable number (ORD-YYYYMMDD-NNNN) — what the customer sees"),
  status: z.string().optional().describe("Processing status; cancelled is terminal"),
  customerName: z.string().optional(),
  phone: z.string().optional(),
  price: z.number().optional().describe("Product subtotal excluding delivery fee (DZD)"),
  deliveryFee: z.number().optional().describe("Delivery charge to the customer (DZD)"),
  codAmount: z.number().optional().describe("Cash the courier collects = price + deliveryFee, less what was paid online (DZD)"),
  deliveryType: z.string().optional().describe("home | stop_desk"),
  stage: z.string().nullable().optional().describe("Where the order stands overall, its delivery included"),
  shipment: z.looseObject({}).nullable().optional().describe("The order's delivery (carrier or driver), with its history; null before handoff"),
});

export const ORDER_TOOL_OUTPUT_SCHEMAS: Record<string, z.ZodType> = {
  listOrders: toolOutput({
    count: z.number().int(),
    orders: z.array(
      z.looseObject({
        id: z.string().describe("Order ID"),
        orderNumber: z.string(),
        status: z.string().describe("Processing status"),
        customerName: z.string(),
        phone: z.string(),
        wilaya: z.string(),
        commune: z.string(),
        price: z.number().describe("Product subtotal excluding delivery fee (DZD)"),
        deliveryFee: z.number().describe("Delivery charge (DZD)"),
        codAmount: z.number().describe("Cash the courier collects at the door (DZD)"),
        deliveryType: z.string().describe("home | stop_desk"),
        orderType: z.string().describe("online | offline"),
        driverName: z.string().nullable().describe("The store's driver delivering it, or null"),
        shipmentKind: z.enum(["carrier", "driver"]).nullable().describe("Handed to a carrier or to the store's driver; null before handoff"),
        carrierName: z.string().nullable().describe("The delivery company carrying it, or null"),
        trackingNumber: z.string().nullable().describe("The parcel's tracking number at the carrier, or null"),
        stage: z.string().nullable().describe("Where the order stands overall: processing, then delivery (in_transit, delivered, returned…)"),
        needsAttention: z.boolean().describe("Whether the order's delivery needs the merchant"),
        shipmentId: z.string().nullable().describe("The order's shipment, or null before handoff"),
        hasReview: z.boolean().describe("Whether the anchor review exists"),
        createdAt: timestampSchema,
        updatedAt: timestampSchema,
      }),
    ).describe("Orders, newest first"),
  }),
  getOrderDetails: toolOutput({
    order: orderRowSchema.describe("Full order: product lines, status history, place names, and delivery references"),
  }),
  createOrder: toolOutput({
    order: z.looseObject({
      id: z.string().describe("Order ID"),
      orderNumber: z.string(),
      status: z.literal("new").describe("Newly created — not yet confirmed"),
      deliveryFee: z.number().describe("Delivery charge (DZD)"),
      price: z.number().describe("Product subtotal (DZD)"),
      codAmount: z.number().describe("Cash the courier collects = price + deliveryFee, less what was paid online (DZD)"),
      customerId: z.string(),
      customerName: z.string(),
      phone: z.string(),
      wilayaId: z.number().int().describe(`Wilaya number 1–${LAST_WILAYA_ID}`),
      communeId: z.string().nullable().describe("Commune ID (c-XX-YYY), or null"),
      deliveryType: z.enum(["home", "stop_desk"]),
      orderType: z.enum(["online", "offline"]),
    }).describe("The created order — inventory was deducted"),
    message: z.string(),
  }),
  updateOrderStatus: toolOutput({
    message: z.string(),
    previousStatus: z.string(),
    newStatus: z.string().describe("cancelled restores inventory and is terminal"),
  }),
  recordOrderProductReturn: toolOutput({
    result: z.looseObject({
      status: z.enum(["fulfilled", "partially_returned", "returned"]).optional().describe("The order's return state after this line return"),
    }).describe("Return outcome"),
    message: z.string(),
  }),
  deleteOrder: toolOutput({
    message: z.string().describe("Deletion restores all remaining inventory"),
  }),
  archiveOrder: toolOutput({
    archivedAt: z.string().nullable().describe("When the order was archived"),
    message: z.string(),
  }),
  unarchiveOrder: toolOutput({
    message: z.string(),
  }),
};

/**
 * AI Tools for Order Management
 *
 * Orders are the core entity of the CRM. Each order tracks a COD (cash-on-delivery)
 * sale from creation through delivery or return.
 *
 * ─── Status lifecycle (cod-shared/orders/lifecycle.ts) ──────────────────────
 *   new → confirmed | unreachable | cancelled
 *   confirmed → preparing | ready | unreachable | cancelled
 *   unreachable → confirmed | unreachable | cancelled (each call without an answer is one more)
 *   preparing → ready | cancelled
 *   ready → cancelled
 *   cancelled: terminal
 * An order with a shipment has no status change: its delivery is the
 * shipment's (in transit, delivered, returned…), and it stays "ready".
 *
 * ─── Delivery ────────────────────────────────────────────────────────────────
 *   A ready order is handed to a carrier or to the store's driver (the
 *   shipment tools); once it has a shipment, its delivery changes only
 *   through that shipment, and a returned shipment restocks the order.
 *
 * ─── Stock impact ────────────────────────────────────────────────────────────
 *   createOrder       → deducts inventory (ORDER_DEDUCTED)
 *   updateOrderStatus → restores inventory on cancelled (ORDER_CANCELLED)
 *   recordOrderProductReturn → restores per-line returned units (ORDER_RETURNED)
 *   deleteOrder       → restores all remaining inventory (ORDER_CANCELLED); only before handoff
 *
 * ─── Clearing orders away ────────────────────────────────────────────────────
 *   An order never handed to delivery can be deleted. Once it has a shipment
 *   it is kept: a finished one (cancelled, or its shipment ended) is archived,
 *   leaving the working lists and still counting in sales.
 *
 * ─── COD amount ──────────────────────────────────────────────────────────────
 *   codAmount = price + deliveryFee, less what was paid online  (what the driver collects at the door)
 *
 * Two-Layer Validation Pattern:
 * - Layer 1 (LLM-level): Permissive input schema accepts any object to prevent SDK crashes
 * - Layer 2 (App-level): Strict validation inside execute() with graceful error handling
 */
export const getOrderTools = (db: AppDb, env: Env, props: McpProps) => ownOrdersOnly(orderTools(db, env, props), db, orderVisibility(actorOf(props)));

const orderTools = (db: AppDb, env: Env, props: McpProps) => ({

  listOrders: tool({
    description:
      "Search and filter orders. Returns orders ordered newest-first. " +
      "Each order includes status, stage, needsAttention, its shipment (shipmentId, shipmentKind, carrierName or driverName, trackingNumber), " +
      "customerName, phone, wilaya, price, deliveryFee, codAmount, orderNumber, and hasReview flag. " +
      "Optional filters: status (new|confirmed|unreachable|preparing|ready|cancelled), " +
      "stage — one or several comma-separated (new|confirmed|unreachable|preparing|ready_to_ship|handoff_pending|in_transit|out_for_delivery|delivered|returning|returned|delivery_cancelled|cancelled), " +
      "attention ('true'|'false'), kind (carrier|driver), orderType (online|offline), " +
      `wilayaId (integer 1–${LAST_WILAYA_ID}), search (matches orderNumber, customerName, phone, or the tracking number), ` +
      "archived (exclude — the default, only, include), limit (1-100, default 50), offset (default 0).",
    inputSchema: z.object({}).passthrough(), // Layer 1: Permissive input
    execute: async (args) => {
      // Layer 2: Strict validation
      const parsed = listOrdersSchema.safeParse(args);
      if (!parsed.success) {
        const errorDetails = parsed.error.issues
          .map((e: any) => `${e.path.join(".")}: ${e.message}`)
          .join("; ");
        return {
          success: false,
          error: `Invalid filter arguments: ${errorDetails}. Expected (all optional): status (${ORDER_STATUSES.join("|")}), stage (one or several comma-separated), attention (true|false), kind (carrier|driver), orderType (online|offline), wilayaId (int 1–${LAST_WILAYA_ID}), search (string), limit (1-100, default 50), offset (int >= 0, default 0)`,
        };
      }
      try {
        const own = orderVisibility(actorOf(props));
        const orders = await queries.getAllOrders(db, own.kind === "assigned" ? { ...parsed.data, assigneeId: own.userId } : parsed.data);
        return {
          success: true,
          count: orders.length,
          orders: orders.map((o) => ({
            id: o.id,
            orderNumber: o.orderNumber,
            status: o.status,
            customerName: o.customerName,
            phone: o.phone,
            wilaya: o.wilaya,
            commune: o.commune,
            price: o.price,
            deliveryFee: o.deliveryFee,
            codAmount: o.codAmount,
            deliveryType: o.deliveryType,
            orderType: o.orderType,
            driverName: o.driverName,
            shipmentKind: o.shipmentKind,
            carrierName: o.carrierName,
            trackingNumber: o.trackingNumber,
            stage: o.stage,
            needsAttention: o.needsAttention,
            shipmentId: o.shipmentId,
            hasReview: o.hasReview,
            createdAt: o.createdAt,
            updatedAt: o.updatedAt,
          })),
        };
      } catch (error: any) {
        return { success: false, error: `Database error: ${error.message}` };
      }
    },
  }),

  getOrderDetails: tool({
    description:
      "Fetch full details for a specific order by ID. " +
      "Returns the complete order including products array (with quantities, prices, returnedQuantity, status), " +
      "statusHistory (chronological list of status changes with timestamps and actor names), " +
      "wilaya/commune Arabic names, stage, needsAttention, and shipment: the order's delivery (carrier or driver, " +
      "its tracking, its history and the actions open now), or null before handoff. " +
      "Use this before updating status, handing the order off, reporting on its delivery, or recording a return.",
    inputSchema: z.object({}).passthrough(), // Layer 1: Permissive input
    execute: async (args) => {
      const validationSchema = getOrderDetailsSchema;
      const parsed = validationSchema.safeParse(args);
      if (!parsed.success) {
        const errorDetails = parsed.error.issues
          .map((e: any) => `${e.path.join(".")}: ${e.message}`)
          .join("; ");
        return {
          success: false,
          error: `Invalid arguments: ${errorDetails}. Expected: orderId (ID string)`,
        };
      }
      try {
        const order = await loadOrderDetail(db, parsed.data.orderId, { withCosts: hasPermission(actorOf(props).scopes, SCOPES.FINANCE_READ), delivery: mediaDeliveryOf(env) });
        if (!order) {
          return { success: false, error: `Order not found with ID: ${parsed.data.orderId}` };
        }
        return { success: true, order };
      } catch (error: any) {
        return { success: false, error: `Database error: ${error.message}` };
      }
    },
  }),

  createOrder: tool({
    description:
      "Creates a new COD order. " +
      "Required: customerId (ID), customerName (string), phone (Algerian 0[5-7]XXXXXXXX), " +
      `wilayaId (int 1–${LAST_WILAYA_ID}), communeId (c-XX-YYY, from listWilayaCommunes), price (positive number, product total in DZD), ` +
      "products (array, min 1 item — each needs productId, productName, quantity, pricePerUnit, lineTotal), " +
      "and address for a home delivery. " +
      "Optional: city, notes, " +
      "orderType ('online'|'offline', default 'online'), " +
      "deliveryType ('home'|'stop_desk', default 'home'), " +
      "deliveryFee (number >= 0 — kept as given on an offline order; otherwise the store decides it as its checkout does: shipping profiles, free above the store's free-delivery amount, free by an offer for a basket of its product alone). " +
      "variantId and variantLabel are optional per product line. " +
      "codAmount = price + deliveryFee (auto-computed). " +
      "Stock is deducted automatically on creation for tracked products.",
    inputSchema: z.object({}).passthrough(), // Layer 1: Permissive input
    execute: async (args) => {
      const parsed = createOrderToolSchema.safeParse(args);
      if (!parsed.success) {
        const errorDetails = parsed.error.issues
          .map((e: any) => `${e.path.join(".")}: ${e.message}`)
          .join("; ");
        return {
          success: false,
          error:
            `Invalid order data: ${errorDetails}. ` +
            `Required: customerId (ID), customerName (string), phone (0[5-7]XXXXXXXX), ` +
            `wilayaId (int 1–${LAST_WILAYA_ID}), communeId (c-XX-YYY), price (positive number DZD), ` +
            `products (array min 1: [{productId, productName, quantity (int > 0), pricePerUnit (positive), lineTotal (positive), variantId?, variantLabel?}]), ` +
            `address (home delivery). Optional: city, notes, ` +
            `orderType (online|offline, default online), deliveryType (home|stop_desk, default home), ` +
            `deliveryFee (number >= 0, offline only).`,
        };
      }

      try {
        // ORD-YYYYMMDD-NNNN; createOrder draws again if this one is taken.
        const date = new Date();
        const drawnNumber = drawOrderNumber(date);
        const now = date.toISOString();
        const orderId = crypto.randomUUID();

        // Delivery as the storefront decides it; a fee typed for an offline order is kept.
        const { orderDelivery } = await import("./delivery");
        const delivery = await orderDelivery(db, parsed.data);
        const deliveryFee = delivery.deliveryFee;

        const { assertStockCovers } = await import("../../../../cod-shared/queries/order-stock");
        await assertStockCovers(db, parsed.data.products);

        const { orderCustomerId } = await import("../../../../cod-shared/queries/customers");
        const customerId = await orderCustomerId(db, {
          customerId: parsed.data.customerId,
          name: parsed.data.customerName,
          phone: parsed.data.phone,
          email: parsed.data.customerEmail,
          wilayaId: parsed.data.wilayaId,
          communeId: parsed.data.communeId,
          address: parsed.data.address,
          now,
        });

        const orderData = {
          id: orderId,
          orderNumber: drawnNumber,
          customerId,
          customerName: parsed.data.customerName,
          phone: parsed.data.phone,
          wilayaId: parsed.data.wilayaId,
          communeId: parsed.data.communeId ?? null,
          city: parsed.data.city || null,
          address: parsed.data.address || null,
          customerEmail: parsed.data.customerEmail ?? null,
          price: parsed.data.price,
          notes: parsed.data.notes || null,
          orderType: parsed.data.orderType,
          deliveryType: parsed.data.deliveryType,
          deliveryFee,
          deliveryOfferId: delivery.deliveryOfferId,
          deliveryOfferName: delivery.deliveryOfferName,
          codAmount: parsed.data.price + deliveryFee,
          createdAt: now,
          updatedAt: now,
        };

        const productsData = parsed.data.products.map((p) => ({
          id: crypto.randomUUID(),
          orderId,
          productId: p.productId,
          productName: p.productName,
          variantId: p.variantId || null,
          variantLabel: p.variantLabel || null,
          quantity: p.quantity,
          pricePerUnit: p.pricePerUnit,
          lineTotal: p.lineTotal,
          createdAt: now,
        }));

        const { orderNumber } = await queries.createOrder(db, orderData, productsData, agentAuthorOf(props));

        return {
          success: true,
          order: {
            id: orderId,
            orderNumber,
            status: "new",
            deliveryFee,
            price: parsed.data.price,
            codAmount: parsed.data.price + deliveryFee,
            customerId,
            customerName: parsed.data.customerName,
            phone: parsed.data.phone,
            wilayaId: parsed.data.wilayaId,
            communeId: parsed.data.communeId ?? null,
            deliveryType: parsed.data.deliveryType,
            orderType: parsed.data.orderType,
          },
          message: `Order ${orderNumber} created successfully`,
        };
      } catch (error: any) {
        return { success: false, error: `Failed to create order: ${error.message}` };
      }
    },
  }),

  updateOrderStatus: tool({
    description:
      "Updates an order's processing status. Required: orderId (ID), status. " +
      "Statuses: new, confirmed, unreachable, preparing, ready, cancelled. " +
      "Transitions: new → confirmed|unreachable|cancelled; confirmed → preparing|ready|unreachable|cancelled; " +
      "unreachable → confirmed|unreachable|cancelled; preparing → ready|cancelled; ready → cancelled; cancelled is terminal. " +
      "Each move to unreachable is one more call without an answer (the order's unansweredCalls: Call 1, Call 2, Call 3); nothing cancels the order on its own. " +
      "Refused once the order has a shipment — delivery is the shipment's. " +
      "Cancelling restores inventory for tracked products and rolls back the customer's spend.",
    inputSchema: z.object({}).passthrough(), // Layer 1: Permissive input
    execute: async (args) => {
      const validationSchema = updateOrderStatusToolSchema;
      const parsed = validationSchema.safeParse(args);
      if (!parsed.success) {
        const errorDetails = parsed.error.issues
          .map((e: any) => `${e.path.join(".")}: ${e.message}`)
          .join("; ");
        return {
          success: false,
          error: `Invalid arguments: ${errorDetails}. Expected: orderId (ID), status (${ORDER_STATUSES.join("|")})`,
        };
      }

      try {
        const order = await queries.getOrderById(db, parsed.data.orderId);
        if (!order) {
          return { success: false, error: `Order not found with ID: ${parsed.data.orderId}` };
        }

        const verdict = transitionVerdict(order.status, Boolean(await getOrderShipment(db, parsed.data.orderId)), parsed.data.status);
        if (!verdict.ok) {
          if (verdict.code === ERROR_CODES.ORDER_HAS_SHIPMENT) {
            return { success: false, error: orderHasShipment(parsed.data.orderId, "its status no longer changes").message };
          }
          return {
            success: false,
            error: `Cannot transition order "${order.orderNumber}" from "${order.status}" to "${parsed.data.status}". Allowed next statuses: [${verdict.allowed.join(", ") || "none"}]`,
          };
        }

        const change = await queries.updateOrderStatus(db, parsed.data.orderId, parsed.data.status, agentAuthorOf(props));
        if (!change.ok) {
          return { success: false, error: refusalFor(change, parsed.data.orderId, "its status no longer changes").message };
        }

        return {
          success: true,
          message: `Order "${order.orderNumber}" status updated from "${order.status}" to "${parsed.data.status}"`,
          previousStatus: order.status,
          newStatus: parsed.data.status,
        };
      } catch (error: any) {
        return { success: false, error: `Failed to update order status: ${error.message}` };
      }
    },
  }),

  recordOrderProductReturn: tool({
    description:
      "Records how many units on a single order line the customer refused at the door. " +
      "Used for the Algerian 'open the box at delivery' workflow. " +
      "Required: orderId (ID), productLineId (ID of the order product line), returnedQuantity (int 0 to line.quantity). " +
      "returnedQuantity=0 → line status 'fulfilled'. " +
      "returnedQuantity=line.quantity → line status 'returned'. " +
      "0 < returnedQuantity < line.quantity → line status 'partially_returned'. " +
      "Returned units are automatically restocked. Calls are idempotent — correcting a previous return adjusts the delta. " +
      "Only on a delivered order — before delivery nothing has been refused (a parcel refused whole comes back as a return). " +
      "Blocked once the order is cancelled or its parcel came back. " +
      "Use getOrderDetails first to find the productLineId (it's the id field in the products array).",
    inputSchema: z.object({}).passthrough(), // Layer 1: Permissive input
    execute: async (args) => {
      const validationSchema = recordOrderProductReturnToolSchema;
      const parsed = validationSchema.safeParse(args);
      if (!parsed.success) {
        const errorDetails = parsed.error.issues
          .map((e: any) => `${e.path.join(".")}: ${e.message}`)
          .join("; ");
        return {
          success: false,
          error: `Invalid arguments: ${errorDetails}. Expected: orderId (ID), productLineId (ID), returnedQuantity (int >= 0, max = line quantity)`,
        };
      }

      try {
        const order = await queries.getOrderById(db, parsed.data.orderId);
        if (!order) {
          return { success: false, error: `Order not found with ID: ${parsed.data.orderId}` };
        }

        const result = await queries.setOrderProductReturn(
          db,
          parsed.data.orderId,
          parsed.data.productLineId,
          parsed.data.returnedQuantity,
          agentAuthorOf(props),
        );
        if (!result.ok) {
          return { success: false, error: lineReturnRefusal(result, parsed.data.orderId, parsed.data.productLineId).message };
        }
        const { ok: _, ...line } = result;

        return {
          success: true,
          result: line,
          message: `Return recorded: ${parsed.data.returnedQuantity} unit(s) returned on line ${parsed.data.productLineId}. Line status: ${result.status}`,
        };
      } catch (error: any) {
        return { success: false, error: `Failed to record return: ${error.message}` };
      }
    },
  }),

  deleteOrder: tool({
    description:
      "Permanently deletes an order never handed to delivery, whatever its status: the goods still out of stock go back, the customer's stats are undone, and its lines, history and reviews go with it. " +
      "Refused once the order has a shipment — archive a finished one instead (archiveOrder). " +
      "This cannot be undone: tell the user and get their explicit confirmation first.",
    inputSchema: z.object({}).passthrough(), // Layer 1: Permissive input
    execute: async (args) => {
      const parsed = deleteOrderSchema.safeParse(args);
      if (!parsed.success) {
        const errorDetails = parsed.error.issues.map((e: any) => `${e.path.join(".")}: ${e.message}`).join("; ");
        return { success: false, error: `Invalid arguments: ${errorDetails}. Expected: orderId (ID string)` };
      }

      try {
        const order = await queries.getOrderById(db, parsed.data.orderId);
        if (!order) return { success: false, error: `Order not found with ID: ${parsed.data.orderId}` };

        const deletion = await queries.deleteOrder(db, parsed.data.orderId, agentAuthorOf(props));
        if (!deletion.ok) {
          return { success: false, error: refusalFor(deletion, parsed.data.orderId, "it cannot be deleted; archive it once its delivery has ended").message };
        }
        return { success: true, message: `Order "${order.orderNumber}" permanently deleted. Inventory restored for the units still out.` };
      } catch (error: any) {
        return { success: false, error: `Failed to delete order: ${error.message}` };
      }
    },
  }),

  archiveOrder: tool({
    description:
      "Archives a finished order — cancelled, or its shipment delivered, returned or cancelled: it leaves the working order lists and their counts, still counts in sales and the customer's history, and can be restored (unarchiveOrder).",
    inputSchema: z.object({}).passthrough(), // Layer 1: Permissive input
    execute: async (args) => {
      const parsed = archiveOrderSchema.safeParse(args);
      if (!parsed.success) return { success: false, error: "Invalid arguments. Expected: orderId (ID string)" };
      const outcome = await queries.archiveOrder(db, parsed.data.orderId);
      if (!outcome.ok) return { success: false, error: refusalFor(outcome, parsed.data.orderId, "it cannot be archived").message };
      return { success: true, archivedAt: outcome.archivedAt, message: "Order archived" };
    },
  }),

  unarchiveOrder: tool({
    description: "Brings an archived order back to the working order lists.",
    inputSchema: z.object({}).passthrough(), // Layer 1: Permissive input
    execute: async (args) => {
      const parsed = unarchiveOrderSchema.safeParse(args);
      if (!parsed.success) return { success: false, error: "Invalid arguments. Expected: orderId (ID string)" };
      const outcome = await queries.unarchiveOrder(db, parsed.data.orderId);
      if (!outcome.ok) return { success: false, error: refusalFor(outcome, parsed.data.orderId, "it cannot be restored").message };
      return { success: true, message: "Order restored to the working lists" };
    },
  }),

});
