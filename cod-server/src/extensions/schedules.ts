/**
 * The store's schedule for its extensions (experimental). Every five minutes
 * the platform prepares any extension a deploy changed, forgets the ones no
 * longer built in, and hands what is due to the queue. The queue runs one job
 * at a time in an invocation of its own, so a job never shares its limits
 * with the store's deliveries or with another job.
 */
import type { Env } from "@/types/env";
import type { Cost } from "@/events/meter";
import { claimSchedule, dueSchedules, settleSchedule, spent, type ScheduleOutcome } from "../../../cod-shared/extensions/schedules";
import { EXTENSION_KIND, NO_STATE, extensionConsumerId, readExtensionStates, standingOf } from "../../../cod-shared/extensions/state";
import { isPrepared } from "../../../cod-shared/extensions/prepare";
import { SCHEDULE_LIMITS } from "../../../wocart-extension/src/schedules";
import { inBackground } from "./background";
import { openExtension, type BuiltExtension } from "./gate";

/** What one call of a job may spend: an invocation of its own, less what running it takes. */
export const SCHEDULE_BUDGET: Cost = { external: 40, services: 800 };

type Installed = ReadonlyMap<string, BuiltExtension>;

/** The five-minute pass. An extension that cannot be prepared keeps its reason for the owner and holds up no other. */
export async function tendExtensions(env: Env, installed: Installed, now = new Date()): Promise<void> {
  const keys = [...installed.keys()];
  await env.DB.batch([
    env.DB.prepare("DELETE FROM event_consumers WHERE kind = ?2 AND id NOT IN (SELECT value FROM json_each(?1))").bind(JSON.stringify(keys.map(extensionConsumerId)), EXTENSION_KIND),
    env.DB.prepare("UPDATE extension_states SET prepared = NULL WHERE prepared IS NOT NULL AND extension_key NOT IN (SELECT value FROM json_each(?1))").bind(JSON.stringify(keys)),
    env.DB.prepare("DELETE FROM extension_schedules WHERE extension_key NOT IN (SELECT value FROM json_each(?1))").bind(JSON.stringify(keys)),
  ]);
  if (keys.length === 0) return;
  const states = await readExtensionStates(env.DB);
  for (const [key, built] of installed) {
    const state = states.get(key) ?? NO_STATE;
    if (standingOf(state, built.verified, built.grants) !== "on" || isPrepared(state, await built.fingerprint(), now)) continue;
    try {
      await openExtension(built, env, now);
    } catch (error) {
      console.error(`[extension ${key}] could not be prepared:`, (error as Error)?.message);
    }
  }
  if ((await dueSchedules(env.DB, now, 1)).length > 0) await env.EVENTS_QUEUE.send({ kind: "schedules" });
}

const nextProblem = (next: unknown): string | null => {
  let text: string | undefined;
  try {
    text = JSON.stringify(next);
  } catch {
    text = undefined;
  }
  if (text === undefined) return "What it returned as next is not JSON";
  return new TextEncoder().encode(text).byteLength > SCHEDULE_LIMITS.nextBytes ? `What it returned as next is larger than ${SCHEDULE_LIMITS.nextBytes} bytes` : null;
};

/** Runs the job waiting longest, and wakes the queue again while more is due. Returns what ran. */
export async function runDueSchedule(env: Env, installed: Installed, options: { now?: () => Date; fetch?: typeof fetch; seconds?: number } = {}): Promise<{ extension: string; name: string; outcome: ScheduleOutcome["kind"] | "closed" } | null> {
  const { now = () => new Date(), fetch: send, seconds = SCHEDULE_LIMITS.seconds } = options;
  const [due] = await dueSchedules(env.DB, now(), 1);
  const claimed = due && (await claimSchedule(env.DB, due, now()));
  if (!claimed) return null;
  const { extension: key, name } = claimed;
  const built = installed.get(key);
  const job = built?.extension.schedules?.[name];
  let outcome: ScheduleOutcome = { kind: "done" };
  let closed = false;
  if (spent(claimed)) outcome = { kind: "failed", error: "Its runs ended before they finished" };
  else if (!built || !job) closed = true;
  else {
    const opened = await openExtension(built, env, now());
    if (!opened.ok && opened.standing === "on") outcome = { kind: "failed", error: opened.problem };
    else if (!opened.ok) closed = true;
    else {
      const result = await inBackground({ built, env, values: opened.values, budget: SCHEDULE_BUDGET, seconds, what: `its job ${name}`, ...(send ? { fetch: send } : {}) }, (ctx) => job.run(Object.freeze({ next: claimed.next }), ctx));
      if (!result.ok) outcome = { kind: "failed", error: result.error };
      else if (result.value && result.value.next !== undefined && result.value.next !== null) {
        const problem = nextProblem(result.value.next);
        outcome = problem ? { kind: "failed", error: problem } : { kind: "more", next: result.value.next };
      }
    }
  }
  await settleSchedule(env.DB, claimed, outcome, now());
  if ((await dueSchedules(env.DB, now(), 1)).length > 0) await env.EVENTS_QUEUE.send({ kind: "schedules" });
  return { extension: key, name, outcome: closed ? "closed" : outcome.kind };
}
