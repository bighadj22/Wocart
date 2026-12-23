/**
 * Abandoned Orders — Dashboard API Endpoints
 * Protected routes requiring authentication + RBAC scope. The rules are
 * cod-shared/queries/checkout-recovery.ts; making an order from a checkout is
 * POST /api/orders with its `abandonedOrderId`.
 */

import { OpenAPIHono, z } from "@hono/zod-openapi";
import type { Context } from "hono";
import type { AppContext } from "@/types";
import { defineRoute } from "@/lib/route-builder";
import { ACTIONS, logActivity, type ActivityAction } from "@/lib/activity";
import { NotFoundError, ValidationError } from "@/lib/errors/classes";
import { ERROR_CODES } from "../../../../cod-shared/errors/codes";
import { SCOPES } from "../../../../cod-shared/rbac/scopes";
import { getDb } from "@/db";
import {
  CONTACT_CHANNELS,
  RECOVERY_VIEWS,
  deleteCheckout,
  getCheckout,
  listCheckouts,
  listFollowUpMembers,
  mayFollowUp,
  recordContact,
  recoveryStats,
  updateCheckout,
  type CheckoutChanges,
  type RecoverableCheckout,
} from "../../../../cod-shared/queries/checkout-recovery";
import { AbandonedOrderSchema, AbandonedOrderStatsSchema, AbandonedOrderStatusEnum } from "@/openapi/schemas";

const jsonContent = <T extends z.ZodType>(schema: T) => ({
  "application/json": { schema },
});

// ─── Request schemas ──────────────────────────────────────────────────────────

