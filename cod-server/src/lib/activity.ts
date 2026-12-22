/**
 * Activity Log System
 *
 * Centralized helper for writing audit log entries.
 * Only admins can read activity logs via the API.
 *
 * logActivity() silently swallows errors so that audit failures
 * never break the primary business operation.
 */

import { activityLogs } from "@/db/schema";
import type { AppDb } from "@/db";
import type { AuthUser } from "@/types";
import { ACTIONS, type ActivityAction, type ActivityEntityType } from "../../../cod-shared/activity/actions";

export { ACTIONS, type ActivityAction };

/** What an action was done to. `label` is its name as it was then; without one, the log shows its name today. */
export interface ActivityEntity {
  type: ActivityEntityType;
  id: string;
  label?: string | null;
}

// ─── Helper ───────────────────────────────────────────────────────────────────

export async function logActivity(
  db: AppDb,
  actor: Pick<AuthUser, "id" | "name" | "role">,
  action: ActivityAction,
  entity: ActivityEntity,
  metadata?: Record<string, unknown>,
): Promise<void> {
  try {
    await db.insert(activityLogs).values({
      id: crypto.randomUUID(),
      actorId: actor.id,
      actorName: actor.name ?? "Unknown",
      actorRole: actor.role,
      action,
      entityType: entity.type,
      entityId: entity.id,
      entityLabel: entity.label ?? null,
      metadata: metadata ? JSON.stringify(metadata) : null,
      createdAt: new Date().toISOString(),
    });
  } catch (err) {
    console.error("[activity] Failed to log:", action, entity.id, err);
  }
}

/** Ten values a row; D1 binds at most 100 per statement. */
const ACTIVITY_ROWS_PER_INSERT = 9;

/**
 * Several entries of one action — a bulk operation's — written in one trip
 * to the database. Like logActivity, a failure is logged and never breaks
 * the operation.
 */
export async function logActivities(
  db: AppDb,
  actor: Pick<AuthUser, "id" | "name" | "role">,
  action: ActivityAction,
  entries: ReadonlyArray<{ entity: ActivityEntity; metadata?: Record<string, unknown> }>,
): Promise<void> {
  if (entries.length === 0) return;
  const createdAt = new Date().toISOString();
  const rows = entries.map(({ entity, metadata }) => ({
    id: crypto.randomUUID(),
    actorId: actor.id,
    actorName: actor.name ?? "Unknown",
    actorRole: actor.role,
    action,
    entityType: entity.type,
    entityId: entity.id,
    entityLabel: entity.label ?? null,
    metadata: metadata ? JSON.stringify(metadata) : null,
    createdAt,
  }));
  const statements = [];
  for (let start = 0; start < rows.length; start += ACTIVITY_ROWS_PER_INSERT) {
    statements.push(db.insert(activityLogs).values(rows.slice(start, start + ACTIVITY_ROWS_PER_INSERT)));
  }
  try {
    await db.batch(statements as [(typeof statements)[number], ...typeof statements]);
  } catch (err) {
    console.error("[activity] Failed to log:", action, entries.length, err);
  }
}

/** The fields a change really changed: a form sends every field it shows, so what was sent says nothing. */
export function changedFields(before: Record<string, unknown>, sent: Record<string, unknown>): string[] {
  const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  return Object.keys(sent).filter((field) => sent[field] !== undefined && !same(before[field], sent[field]));
}
