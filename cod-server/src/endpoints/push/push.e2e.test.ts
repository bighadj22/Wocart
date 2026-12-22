/** Turning notifications on and off through the API, on real D1: each member reaches only their own devices, and no secret comes back. */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestD1, type TestD1 } from "@/test-utils/d1";
import { ADMIN, apiAs, staff, type Api } from "@/test-utils/api";
import { openMessage, testBrowser, type TestBrowser } from "@/test-utils/push";
import * as schema from "@/db/schema";
import { fromBase64Url } from "../../../../cod-shared/push/base64url";
import { PUSH_DEVICES_MAX, PUSH_EVENTS, PUSH_EVENTS_AT_FIRST, fingerprintOf } from "../../../../cod-shared/push/model";
import router from "./routes";

const T = "2026-12-01T08:00:00.000Z";
const MEMBER = staff([]);
let d1: TestD1;
let admin: Api;
let member: Api;
let answer: () => Promise<Response>;
let sent: Array<{ url: string; init: RequestInit }>;

beforeAll(async () => {
  d1 = await createTestD1();
  const env = { BETTER_AUTH_URL: "https://app.acme.dz" };
  admin = apiAs(d1, ADMIN, { "/api/push": router }, env);
  member = apiAs(d1, MEMBER, { "/api/push": router }, env);
}, 120_000);
afterAll(async () => d1?.dispose());

beforeEach(async () => {
  for (const table of [schema.pushDevices, schema.pushKeys, schema.eventConsumers, schema.users, schema.stores]) await d1.db.delete(table);
  await d1.db.insert(schema.stores).values({ id: "s1", name: "Store", lang: "ar", createdAt: T, updatedAt: T });
  await d1.db.insert(schema.users).values([ADMIN, MEMBER].map(({ id, name, email, role }) => ({ id, name, email, role })));
  sent = [];
  answer = async () => new Response(null, { status: 201 });
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => (sent.push({ url, init }), answer()));
});
afterEach(() => vi.unstubAllGlobals());

const draft = (browser: TestBrowser, more: Record<string, unknown> = {}) => {
  const { endpoint, p256dh, auth } = browser.subscription;
  return { endpoint, keys: { p256dh, auth }, name: "Chrome · Android", language: "fr", ...more };
};
const browserAt = (n: number | string) => testBrowser(`https://push.example.org/${n}`);
const list = async (api: Api) => (await api.get("/api/push/devices")).body.data;

describe("the store's key", () => {
  it("is made once, is one a browser can subscribe with, and its private half never comes back", async () => {
    const [a, b] = await Promise.all([list(admin), list(member)]);
    expect(a.publicKey).toBe(b.publicKey);
    expect((await list(admin)).publicKey).toBe(a.publicKey);
    const raw = fromBase64Url(a.publicKey);
    expect([raw.length, raw[0]]).toEqual([65, 4]);
    const row = (await d1.db.select().from(schema.pushKeys).all())[0]!;
    expect(row.publicKey).toBe(a.publicKey);
    expect(JSON.stringify(a)).not.toContain(row.privateKey);
  });
});

