/**
 * Members' devices in the store's D1 (ADR 0028): turning one on, what it
 * tells, turning it off, and whom each belongs to. A member reaches only
 * their own. The endpoint, its keys and the store's private key leave this
 * module only through `deviceToSend`, for the server that sends.
 */

import { and, asc, eq, inArray, lte, sql, type SQL } from "drizzle-orm";
import type { AppDb } from "../db/client";
import { eventConsumers, pushDevices, pushKeys, stores, userScopes, users } from "../db/schema";
import { insertSelectRow } from "../db/insert-select";
import { DEFAULT_STORE_LOCALE, isStoreLocale, type StoreLocale } from "../i18n/locales";
import { SCOPES } from "../rbac/scopes";
import { TOLD_WITH, type PushMember, type ToldWithScope } from "./audience";
import { PUSH_DEVICES_MAX, PUSH_EVENTS, PUSH_EVENTS_AT_FIRST, PUSH_KIND, fingerprintOf, readPushSettings, type DeviceSubscription, type PushDeviceView, type PushEvent, type PushKeys } from "./model";
import { readSubscription } from "../events/subscription";

/** A device whose browser ended its subscription is forgotten after this long. */
export const GONE_DEVICE_KEPT_MS = 30 * 24 * 60 * 60_000;

const value = (v: string | null) => sql`${v}`;

/** The store's sending key, made by `make` the first time; two requests at once keep one. */
export async function storePushKeys(db: AppDb, make: () => Promise<PushKeys>, now: Date): Promise<PushKeys> {
  const read = () => db.select({ publicKey: pushKeys.publicKey, privateKey: pushKeys.privateKey }).from(pushKeys).get();
  const kept = await read();
  if (kept) return kept;
  await db.insert(pushKeys).values({ id: 1, ...(await make()), createdAt: now.toISOString() }).onConflictDoNothing();
  return (await read())!;
}

export function pushEventsOf(subscription: string): PushEvent[] {
  const patterns = readSubscription(subscription);
  return PUSH_EVENTS.filter((type) => patterns.includes(type));
}

async function devicesWhere(db: AppDb, where: SQL | undefined): Promise<PushDeviceView[]> {
  const rows = await db
    .select({ id: eventConsumers.id, name: eventConsumers.name, enabled: eventConsumers.enabled, subscription: eventConsumers.subscription, endpoint: pushDevices.endpoint, createdAt: pushDevices.createdAt })
    .from(pushDevices)
    .innerJoin(eventConsumers, eq(eventConsumers.id, pushDevices.consumerId))
    .where(where)
    .orderBy(asc(pushDevices.createdAt), asc(eventConsumers.id))
    .all();
  return Promise.all(rows.map(async ({ endpoint, subscription, ...row }) => ({ ...row, events: pushEventsOf(subscription), fingerprint: await fingerprintOf(endpoint) })));
}

export function listDevices(db: AppDb, userId: string): Promise<PushDeviceView[]> {
  return devicesWhere(db, eq(pushDevices.userId, userId));
}

const readDevice = async (db: AppDb, userId: string, id: string) => (await devicesWhere(db, and(eq(pushDevices.userId, userId), eq(pushDevices.consumerId, id))))[0] ?? null;

export interface DeviceDraft {
  subscription: DeviceSubscription;
  name: string;
  language: StoreLocale;
  /** The member's device whose subscription this one takes the place of: its browser replaced it. */
  replaces?: string | undefined;
}

/**
 * Turn a device on for this member, telling `PUSH_EVENTS_AT_FIRST`. One already
 * theirs is turned on again with its new keys and keeps what it tells. One
 * that was another member's is this member's from now on: a browser tells
 * whoever is signed in on it. One that `replaces` a device stays that device.
 * Null when they already have `PUSH_DEVICES_MAX`.
 */
export async function registerDevice(db: AppDb, userId: string, draft: DeviceDraft, now: Date): Promise<PushDeviceView | null> {
  const { endpoint, p256dh, auth } = draft.subscription;
  const id = crypto.randomUUID();
  const at = now.toISOString();
  const settings = JSON.stringify({ language: draft.language });
  const theirs = and(eq(pushDevices.endpoint, endpoint), eq(pushDevices.userId, userId));
  const theirId = db.select({ id: pushDevices.consumerId }).from(pushDevices).where(theirs);
  await db.batch([
    db.delete(pushDevices).where(and(eq(pushDevices.endpoint, endpoint), sql`${pushDevices.userId} <> ${userId}`)),
    ...(draft.replaces
      ? [db.update(pushDevices).set({ endpoint }).where(and(eq(pushDevices.consumerId, draft.replaces), eq(pushDevices.userId, userId), sql`not exists (select 1 from ${pushDevices} other where other.endpoint = ${endpoint})`))]
      : []),
    db.update(eventConsumers).set({ name: draft.name, settings, enabled: true, disabledReason: null, failingSince: null, updatedAt: at }).where(inArray(eventConsumers.id, theirId)),
    db.update(pushDevices).set({ p256dh, auth, updatedAt: at }).where(theirs),
    db.insert(eventConsumers).select(
      db
        .select(
          insertSelectRow(eventConsumers, {
            id: value(id), kind: value(PUSH_KIND), name: value(draft.name), subscription: value(JSON.stringify(PUSH_EVENTS_AT_FIRST)), settings: value(settings), createdAt: value(at), updatedAt: value(at),
          }) as never,
        )
        .from(sql`(select 1)`)
        .where(sql`not exists ${theirId} and (select count(*) from ${pushDevices} where ${pushDevices.userId} = ${userId}) < ${PUSH_DEVICES_MAX}`),
    ),
    db.insert(pushDevices).select(
      db
        .select(insertSelectRow(pushDevices, { consumerId: value(id), userId: value(userId), endpoint: value(endpoint), p256dh: value(p256dh), auth: value(auth), createdAt: value(at), updatedAt: value(at) }) as never)
        .from(eventConsumers)
        .where(eq(eventConsumers.id, id)),
    ),
  ]);
  return (await devicesWhere(db, theirs))[0] ?? null;
}

