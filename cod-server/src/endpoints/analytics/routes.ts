/**
 * Analytics Routes
 *
 * Read-only endpoints that serve aggregated stats for the dashboard and
 * any future reporting features.
 * Built with defineRoute() — the standard route-builder pattern.
 */

import { OpenAPIHono, z } from "@hono/zod-openapi";
import type { AppContext } from "@/types";
import { defineRoute } from "@/lib/route-builder";
import { SCOPES } from "../../../../cod-shared/rbac/scopes";
import { SuccessResponseSchema } from "@/openapi/schemas";
import { getDeliveryDays, getDeliveryResults, getMoney, getOrderActivityStats, getOrderStages, getToDo } from "./handlers";
import { ACTIVITY_WINDOWS } from "../../../../cod-shared/queries/analytics";
import { RESULT_WINDOWS } from "../../../../cod-shared/orders/delivery-record";
import { SHIPMENT_KINDS } from "../../../../cod-shared/shipments/model";
import { ORDER_STAGES } from "../../../../cod-shared/orders/stage";

const orderStagesRoute = defineRoute({
  method: "get",
  path: "/order-stages",
  auth: { anyOf: [SCOPES.DASHBOARD_VIEW, SCOPES.ORDERS_READ, SCOPES.ORDERS_READ_ASSIGNED] },
  tags: ["Analytics"],
  summary: "Orders by stage",
  description:
    "Orders counted by the stage the merchant sees — their processing, then their shipment's delivery (the same stage as `GET /api/orders/{id}`) — with only the stages that have orders, how many orders need the merchant's attention, how many are archived, and the delivery rate (only their own orders for a member who sees only theirs); `archived=exclude` leaves archived orders out of the stages, as the working lists do (an unknown handoff, a parcel the carrier cancelled or flagged).",
  operationId: "getOrderStageStats",
  query: z.object({
    archived: z
      .enum(["include", "exclude"])
      .default("include")
      .describe("Count archived orders in the stages (include — every order) or leave them out (exclude — the working lists' counts)"),
  }),
  responses: {
    200: {
      description: "Orders per stage, and the count needing attention",
      content: {
        "application/json": {
          schema: z.object({
            success: z.boolean().openapi({ example: true }),
            data: z.object({
              stages: z.array(z.object({ stage: z.enum(ORDER_STAGES), count: z.number().int().openapi({ example: 12 }) })),
              needsAttention: z.number().int().openapi({ example: 3 }),
              archived: z.number().int().openapi({ description: "Archived orders", example: 40 }),
              callbacks: z.number().int().openapi({ description: "Orders still waiting (new, or the customer not reached) with a callback set; an agent who sees only their own orders counts only theirs", example: 4 }),
              callbacksDue: z.number().int().openapi({ description: "Of those, the ones whose callback time has come", example: 1 }),
              noAnswer: z
                .object({
                  call1: z.number().int().openapi({ example: 6 }),
                  call2: z.number().int().openapi({ example: 3 }),
                  call3OrMore: z.number().int().openapi({ example: 2 }),
                })
                .openapi({ description: "Orders on no answer (unreachable) by their call: after one call without an answer, two, or three and more" }),
              deliveryRate: z.number().int().min(0).max(100).nullable().openapi({
                description: "Of the parcels whose delivery ended — delivered or returned — the share delivered, a whole percent; null before any ended. A return under way and a parcel the carrier cancelled count for neither.",
                example: 82,
              }),
            }),
          }),
        },
      },
    },
  },
  handler: getOrderStages,
});

const windowQuery = z.object({
  days: z
    .enum(ACTIVITY_WINDOWS.map(String) as ["7", "30", "90"])
    .default("30")
    .transform(Number)
    .openapi({ description: "How many days the window spans", example: "30" }),
});

const activityDay = z.object({
  date: z.string().openapi({ example: "2026-10-16" }),
  orders: z.number().int().openapi({ example: 14 }),
  orderValue: z.number().openapi({ example: 52400 }),
});

