/**
 * Notifications on the caller's own devices (ADR 0028). Every signed-in
 * member has these, and reaches only their own; what a device is told follows
 * the orders, reviews, products and checkouts their permissions show them.
 */

import { OpenAPIHono, z } from "@hono/zod-openapi";
import type { AppContext } from "@/types";
import { defineRoute } from "@/lib/route-builder";
import { MessageResponseSchema, SuccessResponseSchema } from "@/openapi/schemas";
import { PUSH_EVENTS, RECENT_SHOWN, isOrderPushEvent } from "../../../../cod-shared/push/model";
import type { RecentNotice } from "../../../../cod-shared/push/recent";
import * as h from "./handlers";
import * as v from "./validation";

const json = <T extends z.ZodType>(schema: T) => ({ "application/json": { schema } });
const TAGS = ["Notifications"];

const PushDeviceSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    enabled: z.boolean().openapi({ description: "false once its browser ended the subscription; registering it again turns it on" }),
    events: z.array(z.enum(PUSH_EVENTS)),
    fingerprint: z.string().openapi({ description: "SHA-256 of its endpoint, in hex: how a browser finds itself in the list" }),
    createdAt: z.string(),
  })
  .openapi("PushDevice");

const notFound = { 404: { description: "Not one of the caller's devices" } };

const money = z.object({ amount: z.string(), currency: z.literal("DZD") });
const notice = { id: z.string(), sequence: z.number().int(), occurredAt: z.string() };
const RecentNoticeSchema = z
  .discriminatedUnion("type", [
    z.object({ ...notice, type: z.enum(PUSH_EVENTS.filter(isOrderPushEvent)), order: z.object({ id: z.string(), number: z.string(), total: money }) }),
    z.object({ ...notice, type: z.literal("review.submitted"), review: z.object({ id: z.string(), product: z.string(), rating: z.number().int() }) }),
    z.object({ ...notice, type: z.literal("stock.low"), stock: z.object({ productId: z.string(), name: z.string(), variantLabel: z.string().nullable(), sku: z.string().nullable(), inventory: z.number().int() }) }),
    z.object({ ...notice, type: z.literal("checkout.abandoned"), checkout: z.object({ id: z.string(), product: z.string().nullable(), products: z.number().int(), subtotal: money.nullable() }) }),
  ])
  .openapi("RecentNotice") satisfies z.ZodType<RecentNotice>;

const routes = [
  defineRoute({
    method: "get",
    path: "/recent",
    auth: "api-key",
    tags: TAGS,
    summary: "List what I was told of lately",
    description: `The caller's latest notifications, newest first, at most ${RECENT_SHOWN}: the ones a device of theirs would tell, whether or not they have one. Ask again with \`after\` set to the last \`cursor\` for what is new since.`,
    operationId: "listRecentNotices",
    query: v.recentQuerySchema,
    responses: { 200: { description: "The latest notifications", content: json(SuccessResponseSchema(z.object({ notices: z.array(RecentNoticeSchema), cursor: z.number().int() }))) } },
    handler: h.getRecent,
  }),
  defineRoute({
    method: "get",
    path: "/devices",
    auth: "api-key",
    tags: TAGS,
    summary: "List my devices that take notifications",
    description: "With `publicKey`, the `applicationServerKey` a browser subscribes with.",
    operationId: "listPushDevices",
    responses: { 200: { description: "The caller's devices", content: json(SuccessResponseSchema(z.object({ publicKey: z.string(), devices: z.array(PushDeviceSchema) }))) } },
    handler: h.getDevices,
  }),
  defineRoute({
    method: "post",
    path: "/devices",
    auth: "api-key",
    tags: TAGS,
    summary: "Turn notifications on for a device of mine",
    description: "Takes the browser's push subscription. Registering the same one again turns it back on and keeps what it tells; one that was another member's becomes the caller's.",
    operationId: "registerPushDevice",
    body: v.registerDeviceSchema,
    responses: {
      200: { description: "The device", content: json(SuccessResponseSchema(PushDeviceSchema)) },
      400: { description: "Not a push subscription" },
      409: { description: "The caller has as many devices as they may (PUSH_DEVICE_LIMIT_REACHED)" },
    },
    handler: h.register,
  }),
  defineRoute({
    method: "put",
    path: "/devices/{id}/events",
    auth: "api-key",
    tags: TAGS,
    summary: "Choose what a device of mine tells me",
    operationId: "setPushDeviceEvents",
    params: v.deviceIdParams,
    body: v.deviceEventsSchema,
    responses: { 200: { description: "The device", content: json(SuccessResponseSchema(PushDeviceSchema)) }, ...notFound },
    handler: h.setEvents,
  }),
  defineRoute({
    method: "delete",
    path: "/devices/{id}",
    auth: "api-key",
    tags: TAGS,
    summary: "Turn notifications off for a device of mine",
    operationId: "removePushDevice",
    params: v.deviceIdParams,
    responses: { 200: { description: "Off, and forgotten", content: json(MessageResponseSchema) }, ...notFound },
    handler: h.remove,
  }),
  defineRoute({
    method: "post",
    path: "/devices/{id}/test",
    auth: "api-key",
    tags: TAGS,
    summary: "Send a test notification to a device of mine",
    operationId: "testPushDevice",
    params: v.deviceIdParams,
    responses: {
      200: {
        description: "`sent`: its push service took the message. `ended`: its browser ended the subscription, so it must be turned on again. `tag`: the test's own, as its notification carries it.",
        content: json(SuccessResponseSchema(z.object({ sent: z.boolean(), ended: z.boolean(), tag: z.string() }))),
      },
      ...notFound,
    },
    handler: h.sendTest,
  }),
];

const router = new OpenAPIHono<AppContext>();
for (const { route, handler } of routes) router.openapi(route, handler);

export default router;
