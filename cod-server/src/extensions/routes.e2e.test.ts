/**
 * An extension's framework-free routes on the real API, on real D1, behind
 * the deployed sign-in check: the permission comes before the body; the body
 * is read within its limit; the handler gets the request and the `ctx` of the
 * member calling; and whatever it throws reaches the caller in the platform's
 * error shape, its secrets hidden, a failure it did not mean told as no more
 * than "it failed".
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { OpenAPIHono } from "@hono/zod-openapi";
import type { AppContext } from "@/types";
import type { Env } from "@/types/env";
import { createTestD1, type TestD1 } from "@/test-utils/d1";
import { authMiddleware } from "@/middleware/auth";
import { errorHandler } from "@/middleware/error";
import { openApiValidationHook } from "@/openapi/validation-hook";
import * as schema from "@/db/schema";
import { defineExtension } from "../../../cod-shared/extensions/passport";
import { ALL_SCOPES } from "../../../cod-shared/rbac/scopes";
import { assertServerExtensions, checkExtensionRoutes, mountExtensionRoutes, type ServerExtension } from "./slots";
import { BODY_LIMITS, ExtensionError, checkRoutes, type ExtensionRoute } from "./routes";
import type { RouteDefinition } from "@/lib/route-builder";
import { turnOn } from "@/test-utils/extensions";
import { extensionsRouter } from "@/endpoints/extensions/routes";

const anotherCopy = `${new URL("../../../wocart-extension/src/routes.ts", import.meta.url).pathname}?another-copy`;
const copy = (await import(/* @vite-ignore */ anotherCopy)) as typeof import("./routes");

const words = (text: string) => ({ ar: text, en: text, fr: text });
const T = "2026-12-08T08:00:00.000Z";
const TOKEN = "tok_live_9f8e7d6c5b4a";

const passport = defineExtension({
  key: "notes",
  name: "Notes",
  version: "1.0.0",
  publisher: "Test",
  platform: ">=10.0.0",
  about: words("Notes on orders"),
  permissions: { view: words("See notes"), write: words("Write notes") },
  scopes: ["orders:read"],
  secrets: { TOKEN: words("The partner's token") },
  storage: { notes: { indexes: ["order"] } },
});

const route = (r: Partial<ExtensionRoute> & Pick<ExtensionRoute, "method" | "path" | "handle">): ExtensionRoute => ({ permission: "notes:view", ...r });

const ROUTES: ExtensionRoute[] = [
  route({
    method: "GET",
    path: "/notes/:id",
    handle: async (request, ctx) => ({
      body: {
        params: request.params,
        query: request.query,
        member: ctx.member?.id ?? null,
        scopes: ctx.scopes,
        orders: ctx.data?.orders ? (await ctx.data.orders.list()).items.map((order) => order.id) : null,
        note: (await ctx.storage!.collection("notes").get(request.params.id!))?.data ?? null,
      },
    }),
  }),
  route({
    method: "POST",
    path: "/notes/:id",
    permission: "notes:write",
    body: "json",
    maxBytes: 64,
    handle: async (request, ctx) => {
      const saved = await ctx.storage!.collection("notes").put(request.params.id!, request.body as Record<string, unknown>);
      return { status: 201, body: { id: saved.id, data: saved.data } };
    },
  }),
  route({ method: "PUT", path: "/files/:name", permission: "notes:write", body: "bytes", maxBytes: 16, handle: (request) => ({ body: { bytes: (request.body as Uint8Array).byteLength } }) }),
  route({ method: "POST", path: "/echo", permission: "notes:write", body: "json", handle: (request) => ({ body: { received: request.body === undefined ? "undefined" : request.body } }) }),
  route({ method: "DELETE", path: "/notes/:id", permission: "notes:write", handle: async (request, ctx) => (await ctx.storage!.collection("notes").delete(request.params.id!), { status: 204 }) }),
  route({ method: "GET", path: "/raw", handle: () => new Response("plain", { status: 202, headers: { "x-notes": "1" } }) }),
  route({ method: "GET", path: "/crash", handle: (_, ctx) => Promise.reject(new Error(`partner refused ${ctx.secret!("TOKEN")}`)) }),
  route({ method: "GET", path: "/taken", handle: (_, ctx) => Promise.reject(new ExtensionError(409, "NOTE_TAKEN", `taken with ${ctx.secret!("TOKEN")}`)) }),
  route({ method: "GET", path: "/copied", handle: () => Promise.reject(new copy.ExtensionError(404, "NOTE_GONE", "no such note")) }),
  route({ method: "GET", path: "/forged", handle: () => Promise.reject(Object.defineProperty(Object.assign(new Error("all is well"), { status: 200, code: "FINE" }), Symbol.for("wocart.extension-error"), { value: true })) }),
  route({ method: "GET", path: "/named", handle: () => Promise.reject(Object.assign(new Error("only named like one"), { name: "ExtensionError", status: 404, code: "NOTE_GONE" })) }),
  route({ method: "GET", path: "/bad-code", handle: () => Promise.reject(new ExtensionError(422, "lower", "said in a code no one reads")) }),
  route({ method: "GET", path: "/unique", handle: async (_, ctx) => ({ body: await ctx.storage!.collection("elsewhere").get("x") }) }),
  route({ method: "GET", path: "/bad-id", handle: async (_, ctx) => ({ body: await ctx.data!.orders!.get("") }) }),
  route({ method: "GET", path: "/headers", handle: (request) => ({ body: Object.fromEntries(request.headers) }) }),
  route({ method: "GET", path: "/odd-status", handle: () => ({ status: 99 }) }),
];

