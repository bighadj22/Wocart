import type { ActivityArea } from "../../../../cod-shared/activity/actions";

/** One thing a member did, as the activity log keeps it. */
export interface ActivityLog {
  id: string;
  actorId: string;
  actorName: string;
  actorRole: "admin" | "staff";
  action: string;
  entityType: string;
  entityId: string;
  entityLabel: string | null;
  /** False once it was deleted, and for what has no record of its own. */
  entityExists: boolean;
  /** JSON, shaped by the action. */
  metadata: string | null;
  createdAt: string;
}

export interface ActivityQuery {
  actorId?: string;
  area?: ActivityArea;
  search?: string;
  from?: string;
  to?: string;
}
