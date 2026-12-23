/**
 * The delivery ledger (ADR 0017): Business Events fanned out into one
 * Delivery per Consumer that asked for them, each claimed, attempted and
 * settled here, in the store's D1. Every write is guarded so two drains at
 * once, or the same wake delivered twice, change nothing twice.
 */

import { and, asc, between, eq, gte, inArray, isNull, lte, ne, sql } from "drizzle-orm";
import type { AppDb } from "../db/client";
import { businessEvents, eventConsumers, eventDeliveries, eventDeliveryAttempts } from "../db/schema";
import { insertSelectRow } from "../db/insert-select";
import { retrySchedule } from "../lib/retry-schedule";
import { EVENT_TYPES } from "./catalogue";
import type { AttemptOutcomeKind, ConsumerDisabledReason, DeliveryState } from "./deliveries-model";
import { toBusinessEvent, type BusinessEvent } from "./log";
import { readSubscription, subscribesTo } from "./subscription";
import { isTold } from "../push/audience";
import { pushEventsOf, pushMembers } from "../push/devices";
import { PUSH_KIND, isPushEvent } from "../push/model";
import { EXTENSION_KIND, extensionConsumerId } from "../extensions/state";

type BatchStatement = Parameters<AppDb["batch"]>[0][number];

/** Waits after each failed Attempt (minutes): eight Attempts over about three days, then a Dead Delivery. */
export const DELIVERY_RETRIES = retrySchedule([5, 30, 120, 360, 720, 1440, 1440]);
/** The most Attempts a Delivery gets, the first one counted. */
export const DELIVERY_ATTEMPTS_MAX = 8;
/** How long a claim holds before another drain may take the Delivery. */
export const DELIVERY_LEASE_MS = 5 * 60_000;
/** A Consumer whose every Attempt has failed this long stops receiving. */
export const FAILING_DISABLES_AFTER_MS = 3 * 24 * 60 * 60_000;
/** Settled Deliveries are kept this long; Dead ones stay with their event. */
export const SETTLED_KEPT_MS = 30 * 24 * 60 * 60_000;
/** Business Events are kept this long, once nothing is still on its way. */
export const EVENTS_KEPT_MS = 90 * 24 * 60 * 60_000;
/** The most events one Replay may span; a longer range is replayed in parts. */
export const REPLAY_MAX_EVENTS = 1000;
/** The most of a Consumer's answer an Attempt keeps. */
const EXCERPT_CHARS = 1000;

const changes = (result: unknown) => (result as { meta?: { changes?: number } }).meta?.changes ?? 0;
const before = (now: Date, ms: number) => new Date(now.getTime() - ms).toISOString();

export type ConsumerRow = typeof eventConsumers.$inferSelect;

export interface ClaimedDelivery {
  id: string;
  /** This Attempt's number, counting from 1. */
  attempt: number;
  event: BusinessEvent;
  consumer: ConsumerRow;
}

export type AttemptOutcome =
  | { kind: "delivered"; httpStatus?: number; response?: string }
  | { kind: "skipped"; reason: string }
  | { kind: "retry"; error: string; httpStatus?: number; response?: string; retryAfterSeconds?: number }
  | { kind: "reject"; error: string; httpStatus?: number; response?: string; stopsConsumer?: ConsumerStop };

/** Why a refusal stops its Consumer at once: the endpoint is gone, or the Telegram chat blocked the bot. */
export type ConsumerStop = Extract<ConsumerDisabledReason, "gone" | "bot_blocked">;

/**
 * Create the Deliveries of up to `limit` events waiting to be fanned out:
 * one for each enabled Consumer subscribed to the event's type that existed
 * when the event was recorded. A member's device gets one only for what
 * concerns them (`push/audience.ts`), and an extension none for a change it
 * made itself, so its handler can never answer itself in a loop. Returns how many events were fanned out.
 */