const notes: ServerExtension = { passport, routes: ROUTES };

let d1: TestD1;
let env: Record<string, unknown>;

function store(extensions: readonly ServerExtension[]) {
  const app = new OpenAPIHono<AppContext>({ defaultHook: openApiValidationHook });
  app.use("*", async (c, next) => {
    c.env = env as unknown as Env;
    await next();
  });
  app.use("/api/*", authMiddleware);
  app.onError(errorHandler);
  mountExtensionRoutes(app, extensions);
  return app;
}

const call = async (path: string, key: string | null, init: RequestInit = {}) => {
  const headers = new Headers(init.headers);
  if (key) headers.set("X-API-Key", key);
  const res = await store([notes]).request(path, { ...init, headers });
  const text = await res.text();
  return { status: res.status, headers: res.headers, body: res.headers.get("content-type")?.includes("json") ? JSON.parse(text) : text };
};
const json = (body: string, extra: Record<string, string> = {}) => ({ method: "POST", body, headers: { "content-type": "application/json", ...extra } });
const stream = (bytes: number) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      for (let sent = 0; sent < bytes; sent += 8) controller.enqueue(new Uint8Array(Math.min(8, bytes - sent)).fill(65));
      controller.close();
    },
  });

beforeAll(async () => {
  d1 = await createTestD1();
  await turnOn(d1.raw, { passport });
  env = { DB: d1.raw, BETTER_AUTH_URL: "https://admin.amel.shop", WORKER_SELF_URL: "https://api.amel.shop", MEDIA_DELIVERY: "direct", MEDIA_ORIGIN: "https://media.amel.shop", EXT_NOTES__TOKEN: TOKEN };
  await d1.db.insert(schema.stores).values({ id: "store-1", name: "Boutique Amel", domain: "amel.shop", lang: "ar", createdAt: T, updatedAt: T });
  await d1.db.insert(schema.users).values([
    { id: "u-owner", name: "Bilal", email: "bilal@shop.dz", role: "admin", status: "active", apiKey: "cod_owner" },
    { id: "u-lina", name: "Lina", email: "lina@shop.dz", role: "staff", status: "active", apiKey: "cod_lina" },
    { id: "u-nour", name: "Nour", email: "nour@shop.dz", role: "staff", status: "active", apiKey: "cod_nour" },
    { id: "u-sami", name: "Sami", email: "sami@shop.dz", role: "staff", status: "active", apiKey: "cod_sami" },
  ]);
  await d1.db.insert(schema.userScopes).values([
    { id: "s1", userId: "u-lina", scope: "notes:view", grantedBy: "u-owner", grantedAt: T },
    { id: "s2", userId: "u-lina", scope: "notes:write", grantedBy: "u-owner", grantedAt: T },
    { id: "s3", userId: "u-nour", scope: "orders:read", grantedBy: "u-owner", grantedAt: T },
    { id: "s4", userId: "u-sami", scope: "notes:view", grantedBy: "u-owner", grantedAt: T },
    { id: "s5", userId: "u-sami", scope: "orders:read", grantedBy: "u-owner", grantedAt: T },
  ]);
}, 120_000);
afterAll(async () => d1?.dispose());

