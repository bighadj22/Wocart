/**
 * The gate in front of an extension's code, through the store's real API on
 * real D1: off until an admin agrees to what it reaches, off again when it
 * asks for more, its indexes built before its first call, its settings and
 * secrets the owner's, its data deleted only when it is off.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { OpenAPIHono } from "@hono/zod-openapi";
import type { AppContext } from "@/types";
import { createTestD1, type TestD1 } from "@/test-utils/d1";
import { authMiddleware } from "@/middleware/auth";
import { errorHandler } from "@/middleware/error";
import { openApiValidationHook } from "@/openapi/validation-hook";
import * as schema from "@/db/schema";
import { extensionsRouter } from "@/endpoints/extensions/routes";
import { TEST_MEDIA_VARS } from "@/test-utils/media";
import { STALE_INDEX_MS, extensionStorage, syncExtensionIndexes } from "../../../cod-shared/extensions/storage";
import { PREPARE_RETRY_MS } from "../../../cod-shared/extensions/prepare";
import { readExtensionState } from "../../../cod-shared/extensions/state";
import { openSecrets, sealSecret } from "../../../cod-shared/extensions/secrets";
import type { ExtensionPackage } from "../../../cod-shared/extensions/verified";
import type { ExtensionPassport } from "../../../cod-shared/extensions/passport";
import { settingsOf } from "../../../wocart-extension/src/settings";
import { countTrips } from "@/events/meter";
import { builtExtension, openExtension } from "./gate";
import { assertServerExtensions, mountExtensionRoutes, type ServerExtension } from "./slots";

const words = (text: string) => ({ ar: `${text} (ar)`, en: text, fr: `${text} (fr)` });
const T = "2026-12-23T08:00:00.000Z";

const passport = {
  key: "loyalty",
  name: "Loyalty",
  version: "1.0.0",
  publisher: "Test",
  platform: ">=10.0.0",
  about: words("Points"),
  permissions: { view: words("See points") },
  scopes: ["orders:read"],
  hosts: ["api.partner.dz"],
  secrets: { TOKEN: words("The partner's token"), OTHER: words("Another") },
  settings: {
    points: { type: "number", label: words("Points per order"), default: 10, min: 1, max: 100, integer: true },
    vip: { type: "switch", label: words("VIP"), default: false },
    level: { type: "choice", label: words("Level"), default: "gold", options: [{ value: "gold", label: words("Gold") }, { value: "silver", label: words("Silver") }] },
    page: { type: "url", label: words("Page") },
  },
  storage: { points: { indexes: ["customer"], unique: ["order"] } },
} as const satisfies ExtensionPassport;

const extension: ServerExtension = {
  passport,
  routes: [
    { method: "GET", path: "/settings", permission: "loyalty:view", handle: (_, ctx) => ({ body: { settings: settingsOf(passport, ctx), token: ctx.secret!("TOKEN") } }) },
    { method: "POST", path: "/points", permission: "loyalty:view", body: "json", handle: async (request, ctx) => {
      const body = request.body as { id: string; customer: string; order: string };
      await ctx.storage!.collection("points").put(body.id, { customer: body.customer, order: body.order });
      return { body: (await ctx.storage!.collection("points").query({ where: { customer: body.customer } })).items.map((item) => item.id) };
    } },
  ],
  internalRoutes: [{ method: "get", path: "/inside", auth: { scope: "loyalty:view" }, handler: (c) => c.json({ inside: true }, 200) }],
};
const REGISTRY = new Map<string, ExtensionPackage>([["loyalty", { name: "@wocart/loyalty", version: "1.0.0", source: "registry" }]]);

let d1: TestD1;
let env: Record<string, unknown>;

function store(built: ServerExtension = extension, packages?: ReadonlyMap<string, ExtensionPackage>) {
  const app = new OpenAPIHono<AppContext>({ defaultHook: openApiValidationHook });
  app.use("*", async (c, next) => {
    c.env = env as never;
    await next();
  });
  app.use("/api/*", authMiddleware);
  app.onError(errorHandler);
  mountExtensionRoutes(app, [built], packages);
  app.route("/api/extensions", extensionsRouter([built], packages));
  return async (method: string, path: string, body?: unknown, key = "cod_owner") => {
    const res = await app.request(path, { method, headers: { "X-API-Key": key, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: res.status, body: JSON.parse((await res.text()) || "null") as any };
  };
}
const listed = async (call: ReturnType<typeof store>, key?: string) => (await call("GET", "/api/extensions", undefined, key)).body.data[0];
const turnOnAsShown = async (call: ReturnType<typeof store>) => call("PUT", "/api/extensions/loyalty/state", { enabled: true, grants: (await listed(call)).state.grants });

beforeAll(async () => {
  d1 = await createTestD1();
  env = { DB: d1.raw, BETTER_AUTH_SECRET: "a-long-sign-in-secret-for-this-store", BETTER_AUTH_URL: "https://admin.shop.dz", WORKER_SELF_URL: "https://api.shop.dz", ...TEST_MEDIA_VARS };
  await d1.db.insert(schema.stores).values({ id: "store-1", name: "Boutique Amel", domain: "amel.shop", lang: "ar", createdAt: T, updatedAt: T });
  await d1.db.insert(schema.users).values([
    { id: "u-owner", name: "Bilal", email: "bilal@shop.dz", role: "admin", status: "active", apiKey: "cod_owner" },
    { id: "u-lina", name: "Lina", email: "lina@shop.dz", role: "staff", status: "active", apiKey: "cod_lina" },
  ]);
  await d1.db.insert(schema.userScopes).values({ id: "s-lina", userId: "u-lina", scope: "loyalty:view", grantedBy: "u-owner", grantedAt: T });
}, 120_000);
afterAll(async () => d1?.dispose());
beforeEach(async () => {
  const { results } = await d1.raw.prepare("SELECT name FROM extension_indexes").all<{ name: string }>();
  for (const { name } of results) await d1.raw.prepare(`DROP INDEX IF EXISTS ${name}`).run();
  for (const table of ["extension_indexes", "extension_data", "extension_states", "extension_schedules", "event_consumers", "activity_logs"]) await d1.raw.prepare(`DELETE FROM ${table}`).run();
  delete env.EXT_LOYALTY__TOKEN;
});

describe("an extension nobody turned on", () => {
  it("runs none of its code, its own Hono routes included, and is not among the active ones", async () => {
    const call = store();
    for (const path of ["/api/ext/loyalty/settings", "/api/ext/loyalty/inside"]) {
      expect(await call("GET", path)).toEqual({ status: 409, body: { error: "Loyalty is not turned on yet in this store", code: "EXTENSION_OFF", category: "BUSINESS_LOGIC" } });
    }
    expect((await call("GET", "/api/extensions/active")).body.data).toEqual([]);
    expect((await listed(call)).state).toEqual({ standing: "not-turned-on", grants: ["host:api.partner.dz", "scope:orders:read"], newGrants: ["host:api.partner.dz", "scope:orders:read"], problem: null, eventsStopped: false });
  });

  it("runs at once when it is verified, until an admin turns it off", async () => {
    const call = store(extension, REGISTRY);
    expect((await call("GET", "/api/ext/loyalty/inside")).body).toEqual({ inside: true });
    expect((await call("GET", "/api/extensions/active")).body.data).toEqual(["loyalty"]);
    expect((await call("PUT", "/api/extensions/loyalty/state", { enabled: false })).body.data.standing).toBe("off");
    expect(await call("GET", "/api/ext/loyalty/inside")).toMatchObject({ status: 409, body: { error: "Loyalty is turned off in this store" } });
    expect((await call("GET", "/api/extensions/active")).body.data).toEqual([]);
  });
});

describe("turning an extension on", () => {
  it("is an admin's alone, and needs exactly the access they were shown", async () => {
    const call = store();
    expect((await call("PUT", "/api/extensions/loyalty/state", { enabled: true, grants: [] }, "cod_lina")).status).toBe(403);
    expect((await call("PUT", "/api/extensions/loyalty/state", { enabled: true })).status).toBe(400);
    for (const grants of [[], ["scope:orders:read"], ["host:api.partner.dz", "scope:orders:read", "store-db"]]) {
      expect(await call("PUT", "/api/extensions/loyalty/state", { enabled: true, grants })).toMatchObject({ status: 409, body: { code: "EXTENSION_ACCESS_CHANGED" } });
    }
    expect((await call("PUT", "/api/extensions/other/state", { enabled: false })).status).toBe(404);
    expect(await turnOnAsShown(call)).toMatchObject({ status: 200, body: { data: { key: "loyalty", standing: "on", newGrants: [], problem: null } } });
    expect((await call("GET", "/api/ext/loyalty/inside", undefined, "cod_lina")).status).toBe(200);
    const log = await d1.raw.prepare("SELECT action, actor_id AS who FROM activity_logs").all();
    expect(log.results).toEqual([{ action: "extension.enabled", who: "u-owner" }]);
  });

  it("holds for a version that asks for less, and is off again for one that asks for more until an admin agrees", async () => {
    await turnOnAsShown(store());
    const less = store({ ...extension, passport: { ...passport, version: "1.1.0", hosts: [] } });
    expect((await less("GET", "/api/ext/loyalty/inside")).status).toBe(200);
    const more = store({ ...extension, passport: { ...passport, version: "1.2.0", scopes: ["orders:update"] } });
    expect(await more("GET", "/api/ext/loyalty/inside")).toMatchObject({ status: 409, body: { error: expect.stringContaining("asks for more access than was agreed to") } });
    expect((await listed(more)).state).toMatchObject({ standing: "asks-more", newGrants: ["scope:orders:update"] });
    await turnOnAsShown(more);
    expect((await more("GET", "/api/ext/loyalty/inside")).status).toBe(200);
  });
});

describe("turning an extension off", () => {
  it("keeps what was agreed, so turning it on again shows only the access that is new", async () => {
    const call = store();
    await turnOnAsShown(call);
    await call("PUT", "/api/extensions/loyalty/state", { enabled: false });
    expect((await listed(call)).state).toMatchObject({ standing: "off", newGrants: [] });
    const more = store({ ...extension, passport: { ...passport, version: "1.2.0", scopes: ["orders:update"] } });
    expect((await listed(more)).state).toMatchObject({ standing: "off", newGrants: ["scope:orders:update"] });
  });

  it("agrees to nothing: what a new version asks for is still new after it was turned off", async () => {
    await turnOnAsShown(store());
    const more = store({ ...extension, passport: { ...passport, version: "1.2.0", scopes: ["orders:update"] } });
    expect((await more("PUT", "/api/extensions/loyalty/state", { enabled: false })).body.data).toMatchObject({ standing: "off", newGrants: ["scope:orders:update"] });
  });
});

describe("what the platform prepares", () => {
  it("is ready on an extension's first call: a search by a declared field answers, and a unique one is kept unique", async () => {
    const call = store();
    await turnOnAsShown(call);
    expect(await call("POST", "/api/ext/loyalty/points", { id: "a", customer: "c1", order: "o1" })).toEqual({ status: 200, body: ["a"] });
    expect(await call("POST", "/api/ext/loyalty/points", { id: "b", customer: "c1", order: "o1" })).toMatchObject({ status: 409, body: { code: "EXTENSION_UNIQUE" } });
  });

  it("follows a new version on its next call, and drops an index it no longer declares once it is old enough", async () => {
    await turnOnAsShown(store());
    const next: ServerExtension = { ...extension, passport: { ...passport, version: "2.0.0", storage: { points: { indexes: ["customer", "order"] } } } };
    const built = builtExtension(next);
    const indexes = async () => (await d1.raw.prepare("SELECT fields, is_unique AS uniq FROM extension_indexes ORDER BY fields, is_unique").all()).results;
    const now = new Date();
    expect((await openExtension(built, env as never, now)).ok).toBe(true);
    expect(await indexes()).toEqual([{ fields: '["customer"]', uniq: 0 }, { fields: '["order"]', uniq: 0 }, { fields: '["order"]', uniq: 1 }]);
    expect((await readExtensionState(d1.raw, "loyalty")).prepareAgainAt).not.toBeNull();
    await openExtension(built, env as never, new Date(now.getTime() + STALE_INDEX_MS + 60_000));
    expect(await indexes()).toEqual([{ fields: '["customer"]', uniq: 0 }, { fields: '["order"]', uniq: 0 }]);
    expect((await readExtensionState(d1.raw, "loyalty")).prepareAgainAt).toBeNull();
  });

  it("costs one read when nothing changed", async () => {
    await turnOnAsShown(store());
    let trips = 0;
    const DB = countTrips(d1.raw, () => {
      trips += 1;
    });
    expect((await openExtension(builtExtension(extension), { ...env, DB } as never)).ok).toBe(true);
    expect(trips).toBe(1);
  });

  it("says why when stored documents break it, answers 503, and tries again after a minute, not on every call", async () => {
    const plain = { ...extension, passport: { ...passport, storage: { points: {} } } };
    await turnOnAsShown(store(plain));
    const points = extensionStorage(d1.raw, "loyalty", { points: {} }).collection("points");
    await points.put("a", { customer: "c1", order: "same" });
    await points.put("b", { customer: "c1", order: "same" });
    const call = store();
    expect(await call("GET", "/api/ext/loyalty/inside")).toMatchObject({ status: 503, body: { code: "EXTENSION_NOT_READY", error: expect.stringContaining('unique index [order] on "points"') } });
    expect((await listed(call)).state.problem).toContain("share a value it must keep unique");
    await points.delete("b");
    const built = builtExtension(extension);
    const soon = new Date();
    expect((await openExtension(built, env as never, soon)).ok).toBe(false);
    expect((await openExtension(built, env as never, new Date(soon.getTime() + PREPARE_RETRY_MS + 1000))).ok).toBe(true);
    expect((await listed(call)).state.problem).toBeNull();
  });
});

describe("the owner's form", () => {
  it("gives every setting at its default, then at the owner's value, and only an admin sees or changes them", async () => {
    const call = store();
    await turnOnAsShown(call);
    env.EXT_LOYALTY__TOKEN = "from-server";
    expect((await call("GET", "/api/ext/loyalty/settings")).body.settings).toEqual({ points: 10, vip: false, level: "gold", page: "" });
    expect((await call("PUT", "/api/extensions/loyalty/settings", { settings: { points: 25, page: "https://amel.shop/points" } })).status).toBe(200);
    expect((await call("PUT", "/api/extensions/loyalty/settings", { settings: { vip: true } })).status).toBe(200);
    expect((await call("GET", "/api/ext/loyalty/settings")).body.settings).toEqual({ points: 25, vip: true, level: "gold", page: "https://amel.shop/points" });
    expect((await call("PUT", "/api/extensions/loyalty/settings", { settings: { points: 1 } }, "cod_lina")).status).toBe(403);
    expect((await listed(call)).settings.map((setting: { value: unknown }) => setting.value)).toEqual([25, true, "gold", "https://amel.shop/points"]);
    expect((await listed(call, "cod_lina")).settings.map((setting: { value: unknown }) => setting.value)).toEqual([null, null, null, null]);
  });

  it("refuses a value its field does not take, or a name nobody declared, and saves nothing of it", async () => {
    const call = store();
    for (const settings of [{ points: 0 }, { points: 101 }, { points: 1.5 }, { points: "5" }, { vip: 1 }, { level: "bronze" }, { page: "javascript:alert(1)" }, { page: "http://amel.shop" }, { points: null }, { nope: 1 }, { constructor: 1 }]) {
      expect((await call("PUT", "/api/extensions/loyalty/settings", { settings: { ...settings, level: "level" in settings ? settings.level : "silver" } })).status, JSON.stringify(settings)).toBe(400);
    }
    expect((await call("PUT", "/api/extensions/loyalty/settings", { secrets: { NOPE: "x" } })).status).toBe(400);
    expect((await readExtensionState(d1.raw, "loyalty")).settings).toEqual({});
  });

  it("falls back to the default when a new version no longer takes the value kept", async () => {
    const call = store();
    await turnOnAsShown(call);
    env.EXT_LOYALTY__TOKEN = "from-server";
    await call("PUT", "/api/extensions/loyalty/settings", { settings: { points: 80 } });
    const stricter = store({ ...extension, passport: { ...passport, settings: { points: { ...passport.settings.points, max: 50 } } } });
    expect((await stricter("GET", "/api/ext/loyalty/settings")).body.settings).toEqual({ points: 10 });
  });

  it("keeps a secret encrypted, never answers it, and lets the server's own win", async () => {
    const call = store();
    await turnOnAsShown(call);
    expect(await call("GET", "/api/ext/loyalty/settings")).toMatchObject({ status: 503, body: { code: "EXTENSION_NOT_CONFIGURED" } });
    const saved = await call("PUT", "/api/extensions/loyalty/settings", { secrets: { TOKEN: "tok_live_typed_by_owner", OTHER: "keep-me-too" } });
    expect(saved.status).toBe(200);
    expect((await call("GET", "/api/ext/loyalty/settings")).body.token).toBe("tok_live_typed_by_owner");
    const kept = JSON.stringify([(await d1.raw.prepare("SELECT * FROM extension_states").all()).results, (await d1.raw.prepare("SELECT * FROM activity_logs").all()).results]);
    const answers = JSON.stringify([saved.body, await listed(call)]);
    for (const text of [kept, answers]) for (const secret of ["tok_live_typed_by_owner", "keep-me-too", btoa("tok_live_typed_by_owner")]) expect(text).not.toContain(secret);
    expect((await listed(call)).access.secrets.map(({ name, set, byServer }: Record<string, unknown>) => [name, set, byServer])).toEqual([["TOKEN", true, false], ["OTHER", true, false]]);
    env.EXT_LOYALTY__TOKEN = "from-server";
    expect((await call("GET", "/api/ext/loyalty/settings")).body.token).toBe("from-server");
    delete env.EXT_LOYALTY__TOKEN;
    await call("PUT", "/api/extensions/loyalty/settings", { secrets: { TOKEN: null } });
    expect((await call("GET", "/api/ext/loyalty/settings")).status).toBe(503);
    expect((await listed(call)).access.secrets.map((secret: { set: boolean }) => secret.set)).toEqual([false, true]);
  });

  it("opens nothing a new version no longer declares", async () => {
    const call = store();
    await turnOnAsShown(call);
    await call("PUT", "/api/extensions/loyalty/settings", { secrets: { TOKEN: "typed-1", OTHER: "typed-2" } });
    const secretsOf = async (declared: ExtensionPassport) => {
      const opened = await openExtension(builtExtension({ passport: declared }), env as never);
      return opened.ok ? [...opened.values.secrets.keys()].sort() : opened.standing;
    };
    expect(await secretsOf(passport)).toEqual(["OTHER", "TOKEN"]);
    expect(await secretsOf({ ...passport, secrets: { TOKEN: passport.secrets.TOKEN } })).toEqual(["TOKEN"]);
  });

  it("opens a secret only for its own extension and name, and only with the store's sign-in secret", async () => {
    const sealed = await sealSecret("store-secret", "loyalty", "TOKEN", "value-1");
    expect(await openSecrets("store-secret", "loyalty", { TOKEN: sealed })).toEqual(new Map([["TOKEN", "value-1"]]));
    expect(await openSecrets("store-secret", "loyalty", { OTHER: sealed })).toEqual(new Map());
    expect(await openSecrets("store-secret", "studio", { TOKEN: sealed })).toEqual(new Map());
    expect(await openSecrets("another-secret", "loyalty", { TOKEN: sealed })).toEqual(new Map());
    expect(await openSecrets(undefined, "loyalty", { TOKEN: sealed })).toEqual(new Map());
    for (const broken of [null, "x", {}, { ...sealed, v: 2 }, { ...sealed, iv: "%%" }, { ...sealed, data: sealed.data.slice(4) }]) expect(await openSecrets("store-secret", "loyalty", { TOKEN: broken })).toEqual(new Map());
    expect((await sealSecret("store-secret", "loyalty", "TOKEN", "value-1")).data).not.toBe(sealed.data);
  });
});

describe("an extension whose events the store stopped", () => {
  it("is shown as such until an admin turns it on again", async () => {
    const handles: ServerExtension = { ...extension, events: { "order.created": () => undefined } };
    const call = store(handles);
    await turnOnAsShown(call);
    expect((await listed(call)).events).toEqual(["order.created"]);
    await d1.raw.prepare("UPDATE event_consumers SET enabled = 0, disabled_reason = 'failing', failing_since = ?1").bind(T).run();
    expect((await listed(call)).state).toMatchObject({ standing: "on", eventsStopped: true });
    await turnOnAsShown(call);
    expect((await listed(call)).state.eventsStopped).toBe(false);
    expect(await d1.raw.prepare("SELECT enabled, failing_since AS f, disabled_reason AS r FROM event_consumers").first()).toEqual({ enabled: 1, f: null, r: null });
  });
});

describe("deleting an extension's data", () => {
  it("waits until it is off, deletes everything of its own and nothing of another's, and starts clean when turned on again", async () => {
    const call = store();
    await turnOnAsShown(call);
    await call("PUT", "/api/extensions/loyalty/settings", { settings: { points: 25 }, secrets: { TOKEN: "typed" } });
    await call("POST", "/api/ext/loyalty/points", { id: "a", customer: "c1", order: "o1" });
    await extensionStorage(d1.raw, "notes", { notes: {} }).collection("notes").put("n1", { text: "kept" });
    await syncExtensionIndexes(d1.raw, "notes", { notes: { indexes: ["text"] } });
    expect(await call("DELETE", "/api/extensions/loyalty/data")).toMatchObject({ status: 409, body: { code: "EXTENSION_ON" } });
    await call("PUT", "/api/extensions/loyalty/state", { enabled: false });
    expect((await call("DELETE", "/api/extensions/loyalty/data", undefined, "cod_lina")).status).toBe(403);
    expect((await call("DELETE", "/api/extensions/loyalty/data")).body.data).toEqual({ key: "loyalty", documents: 1 });
    expect(await readExtensionState(d1.raw, "loyalty")).toMatchObject({ enabled: false, settings: {}, secrets: {}, prepared: null });
    expect((await d1.raw.prepare("SELECT extension_key AS k FROM extension_data").all()).results).toEqual([{ k: "notes" }]);
    expect((await d1.raw.prepare("SELECT extension_key AS k FROM extension_indexes").all()).results).toEqual([{ k: "notes" }]);
    await turnOnAsShown(call);
    expect(await call("POST", "/api/ext/loyalty/points", { id: "b", customer: "c1", order: "o1" })).toEqual({ status: 200, body: ["b"] });
  });
});

describe("the whole store database", () => {
  const greedy: ServerExtension = { passport: { ...passport, storeDb: true }, routes: [{ method: "GET", path: "/db", permission: "loyalty:view", handle: (_, ctx) => ({ body: { db: "db" in ctx } }) }] };
  const from = (pkg: Partial<ExtensionPackage>) => new Map<string, ExtensionPackage>([["loyalty", { name: "loyalty", version: "1.0.0", source: "folder", ...pkg }]]);

  it("stops the server from starting for an extension nobody vouched for, saying what to do", () => {
    for (const packages of [new Map<string, ExtensionPackage>(), from({}), from({ source: "registry" }), from({ name: "@wocart/loyalty" })]) {
      expect(() => assertServerExtensions([greedy], packages)).toThrow(/asks for the whole store database.*npm run extensions -- trust/);
    }
    expect(() => assertServerExtensions([greedy], from({ trusted: true }))).not.toThrow();
    expect(() => assertServerExtensions([greedy], from({ name: "@wocart/loyalty", source: "registry" }))).not.toThrow();
  });

  it("is never in ctx for one nobody vouched for, even when it runs", async () => {
    for (const [packages, holds] of [[from({}), false], [from({ trusted: true }), true]] as const) {
      const call = store(greedy, packages);
      await turnOnAsShown(call);
      expect((await call("GET", "/api/ext/loyalty/db")).body).toEqual({ db: holds });
    }
  });
});