export async function fanOut(db: AppDb, now: Date, limit: number): Promise<number> {
  const pending = await db
    .select({
      seq: businessEvents.seq,
      type: businessEvents.type,
      recordedAt: businessEvents.recordedAt,
      actorId: businessEvents.actorId,
      extensionKey: businessEvents.extensionKey,
      assigneeId: sql<string | null>`coalesce(json_extract(${businessEvents.data}, '$.assignee.id'), json_extract(${businessEvents.data}, '$.order.assignee.id'))`.as("assignee_id"),
    })
    .from(businessEvents)
    .where(isNull(businessEvents.fannedOutAt))
    .orderBy(asc(businessEvents.seq))
    .limit(limit)
    .all();
  if (pending.length === 0) return 0;

  const at = now.toISOString();
  const consumers = (await db.select().from(eventConsumers).where(eq(eventConsumers.enabled, true)).all()).map((consumer) => ({
    ...consumer,
    patterns: readSubscription(consumer.subscription),
  }));
  const members = consumers.some((consumer) => consumer.kind === PUSH_KIND) && pending.some((event) => isPushEvent(event.type)) ? await pushMembers(db) : null;
  const concerns = (consumer: (typeof consumers)[number], event: (typeof pending)[number]) => {
    if (event.extensionKey !== null && consumer.id === extensionConsumerId(event.extensionKey)) return false;
    if (consumer.kind !== PUSH_KIND) return true;
    const member = members?.get(consumer.id);
    return member !== undefined && isTold(member, pushEventsOf(consumer.subscription), event);
  };
  const statements: BatchStatement[] = [];
  for (const event of pending) {
    for (const consumer of consumers) {
      if (consumer.createdAt > event.recordedAt || !subscribesTo(consumer.patterns, event.type) || !concerns(consumer, event)) continue;
      statements.push(
        db
          .insert(eventDeliveries)
          .values({ id: crypto.randomUUID(), eventSeq: event.seq, consumerId: consumer.id, state: "due", attempts: 0, nextAttemptAt: at, createdAt: at })
          .onConflictDoNothing(),
      );
    }
  }
  statements.push(
    db
      .update(businessEvents)
      .set({ fannedOutAt: at })
      .where(and(inArray(businessEvents.seq, pending.map((e) => e.seq)), isNull(businessEvents.fannedOutAt))),
  );
  await db.batch(statements as [BatchStatement, ...BatchStatement[]]);
  return pending.length;
}

/** The Deliveries due now, the longest waiting first: the platform's own, or extensions'. */
export async function dueDeliveries(db: AppDb, now: Date, limit: number, whose: "platform" | "extensions"): Promise<{ id: string; attempts: number }[]> {
  return db
    .select({ id: eventDeliveries.id, attempts: eventDeliveries.attempts })
    .from(eventDeliveries)
    .innerJoin(eventConsumers, eq(eventConsumers.id, eventDeliveries.consumerId))
    .where(and(eq(eventDeliveries.state, "due"), lte(eventDeliveries.nextAttemptAt, now.toISOString()), (whose === "extensions" ? eq : ne)(eventConsumers.kind, EXTENSION_KIND)))
    .orderBy(asc(eventDeliveries.nextAttemptAt))
    .limit(limit)
    .all();
}

/**
 * Give up on a due Delivery whose every Attempt was started and none
 * recorded: each time the invocation ended before it could say how it went.
 * Without this it would be tried for ever.
 */
export async function buryDelivery(db: AppDb, id: string, now: Date): Promise<boolean> {
  const buried = await db
    .update(eventDeliveries)
    .set({ state: "dead", nextAttemptAt: null, lastError: "Every Attempt ended before it finished", settledAt: now.toISOString() })
    .where(and(eq(eventDeliveries.id, id), eq(eventDeliveries.state, "due"), gte(eventDeliveries.attempts, DELIVERY_ATTEMPTS_MAX), lte(eventDeliveries.nextAttemptAt, now.toISOString())))
    .returning({ id: eventDeliveries.id });
  return buried.length > 0;
}

/**
 * Take a due Delivery for an Attempt: counts the Attempt and holds the
 * Delivery for `DELIVERY_LEASE_MS`. Null when it is not due, or another drain
 * holds it. Two trips to D1: the claim, then its event and Consumer — read
 * apart from the claim because a batch returns rows keyed by column name, and
 * these three tables share column names.
 */
export async function claimDelivery(db: AppDb, id: string, now: Date): Promise<ClaimedDelivery | null> {
  const [claimed] = await db
    .update(eventDeliveries)
    .set({ attempts: sql`${eventDeliveries.attempts} + 1`, nextAttemptAt: new Date(now.getTime() + DELIVERY_LEASE_MS).toISOString() })
    .where(and(eq(eventDeliveries.id, id), eq(eventDeliveries.state, "due"), lte(eventDeliveries.nextAttemptAt, now.toISOString())))
    .returning({ attempts: eventDeliveries.attempts });
  if (!claimed) return null;
  const row = await db
    .select({ event: businessEvents, consumer: eventConsumers })
    .from(eventDeliveries)
    .innerJoin(businessEvents, eq(businessEvents.seq, eventDeliveries.eventSeq))
    .innerJoin(eventConsumers, eq(eventConsumers.id, eventDeliveries.consumerId))
    .where(eq(eventDeliveries.id, id))
    .get();
  if (!row) return null;
  return { id, attempt: claimed.attempts, consumer: row.consumer, event: toBusinessEvent(row.event) };
}