const orderActivityRoute = defineRoute({
  method: "get",
  path: "/order-activity",
  auth: { anyOf: [SCOPES.DASHBOARD_VIEW, SCOPES.ORDERS_READ] },
  tags: ["Analytics"],
  summary: "Orders placed per day",
  description:
    "Orders placed per store day (Algeria, UTC+1) over the last `days` days, today included, and what they are worth (price plus delivery fee), when in the week they came, and the totals of the same number of days just before for comparison. Cancelled orders are left out. Only days with orders appear.",
  operationId: "getOrderActivity",
  query: windowQuery,
  responses: {
    200: {
      description: "Orders and their value per day, and the previous window's totals",
      content: {
        "application/json": {
          schema: z.object({
            success: z.boolean().openapi({ example: true }),
            data: z.object({
              from: z.string().openapi({ example: "2026-09-17" }),
              to: z.string().openapi({ example: "2026-10-16" }),
              days: z.array(activityDay),
              byTime: z
                .array(
                  z.object({
                    weekday: z.number().int().openapi({ description: "0 is Sunday", example: 4 }),
                    hour: z.number().int().openapi({ description: "The store hour the four-hour span starts at", example: 20 }),
                    orders: z.number().int().openapi({ example: 31 }),
                  }),
                )
                .openapi({ description: "The window's orders by weekday and four-hour span, store time; a missing span had none" }),
              previous: z.object({ orders: z.number().int(), orderValue: z.number() }),
            }),
          }),
        },
      },
    },
  },
  handler: getOrderActivityStats,
});

const endedParcels = {
  collected: z.number().openapi({ description: "Cash of the parcels delivered (DZD), delivery fees included", example: 214000 }),
  delivered: z.number().int().openapi({ description: "Parcels delivered, and not brought back since", example: 52 }),
  returned: z.number().int().openapi({ description: "Parcels brought back", example: 9 }),
};

const moneyRoute = defineRoute({
  method: "get",
  path: "/money",
  auth: { scope: SCOPES.FINANCE_READ },
  tags: ["Analytics"],
  summary: "The store's money over its last days",
  description:
    "In dinars, over the last `days` store days (Algeria, UTC+1), today included, each part on the day it happened: the cash of the parcels delivered, what the products and their delivery cost, the ads and the other costs, with the parcels of the same number of days just before for comparison. It is not a profit: a unit or a parcel nothing prices is counted apart, never at zero, a currency without a rate is named in `missingRates`, and the team's pay is not in it.",
  operationId: "getStoreMoney",
  query: windowQuery,
  responses: {
    200: {
      description: "The money of the window, and the parcels of the one before",
      content: {
        "application/json": {
          schema: SuccessResponseSchema(
            z.object({
              from: z.string().openapi({ example: "2026-09-17" }),
              to: z.string().openapi({ example: "2026-10-16" }),
              ...endedParcels,
              days: z.array(z.object({ date: z.string().openapi({ example: "2026-10-16" }), ...endedParcels })).openapi({ description: "Day by day; only days a parcel was delivered or returned" }),
              previous: z.object(endedParcels),
              goodsCost: z.number().openapi({ description: "What the units kept by customers cost the store", example: 88000 }),
              unknownCostUnits: z.number().int().openapi({ description: "Units kept whose cost is not known, left out of `goodsCost`", example: 3 }),
              deliveryCost: z.number().openapi({ description: "What delivering and bringing back cost: the carrier's price, a driver's fee, else the fee the customer paid", example: 31200 }),
              unpricedParcels: z.number().int().openapi({ description: "Parcels nothing prices, left out of `deliveryCost`", example: 2 }),
              ads: z.number().openapi({ description: "Meta's spend on the followed accounts, and the ads entered as costs", example: 40500 }),
              costs: z.number().openapi({ description: "The store's other costs", example: 30000 }),
              missingRates: z.array(z.string()).openapi({ description: "Currencies with days left out of `ads` or `costs`, as no exchange rate was set", example: ["USD"] }),
            }),
          ),
        },
      },
    },
  },
  handler: getMoney,
});

const count = z.number().int().nullable();

const toDoRoute = defineRoute({
  method: "get",
  path: "/to-do",
  auth: { scope: SCOPES.DASHBOARD_VIEW },
  tags: ["Analytics"],
  summary: "What waits besides the orders",
  description:
    "Items low or out of stock, abandoned checkouts nobody has contacted, and reviews to approve. Each is null for who may not open its page (`products:read`, `abandoned_orders:read`, `reviews:read`). The orders that wait are in `GET /api/analytics/order-stages`.",
  operationId: "getToDo",
  responses: {
    200: {
      description: "How many wait, page by page",
      content: {
        "application/json": {
          schema: SuccessResponseSchema(
            z.object({
              stock: z.object({ low: z.number().int().openapi({ example: 4 }), out: z.number().int().openapi({ example: 1 }) }).nullable(),
              checkouts: count.openapi({ example: 6 }),
              reviews: count.openapi({ example: 2 }),
            }),
          ),
        },
      },
    },
  },
  handler: getToDo,
});

