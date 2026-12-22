import { z } from "@hono/zod-openapi";
import { ACTIVITY_AREAS, ACTIVITY_ENTITIES } from "../../../../cod-shared/activity/actions";
import type { ActivityCursor } from "../../../../cod-shared/queries/activity-logs";

const BETWEEN = "~";

export const cursorText = ({ createdAt, id }: ActivityCursor) => `${createdAt}${BETWEEN}${id}`;

const page = (size: number) => ({
  limit: z.coerce.number().int().positive().max(100).default(size).openapi({ description: "Maximum number of logs to return" }),
  offset: z.coerce.number().int().min(0).default(0).openapi({ description: "Number of logs to skip. `before` is steadier: rows written meanwhile do not shift it" }),
  before: z
    .string()
    .regex(/^[^~]+~[^~]+$/)
    .transform((text): ActivityCursor => {
      const [createdAt, id] = text.split(BETWEEN);
      return { createdAt, id };
    })
    .optional()
    .openapi({ type: "string", description: "Older than this row: the `next` of the answer before" }),
});

export const activityLogsQuerySchema = z.object({
  actorId: z.string().optional().openapi({ description: "Filter by actor (user) ID" }),
  area: z.enum(ACTIVITY_AREAS).optional().openapi({ description: "Filter by the part of the store" }),
  entityType: z
    .string()
    .optional()
    .openapi({ description: `Filter by entity type. Valid values: ${Object.keys(ACTIVITY_ENTITIES).map((type) => `\`${type}\``).join(", ")}` }),
  search: z.string().max(100).optional().openapi({ description: "Part of the name of what was touched: an order number, a customer, a product" }),
  from: z.iso.datetime().optional().openapi({ description: "From this moment on" }),
  to: z.iso.datetime().optional().openapi({ description: "Up to this moment, not included" }),
  ...page(50),
});

export const userLogsQuerySchema = z.object(page(30));

export const userIdParams = z.object({
  userId: z.string().openapi({ description: "User ID to filter logs for" }),
});
