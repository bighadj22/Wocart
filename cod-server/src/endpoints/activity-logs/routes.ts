/**
 * Activity Logs Routes
 *
 * All routes are admin-only — activity logs are never visible to staff.
 * Built with defineRoute() — the standard route-builder pattern.
 *
 * Admin enforcement stays on the router-level adminOnly middleware so
 * denials keep the standard error envelope (PERMISSION_DENIED) that the
 * README documents; the platform's requireAdmin() middleware returns a
 * plain-JSON 403 instead.
 */

import { OpenAPIHono, z } from "@hono/zod-openapi";
import type { Context, Next } from "hono";
import type { AppContext } from "@/types";
import { defineRoute } from "@/lib/route-builder";
import { ActivityLogSchema, ListResponseSchema } from "@/openapi/schemas";
import { listActivityLogs, getUserActivityLogs } from "./handlers";
import { activityLogsQuerySchema, userIdParams, userLogsQuerySchema } from "./validation";
import { PermissionError } from "@/lib/errors/classes";

async function adminOnly(c: Context<AppContext>, next: Next) {
  if (c.get("user").role !== "admin") {
    throw new PermissionError("Admin access required", "admin");
  }
  await next();
}

const ActivityLogPageSchema = ListResponseSchema(ActivityLogSchema).extend({
  next: z.string().nullable().openapi({ description: "Pass it as `before` for the older rows; null at the oldest" }),
});

// ─── Routes ───────────────────────────────────────────────────────────────────

const listActivityLogsRoute = defineRoute({
  method: "get",
  path: "/",
  auth: "api-key",
  tags: ["Activity Logs"],
  summary: "List activity logs",
  description: "What members did in the store, newest first, by who, by area, by time and by the name of what was touched (admin only)",
  operationId: "listActivityLogs",
  query: activityLogsQuerySchema,
  responses: {
    200: {
      description: "List of activity logs",
      content: {
        "application/json": { schema: ActivityLogPageSchema },
      },
    },
    403: { description: "Admin access required" },
  },
  handler: listActivityLogs,
});

const getUserActivityLogsRoute = defineRoute({
  method: "get",
  path: "/users/{userId}",
  auth: "api-key",
  tags: ["Activity Logs"],
  summary: "Get user activity logs",
  description: "Get activity logs for a specific user (admin only)",
  operationId: "getUserActivityLogs",
  params: userIdParams,
  query: userLogsQuerySchema,
  responses: {
    200: {
      description: "User activity logs",
      content: {
        "application/json": { schema: ActivityLogPageSchema },
      },
    },
    403: { description: "Admin access required" },
  },
  handler: getUserActivityLogs,
});

// ─── Router ───────────────────────────────────────────────────────────────────

const router = new OpenAPIHono<AppContext>();

router.use("*", adminOnly);
router.openapi(listActivityLogsRoute.route, listActivityLogsRoute.handler);
router.openapi(getUserActivityLogsRoute.route, getUserActivityLogsRoute.handler);

export default router;
