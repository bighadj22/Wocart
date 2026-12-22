import { getDb } from "@/db";
import { sweepPendingToAbandoned } from "../../../cod-shared/queries/abandoned-orders";
import { wake } from "@/events/drain";
import type { Env } from "@/types";

export async function sweepAbandonedOrders(env: Env): Promise<void> {
  const db = getDb(env.DB);
  const count = await sweepPendingToAbandoned(db);
  if (count === 0) return;
  console.log(`[cron:sweep-abandoned] swept ${count} pending → abandoned`);
  await wake(env);
}
