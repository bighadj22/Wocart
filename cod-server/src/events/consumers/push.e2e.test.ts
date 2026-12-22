/**
 * Members' devices through the real fan-out, drain and Consumer Kinds on one
 * D1, with the push services answered at the network edge: who gets a
 * Delivery, what the browser reads, and what each answer does.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { asc, eq } from "drizzle-orm";
import { createTestD1, type TestD1 } from "@/test-utils/d1";
import { sampleOrder, sampleShipment } from "@/test-utils/events";
import { openMessage, testBrowser, type TestBrowser } from "@/test-utils/push";
import * as schema from "@/db/schema";
import type { Env } from "@/types";
import { newPushKeys } from "@/lib/web-push";
import { drain } from "@/events/drain";
import { recordEvent } from "../../../../cod-shared/events/record";
import { PUSH_EVENTS } from "../../../../cod-shared/push/model";
import { exampleEvent } from "../examples";
import { GONE_DEVICE_KEPT_MS, pruneGoneDevices, registerDevice, setDeviceEvents, storePushKeys } from "../../../../cod-shared/push/devices";
import { push, pushContact } from "./push";

const T0 = new Date("2026-12-22T10:00:00.000Z");
const at = (minutes: number) => new Date(T0.getTime() + minutes * 60_000);
const OLD = new Date("2026-01-01T00:00:00.000Z");
const DASHBOARD = "https://app.acme.dz";

let d1: TestD1;
let answer: () => Response | Promise<Response>;
let sent: Array<{ url: string; init: RequestInit }>;
const browsers = new Map<string, TestBrowser>();

beforeAll(async () => {
  d1 = await createTestD1();
}, 120_000);
afterAll(async () => d1?.dispose());

const user = (id: string, role: "admin" | "staff" = "staff", status: "active" | "inactive" = "active") => ({ id, name: id, email: `${id}@acme.dz`, role, status });

beforeEach(async () => {
  for (const table of [schema.pushDevices, schema.pushKeys, schema.eventDeliveryAttempts, schema.eventDeliveries, schema.eventConsumers, schema.businessEvents, schema.userScopes, schema.users, schema.stores]) await d1.db.delete(table);
  await d1.db.insert(schema.stores).values({ id: "s1", name: "Store", lang: "ar", createdAt: OLD.toISOString(), updatedAt: OLD.toISOString() });
  await d1.db.insert(schema.users).values([user("owner", "admin"), user("manager"), user("agent"), user("other"), user("stock"), user("left", "admin", "inactive")]);
  const scope = (userId: string, name: string) => ({ id: `${userId}-${name}`, userId, scope: name, grantedAt: OLD.toISOString() });
  await d1.db.insert(schema.userScopes).values([scope("manager", "orders:read"), scope("agent", "orders:read_assigned"), scope("other", "orders:read_assigned"), scope("stock", "products:read"), scope("manager", "reviews:read"), scope("other", "abandoned_orders:read")]);
  await storePushKeys(d1.db, newPushKeys, OLD);
  browsers.clear();
  sent = [];
  answer = () => new Response(null, { status: 201 });
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => (sent.push({ url, init }), answer()));
});
afterEach(() => vi.unstubAllGlobals());

async function device(userId: string, language: "ar" | "fr" | "en" = "en", now = OLD) {
  const browser = await testBrowser(`https://push.example.org/${userId}/${browsers.size}`);
  browsers.set(browser.subscription.endpoint, browser);
  return (await registerDevice(d1.db, userId, { subscription: browser.subscription, name: "Chrome", language }, now))!;
}
const everyone = async () => {
  for (const id of ["owner", "manager", "agent", "other", "stock", "left"]) await device(id);
};
const toldTo = () => sent.map(({ url }) => url.split("/")[3]).sort();
const read = ({ url, init }: (typeof sent)[number]) => openMessage(browsers.get(url)!, init.body as Uint8Array).then((text) => JSON.parse(text));

const order = (assignee: string | null) => ({ ...sampleOrder, id: "o1", number: "1024", assignee: assignee ? { id: assignee, name: assignee } : null });
const shopper = { actor: { kind: "shopper", id: null, name: null }, origin: "storefront" } as const;
const by = (id: string) => ({ actor: { kind: "staff", id, name: id }, origin: "dashboard" }) as const;
const base = { subjectId: "o1", orderId: "o1", occurredAt: T0.toISOString() };
const created = (assignee: string | null = null, author: typeof shopper | ReturnType<typeof by> = shopper) =>
  d1.db.batch([recordEvent(d1.db, { type: "order.created", ...base, ...author, data: { order: order(assignee) } })]);
const assigned = (to: string, author: typeof shopper | ReturnType<typeof by> = shopper) =>
  d1.db.batch([recordEvent(d1.db, { type: "order.assigned", ...base, ...author, data: { order: order(to), assignee: { id: to, name: to }, previousAssignee: null, way: "automatic" } })]);
const callBack = (assignee: string | null) =>
  d1.db.batch([recordEvent(d1.db, { type: "order.callback_due", ...base, ...shopper, data: { order: order(assignee), at: T0.toISOString() } })]);

const failed = (assignee: string | null) =>
  d1.db.batch([recordEvent(d1.db, { type: "shipment.delivery_failed", subjectId: "s1", orderId: "o1", occurredAt: T0.toISOString(), actor: { kind: "carrier", id: "dc", name: "Yalidine" }, origin: "carrier_webhook", data: { shipment: sampleShipment, order: order(assignee), reason: null, attempt: 1 } })]);
const reviewed = () => d1.db.batch([recordEvent(d1.db, { type: "review.submitted", subjectId: "r1", orderId: "o1", occurredAt: T0.toISOString(), ...shopper, data: exampleEvent("review.submitted").data })]);
const lowStock = (author: typeof shopper | ReturnType<typeof by> = shopper) => d1.db.batch([recordEvent(d1.db, { type: "stock.low", subjectId: "p1", orderId: "o1", occurredAt: T0.toISOString(), ...author, data: exampleEvent("stock.low").data })]);
const checkoutLeft = () => d1.db.batch([recordEvent(d1.db, { type: "checkout.abandoned", subjectId: "a1", orderId: null, occurredAt: T0.toISOString(), actor: { kind: "system", id: null, name: null }, origin: "schedule", data: exampleEvent("checkout.abandoned").data })]);

const run = (now: Date) => drain({ DB: d1.raw, BETTER_AUTH_URL: DASHBOARD, EVENTS_QUEUE: { send: async () => {} } } as unknown as Env, { now: () => now });
const deliveries = () => d1.db.select().from(schema.eventDeliveries).orderBy(asc(schema.eventDeliveries.createdAt)).all();
const consumer = async (id: string) => d1.db.select().from(schema.eventConsumers).where(eq(schema.eventConsumers.id, id)).get();

describe("who is told", () => {
  it("a new order: those who see every order, and no Delivery is written for anyone else", async () => {
    await everyone();
    await created();
    await run(T0);
    expect(toldTo()).toEqual(["manager", "owner"]);
    expect(await deliveries()).toHaveLength(2);
  });

  it("an order given to a member as it comes in: them as theirs, and each person once", async () => {
    await everyone();
    await created("agent");
    await assigned("agent");
    await run(T0);
    expect(toldTo()).toEqual(["agent", "manager", "owner"]);
    expect(await deliveries()).toHaveLength(3);
  });

  it("a customer to call back: whoever has the order; with nobody, those who see every order", async () => {
    await everyone();
    await callBack("agent");
    await run(T0);
    expect(toldTo()).toEqual(["agent"]);
    sent = [];
    await callBack(null);
    await run(T0);
    expect(toldTo()).toEqual(["manager", "owner"]);
  });

  it("a failed delivery: whoever has the order, and those who see every order", async () => {
    await everyone();
    await failed("agent");
    await run(T0);
    expect(toldTo()).toEqual(["agent", "manager", "owner"]);
  });

  it("a review, low stock and a checkout left: those with the permission to read it, even with no order to see", async () => {
    await everyone();
    for (const id of (await d1.db.select().from(schema.eventConsumers)).map((row) => row.id)) await d1.db.update(schema.eventConsumers).set({ subscription: JSON.stringify(PUSH_EVENTS) }).where(eq(schema.eventConsumers.id, id));
    await reviewed();
    await run(T0);
    expect(toldTo()).toEqual(["manager", "owner"]);
    sent = [];
    await lowStock(by("owner"));
    await run(T0);
    expect(toldTo()).toEqual(["owner", "stock"]);
    sent = [];
    await checkoutLeft();
    await run(T0);
    expect(toldTo()).toEqual(["other", "owner"]);
  });

  it("a member holding every permission without being an admin is told as one", async () => {
    await d1.db.insert(schema.userScopes).values({ id: "left-all", userId: "left", scope: "*", grantedAt: OLD.toISOString() });
    await d1.db.update(schema.users).set({ role: "staff", status: "active" }).where(eq(schema.users.id, "left"));
    await device("left");
    await created();
    await lowStock();
    await run(T0);
    expect(toldTo()).toEqual(["left", "left"]);
  });

  it("no checkout left, until the device is set to tell it", async () => {
    await device("owner");
    await checkoutLeft();
    await run(T0);
    expect(sent).toEqual([]);
  });

  it("never the member who did it", async () => {
    await everyone();
    await created(null, by("manager"));
    await run(T0);
    expect(toldTo()).toEqual(["owner"]);
  });

  it("each of a member's devices, by what each was set to tell", async () => {
    const phone = await device("owner");
    const laptop = await device("owner");
    await setDeviceEvents(d1.db, "owner", laptop.id, ["order.callback_due"], OLD);
    await created();
    await run(T0);
    expect((await deliveries()).map((row) => row.consumerId)).toEqual([phone.id]);
  });

  it("no member turned off, or whose permission was taken away, between two orders", async () => {
    await device("manager");
    await device("owner");
    await d1.db.delete(schema.userScopes);
    await d1.db.update(schema.users).set({ status: "inactive" }).where(eq(schema.users.id, "owner"));
    await created();
    await run(T0);
    expect(sent).toEqual([]);
    expect(await deliveries()).toEqual([]);
  });

  it("nor one turned off while a notification waits to be tried again", async () => {
    await device("owner");
    answer = () => new Response(null, { status: 503 });
    await created();
    await run(T0);
    await d1.db.update(schema.users).set({ status: "inactive" }).where(eq(schema.users.id, "owner"));
    await run(at(60));
    expect(sent).toHaveLength(1);
    expect(await deliveries()).toMatchObject([{ state: "skipped" }]);
  });

  it("a store with no device pays nothing for them, and its other Consumers are told as before", async () => {
    await d1.db.insert(schema.eventConsumers).values({ id: "hook", kind: "webhook", name: "Hook", subscription: '["*"]', settings: "{}", createdAt: OLD.toISOString(), updatedAt: OLD.toISOString() });
    await created("agent", by("owner"));
    await run(T0);
    expect(await deliveries()).toMatchObject([{ consumerId: "hook" }]);
  });
});

describe("what the browser reads", () => {
  it("is a declarative message in the member's language, opening the order", async () => {
    await device("owner", "fr");
    await created();
    await run(T0);
    expect(await read(sent[0]!)).toEqual({
      web_push: 8030,
      notification: { title: "🛒 Nouvelle commande n° 1024", body: expect.stringMatching(/^Total : |^Total: /), lang: "fr", dir: "ltr", tag: expect.any(String), navigate: `${DASHBOARD}/orders/o1`, silent: false, data: { event: "order.created" } },
    });
  });

  it("never says who the customer is, whatever the event and the language", async () => {
    for (const language of ["ar", "fr", "en"] as const) await device("owner", language);
    await created();
    await assigned("owner");
    await callBack("owner");
    await run(T0);
    expect(sent).toHaveLength(9);
    for (const message of sent) {
      const text = JSON.stringify(await read(message));
      expect(text).toContain("1024");
      for (const secret of [sampleOrder.customer.name, sampleOrder.customer.phone, sampleOrder.destination.address!]) expect(text).not.toContain(secret);
    }
  });

  it("is kept for a device that is off only while it is worth telling", async () => {
    await device("owner");
    await created();
    await callBack(null);
    await run(at(30));
    expect(sent.map(({ init }) => Number((init.headers as Record<string, string>).TTL)).sort((a, b) => a - b)).toEqual([90 * 60, 23.5 * 3600]);
  });

  it("is not sent at all once it is too late", async () => {
    await device("owner");
    await callBack(null);
    await run(at(120));
    expect(sent).toEqual([]);
    expect(await deliveries()).toMatchObject([{ state: "skipped" }]);
  });
});

describe("what a push service answers", () => {
  it("costs one call and one D1 trip beside the Delivery's own", () => {
    expect(push.cost).toEqual({ external: 1, services: 1 });
  });

  it.each([404, 410])("%i: the browser ended the subscription, so the device stops and is told nothing more", async (status) => {
    const { id } = await device("owner");
    answer = () => new Response(null, { status });
    await created();
    await run(T0);
    expect(await deliveries()).toMatchObject([{ state: "dead" }]);
    expect(await consumer(id)).toMatchObject({ enabled: false, disabledReason: "gone" });
    await created();
    await run(at(1));
    expect(sent).toHaveLength(1);
  });

  it("429: due again no sooner than it asks", async () => {
    await device("owner");
    answer = () => new Response("slow down", { status: 429, headers: { "Retry-After": "3600" } });
    await created();
    await run(T0);
    expect(await deliveries()).toMatchObject([{ state: "due", nextAttemptAt: at(60).toISOString(), lastError: "The push service answered 429" }]);
  });

  it("503, or no answer: due again on the schedule, and then delivered", async () => {
    await device("owner");
    answer = () => new Response(null, { status: 503 });
    await created();
    await run(T0);
    answer = () => Promise.reject(new Error("connection lost"));
    await run(at(5));
    answer = () => new Response(null, { status: 201 });
    await run(at(40));
    expect(await deliveries()).toMatchObject([{ state: "delivered", attempts: 3 }]);
  });

  it.each([400, 403, 413, 302])("%i: refused, and the device stays on", async (status) => {
    const { id } = await device("owner");
    answer = () => new Response("BadJwtToken", { status });
    await created();
    await run(T0);
    expect(await deliveries()).toMatchObject([{ state: "dead" }]);
    expect(await consumer(id)).toMatchObject({ enabled: true });
    expect(await d1.db.select().from(schema.eventDeliveryAttempts).get()).toMatchObject({ httpStatus: status, responseExcerpt: "BadJwtToken" });
  });

  it("a device gone for long is forgotten, and only that one", async () => {
    const gone = await device("owner");
    const kept = await device("manager");
    answer = () => new Response(null, { status: sent.at(-1)!.url.includes("owner") ? 410 : 201 });
    await created();
    await run(T0);
    const soon = new Date(T0.getTime() + GONE_DEVICE_KEPT_MS - 1000);
    expect(await pruneGoneDevices(d1.db, soon)).toBe(0);
    expect(await pruneGoneDevices(d1.db, new Date(T0.getTime() + GONE_DEVICE_KEPT_MS))).toBe(1);
    expect(await consumer(gone.id)).toBeUndefined();
    expect(await consumer(kept.id)).toBeDefined();
  });
});

describe("who the push service can write to", () => {
  it("is the store's dashboard, and never a loopback address, which Apple refuses", () => {
    expect(pushContact("https://app.acme.dz/")).toBe("https://app.acme.dz");
    expect(pushContact("http://localhost:4321")).toBe("https://docs.wocart.store");
  });
});
