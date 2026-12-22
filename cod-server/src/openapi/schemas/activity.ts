/**
 * Activity Log Schemas
 *
 * Audit trail for all system actions.
 */

import { z } from "@hono/zod-openapi";
import { ACTIONS, ACTIVITY_ENTITIES } from "../../../../cod-shared/activity/actions";

export const ActivityLogSchema = z
  .object({
    id: z.string(),
    actorId: z.string(),
    actorName: z.string().openapi({ example: "Ahmed Benali" }),
    actorRole: z.enum(["admin", "staff"]),
    action: z.string().openapi({
      description:
        `What was done. One of: ${Object.values(ACTIONS).map((action) => `\`${action}\``).join(", ")}`,
      example: "order.created",
    }),
    entityType: z.string().openapi({
      description:
        `What it was done to. One of: ${Object.keys(ACTIVITY_ENTITIES).map((type) => `\`${type}\``).join(", ")}`,
      example: "order",
    }),
    entityId: z.string(),
    entityLabel: z.string().nullable().openapi({
      example: "ORD-0042",
      description:
        "What it was called at the time of the action (order number, customer name, etc.), or today when that was not kept",
    }),
    entityExists: z.boolean().openapi({ description: "False once it was deleted, and for what has no record of its own, like the store's settings" }),
    metadata: z.string().nullable().openapi({
      description:
        "JSON-encoded extra context. Shape varies by action: `{ from, to }` for `order.status_changed`, `{ amount }` for payments, `{ scope }` for permission changes, `{ role }` for role changes, `{ rating, orderNumber }` for review actions",
    }),
    createdAt: z.string().datetime(),
  })
  .openapi("ActivityLog");