/** What a device tells from now on. Null when it is not this member's. */
export async function setDeviceEvents(db: AppDb, userId: string, id: string, events: readonly PushEvent[], now: Date): Promise<PushDeviceView | null> {
  const mine = db.select({ id: pushDevices.consumerId }).from(pushDevices).where(and(eq(pushDevices.consumerId, id), eq(pushDevices.userId, userId)));
  await db
    .update(eventConsumers)
    .set({ subscription: JSON.stringify(PUSH_EVENTS.filter((type) => events.includes(type))), updatedAt: now.toISOString() })
    .where(inArray(eventConsumers.id, mine));
  return readDevice(db, userId, id);
}

/** Forget a device, with what was still on its way to it. False when it is not this member's. */
export async function removeDevice(db: AppDb, userId: string, id: string): Promise<boolean> {
  const removed = await db.delete(pushDevices).where(and(eq(pushDevices.consumerId, id), eq(pushDevices.userId, userId))).returning({ id: pushDevices.consumerId });
  return removed.length > 0;
}

/** Forget the devices whose browser ended the subscription long ago. */
export async function pruneGoneDevices(db: AppDb, now: Date): Promise<number> {
  const before = new Date(now.getTime() - GONE_DEVICE_KEPT_MS).toISOString();
  const gone = db.select({ id: eventConsumers.id }).from(eventConsumers).where(and(eq(eventConsumers.kind, PUSH_KIND), eq(eventConsumers.enabled, false), lte(eventConsumers.failingSince, before)));
  return (await db.delete(pushDevices).where(inArray(pushDevices.consumerId, gone)).returning({ id: pushDevices.consumerId })).length;
}

export interface DeviceToSend {
  userId: string;
  active: boolean;
  subscription: DeviceSubscription;
  keys: PushKeys;
  writesIn: StoreLocale;
}

/** All it takes to send to a device, secrets included; null when it was turned off, or the store has no key. */
export async function deviceToSend(db: AppDb, consumerId: string): Promise<DeviceToSend | null> {
  const row = await db
    .select({
      userId: pushDevices.userId,
      status: users.status,
      endpoint: pushDevices.endpoint,
      p256dh: pushDevices.p256dh,
      auth: pushDevices.auth,
      settings: eventConsumers.settings,
      publicKey: pushKeys.publicKey,
      privateKey: pushKeys.privateKey,
      primary: sql<string | null>`(select ${stores.lang} from ${stores} limit 1)`.as("primary_language"),
    })
    .from(pushDevices)
    .innerJoin(eventConsumers, eq(eventConsumers.id, pushDevices.consumerId))
    .innerJoin(users, eq(users.id, pushDevices.userId))
    .innerJoin(pushKeys, eq(pushKeys.id, 1))
    .where(eq(pushDevices.consumerId, consumerId))
    .get();
  if (!row) return null;
  return {
    userId: row.userId,
    active: row.status === "active",
    subscription: { endpoint: row.endpoint, p256dh: row.p256dh, auth: row.auth },
    keys: { publicKey: row.publicKey, privateKey: row.privateKey },
    writesIn: readPushSettings(row.settings).language ?? (isStoreLocale(row.primary) ? row.primary : DEFAULT_STORE_LOCALE),
  };
}

/** Whose each device is, by its Consumer's id, with what they may see: what `isTold` needs. */
export async function pushMembers(db: AppDb): Promise<Map<string, PushMember>> {
  const holds = (scope: string) => sql`exists (select 1 from ${userScopes} where ${userScopes.userId} = ${users.id} and ${userScopes.scope} = ${scope})`;
  const everything = sql`(${users.role} = 'admin' or ${holds(SCOPES.ALL)})`;
  const kinds = Object.entries(TOLD_WITH) as [ToldWithScope, string][];
  const reads = kinds.map(([type, scope]) => sql`case when ${everything} or ${holds(scope)} then ${type} end`);
  const rows = await db
    .select({
      consumerId: pushDevices.consumerId,
      id: users.id,
      status: users.status,
      sees: sql<PushMember["sees"]>`case when ${everything} or ${holds(SCOPES.ORDERS_READ)} then 'all' when ${holds(SCOPES.ORDERS_READ_ASSIGNED)} then 'assigned' else 'none' end`.as("sees"),
      reads: sql<string>`json_array(${sql.join(reads, sql`, `)})`.as("reads"),
    })
    .from(pushDevices)
    .innerJoin(users, eq(users.id, pushDevices.userId))
    .all();
  return new Map(rows.map((row) => [row.consumerId, { id: row.id, active: row.status === "active", sees: row.sees, reads: kinds.map(([type]) => type).filter((type) => (JSON.parse(row.reads) as unknown[]).includes(type)) }]));
}
