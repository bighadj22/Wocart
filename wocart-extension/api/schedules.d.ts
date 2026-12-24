/**
 * An extension's scheduled jobs. The store's own schedule wakes every five
 * minutes and runs the jobs that are due, one at a time, so a job starts
 * within a few minutes of its time. A job with much to do works through a part
 * and returns `{ next }`: it is called again soon with that value, until it
 * returns nothing. One that fails is tried again after a wait that grows.
 */
import type { ExtensionContext } from "./context.js";
export declare const SCHEDULE_INTERVALS: readonly ["5m", "15m", "30m", "1h", "6h", "12h"];
export type ScheduleInterval = (typeof SCHEDULE_INTERVALS)[number];
export declare const WEEKDAYS: readonly ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
export type Weekday = (typeof WEEKDAYS)[number];
/** `at` is the time in Algeria, `HH:MM`. */
export type ScheduleTiming = {
    readonly every: ScheduleInterval;
} | {
    readonly every: "day";
    readonly at: string;
} | {
    readonly every: "week";
    readonly on: Weekday;
    readonly at: string;
};
export interface ScheduleRun {
    /** What the last call returned as `next`; null on the first call of a run. */
    readonly next: unknown;
}
export type ExtensionSchedule = ScheduleTiming & {
    /** `ctx` has no member. Return `{ next }`, any JSON of at most 4 KB, to be called again for the rest. */
    run(job: ScheduleRun, ctx: ExtensionContext): Promise<{
        readonly next: unknown;
    } | void> | {
        readonly next: unknown;
    } | void;
};
export type ExtensionSchedules = Readonly<Record<string, ExtensionSchedule>>;
export declare const SCHEDULE_LIMITS: {
    readonly schedules: 8;
    readonly seconds: 25;
    readonly nextBytes: 4096;
};
/** Every problem with these jobs; empty when they are accepted. */
export declare function checkSchedules(schedules: unknown): string[];
/** The first time after `after` that this timing falls on. */
export declare function nextRun(timing: ScheduleTiming, after: Date): Date;
