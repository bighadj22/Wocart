/**
 * An extension's scheduled jobs. The store's own schedule wakes every five
 * minutes and runs the jobs that are due, one at a time, so a job starts
 * within a few minutes of its time. A job with much to do works through a part
 * and returns `{ next }`: it is called again soon with that value, until it
 * returns nothing. One that fails is tried again after a wait that grows.
 */
import type { ExtensionContext } from "./context.js";

export const SCHEDULE_INTERVALS = ["5m", "15m", "30m", "1h", "6h", "12h"] as const;
export type ScheduleInterval = (typeof SCHEDULE_INTERVALS)[number];
export const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"] as const;
export type Weekday = (typeof WEEKDAYS)[number];

/** `at` is the time in Algeria, `HH:MM`. */
export type ScheduleTiming =
  | { readonly every: ScheduleInterval }
  | { readonly every: "day"; readonly at: string }
  | { readonly every: "week"; readonly on: Weekday; readonly at: string };

export interface ScheduleRun {
  /** What the last call returned as `next`; null on the first call of a run. */
  readonly next: unknown;
}

export type ExtensionSchedule = ScheduleTiming & {
  /** `ctx` has no member. Return `{ next }`, any JSON of at most 4 KB, to be called again for the rest. */
  run(job: ScheduleRun, ctx: ExtensionContext): Promise<{ readonly next: unknown } | void> | { readonly next: unknown } | void;
};
export type ExtensionSchedules = Readonly<Record<string, ExtensionSchedule>>;

export const SCHEDULE_LIMITS = { schedules: 8, seconds: 25, nextBytes: 4096 } as const;

const NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const INTERVAL: Readonly<Record<ScheduleInterval, number>> = { "5m": 5 * MINUTE, "15m": 15 * MINUTE, "30m": 30 * MINUTE, "1h": 60 * MINUTE, "6h": 360 * MINUTE, "12h": 720 * MINUTE };
/** Algeria is one hour ahead of UTC all year. */
const ALGERIA = 60 * MINUTE;

/** Every problem with these jobs; empty when they are accepted. */
export function checkSchedules(schedules: unknown): string[] {
  if (schedules === undefined) return [];
  if (!schedules || typeof schedules !== "object" || Array.isArray(schedules)) return ["its schedules are { name: job }"];
  const entries = Object.entries(schedules as Record<string, Partial<Record<"every" | "at" | "on" | "run", unknown>> | null>);
  const problems = entries.length > SCHEDULE_LIMITS.schedules ? [`it declares ${entries.length} schedules; at most ${SCHEDULE_LIMITS.schedules}`] : [];
  for (const [name, job] of entries) {
    const where = `its schedule "${name}"`;
    if (!NAME.test(name) || name.length > 64) problems.push(`${where} must be 1–64 lowercase letters, digits and single hyphens, starting with a letter`);
    const every = job?.every;
    const timed = every === "day" || every === "week";
    if (!timed && !(SCHEDULE_INTERVALS as readonly unknown[]).includes(every)) problems.push(`${where} must run every ${SCHEDULE_INTERVALS.join(", ")}, day or week`);
    if (timed && (typeof job?.at !== "string" || !TIME.test(job.at))) problems.push(`${where} needs the time it runs at, as "HH:MM"`);
    if (every === "week" && !(WEEKDAYS as readonly unknown[]).includes(job?.on)) problems.push(`${where} needs the day it runs on, such as "sunday"`);
    if (typeof job?.run !== "function") problems.push(`${where} has no run function`);
  }
  return problems;
}

/** The first time after `after` that this timing falls on. */
export function nextRun(timing: ScheduleTiming, after: Date): Date {
  const from = after.getTime();
  if (timing.every !== "day" && timing.every !== "week") {
    const interval = INTERVAL[timing.every];
    return new Date((Math.floor(from / interval) + 1) * interval);
  }
  const [hours, minutes] = timing.at.split(":").map(Number) as [number, number];
  const midnight = Math.floor((from + ALGERIA) / DAY) * DAY - ALGERIA;
  let at = midnight + (hours * 60 + minutes) * MINUTE;
  while (at <= from || (timing.every === "week" && WEEKDAYS[new Date(at + ALGERIA).getUTCDay()] !== timing.on)) at += DAY;
  return new Date(at);
}