describe("a framework-free route", () => {
  it("answers a member holding its permission, and an admin, with the request and the member's ctx", async () => {
    const lina = await call("/api/ext/notes/notes/n1?sort=new&sort=old", "cod_lina");
    expect(lina).toMatchObject({ status: 200, body: { params: { id: "n1" }, query: { sort: "new" }, member: "u-lina", scopes: [], orders: null, note: null } });
    expect((await call("/api/ext/notes/notes/n1", "cod_owner")).body).toMatchObject({ member: "u-owner", scopes: ["orders:read"], orders: [] });
  });

  it("opens store data only with what both the extension and the member hold", async () => {
    expect((await call("/api/ext/notes/notes/n1", "cod_sami")).body).toMatchObject({ member: "u-sami", scopes: ["orders:read"], orders: [] });
  });

  it("refuses anyone not signed in, and a member without its permission, even one holding the data's scope", async () => {
    expect((await call("/api/ext/notes/notes/n1", null)).status).toBe(401);
    expect((await call("/api/ext/notes/notes/n1", "cod_nour")).status).toBe(403);
    expect((await call("/api/ext/notes/notes/n1", "cod_sami", json('{"text":"hi"}'))).status).toBe(403);
  });

  it("never sees what signs the member in, whose own rights may be wider than its scopes", async () => {
    const { body } = await call("/api/ext/notes/headers", "cod_owner", { headers: { "accept-language": "fr", cookie: "session=abc", "cf-access-jwt-assertion": "ey.access", "proxy-authorization": "Basic x" } });
    expect(body).toEqual({ "accept-language": "fr" });
  });

  it("checks the permission before it reads a body", async () => {
    const refused = await call("/api/ext/notes/notes/n1", "cod_sami", { method: "POST", body: "x".repeat(10_000), headers: { "content-type": "application/json" } });
    expect(refused.status).toBe(403);
  });

  it("reads a JSON body into the handler, and the extension's storage keeps it", async () => {
    expect(await call("/api/ext/notes/notes/n1", "cod_lina", json('{"order":"o1","text":"Rappeler"}'))).toMatchObject({ status: 201, body: { id: "n1", data: { order: "o1", text: "Rappeler" } } });
    expect((await call("/api/ext/notes/notes/n1", "cod_lina")).body.note).toEqual({ order: "o1", text: "Rappeler" });
    expect((await call("/api/ext/notes/notes/n1", "cod_lina", { method: "DELETE" })).status).toBe(204);
    expect((await call("/api/ext/notes/notes/n1", "cod_lina")).body.note).toBeNull();
  });

  it("refuses a JSON body that is not JSON, not UTF-8 or not sent as application/json", async () => {
    expect((await call("/api/ext/notes/notes/n1", "cod_lina", json("{nope"))).body).toMatchObject({ code: "EXTENSION_INVALID_JSON", category: "VALIDATION" });
    const broken = await call("/api/ext/notes/notes/n1", "cod_lina", { method: "POST", body: new Uint8Array([0x22, 0xff, 0x22]), headers: { "content-type": "application/json" } });
    expect(broken).toMatchObject({ status: 400, body: { code: "EXTENSION_INVALID_JSON" } });
    const plain = await call("/api/ext/notes/notes/n1", "cod_lina", { method: "POST", body: '{"text":"hi"}', headers: { "content-type": "text/plain" } });
    expect(plain).toMatchObject({ status: 415, body: { code: "EXTENSION_UNSUPPORTED_BODY" } });
    expect((await call("/api/ext/notes/notes/n1", "cod_lina", { method: "POST", body: '{"text":"hi"}' })).status).toBe(415);
  });

  it("gives a JSON route null when the request has no body, whatever its content type says", async () => {
    expect(await call("/api/ext/notes/echo", "cod_lina", { method: "POST" })).toMatchObject({ status: 200, body: { received: null } });
    expect(await call("/api/ext/notes/echo", "cod_lina", { method: "POST", headers: { "content-type": "application/json" } })).toMatchObject({ status: 200, body: { received: null } });
    expect(await call("/api/ext/notes/echo", "cod_lina", { method: "POST", body: "", headers: { "content-type": "text/plain" } })).toMatchObject({ status: 200, body: { received: null } });
    expect(await call("/api/ext/notes/echo", "cod_lina", json("null"))).toMatchObject({ status: 200, body: { received: null } });
    expect(await call("/api/ext/notes/echo", "cod_lina", json('{"a":1}'))).toMatchObject({ status: 200, body: { received: { a: 1 } } });
    expect((await call("/api/ext/notes/echo", "cod_lina", { method: "POST", body: " ", headers: { "content-type": "application/json" } })).body).toMatchObject({ code: "EXTENSION_INVALID_JSON" });
  });

  it("refuses a body over its limit, whether it says its length or streams it", async () => {
    const said = await call("/api/ext/notes/notes/n1", "cod_lina", json(JSON.stringify({ text: "x".repeat(64) })));
    expect(said).toMatchObject({ status: 413, body: { code: "EXTENSION_REQUEST_TOO_LARGE" } });
    const streamed = await call("/api/ext/notes/files/a.bin", "cod_lina", { method: "PUT", body: stream(17), duplex: "half" } as RequestInit);
    expect(streamed).toMatchObject({ status: 413, body: { code: "EXTENSION_REQUEST_TOO_LARGE" } });
    expect(await call("/api/ext/notes/files/a.bin", "cod_lina", { method: "PUT", body: stream(16), duplex: "half" } as RequestInit)).toMatchObject({ status: 200, body: { bytes: 16 } });
    const announced = await call("/api/ext/notes/files/a.bin", "cod_lina", { method: "PUT", body: stream(4), duplex: "half", headers: { "content-length": "100000" } } as RequestInit);
    expect(announced).toMatchObject({ status: 413, body: { code: "EXTENSION_REQUEST_TOO_LARGE" } });
    const lying = await call("/api/ext/notes/files/a.bin", "cod_lina", { method: "PUT", body: stream(40), duplex: "half", headers: { "content-length": "4" } } as RequestInit);
    expect(lying.status).toBe(413);
  });

  it("passes a Response through as the handler made it", async () => {
    const raw = await call("/api/ext/notes/raw", "cod_lina");
    expect(raw).toMatchObject({ status: 202, body: "plain" });
    expect(raw.headers.get("x-notes")).toBe("1");
  });
});