/** A version 4 UUID drawn by SQLite, one per row an `INSERT … SELECT` writes. */
const uuidSql = sql`lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6)))`;

/**
 * Deliver again, on the merchant's word: a settled Delivery (delivered,
 * skipped or dead) becomes due now, its Attempts starting over and its
 * history kept. One still due is already on its way and is left as it is.
 * Over a Sequence range (a Replay), an event the Consumer subscribes to that
 * never had a Delivery to it — recorded while it was disabled, or before it
 * existed — gets one. The caller checks the Consumer is enabled.
 */
export async function reopenDeliveries(
  db: AppDb,
  consumer: ConsumerRow,
  scope: { deliveryId: string } | { fromSequence: number; toSequence: number },
  now: Date,
): Promise<{ reopened: number; created: number }> {
  const at = now.toISOString();
  const reopen = { state: "due" as const, attempts: 0, nextAttemptAt: at, lastError: null, settledAt: null };
  const settled = and(eq(eventDeliveries.consumerId, consumer.id), ne(eventDeliveries.state, "due"));
  if ("deliveryId" in scope) {
    const reopened = await db.update(eventDeliveries).set(reopen).where(and(settled, eq(eventDeliveries.id, scope.deliveryId))).returning({ id: eventDeliveries.id });
    return { reopened: reopened.length, created: 0 };
  }

  const { fromSequence, toSequence } = scope;
  if (!(Number.isInteger(fromSequence) && Number.isInteger(toSequence) && fromSequence <= toSequence && toSequence - fromSequence < REPLAY_MAX_EVENTS)) {
    throw new Error(`A Replay spans 1 to ${REPLAY_MAX_EVENTS} Sequences, from the first to the last`);
  }
  const types = EVENT_TYPES.filter((type) => subscribesTo(readSubscription(consumer.subscription), type));
  if (types.length === 0) return { reopened: 0, created: 0 };
  const inRange = and(between(businessEvents.seq, fromSequence, toSequence), inArray(businessEvents.type, types));
  const [reopened, created] = await db.batch([
    db
      .update(eventDeliveries)
      .set(reopen)
      .where(and(settled, inArray(eventDeliveries.eventSeq, db.select({ seq: businessEvents.seq }).from(businessEvents).where(inRange))))
      .returning({ id: eventDeliveries.id }),
    db
      .insert(eventDeliveries)
      .select(
        db
          .select(insertSelectRow(eventDeliveries, { id: uuidSql, eventSeq: businessEvents.seq, consumerId: sql`${consumer.id}`, state: sql`'due'`, attempts: sql`0`, nextAttemptAt: sql`${at}`, createdAt: sql`${at}` }) as never)
          .from(businessEvents)
          .where(inRange),
      )
      .onConflictDoNothing()
      .returning({ id: eventDeliveries.id }),
  ]);
  return { reopened: reopened.length, created: created.length };
}

/**
 * Record an Attempt and what it settles: delivered, skipped, due again after
 * its wait (no sooner than a Retry-After asked), or dead once the Attempts
 * are spent or the Consumer refused it for good. A failure marks the
 * Consumer failing, and a delivery ends its failing streak; one failing for
 * `FAILING_DISABLES_AFTER_MS` is disabled, and one whose refusal stops it —
 * its endpoint is gone, its Telegram chat blocked the bot — is disabled at
 * once.
 * Applies only while this Attempt still holds the Delivery. Returns the
 * Delivery's state, or null when another drain took it meanwhile.
 */