describe("a device", () => {
  it("is turned on telling all but the checkouts left, found by its fingerprint, and its address and keys never come back", async () => {
    const browser = await browserAt(1);
    const { status, body } = await admin.post("/api/push/devices", draft(browser));
    expect(status).toBe(200);
    expect(body.data).toEqual({ id: expect.any(String), name: "Chrome · Android", enabled: true, events: [...PUSH_EVENTS_AT_FIRST], fingerprint: await fingerprintOf(browser.subscription.endpoint), createdAt: expect.any(String) });
    const listed = await list(admin);
    expect(listed.devices).toEqual([body.data]);
    for (const secret of Object.values(browser.subscription)) expect(JSON.stringify(listed)).not.toContain(secret);
  });

  it("registered again is the same device, on again, telling what was chosen", async () => {
    const browser = await browserAt(1);
    const { id } = (await admin.post("/api/push/devices", draft(browser))).body.data;
    await admin.put(`/api/push/devices/${id}/events`, { events: ["order.callback_due"] });
    await d1.db.update(schema.eventConsumers).set({ enabled: false, disabledReason: "gone", failingSince: T });
    const renewed = { ...(await browserAt(1)) };
    const again = await admin.post("/api/push/devices", draft(renewed, { name: "Edge · Windows" }));
    expect(again.body.data).toMatchObject({ id, enabled: true, name: "Edge · Windows", events: ["order.callback_due"] });
    expect(await d1.db.select().from(schema.pushDevices).all()).toMatchObject([{ p256dh: renewed.subscription.p256dh, auth: renewed.subscription.auth }]);
    expect(await d1.db.select().from(schema.eventConsumers).all()).toMatchObject([{ disabledReason: null, failingSince: null }]);
  });

  it("whose browser replaced its subscription stays the same device, even at the limit", async () => {
    const ids: string[] = [];
    for (let n = 0; n < PUSH_DEVICES_MAX; n += 1) ids.push((await admin.post("/api/push/devices", draft(await browserAt(n)))).body.data.id);
    await admin.put(`/api/push/devices/${ids[0]}/events`, { events: ["order.assigned"] });
    const renewed = await browserAt("renewed");
    const { status, body } = await admin.post("/api/push/devices", draft(renewed, { replaces: ids[0] }));
    expect(status).toBe(200);
    expect(body.data).toMatchObject({ id: ids[0], events: ["order.assigned"], fingerprint: await fingerprintOf(renewed.subscription.endpoint) });
    expect((await admin.post("/api/push/devices", draft(renewed, { replaces: ids[1] }))).body.data.id).toBe(ids[0]);
    expect((await list(admin)).devices).toHaveLength(PUSH_DEVICES_MAX);
  });

  it("cannot take the place of another member's", async () => {
    const theirs = (await admin.post("/api/push/devices", draft(await browserAt(1)))).body.data;
    const mine = await member.post("/api/push/devices", draft(await browserAt(2), { replaces: theirs.id }));
    expect(mine.body.data.id).not.toBe(theirs.id);
    expect((await list(admin)).devices).toEqual([theirs]);
  });

  it("another member signs in on is theirs from then on, and tells the first nothing more", async () => {
    const browser = await browserAt(1);
    await admin.post("/api/push/devices", draft(browser));
    expect((await member.post("/api/push/devices", draft(browser))).status).toBe(200);
    expect((await list(admin)).devices).toEqual([]);
    expect((await list(member)).devices).toHaveLength(1);
    expect(await d1.db.select().from(schema.eventConsumers).all()).toHaveLength(1);
  });

  it("tells only what is chosen, even nothing", async () => {
    const { id } = (await admin.post("/api/push/devices", draft(await browserAt(1)))).body.data;
    expect((await admin.put(`/api/push/devices/${id}/events`, { events: [] })).body.data.events).toEqual([]);
    expect((await admin.put(`/api/push/devices/${id}/events`, { events: ["order.deleted"] })).status).toBe(400);
  });

  it("is refused past the most a member may have, each member counted apart", async () => {
    for (let n = 0; n < PUSH_DEVICES_MAX; n += 1) expect((await admin.post("/api/push/devices", draft(await browserAt(n)))).status).toBe(200);
    expect(await admin.post("/api/push/devices", draft(await browserAt("more")))).toMatchObject({ status: 409, body: { code: "PUSH_DEVICE_LIMIT_REACHED" } });
    expect((await admin.post("/api/push/devices", draft(await browserAt(0)))).status).toBe(200);
    expect((await member.post("/api/push/devices", draft(await browserAt("theirs")))).status).toBe(200);
    expect((await list(admin)).devices).toHaveLength(PUSH_DEVICES_MAX);
  });

  it("is refused when it is not a subscription the store could send to", async () => {
    const browser = await browserAt(1);
    const bad = [
      { endpoint: "http://push.example.org/1" },
      { endpoint: "https://127.0.0.1/1" },
      { endpoint: "https://localhost/1" },
      { keys: { p256dh: browser.subscription.auth, auth: browser.subscription.auth } },
      { keys: { p256dh: browser.subscription.p256dh, auth: "AAAA" } },
      { keys: { p256dh: "not base64!", auth: browser.subscription.auth } },
      { name: " " },
      { language: "de" },
    ];
    for (const change of bad) expect((await admin.post("/api/push/devices", draft(browser, change))).status, JSON.stringify(change)).toBe(400);
    expect(await d1.db.select().from(schema.eventConsumers).all()).toEqual([]);
  });

  it("belongs to its member: nobody else, not even an admin, sees, changes, tests or removes it", async () => {
    const { id } = (await member.post("/api/push/devices", draft(await browserAt(1)))).body.data;
    expect((await list(admin)).devices).toEqual([]);
    expect((await admin.put(`/api/push/devices/${id}/events`, { events: [] })).status).toBe(404);
    expect((await admin.post(`/api/push/devices/${id}/test`)).status).toBe(404);
    expect((await admin.delete(`/api/push/devices/${id}`)).status).toBe(404);
    expect(sent).toEqual([]);
    expect((await list(member)).devices).toMatchObject([{ id, events: [...PUSH_EVENTS_AT_FIRST] }]);
  });

  it("turned off is forgotten whole", async () => {
    const { id } = (await admin.post("/api/push/devices", draft(await browserAt(1)))).body.data;
    expect((await admin.delete(`/api/push/devices/${id}`)).status).toBe(200);
    expect(await d1.db.select().from(schema.eventConsumers).all()).toEqual([]);
    expect((await admin.delete(`/api/push/devices/${id}`)).status).toBe(404);
  });
});

describe("a test notification", () => {
  it("never takes the place of the one before, which a computer would do without a word", async () => {
    await list(admin);
    const browser = await browserAt(1);
    const { id } = (await admin.post("/api/push/devices", draft(browser))).body.data;
    await admin.post(`/api/push/devices/${id}/test`);
    await admin.post(`/api/push/devices/${id}/test`);
    const tags = await Promise.all(sent.map(async ({ init }) => JSON.parse(await openMessage(browser, init.body as Uint8Array)).notification.tag));
    expect(new Set(tags).size).toBe(2);
  });

  it("reaches the device in its language, and says when it did not", async () => {
    await list(admin);
    const browser = await browserAt(1);
    const { id } = (await admin.post("/api/push/devices", draft(browser))).body.data;
    expect((await admin.post(`/api/push/devices/${id}/test`)).body.data).toEqual({ sent: true, ended: false, tag: expect.stringMatching(/^test-/) });
    expect(JSON.parse(await openMessage(browser, sent[0]!.init.body as Uint8Array))).toMatchObject({ web_push: 8030, notification: { title: "🔔 Les notifications fonctionnent", navigate: "https://app.acme.dz/profile" } });
    answer = async () => new Response(null, { status: 410 });
    expect((await admin.post(`/api/push/devices/${id}/test`)).body.data).toEqual({ sent: false, ended: true, tag: expect.any(String) });
    answer = async () => Promise.reject(new Error("no connection"));
    expect((await admin.post(`/api/push/devices/${id}/test`)).body.data).toEqual({ sent: false, ended: false, tag: expect.any(String) });
  });
});