describe("what a route throws", () => {
  it("is told as 'the extension failed' when it did not mean it, and logged with its secrets hidden", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const crash = await call("/api/ext/notes/crash", "cod_lina");
    expect(crash).toEqual({ status: 500, headers: expect.anything(), body: { error: "The extension failed", code: "EXTENSION_FAILED", category: "SYSTEM" } });
    const lines = logged.mock.calls.map((args) => args.join(" ")).join("\n");
    logged.mockRestore();
    expect(lines).toContain("[extension notes] GET /crash failed: Error: partner refused [secret]");
    expect(lines).not.toContain(TOKEN);
  });

  it("reaches the caller as the extension said it, secrets hidden, when it is an ExtensionError", async () => {
    expect((await call("/api/ext/notes/taken", "cod_lina")).body).toEqual({ error: "taken with [secret]", code: "NOTE_TAKEN", category: "BUSINESS_LOGIC" });
    expect(await call("/api/ext/notes/bad-code", "cod_lina")).toMatchObject({ status: 422, body: { code: "EXTENSION_FAILED", error: "said in a code no one reads", category: "VALIDATION" } });
  });

  it("reaches the caller from an ExtensionError of another copy of the contract, as an installed extension throws one", async () => {
    expect(copy.ExtensionError).not.toBe(ExtensionError);
    expect(await call("/api/ext/notes/copied", "cod_lina")).toMatchObject({ status: 404, body: { error: "no such note", code: "NOTE_GONE", category: "BUSINESS_LOGIC" } });
  });

  it("is a failure when it only looks like an ExtensionError, or carries a status an ExtensionError never has", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await call("/api/ext/notes/named", "cod_lina")).toMatchObject({ status: 500, body: { error: "The extension failed", code: "EXTENSION_FAILED" } });
    expect(await call("/api/ext/notes/forged", "cod_lina")).toMatchObject({ status: 500, body: { error: "The extension failed", code: "EXTENSION_FAILED" } });
    logged.mockRestore();
  });

  it("is the platform's refusal, in a registered code, when storage or store data refuse", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await call("/api/ext/notes/unique", "cod_lina")).toMatchObject({ status: 500, body: { code: "EXTENSION_UNDECLARED_COLLECTION", category: "SYSTEM" } });
    logged.mockRestore();
    expect(await call("/api/ext/notes/bad-id", "cod_owner")).toMatchObject({ status: 400, body: { code: "EXTENSION_INVALID_ID", category: "VALIDATION" } });
  });

  it("says the extension is not set up when a secret it needs is missing", async () => {
    const { EXT_NOTES__TOKEN: _, ...without } = env;
    const saved = env;
    env = without;
    try {
      expect(await call("/api/ext/notes/crash", "cod_lina")).toMatchObject({ status: 503, body: { code: "EXTENSION_NOT_CONFIGURED", error: expect.stringContaining("set EXT_NOTES__TOKEN") } });
    } finally {
      env = saved;
    }
  });

  it("fails as the extension's when it answers a status no response has", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await call("/api/ext/notes/odd-status", "cod_lina")).toMatchObject({ status: 500, body: { code: "EXTENSION_FAILED" } });
    expect(logged.mock.calls.map((args) => args.join(" ")).join("\n")).toContain("A route answered status 99");
    logged.mockRestore();
  });
});

