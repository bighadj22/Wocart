import type { Context } from "hono";
import type { z } from "@hono/zod-openapi";
import type { AppContext } from "@/types";
import { getDb } from "@/db";
import { listActivityLogs as queryActivityLogs, type ActivityLogFilters } from "../../../../cod-shared/queries/activity-logs";
import { cursorText, type activityLogsQuerySchema, type userLogsQuerySchema } from "./validation";

const queryOf = <T extends z.ZodType>(c: Context<AppContext>) => (c.req as unknown as { valid(target: "query"): z.output<T> }).valid("query");

async function answer(c: Context<AppContext>, filters: ActivityLogFilters) {
  const { rows, next } = await queryActivityLogs(getDb(c.env.DB), filters);
  return c.json({ success: true, data: rows, count: rows.length, next: next && cursorText(next) }, 200);
}

export const listActivityLogs = (c: Context<AppContext>) => answer(c, queryOf<typeof activityLogsQuerySchema>(c));

export const getUserActivityLogs = (c: Context<AppContext>) => answer(c, { ...queryOf<typeof userLogsQuerySchema>(c), actorId: c.req.param("userId")! });