export async function settleDelivery(
  db: AppDb,
  claimed: ClaimedDelivery,
  outcome: AttemptOutcome,
  timing: { startedAt: Date; finishedAt: Date },
): Promise<DeliveryState | null> {
  const at = timing.finishedAt.toISOString();
  const failed = outcome.kind === "retry" || outcome.kind === "reject";
  let state: DeliveryState;
  let nextAttemptAt: string | null = null;
  if (outcome.kind === "delivered") state = "delivered";
  else if (outcome.kind === "skipped") state = "skipped";
  else if (outcome.kind === "reject") state = "dead";
  else {
    const scheduled = DELIVERY_RETRIES.nextAttemptAfter(claimed.attempt, timing.finishedAt);
    const asked = outcome.retryAfterSeconds ? new Date(timing.finishedAt.getTime() + outcome.retryAfterSeconds * 1000).toISOString() : null;
    nextAttemptAt = scheduled && asked && asked > scheduled ? asked : scheduled;
    state = nextAttemptAt ? "due" : "dead";
  }

  const stillOurs = and(eq(eventDeliveries.id, claimed.id), eq(eventDeliveries.state, "due"), eq(eventDeliveries.attempts, claimed.attempt));
  const holds = sql`exists (select 1 from ${eventDeliveries} where ${eventDeliveries.id} = ${claimed.id} and ${eventDeliveries.state} = 'due' and ${eventDeliveries.attempts} = ${claimed.attempt})`;
  const outcomeKind: AttemptOutcomeKind = outcome.kind;
  const failingSince = sql`coalesce(${eventConsumers.failingSince}, ${at})`;
  const failedTooLong = sql`${eventConsumers.failingSince} is not null and ${eventConsumers.failingSince} <= ${before(timing.finishedAt, FAILING_DISABLES_AFTER_MS)}`;
  // A Skipped Delivery never reached the Consumer, so it says nothing about whether it works.
  const consumerChange =
    outcome.kind === "delivered"
      ? { failingSince: null }
      : outcome.kind === "skipped"
        ? null
        : outcome.kind === "reject" && outcome.stopsConsumer
          ? { failingSince, enabled: false, disabledReason: outcome.stopsConsumer }
          : {
              failingSince,
              enabled: sql`case when ${failedTooLong} then 0 else ${eventConsumers.enabled} end`,
              disabledReason: sql`case when ${failedTooLong} then 'failing' else ${eventConsumers.disabledReason} end`,
            };
  const statements: BatchStatement[] = [
    db.insert(eventDeliveryAttempts).select(
      db
        .select({
          id: sql`${crypto.randomUUID()}`.as("id"),
          deliveryId: sql`${claimed.id}`.as("delivery_id"),
          attempt: sql`${claimed.attempt}`.as("attempt"),
          attemptedAt: sql`${timing.startedAt.toISOString()}`.as("attempted_at"),
          durationMs: sql`${Math.max(0, timing.finishedAt.getTime() - timing.startedAt.getTime())}`.as("duration_ms"),
          outcome: sql`${outcomeKind}`.as("outcome"),
          httpStatus: sql`${"httpStatus" in outcome ? (outcome.httpStatus ?? null) : null}`.as("http_status"),
          responseExcerpt: sql`${"response" in outcome && outcome.response ? outcome.response.slice(0, EXCERPT_CHARS) : null}`.as("response_excerpt"),
          error: sql`${outcome.kind === "skipped" ? outcome.reason : failed ? (outcome as { error: string }).error : null}`.as("error"),
        })
        .from(sql`(select 1)`)
        .where(holds),
    ),
    ...(consumerChange ? [db.update(eventConsumers).set(consumerChange).where(and(eq(eventConsumers.id, claimed.consumer.id), holds))] : []),
    db
      .update(eventDeliveries)
      .set({
        state,
        nextAttemptAt,
        lastError: failed ? (outcome as { error: string }).error.slice(0, EXCERPT_CHARS) : null,
        settledAt: state === "due" ? null : at,
      })
      .where(stillOurs),
  ];
  const results = await db.batch(statements as [BatchStatement, ...BatchStatement[]]);
  return changes(results.at(-1)) > 0 ? state : null;
}

/**
 * Keep the log bounded: settled Deliveries after `SETTLED_KEPT_MS`, and
 * Business Events after `EVENTS_KEPT_MS` once nothing of theirs is still due
 * (their Dead Deliveries go with them). Returns what was removed.
 */
export async function pruneEventLog(db: AppDb, now: Date): Promise<{ deliveries: number; events: number }> {
  // Counted from what each delete returns: D1's change count includes the rows its foreign keys cascade to.
  const [deliveries, events] = await db.batch([
    db
      .delete(eventDeliveries)
      .where(and(inArray(eventDeliveries.state, ["delivered", "skipped"]), lte(eventDeliveries.settledAt, before(now, SETTLED_KEPT_MS))))
      .returning({ id: eventDeliveries.id }),
    db
      .delete(businessEvents)
      .where(
        and(
          lte(businessEvents.recordedAt, before(now, EVENTS_KEPT_MS)),
          sql`${businessEvents.fannedOutAt} is not null`,
          sql`not exists (select 1 from ${eventDeliveries} where ${eventDeliveries.eventSeq} = ${businessEvents.seq} and ${eventDeliveries.state} = 'due')`,
        ),
      )
      .returning({ seq: businessEvents.seq }),
  ]);
  return { deliveries: deliveries.length, events: events.length };
}