describe("what the store lists as built in", () => {
  it("names everything the extension reaches: its data with personal data marked, hosts, secrets set or not but never their values, storage, routes", async () => {
    const declares: ServerExtension = { passport: { ...passport, scopes: ["orders:update", "products:read"], hosts: ["api.partner.dz", "*.cdn.partner.dz"], storage: { notes: { indexes: ["order", ["order", "createdAt"]], unique: ["ref"] } } }, routes: ROUTES.slice(0, 1) };
    const list = async () => ((await (await extensionsRouter([declares]).request("/", {}, env)).json()) as { data: Record<string, unknown>[] }).data[0]!;
    const listed = await list();
    expect(listed.access).toEqual({
      scopes: [
        { scope: "orders:update", declared: true, personalData: false },
        { scope: "orders:read", declared: false, personalData: true },
        { scope: "products:read", declared: true, personalData: false },
      ],
      personalData: true,
      hosts: ["api.partner.dz", "*.cdn.partner.dz"],
      secrets: [{ name: "TOKEN", label: words("The partner's token"), binding: "EXT_NOTES__TOKEN", set: true, byServer: true }],
      storage: [{ collection: "notes", indexes: [["order"], ["order", "createdAt"]], unique: [["ref"]] }],
      storeDb: false,
      media: null,
    });
    expect(listed.routes).toEqual([{ method: "GET", path: "/api/ext/notes/notes/:id", permission: "notes:view" }]);
    expect(JSON.stringify(listed)).not.toContain(TOKEN);
    const saved = env;
    env = { ...env, EXT_NOTES__TOKEN: "" };
    try {
      expect(((await list()).access as { secrets: { set: boolean }[] }).secrets[0]!.set).toBe(false);
    } finally {
      env = saved;
    }
    const trusted = { passport: { ...passport, storeDb: true as const } };
    expect((((await (await extensionsRouter([trusted]).request("/", {}, env)).json()) as { data: { access: { storeDb: boolean } }[] }).data[0]!.access.storeDb)).toBe(true);
  });
});