const resultWindow = z
  .enum(RESULT_WINDOWS.map(String) as ["30", "90", "180"])
  .default("90")
  .transform(Number)
  .openapi({ description: "How many days back the parcels were sent", example: "90" });

const outcome = {
  delivered: z.number().int().openapi({ example: 42 }),
  returned: z.number().int().openapi({ description: "Coming back, or back", example: 9 }),
  onTheWay: z.number().int().openapi({ example: 5 }),
  daysToDeliver: z.number().openapi({ description: "The days its delivered parcels took from the handoff to the customer, added up", example: 96.5 }),
};

const deliveriesRoute = defineRoute({
  method: "get",
  path: "/deliveries",
  auth: { scope: SCOPES.DELIVERY_READ },
  tags: ["Analytics"],
  summary: "How deliveries end, by carrier and wilaya",
  description:
    "The parcels sent over the last `days` store days (Algeria, UTC+1), today included, by who carries them (a carrier, or one of the store's drivers) and where they go, with what became of them since. A parcel coming back counts as returned; one its carrier cancelled is not counted as sent. Only the pairs with a parcel appear, the largest first; adding them up by carrier, by wilaya or in all is the caller's job. A delivery rate is the delivered parcels among those delivered or returned.",
  operationId: "getDeliveryResults",
  query: z.object({ days: resultWindow }),
  responses: {
    200: {
      description: "The parcels of each carrier in each wilaya",
      content: {
        "application/json": {
          schema: SuccessResponseSchema(
            z.object({
              from: z.string().openapi({ example: "2026-07-19" }),
              to: z.string().openapi({ example: "2026-10-16" }),
              results: z.array(
                z.object({
                  kind: z.enum(SHIPMENT_KINDS),
                  carrierId: z.string().openapi({ description: "The delivery company's id, or the driver's" }),
                  carrierName: z.string().openapi({ example: "Yalidine" }),
                  wilayaId: z.number().int().nullable().openapi({ example: 31 }),
                  ...outcome,
                }),
              ),
            }),
          ),
        },
      },
    },
  },
  handler: getDeliveryResults,
});

const deliveryDaysRoute = defineRoute({
  method: "get",
  path: "/deliveries/days",
  auth: { scope: SCOPES.DELIVERY_READ },
  tags: ["Analytics"],
  summary: "How deliveries end, by the day they were sent",
  description:
    "The parcels of `GET /api/analytics/deliveries`, by the store day they were handed off, for one carrier, one wilaya, both or all, and what became of those of the same number of days just before. The days add up to what `/deliveries` says of the same carrier and wilaya.",
  operationId: "getDeliveryDays",
  query: z.object({
    days: resultWindow,
    carrier: z
      .string()
      .regex(/^(carrier|driver):.+$/)
      .transform((key) => ({ kind: key.slice(0, key.indexOf(":")) as (typeof SHIPMENT_KINDS)[number], carrierId: key.slice(key.indexOf(":") + 1) }))
      .optional()
      .openapi({ type: "string", description: "`carrier:` and a delivery company's id, or `driver:` and a driver's", example: "carrier:yalidine" }),
    wilaya: z
      .string()
      .regex(/^(none|\d{1,3})$/)
      .transform((key) => (key === "none" ? null : Number(key)))
      .optional()
      .openapi({ type: "string", description: "A wilaya's number, or `none` for the orders without one", example: "31" }),
  }),
  responses: {
    200: {
      description: "The parcels sent each day, and those of the days before",
      content: {
        "application/json": {
          schema: SuccessResponseSchema(
            z.object({
              from: z.string().openapi({ example: "2026-07-19" }),
              to: z.string().openapi({ example: "2026-10-16" }),
              days: z.array(z.object({ date: z.string().openapi({ example: "2026-10-02" }), ...outcome })).openapi({ description: "Only days a parcel was sent, oldest first" }),
              previous: z.object(outcome).openapi({ description: "The same number of days just before" }),
            }),
          ),
        },
      },
    },
  },
  handler: getDeliveryDays,
});

const router = new OpenAPIHono<AppContext>();

router.openapi(orderStagesRoute.route, orderStagesRoute.handler);
router.openapi(orderActivityRoute.route, orderActivityRoute.handler);
router.openapi(moneyRoute.route, moneyRoute.handler);
router.openapi(toDoRoute.route, toDoRoute.handler);
router.openapi(deliveriesRoute.route, deliveriesRoute.handler);
router.openapi(deliveryDaysRoute.route, deliveryDaysRoute.handler);

export default router;