const listQuerySchema = z.object({
  view: z.enum(RECOVERY_VIEWS).optional().openapi({
    description: "`to_contact`: abandoned, and the same phone has neither ordered nor left a later checkout since; `contacted`; `recovered`: became an order after it was abandoned; `lost`: the shopper no longer wants it; `all` (the default)",
  }),
  status: AbandonedOrderStatusEnum.optional().openapi({
    description: "One status exactly. `pending` lists the checkouts still being filled in, which no view holds",
  }),
  search: z.string().optional().openapi({ description: "A customer's name or phone, or a product's name" }),
  assignee: z.string().optional().openapi({ description: "The id of the member following it up, or `none`" }),
  limit: z.coerce.number().int().positive().max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

const idParams = z.object({ id: z.string().openapi({ description: "Abandoned order ID" }) });
const updateStatusBodySchema = z.object({ status: AbandonedOrderStatusEnum });
const contactBodySchema = z.object({ channel: z.enum(CONTACT_CHANNELS) });
const changeBodySchema = z
  .object({
    status: AbandonedOrderStatusEnum.optional(),
    note: z.string().max(1000).optional().openapi({ description: "Empty removes it" }),
    assigneeId: z.string().min(1).nullable().optional().openapi({ description: "An active member who holds `abandoned_orders:manage`; null for nobody" }),
  })
  .refine((body) => Object.values(body).some((value) => value !== undefined), "Nothing to change");

// ─── Handlers ─────────────────────────────────────────────────────────────────

const notFound = (id: string) => new NotFoundError("Abandoned Order", id);

async function listHandler(c: Context<AppContext>) {
  const { assignee, limit, offset, ...filters } = (c.req as any).valid("query");
  const { rows, total } = await listCheckouts(getDb(c.env.DB), { ...filters, limit, offset, assigneeId: assignee === "none" ? null : assignee });
  return c.json({ success: true, data: rows, total, limit, offset }, 200);
}

async function statsHandler(c: Context<AppContext>) {
  const stats = await recoveryStats(getDb(c.env.DB));
  return c.json({ success: true, data: { totalAbandoned: stats.views.to_contact, totalConverted: stats.views.recovered, ...stats } }, 200);
}

async function membersHandler(c: Context<AppContext>) {
  return c.json({ success: true, data: await listFollowUpMembers(getDb(c.env.DB)) }, 200);
}

/** The checkout as it now stands, once what was done to it is in the activity. */
async function answer(c: Context<AppContext>, id: string, done: (checkout: RecoverableCheckout) => Array<[ActivityAction, Record<string, unknown>]> = () => []) {
  const db = getDb(c.env.DB);
  const checkout = await getCheckout(db, id);
  if (!checkout) throw notFound(id);
  for (const [action, metadata] of done(checkout)) await logActivity(db, c.get("user"), action, { type: "abandoned_order", id, label: checkout.customerName }, metadata);
  return c.json({ success: true, data: checkout }, 200);
}

const getHandler = (c: Context<AppContext>) => answer(c, c.req.param("id")!);

async function change(c: Context<AppContext>, changes: CheckoutChanges) {
  const db = getDb(c.env.DB);
  const id = c.req.param("id")!;
  if (changes.assigneeId && !(await mayFollowUp(db, changes.assigneeId))) {
    throw new ValidationError("This member cannot follow up abandoned orders", ERROR_CODES.CANNOT_FOLLOW_UP, { userId: changes.assigneeId });
  }
  if (!(await updateCheckout(db, id, changes))) throw notFound(id);
  return answer(c, id, (checkout) => [
    ...(changes.status ? [[ACTIONS.CHECKOUT_STATUS_CHANGED, { status: changes.status }] satisfies [ActivityAction, object]] : []),
    ...(changes.assigneeId !== undefined ? [[ACTIONS.CHECKOUT_ASSIGNED, { to: checkout.assigneeId, member: checkout.assigneeName }] satisfies [ActivityAction, object]] : []),
  ]);
}

const changeHandler = (c: Context<AppContext>) => change(c, (c.req as any).valid("json"));
const updateStatusHandler = (c: Context<AppContext>) => change(c, { status: (c.req as any).valid("json").status });

async function contactHandler(c: Context<AppContext>) {
  const id = c.req.param("id")!;
  const { channel } = (c.req as any).valid("json");
  if (!(await recordContact(getDb(c.env.DB), id, { channel, userId: c.get("user").id }))) throw notFound(id);
  return answer(c, id, () => [[ACTIONS.CHECKOUT_CONTACTED, { channel }]]);
}

async function deleteHandler(c: Context<AppContext>) {
  const db = getDb(c.env.DB);
  const id = c.req.param("id")!;
  const gone = await deleteCheckout(db, id);
  if (!gone) throw notFound(id);
  await logActivity(db, c.get("user"), ACTIONS.CHECKOUT_DELETED, { type: "abandoned_order", id, label: gone.customerName });
  return c.json({ success: true }, 200);
}

// ─── Routes ───────────────────────────────────────────────────────────────────

const READ = { scope: SCOPES.ABANDONED_ORDERS_READ };
const MANAGE = { scope: SCOPES.ABANDONED_ORDERS_MANAGE };
const tags = ["Abandoned Orders"];
const NOT_FOUND = { 404: { description: "No such abandoned order (ABANDONED_ORDER_NOT_FOUND)" } };
const ONE = {
  200: { description: "The abandoned order as it now stands", content: jsonContent(z.object({ success: z.boolean().openapi({ example: true }), data: AbandonedOrderSchema })) },
  ...NOT_FOUND,
};

const listRoute = defineRoute({
  method: "get",
  path: "/",
  auth: READ,
  tags,
  summary: "List abandoned orders",
  description: "Checkouts whose shopper left without ordering, the latest first. A checkout that went straight to its order is an ordinary order and is never listed.",
  operationId: "listAbandonedOrders",
  query: listQuerySchema,
  responses: {
    200: {
      description: "Paginated abandoned orders",
      content: jsonContent(
        z.object({
          success: z.boolean().openapi({ example: true }),
          data: z.array(AbandonedOrderSchema),
          total: z.number().int().openapi({ description: "Total matching records (for pagination)", example: 42 }),
          limit: z.number().int().openapi({ example: 50 }),
          offset: z.number().int().openapi({ example: 0 }),
        }),
      ),
    },
  },
  handler: listHandler,
});

const statsRoute = defineRoute({
  method: "get",
  path: "/stats",
  auth: READ,
  tags,
  summary: "Abandoned order statistics",
  description: "How many checkouts wait to be contacted, how many shoppers may still finish theirs, how many checkouts were won back, and what the orders won back lately came to.",
  operationId: "getAbandonedOrderStats",
  responses: {
    200: { description: "Recovery statistics", content: jsonContent(z.object({ success: z.boolean().openapi({ example: true }), data: AbandonedOrderStatsSchema })) },
  },
  handler: statsHandler,
});

const membersRoute = defineRoute({
  method: "get",
  path: "/members",
  auth: READ,
  tags,
  summary: "List who can follow up abandoned orders",
  description: "The active members an abandoned order can be given to: admins, and staff who hold `abandoned_orders:manage`.",
  operationId: "listAbandonedOrderMembers",
  responses: {
    200: { description: "Members by name", content: jsonContent(z.object({ success: z.boolean().openapi({ example: true }), data: z.array(z.object({ userId: z.string(), name: z.string() })) })) },
  },
  handler: membersHandler,
});

const getRoute = defineRoute({
  method: "get",
  path: "/{id}",
  auth: READ,
  tags,
  summary: "Get abandoned order",
  operationId: "getAbandonedOrder",
  params: idParams,
  responses: ONE,
  handler: getHandler,
});

const changeRoute = defineRoute({
  method: "patch",
  path: "/{id}",
  auth: MANAGE,
  tags,
  summary: "Change abandoned order",
  description: "Sets its status, its note, or the member following it up; what is left out stays.",
  operationId: "updateAbandonedOrder",
  params: idParams,
  body: changeBodySchema,
  responses: { ...ONE, 400: { description: "The member cannot follow up abandoned orders (CANNOT_FOLLOW_UP)" } },
  handler: changeHandler,
});

const updateStatusRoute = defineRoute({
  method: "patch",
  path: "/{id}/status",
  auth: MANAGE,
  tags,
  summary: "Update abandoned order status",
  description: "Sets its status alone, as `PATCH /abandoned-orders/{id}` does.",
  operationId: "updateAbandonedOrderStatus",
  params: idParams,
  body: updateStatusBodySchema,
  responses: ONE,
  handler: updateStatusHandler,
});

const contactRoute = defineRoute({
  method: "post",
  path: "/{id}/contacts",
  auth: MANAGE,
  tags,
  summary: "Record a contact",
  description: "The store called or wrote to the shopper: one more attempt, and a checkout waiting to be contacted becomes `contacted`.",
  operationId: "recordAbandonedOrderContact",
  params: idParams,
  body: contactBodySchema,
  responses: ONE,
  handler: contactHandler,
});

const deleteRoute = defineRoute({
  method: "delete",
  path: "/{id}",
  auth: MANAGE,
  tags,
  summary: "Delete abandoned order",
  description: "Permanently removes an abandoned checkout record.",
  operationId: "deleteAbandonedOrder",
  params: idParams,
  responses: {
    200: { description: "Record deleted", content: jsonContent(z.object({ success: z.boolean().openapi({ example: true }) })) },
    ...NOT_FOUND,
  },
  handler: deleteHandler,
});

// ─── Router ───────────────────────────────────────────────────────────────────

const router = new OpenAPIHono<AppContext>();

router.openapi(listRoute.route, listRoute.handler);
router.openapi(statsRoute.route, statsRoute.handler);
router.openapi(membersRoute.route, membersRoute.handler);
router.openapi(getRoute.route, getRoute.handler);
router.openapi(changeRoute.route, changeRoute.handler);
router.openapi(updateStatusRoute.route, updateStatusRoute.handler);
router.openapi(contactRoute.route, contactRoute.handler);
router.openapi(deleteRoute.route, deleteRoute.handler);

export default router;