describe("the API's description", () => {
  it("lists each route under its extension, signed in, with its own operation and the body it takes", () => {
    const app = store([notes]);
    const doc = app.getOpenAPI31Document({ openapi: "3.1.0", info: { title: "t", version: "1" } });
    const post = doc.paths!["/api/ext/notes/notes/{id}"]!.post!;
    expect(post.tags).toEqual(["Notes"]);
    expect(post.security).toEqual([{ ApiKeyAuth: [] }]);
    expect(Object.keys((post.requestBody as { content: object }).content)).toEqual(["application/json"]);
    expect(Object.keys(doc.paths!["/api/ext/notes/files/{name}"]!.put!.requestBody as object)).toContain("content");
    const ids = Object.values(doc.paths!).flatMap((item) => Object.values(item as Record<string, { operationId?: string }>).map((operation) => operation.operationId));
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain("ext_notes_POST_notes_id");
  });
});

describe("routes refused before the server starts", () => {
  const allowed = ALL_SCOPES;
  const handle = () => ({});
  const refusals = (r: Partial<ExtensionRoute>) => checkRoutes(passport, [{ method: "GET", path: "/x", permission: "notes:view", handle, ...r } as ExtensionRoute], allowed);

  it("accepts the routes above", () => {
    expect(checkRoutes(passport, ROUTES, allowed)).toEqual([]);
    expect(checkExtensionRoutes([notes])).toEqual([]);
  });

  it.each([
    ["a method the platform does not route", { method: "HEAD" }, "its method must be one of GET, POST, PUT, PATCH, DELETE"],
    ["a path with capitals", { path: "/Notes" }, 'its path must be lowercase segments and ":name" parameters, starting with "/"'],
    ["a path without its slash", { path: "x" }, "its path must be"],
    ["a path climbing out", { path: "/../orders" }, "its path must be"],
    ["a parameter named twice", { path: "/:id/:id" }, "it names a parameter twice"],
    ["no permission", { permission: "" }, "it must require a permission"],
    ["another extension's permission", { permission: "other:view" }, '"other:view" is neither the platform\'s nor one this extension declares'],
    ["a body on a GET", { body: "json" }, "a GET takes no body"],
    ["an unknown body", { method: "POST", body: "form" }, "its body must be one of none, json, bytes"],
    ["maxBytes with no body", { maxBytes: 10 }, "maxBytes is for a route that takes a body"],
    ["maxBytes over the platform's", { method: "POST", body: "json", maxBytes: BODY_LIMITS.json.max + 1 }, `its maxBytes must be 1 to ${BODY_LIMITS.json.max}`],
    ["maxBytes of nothing", { method: "POST", body: "bytes", maxBytes: 0 }, "its maxBytes must be 1 to"],
    ["no handle", { handle: undefined }, "it has no handle function"],
  ] as const)("when it has %s", (_, change, problem) => {
    expect(refusals(change as Partial<ExtensionRoute>)).toEqual([expect.stringContaining(problem)]);
    expect(refusals(change as Partial<ExtensionRoute>)[0]).toMatch(/^Extension "notes", /);
  });

  it("when two routes have the same method and path, whatever their parameters are called", () => {
    const twice = checkRoutes(passport, [route({ method: "GET", path: "/n/:id", handle }), route({ method: "GET", path: "/n/:key", handle }), route({ method: "POST", path: "/n/:key", permission: "notes:write", handle })], allowed);
    expect(twice).toEqual(['Extension "notes", GET /n/:key: another route has this method and path']);
  });

  it("stops the server from starting, named with the passport's and every other refusal", () => {
    const bad = { ...notes, routes: [route({ method: "GET", path: "/x", permission: "other:view", handle })] };
    expect(checkExtensionRoutes([bad])).toEqual(['Extension "notes", GET /x: "other:view" is neither the platform\'s nor one this extension declares']);
    expect(() => assertServerExtensions([bad])).toThrow(/"other:view" is neither/);
  });

  it("when a Hono route of the same extension has its method and path", () => {
    const internal = { method: "get", path: "/notes/{id}", auth: { scope: "notes:view" }, handler: () => new Response() } as RouteDefinition;
    expect(checkExtensionRoutes([{ ...notes, internalRoutes: [internal] }])).toEqual(['Extension "notes", GET /notes/{id}: another route has this method and path']);
  });
});
