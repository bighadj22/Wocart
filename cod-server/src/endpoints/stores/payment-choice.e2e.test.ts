/**
 * Turning cash on delivery off and on, on real D1: a store always keeps a way
 * to be paid, whatever is turned off first and however many at once, and its
 * live theme is asked before shoppers lose the only way it knows.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";
import { createTestD1, type TestD1 } from "@/test-utils/d1";
import { ADMIN, apiAs, staff, type Api } from "@/test-utils/api";
import * as schema from "@/db/schema";
import appsRouter from "@/endpoints/apps/routes";
import { fakeChargily } from "../../../../cod-shared/payments/providers/testing/fake-chargily";
import { removeChargilyConfig, saveChargilyConfig } from "../../../../cod-shared/queries/chargily-config";
import { NoWayToPayError, setCashOnDelivery } from "../../../../cod-shared/queries/cash-on-delivery";
import storesRouter from "./routes";

const T = "2026-12-23T10:00:00.000Z";
const KEY = "live_sk_fakefakefakea9f2";
const URL = "/api/stores/me/payment-choice";
const APP = "/api/apps/chargily";
const NEW_THEME = { contractVersion: 1, key: "t", abilities: ["online-only"] };
const OLD_THEME = { contractVersion: 1, key: "t" };
let d1: TestD1;
let admin: Api;
let asked: string[];
const routers = { "/api/apps": appsRouter, "/api/stores": storesRouter };

beforeAll(async () => {
  d1 = await createTestD1();
  admin = apiAs(d1, ADMIN, routers);
}, 120_000);
afterAll(async () => d1?.dispose());

beforeEach(async () => {
  for (const table of ["activity_logs", "payments", "store_chargily_config", "stores", "users"]) await d1.db.run(sql.raw(`DELETE FROM ${table}`));
  await d1.db.insert(schema.stores).values({ id: "s1", name: "Store", domain: "shop.example.com", createdAt: T, updatedAt: T });
  await d1.db.insert(schema.users).values({ id: ADMIN.id, name: "Admin", email: "admin@example.com", role: "admin", createdAt: new Date(T), updatedAt: new Date(T) } as never);
  await chargilyOn(true);
  site(() => Response.json(NEW_THEME));
});
afterEach(() => vi.unstubAllGlobals());

const chargilyOn = (enabled: boolean) => d1.db.insert(schema.storeChargilyConfig).values({ storeId: "s1", secretKey: KEY, feePayer: "store", enabled, createdAt: T, updatedAt: T }).onConflictDoUpdate({ target: schema.storeChargilyConfig.storeId, set: { enabled } });
function site(answer: () => Response | Promise<Response>) {
  asked = [];
  const pay = fakeChargily(KEY);
  vi.stubGlobal("fetch", async (input: RequestInfo | globalThis.URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.includes("chargily")) return pay.fetch(input, init);
    asked.push(url);
    return answer();
  });
}
const cash = async () => (await d1.db.select({ on: schema.stores.cashOnDelivery }).from(schema.stores).get())!.on;
const chargilyIs = async () => (await d1.db.select({ on: schema.storeChargilyConfig.enabled }).from(schema.storeChargilyConfig).get())?.on ?? null;

describe("how shoppers may pay", () => {
  it("is for admins only", async () => {
    const member = apiAs(d1, staff(["chargily:manage", "orders:write"]), routers);
    expect([(await member.get(URL)).status, (await member.put(URL, { cashOnDelivery: false })).status, await cash()]).toEqual([403, 403, true]);
  });

  it("is cash at first, with what is on beside it and no key", async () => {
    const { body } = await admin.get(URL);
    expect(body.data).toEqual({ cashOnDelivery: true, online: [{ method: "chargily", name: "Chargily", minimum: 50, test: false }] });
    await chargilyOn(false);
    expect((await admin.get(URL)).body.data.online).toEqual([]);
  });

  it("turns cash off and on again, asks the site only to turn it off, and records who did", async () => {
    expect((await admin.put(URL, { cashOnDelivery: false })).body.data.cashOnDelivery).toBe(false);
    expect([await cash(), asked]).toEqual([false, ["https://shop.example.com/wocart-theme.json"]]);
    await admin.put(URL, { cashOnDelivery: false });
    expect((await admin.put(URL, { cashOnDelivery: true })).body.data.cashOnDelivery).toBe(true);
    expect([await cash(), asked.length]).toEqual([true, 1]);
    const logs = await d1.db.select().from(schema.activityLogs).all();
    expect(logs).toHaveLength(2);
    expect(JSON.stringify(logs)).toContain("cashOnDelivery");
  });
});

describe("the live theme", () => {
  it("too old to sell without cash, keeps cash on, whatever the merchant answers", async () => {
    site(() => Response.json(OLD_THEME));
    for (const body of [{ cashOnDelivery: false }, { cashOnDelivery: false, uncheckedStorefront: true }]) expect(await admin.put(URL, body)).toMatchObject({ status: 409, body: { code: "STOREFRONT_TAKES_CASH_ONLY" } });
    expect(await cash()).toBe(true);
  });

  it.each([
    ["does not answer", () => Promise.reject(new TypeError("fetch failed"))],
    ["answers an error", () => new Response("no", { status: 502 })],
    ["has no such file", () => new Response("not found", { status: 404 })],
    ["answers a page", () => new Response("<html></html>")],
    ["answers something else", () => Response.json({ hello: 1 })],
    ["answers nothing", () => Response.json(null)],
  ])("that %s leaves it to the merchant", async (_name, answer) => {
    site(answer);
    expect(await admin.put(URL, { cashOnDelivery: false })).toMatchObject({ status: 409, body: { code: "STOREFRONT_NOT_CHECKED" } });
    expect(await cash()).toBe(true);
    expect((await admin.put(URL, { cashOnDelivery: false, uncheckedStorefront: true })).status).toBe(200);
    expect(await cash()).toBe(false);
  });

  it("of a store with no address is not looked for; a local one is asked without https", async () => {
    await d1.db.update(schema.stores).set({ domain: null });
    expect(await admin.put(URL, { cashOnDelivery: false })).toMatchObject({ body: { code: "STOREFRONT_NOT_CHECKED" } });
    expect(asked).toEqual([]);
    await d1.db.update(schema.stores).set({ domain: "localhost:4322" });
    expect((await admin.put(URL, { cashOnDelivery: false })).status).toBe(200);
    expect(asked).toEqual(["http://localhost:4322/wocart-theme.json"]);
  });
});

describe("a store always keeps a way to be paid", () => {
  const none = { status: 409, body: { code: "NO_WAY_TO_PAY" } };

  it("cash stays on while nothing is on online, and the site is not even asked", async () => {
    await chargilyOn(false);
    expect(await admin.put(URL, { cashOnDelivery: false, uncheckedStorefront: true })).toMatchObject(none);
    await d1.db.delete(schema.storeChargilyConfig);
    expect(await admin.put(URL, { cashOnDelivery: false, uncheckedStorefront: true })).toMatchObject(none);
    expect([await cash(), asked]).toEqual([true, []]);
  });

  it("Chargily is neither turned off nor removed while cash is off; its other choices still change", async () => {
    await admin.put(URL, { cashOnDelivery: false });
    expect(await admin.put(APP, { feePayer: "shopper", enabled: false, confirmPaidOrders: false })).toMatchObject(none);
    expect(await admin.delete(APP)).toMatchObject(none);
    expect((await admin.get(APP)).body.data).toMatchObject({ enabled: true, feePayer: "store", confirmPaidOrders: true });
    expect((await admin.put(APP, { feePayer: "shopper", enabled: true, confirmPaidOrders: false })).body.data).toMatchObject({ enabled: true, feePayer: "shopper", confirmPaidOrders: false });
    await admin.put(URL, { cashOnDelivery: true });
    expect((await admin.put(APP, { feePayer: "store", enabled: false })).status).toBe(200);
    expect((await admin.delete(APP)).status).toBe(200);
    expect((await admin.delete(APP)).status).toBe(200);
    expect(await chargilyIs()).toBeNull();
  });

  it("when both are turned off at once, one of them stays", async () => {
    for (const other of [() => saveChargilyConfig(d1.db, "s1", { secretKey: KEY, feePayer: "store", enabled: false }), () => removeChargilyConfig(d1.db, "s1")]) {
      for (const cashFirst of [true, false]) {
        await chargilyOn(true);
        await setCashOnDelivery(d1.db, "s1", true);
        const turns = [() => setCashOnDelivery(d1.db, "s1", false), other];
        const results = await Promise.allSettled((cashFirst ? turns : turns.reverse()).map((turn) => turn()));
        expect(results.filter((result) => result.status === "rejected").map((result) => (result as PromiseRejectedResult).reason)).toEqual([expect.any(NoWayToPayError)]);
        expect([await cash(), await chargilyIs()].filter(Boolean)).toHaveLength(1);
      }
    }
  });
});
