/**
 * Extensions at work with nobody waiting, on real D1 through the store's own
 * event log, drain and schedule: each event reaches the handler with its
 * order, again under the same id after a failure; the platform's deliveries
 * come first and never notice; a job runs once when it is due, carries on
 * where it left off, and is given up on when it always fails.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestD1, type TestD1 } from "@/test-utils/d1";
import { staff } from "@/test-utils/events";
import { TEST_MEDIA_VARS } from "@/test-utils/media";
import * as schema from "@/db/schema";
import { drain, drainAndContinue } from "@/events/drain";
import { extensionKind, EXTENSION_EVENT_BUDGET } from "@/events/consumers/extension";
import type { ConsumerKinds } from "@/events/consumers/kind";
import { DELIVERY_ATTEMPTS_MAX, DELIVERY_LEASE_MS } from "../../../cod-shared/events/deliveries";
import { createOrder, updateOrderStatus } from "../../../cod-shared/queries/orders";
import { SCHEDULE_LEASE_MS, SCHEDULE_PARTS_MAX, claimSchedule, dueSchedules, settleSchedule } from "../../../cod-shared/extensions/schedules";
import { EXTENSION_KIND, decideExtension } from "../../../cod-shared/extensions/state";
import type { ExtensionPassport } from "../../../cod-shared/extensions/passport";
import type { ExtensionContext } from "../../../wocart-extension/src/context";
import type { StoreEvent } from "../../../wocart-extension/src/events";
import { inBackground } from "./background";
import { builtExtension, openExtension, type BuiltExtension } from "./gate";
import type { ServerExtension } from "./slots";
import { runDueSchedule, tendExtensions } from "./schedules";

const words = (text: string) => ({ ar: text, en: text, fr: text });
const minutes = (n: number, from = NOW) => new Date(from.getTime() + n * 60_000);
const NOW = new Date("2026-12-23T07:02:00.000Z");
const TOKEN = "tok_live_1234567890";

const passport: ExtensionPassport = {
  key: "loyalty", name: "Loyalty", version: "1.0.0", publisher: "Test", platform: ">=10.0.0", about: words("Points"), permissions: { view: words("See") },
  scopes: ["orders:update"], hosts: ["api.partner.dz"], secrets: { TOKEN: words("token") }, storage: { points: { indexes: ["order"] } },
};

let d1: TestD1;
let sent: { kind: string }[];
let env: Record<string, unknown>;
let onEvent: (event: StoreEvent<"order.created">, ctx: ExtensionContext) => unknown;
let onConfirmed: ReturnType<typeof vi.fn<(event: unknown) => void>>;
let job: (next: unknown, ctx: ExtensionContext) => unknown;
let order = 0;

const extension: ServerExtension = {
  passport,
  events: { "order.created": (event, ctx) => onEvent(event, ctx), "order.confirmed": (event) => onConfirmed(event) },
  schedules: { "daily-report": { every: "day", at: "09:00", run: (run, ctx) => job(run.next, ctx) as never }, often: { every: "5m", run: () => undefined } },
};
const installed = (built: ServerExtension = extension): ReadonlyMap<string, BuiltExtension> => new Map([[built.passport.key, builtExtension(built)]]);
const kinds = (extra: ConsumerKinds = {}, map = installed()): ConsumerKinds => ({ ...extra, [EXTENSION_KIND]: extensionKind(() => map) });
const run = (now = NOW, extra: ConsumerKinds = {}, map = installed()) => drain(env as never, { kinds: kinds(extra, map), now: () => now });
const all = async <T = Record<string, unknown>>(sql: string, ...values: unknown[]) => (await d1.raw.prepare(sql).bind(...values).all<T>()).results;
const deliveries = () => all<{ state: string; attempts: number; error: string | null }>("SELECT state, attempts, last_error AS error FROM event_deliveries WHERE consumer_id = 'ext_loyalty' ORDER BY event_seq");
const points = async () => (await all<{ id: string }>("SELECT id FROM extension_data WHERE extension_key = 'loyalty' ORDER BY id")).map((row) => row.id);
const on = async (built: ServerExtension = extension, at = minutes(-60)) => {
  const prepared = builtExtension(built);
  await decideExtension(d1.raw, { key: built.passport.key, enabled: true, agreed: prepared.grants, changedBy: "u-owner", at });
  await openExtension(prepared, env as never, at);
};
async function place(at = NOW) {
  const id = `o${(order += 1)}`;
  vi.setSystemTime(at);
  const T = at.toISOString();
  await createOrder(
    d1.db,
    { id, orderNumber: `ORD-${id}`, customerId: "c1", customerName: "Karim", phone: "0551234567", wilayaId: 16, communeId: "c-16-001", address: "12 rue Didouche", price: 2500, deliveryFee: 400, codAmount: 2900, createdAt: T, updatedAt: T },
    [{ id: `${id}-l1`, orderId: id, productId: "robe", productName: "Robe", quantity: 1, pricePerUnit: 2500, lineTotal: 2500, createdAt: T }],
    staff("u-owner", "Bilal"),
  );
  return id;
}

beforeAll(async () => {
  d1 = await createTestD1();
  const T = "2026-01-01T00:00:00.000Z";
  await d1.db.insert(schema.stores).values({ id: "store-1", name: "Boutique Amel", domain: "amel.shop", lang: "ar", createdAt: T, updatedAt: T });
  await d1.db.insert(schema.customers).values({ id: "c1", name: "Karim", phone: "0551234567", wilaya: "Alger", createdAt: T });
  await d1.db.insert(schema.products).values({ id: "robe", name: "Robe", handle: "robe", sku: "ROBE", price: 2500, hasVariants: false, inventory: 500, lowStockThreshold: 1, trackInventory: true, status: "ACTIVE", visibility: true, showInStore: true, createdAt: T, updatedAt: T });
}, 120_000);
afterAll(async () => {
  vi.useRealTimers();
  await d1?.dispose();
});
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  vi.spyOn(console, "error").mockImplementation(() => {});
  for (const table of ["event_delivery_attempts", "event_deliveries", "event_consumers", "business_events", "extension_data", "extension_states", "extension_schedules"]) await d1.raw.prepare(`DELETE FROM ${table}`).run();
  sent = [];
  env = { DB: d1.raw, EXT_LOYALTY__TOKEN: TOKEN, BETTER_AUTH_URL: "https://admin.shop.dz", WORKER_SELF_URL: "https://api.shop.dz", ...TEST_MEDIA_VARS, EVENTS_QUEUE: { send: async (message: { kind: string }) => void sent.push(message) } };
  onEvent = async (event, ctx) => ctx.storage!.collection("points").put(event.id, { order: event.data.order.number });
  onConfirmed = vi.fn();
  job = () => undefined;
});

describe("an event an extension handles", () => {
  it("reaches its handler once, with the order as it was, no member, and the scopes it declares", async () => {
    await on();
    let seen: { event: StoreEvent; member: unknown; scopes: readonly string[] } | null = null;
    onEvent = async (event, ctx) => {
      seen = { event, member: ctx.member, scopes: ctx.scopes };
      await ctx.storage!.collection("points").put(event.id, {});
    };
    const id = await place();
    await run();
    expect(seen).toMatchObject({ event: { type: "order.created", actor: { kind: "staff", name: "Bilal" }, data: { order: { id, number: `ORD-${id}` } } }, member: null, scopes: ["orders:update", "orders:read"] });
    expect(Object.keys(seen!.event).sort()).toEqual(["actor", "data", "id", "occurredAt", "sequence", "type"]);
    expect(await deliveries()).toEqual([{ state: "delivered", attempts: 1, error: null }]);
    await run(minutes(10));
    expect(await points()).toHaveLength(1);
  });

  it("comes again under the same id after a failure, its reason kept with the secret hidden", async () => {
    await on();
    const ids: string[] = [];
    onEvent = (event, ctx) => {
      ids.push(event.id);
      if (ids.length === 1) throw new Error(`refused ${ctx.secret!("TOKEN")}`);
    };
    await place();
    await run();
    expect(await deliveries()).toEqual([{ state: "due", attempts: 1, error: "refused [secret]" }]);
    await run(minutes(4));
    expect(ids).toHaveLength(1);
    await run(minutes(6));
    expect(ids).toHaveLength(2);
    expect(ids[0]).toBe(ids[1]);
    expect((await deliveries())[0]!.state).toBe("delivered");
    expect(JSON.stringify(await all("SELECT * FROM event_delivery_attempts"))).not.toContain(TOKEN);
  });

  it("is not sent to an extension that is off, that nobody turned on, or for what happened while it was off", async () => {
    await place();
    await run();
    expect(await points()).toEqual([]);
    await on();
    await decideExtension(d1.raw, { key: "loyalty", enabled: false, changedBy: "u-owner", at: NOW });
    await place(minutes(1));
    await run(minutes(2));
    await on(extension, minutes(3));
    await run(minutes(4));
    expect(await points()).toEqual([]);
    await place(minutes(5));
    await run(minutes(6));
    expect(await points()).toHaveLength(1);
  });

  it("is not sent late when the extension is turned on again before the store handed the event out", async () => {
    await on();
    await decideExtension(d1.raw, { key: "loyalty", enabled: false, changedBy: "u-owner", at: NOW });
    await place(minutes(1));
    await d1.raw.prepare("UPDATE business_events SET recorded_at = ?1").bind(minutes(1).toISOString()).run();
    await on(extension, minutes(2));
    await run(minutes(3));
    expect(await points()).toEqual([]);
    await place(minutes(4));
    await run(minutes(5));
    expect(await points()).toHaveLength(1);
  });

  it("already on its way is skipped when the extension was turned off meanwhile, or asks for more than was agreed", async () => {
    await on();
    onEvent = () => {
      throw new Error("not now");
    };
    await place();
    await run();
    const more = { ...extension, passport: { ...passport, hosts: ["api.partner.dz", "api.other.dz"] } };
    await run(minutes(6), {}, installed(more));
    expect((await deliveries())[0]).toMatchObject({ state: "skipped" });
    await place(minutes(7));
    await run(minutes(8));
    await decideExtension(d1.raw, { key: "loyalty", enabled: false, changedBy: "u-owner", at: minutes(9) });
    await run(minutes(20));
    expect((await deliveries()).map((delivery) => delivery.state)).toEqual(["skipped", "skipped"]);
  });

  it("never comes back to the extension that caused it, so it cannot answer itself for ever", async () => {
    await on();
    onEvent = async (event, ctx) => {
      expect(await ctx.data!.orders!.setStatus!(event.data.order, "confirmed")).toMatchObject({ ok: true });
    };
    const id = await place();
    await run();
    await run(minutes(1));
    expect(await all("SELECT type, extension_key AS by FROM business_events ORDER BY seq")).toEqual([{ type: "order.created", by: null }, { type: "order.confirmed", by: "loyalty" }]);
    expect(onConfirmed).not.toHaveBeenCalled();
    onEvent = () => undefined;
    const other = await place(minutes(2));
    await updateOrderStatus(d1.db, other, "confirmed", staff("u-owner", "Bilal"), { status: "new", unansweredCalls: 0 });
    await run(minutes(3));
    expect(onConfirmed).toHaveBeenCalledTimes(1);
    expect(id).not.toBe(other);
  });

  it("fails alone when the handler spends too much or calls a host it did not declare", async () => {
    await on();
    onEvent = async (_, ctx) => {
      for (let i = 0; i <= EXTENSION_EVENT_BUDGET.services; i++) await ctx.storage!.collection("points").get(`p${i}`);
    };
    await place();
    await run();
    expect((await deliveries())[0]).toMatchObject({ state: "due", error: `It made more than ${EXTENSION_EVENT_BUDGET.services} trips to the database in one run` });
    onEvent = async (_, ctx) => ctx.fetch!("https://evil.dz/");
    await run(minutes(6));
    expect((await deliveries())[0]!.error).toContain('does not declare the host "evil.dz"');
  });

  it("is given up on after its last attempt, even when no attempt ever got to say how it went", async () => {
    await on();
    onEvent = vi.fn();
    await place();
    await drain(env as never, { kinds: kinds(), now: () => NOW, extensions: false });
    await d1.raw.prepare("UPDATE event_deliveries SET attempts = ?1, next_attempt_at = ?2").bind(DELIVERY_ATTEMPTS_MAX, minutes(0).toISOString()).run();
    await run(new Date(NOW.getTime() + DELIVERY_LEASE_MS));
    expect(onEvent).not.toHaveBeenCalled();
    expect(await deliveries()).toEqual([{ state: "dead", attempts: DELIVERY_ATTEMPTS_MAX, error: "Every Attempt ended before it finished" }]);
  });
});

describe("the platform's own deliveries", () => {
  const own = (order: string[]): ConsumerKinds => ({ webhook: { kind: "webhook", cost: { external: 1, services: 1 }, deliver: async () => (order.push("platform"), { kind: "delivered" as const }) } });
  const hook = () => all("INSERT INTO event_consumers (id, kind, name, enabled, subscription, created_at, updated_at) VALUES ('hook', 'webhook', 'Hook', 1, '[\"*\"]', ?1, ?1)", minutes(-60).toISOString());

  it("all go before any extension runs, though the extension's waited longer", async () => {
    await on();
    const order: string[] = [];
    onEvent = () => {
      order.push("extension");
      throw new Error("broken");
    };
    await place();
    await run();
    order.length = 0;
    await hook();
    await place(minutes(6));
    await place(minutes(6));
    await run(minutes(7), own(order));
    expect(order.slice(0, 2)).toEqual(["platform", "platform"]);
    expect(order.slice(2)).toEqual(["extension", "extension", "extension"]);
    expect((await all("SELECT DISTINCT state FROM event_deliveries WHERE consumer_id = 'hook'"))).toEqual([{ state: "delivered" }]);
  });

  it("are all the schedule's drain sends: extensions' go to the queue, which it wakes", async () => {
    await on();
    onEvent = vi.fn();
    const order: string[] = [];
    await hook();
    await place();
    await drainAndContinue(env as never, { kinds: kinds(own(order)), now: () => NOW, extensions: false });
    expect(order).toEqual(["platform"]);
    expect(onEvent).not.toHaveBeenCalled();
    expect(sent).toEqual([{ kind: "drain" }]);
    await run();
    expect(onEvent).toHaveBeenCalledTimes(1);
    sent = [];
    await drainAndContinue(env as never, { kinds: kinds(own(order)), now: () => minutes(5), extensions: false });
    expect(sent).toEqual([]);
  });
});

describe("the time it is given", () => {
  it("ends its wait, and its calls outside with it", async () => {
    await on();
    const built = builtExtension(extension);
    const opened = await openExtension(built, env as never, NOW);
    if (!opened.ok) throw new Error("closed");
    let aborted = false;
    const send = ((_: unknown, init: RequestInit) =>
      new Promise((_resolve, reject) => {
        init.signal!.addEventListener("abort", () => {
          aborted = true;
          reject(init.signal!.reason);
        });
      })) as unknown as typeof fetch;
    const result = await inBackground({ built, env: env as never, values: opened.values, budget: { external: 5, services: 5 }, seconds: 0.5, what: "a test", fetch: send }, (ctx) => ctx.fetch!("https://api.partner.dz/slow"));
    expect(result).toEqual({ ok: false, error: "It did not finish in 0.5 seconds" });
    expect(aborted).toBe(true);
    aborted = false;
    await inBackground({ built, env: env as never, values: opened.values, budget: { external: 5, services: 5 }, seconds: 0.5, what: "a test", fetch: send }, (ctx) => ctx.fetch!("https://api.partner.dz/slow", { signal: AbortSignal.timeout(60_000) }));
    expect(aborted, "a call with a longer wait of its own").toBe(true);
  });
});

describe("a job", () => {
  const schedule = async (name = "daily-report") => (await all<Record<string, unknown>>("SELECT next_run_at AS next, attempts, lease_until AS lease, resume, last_error AS error FROM extension_schedules WHERE name = ?1", name))[0]!;
  const only: ServerExtension = { ...extension, schedules: { "daily-report": extension.schedules!["daily-report"]! } };
  const go = (now: Date, map = installed(only)) => runDueSchedule(env as never, map, { now: () => now });

  it("waits for its time in Algeria, runs once, and waits for the next day", async () => {
    await on(only);
    expect(await schedule()).toMatchObject({ next: "2026-12-23T08:00:00.000Z" });
    const ran = vi.fn();
    job = ran;
    expect(await go(new Date("2026-12-23T07:59:00.000Z"))).toBeNull();
    const due = new Date("2026-12-23T08:01:00.000Z");
    expect(await go(due)).toEqual({ extension: "loyalty", name: "daily-report", outcome: "done" });
    expect(await go(due)).toBeNull();
    expect(ran).toHaveBeenCalledTimes(1);
    expect(await schedule()).toEqual({ next: "2026-12-24T08:00:00.000Z", attempts: 0, lease: null, resume: null, error: null });
  });

  it("is run by one server at a time, and by another once the first one's time is long past", async () => {
    await on(only);
    const due = new Date("2026-12-23T08:01:00.000Z");
    const one = { extension: "loyalty", name: "daily-report" };
    const claims = await Promise.all([claimSchedule(d1.raw, one, due), claimSchedule(d1.raw, one, due)]);
    expect(claims.filter(Boolean)).toHaveLength(1);
    expect(await go(due)).toBeNull();
    expect((await go(new Date(due.getTime() + SCHEDULE_LEASE_MS)))?.outcome).toBe("done");
  });

  it("is not settled by a server that lost it to another meanwhile", async () => {
    await on(only);
    const due = new Date("2026-12-23T08:01:00.000Z");
    const late = new Date(due.getTime() + SCHEDULE_LEASE_MS);
    const [first] = await dueSchedules(d1.raw, due, 1);
    const lost = (await claimSchedule(d1.raw, first!, due))!;
    const holds = (await claimSchedule(d1.raw, first!, late))!;
    expect(await settleSchedule(d1.raw, lost, { kind: "done" }, late)).toBe(false);
    expect(await schedule()).toMatchObject({ lease: holds.lease, attempts: 2 });
    expect(await settleSchedule(d1.raw, holds, { kind: "done" }, late)).toBe(true);
    expect(await schedule()).toMatchObject({ lease: null, attempts: 0 });
  });

  it("carries on where it left off, waking the queue for each part", async () => {
    await on(only);
    const parts: unknown[] = [];
    job = (next) => {
      parts.push(next);
      return parts.length < 3 ? { next: { after: parts.length } } : undefined;
    };
    const due = new Date("2026-12-23T08:01:00.000Z");
    for (let i = 0; i < 3; i++) await go(due);
    expect(parts).toEqual([null, { after: 1 }, { after: 2 }]);
    expect(sent).toEqual([{ kind: "schedules" }, { kind: "schedules" }]);
    expect(await go(due)).toBeNull();
  });

  it("is tried again after a failure from where it was, then left for its next time with the reason kept", async () => {
    await on(only);
    const seen: unknown[] = [];
    job = (next, ctx) => {
      seen.push(next);
      if (seen.length === 1) return { next: "part-2" };
      throw new Error(`partner said no to ${ctx.secret!("TOKEN")}`);
    };
    let at = new Date("2026-12-23T08:01:00.000Z");
    await go(at);
    for (const wait of [5, 15, 60]) {
      expect((await go(at))?.outcome).toBe("failed");
      expect(await go(minutes(wait - 1, at))).toBeNull();
      at = minutes(wait, at);
    }
    expect((await go(at))?.outcome).toBe("failed");
    expect(seen).toEqual([null, "part-2", "part-2", "part-2", "part-2"]);
    expect(await schedule()).toEqual({ next: "2026-12-24T08:00:00.000Z", attempts: 0, lease: null, resume: null, error: "partner said no to [secret]" });
  });

  it("is given up on when its runs always end before they finish, and when it never stops asking for more", async () => {
    await on(only);
    const ran = vi.fn(() => ({ next: 1 }));
    job = ran;
    const due = new Date("2026-12-23T08:01:00.000Z");
    await d1.raw.prepare("UPDATE extension_schedules SET attempts = 4").run();
    expect((await go(due))?.outcome).toBe("failed");
    expect(ran).not.toHaveBeenCalled();
    expect(await schedule()).toMatchObject({ next: "2026-12-24T08:00:00.000Z", attempts: 0, error: "Its runs ended before they finished" });
    await d1.raw.prepare("UPDATE extension_schedules SET next_run_at = ?1, resume = ?2").bind(due.toISOString(), JSON.stringify({ part: SCHEDULE_PARTS_MAX, next: 1 })).run();
    await go(due);
    expect(await schedule()).toMatchObject({ next: "2026-12-24T08:00:00.000Z", resume: null, error: expect.stringContaining(`${SCHEDULE_PARTS_MAX} times`) });
  });

  it("cannot hand itself more than it may keep, or what is not JSON", async () => {
    await on(only);
    let at = new Date("2026-12-23T08:01:00.000Z");
    for (const [next, problem] of [["x".repeat(5000), "larger than 4096 bytes"], [() => 1, "is not JSON"], [10n, "is not JSON"]] as const) {
      job = () => ({ next });
      await go(at);
      expect((await schedule()).error).toContain(problem);
      at = new Date(String((await schedule()).next));
    }
  });

  it("does not run while its extension is off", async () => {
    await on(only);
    await decideExtension(d1.raw, { key: "loyalty", enabled: false, changedBy: "u-owner", at: NOW });
    const ran = vi.fn();
    job = ran;
    expect((await go(new Date("2026-12-23T08:01:00.000Z")))?.outcome).toBe("closed");
    expect(ran).not.toHaveBeenCalled();
    expect(await schedule()).toMatchObject({ next: "2026-12-24T08:00:00.000Z", error: null });
  });
});

describe("the store's five-minute pass", () => {
  it("prepares what a deploy changed, so events and jobs start without anyone opening the extension", async () => {
    await on({ ...extension, events: undefined, schedules: undefined });
    expect(await all("SELECT id FROM event_consumers")).toEqual([]);
    await tendExtensions(env as never, installed(), NOW);
    expect(await all("SELECT id, kind, enabled, subscription FROM event_consumers")).toEqual([{ id: "ext_loyalty", kind: "extension", enabled: 1, subscription: '["order.confirmed","order.created"]' }]);
    expect((await all("SELECT name FROM extension_schedules ORDER BY name")).map((row) => row.name)).toEqual(["daily-report", "often"]);
    expect(sent).toEqual([]);
    await tendExtensions(env as never, installed(), minutes(5));
    expect(sent).toEqual([{ kind: "schedules" }]);
  });

  it("keeps a job's next time across a deploy that did not change it, and forgets a job no longer there", async () => {
    await on();
    await d1.raw.prepare("UPDATE extension_schedules SET next_run_at = '2027-01-05T08:00:00.000Z' WHERE name = 'daily-report'").run();
    await tendExtensions(env as never, installed({ ...extension, passport: { ...passport, name: "Loyalty Pro" }, schedules: { "daily-report": extension.schedules!["daily-report"]! } }), NOW);
    expect(await all("SELECT name, next_run_at AS next FROM extension_schedules")).toEqual([{ name: "daily-report", next: "2027-01-05T08:00:00.000Z" }]);
    await tendExtensions(env as never, installed({ ...extension, schedules: { "daily-report": { every: "day", at: "10:00", run: () => undefined } } }), NOW);
    expect(await all("SELECT next_run_at AS next FROM extension_schedules")).toEqual([{ next: "2026-12-23T09:00:00.000Z" }]);
  });

  it("forgets an extension the store is no longer built with, keeps its data and other consumers, and starts it afresh when it is back", async () => {
    await on();
    await all("INSERT INTO event_consumers (id, kind, name, enabled, subscription, created_at, updated_at) VALUES ('hook', 'webhook', 'Hook', 1, '[]', ?1, ?1)", NOW.toISOString());
    await tendExtensions(env as never, new Map(), NOW);
    expect(await all("SELECT id, enabled FROM event_consumers ORDER BY id")).toEqual([{ id: "hook", enabled: 1 }]);
    expect(await all("SELECT name FROM extension_schedules")).toEqual([]);
    await tendExtensions(env as never, installed(), minutes(10));
    expect(await all("SELECT enabled, created_at AS since FROM event_consumers WHERE id = 'ext_loyalty'")).toEqual([{ enabled: 1, since: minutes(10).toISOString() }]);
    expect(await all("SELECT name FROM extension_schedules")).toHaveLength(2);
  });

  it("prepares nothing of an extension that is off", async () => {
    await tendExtensions(env as never, installed(), NOW);
    expect(await all("SELECT * FROM extension_states")).toEqual([]);
    expect(await all("SELECT id FROM event_consumers")).toEqual([]);
  });
});
