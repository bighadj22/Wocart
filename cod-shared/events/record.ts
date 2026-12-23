/**
 * Recording a Business Event (ADR 0016). A writer adds this statement to the
 * batch that makes its change, guarded by the same claim, so the event is
 * written exactly when the change commits: never for a change that lost its
 * race, never missing from one that happened.
 */

import { sql, type SQL } from "drizzle-orm";
import type { AppDb } from "../db/client";
import { insertSelectRow } from "../db/insert-select";
import { businessEvents } from "../db/schema";
import { EVENT_CATALOGUE, type BusinessEventDraft } from "./catalogue";
import { SqlJson } from "./snapshots";

/** Stored for an event about no order: the column takes no null, and Deliveries reference the table, so it is never rebuilt. */
export const NO_ORDER = "";

type BatchStatement = Parameters<AppDb["batch"]>[0][number];

/** A random UUID made by D1, one for each row a statement writes. */
const UUID = sql`lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', 1 + (random() & 3), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6)))`;

/**
 * The statement that records `event`. With `when`, it writes only while that
 * condition holds as the batch runs — pass the writer's own claim.
 */
export function recordEvent(db: AppDb, event: BusinessEventDraft, when?: SQL): BatchStatement {
  return insertEvents(db, event, sql`${crypto.randomUUID()}`, sql`(select 1)`, when ?? sql`1`);
}

/** The statement that records `event` once for each row of `from` that `when` holds for; the event reads what differs from the row. */
export function recordEventForEach(db: AppDb, event: BusinessEventDraft, from: SQL, when: SQL): BatchStatement {
  return insertEvents(db, event, UUID, from, when);
}

function insertEvents(db: AppDb, event: BusinessEventDraft, id: SQL, from: SQL, when: SQL): BatchStatement {
  const { subject, version } = EVENT_CATALOGUE[event.type];
  return db.insert(businessEvents).select(
    db
      .select(
        insertSelectRow(businessEvents, {
          id,
          type: sql`${event.type}`,
          version: sql`${version}`,
          subjectType: sql`${subject}`,
          subjectId: sql`${event.subjectId}`,
          orderId: sql`${event.orderId ?? NO_ORDER}`,
          actorKind: sql`${event.actor.kind}`,
          actorId: sql`${event.actor.id}`,
          actorName: sql`${event.actor.name}`,
          origin: sql`${event.origin}`,
          occurredAt: sql`${event.occurredAt}`,
          // D1's clock as the row is written, so Recorded At never runs backwards against the Sequence.
          recordedAt: sql`strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`,
          data: dataSql(event.data),
          extensionKey: sql`${event.extension ?? null}`,
        }) as never,
      )
      .from(from)
      .where(when),
  );
}

/** The data as one JSON value: plain parts as written, snapshots as D1 builds them. */
function dataSql(data: BusinessEventDraft["data"]): SQL {
  const fields = Object.entries(data).map(([key, part]) => sql`${key}, json(${part instanceof SqlJson ? part.sql : JSON.stringify(part)})`);
  return sql`json_object(${sql.join(fields, sql`, `)})`;
}
