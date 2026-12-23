/**
 * Extensions' scheduled jobs in the store's database (`extension_schedules`):
 * each claimed by one server at a time, run, and settled. A run that ended
 * without an answer is free again when its lease ends, its attempt counted,
 * so one that always dies is given up on like one that always fails.
 */
import { nextRun, type ScheduleTiming } from "../../wocart-extension/src/schedules";

export const SCHEDULE_LEASE_MS = 5 * 60_000;
/** Waits after each failure in a row, in minutes; after the last, the job waits for its next regular time. */
export const SCHEDULE_RETRY_MINUTES = [5, 15, 60] as const;
/** The most times one run may ask to be called again. */
export const SCHEDULE_PARTS_MAX = 1000;

export interface ScheduleState {
  readonly extension: string;
  readonly name: string;
  readonly nextRunAt: string;
  readonly lastFinishedAt: string | null;
  readonly lastError: string | null;
}

export async function readSchedules(d1: D1Database): Promise<ScheduleState[]> {
  const { results } = await d1
    .prepare("SELECT extension_key AS extension, name, next_run_at AS nextRunAt, last_finished_at AS lastFinishedAt, last_error AS lastError FROM extension_schedules ORDER BY extension_key, name")
    .all<ScheduleState>();
  return results;
}

export interface DueSchedule {
  readonly extension: string;
  readonly name: string;
}

const DUE = "next_run_at <= ?1 AND (lease_until IS NULL OR lease_until <= ?1)";

/** The jobs due now, the longest waiting first. */
export async function dueSchedules(d1: D1Database, now: Date, limit: number): Promise<DueSchedule[]> {
  const { results } = await d1.prepare(`SELECT extension_key AS extension, name FROM extension_schedules WHERE ${DUE} ORDER BY next_run_at, extension_key, name LIMIT ?2`).bind(now.toISOString(), limit).all<DueSchedule>();
  return results;
}

export interface ClaimedSchedule extends DueSchedule {
  readonly timing: ScheduleTiming;
  /** Attempts of this run in a row without success, this one counted. */
  readonly attempt: number;
  readonly lease: string;
  readonly part: number;
  readonly next: unknown;
}

/** Takes a due job for one run; null when another server took it first. */
export async function claimSchedule(d1: D1Database, { extension, name }: DueSchedule, now: Date): Promise<ClaimedSchedule | null> {
  const lease = new Date(now.getTime() + SCHEDULE_LEASE_MS).toISOString();
  const row = await d1
    .prepare(`UPDATE extension_schedules SET lease_until = ?4, last_started_at = ?1, attempts = attempts + 1 WHERE extension_key = ?2 AND name = ?3 AND ${DUE} RETURNING timing, attempts, resume`)
    .bind(now.toISOString(), extension, name, lease)
    .first<{ timing: string; attempts: number; resume: string | null }>();
  if (!row) return null;
  const resume = row.resume === null ? null : (JSON.parse(row.resume) as { part: number; next: unknown });
  return { extension, name, timing: JSON.parse(row.timing) as ScheduleTiming, attempt: row.attempts, lease, part: resume?.part ?? 1, next: resume?.next ?? null };
}

export type ScheduleOutcome = { readonly kind: "done" } | { readonly kind: "more"; readonly next: unknown } | { readonly kind: "failed"; readonly error: string };

/** Whether a claimed run already used every attempt: its servers died before they could say so. */
export const spent = (claimed: ClaimedSchedule): boolean => claimed.attempt > SCHEDULE_RETRY_MINUTES.length + 1;

/** Records how a run ended, only while it still holds its lease. */
export async function settleSchedule(d1: D1Database, claimed: ClaimedSchedule, outcome: ScheduleOutcome, now: Date): Promise<boolean> {
  const at = now.toISOString();
  const regular = nextRun(claimed.timing, now).toISOString();
  const outOfParts = outcome.kind === "more" && claimed.part >= SCHEDULE_PARTS_MAX;
  const error = outcome.kind === "failed" ? outcome.error.slice(0, 1000) : outOfParts ? `It asked to be called again ${SCHEDULE_PARTS_MAX} times in one run` : null;
  const wait = outcome.kind === "failed" ? SCHEDULE_RETRY_MINUTES[claimed.attempt - 1] : undefined;
  const retried = wait !== undefined;
  const again = outcome.kind === "more" && !outOfParts;
  const nextRunAt = again ? at : retried ? new Date(now.getTime() + wait * 60_000).toISOString() : regular;
  const { meta } = await d1
    .prepare(
      "UPDATE extension_schedules SET lease_until = NULL, last_finished_at = ?4, last_error = ?5, next_run_at = ?6, " +
        "attempts = CASE WHEN ?7 = 1 THEN attempts ELSE 0 END, resume = CASE WHEN ?7 = 1 THEN resume ELSE ?8 END " +
        "WHERE extension_key = ?1 AND name = ?2 AND lease_until = ?3",
    )
    .bind(claimed.extension, claimed.name, claimed.lease, at, error, nextRunAt, retried ? 1 : 0, again ? JSON.stringify({ part: claimed.part + 1, next: outcome.next }) : null)
    .run();
  return meta.changes > 0;
}
